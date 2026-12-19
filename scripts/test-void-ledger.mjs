import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { voidLedgerEligible }=require('../lib/table-orders');
const order={status:'paid',paid_at:'2026-12-19T18:50:00Z',items:[{venue:'BAR'}]};
const ledger={venue:'BAR',opened_at:'2026-12-19T12:00:00Z',closed_at:null};
test('報表首品牌與有效品項品牌不同時，不得取得作廢帳本',()=>{
  assert.equal(voidLedgerEligible({...order,items:[{venue:'CAFE',credit_of:'old'},{venue:'BAR'}]},[ledger]),false);
});
test('跨過凌晨三點仍可作廢未關帳的原帳本訂單',()=>assert.equal(voidLedgerEligible(order,[ledger]),true));
test('跨日未關帳：現金、線上付款、已退款的單都可顯示作廢（KK 12/19 不分付款方式）',()=>{
  const old={...order,paid_at:'2020-01-01T12:00:00Z'};
  const reg={...ledger,opened_at:'2019-12-31T12:00:00Z'};
  assert.equal(voidLedgerEligible({...old,payer:{method:'cash'}},[reg],{display:true}),true);
  assert.equal(voidLedgerEligible({...old,payer:{method:'stripe',payment_intent:'pi_test'}},[reg],{display:true}),true);
  assert.equal(voidLedgerEligible({...old,tappay:{rec_trade_id:'test'}},[reg],{display:true}),true);
  assert.equal(voidLedgerEligible({...old,payer:{method:'stripe',payment_intent:'pi_test',online_refund:{status:'succeeded'}}},[reg],{display:true}),true);
  assert.equal(voidLedgerEligible({...old,payer:{method:'cash'}},[{...reg,closed_at:'2020-01-02T00:00:00Z'}],{display:true}),false,'關帳後一律不可');
});
test('計入帳本的品項有品牌不明時阻擋，預收抵扣不影響判斷',()=>{
  for(const item of [{}, {venue:null}, {venue:''}, null])
    assert.equal(voidLedgerEligible({...order,items:[{venue:'BAR'},item]},[ledger]),false);
  assert.equal(voidLedgerEligible({...order,items:[{venue:'BAR'},{credit_of:'to_prepay'}]},[ledger]),true);
  assert.equal(voidLedgerEligible({...order,items:[{venue:'BAR'},{venue:'CAFE',credit_of:'to_prepay'}]},[ledger]),true);
  assert.equal(voidLedgerEligible({...order,items:[{venue:'BAR'},{cancelled:true}]},[ledger]),true);
  assert.equal(voidLedgerEligible({...order,items:[{credit_of:'to_prepay'}]},[ledger]),false);
  assert.equal(voidLedgerEligible({...order,items:[{venue:'BAR'},{prepay:true}]},[ledger]),false);
});
test('已關帳、缺帳本、品牌不明或多本重疊時均阻擋',()=>{
  assert.equal(voidLedgerEligible(order,[{...ledger,closed_at:'2026-12-19T19:10:00Z'}]),false);
  assert.equal(voidLedgerEligible(order,[]),false);
  assert.equal(voidLedgerEligible({...order,items:[]},[ledger]),false);
  assert.equal(voidLedgerEligible(order,[ledger,ledger]),false);
});
