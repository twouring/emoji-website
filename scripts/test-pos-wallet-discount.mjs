import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync(new URL('../public/pos-ops.js',import.meta.url),'utf8');
const code=src.match(/function walletDiscount\([^\n]+/)[0];
const calc=vm.runInNewContext('('+code+')');
const run=(total,yan,prepay=false)=>JSON.parse(JSON.stringify(calc(total,yan,prepay)));
test('錢包折抵不足、足額、未使用與未驗證會員',()=>{
  assert.deepEqual(run(500,{id:'m',wallet:120,walletUse:true}),{available:120,amount:120,due:380});
  assert.deepEqual(run(500,{id:'m',wallet:900,walletUse:true}),{available:900,amount:500,due:0});
  assert.deepEqual(run(500,{id:'m',wallet:900}),{available:900,amount:0,due:500});
  assert.deepEqual(run(500,{wallet:900,walletUse:true}),{available:0,amount:0,due:500});
  assert.deepEqual(run(500,{id:'m',wallet:900,walletUse:true},true),{available:0,amount:0,due:500});
});
test('選取狀態會隨帳單變動重新計算，金額為整數',()=>{
  assert.deepEqual(run(100,{id:'m',wallet:80.7,walletUse:true}),{available:80,amount:80,due:20});
  assert.deepEqual(run(30,{id:'m',wallet:80,walletUse:true}),{available:80,amount:30,due:0});
});
test('介面獨立折抵並以新契約送出',()=>{
  assert.match(src,/function payMethodsForBill\(\)\{return payMethodsActive\(\)\.filter\(pm=>pm.code!=='wallet'\)/);
  assert.match(src,/id="pos-wallet-use"/);
  assert.match(src,/filter\(m=>m\.active&&m\.code!=='wallet'\)/);
  const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
  assert.match(server,/code!=='stripe'&&code!=='wallet'&&!posRegister\.LEGACY_CARD/);
  assert.match(src,/wallet_amount:wallet.amount/);
  assert.match(src,/method:total>0\?method:undefined/);
  assert.match(src,/picked.length&&\(total===0\|\|POS_METHOD\)/);
});
