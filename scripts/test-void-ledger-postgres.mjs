// 真 PostgreSQL 整合測試：僅允許指定的本機 Unix socket，使用獨立暫存 schema；金流與發票皆為測試替身。
// 以 PostgreSQL 17 建立隔離叢集：initdb -D /workspace/local/.tmp/void-pg-data --auth=trust
// pg_ctl -D /workspace/local/.tmp/void-pg-data -l /workspace/local/.tmp/void-pg.log -o '-k /workspace/local/.tmp/void-pg-socket -c listen_addresses= -p 55439' start
// 須先建立 socket 目錄，再執行 VOID_TEST_PG_SOCKET=/workspace/local/.tmp/void-pg-socket node --test scripts/test-void-ledger-postgres.mjs
// 完畢以 pg_ctl -D /workspace/local/.tmp/void-pg-data stop 停止測試叢集，切勿指定正式資料庫。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url), {Pool}=require('pg');
const tableOrders=require('../lib/table-orders'), onlineRefund=require('../lib/online-refund');
const socket=process.env.VOID_TEST_PG_SOCKET, port=Number(process.env.VOID_TEST_PG_PORT||55439);
const source=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const gate=()=>{let release,entered;return {wait:new Promise(r=>release=r),entered:new Promise(r=>entered=r),release,signal:()=>entered()};};

test('真 PostgreSQL：作廢與關帳競爭及退款後發票失敗重試',{skip:!socket?'請設定隔離的 VOID_TEST_PG_SOCKET':false,timeout:30000},async t=>{
 assert.ok(fs.realpathSync(socket).startsWith('/workspace/local/.tmp/'),'僅允許工作區內隔離 socket');
 const schema='void_test_'+process.pid+'_'+Date.now(), admin=new Pool({host:socket,port,user:os.userInfo().username,database:'postgres',max:5});
 const settings=(await admin.query("SELECT current_setting('data_directory') AS dir,current_setting('listen_addresses') AS listen")).rows[0];
 assert.ok(fs.realpathSync(settings.dir).startsWith('/workspace/local/.tmp/'),'資料庫必須是工作區內的隔離測試叢集');
 assert.equal(settings.listen,'','測試伺服器不得啟用 TCP');
 await admin.query(`CREATE SCHEMA ${schema}`);
 const pool=new Pool({host:socket,port,user:os.userInfo().username,database:'postgres',max:5,options:`-c search_path=${schema} -c statement_timeout=5000`});
 t.after(async()=>{await pool.end();await admin.query(`DROP SCHEMA ${schema} CASCADE`);await admin.end();});
 await pool.query(`CREATE TABLE table_sessions(id text primary key,items jsonb,status text,updated_at timestamptz); CREATE TABLE table_orders(id text primary key,session_id text,table_no text,items jsonb,amount int,status text,payer jsonb,paid_at timestamptz,tappay jsonb,invoice jsonb,void_reason text,voided_by text,voided_at timestamptz); CREATE TABLE pos_registers(id text primary key,venue text,opened_at timestamptz,closed_at timestamptz,closed_by text,counted_cash int,expected_cash int,diff int,keep_cash int,take_cash int,denominations jsonb,close_note text,report jsonb); CREATE TABLE linepay_payments(id text,session_id text,state text)`);
 const reset=async(invoice=false)=>{await pool.query('TRUNCATE table_sessions,table_orders,pos_registers,linepay_payments');await pool.query(`INSERT INTO pos_registers(id,venue,opened_at) VALUES('reg','CAFE',now()-interval '2 hours'); INSERT INTO table_sessions VALUES('session','[]','closed',now()); INSERT INTO table_orders(id,session_id,table_no,items,amount,status,payer,paid_at,tappay,invoice) VALUES('to_123','session','W01','[{"venue":"CAFE"}]',300,'paid','{"method":"stripe","payment_intent":"pi_test"}',now()-interval '1 hour','{}',${invoice?`'{"status":"issued","number":"AB12345678"}'`:`'{}'`})`);};
 let refunds=0,invoiceFail=false, invoiceGate=null, closeGate=null;
 const stripe={refunds:{create:async()=>{refunds++;return {id:'re_test',amount:30000,status:'succeeded'};}}};
 const summary=async()=>{const o=(await pool.query("SELECT status FROM table_orders WHERE id='to_123'")).rows[0], amount=o.status==='void'?0:300;return {summary:{expected:0,opening_cash:0,cash_in:0,cash_out:0,reconciliation_accounts:{}},sales:{amount},moves:[]};};
 const routes=new Map();
 const ctx={app:{post:(p,...a)=>routes.set(p,a.at(-1))},auth:0,adminOnly:0,requireDb:0,wrap:f=>f,ORDER_ID_RE:/^to_/,pool,tableOrders,onlineRefund,stripe,actorOf:()=> 'test',reverseYanForOrder:async()=>({earn:0,redeem:0}),reverseWalletForOrder:async()=>0,refundAppRedeems:async()=>0,adjustYanForOrder:async()=>({earn:0,redeem:0}),invoiceCfg:()=>({}),noInvoiceCfg:()=>'',ezpayInvoice:{invalidInvoice:async(c,o,i)=>{if(invoiceGate){invoiceGate.signal();await invoiceGate.wait;}if(invoiceFail)throw Object.assign(Error('發票測試失敗'),{status:502});return {...i,status:'void'};},searchInvoice:async(c,o,i)=>i},loadOpenRegister:async()=>({id:'reg'}),regDay:x=>x,openTablesBlockingClose:async()=>{if(closeGate){closeGate.signal();await closeGate.wait;}return [];},registerSummary:summary,posRegister:{closeRegister:()=>({counted_cash:0,expected_cash:0,diff:0,keep_cash:0,take_cash:0}),registerReport:()=>({})},resolveOperator:async()=>({name:'test'})};
 for(const path of ['/api/admin/orders/:id/void','/api/admin/registers/:id/close']){const start=source.indexOf(`app.post('${path}'`);assert.ok(start>=0);vm.runInNewContext(source.slice(start,source.indexOf('\n}));',start)+6),ctx);}
 const call=async(path,body={})=>{const res={code:200,status(n){this.code=n;return this;},json(b){this.body=b;return this;}};await routes.get(path)({params:{id:path.includes('registers')?'reg':'to_123'},body,auth:{}},res);return res;};
 const version=amount=>JSON.stringify([0,0,0,0,amount,{}]);
 const close=()=>call('/api/admin/registers/:id/close',{reconciliation_version:version(300)}), voidOrder=()=>call('/api/admin/orders/:id/void',{reason:'測試'});
 await t.test('關帳先持鎖，作廢等待後拒絕且不退款',async()=>{await reset(true);refunds=0;closeGate=gate();const c=close();await closeGate.entered;let done=false;const v=voidOrder().then(x=>(done=true,x));await new Promise(r=>setTimeout(r,150));assert.equal(done,false);closeGate.release();assert.equal((await c).code,200);assert.equal((await v).code,409);assert.equal(refunds,0);closeGate=null;});
 await t.test('作廢先持鎖，關帳等待並拒絕過期營收',async()=>{await reset(true);refunds=0;invoiceGate=gate();const v=voidOrder();await invoiceGate.entered;let done=false;const c=close().then(x=>(done=true,x));await new Promise(r=>setTimeout(r,150));assert.equal(done,false);invoiceGate.release();assert.equal((await v).code,200);assert.equal((await c).code,409);assert.equal(refunds,1);invoiceGate=null;});
 await t.test('退款成功發票失敗後，不應允許關帳使重試受阻',async()=>{await reset(true);refunds=0;invoiceFail=true;assert.equal((await voidOrder()).code,502);let o=(await pool.query("SELECT status,payer FROM table_orders WHERE id='to_123'")).rows[0];assert.equal(o.status,'paid');assert.ok(o.payer.online_refund);const c=await close();assert.equal(c.code,409,'退款已成功但訂單未作廢，不可凍結帳本');invoiceFail=false;assert.equal((await voidOrder()).code,200);assert.equal(refunds,1);o=(await pool.query("SELECT status FROM table_orders WHERE id='to_123'")).rows[0];assert.equal(o.status,'void');});
});
