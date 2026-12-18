import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), wallet = require('../lib/wallet');
const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const start = source.indexOf("app.post('/api/admin/yan/wallet'");
const end = source.indexOf("\n/* 設定會員身分標籤", start);
let handler, rows = [];
const client = { async query(sql) { if (sql.startsWith('SELECT id,name FROM users')) return {rows:[{id:'u1',name:'測試'}]}; return {rows:[]}; }, release() {} };
const ctx = { app:{post(...args){handler=args.at(-1)}}, rateLimit:()=>()=>{}, auth(){},adminOnly(){},requireDb(){},superOrManagerPin(){},wrap:f=>f, verifyAccessToken:t=>t==='valid'?{plan:'yan-card',sub:'u1'}:null, process:{env:{}},SECRET:'x',crypto, wallet, actorOf:()=>'', resolveOperator:async(req,id)=>id==='st_1'?{id,name:'測試員'}:null, pool:{connect:async()=>client},walletRowsFor:async()=>rows.slice(),persistWalletDiff:async(c,b,a)=>{rows=a} };
vm.runInNewContext(source.slice(start,end),ctx);
async function call(auth,body){let status=200, data; const res={status(n){status=n;return this},json(x){data=x;return this}}; await handler({auth,body},res);return {status,data};}
test('超管免卡入金防重；一般管理員仍須會員卡；缺經手人及異常請求不寫入',async()=>{
 rows=[]; const b={user_id:'u1',kind:'topup',amount:200,reason:'活動贈送',operator_id:'st_1',request_key:'event_123'};
 assert.equal((await call({super:false},b)).status,400);
 assert.equal((await call({super:true},{...b,request_key:''})).status,400);
 assert.equal((await call({super:true},{...b,operator_id:''})).status,400);
 assert.equal((await call({super:true},{...b,kind:'adjust'})).status,400);
 assert.equal((await call({super:true},b)).data.balance,200);
 assert.equal((await call({super:true},b)).data.duplicate,true);
 assert.equal((await call({super:true},{...b,amount:300})).status,409);
 assert.equal(rows.length,1);
 assert.equal((await call({super:false},{...b,member_token:'valid'})).status,200);
 assert.equal(rows.length,2);
});
