// 營業日一律以開帳日認列（KK 12/19「所有 03:00 都要以開帳日期作為營業日」）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../lib/pos-register.js');
const linepay = require('../lib/linepay.js');
const T = require('../lib/table-orders.js');

// 正式站 12/18 實例：三點水 12/18 06:10 開帳到 12/19 凌晨還沒關；在咖啡 12/19 08:20 開帳
const regs = [
  { venue: 'BAR', day: '2026-12-18', opened_at: '2026-12-17T22:10:00Z', closed_at: null },
  { venue: 'CAFE', day: '2026-12-18', opened_at: '2026-12-18T00:01:00Z', closed_at: '2026-12-18T09:53:00Z' },
  { venue: 'CAFE', day: '2026-12-19', opened_at: '2026-12-19T00:20:00Z', closed_at: null },
];
const bar = at => ({ paid_at: at, items: [{ venue: 'BAR' }] });

test('凌晨 03:00 後、帳本還開著：算開帳日，不換日', () => {
  assert.equal(R.orderLedgerDay(bar('2026-12-18T20:58:00Z'), regs), '2026-12-18');   // 12/19 04:58
  assert.equal(R.orderLedgerDay(bar('2026-12-18T21:13:00Z'), regs), '2026-12-18');   // 12/19 05:13
});
test('不在任何帳本內的時間才退回 03:00 換日', () => {
  assert.equal(R.ledgerDay('2026-12-18T20:58:00Z', [], ['BAR']), '2026-12-19');
  assert.equal(R.orderLedgerDay({ paid_at: '2026-12-18T23:00:00Z', items: [{ venue: 'CAFE' }] }, regs), '2026-12-19');   // 12/19 07:00 在咖啡還沒開帳
});
test('品牌只看自己的帳本', () => {
  assert.equal(R.orderLedgerDay({ paid_at: '2026-12-18T20:58:00Z', items: [{ venue: 'CAFE' }] }, regs), '2026-12-19');
});
test('改付款方式／取消品項：原帳本開著就可以，關了就不行', () => {
  assert.equal(R.orderEditable(bar('2026-12-18T20:58:00Z'), regs), true);
  assert.equal(R.orderEditable({ paid_at: '2026-12-18T05:00:00Z', items: [{ venue: 'CAFE' }] }, regs), false);   // 在咖啡 12/18 已關帳
});
test('品牌目前的營業日＝開著的帳本日；全品牌頁用 03:00', () => {
  const now = Date.parse('2026-12-18T21:30:00Z');   // 12/19 05:30
  assert.equal(R.currentLedgerDay(regs, ['BAR'], now), '2026-12-18');
  assert.equal(R.currentLedgerDay(regs, ['CAFE'], now), '2026-12-19');
  assert.equal(R.currentLedgerDay(regs, null, now), '2026-12-19');
});
test('LINE Pay／中信實收依開帳日；認領後看認領店的帳本', () => {
  assert.equal(linepay.txDay({ paid_at: '2026-12-18T20:58:00Z' }, regs), '2026-12-18');
  assert.equal(linepay.txDay({ paid_at: '2026-12-18T20:58:00Z', claim_venue: 'CAFE' }, regs), '2026-12-19');
});
test('分析：帶 ledger_day 的單依開帳日歸日', () => {
  const o = { id: 'a', status: 'done', amount: 100, items: [{ venue: 'BAR', qty: 1, price: 100, zh: '酒' }], payer: {}, paid_at: '2026-12-18T20:58:00Z' };
  assert.equal(T.analyticsSummary([{ ...o, ledger_day: '2026-12-18' }], { from: '2026-12-18', to: '2026-12-18' }).orders, 1);
  assert.equal(T.analyticsSummary([o], { from: '2026-12-18', to: '2026-12-18' }).orders, 0, '沒帶 ledger_day 才退回 03:00');
});
