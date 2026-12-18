import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { signToken, verifyToken } = require('../lib/security.js');
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('pos-member 驗證票選好會員後整個營業時段都有效（KK 12/19 不要有效期）', () => {
  const now = Date.now();
  const t = signToken({ sub: 'u1', sid: 'ts_1' }, 's', { purpose: 'pos-member', now });
  assert.equal(verifyToken(t, 's', { purpose: 'pos-member', now: now + 12 * 3600_000 }).sub, 'u1');
  assert.equal(verifyToken(t, 's', { purpose: 'pos-member', now: now + 12 * 3600_000 }).sid, 'ts_1');
  assert.equal(verifyToken(t, 's', { purpose: 'session', now }), null, '不可當登入 token 用');
});

test('掃卡後結帳帶驗證票，不再帶 120 秒的會員卡 QR（錢包折抵「會員卡無效」）', () => {
  const ops = read('public/pos-ops.js'), server = read('server.js');
  assert.match(ops, /member_ticket:out\.member_ticket\|\|''/);
  assert.match(ops, /yan\/lookup',\{method:'POST',body:\{token,session_id:cur\.id\}\}/);
  assert.match(server, /t\.sid&&t\.sid!==s\.id/, '別桌的票不能用');
  assert.doesNotMatch(ops, /member_token:POS_YAN\.member_token/);
  assert.match(server, /const member_ticket = token \? signToken\(\{ sub: user\.id, sid: /);
  assert.match(server, /verifyToken\(memberTicket,\{purpose:'pos-member'\}\)/);
  assert.match(server, /walletVerified=!!\(memberTicket\|\|cardTok\)/);
});
