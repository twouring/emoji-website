import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { signToken, verifyToken } = require('../lib/security.js');
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('pos-member 驗證票 30 分鐘有效，超過就失效', () => {
  const now = Date.now();
  const t = signToken({ sub: 'u1' }, 's', { purpose: 'pos-member', now });
  assert.equal(verifyToken(t, 's', { purpose: 'pos-member', now: now + 5 * 60_000 }).sub, 'u1');
  assert.equal(verifyToken(t, 's', { purpose: 'pos-member', now: now + 31 * 60_000 }), null);
  assert.equal(verifyToken(t, 's', { purpose: 'session', now }), null, '不可當登入 token 用');
});

test('掃卡後結帳帶驗證票，不再帶 120 秒的會員卡 QR（錢包折抵「會員卡無效」）', () => {
  const ops = read('public/pos-ops.js'), server = read('server.js');
  assert.match(ops, /member_ticket:out\.member_ticket\|\|''/);
  assert.doesNotMatch(ops, /member_token:POS_YAN\.member_token/);
  assert.match(server, /const member_ticket = token \? signToken\(\{ sub: user\.id \}, \{ purpose: 'pos-member' \}\)/);
  assert.match(server, /verifyToken\(memberTicket,\{purpose:'pos-member'\}\)/);
  assert.match(server, /walletVerified=!!\(memberTicket\|\|cardTok\)/);
});
