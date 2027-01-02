import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const require=createRequire(import.meta.url);
const {Pool}=require('pg');
const {completePrepaid}=require('../lib/stay-prepaid-completion');
const actor='admin-api-key', reason='店家確認已使用完畢，補登入場單';
const updated_at='2026-12-31T04:00:00.000Z';
const entry=n=>({id:'ts_'+String(n).padStart(16,'0'),order_id:'to_'+String(n).padStart(16,'0'),updated_at});
const complete=(pool,entries)=>completePrepaid(pool,{entries,actor,reason});

test('補登限已登入的超級管理員確認，並列入 POS 操作紀錄',()=>{
  const server=readFileSync(new URL('../server.js',import.meta.url),'utf8');
  const path='/orders/space/complete-prepaid';
  const route=server.split("app.post('/api/admin"+path+"',")[1].split('\n}));')[0];
  assert.match(route,/^auth,adminOnly,superOnly,requireDb,/);
  assert.match(route,/pinVenue\(req,venue\)!=='STAY'\|\|confirm_used!==true/);
  assert.match(route,/req\.posLogDetail=/);
  const check=route.slice(route.indexOf('const webAdmin='),route.indexOf('  if(!actor)'));
  const identity=(auth,pos=false)=>vm.runInNewContext(check+'\nactor',{
    req:{auth},isPosHost:()=>pos,actorOf:a=>a.pin_operator?.name||''
  });
  const web={super:true,sub:'admin-id'};
  assert.equal(identity(web),'官網超級管理員');
  assert.equal(identity(web,true),'');
  assert.equal(identity({...web,super:false}),'');
  assert.equal(identity({...web,mcp:'STAY'}),'');
  assert.equal(identity({...web,pin_operator:{name:'經手人'}},true),'經手人');
  assert.equal(require('../lib/pos-log').describe('POST',path),'線上預付補登已使用完畢');
});

test('線上預付補登拒絕批次內重複的入場單',async()=>{
  await assert.rejects(complete(null,[entry(1),entry(1)]),{status:400});
});

test('三樓已付補登只關閉指定入場單，不改金流、不捏造進出時間', {skip:!process.env.TEST_POSTGRES_URL},async t=>{
  const pool=new Pool({connectionString:process.env.TEST_POSTGRES_URL,max:1,
    options:'-c search_path=pg_temp -c statement_timeout=5000'});
  t.after(()=>pool.end());
  const q=pool.query.bind(pool);
  await q(`CREATE TEMP TABLE table_sessions(id TEXT PRIMARY KEY,table_no TEXT,venue TEXT,items JSONB,
      status TEXT,space JSONB,updated_at TIMESTAMPTZ);
    CREATE TEMP TABLE table_orders(id TEXT PRIMARY KEY,session_id TEXT,table_no TEXT,items JSONB,
      payer JSONB,amount INT,status TEXT,paid_at TIMESTAMPTZ);`);
  async function seed(n,extraSpace={},extraPayer={},item='m_stay_space_entry_4_hours'){
    const {id,order_id}=entry(n),table='E0'+n;
    const items=JSON.stringify([{line:'l'+n,venue:'STAY',qty:1,price:200,space_role:'plan',
      space_minutes:240,item_id:item,order_id}]);
    const space={prepaid:true,online:true,in_at:null,out_at:null,headcount:1,seat:'',...extraSpace};
    const payer={online:true,method:'stripe',stripe_session:'cs_test_'+n,...extraPayer};
    await q("INSERT INTO table_sessions VALUES($1,$2,'STAY',$3,'open',$4,$5)",[id,table,items,space,updated_at]);
    await q("INSERT INTO table_orders VALUES($1,$2,$3,$4,$5,200,'done',$6)",[order_id,id,table,items,payer,updated_at]);
  }
  await seed(1);
  await seed(2);
  await seed(3,{prepaid:false,in_at:updated_at});
  await seed(4,{assigned:true},{},'m_stay_space_assigned_4_hours');
  await seed(5,{},{online_refund:{status:'succeeded'}});
  await seed(6); // 同樣符合條件，但不在本批清單。
  // 舊票可能票面 200、實收 250。維持原本已付金額。
  await q('UPDATE table_orders SET amount=250 WHERE id=$1',[entry(2).order_id]);
  const sessions=async()=>(await q('SELECT * FROM table_sessions ORDER BY id')).rows;
  const orders=async()=>(await q('SELECT * FROM table_orders ORDER BY id')).rows;
  const before=await sessions(),paid=await orders();
  for(const invalid of [entry(3),entry(4),entry(5),{...entry(2),order_id:entry(6).order_id},
    {...entry(2),updated_at:'2026-12-30T04:00:00.000Z'}]){
    await assert.rejects(complete(pool,[entry(1),invalid]),{status:409});
    assert.deepEqual(await sessions(),before);
    assert.deepEqual(await orders(),paid);
  }

  const batch=[entry(1),entry(2)];
  const {count,amount}=await complete(pool,batch);
  assert.deepEqual({count,amount},{count:2,amount:450});
  const after=await sessions();
  assert.deepEqual(after.slice(2),before.slice(2));
  for(const [i,row] of after.slice(0,2).entries()){
    assert.equal(row.status,'closed');
    assert.deepEqual(row.items,before[i].items);
    assert.equal(row.table_no,before[i].table_no);
    const {at,by,reason:note}=row.space.completed_used;
    assert.ok(Number.isFinite(Date.parse(at)));
    assert.equal(by,actor);
    assert.equal(note,reason);
    assert.deepEqual(row.space,{...before[i].space,prepaid:false,completed_used:row.space.completed_used});
  }
  await assert.rejects(complete(pool,batch),{status:409});
  assert.deepEqual(await sessions(),after);
  assert.deepEqual(await orders(),paid);
});
