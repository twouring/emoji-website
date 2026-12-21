import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const R = createRequire(import.meta.url)('../lib/reservations.js');

test('韓文訂位資料、驗證錯誤與確認信', () => {
  const now = new Date('2026-12-21T00:00:00Z');
  const body = { lang: 'ko-KR', date: '2026-12-22', time: '11:00', party_size: 2, name: 'Kim', phone: '+821012345678', email: 'kim@example.com' };
  const r = R.normalizeReservation(body, now);
  assert.equal(r.lang, 'ko');
  assert.throws(() => R.normalizeReservation({ ...body, email: 'bad' }, now), e => e.code === 'email' && /이메일/.test(e.message));
  assert.deepEqual(Object.keys(R.MESSAGES.ko).sort(), Object.keys(R.MESSAGES.zh).sort());
  assert.match(R.guestSubject(r), /예약/);
  const mail = R.guestMail(r, '1221-01');
  for (const part of ['예약', '1221-01', '11:10', '2명', '+886-921-102-067']) assert.ok(mail.includes(part), part);
  assert.match(R.staffMail(r, '1221-01', 'https://example.com'), /語言：ko/);
});

test('韓文介面字典涵蓋所有動態文字與 LINE 按鈕', () => {
  const source = readFileSync(new URL('../public/reserve.js', import.meta.url), 'utf8');
  const dictionary = source.match(/var DICT=({[\s\S]*?\n  });/);
  assert.ok(dictionary);
  const dict = vm.runInNewContext('(' + dictionary[1] + ')');
  assert.deepEqual(Object.keys(dict.ko).sort(), Object.keys(dict.zh).sort());
  assert.deepEqual(Object.keys(dict.ko.p).sort(), Object.keys(dict.zh.p).sort());
  assert.deepEqual(Object.keys(dict.ko.parts).sort(), Object.keys(dict.zh.parts).sort());
  assert.match(source, /ko:'LINE[^']+'/);
});
