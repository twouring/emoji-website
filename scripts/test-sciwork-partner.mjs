// sciwork 合作需求（KK 2026-12-28）：活動當日餐飲額度、自訂分潤、App Webhook 設定、活動統一點餐
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const read = f => readFileSync(path.join(root, f), 'utf8');
const credits = require('../lib/event-credits.js');
const share = require('../lib/revenue-share.js');
const tickets = require('../lib/event-tickets.js');
const orders = require('../lib/table-orders.js');

const T = (id, extra = {}) => ({ id, name: '一般票', price_twd: 379, capacity: 0, active: true, ...extra });

test('票種可設當日餐飲額度，預設 0、上限 10000、須為整數', () => {
  assert.equal(tickets.normalizeTickets([T('t_a')])[0].dining_credit_twd, 0);
  assert.equal(tickets.normalizeTickets([T('t_a', { dining_credit_twd: 200 })])[0].dining_credit_twd, 200);
  assert.throws(() => tickets.normalizeTickets([T('t_a', { dining_credit_twd: -1 })]), /餐飲額度/);
  assert.throws(() => tickets.normalizeTickets([T('t_a', { dining_credit_twd: 10001 })]), /餐飲額度/);
  assert.throws(() => tickets.normalizeTickets([T('t_a', { dining_credit_twd: 1.5 })]), /餐飲額度/);
});

test('額度可用時段：開始前 3 小時 ～ 活動當天台北 23:59（結束很晚則延到結束後 1 小時）', () => {
  const w = credits.creditWindow({ starts_at: '2026-12-18T11:00:00Z', ends_at: '2026-12-18T13:00:00Z' }); // 台北 19:00–21:00
  assert.equal(w.opens_at, '2026-12-18T08:00:00.000Z');
  assert.equal(w.expires_at, '2026-12-18T15:59:59.999Z');
  const late = credits.creditWindow({ starts_at: '2026-12-18T14:00:00Z', ends_at: '2026-12-18T17:00:00Z' }); // 22:00–01:00
  assert.equal(late.expires_at, '2026-12-18T18:00:00.000Z');
  assert.equal(credits.creditWindow({}), null);
});

test('應得額度依報名快照×張數；舊快照沒欄位時退回活動目前票種', () => {
  assert.equal(credits.creditFor({ ticket_snapshot: { id: 't_a', dining_credit_twd: 200 }, quantity: 2 }, []), 400);
  assert.equal(credits.creditFor({ ticket_snapshot: { id: 't_a' }, quantity: 1 }, [{ id: 't_a', dining_credit_twd: 150 }]), 150);
  assert.equal(credits.creditFor({ ticket_snapshot: { id: 't_a', dining_credit_twd: 0 }, quantity: 1 }, [{ id: 't_a', dining_credit_twd: 150 }]), 0);
});

const row = (kind, delta, ref_id, at) => ({ id: kind + ref_id + at, kind, delta, ref_id, created_at: `2026-12-18T${at}:00Z` });

test('結帳先扣活動額度、作廢退回還給額度；到期只收回剩餘', () => {
  const rows = [row('topup', 500, 'tp1', '01'), row('event_credit', 200, 'r1:v1', '08'), row('spend', -150, 'to_1', '12')];
  assert.equal(credits.remaining(rows, 'r1:v1'), 50);                  // 150 先扣額度
  rows.push(row('void_spend', 150, 'to_1', '12:30'.slice(0, 2)));       // 作廢整單
  assert.equal(credits.remaining(rows, 'r1:v1'), 200);
  rows.push(row('spend', -300, 'to_2', '13'));                          // 300：額度 200 用完、再扣一般 100
  assert.equal(credits.remaining(rows, 'r1:v1'), 0);
  const close = credits.applyClose(rows, { userId: 'u', ref: 'r1:v1', kind: 'event_credit_expire', eventTitle: 'scitalks' });
  assert.equal(close.delta, -0);
  assert.equal(close.kind, 'event_credit_expire');
});

test('入帳冪等；收回後不再收第二次；收回不會讓錢包變負', () => {
  const reg = { id: 'r1', ticket_version: 1 };
  const g = credits.applyGrant([], { userId: 'u', reg, amount: 200, eventTitle: 'scitalks' });
  assert.equal(g.delta, 200); assert.equal(g.ref_id, 'r1:v1');
  assert.equal(credits.applyGrant([g], { userId: 'u', reg, amount: 200 }), null);
  const c = credits.applyClose([g], { userId: 'u', ref: 'r1:v1', kind: 'event_credit_void', eventTitle: 'x' });
  assert.equal(c.delta, -200);
  assert.equal(credits.applyClose([g, c], { userId: 'u', ref: 'r1:v1', kind: 'event_credit_expire' }), null);
  // 錢包只剩 80（其餘被一般調整扣掉）時最多收 80
  const neg = [g, { id: 'aj', kind: 'adjust', delta: -120, ref_id: 'aj1', created_at: '2026-12-18T09:00:00Z' }];
  assert.equal(credits.applyClose(neg, { userId: 'u', ref: 'r1:v1', kind: 'event_credit_expire' }).delta, -80);
});

test('分潤：379 元、200 元額度、主辦 50% → 每人 80.55；預設等同舊公式', () => {
  const s = share.normalizeShare({ host_pct: 50, deduct_dining_credit: true, payout: 'bank', invoice_required: true });
  assert.equal(share.perTicket({ price: 379, credit: 200, share: s }), 80.55);
  const L = share.ledger(Array.from({ length: 15 }, () => ({ paid: 379, venue: 0, tax: 0, kept: 0, refunded: 0, credit: 200 })), s);
  assert.equal(L.shareable_twd, 15 * 179);
  assert.equal(L.settlement_twd, Math.floor(15 * 179 * 0.9 * 0.5));   // 1208
  assert.equal(L.settlement_twd, 1208);
  const D = share.ledger([{ paid: 1000, venue: 150, tax: 0, kept: 0, refunded: 0, credit: 0 }]);
  assert.equal(D.settlement_twd, 765);                                  // (1000-150)×0.9
});

test('分潤：已退款的報名不扣額度；設定驗證', () => {
  const s = { host_pct: 50, deduct_dining_credit: true };
  const L = share.ledger([{ paid: 379, venue: 0, tax: 0, kept: 0, refunded: 379, credit: 200 }], s);
  assert.equal(L.dining_credit_twd, 0); assert.equal(L.settlement_twd, 0);
  assert.throws(() => share.normalizeShare({ host_pct: 120 }), /0–100/);
  assert.throws(() => share.normalizeShare({ host_pct: 50, payout: 'cash' }), /撥款方式/);
  assert.equal(share.normalizeShare(null), null);
});

test('統一點餐：客人送出只標 held_at；櫃檯整批送出只送已確認、不送別人購物車', () => {
  let items = [
    { line: 'l1', guest: 'aaaaaaaa', price: 100, qty: 1, by: '來賓' },
    { line: 'l2', guest: 'bbbbbbbb', price: 120, qty: 1, by: '來賓' },
  ];
  items = orders.holdLines(items, 'aaaaaaaa').items;
  assert.ok(items[0].held_at && !items[0].placed_at);
  assert.ok(!orders.isDraft(items[0]) && orders.isDraft(items[1]));
  assert.throws(() => orders.removeLine(items, 'l1', 'aaaaaaaa'), /已送出/);
  const placed = orders.placeLines(items, new Date(), null, null, { skipDrafts: true });
  assert.deepEqual(placed.lines.map(l => l.line), ['l1']);
  assert.ok(!placed.items[1].placed_at);
  assert.throws(() => orders.holdLines(placed.items, 'aaaaaaaa'), /沒有待送出/);
});

test('server.js／前端錨點：排程、API、App 畫面、錢包標籤、SW 版號', () => {
  const s = read('server.js');
  for (const a of ["cronRunner.define('event-credits'", "app.post('/api/admin/events/:id/revenue-share'", "app.post('/api/admin/events/:id/batch-table'", "'event_credit','event_credit_expire','event_credit_void'", 'batch_hold BOOLEAN', 'skipDrafts:batch']) assert.ok(s.includes(a), a);
  assert.ok(read('lib/cron-jobs.js').includes("job: 'event-credits'"));
  const h = read('public/m-host.js');
  for (const a of ['function uxWebhooks', 'function uxBatch', 'ht-d', "'/batch-table'", "uxWebhooks=navScreen("]) assert.ok(h.includes(a), a);
  assert.ok(read('public/m.html').includes('walCredit:'));
  assert.ok(read('public/pos-members.js').includes("event_credit:'活動餐飲額度'"));
  assert.ok(read('public/order-lib.js').includes("held: '已確認・等統一出餐'"));
  assert.ok(read('public/admin.html').includes('id="share-form"'));
  assert.ok(Number((read('public/m-sw.js').match(/VERSION = 'm-v(\d+)'/) || [])[1]) >= 76, 'm-sw.js VERSION 至少 m-v76');
});
