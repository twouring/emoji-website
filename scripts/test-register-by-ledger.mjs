// 開關帳看帳不看時間（KK 11/5）：過了 03:00 營業日換日，還沒關的帳仍算開帳中
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const fn = name => { const i = server.indexOf(name); assert.ok(i >= 0, name); return server.slice(i, server.indexOf('\n}', i)); };

test('結帳判斷開帳：開著的帳不限營業日', () => {
  const body = fn('async function registersOpenMap(');
  assert.match(body, /WHERE closed_at IS NULL ORDER BY opened_at/);
  assert.doesNotMatch(body, /day>=\$1/);
});
test('日結列帳：看今天時帶入任何尚未關帳的帳', () => {
  const i = server.indexOf("app.get('/api/admin/registers',"); const body = server.slice(i, server.indexOf('}));', i));
  assert.match(body, /day=\$1 OR \(\$2 AND closed_at IS NULL\)/);
  assert.doesNotMatch(body, /closed_at IS NULL AND day>=\$3/);
});
test('日期認列依開帳日；每本帳的小結依各自的開帳到關帳期間', () => {
  const body = fn('async function ordersOfDay(');
  assert.match(body, /ledger_day:posRegister\.orderLedgerDay\(o,regs\)\}\)\)\.filter\(o=>o\.ledger_day===day\)/);
  assert.match(fn('async function registerSummary('), /ordersOfRegister\(reg,/);
  assert.equal((server.match(/await ordersOfDay\(day,/g) || []).length, 1, 'sales');
});
test('查單依開帳日認列，與日結同口徑（KK 12/19 取代 11/17 的 03:00 換日）', () => {
  const i = server.indexOf("app.get('/api/admin/orders/history',"); const body = server.slice(i, server.indexOf('}));', i));
  assert.match(body, /posRegister\.orderLedgerDay\(o,hregs\)===day/);
  assert.match(body, /await currentLedgerDay\(venues\)/, '預設日＝品牌開著的帳本日');
  assert.doesNotMatch(body, /T03:00:00\+08:00/);
});
test('所有 03:00 都改依開帳日（KK 12/19）：日結實收、分析、打賞、收款彈窗、認領都不再以 03:00 切帳本', () => {
  const route = p => { const i = server.indexOf(p); assert.ok(i >= 0, p); return server.slice(i, server.indexOf('}));', i)); };
  const sales = route("app.get('/api/admin/sales',");
  assert.match(sales, /txsOfDays\('linepay_transactions'/); assert.match(sales, /txsOfDays\('ctbc_transactions'/);
  assert.match(route("app.get('/api/admin/analytics',"), /posRegister\.orderLedgerDay\(o,aregs\)/);
  assert.match(route("app.get('/api/admin/orders/tips',"), /businessDay:at=>posRegister\.ledgerDay\(at,tregs,tv0\)/);
  for (const p of ["app.get('/api/admin/orders/linepay-alerts',", "app.get('/api/admin/orders/ctbc-alerts',"]) assert.doesNotMatch(route(p), /MenuLib\.businessDay/);
  assert.doesNotMatch(route("app.post('/api/admin/orders/:id/pay-method',"), /businessDay/);
  assert.match(route("app.post('/api/admin/orders/:id/pay-method',"), /editable:posRegister\.orderEditable\(o,pregs\)/);
  assert.match(route("app.post('/api/admin/orders/:id/items/:line/void',"), /editable:posRegister\.orderEditable\(o,lregs\)/);
});
test('開帳：同品牌還有沒關的帳（不論哪天）就擋', () => {
  assert.match(server, /'register-open:'\+venue/);
});

test('沒關的舊帳只延到隔一個營業日，不吃更晚的單（BOWEN 11/5：10/12 測試帳吃掉 11/3 起在咖啡的單）', () => {
  assert.match(server, /const liveFloor=\(\)=>dayMinus1\(tableOrders\.MenuLib\.businessDay\(\)\)/);
  const R = require('../lib/pos-register.js');
  const stale = [{ venue: 'CAFE', day: '2026-10-12', opened_at: '2026-10-12T01:00:00Z', closed_at: null }];
  assert.equal(R.ledgerDay('2026-11-03T03:00:00Z', stale, ['CAFE']), '2026-11-03', '過期的舊帳不吃單，退回 03:00');
  const live = [{ venue: 'BAR', day: '2026-12-18', opened_at: '2026-12-17T22:10:00Z', closed_at: null }];
  assert.equal(R.ledgerDay('2026-12-18T20:58:00Z', live, ['BAR']), '2026-12-18', '隔天凌晨 04:58 仍算開帳日');
});

test('每一本帳的小結只計入自己的開帳到關帳期間，前一班訂單不得混入下一班', () => {
  const summary = fn('async function registerSummary(');
  assert.match(summary, /await ordersOfRegister\(reg,/);
  const byRegister = fn('async function ordersOfRegister(');
  assert.match(byRegister, /new Date\(reg\.opened_at\)/);
  assert.match(byRegister, /reg\.closed_at\?new Date\(reg\.closed_at\):new Date\(\)/);
  assert.match(byRegister, /WHERE paid_at>=\$1 AND paid_at<\$2/);
  assert.match(byRegister, /orderLedgerVenue\(o\)===venue/);
});

test('未關帳本跨過營業日仍須列為目前帳並阻擋同店再開帳', () => {
  const openMap = fn('async function registersOpenMap(');
  assert.match(openMap, /WHERE closed_at IS NULL ORDER BY opened_at/);
  assert.doesNotMatch(openMap, /day>=\$1/);
  const i = server.indexOf("app.get('/api/admin/registers',"); const body = server.slice(i, server.indexOf('}));', i));
  assert.match(body, /WHERE day=\$1 OR \(\$2 AND closed_at IS NULL\) ORDER BY opened_at/);
  const open = server.slice(server.indexOf("app.post('/api/admin/registers/open',"), server.indexOf('}));', server.indexOf("app.post('/api/admin/registers/open',")));
  assert.match(open, /WHERE venue=\$1 AND closed_at IS NULL ORDER BY opened_at LIMIT 1/);
  assert.doesNotMatch(open, /day>=\$2/);
});
