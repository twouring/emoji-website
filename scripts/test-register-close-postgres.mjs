import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import crypto from 'node:crypto';

const require=createRequire(import.meta.url);
const {Pool}=require('pg');
const tableOrders=require('../lib/table-orders.js');
const posRegister=require('../lib/pos-register.js');
const posPaymentMethods=require('../lib/pos-payment-methods.js');
const posSpace=require('../lib/pos-space.js');
const posStaff=require('../lib/pos-staff.js');
const source=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const slice=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert.ok(i>=0&&j>i);return source.slice(i,j);};
const url=process.env.TEST_POSTGRES_URL;

test('真實 PostgreSQL 小連線池可並行關帳並釋放連線', {skip:!url,timeout:15000}, async()=>{
 const schema='close_test_'+crypto.randomBytes(6).toString('hex');
 const admin=new Pool({connectionString:url,max:1});
 await admin.query(`CREATE SCHEMA ${schema}`);
 const pool=new Pool({connectionString:url,max:2,connectionTimeoutMillis:1200,options:`-c search_path=${schema}`});
 try{
  await pool.query(`CREATE TABLE pos_registers(id text primary key,day date,venue text,opening_cash int,opened_at timestamptz,closed_at timestamptz,closed_by text,counted_cash int,expected_cash int,diff int,keep_cash int,take_cash int,denominations jsonb,close_note text,report jsonb);
   CREATE TABLE table_orders(id text,table_no text,items jsonb,amount int,payer jsonb,tappay jsonb,invoice jsonb,status text,paid_at timestamptz,session_id text);
   CREATE TABLE table_sessions(id text,table_no text,venue text,items jsonb,pickup_at timestamptz,pickup_placed_at timestamptz,shop_at timestamptz,created_at timestamptz,space jsonb,status text);
   CREATE TABLE site_content(key text,value text);
   CREATE TABLE pos_cash_moves(id text,type text,amount int,reason text,staff text,receipt_photo text,drawer text,created_at timestamptz,register_id text);
   CREATE TABLE pos_register_counts(id text,counted_cash int,expected_cash int,diff int,denominations jsonb,note text,counted_by text,created_at timestamptz,register_id text);
   CREATE TABLE pos_payment_methods(code text,label text,active boolean,pm_group text,created_at timestamptz);
   CREATE TABLE pos_staff(id text,name text,pin text,venues text,role text,note text,active boolean,created_at timestamptz,updated_at timestamptz);
   INSERT INTO pos_registers(id,day,venue,opening_cash,opened_at) VALUES('rg_a','2026-12-19','CAFE',3000,now()-interval '1 hour'),('rg_b','2026-12-19','BAR',3000,now()-interval '1 hour');
   INSERT INTO pos_staff(id,name,active,created_at) VALUES('st_test','測試人員',true,now());`);
  let handler,locked=0,releaseBarrier;const barrier=new Promise(r=>releaseBarrier=r);
  const rawConnect=pool.connect.bind(pool);
  const wrappedPool={connect:async()=>{const client=await rawConnect(),query=client.query.bind(client);client.query=async(...args)=>{const result=await query(...args);if(String(args[0]).includes('SELECT * FROM pos_registers WHERE id=$1 FOR UPDATE')){if(++locked===2)releaseBarrier();await barrier;}return result;};return client;}};
  const q=(...args)=>pool.query(...args);
  const ctx=vm.createContext({app:{post:(...a)=>handler=a.at(-1)},auth:0,adminOnly:0,requireDb:0,wrap:x=>x,pool:wrappedPool,q,tableOrders,posRegister,posPaymentMethods,posSpace,posStaff,MERGED_PAY_LABEL:{ctbc:'信用卡'},
   loadOpenRegister:async(req)=>({id:req.params.id}),Date,JSON,Set,Number,String,Array,Object,Error});
  vm.runInContext(slice('const dayRange=','async function ordersOfDay('),ctx);
  vm.runInContext(slice('async function openTablesBlockingClose(','async function loadOpenRegister('),ctx);
  vm.runInContext(slice('async function tipPayoutCashMoves(','/* 編輯／刪除臨時收支'),ctx);
  vm.runInContext(slice('async function paymentMethodsList(','async function activePaymentCodes('),ctx);
  vm.runInContext(slice('const STAFF_SEL=','const shiftRow='),ctx);
  vm.runInContext(slice('async function resolveOperator(','/* 識別碼以品牌'),ctx);
  vm.runInContext(slice("app.post('/api/admin/registers/:id/close'",'/* 重開'),ctx);
  const rows=(await pool.query('SELECT * FROM pos_registers ORDER BY id')).rows;
  const versions=[];
  for(const r of rows){const s=await ctx.registerSummary(r);versions.push({version:JSON.stringify([s.summary.expected,s.summary.opening_cash,s.summary.cash_in,s.summary.cash_out,s.sales.amount,s.summary.reconciliation_accounts]),accounts:s.summary.reconciliation_accounts});}
  const call=async(r,i)=>{let status=200,result;const res={status(n){status=n;return this;},json(v){result=v;return this;}};await handler({params:{id:r.id},auth:{},body:{reconciliation_version:versions[i].version,counted_cash:3000,cash_confirmed:true,operator_id:'st_test',accounts:Object.fromEntries(Object.entries(versions[i].accounts).map(([k,v])=>[k,{actual:v,confirmed:true}]))}},res);return {status,result};};
  const results=await Promise.all(rows.map(call));
  assert.deepEqual(results.map(x=>x.status),[200,200],JSON.stringify(results));
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM pos_registers WHERE closed_at IS NOT NULL')).rows[0].n,2);
  assert.equal(pool.waitingCount,0);
 }finally{await pool.end();await admin.query(`DROP SCHEMA ${schema} CASCADE`);await admin.end();}
});
