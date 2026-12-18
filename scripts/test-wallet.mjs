// 會員錢包（現金點數，KK 12/10）：1 點＝NT$1、無到期、跨四品牌折抵；管理員入金／調整，POS 掃卡後結帳折抵，作廢自動退回。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
// 在咖啡 11/28 起內用收 10% 服務費（test-bar-service-charge 專測）；這份測的是錢包付款本身，時間固定在生效前。
import { mock as __mock } from 'node:test'; __mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-20T04:00:00Z') });
const require = createRequire(import.meta.url);
const W = require('../lib/wallet.js');
const T = require('../lib/table-orders.js');
const R = require('../lib/pos-register.js');
const { describe } = require('../lib/pos-log.js');
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const server = read('../server.js'), ops = read('../public/pos-ops.js'), members = read('../public/pos-members.js'), app = read('../public/m.html'), api = read('../docs/API.md');
const op = { id: 'st_1', name: '店長甲' };

test('入金：金額 1–100000 整數、原因 2 字以上、必有經手人；餘額＝流水加總', () => {
  let rows = [];
  const a = W.applyTopup(rows, { userId: 'u1', amount: 500, reason: '活動贈送', operator: op, actor: 'kk@x' });
  rows = a.rows;
  assert.equal(a.rec.kind, 'topup'); assert.equal(a.rec.delta, 500); assert.equal(a.rec.ref_type, 'manual'); assert.equal(a.rec.actor, 'kk@x'); assert.equal(a.rec.operator_name, '店長甲');
  assert.equal(W.balance(rows), 500);
  assert.throws(() => W.applyTopup(rows, { userId: 'u1', amount: 0, reason: '活動贈送', operator: op }), /1–100000/);
  assert.throws(() => W.applyTopup(rows, { userId: 'u1', amount: 10.5, reason: '活動贈送', operator: op }), /1–100000/);
  assert.throws(() => W.applyTopup(rows, { userId: 'u1', amount: 100001, reason: '活動贈送', operator: op }), /1–100000/);
  assert.throws(() => W.applyTopup(rows, { userId: 'u1', amount: 100, reason: 'x', operator: op }), /原因/);
  assert.throws(() => W.applyTopup(rows, { userId: 'u1', amount: 100, reason: '活動贈送' }), /經手人/);
});

test('調整：可加可減，減不能超過餘額，不能為 0', () => {
  let rows = W.applyTopup([], { userId: 'u1', amount: 300, reason: '活動贈送', operator: op }).rows;
  rows = W.applyAdjust(rows, { userId: 'u1', amount: -120, reason: '誤入金更正', operator: op }).rows;
  assert.equal(W.balance(rows), 180);
  assert.equal(rows.at(-1).kind, 'adjust'); assert.equal(rows.at(-1).delta, -120);
  assert.throws(() => W.applyAdjust(rows, { userId: 'u1', amount: -181, reason: '誤入金更正', operator: op }), /餘額/);
  assert.throws(() => W.applyAdjust(rows, { userId: 'u1', amount: 0, reason: '誤入金更正', operator: op }), /不得為 0/);
  rows = W.applyAdjust(rows, { userId: 'u1', amount: 20, reason: '補發', operator: op }).rows;
  assert.equal(W.balance(rows), 200);
});

test('結帳折抵：扣款冪等、餘額不足 400、整單作廢全退一次、取消品項部分退不超過實扣', () => {
  let rows = W.applyTopup([], { userId: 'u1', amount: 1000, reason: '活動贈送', operator: op }).rows;
  const s = W.applySpend(rows, { userId: 'u1', orderId: 'to_a', amount: 400, brand: 'BAR' });
  rows = s.rows; assert.equal(s.used, 400); assert.equal(W.balance(rows), 600); assert.equal(rows.at(-1).kind, 'spend'); assert.equal(rows.at(-1).brand, 'BAR');
  const again = W.applySpend(rows, { userId: 'u1', orderId: 'to_a', amount: 400 });
  assert.equal(again.used, 0); assert.equal(again.rows.length, rows.length, '同一張單不重扣');
  assert.throws(() => W.applySpend(rows, { userId: 'u1', orderId: 'to_b', amount: 601 }), e => e.status === 400 && /錢包餘額不足/.test(e.message));
  assert.throws(() => W.applySpend(rows, { userId: 'u1', orderId: 'to_b', amount: 0 }), /正整數/);
  assert.equal(W.spentOn(rows, 'to_a'), 400);
  // 取消品項：部分退 150，再退 300 只剩 250 可退；之後整單作廢只退剩下的
  let r = W.applyRefund(rows, { orderId: 'to_a', line: 'l1', amount: 150 });
  rows = r.rows; assert.equal(r.delta, 150); assert.equal(rows.at(-1).kind, 'refund'); assert.equal(rows.at(-1).ref_id, 'to_a:l1');
  assert.equal(W.applyRefund(rows, { orderId: 'to_a', line: 'l1', amount: 150 }).delta, 0, '同一行重送不重退');
  r = W.applyRefund(rows, { orderId: 'to_a', line: 'l2', amount: 300 }); rows = r.rows; assert.equal(r.delta, 250);
  assert.equal(W.spentOn(rows, 'to_a'), 0); assert.equal(W.balance(rows), 1000);
  const v = W.applyVoidSpend(rows, { orderId: 'to_a' }); assert.equal(v.delta, 0, '已全部退回就不再退');
  // 先部分退款，再作廢：回傳與流水皆只能退回剩餘金額
  rows = W.applySpend(rows, { userId: 'u1', orderId: 'to_partial', amount: 300 }).rows;
  rows = W.applyRefund(rows, { orderId: 'to_partial', line: 'l1', amount: 120 }).rows;
  const remaining = W.applyVoidSpend(rows, { orderId: 'to_partial' });
  assert.equal(remaining.delta, 180); assert.equal(W.balance(remaining.rows), 1000); rows = remaining.rows;
  // 另一張單整張作廢
  rows = W.applySpend(rows, { userId: 'u1', orderId: 'to_c', amount: 250 }).rows;
  const v2 = W.applyVoidSpend(rows, { orderId: 'to_c' }); rows = v2.rows;
  assert.equal(v2.delta, 250); assert.equal(rows.at(-1).kind, 'void_spend'); assert.equal(W.balance(rows), 1000);
  assert.equal(W.applyVoidSpend(rows, { orderId: 'to_c' }).delta, 0, '作廢冪等');
  assert.equal(W.applyVoidSpend(rows, { orderId: 'to_none' }).delta, 0, '沒扣過的單是空操作');
});

test('混合付款取消品項：退款來源不超過應退額，日結按實際淨額分帳', () => {
  const payer = { method: 'mixed', payments: [{ method: 'wallet', amount: 100 }, { method: 'cash', amount: 100 }] };
  assert.deepEqual(T.allocateWalletRefund({method:'wallet',wallet_paid:100},80), {wallet:80,by_method:{wallet:80}});
  assert.deepEqual(T.allocateWalletRefund({method:'wallet',wallet_paid:100,payment_refunds:{wallet:80}},20), {wallet:20,by_method:{wallet:100}});
  const cardMix = { method:'mixed',payments:[{method:'wallet',amount:100},{method:'ctbc',amount:100}] };
  assert.deepEqual(T.allocateWalletRefund(cardMix,150),{wallet:100,by_method:{wallet:100,ctbc:50}});
  assert.throws(()=>T.allocateWalletRefund({...payer,payment_refunds:{wallet:100,cash:100}},1),/超過付款來源/);
  const a = T.allocateWalletRefund(payer, 150);
  assert.deepEqual(a, { wallet: 100, by_method: { wallet: 100, cash: 50 } });
  const updated = { ...payer, payment_refunds: a.by_method };
  assert.deepEqual(T.allocateWalletRefund(updated, 30), { wallet: 0, by_method: { wallet: 100, cash: 80 } });
  const sale = T.salesSummary([{ id:'to_a', status:'done', payer:updated, amount:50, items:[], paid_at:new Date().toISOString() }]);
  assert.equal(sale.by_method.wallet || 0, 0);
  assert.equal(sale.by_method.cash, 50);
  assert.equal(Object.values(sale.by_method).reduce((n,v)=>n+v,0), sale.collected);
  const partial = { ...payer, payment_refunds: { wallet: 80 } };
  const sale2 = T.salesSummary([{ id:'to_b', status:'done', payer:partial, amount:120, items:[], paid_at:new Date().toISOString() }]);
  assert.equal(sale2.by_method.wallet, 20); assert.equal(sale2.by_method.cash, 100);
});

test('會員 App 檢視：只露型別、金額、時間；原因只在手動入金／調整', () => {
  let rows = W.applyTopup([], { userId: 'u1', amount: 300, reason: '活動贈送', operator: op, actor: 'kk', at: '2026-11-20T03:00:00Z' }).rows;
  rows = W.applySpend(rows, { userId: 'u1', orderId: 'to_a', amount: 100, brand: 'CAFE', at: '2026-11-20T03:30:00Z' }).rows;
  const v = W.publicView(rows);
  assert.equal(v.balance, 200);
  assert.equal(v.entries.length, 2); assert.equal(v.entries[0].type, 'spend'); assert.equal(v.entries[0].reason, ''); assert.equal(v.entries[0].brand, 'CAFE'); assert.equal(v.entries[0].ref, 'to_a');
  assert.equal(v.entries[1].type, 'topup'); assert.equal(v.entries[1].reason, '活動贈送');
  assert.ok(!('actor' in v.entries[1]) && !('operator_id' in v.entries[1]));
});

test('table-orders：wallet 是付款方式（全額或混合），walletPaid 只算錢包；預收不可用錢包；更正付款方式不可改成／改掉錢包', () => {
  const items = [{ line: 'a1', item_id: 'x', venue: 'CAFE', cat: 'COFFEE', zh: '拿鐵', price: 100, qty: 3 }];
  const menu = new Map();
  assert.equal(T.PAY_METHODS.wallet, '會員錢包');
  const whole = T.posCheckout(items, { method: 'wallet' }, menu, []);
  assert.equal(whole.payer.method, 'wallet'); assert.equal(T.walletPaid(whole.payer, whole.amount), 300);
  const mixed = T.posCheckout(items, { payments: [{ method: 'wallet', amount: 120 }, { method: 'cash', amount: 180 }], received: 200 }, menu, []);
  assert.equal(mixed.payer.method, 'mixed'); assert.equal(T.walletPaid(mixed.payer, 300), 120); assert.equal(T.cashPaid(mixed.payer, 300), 180); assert.equal(mixed.payer.change, 20);
  assert.equal(T.walletPaid({ method: 'cash' }, 300), 0);
  assert.throws(() => T.posCheckout(items, { method: 'wallet', prepay: 100 }, menu, []), /預收.*錢包|錢包.*預收/);
  assert.throws(() => T.changePayMethod({ status: 'paid', paid_at: new Date().toISOString(), amount: 300, payer: { method: 'cash' } }, 'wallet'), /錢包/);
  assert.throws(() => T.changePayMethod({ status: 'paid', paid_at: new Date().toISOString(), amount: 300, payer: { method: 'wallet' } }, 'cash'), /錢包/);
  assert.deepEqual(R.accountsOf({ cash: 50, wallet: 200, linepay: 2 }), { linepay: 2, ctbc: 0, transfer: 0 }, '錢包不是店員經手的帳戶');
});

test('server 接線：錢包帳本表、路由、結帳扣款、作廢退回、lookup 回餘額、文件、操作紀錄', () => {
  assert.match(server, /CREATE TABLE IF NOT EXISTS wallet_ledger \(/);
  assert.match(server, /wallet_ledger_kind_ref_uidx ON wallet_ledger\(kind, ref_id\)/);
  assert.match(server, /app\.get\('\/api\/me\/wallet'/);
  assert.match(server, /app\.get\('\/api\/admin\/yan\/members\/:id\/wallet'/);
  assert.match(server, /app\.post\('\/api\/admin\/yan\/wallet',[^\n]*superOrManagerPin/);
  // 結帳：用錢包必須驗證過身分；扣款在同一交易、與點數一樣鎖會員
  const co = server.slice(server.indexOf("app.post('/api/admin/orders/sessions/:id/checkout'"), server.indexOf("app.post('/api/admin/orders/:id/invoice/issue'"));
  assert.match(co, /walletPaid\(out\.payer,out\.amount\)/);
  assert.match(co, /walletVerified=.*cardTok.*s\.members/,'錢包折抵不可只憑任意 member_id，須會員卡或該桌登入紀錄');
  assert.match(co, /錢包折抵請先掃會員條碼確認身分/);
  assert.match(co, /applyWalletForCheckout\(client,\{user:memberUser,orderId,amount:walletAmt/);
  assert.match(co, /wallet:walletOut\|\|undefined/);
  const vo = server.slice(server.indexOf("app.post('/api/admin/orders/:id/void'"), server.indexOf("app.post('/api/admin/orders/:id/member'"));
  assert.match(vo, /await reverseYanForOrder\(client,o\.id\);\s*const wallet_refund=await reverseWalletForOrder\(client,o\.id\);/);
  assert.match(vo, /wallet_refund:wallet_refund\|\|undefined/, '作廢回傳本次實際退回金額，而非原付款金額');
  assert.match(vo, /cashOriginal-cashRefunded/, '整單作廢不可重退已取消品項的現金');
  const lv = server.slice(server.indexOf("app.post('/api/admin/orders/:id/items/:line/void'"), server.indexOf('/* 估清（今日售完）'));
  assert.match(lv, /refundWalletForLine\(client,o,String\(req\.params\.line\),allocation\?allocation\.wallet:refund\)/);
  assert.match(lv, /payment_refunds:allocation\.by_method/);
  assert.match(lv, /wallet_refund!==allocation\.wallet/);
  const sr = server.slice(server.indexOf("app.post('/api/admin/orders/sessions/:id/space/refund'"), server.indexOf('/* 等等空間會員（KK 11/17）'));
  assert.match(sr, /await reverseYanForOrder\(client,o\.id\);\s*await reverseWalletForOrder\(client,o\.id\);/);
  assert.match(server, /verified, created: !!user\.created, carrier, wallet: verified \? wallet\.balance\(await walletRowsFor\(/);
  // 日結：錢包另列、不進帳戶核對、不算收款總額
  assert.match(server, /summary\.wallet_paid=sales\.by_method\.wallet\|\|0/);
  assert.match(server, /order_total:s\.sales\.collected==null\?undefined:s\.sales\.collected-\(s\.summary\.online_prepaid\?\.amount\|\|0\)-\(s\.summary\.wallet_paid\|\|0\)/);
  assert.equal(describe('POST', '/yan/wallet'), '錢包入金／調整');
  for (const h of ['### GET /api/me/wallet', '### GET /api/admin/yan/members/:id/wallet', '### POST /api/admin/yan/wallet']) assert.ok(api.includes(h), h);
  assert.match(api, /wallet\?: 金額|method: cash\|card\|linepay\|transfer\|wallet/);
});

test('POS 前端：掃卡後顯示錢包、付款方式多「會員錢包」、作廢顯示退回錢包；會員頁入金／調整', () => {
  assert.match(ops, /wallet:'會員錢包'/);
  assert.equal((ops.match(/redeemSet:new Set\(\),wallet:out\.wallet\?\?null/g) || []).length, 3, '掃卡／桌邊會員／自動帶入都要帶錢包餘額');
  assert.match(ops, /function payMethodsForBill\(/);
  assert.match(ops, /POS_YAN\.id&&POS_YAN\.wallet>0/);
  assert.match(ops, /錢包折抵 NT\$\$\{num\(out\.wallet\.debited\)\}/);
  assert.match(ops, /已退回會員錢包/);
  assert.match(members, /id="members-wallet"/);
  assert.match(members, /\/admin\/yan\/wallet/);
  assert.match(members, /'X-Manager-Pin'/);
  assert.match(members, /ensureOperator\(\(\)=>OPERATOR\?\.id\|\|null\)/);
  assert.match(members, /member_token:token,operator_id:operator/);
  assert.match(members, /錢包紀錄/);
});

test('會員 App：錢包餘額與明細（三語），與點數分開', () => {
  for (const k of ['wallet', 'histWallet', 'histNoWallet', 'walTopup', 'walAdjust', 'walSpend', 'walRefund']) assert.equal(app.split(k + ":'").length - 1, 3, k);
  assert.match(app, /get\('\/api\/me\/wallet'\)/);
  assert.match(app, /data-ht="wallet"/);
  assert.match(app, /class="wal"/);
  assert.match(read('../public/stylebook/app/app.js'), /class="wal"/);
});
