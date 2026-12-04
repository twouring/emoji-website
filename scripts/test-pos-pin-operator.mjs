import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

/* KK 12/4：POS 操作嚴禁以登入帳號為判斷，只記這次輸入識別碼的人 */
const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const ops = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/pos.html', import.meta.url), 'utf8');
const security = fs.readFileSync(new URL('../lib/security.js', import.meta.url), 'utf8');

const actorSrc = server.match(/const actorOf = [^\n]+/)[0];
const actorOf = vm.runInNewContext(actorSrc.replace('const actorOf = ', '(').replace(/;\s*$/, '') + ')');

test('actorOf：只記識別碼認人，登入 Email／員工帳號一律不算', () => {
  assert.equal(actorOf({ email: 'pos@emoji.tw', pin_operator: { id: 'st_a', name: '張瀞文' } }), '張瀞文');
  assert.equal(actorOf({ operator_staff_id: 'st_b', name: '李洧均', sub: 'staff:st_b', pin_operator: { id: 'st_a', name: '張瀞文' } }), '張瀞文');
  assert.equal(actorOf({ email: 'pos@emoji.tw' }), '');
  assert.equal(actorOf({ operator_staff_id: 'st_b', name: '李洧均', sub: 'staff:st_b' }), '');
  assert.equal(actorOf({ agent: true }), 'admin-api-key');
  assert.equal(actorOf({ email: 'kk@x', super: true }), '');
});

test('attachPinOperator：不接受裸 operator_id；要票券或這次輸入的識別碼', () => {
  const fn = server.slice(server.indexOf('async function attachPinOperator'), server.indexOf('async function sessionAuth'));
  assert.doesNotMatch(fn, /x-operator-id/);
  assert.doesNotMatch(fn, /body\.operator_id/);
  assert.match(fn, /x-operator-ticket/);
  assert.match(fn, /purpose:\s*'pos-operator'/);
  assert.match(fn, /x-manager-pin/);
  assert.match(fn, /b\.pin/);
  assert.match(server, /if \(!pinOperatorExempt\(req\) && !req\.auth\.pin_operator\) return res\.status\(403\)/);
});

test('POS 寫入沒識別碼就 403；認人／自動列印／心跳除外', () => {
  const fn = server.slice(server.indexOf('function pinOperatorExempt'), server.indexOf('async function attachPinOperator'));
  assert.match(fn, /isPosHost\(req\)/);
  assert.match(fn, /\/api\/admin\/staff\/verify/);
  assert.match(fn, /kitchen-print-jobs/);
  assert.match(fn, /remote-print/);
  assert.match(fn, /print-station/);
  assert.match(fn, /linepay\/check/);
  assert.doesNotMatch(fn, /operator_staff_id/);
});

test('staff/verify 發 pos-operator 票；security 有 10 分鐘 TTL', () => {
  assert.match(server, /signToken\(\{op:staff\.id,name:staff\.name,pos_venue:pinVenue/);
  assert.match(server, /purpose:'pos-operator'/);
  assert.match(security, /purpose === 'pos-operator'/);
  assert.match(security, /POS_OPERATOR_TTL_MS = 10 \* 60_000/);
});

test('操作紀錄不退回登入帳號', () => {
  const fn = server.slice(server.indexOf('async function recordPosLog'), server.indexOf("app.use('/api/admin', (req, res, next)"));
  assert.doesNotMatch(fn, /auth\.operator_staff_id/);
  assert.doesNotMatch(fn, /auth\.email/);
  assert.match(fn, /auth\.pin_operator && auth\.pin_operator\.id/);
});

test('店長權限看輸入識別碼的人，不看登入帳號', () => {
  const fn = server.slice(server.indexOf('async function managerOrAdmin'), server.indexOf('const ownBrandOnly'));
  assert.match(fn, /req\.auth\.pin_operator/);
  assert.match(fn, /op\.id/);
  assert.doesNotMatch(fn, /operator_staff_id\)]\.rows/);
  assert.match(server, /req\.auth\.pin_operator&&String\(r\.staff_id\)===String\(req\.auth\.pin_operator\.id\)/);
  const ce = server.slice(server.indexOf('async function contentEditor'), server.indexOf("app.get('/api/admin/menu/items'"));
  assert.match(ce, /req\.auth\.pin_operator&&req\.auth\.pin_operator\.id/);
  assert.doesNotMatch(ce, /operator_staff_id/);
});

test('前端：寫入帶票券；沒票就跳識別碼鍵盤；認人結果存 ticket', () => {
  assert.match(html, /function posWriteNeedsPin\(path, method\)/);
  assert.match(html, /'X-Operator-Ticket': ticket/);
  assert.match(html, /d\.need_operator_pin/);
  assert.match(ops, /ticket:out\.ticket/);
  const up = ops.slice(ops.indexOf('async function uploadCashMove'), ops.indexOf('async function cashDrawerMove'));
  assert.match(up, /'X-Operator-Ticket':ticket/);
});
