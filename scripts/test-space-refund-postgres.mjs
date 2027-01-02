// 只連工作區內獨立 PostgreSQL，Stripe 與發票使用測試替身。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url), {Pool}=require('pg');
const tableOrders=require('../lib/table-orders'), spaceRefund=require('../lib/space-refund');
const source=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const socket=process.env.VOID_TEST_PG_SOCKET, port=Number(process.env.VOID_TEST_PG_PORT||55439);
const gate=()=>{let release,signal;return {wait:new Promise(r=>release=r),entered:new Promise(r=>signal=r),release,signal};};

test('真 PostgreSQL：空間退單與關帳共用列鎖', {skip:!socket?'請設定隔離的 VOID_TEST_PG_SOCKET':false,timeout:30000},async t=>{
 assert.ok(fs.realpathSync(socket).startsWith('/workspace/local/.tmp/'));
 const schema='space_test_'+process.pid+'_'+Date.now(), admin=new Pool({host:socket,port,user:os.userInfo().username,database:'postgres'});
 const settings=(await admin.query("SELECT current_setting('data_directory') AS dir,current_setting('listen_addresses') AS listen")).rows[0];
 assert.ok(fs.realpathSync(settings.dir).startsWith('/workspace/local/.tmp/'));assert.equal(settings.listen,'');
 await admin.query(`CREATE SCHEMA ${schema}`);
 const pool=new Pool({host:socket,port,user:os.userInfo().username,database:'postgres',max:5,options:`-c search_path=${schema} -c statement_timeout=5000`});
 t.after(async()=>{await pool.end();await admin.query(`DROP SCHEMA ${schema} CASCADE`);await admin.end();});
 await pool.query(`CREATE TABLE table_sessions(id text primary key,table_no text,venue text,space jsonb,status text,updated_at timestamptz); CREATE TABLE table_orders(id text primary key,session_id text,items jsonb,amount int,status text,payer jsonb,paid_at timestamptz,invoice jsonb,void_reason text,voided_by text,voided_at timestamptz); CREATE TABLE pos_registers(id text primary key,venue text,opened_at timestamptz,closed_at timestamptz,closed_by text,counted_cash int,expected_cash int,diff int,keep_cash int,take_cash int,denominations jsonb,close_note text,report jsonb); CREATE TABLE entitlements(id text,source text,source_id text,activated_at timestamptz)`);
 const reset=async()=>{await pool.query(`TRUNCATE table_sessions,table_orders,pos_registers,entitlements; INSERT INTO pos_registers(id,venue,opened_at) VALUES('reg','STAY',now()-interval '2 hours'); INSERT INTO table_sessions VALUES('ts_test','E12','STAY','{"prepaid":true}','open',now()); INSERT INTO table_orders(id,session_id,items,amount,status,payer,paid_at,invoice) VALUES('to_test','ts_test','[{"venue":"STAY"}]',300,'done','{"method":"stripe","payment_intent":"pi_test"}',now()-interval '1 hour','{"status":"issued","number":"AB12345678"}')`);};
 let refunds=0,closeGate=null,invoiceGate=null;
 const stripe={refunds:{list:async()=>({data:[]}),create:async()=>{refunds++;return {id:'re_test',amount:30000,status:'succeeded'};}}};
 const routes=new Map(), ctx={app:{post:(p,...a)=>routes.set(p,a.at(-1))},auth:0,adminOnly:0,requireDb:0,superOrManagerPin:0,wrap:f=>f,ORDER_ID_RE:/^ts_/,pool,tableOrders,spaceRefund,stripe,actorOf:()=> 'test',SEL_ENT:'*',rowToEnt:r=>r||null,autoActivateAt:()=>null,spaceErr:(res,status,error)=>res.status(status).json({error}),reverseYanForOrder:async()=>({earn:0,redeem:0}),reverseWalletForOrder:async()=>0,invoiceCfg:()=>({}),noInvoiceCfg:()=>'',ezpayInvoice:{invalidInvoice:async(c,o,i)=>{if(invoiceGate){invoiceGate.signal();await invoiceGate.wait;}return {...i,status:'void'};}},loadOpenRegister:async()=>({id:'reg'}),regDay:x=>x,openTablesBlockingClose:async()=>{if(closeGate){closeGate.signal();await closeGate.wait;}return [];},registerSummary:async()=>{const o=(await pool.query("SELECT status FROM table_orders WHERE id='to_test'")).rows[0];return {summary:{expected:0,opening_cash:0,cash_in:0,cash_out:0,reconciliation_accounts:{}},sales:{amount:o.status==='void'?0:300},moves:[]};},posRegister:{closeRegister:()=>({counted_cash:0,expected_cash:0,diff:0,keep_cash:0,take_cash:0}),registerReport:()=>({})},resolveOperator:async()=>({name:'test'})};
 ctx.posSpace = require('../lib/pos-space');
 for(const path of ['/api/admin/orders/sessions/:id/space/refund','/api/admin/registers/:id/close']){const start=source.indexOf(`app.post('${path}'`);assert.ok(start>=0);vm.runInNewContext(source.slice(start,source.indexOf('\n}));',start)+6),ctx);}
 const call=async(path,body)=>{const res={code:200,status(n){this.code=n;return this;},json(b){this.body=b;return this;}};await routes.get(path)({params:{id:path.includes('registers')?'reg':'ts_test'},body,auth:{}},res);return res;};
 const close=()=>call('/api/admin/registers/:id/close',{reconciliation_version:JSON.stringify([0,0,0,0,300,{}])}), refund=()=>call('/api/admin/orders/sessions/:id/space/refund',{reason:'測試'});
 await t.test('關帳先持鎖，退單等待後拒絕且不退款',async()=>{await reset();refunds=0;closeGate=gate();const c=close();await closeGate.entered;let done=false;const r=refund().then(x=>(done=true,x));await new Promise(r=>setTimeout(r,150));assert.equal(done,false);closeGate.release();assert.equal((await c).code,200);assert.equal((await r).code,409);assert.equal(refunds,0);assert.equal((await pool.query("SELECT status FROM table_orders WHERE id='to_test'")).rows[0].status,'done');closeGate=null;});
 await t.test('退單先持鎖，關帳等待後拒絕過期快照',async()=>{await reset();refunds=0;invoiceGate=gate();const r=refund();await invoiceGate.entered;let done=false;const c=close().then(x=>(done=true,x));await new Promise(r=>setTimeout(r,150));assert.equal(done,false);invoiceGate.release();assert.equal((await r).code,200);assert.equal((await c).code,409);assert.equal(refunds,1);assert.equal((await pool.query("SELECT status FROM table_orders WHERE id='to_test'")).rows[0].status,'void');invoiceGate=null;});
});
