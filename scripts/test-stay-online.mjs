import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(root, 'server.js'));
const { Pool } = require('pg');
const online = require('./lib/stay-online');
const pass = require('./lib/stay-pass');
const { STAY_ITEMS } = require('./lib/pos-space');
const at = time => new Date('2099-01-03T' + time + ':00+08:00'); // Saturday

test('web rates and next starts follow Taipei admission and cleaning hours', async () => {
  const db = { query: async () => ({ rows: [] }) };
  const sample = await online.quote(db, 'assigned_12h', at('12:53'), 300, true);
  assert.deepEqual(sample.options.map(p => p.plan), pass.plans);
  assert.equal(sample.peak, false);
  assert.equal(sample.reason, 'CLEANING_LIMIT');
  assert.equal(sample.next_open, at('18:00').toISOString());
  assert.deepEqual(sample.options.filter(p => p.allowed).map(p => p.price), [500,600,1200]);
  assert.equal((await online.quote(db, 'assigned_6h', at('23:59'), 300)).next_open,
    new Date(+at('00:00') + 86400000).toISOString(), 'a midnight 6h pass ends at the morning exception boundary');
  for (const [start, charge] of [['17:59',300],['18:00',400],['20:00',1050],['22:00',900]]) {
    const q = await online.quote(db, 'assigned_2h', at(start), 300, true);
    assert.equal(q.options.find(o => o.allowed).price, charge, start);
    assert.equal(q.peak, start >= '18:00');
  }
});

test('2h sales follow checkout cutoffs, including the 06:00 exception and exactly two hours before cleaning', async () => {
  const db = { query: async () => ({ rows: [] }) };
  for (const [start, allowed] of [
    ['03:59',false], ['04:00',true], ['05:59',true], ['06:00',true], ['09:59',true], ['10:00',false],
    ['15:59',false], ['16:00',true], ['17:59',true], ['18:00',true], ['19:59',true], ['20:00',false],
  ]) {
    const q = await online.quote(db, 'assigned_2h', at(start), 300);
    assert.equal(q.allowed, allowed, start);
    assert.equal(q.reason, allowed ? null : 'CLEANING_LIMIT', start);
  }
  const night = await online.quote(db, 'assigned_12h', at('18:00'), 300);
  assert.equal(night.allowed, true);
  assert.equal(night.ends_at, new Date(+at('06:00') + 86400000).toISOString());
});

test('every closed duration shows its next eligible Taipei start and the price at that time', async () => {
  const db = { query: async () => ({ rows: [] }) };
  const hour = 3600000;
  // Independent schedule, including both transitions into and out of weekend prices.
  const local = ms => new Date(ms + 8 * hour);
  const eligible = (ms,h) => {
    const start = local(ms).getUTCHours();
    const end = (start + h) % 24;
    return (end >= 6 && end < 12) || (end >= 18 && end < 22);
  };
  for (let i = -24; i < 48; ++i) {
    const ms = +at('00:59') + i * hour;
    const { options } = await online.quote(db,'assigned_2h',new Date(ms),300,true);
    assert.deepEqual(options.map(p=>p.plan),pass.plans);
    for (const p of options) {
      const h = pass.hoursOf(p.plan);
      assert.equal(p.allowed,eligible(ms,h));
      if (p.allowed) {
        assert.deepEqual([p.next_open,p.next_price,p.next_peak],[null,null,null]);
        continue;
      }
      let next = Math.floor(ms/hour)*hour + hour;
      while (!eligible(next,h) && next < ms + 24*hour) next += hour;
      const day = local(next).getUTCDay(), clock = local(next).getUTCHours();
      const peak = ([5,6].includes(day) && clock >= 18) || ([6,0].includes(day) && clock < 6);
      assert.deepEqual([Date.parse(p.next_open),p.next_price,p.next_peak],
        [next,pass.price(h,peak),peak],new Date(ms).toISOString()+' '+h+'h');
    }
  }
});

test('self-service availability, next price and POS reserved seats agree across a Taipei week', async () => {
  const { stayCatalog } = require('./lib/pos-space');
  const { isFareAvailable } = require('./lib/assigned');
  const db = { query: async () => ({ rows: [] }) };
  const left = Object.fromEntries(pass.HOURS.map(h => [h, 1]));
  const seen = new Set();
  for (let i=0; i<168; i++) {
    const now = +at('00:00') + i*3600000;
    const pos = stayCatalog({ now, rows:[], blocked:[], left, cfg:{reserved_seats:['S1']}, reservedDay:1 });
    const web = await online.quote(db,'assigned_2h',new Date(now),300,true);
    for (const list of [pos.plans, pos.reserved_plans]) for (const p of list) {
      const q = web.options.find(x => x.plan===pass.planOf(p.hours));
      assert.equal(q.allowed, !p.reason);
      if (q.allowed) {
        assert.equal(q.price, p.price);
        seen.add(p.hours+'-'+q.peak);
      } else {
        assert.equal(+new Date(q.next_open),p.next);
        const expected = pass.price(p.hours,pass.isPeakEntry(p.next));
        assert.equal(q.next_price,expected);
        assert.equal(p.nextPrice,expected);
        assert.equal(pass.entryLimit(p.next,p.hours*3600000), null);
      }
    }
  }
  for (const h of pass.HOURS) for (const peak of [false,true]) {
    assert.equal(isFareAvailable(h,peak), seen.has(h+'-'+peak));
    assert.equal(isFareAvailable(h,peak), true);
  }
});

const socket = process.env.STAY_BAGS_TEST_SOCKET;
test('web checkout, POS booking, cancellation, concurrent holds and Stripe retry paths', { skip: !socket, timeout: 25000 }, async t => {
  assert.ok(socket.startsWith(fs.realpathSync('/tmp') + '/') && fs.realpathSync(socket) === socket);
  const schema = 'stay_web_' + randomBytes(8).toString('hex');
  const db = new Pool({
    host: socket, port: Number(process.env.STAY_BAGS_TEST_PORT), database: 'stay_bags_test',
    options: '-c search_path=' + schema + ' -c statement_timeout=5000'
  });
  const query = db.query.bind(db);
  await query('CREATE SCHEMA ' + schema);
  t.after(async () => { try { await query('DROP SCHEMA ' + schema + ' CASCADE'); } finally { await db.end(); } });
  assert.equal((await query('SELECT current_schema() AS name')).rows[0].name, schema);
  await query(`
    CREATE TABLE users(id text primary key, email text, phone text, phone_e164 text, name text, is_admin boolean, admin_brand text);
    INSERT INTO users(id,name) VALUES ('a','A'),('b','B');
    CREATE TABLE events(owner_id text);
    CREATE TABLE event_hosts(email text,can_manage boolean);
    CREATE TABLE site_content(key text PRIMARY KEY,value text,updated_at timestamptz DEFAULT now());
    CREATE TABLE entitlements(id text PRIMARY KEY,user_id text,plan text,source text,source_id text,purchased_at timestamptz,
      activated_at timestamptz,starts_at timestamptz,ends_at timestamptz,UNIQUE(source,source_id));
    CREATE TABLE table_sessions(id text PRIMARY KEY,table_no text,status text,party_votes jsonb,venue text,items jsonb,space jsonb,user_id text);
    CREATE TABLE table_orders(id text PRIMARY KEY,session_id text,table_no text,items jsonb,amount int,payer jsonb,status text,done_at timestamptz,user_id text);
    CREATE TABLE yan_ledger(id text PRIMARY KEY,user_id text,kind text,delta int,brand text,ref_type text,ref_id text,expires_at timestamptz,
      created_at timestamptz,reason text,operator_id text,operator_name text,actor text);
  `);
  await query("INSERT INTO site_content(key,value) VALUES ('menu:STAY',$1),('other','not JSON')", [{ version: 1, items: STAY_ITEMS }]);
  const sessions = new Map(), refunds = [];
  let fail = false;
  const stripe = {
    checkout: { sessions: {
      async create(options) {
        if (fail) throw Error('simulated gateway failure');
        const id = 'cs_' + (sessions.size+1);
        const session = { ...options, id, payment_status:'unpaid', status:'open', url:'https://test.invalid/' + id,
          currency:'twd', amount_total:options.line_items[0].price_data.unit_amount, payment_intent:'pi_' + id };
        sessions.set(id, session);
        return session;
      },
      async retrieve(id) { return sessions.get(id); },
      async expire(id) { return Object.assign(sessions.get(id), { status:'expired' }); }
    } },
    webhooks: { constructEvent: body => JSON.parse(body) },
    refunds: { create: async (data, options) => refunds.push([data,options]) }
  };
  const localRequire = name => {
    if (name === 'pg') return { Pool: class { constructor() { return db; } } };
    if (name === 'stripe') return class { constructor() { return stripe; } };
    return require(name);
  };
  const module = { exports: {} };
  // Real Express routes with an isolated schema. No external invoice, messaging or analytics calls.
  const source = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const errors = [];
  const context = vm.createContext({
    require:localRequire, module, __dirname:root, Buffer, URL, URLSearchParams, AbortSignal, Date, setTimeout, setImmediate() {},
    process:{env:{NODE_ENV:'test',DATABASE_URL:'unused',APP_SECRET:'local-only-stay-test-secret',STRIPE_SECRET_KEY:'test',
      STRIPE_WEBHOOK_SECRET:'test',GOOGLE_CLIENT_ID:'test',PUBLIC_ORIGIN:'https://www.emoji.tw',ACCESS_QR_SECRET:'test',ACCESS_DOOR_SECRET:'test'}},
    fetch:()=>{ throw Error('external request in test'); },
    console:{ log(){}, warn(){}, error(...args){errors.push(args.join(' '));} }
  });
  vm.runInContext(source + `
    dbReady=true; trackBooking=()=>{}; trackPaid=()=>{};
    notifyPlanPurchased=async()=>{}; lineService.notifyStaff=async()=>{};
    module.exports.token=id=>signToken({ sub:id, role:'invited' });
  `,context);
  const server = module.exports.app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{ server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function post(action, body, expected, who='a') {
    const route = action === 'webhook' ? '/api/stripe/webhook' : '/api/me/plans/' + action;
    const response = await fetch(base + route, {method:'POST',body:JSON.stringify(body),
      headers:{'content-type':'application/json',authorization:'Bearer '+module.exports.token(who)}});
    const result = await response.text();
    if (expected) assert.equal(response.status, expected, action + ' ' + result + ' ' + errors.join(' '));
    return { status:response.status, ...JSON.parse(result) };
  }
  const holdCount = async () => (await query("SELECT count(*)::int AS count FROM site_content WHERE key LIKE 'stay:pass-hold:%'")).rows[0].count;
  const web = { plan:'assigned_24h', entry_at:at('20:30').toISOString(),lang:'en', amount:1800 };
  const priceUrl = '/api/stay/assigned?all=1&plan=assigned_24h&entry_at=' + encodeURIComponent(web.entry_at);
  const get = async () => (await fetch(base+priceUrl)).json();
  const initial = await get();
  assert.deepEqual([initial.left, initial.seats, initial.taken], [2, 2, 0]);
  const early = at('04:37').toISOString();
  const preview = priceUrl.replace(encodeURIComponent(web.entry_at), encodeURIComponent(early));
  const dawn = await (await fetch(base + preview)).json();
  assert.equal(dawn.options.length,9);
  assert.deepEqual(dawn.options.filter(p => p.allowed).map(p=>p.plan), ['assigned_2h','assigned_4h','assigned_6h','assigned_16h']);
  assert.equal(dawn.options[0].next_open,null);
  assert.equal(dawn.options[1].price,500);
  assert.equal(dawn.options[3].next_open,at('10:00').toISOString());
  assert.equal(dawn.options[2].price,700);
  assert.equal((await fetch(base + preview.replace('all=1','all=0'))).status,200);
  assert.equal((await fetch(base + preview.replace(encodeURIComponent(early),'2001-01-01T04:37:00%2B08:00'))).status,400);
  await post('checkout',{ ...web, plan:'assigned_6h', entry_at:early, amount:500, all:1, preview:true },409);
  assert.equal(await holdCount(),0);
  assert.equal(sessions.size,0);
  assert.equal((await post('checkout',{...web, entry_at:at('22:00')},409)).code,'CLEANING_LIMIT');
  await post('checkout',{...web, amount:1},409);
  assert.equal((await post('checkout',{...web, entry_at:at('04:00')},409)).code,'CLEANING_LIMIT');
  for (const lang of ['zh', 'en', 'ja']) {
    const early = await (await fetch(base + '/api/stay/assigned?plan=assigned_6h&lang=' + lang +
      '&entry_at=' + encodeURIComponent(at('04:00').toISOString()))).json();
    assert.deepEqual([early.allowed,early.peak,early.price], [true,true,700]);
  }
  assert.equal(sessions.size,0);
  fail=true;
  await post('checkout',web,500);
  fail=false;
  assert.equal(await holdCount(),0);
  const attempts = await Promise.all([0,1,2].map(()=>post('checkout',web)));
  assert.deepEqual(attempts.map(r=>r.status).sort(), [200,200,409]);
  assert.equal(await holdCount(),2);
  assert.equal((await get()).reason,'SOLD_OUT');
  const [cancelled, expired] = sessions.values();
  assert.ok(cancelled.cancel_url.includes(cancelled.metadata.cancel_ref));
  assert.ok(!cancelled.cancel_url.includes(cancelled.metadata.stay_hold));
  await post('cancel',{ cancel_ref:cancelled.metadata.cancel_ref },409,'b');
  assert.equal(await holdCount(),2);
  await post('cancel',{ cancel_ref:cancelled.metadata.cancel_ref },200);
  assert.equal(cancelled.status,'expired');
  assert.equal((await get()).left,1);
  await post('webhook',{type:'checkout.session.expired',data:{object:expired}},200);
  assert.equal(await holdCount(),0);
  const result = await post('checkout',{...web,mattress:true,amount:2100},200);
  const paid = sessions.get(result.url.split('/').at(-1));
  paid.payment_status = 'paid'; paid.status = 'complete';
  await post('cancel',{cancel_ref:paid.metadata.cancel_ref},409);
  assert.equal(await holdCount(),1);
  const verify = () => post('verify',{session_id:paid.id},200);
  const checks = await Promise.all([verify(),verify()]);
  assert.deepEqual(checks.map(c=>c.already).sort(),[false,true]);
  assert.equal(await holdCount(),0);
  const rows = (await query('SELECT s.space,s.items,o.amount,e.id,e.plan FROM table_sessions s JOIN table_orders o ON o.session_id=s.id JOIN entitlements e ON e.id=s.space->>\'entitlement\'')).rows;
  assert.equal(rows.length,1);
  assert.equal(rows[0].plan,web.plan);
  assert.equal(rows[0].space.stay_pass_v,2);
  assert.equal(rows[0].space.starts_at,web.entry_at);
  assert.equal(rows[0].items[0].item_id,pass.itemId(24,true));
  assert.equal(rows[0].amount,2100);
  assert.equal((await get()).left,1);
  await post('checkout',web,200);
  assert.equal((await get()).left,0);
  await verify();
  assert.equal(refunds.length,0);
  // Late payment arriving after the hold expired. A retry after capacity returns must not grant access.
  const lost = {...paid, id:'cs_lost',payment_intent:'pi_lost',metadata:{...paid.metadata, stay_hold:randomBytes(24).toString('hex')}};
  sessions.set(lost.id,lost);
  await post('verify',{session_id:lost.id},409);
  await query("DELETE FROM site_content WHERE key LIKE 'stay:pass-hold:%'");
  await post('verify',{session_id:lost.id},409);
  assert.equal(refunds.length,1);
  assert.equal(refunds[0][1].idempotencyKey,'stay-rejected-cs_lost');
  assert.equal((await query('SELECT * FROM entitlements')).rowCount,1);
  // A link issued under the original Saturday daytime peak rule keeps its fare
  // and its six-hour duration, even though that duration is now unavailable.
  const legacy = { ...paid, id:'cs_old', payment_intent:'pi_old', amount_total:70000,
    metadata:{kind:'plan',user_id:'a',plan:'assigned_6h',entry_at:at('11:53').toISOString(),peak:'1'} };
  sessions.set(legacy.id,legacy);
  await post('verify',{session_id:legacy.id},200);
  const old = (await query("SELECT s.items,o.amount FROM table_sessions s JOIN table_orders o ON s.id=o.session_id WHERE o.payer->>'stripe_session'=$1",[legacy.id])).rows[0];
  assert.equal(old.amount,700);
  assert.equal(old.items[0].item_id,pass.itemId(6,true));
  assert.equal(refunds.length,1);

  // Exercise the same authenticated checkout used by the site and the member app.
  // A valid dawn fare must keep its exact start through payment and POS fulfilment.
  const checkout = await post('checkout',{plan:'assigned_2h',entry_at:early,amount:400},200);
  const dawnSession = sessions.get(checkout.url.split('/').at(-1));
  assert.equal(dawnSession.amount_total,40000);
  assert.equal(dawnSession.metadata.entry_at,early);
  dawnSession.payment_status = 'paid';
  dawnSession.status = 'complete';
  await post('verify',{session_id:dawnSession.id},200);
  const dawnOrder = (await query("SELECT s.space,s.items,o.amount FROM table_sessions s JOIN table_orders o ON s.id=o.session_id WHERE o.payer->>'stripe_session'=$1",[dawnSession.id])).rows[0];
  assert.equal(dawnOrder.space.starts_at,early);
  assert.equal(dawnOrder.items[0].item_id,pass.itemId(2,true));
  assert.equal(dawnOrder.amount,400);
  assert.equal(await holdCount(),0);
  assert.equal(refunds.length,1);

  assert.equal((await fetch(base+priceUrl.replace('assigned_24h','assigned_14h'))).status,410);
  await post('checkout',{...web,plan:'assigned_14h',amount:1300},410);
  for (const [hours,time,price] of [[8,'22:00',900],[10,'20:00',1050],[16,'18:00',1400],[20,'22:00',1600]]) {
    const body = {plan:pass.planOf(hours),entry_at:at(time),amount:price};
    await post('checkout',{...body,amount:price-50},409);
    const result = await post('checkout',body,200);
    const current = sessions.get(result.url.split('/').at(-1));
    assert.equal(current.amount_total,price*100);
    assert.equal(current.metadata.fare_v,'3');
    current.payment_status='paid';
    await post('verify',{session_id:current.id},200);
  }
  for (const [hours,time,price] of [[8,'22:00',800],[10,'20:00',1000],[14,'20:00',1300]]) {
    const id='cs_prior_'+hours;
    sessions.set(id,{...legacy,id,amount_total:price*100,metadata:{...legacy.metadata,plan:pass.planOf(hours),
      entry_at:at(time).toISOString(),stay_pass_v:'2'}});
    await post('verify',{session_id:id},200);
    const row=(await query("SELECT items,amount FROM table_orders WHERE payer->>'stripe_session'=$1",[id])).rows[0];
    assert.deepEqual([row.items[0].item_id,row.items[0].price,row.amount],[pass.itemId(hours,true),price,price]);
  }
});
