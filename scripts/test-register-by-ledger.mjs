// 開關帳看帳不看時間（KK 11/5）：過了 03:00 營業日換日，還沒關的帳仍算開帳中
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  assert.match(body, /r\.venue===v&&\+new Date\(r\.opened_at\)<=t&&\(!r\.closed_at\|\|t<\+new Date\(r\.closed_at\)\)/);
  assert.match(body, /r\?r\.day:tableOrders\.MenuLib\.businessDay\(t\)/);
  assert.match(fn('async function registerSummary('), /ordersOfRegister\(reg,/);
  assert.equal((server.match(/await ordersOfDay\(day,/g) || []).length, 1, 'sales');
});
test('查單依付款時間的營業日，與帳本無關（KK 11/17）', () => {
  const i = server.indexOf("app.get('/api/admin/orders/history',"); const body = server.slice(i, server.indexOf('}));', i));
  assert.doesNotMatch(body, /ordersOfDay|pos_registers/);
  assert.match(body, /FROM table_orders WHERE paid_at>=\$1 AND paid_at<\$2 ORDER BY paid_at DESC`,\[from,to\]/);
  assert.match(body, /T03:00:00\+08:00/);
});
test('開帳：同品牌還有沒關的帳（不論哪天）就擋', () => {
  assert.match(server, /'register-open:'\+venue/);
});

test('沒關的舊帳只延到隔一個營業日，不吃更晚的單（BOWEN 11/5：10/12 測試帳吃掉 11/3 起在咖啡的單）', () => {
  assert.match(server, /const liveFloor=\(\)=>dayMinus1\(tableOrders\.MenuLib\.businessDay\(\)\)/);
  assert.match(server, /r\.day>=floor&&r\.day<=bd/);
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
