import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { userInfo } from 'node:os';
import { Pool } from 'pg';

const require = createRequire(import.meta.url);
const pass = require('../lib/stay-pass');
const site = require('../lib/stay-online');
const shared = require('../lib/stay-capacity');
const pos = require('../lib/pos-space');
const desk = require('../lib/pos-stay');
const tariffs = [[2,300,400],[4,400,500],[6,500,700],[8,600,800],
  [10,700,1000],[12,800,1200],[14,900,1300],[24,1400,1800]];
const at = clock => Date.parse('2027-01-02T' + clock + ':00+08:00');
const hour = 3600000;
const timetable = [[10],[8],[6],[4,14],[2,12],[10,24],[8],[6],[4],[2],[14,24],[12]];

test('every minute of the week has the approved Taipei prices and cleaning windows', () => {
  assert.deepEqual(pass.HOURS, tariffs.map(row => row[0]));
  for (const [h,standard,peak] of tariffs) {
    assert.equal(pass.price(h,false), standard);
    assert.equal(pass.price(h,true), peak);
    assert.equal(require('../lib/entitlements').PLAN_DURATION[pass.planOf(h)].hours,h);
  }
  const monday = Date.parse('2027-01-04T00:00:00+08:00');
  for (let m=0; m<7*1440; m++) {
    const t = monday + m*60000;
    assert.equal(pass.isPeakEntry(t), (m>=6840 && m<7560) || (m>=8280 && m<9000));
    assert.deepEqual(pass.HOURS.filter(h => !pass.entryLimit(t,h*hour)), timetable[Math.floor(m/120)%12]);
  }
  assert.equal(pass.entryLimit(at('12:53'),12*hour).nextOpen,at('22:00'));
  assert.equal(pass.entryLimit(at('12:53'),8*hour),null);
  assert.equal(pass.entryLimit(at('14:00')-1,8*hour),null);
  assert.ok(pass.entryLimit(at('14:00'),8*hour));
  assert.equal(pass.entryLimit(at('14:00'),6*hour),null);
});

const kioskRoot = process.env.STAY_KIOSK_DIR;
const socket = process.env.STAY_BAGS_TEST_SOCKET;
test('shared DB: online holds, POS, kiosk check-in, upgrades, concurrent cap and cleaning', {
  skip: !socket || !kioskRoot, timeout:30000
}, async t => {
  assert.ok(socket.startsWith('/tmp/') && fs.realpathSync(socket) === socket);
  const kiosk = createRequire(resolve(kioskRoot, 'server.js'));
  for (const file of ['stay-pass','stay-capacity']) {
    assert.equal(fs.readFileSync(require.resolve('../lib/'+file),'utf8'), fs.readFileSync(kiosk.resolve('./lib/'+file),'utf8'));
  }
  const inventory = kiosk('./lib/stay-kiosk-inventory');
  const service = kiosk('./lib/stay-kiosk-passes');
  const kpos = kiosk('./lib/pos-space');
  const rules = kiosk('./lib/stay-kiosk-rules');
  const orders = kiosk('./lib/table-orders');
  const schema = 'shared_pass_' + randomBytes(8).toString('hex');
  const db = new Pool({ host:socket, port:Number(process.env.STAY_BAGS_TEST_PORT), database:'stay_bags_test',
    user:userInfo().username, options:'-c search_path='+schema+' -c statement_timeout=5000' });
  const q = db.query.bind(db);
  await q('CREATE SCHEMA '+schema);
  t.after(async () => {
    try { await q('DROP SCHEMA '+schema+' CASCADE'); } finally { await db.end(); }
  });
  assert.equal((await q('select current_schema() as schema')).rows[0].schema,schema);
  await q(`
    CREATE TABLE site_content(key text PRIMARY KEY,value text,updated_at timestamptz DEFAULT now());
    INSERT INTO site_content VALUES ('unrelated','not JSON'), ('pos_mode:STAY','{}');
    CREATE TABLE table_sessions(id text PRIMARY KEY,venue text,table_no text,space jsonb,items jsonb,
      status text DEFAULT 'open',user_id text,updated_at timestamptz);
    CREATE UNIQUE INDEX seats ON table_sessions(venue,table_no) WHERE status='open';
    CREATE TABLE table_orders(id text PRIMARY KEY,session_id text,table_no text,payer jsonb,status text,amount int);
    CREATE TABLE entitlements(id text PRIMARY KEY,user_id text,source text,source_id text,plan text,
      purchased_at timestamptz,starts_at timestamptz,ends_at timestamptz,activated_at timestamptz);
    CREATE TABLE access_scans(id text,entitlement_id text,user_id text,token_iat bigint,scanned_at timestamptz,
      UNIQUE(entitlement_id,token_iat));
    CREATE TABLE event_applications(zone text,status text,starts_at timestamptz,ends_at timestamptz,deposit_paid_at timestamptz,
      deposit_twd int,created_at timestamptz,event_id text);
    CREATE TABLE events(id text,location text,status text,starts_at timestamptz,ends_at timestamptz);
  `);
  let now = at('08:30');
  t.mock.timers.enable({apis:['Date'],now});
  async function tx(fn) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const data = await fn(client);
      await client.query('COMMIT');
      return data;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
  const seed = pos.STAY_ITEMS.filter(a => !pass.hoursOf(a.id) && !a.id.startsWith('m_stay_upgrade_fixed_'));
  assert.ok(pos.alignStayPasses(seed).length >= 24);
  assert.deepEqual(pos.alignStayPasses(seed),[]);
  const doc = JSON.stringify({items:seed,version:1});
  await q("INSERT INTO site_content(key,value) VALUES ('menu:STAY',$1)",[doc]);
  const menu = orders.menuIndex(doc,'STAY',{posOnly:true});
  for (const [h] of tariffs) for (const peak of [false,true]) {
    const id = pass.itemId(h,peak);
    assert.equal(menu.get(id).price, kpos.STAY_ITEMS.find(i=>i.id===id).price);
  }
  await t.test('same hourly options in the website, POS and kiosk catalogues', async () => {
    for (const hm of ['00:15','02:30','08:30','10:15','12:53','14:01','16:20','18:40','20:15','22:20']) {
      const atTime = at(hm);
      const [online, point, catalog] = await Promise.all([
        site.quote(db,'assigned_8h',new Date(atTime),300,true),
        shared.snapshot(db,atTime).then(pos.stayCatalog),
        inventory.readCatalog(db,atTime)
      ]);
      const options = online.options.filter(v=>v.allowed).map(v=>[pass.hoursOf(v.plan),v.price]);
      assert.deepEqual(point.plans.filter(v=>!v.reason).map(v=>[v.hours,v.price]),options,hm);
      assert.deepEqual(catalog.plans.filter(v=>v.floor===2 && v.allowed).map(v=>[v.hours,v.price]),options,hm);
      assert.deepEqual(catalog.plans.filter(v=>v.floor===3).map(v=>v.price),[250,400]);
      if (hm === '12:53') assert.deepEqual(options,[[8,600]]);
    }
  });

  await t.test('website paid 2h → kiosk admission → POS upgrade by NT$500 → verified cleaning',async () => {
    const r = await site.reserve(db,'assigned_2h',new Date(now));
    assert.equal((await shared.snapshot(db,now)).left[2],9);
    const meta = {kind:'plan',plan:'assigned_2h',stay_hold:r.id,stay_pass_v:'2'};
    const paid = {id:'cs_example',metadata:meta};
    const ticket = orders.posAddLine([],menu,{item_id:pass.itemId(2,false),qty:1}).map(l=>({...l,order_id:'payment'}));
    const space = {member_id:'user',entitlement:'pass',prepaid:true,headcount:1,seat:'',assigned:true,stay_pass_v:2};
    await tx(async client => {
      assert.equal(await site.checkPaid(client,paid,new Date(now)),'ok');
      await client.query("INSERT INTO entitlements VALUES ('pass','user','stripe','cs_example','assigned_2h',$1,$1,$2,NULL)",[new Date(now),new Date(now+2*hour)]);
      await client.query("INSERT INTO table_sessions(id,venue,table_no,user_id,space,items) VALUES('visit','STAY','E01','user',$1,$2)",[space,JSON.stringify(ticket)]);
      await client.query("INSERT INTO table_orders VALUES('payment','visit','E01',$1,'done',300)",[{stripe_session:'cs_example'}]);
    });
    assert.equal(await tx(c=>site.checkPaid(c,paid,new Date(now))),'already');
    const scan = await tx(client=>service.enterPass(client,{userId:'user',passId:'pass',floor:2,seat:'A3',
      device:{id:'test'},now,uid:()=>randomUUID(),menu,tokenIat:123}));
    assert.equal(scan.session.table_no,'S1');
    assert.equal((await shared.snapshot(db,now)).left[2],9);
    const visit = scan.session, offer = rules.quoteVisit(visit,now,menu).upgrade;
    assert.equal(offer.price,500);
    assert.equal(offer.end,at('20:30'));
    const lines = pos.addStayUpgrade(visit,menu,orders,'test',offer.itemId,now);
    assert.equal(lines.at(-1).price,500);
    await tx(c=>desk.reserveExtension(c,visit,lines,now));
    await q("UPDATE table_sessions SET items=$1 WHERE id='visit'",[JSON.stringify(lines)]);
    await assert.rejects(tx(c=>inventory.checkEntry(c,{floor:2,hours:2,now,seat:'A3'})),{code:'SEAT_UNAVAILABLE'});
    const departure = new Date(at('09:00')).toISOString();
    await q("UPDATE table_sessions SET status='closed',space=space || $1 WHERE id='visit'",[{out_at:departure,cleaning_required:true}]);
    now=at('12:53');
    t.mock.timers.setTime(now);
    const seatState = async () => (await inventory.readCatalog(db,now)).seats.find(s=>s.id==='A3').state;
    assert.equal(await seatState(),'clean');
    await assert.rejects(tx(c=>desk.cleaned(c,{id:'visit',seat:'S1',out_at:'wrong'},'test')));
    await tx(c=>desk.cleaned(c,{id:'visit',seat:'S1',out_at:departure},'test'));
    assert.equal(await seatState(),'free');
    assert.equal((await site.quote(db,'assigned_8h',new Date(now),300)).left,10);
    assert.deepEqual(await service.listPasses(db,'user',now),[]);
  });

  await t.test('POS early arrival and departure before booked start do not disable other seats', async () => {
    const sp = {seat:'S5',assigned:true,stay_pass_v:2,cleaning_required:true,
      pos_entered_at:new Date(at('11:46')).toISOString(),in_at:new Date(at('12:00')).toISOString(),
      out_at:new Date(at('11:56')).toISOString()};
    await q("INSERT INTO table_sessions(id,venue,table_no,space,items,status) VALUES('early','STAY','S5',$1,'[]','closed')",[sp]);
    const result = await inventory.readCatalog(db,now);
    assert.equal(result.seats.find(s=>s.pos==='S5').state,'clean');
    assert.equal(result.plans.find(p=>p.floor===2 && p.hours===8).left,9);
    await tx(c=>desk.cleaned(c,{id:'early',seat:'S5',out_at:sp.out_at},'test'));
  });

  await t.test('one web hold plus concurrent POS and kiosk sales cannot exceed two 24h tickets', async () => {
    now=at('20:20');
    t.mock.timers.setTime(now);
    const web = await site.reserve(db,'assigned_24h',new Date(now));
    assert.ok(web.id);
    const book = (channel,seat) => tx(async client => {
      if (channel==='pos') await shared.checkAssigned(client,{seat,now,end:now+24*hour});
      else await inventory.checkEntry(client,{floor:2,hours:24,now,seat:'A4'});
      const item = orders.posAddLine([],menu,{item_id:pass.itemId(24,true),qty:1});
      await client.query("INSERT INTO table_sessions(id,venue,table_no,space,items) VALUES($1,'STAY',$2,$3,$4)",
        [channel,seat,{seat,assigned:true,stay_pass_v:2,headcount:1,in_at:new Date(now).toISOString()},JSON.stringify(item)]);
    });
    const result=await Promise.allSettled([book('pos','S1'),book('kiosk','S2')]);
    assert.equal(result.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(result.find(x=>x.status==='rejected').reason.code,'ASSIGNED_FULL');
    assert.equal((await shared.snapshot(db,now)).left[24],0);
    assert.equal((await site.reserve(db,'assigned_24h',new Date(now))).error,'SOLD_OUT');
    assert.equal((await site.quote(db,'assigned_14h',new Date(now),300)).left,8);
    await site.expire(db,{kind:'plan',stay_hold:web.id});
    assert.equal((await shared.snapshot(db,now)).left[24],1);
  });
});
