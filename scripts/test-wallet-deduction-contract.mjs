import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const T = require('../lib/table-orders.js');
const items = [{ line:'a1', item_id:'x', venue:'CAFE', cat:'COFFEE', zh:'咖啡', price:300, qty:1 }];
const checkout = body => T.posCheckout(items, body, new Map(), [], { now: new Date('2026-11-20T04:00:00Z') });

test('零元訂單不使用錢包仍可不選付款方式結帳', () => {
  const out = checkout({discount:{type:'percent',value:100,reason:'免費兌換'}});
  assert.equal(out.amount,0);
});

test('錢包部分折抵後，現金僅收餘額，銷售額維持原金額', () => {
  const out = checkout({ wallet_amount:100, method:'cash', received:200 });
  assert.equal(out.amount,300);
  assert.equal(out.payer.wallet_paid,100);
  assert.equal(T.cashPaid(out.payer,out.amount),200);
});
test('錢包全額折抵時不必選支付方式', () => {
  const out = checkout({ wallet_amount:300 });
  assert.equal(out.amount,300);
  assert.equal(out.payer.wallet_paid,300);
  assert.notEqual(out.payer.method,'wallet');
});
test('錢包折抵額不可為負數、小數或超過應付總額', () => {
  for (const wallet_amount of [-1,1.5,301]) {
    assert.throws(() => checkout({ wallet_amount, method:'cash' }));
  }
});

test('錢包不是付款方式，餘額與混合付款金額必須吻合', () => {
  assert.throws(() => checkout({method:'wallet'}));
  assert.throws(() => checkout({wallet_amount:100,payments:[{method:'wallet',amount:100},{method:'cash',amount:100}]}));
  assert.throws(() => checkout({wallet_amount:100,payments:[{method:'cash',amount:199}]}));
  assert.throws(() => checkout({wallet_amount:300,method:'cash'}));
});
test('折抵訂單取消品項後，日結分別呈現錢包與現金淨額', () => {
  const out = checkout({wallet_amount:100,method:'cash',received:200});
  const allocation = T.allocateWalletRefund(out.payer,150);
  assert.equal(allocation.wallet,100);
  assert.equal(allocation.by_method.cash,50);
  const order = {id:'o',status:'paid',amount:150,paid_at:'2026-11-20T04:00:00Z',items, payer:{...out.payer,payment_refunds:allocation.by_method}};
  const summary = T.salesSummary([order],{now:new Date('2026-11-20T04:00:00Z')});
  assert.equal(summary.collected,150);
  assert.equal(summary.by_method.wallet,0);
  assert.equal(summary.by_method.cash,150);
  assert.equal(T.cashPaid(out.payer,300),200);
});
test('全額折抵日結不產生現金', () => {
  const out=checkout({wallet_amount:300});
  const summary=T.salesSummary([{id:'o',status:'paid',amount:300,paid_at:'2026-11-20T04:00:00Z',items,payer:out.payer}],{now:new Date('2026-11-20T04:00:00Z')});
  assert.equal(summary.by_method.wallet,300);
  assert.equal(summary.by_method.cash,undefined);
});
