import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { userInfo } from 'node:os';
import { Pool } from 'pg';

const require = createRequire(import.meta.url);
const pass = require('../lib/stay-pass');
const { assertAssignedEntry } = require('../lib/assigned');
const site = require('../lib/stay-online');
const shared = require('../lib/stay-capacity');
const pos = require('../lib/pos-space');
const desk = require('../lib/pos-stay');
const tariffs = [[2,300,400],[4,400,500],[6,500,700],[8,600,900],
  [10,700,1050],[12,800,1200],[16,1000,1400],[20,1200,1600],[24,1400,1800]];
const at = clock => Date.parse('2027-01-02T' + clock + ':00+08:00');
const hour = 3600000;
const timetable = [
  [6,8,10,20], [4,6,8,16], [2,4,6,16], [2,4,12,24], [2,10,12,24], [8,10,20,24],
  [6,8,20], [4,6,16,20], [2,4,16], [2,12,16,24], [10,12,24], [8,10,12,20]
];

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
  assert.equal(pass.entryLimit(at('12:53'),12*hour).nextOpen,at('18:00'));
  assert.equal(pass.entryLimit(at('12:53'),8*hour),null);
  assert.equal(pass.entryLimit(at('14:00')-1,8*hour),null);
  assert.ok(pass.entryLimit(at('14:00'),8*hour));
  assert.equal(pass.entryLimit(at('14:00'),6*hour),null);
});

test('departure cutoffs include 06:00 and 18:00, never 12:00 or 22:00, even overnight', () => {
  for (const h of pass.HOURS) {
    const limit = departure => pass.entryLimit(departure - h*hour, h*hour);
    for (const [open,close,clean] of [['06:00','12:00','10:00'],['18:00','22:00','20:00']]) {
      const before = limit(at(open)-1);
      assert.equal(before.required, at(open));
      assert.equal(before.nextOpen, at(open)-h*hour);
      assert.equal(before.cleanFrom, at(clean));
      assert.equal(before.cleanTo, at(close));
      assert.equal(limit(at(open)),null);
      assert.equal(limit(at(close)-1),null);
      assert.ok(limit(at(close)));
    }
  }
  assert.equal(pass.cleanUntil({out_at:at('06:00'),stay_pass_v:2}),Infinity);
  assert.equal(pass.nextSeatOpening(at('06:00')),at('12:00'));
  assert.equal(pass.nextSeatOpening(at('18:00')),at('22:00'));
});

// Exercise the shared member-app / website list renderer against the actual
// database quote. Only the browser's fetch transport, DOM and timers are stubs.
const entryScript = fs.readFileSync(new URL('../public/brand-sites/stay-entry.js',import.meta.url),'utf8');
async function memberButtons(time, quote) {
  const buttons = pass.plans.map(plan => {
    const rate = {}, status = {};
    return { dataset:{plan}, isConnected:true, rate, status, getAttribute:()=>null,
      querySelector:key=>key==='[data-rate]' ? rate : status };
  });
  let requested;
  const ctx = { window:{}, document:{addEventListener(){}}, setTimeout(){}, clearTimeout(){},
    Date:class extends Date { static now(){return time;} },
    async fetch(path) {
      requested = new URL(path,'https://example.test');
      return {ok:true,status:200,json:async()=>quote};
    } };
  vm.runInNewContext(entryScript,ctx);
  await ctx.window.StayEntry.bindHours({querySelectorAll:()=>buttons},'zh');
  assert.equal(requested.pathname,'/api/stay/assigned');
  assert.equal(requested.searchParams.get('all'),'1');
  assert.equal(requested.searchParams.get('entry_at'),new Date(time).toISOString());
  return buttons;
}

const kioskRoot = process.env.STAY_KIOSK_DIR;
const socket = process.env.STAY_BAGS_TEST_SOCKET;
test('shared DB: online holds, POS, kiosk check-in, upgrades, concurrent cap and cleaning', {
  skip: !socket || !kioskRoot, timeout:30000
}, async t => {
  assert.ok(socket.startsWith(fs.realpathSync('/tmp') + '/') && fs.realpathSync(socket) === socket);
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
  let now = at('00:00');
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
  await t.test('website, member App, POS and kiosk agree all day, including closed durations and the next tariff', async () => {
    const times = Array.from({length:24},(_,h)=>String(h).padStart(2,'0')+':00');
    times.push('00:15','02:30','02:59','03:59','04:37','05:59','07:59','08:30','09:59','10:15',
      '12:53','14:01','15:59','16:20','17:59','18:40','19:59','20:15','22:20','23:59');
    for (const hm of times.sort()) {
      const atTime = at(hm);
      const [online, point, catalog] = await Promise.all([
        site.quote(db,'assigned_2h',new Date(atTime),300,true),
        shared.snapshot(db,atTime).then(pos.stayCatalog),
        inventory.readCatalog(db,atTime)
      ]);
      const buttons = await memberButtons(atTime,online);
      const kioskPlans = catalog.plans.filter(v=>v.floor===2);
      assert.deepEqual(kioskPlans.map(p=>p.hours),pass.HOURS,hm);
      assert.deepEqual(point.plans.map(p=>p.hours),pass.HOURS,hm);
      assert.deepEqual(online.options.map(p=>p.plan),pass.plans,hm);
      assert.deepEqual(catalog.plans.filter(v=>v.floor===3).map(v=>v.price),[250,400]);
      const peak = hm < '06:00' || hm >= '18:00'; // Saturday in Taipei
      assert.deepEqual([online.peak,point.peak,catalog.peak],[peak,peak,peak],hm);
      const slot = Math.floor(Number(hm.slice(0,2))/2);
      for (const [i,[hours,standard,busy]] of tariffs.entries()) {
        const web = online.options[i], counter = point.plans[i], machine = kioskPlans[i], app = buttons[i];
        const label = hm + ' ' + hours + 'h';
        const allowed = timetable[slot].includes(hours);
        assert.deepEqual([web.allowed,!counter.reason,machine.allowed,!app.disabled],Array(4).fill(allowed),label);
        assert.deepEqual([web.price,counter.price,machine.price],Array(3).fill(peak ? busy : standard),label);
        assert.equal(app.dataset.state,allowed ? 'available' : 'cleaning',label);
        if (allowed) {
          const items = orders.posAddLine([],menu,{item_id:counter.id,qty:1});
          items[0].order_id = 'paid';
          const session = {venue:'STAY',space:{in_at:new Date(atTime).toISOString(),stay_pass_v:2},items};
          const posChoice = pos.stayChoices(session,atTime), kioskChoice = kpos.stayChoices(session,atTime);
          assert.equal(kioskChoice.upgrade_id,posChoice.upgrade_id,label);
          assert.equal(kioskChoice.upgrade_hours ?? null,posChoice.upgrade_hours ?? null,label);
        }
        let price = web.price;
        if (!allowed) {
          const nextSlot = slot + 1 + timetable.slice(slot + 1).concat(timetable)
            .findIndex(open => open.includes(hours));
          assert.ok(nextSlot > slot && nextSlot <= slot + 12,label);
          const next = at('00:00') + nextSlot * 2 * hour;
          // Saturday 18:00–Sunday 06:00 and the tail of Friday's peak window.
          const nextPeak = next < at('06:00') || (next >= at('18:00') && next < at('06:00') + 24*hour);
          price = nextPeak ? busy : standard;
          assert.deepEqual([web.reason,counter.reason],['CLEANING_LIMIT','cleaning'],label);
          assert.deepEqual([Date.parse(web.next_open),counter.next,machine.limit?.nextOpen],Array(3).fill(next),label);
          assert.deepEqual([web.next_peak,machine.nextPeak],[nextPeak,nextPeak],label);
          const rate = catalog.rates[machine.nextPeak ? 'peak' : 'normal'][i];
          assert.deepEqual([web.next_price,counter.nextPrice,rate],Array(3).fill(price),label);
          const time = String(nextSlot*2 % 24).padStart(2,'0') + ':00';
          assert.equal(app.status.textContent,(nextSlot >= 12 ? '明日 ' : '') + time + ' 開放',label);
        }
        assert.ok(app.rate.textContent.endsWith('NT$' + price.toLocaleString('en-US')),label);
      }
    }
  });

  async function bookAndEnter(id,hours,price,start,arrive) {
    now = start;
    t.mock.timers.setTime(now);
    const plan = pass.planOf(hours), entryAt = new Date(start);
    assertAssignedEntry(plan,entryAt);
    const quote = await site.quote(db,plan,entryAt,300);
    assert.deepEqual([quote.allowed,quote.price],[true,price]);
    const r = await site.reserve(db,plan,entryAt);
    assert.ok(r.id);
    assert.equal((await shared.snapshot(db,now)).left[hours],9);
    const paid = {id:'cs_'+id,metadata:{kind:'plan',plan,stay_hold:r.id,stay_pass_v:'2'}};
    const entitlement = 'pass_'+id, payment = 'payment_'+id;
    const ticket = orders.posAddLine([],menu,{item_id:pass.itemId(hours,quote.peak),qty:1})
      .map(l=>({...l,order_id:payment}));
    assert.equal(ticket[0].price,price);
    const space = {member_id:'user',entitlement,prepaid:true,headcount:1,seat:'',assigned:true,stay_pass_v:2};
    await tx(async client => {
      assert.equal(await site.checkPaid(client,paid,entryAt),'ok');
      await client.query("INSERT INTO entitlements VALUES ($1,'user','stripe',$2,$3,$4,$4,$5,NULL)",
        [entitlement,paid.id,plan,entryAt,new Date(start+hours*hour)]);
      await client.query("INSERT INTO table_sessions(id,venue,table_no,user_id,space,items) VALUES($1,'STAY','E01','user',$2,$3)",
        [id,space,JSON.stringify(ticket)]);
      await client.query("INSERT INTO table_orders VALUES($1,$2,'E01',$3,'done',$4)",[payment,id,{stripe_session:paid.id},price]);
    });
    assert.equal(await tx(c=>site.checkPaid(c,paid,entryAt)),'already');
    now = arrive;
    t.mock.timers.setTime(now);
    const scan = await tx(client=>service.enterPass(client,{userId:'user',passId:entitlement,floor:2,seat:'A3',
      device:{id:'test'},now,uid:()=>randomUUID(),menu,tokenIat:123}));
    assert.equal(scan.session.table_no,'S1');
    assert.equal((await shared.snapshot(db,now)).left[hours],9);
    assert.equal(scan.session.items[0].price,price);
    assert.equal(scan.session.space.in_at,entryAt.toISOString());
    assert.equal(scan.end,start+hours*hour);
    return scan;
  }

  for (const [id,start,arrival,end] of [
    ['dawn','04:37','04:38','10:37'],
    ['boundary','05:59','06:01','11:59'],
  ]) {
    await t.test(start+' peak booking keeps its NT$700 price and '+end+' expiry when scanned at '+arrival,async () => {
      const scan = await bookAndEnter(id,6,700,at(start),at(arrival));
      assert.equal(scan.session.space.kiosk_entered_at,new Date(at(arrival)).toISOString());
      assert.equal(scan.end,at(end));
      const out_at = new Date(at(arrival)+10*60000).toISOString();
      t.mock.timers.setTime(at(arrival)+15*60000);
      await q("UPDATE table_sessions SET status='closed',space=space || $1 WHERE id=$2",[{out_at,cleaning_required:true},id]);
      await tx(c=>desk.cleaned(c,{id,seat:'S1',out_at},'test'));
    });
  }

  await t.test('website paid 2h → kiosk admission → POS upgrade by NT$500 → verified cleaning',async () => {
    const scan = await bookAndEnter('visit',2,300,at('08:30'),at('08:30'));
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
    assert.equal((await site.quote(db,'assigned_10h',new Date(now),300)).left,8);
    await site.expire(db,{kind:'plan',stay_hold:web.id});
    assert.equal((await shared.snapshot(db,now)).left[24],1);
  });
});
