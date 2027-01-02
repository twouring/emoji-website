// 取消品項／整單作廢的會員點數調整（KK 1/2）：累點依剩餘實收重算、兌換退回、App 兌換退點；不改資料表，重算列用 <單號>#n
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Y = require('../lib/yan.js');
const H = require('../lib/member-history.js');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const ops = readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
const now = new Date('2026-11-01T04:00:00.000Z');

test('applyAdjustEarn：500 元 5 點，取消 200 元後剩 3 點；效期沿用；冪等；整單作廢把重算列一起沖回', () => {
  let rows = Y.applyEarn([], { userId: 'u1', orderId: 'to_a', amount: 500, brand: 'CAFE', at: now }).rows;
  const exp = rows[0].expires_at;
  let r = Y.applyAdjustEarn(rows, { orderId: 'to_a', amount: 300, brand: 'CAFE', at: now });
  assert.equal(r.delta, -2); assert.equal(r.points, 3);
  assert.equal(Y.balance(r.rows, now), 3);
  const re = r.rows.find(x => x.kind === 'earn' && x.ref_id === 'to_a#1');
  assert.ok(re, '重算列用 <單號>#1'); assert.equal(re.delta, 3); assert.equal(re.expires_at, exp, '效期沿用原累點');
  assert.equal(Y.applyAdjustEarn(r.rows, { orderId: 'to_a', amount: 300 }).delta, 0, '同金額再呼叫不動');
  // 再取消一項：3→1，序號遞增
  r = Y.applyAdjustEarn(r.rows, { orderId: 'to_a', amount: 150 });
  assert.equal(r.delta, -2); assert.equal(Y.balance(r.rows, now), 1);
  assert.ok(r.rows.some(x => x.kind === 'earn' && x.ref_id === 'to_a#2'));
  // 降到不滿 100：歸零、不新增 earn 列
  r = Y.applyAdjustEarn(r.rows, { orderId: 'to_a', amount: 80 });
  assert.equal(r.delta, -1); assert.equal(r.points, 0); assert.equal(Y.balance(r.rows, now), 0);
  assert.equal(r.rows.filter(x => x.kind === 'earn').length, 3);
  // 整單作廢：所有有效累點列都沖回（已沖過的不重沖）
  let rows2 = Y.applyEarn([], { userId: 'u1', orderId: 'to_b', amount: 1000, brand: 'BAR', at: now }).rows;
  rows2 = Y.applyAdjustEarn(rows2, { orderId: 'to_b', amount: 600 }).rows;
  const v = Y.applyVoidEarn(rows2, { orderId: 'to_b' });
  assert.equal(v.delta, -6); assert.equal(Y.balance(v.rows, now), 0);
  assert.equal(Y.applyVoidEarn(v.rows, { orderId: 'to_b' }).delta, 0, '冪等');
  // 沒累過點的單不動；不同單號前綴不誤判
  assert.equal(Y.applyAdjustEarn(rows2, { orderId: 'to_zzz', amount: 1 }).delta, 0);
  assert.equal(Y.applyAdjustEarn(rows2, { orderId: 'to_', amount: 1 }).delta, 0, '前綴相同但不是同單');
});

test('applyAdjustEarn：客人已用掉點數時餘額不為負、仍如實沖回', () => {
  let rows = Y.applyEarn([], { userId: 'u1', orderId: 'to_c', amount: 500, brand: 'CAFE', at: now }).rows;
  rows = Y.applyRedeem(rows, { orderId: 'to_other', points: 5, now }).rows;
  const r = Y.applyAdjustEarn(rows, { orderId: 'to_c', amount: 200 });
  assert.equal(r.delta, -3); assert.equal(Y.balance(r.rows, now), 0);
});

test('applyAdjustRedeem：兌換 30 點兩項，取消 10 點那項→退 10；全退；餘額不足重扣時維持原狀；整單作廢沖回重算列', () => {
  let rows = Y.applyEarn([], { userId: 'u1', orderId: 'to_e', amount: 3000, brand: 'CAFE', at: now }).rows;   // 30 點
  rows = Y.applyRedeem(rows, { orderId: 'to_r', points: 30, now }).rows;
  assert.equal(Y.balance(rows, now), 0);
  let r = Y.applyAdjustRedeem(rows, { orderId: 'to_r', points: 20, now });
  assert.equal(r.delta, 10); assert.equal(Y.balance(r.rows, now), 10);
  assert.ok(r.rows.some(x => x.kind === 'redeem' && x.ref_id === 'to_r#1' && x.delta === -20));
  assert.equal(Y.applyAdjustRedeem(r.rows, { orderId: 'to_r', points: 20, now }).delta, 0, '目標相同不動');
  assert.equal(Y.applyAdjustRedeem(r.rows, { orderId: 'to_r', points: 25, now }).delta, 0, '不會往上加扣');
  r = Y.applyAdjustRedeem(r.rows, { orderId: 'to_r', points: 0, now });
  assert.equal(r.delta, 20); assert.equal(Y.balance(r.rows, now), 30);
  // 整單作廢（兌換列已全沖回）冪等
  assert.equal(Y.applyVoidRedeem(r.rows, { orderId: 'to_r' }).delta, 0);
  // 部分退後整單作廢：把 #1 也沖回
  let rows2 = Y.applyRedeem(Y.applyEarn([], { userId: 'u1', orderId: 'to_f', amount: 3000, brand: 'CAFE', at: now }).rows, { orderId: 'to_g', points: 30, now }).rows;
  rows2 = Y.applyAdjustRedeem(rows2, { orderId: 'to_g', points: 20, now }).rows;
  const v = Y.applyVoidRedeem(rows2, { orderId: 'to_g' });
  assert.equal(v.delta, 20); assert.equal(Y.balance(v.rows, now), 30);
  // 餘額不足重扣（原點數已過期）：維持原兌換、回 0
  const old = new Date('2025-03-01T00:00:00+08:00');
  let rows3 = Y.applyEarn([], { userId: 'u1', orderId: 'to_h', amount: 3000, brand: 'CAFE', at: old }).rows;
  rows3 = Y.applyRedeem(rows3, { orderId: 'to_i', points: 30, now: old }).rows;
  const keep = Y.applyAdjustRedeem(rows3, { orderId: 'to_i', points: 20, now });
  assert.equal(keep.delta, 0); assert.equal(keep.rows.length, rows3.length);
});

test('會員 App 消費紀錄：重算列（<單號>#n）算進同一張單；點數明細 ref 去掉 #n', () => {
  const ledger = [
    { id: 'y1', kind: 'earn', delta: 5, ref_type: 'order', ref_id: 'o1', created_at: '2026-11-02T11:20:00Z' },
    { id: 'y2', kind: 'void_earn', delta: -5, ref_type: 'order', ref_id: 'o1', created_at: '2026-11-02T12:00:00Z' },
    { id: 'y3', kind: 'earn', delta: 3, ref_type: 'order', ref_id: 'o1#1', created_at: '2026-11-02T12:00:01Z' },
    { id: 'y4', kind: 'redeem', delta: -10, ref_type: 'order', ref_id: 'o1', created_at: '2026-11-02T11:20:00Z' },
    { id: 'y5', kind: 'void_redeem', delta: 10, ref_type: 'order', ref_id: 'o1', created_at: '2026-11-02T12:00:00Z' },
    { id: 'y6', kind: 'redeem', delta: -4, ref_type: 'order', ref_id: 'o1#1', created_at: '2026-11-02T12:00:01Z' },
    { id: 'y7', kind: 'earn', delta: 9, ref_type: 'order', ref_id: 'o10', created_at: '2026-11-02T13:00:00Z' },
  ];
  const o = H.orderView({ id: 'o1', items: [{ zh: 'x', price: 300, qty: 1, venue: 'CAFE' }], amount: 300, status: 'paid', paid_at: '2026-11-02T11:20:00Z' }, ledger);
  assert.equal(o.earned, 3); assert.equal(o.redeemed, 4);
  const v = H.ledgerView(ledger);
  assert.equal(v.find(x => x.id === 'y3').ref, 'o1'); assert.equal(v.find(x => x.id === 'y7').ref, 'o10');
});

test('server.js：作廢與取消品項路由接上點數調整；整單作廢在品項不回桌時退 App 兌換點；回傳 yan_refund／yan_adjust', () => {
  const vo = server.slice(server.indexOf("app.post('/api/admin/orders/:id/void'"), server.indexOf("app.post('/api/admin/orders/:id/member'"));
  assert.match(vo, /const yan_refund=\{earn:0,redeem:0,\.\.\.\(await reverseYanForOrder\(client,o\.id\)\|\|\{\}\)\};/);
  assert.match(vo, /if\(!backToTable\)yan_refund\.redeem\+=await refundAppRedeems\(client,\(o\.items\|\|\[\]\)\.filter\(l=>l\.app_redeem\)\);/);
  assert.match(vo, /yan_refund:yan_refund&&\(yan_refund\.earn\|\|yan_refund\.redeem\)\?yan_refund:undefined/);
  const lv = server.slice(server.indexOf("app.post('/api/admin/orders/:id/items/:line/void'"), server.indexOf('/* 估清（今日售完）'));
  assert.match(lv, /const appBack=target&&target\.app_redeem\?await refundAppRedeems\(client,\[target\]\):0;/);
  assert.match(lv, /yan_adjust\.redeem\+=appBack;/);
  assert.match(server, /back \+= r\.delta;\s*\}\s*return back;/, 'refundAppRedeems 回本次退回點數');
  assert.match(lv, /const yan_adjust=\{earn:0,redeem:0,\.\.\.\(await adjustYanForOrder\(client,o,\{amount:out\.amount-tableOrders\.orderTip\(\{\.\.\.o,items:out\.items\}\),redeemPoints:out\.items\.filter\(l=>!l\.cancelled&&!l\.app_redeem&&Number\(l\.redeem_points\)>0\)/);
  assert.ok(lv.indexOf('adjustYanForOrder(') < lv.indexOf("await client.query('UPDATE table_orders SET items=$2"), '點數調整在同一交易、更新訂單之前');
  assert.match(lv, /yan_adjust:yan_adjust\.earn\|\|yan_adjust\.redeem\?yan_adjust:undefined/);
  assert.match(server, /async function adjustYanForOrder\(client, order, \{ amount, redeemPoints \}\)/);
  assert.match(server, /SELECT user_id FROM yan_ledger WHERE ref_id=\$1 OR ref_id LIKE \$2 LIMIT 1",\[orderId, orderId \+ '#%'\]/, '整單作廢要找得到只剩 #n 列的單');
  assert.match(server, /pg_advisory_xact_lock\(hashtextextended\(\$1,2\)\)',\[existing\.user_id\]\);\s*const before = await yanRowsFor\(client, existing\.user_id\);\s*const e = yan\.applyVoidEarn/, '沖回時鎖會員');
  assert.match(ops, /const yanAdjustText=a=>/);
  assert.match(ops, /yanAdjustText\(out\.yan_adjust\)/);
  assert.match(ops, /yanAdjustText\(out\.yan_refund\)/);
});
