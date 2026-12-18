import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const { voidLedgerEligible }=require('../lib/table-orders');
const order={status:'paid',paid_at:'2026-12-19T18:50:00Z',items:[{venue:'BAR'}]};
const ledger={venue:'BAR',opened_at:'2026-12-19T12:00:00Z',closed_at:null};
test('跨過凌晨三點仍可作廢未關帳的原帳本訂單',()=>assert.equal(voidLedgerEligible(order,[ledger]),true));
test('已關帳、缺帳本、品牌不明或多本重疊時均阻擋',()=>{
  assert.equal(voidLedgerEligible(order,[{...ledger,closed_at:'2026-12-19T19:10:00Z'}]),false);
  assert.equal(voidLedgerEligible(order,[]),false);
  assert.equal(voidLedgerEligible({...order,items:[]},[ledger]),false);
  assert.equal(voidLedgerEligible(order,[ledger,ledger]),false);
});
