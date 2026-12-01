import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

/* KK 12/1：POS 操作要記「輸入識別碼的人」，不是登入帳號 */
const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const ops = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/pos.html', import.meta.url), 'utf8');

const actorSrc = server.match(/const actorOf = [^\n]+/)[0];
const actorOf = vm.runInNewContext(actorSrc.replace('const actorOf = ', '(').replace(/;\s*$/, '') + ')');

test('actorOf：有識別碼認人就記那位員工', () => {
  assert.equal(actorOf({ email: 'pos@emoji.tw', pin_operator: { id: 'st_a', name: '張瀞文' } }), '張瀞文');
  assert.equal(actorOf({ operator_staff_id: 'st_b', name: '李洧均', sub: 'staff:st_b', pin_operator: { id: 'st_a', name: '張瀞文' } }), '張瀞文');
  assert.equal(actorOf({ email: 'pos@emoji.tw' }), 'pos@emoji.tw');
  assert.equal(actorOf({ operator_staff_id: 'st_b', name: '李洧均', sub: 'staff:st_b' }), '李洧均');
});

test('auth 驗證 operator_id／X-Operator-Id 後掛 pin_operator（在職＋看得到品牌）', () => {
  const fn = server.slice(server.indexOf('async function attachPinOperator'), server.indexOf('async function sessionAuth'));
  assert.match(fn, /x-operator-id/);
  assert.match(fn, /AND active/);
  assert.match(fn, /staffVisible\(staff, tableOrders\.visibleVenues\(req\.auth\.brands\)\)/);
  assert.match(server, /req\.auth = p;\n\s*await attachPinOperator\(req\);/);
});

test('POS 操作紀錄 body 沒帶 operator_id 時退回 pin_operator', () => {
  const fn = server.slice(server.indexOf('async function recordPosLog'), server.indexOf("app.use('/api/admin', (req, res, next)"));
  assert.match(fn, /auth\.pin_operator\) \{ opId = auth\.pin_operator\.id; opName = auth\.pin_operator\.name; \}/);
});

test('multipart（臨時收支拍照）帶 X-Operator-Id', () => {
  assert.match(html, /body instanceof FormData\) headers = Object\.assign\(\{\}, headers, \{ 'X-Operator-Id': op \}\)/);
  const up = ops.slice(ops.indexOf('async function uploadCashMove'), ops.indexOf('async function cashDrawerMove'));
  assert.match(up, /'X-Operator-Id':opId/);
  const mv = ops.slice(ops.indexOf('async function cashDrawerMove'), ops.indexOf('function bindCashDrawerButton'));
  assert.match(mv, /const op=\(typeof OPERATOR!=='undefined'&&OPERATOR\)\?\{\.\.\.OPERATOR\}:null/);
  assert.match(mv, /uploadCashMove\(r\.id,\{type,amount:n,reason,receipt\},'',op\)/);
});

test('估清／剩餘份數／原物料估清／臨時收支改刪都先認人', () => {
  for (const p of ["/admin/menu/sold-out'", "/admin/menu/stock'", "/admin/menu/material-sold-out'"])
    assert.ok(ops.includes("ensureOperator(()=>opsThen(()=>api('" + p), p);
  assert.match(ops, /ensureOperator\(\(\)=>opsThen\(\(\)=>api\('\/admin\/registers\/'\+b\.dataset\.reg\+'\/cash\/'\+m\.id,\{method:'DELETE'\}\)/);
  assert.equal((ops.match(/ensureOperator\(\(\)=>opsThen\(\(\)=>uploadCashMove\(REG_CASH_OPEN/g) || []).length, 2);
});
