import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import vm from 'node:vm';

const require=createRequire(import.meta.url);
const {Pool}=require('pg');
const posSpace=require('../lib/pos-space');
const posStay=require('../lib/pos-stay');
const posCapacity=require('../lib/stay-capacity');
const tableOrders=require('../lib/table-orders');
const pass=require('../lib/stay-pass');
const cfg=posSpace.normalizeSettings({},'STAY');
const menuDoc=JSON.stringify({version:1,items:posSpace.STAY_ITEMS});
const menu=tableOrders.menuIndex(menuDoc,'STAY',{posOnly:true});
const start=Date.parse('2027-01-02T00:00:00+08:00');

test('POS 九種票價、清潔鎖與二樓補差額，逐分鐘覆核週六兩段尖峰',()=>{
  const expected=[[6,8,10,20], [4,6,8,16], [2,4,6,16], [2,4,12,24], [2,10,12,24], [8,10,20,24],
  [6,8,20], [4,6,16,20], [2,4,16], [2,12,16,24], [10,12,24], [8,10,12,20]];
  const upgrades = {2:12,10:24};
  for(let minute=0;minute<1440;minute++){
    const now=start+minute*60000;
    const peak=minute<360||minute>=1080;
    const catalog=posSpace.stayCatalog({rows:[],blocked:[],now,cfg,left:Object.fromEntries(pass.HOURS.map(h=>[h,10]))});
    const open=catalog.plans.filter(p=>!p.reason);
    assert.deepEqual(open.map(p=>p.hours),expected[Math.floor(minute/120)]);
    assert.equal(catalog.peak,peak);
    for(const p of catalog.plans){
      const ticket=menu.get(p.id);
      assert.equal(ticket.price,p.price);
      if(p.reason){
        assert.equal(p.reason,'cleaning');
        assert.ok(p.next>now);
        assert.throws(()=>posStay.validateTicket(ticket,now),/清潔/);
        continue;
      }
      assert.equal(posStay.validateTicket(ticket,now),p.hours);
      const s={venue:'STAY',space:{seat:'S1',headcount:1,stay_pass_v:2,in_at:new Date(now).toISOString()},
        items:tableOrders.posAddLine([],menu,{item_id:p.id,qty:1})};
      s.items[0].order_id='paid';
      const o=posSpace.stayChoices(s,now);
      assert.throws(()=>posSpace.addStayHour(s,menu,tableOrders,'test',0));
      const target = open.find(plan=>plan.hours===upgrades[p.hours]);
      if(!target){assert.equal(o.upgrade_id,null);continue;}
      assert.equal(o.upgrade_id,pass.upgradeId(p.hours,target.hours,peak));
      const next=posSpace.addStayUpgrade(s,menu,tableOrders,'test',o.upgrade_id,now);
      assert.equal(posSpace.planMinutes(next),target.hours*60);
      assert.equal(next.at(-1).price+p.price,target.price);
      assert.equal(posSpace.stayChoices({...s,items:next},now).upgrade_id,null);
    }
  }
});

test('POS 只遷移二樓單次票，重跑不新增或覆蓋現場下架狀態',()=>{
  const rows=structuredClone(posSpace.STAY_ITEMS.filter(it=>![pass.itemId(8,false),pass.upgradeId(2,12,true)].includes(it.id)));
  const old=rows.find(it=>it.id===pass.itemId(6,false));
  const third=rows.find(it=>it.id===posSpace.STAY_PLAN_ITEMS.day_4h);
  Object.assign(old,{published:false,price:10,zh:'舊名'});
  third.price=999;
  assert.equal(posSpace.alignStayPasses(rows).length,3);
  assert.equal(old.price,500);
  assert.equal(old.published,false);
  assert.equal(third.price,999);
  assert.deepEqual(posSpace.alignStayPasses(rows),[]);
});

const publicSeats=['S2','S3','S4','S5','S7','S8','S9','S10'];
const separated=posSpace.mergeSettings(cfg,{seats:publicSeats,reserved_seats:['S1','S6']},'STAY');
test('保留位由店長明確設定，停用席位不自動成為保留位',()=>{
  assert.deepEqual(posSpace.normalizeSettings({seats:publicSeats},'STAY').reserved_seats,[]);
  assert.deepEqual(posSpace.mergeSettings(separated,{warn_min:5},'STAY').reserved_seats,['S1','S6']);
  assert.deepEqual(posSpace.mergeSettings(separated,{reserved_seats:['S1','S2','S11','E01']},'STAY').reserved_seats,['S1']);
  assert.equal(posSpace.mergeSettings(cfg,{reserved_seats:['S1']},'REST').reserved_seats,undefined);
  const cat=posSpace.stayCatalog({rows:[],blocked:[],now:start+8.5*3600000,cfg:separated,left:{}});
  assert.deepEqual(cat.reserved,[{seat:'S1',label:'A3'},{seat:'S6',label:'B3'}]);
  assert.equal(cat.plans.find(p=>p.hours===2).reason,'sold');
  assert.equal(cat.reserved_plans.find(p=>p.hours===2).reason,null);
});

const source=readFileSync(new URL('../server.js',import.meta.url),'utf8');
function routeCode(start,stop){
  const a=source.indexOf(start),b=source.indexOf(stop,a);
  assert.ok(a>=0&&b>a);
  return source.slice(a,b);
}

// Exercise production POS handlers, transactions and catalog against an empty private schema.
// No online payment, kitchen, receipt or external notification services.
test('POS 交易整合：入場、補差額、退場、清潔確認、官網票報到、24h 同時搶位', {skip:!process.env.TEST_POSTGRES_URL},async t=>{
  const schema='pos_pass_test_'+randomBytes(6).toString('hex');
  const opts={connectionString:process.env.TEST_POSTGRES_URL};
  const admin=new Pool({...opts,max:1});
  const pool=new Pool({...opts,options:'-c search_path='+schema+' -c statement_timeout=5000'});
  t.after(async()=>{await pool.end();try{await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');}finally{await admin.end();}});
  await admin.query('CREATE SCHEMA '+schema);
  const q=pool.query.bind(pool);
  assert.equal((await q('select current_schema() as s')).rows[0].s,schema);
  await q(`CREATE TABLE table_sessions(id TEXT PRIMARY KEY, table_no TEXT, status TEXT DEFAULT 'open', items JSONB DEFAULT '[]',
    created_at TIMESTAMPTZ DEFAULT now(),updated_at TIMESTAMPTZ DEFAULT now(), opened_by_staff_id TEXT,
    opened_by_staff_name TEXT, pay_requests JSONB DEFAULT '[]', party_votes JSONB, venue TEXT,space JSONB);
    CREATE TABLE table_orders(id TEXT PRIMARY KEY,session_id TEXT,table_no TEXT,items JSONB,amount INT,payer JSONB,
      invoice JSONB,status TEXT,paid_at TIMESTAMPTZ DEFAULT now(),done_at TIMESTAMPTZ,user_id TEXT);
    CREATE TABLE linepay_payments(id TEXT,session_id TEXT,state TEXT);
    CREATE TABLE site_content(key TEXT PRIMARY KEY,value TEXT,updated_at TIMESTAMPTZ);
    CREATE TABLE entitlements(id TEXT PRIMARY KEY,user_id TEXT,plan TEXT,purchased_at TIMESTAMPTZ,activated_at TIMESTAMPTZ,
      starts_at TIMESTAMPTZ,ends_at TIMESTAMPTZ,source TEXT,source_id TEXT);`);
  const routes=new Map();
  const noop=async()=>{};
  let now=start+8.5*3600000;
  t.mock.timers.enable({apis:['Date'],now});
  class Clock extends Date {
    constructor(...args){super(...(args.length?args:[now]));}
    static now(){return now;}
  }
  const ctx=vm.createContext({
    Date:Clock,pool,q,tableOrders,posStay,posSpace,posCapacity,...require('../lib/assigned'),
    app:{post:(url,...handlers)=>routes.set(url,handlers.at(-1))},wrap:fn=>fn,auth:null,adminOnly:null,requireDb:null,
    spaceVenue:req=>req.auth.brands[0],spaceErr:(res,status,error)=>res.status(status).json({error}),
    contentValue:async()=>menuDoc,spaceSettingsOf:async()=>cfg,stayBusy:async()=>[],counterDevice:async()=>({label:'POS'}),
    resolveOperator:async()=>({id:'test',name:'test'}),uid:p=>p+randomBytes(8).toString('hex'),ORDER_ID_RE:/^ts_/,
    actorOf:()=>'',activePaymentCodes:async()=>[],registersOpenMap:async()=>({}),posPaymentMethods:{groupsOf:()=>null},
    posRegister:{checkoutAllowed:()=>({warning:''})},ezpayInvoice:{invoiceForm:()=>({})},storeInvoiceResult:noop,
    refundAppRedeems:noop,chargeAppRedeems:noop,stockConsume:noop,stockRestore:noop,inventoryConsume:noop,inventoryRestore:noop,
    posInventory:{restorableRemoved:()=>[]},kitchenPrint:{enqueue:noop},loadSession:noop,publicSession:()=>({ok:true}),
  });
  vm.runInContext([
    routeCode('async function mutateItems(', "app.post('/api/orders/:id/items'"),
    routeCode("app.post('/api/admin/orders/sessions/:id/checkout'", "app.post('/api/admin/orders/:id/invoice/issue'"),
    routeCode("app.post('/api/admin/orders/space/cleaned'", "app.post('/api/admin/orders/space/scan'"),
    routeCode("app.post('/api/admin/orders/sessions/:id/space/checkin'", "app.post('/api/admin/orders/sessions/:id/space/refund'"),
  ].join('\n'),ctx);
  async function call(path,body={},id,expected=200){
    t.mock.timers.setTime(now);
    const res={code:200,status(n){this.code=n;return this;},json(data){this.data=data;}};
    const route='/api/admin/orders/'+(id?'sessions/:id/':'')+path;
    await routes.get(route)({params:{id},auth:{brands:['STAY']},body},res);
    if(expected)assert.equal(res.code,expected,route+' '+JSON.stringify(res.data));
    return res;
  }
  const enter=(seat,h,expected=201)=>call('space/entries',{seat,item_id:pass.itemId(h,pass.isPeakEntry(now))},null,expected);
  const pay=(id,code)=>call('checkout',{method:'cash',received:2000},id,code);
  const cat=async()=>posSpace.stayCatalog(await posCapacity.snapshot(pool,now));
  const row=async id=>(await q('SELECT * FROM table_sessions WHERE id=$1',[id])).rows[0];
  await t.test('保留位須明確選擇，開單、結帳、升級、清潔都不改公售名額',async()=>{
    await q("INSERT INTO site_content(key,value) VALUES('pos_mode:STAY',$1)",[JSON.stringify(separated)]);
    ctx.spaceSettingsOf=async()=>separated;
    const sell=(seat,h,expected=201)=>call('space/entries',{seat,reserved:true,item_id:pass.itemId(h,pass.isPeakEntry(now))},null,expected);
    await enter('S1',2,400);
    await sell('S2',2,400);
    await sell('S1',4,409);
    await call('space/entries',{seat:'S1',reserved:true,item_id:posSpace.STAY_PLAN_ITEMS.assigned_month},null,400);
    await call('space/entries',{seat:'S1',reserved:true,item_id:posSpace.STAY_PLAN_ITEMS.day_4h},null,400);
    await assert.rejects(posCapacity.checkAssigned(pool,{seat:'S1',now,end:now+2*3600000,reserved:true}),{code:'INVALID_SEAT'});
    const race=await Promise.all([sell('S1',2,null),sell('S1',2,null)]);
    assert.deepEqual(race.map(r=>r.code).sort(),[201,409]);
    const id=race.find(r=>r.code===201).data.id;
    assert.equal((await row(id)).space.pos_reserved,true);
    assert.equal((await pay(id)).data.amount,300);
    await call('space/extend',{item_id:pass.upgradeId(2,12,false)},id);
    assert.equal((await pay(id)).data.amount,500);
    assert.equal((await posCapacity.snapshot(pool,now)).left[2],8);
    assert.match(posSpace.moveCheck(await row(id),'S3',{cfg:separated,venue:'STAY'}),/保留位/);
    now+=60000;
    await call('space/leave',{},id);
    await sell('S1',2,409);
    await call('space/cleaned',{...(await cat()).cleaning.S1,seat:'S1'});
    assert.equal((await cat()).blocked.includes('S1'),false);
    assert.deepEqual((await posCapacity.snapshot(pool,now)).cfg.seats,publicSeats);
    await enter('S1',2,400);
    for(const seat of publicSeats) await enter(seat,2);
    assert.equal((await posCapacity.snapshot(pool,now)).left[2],0);
    await sell('S1',2);
    await sell('S6',2);
    await q('DELETE FROM table_sessions');
    now=start+10.5*3600000;
    const daily=await Promise.all([sell('S1',24,null),sell('S6',24,null),enter('S2',24,null)]);
    assert.deepEqual(daily.map(r=>r.code).sort(),[201,201,409]);
    assert.equal((await cat()).reserved_plans.find(p=>p.hours===24).reason,'sold');
    assert.equal((await cat()).plans.find(p=>p.hours===24).reason,'sold');
    await q('DELETE FROM table_sessions');
    await q("DELETE FROM site_content WHERE key='pos_mode:STAY'");
    ctx.spaceSettingsOf=async()=>cfg;
    now=start+8.5*3600000;
  });
  await enter('S1',4,409);
  const {data:{id}}=await enter('S1',2);
  await enter('S1',2,409);
  assert.equal((await pay(id)).data.amount,300);
  now+=60000;
  await call('space/extend',{item_id:pass.upgradeId(2,12,false)},id);
  assert.equal((await pay(id)).data.amount,500);
  assert.equal(posSpace.planMinutes((await row(id)).items),720);
  await call('space/leave',{},id);
  const record=(await cat()).cleaning.S1;
  assert.equal(record.id,id);
  await enter('S1',2,409);
  await call('space/cleaned',{...record,seat:'S2'},null,409);
  await call('space/cleaned',{...record,seat:'S1'});
  await call('space/cleaned',{...record,seat:'S1'},null,409);
  assert.equal((await cat()).blocked.includes('S1'),false);
  const {data:{id:late}}=await enter('S1',2);
  now=start+10*3600000;
  await pay(late,409);
  assert.equal((await row(late)).space.in_at,null);
  const booked=tableOrders.posAddLine([],menu,{item_id:pass.itemId(8,false),qty:1});
  booked[0].order_id='online';
  await q("INSERT INTO table_sessions(id,table_no,venue,items,space) VALUES('ts_online','E01','STAY',$1,$2)",
    [JSON.stringify(booked),JSON.stringify({member_id:'user',entitlement:'en',prepaid:true,assigned:true,stay_pass_v:2})]);
  await q("INSERT INTO table_orders(id,session_id,payer,status) VALUES('online','ts_online','{}','paid')");
  await q("INSERT INTO entitlements(id,user_id,plan,starts_at,ends_at) VALUES('en','user','assigned_8h',$1,$2)",
    [new Date(start+12*3600000),new Date(start+20*3600000)]);
  await call('space/checkin',{seat:'S5'},'ts_online',409);
  now=start+12.25*3600000;
  const checked=await call('space/checkin',{seat:'S5'},'ts_online');
  assert.equal(Date.parse(checked.data.space_started.due_at),start+20*3600000);
  await call('space/checkin',{seat:'S6'},'ts_online',404);
  now=start+20.5*3600000;
  const race=await Promise.all(['S2','S3','S4'].map(seat=>enter(seat,24,null)));
  assert.deepEqual(race.map(r=>r.code).sort(),[201,201,409]);
  assert.equal((await cat()).plans.find(p=>p.hours===24).reason,'sold');
});

test('停售 14 小時與 4 升 14，舊票仍能入場，10 升 24 按原票補差額',()=>{
  const retired=[pass.itemId(14,false),pass.itemId(14,true),pass.upgradeId(4,14,false),pass.upgradeId(4,14,true)];
  const rows=retired.map(id=>({id,venue:'STAY',cat:'SPACE',published:true}));
  posSpace.alignStayPasses(rows);
  assert.ok(rows.filter(it=>retired.includes(it.id)).every(it=>it.published===false));
  assert.deepEqual(posSpace.alignStayPasses(rows),[]);
  const local=tableOrders.menuIndex(JSON.stringify({version:1,items:rows}),'STAY',{posOnly:true});
  for(const id of retired) assert.ok(!local.has(id));
  const now=start+20*3600000;
  const issued=posSpace.issuedTicket(local,pass.itemId(14,true));
  assert.equal(issued.space_minutes,840);
  assert.throws(()=>posStay.validateTicket(issued,now),/票價/);
  for(const [hours,price] of [[10,1000],[10,1050],[14,1300]]){
    const items=tableOrders.posAddLine([],local,{item_id:pass.itemId(hours,true),qty:1});
    Object.assign(items[0],{order_id:'paid',price});
    const s={venue:'STAY',space:{in_at:new Date(now).toISOString(),stay_pass_v:2},items};
    const next=posSpace.addStayUpgrade(s,local,tableOrders,'test',pass.upgradeId(hours,24,true),now);
    assert.equal(next.at(-1).price,1800-price);
    assert.equal(posSpace.planMinutes(next),1440);
  }
});
