// scripts/test-meta-pixel.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const mp = require('../lib/meta-pixel.js');
const sha = v => crypto.createHash('sha256').update(v).digest('hex');

test('沒設 META_PIXEL_ID 時關閉；格式不對也關閉', () => {
  assert.equal(mp.pixelId({}), '');
  assert.equal(mp.pixelId({ META_PIXEL_ID: 'abc' }), '');
  assert.equal(mp.pixelId({ META_PIXEL_ID: ' 1643272883590523 ' }), '1643272883590523');
  assert.match(mp.pixelScript(''), /off/);
  assert.match(mp.pixelScript('1643272883590523'), /fbq\('init','1643272883590523'\)/);
});

test('手機正規化：台灣 09 開頭轉 886', () => {
  assert.equal(mp.normPhone('0912-345-678'), '886912345678');
  assert.equal(mp.normPhone('+81 90 1234 5678'), '819012345678');
  assert.equal(mp.normPhone('123'), '');
});

test('CAPI 事件只帶雜湊後的 Email／手機，不帶明碼', () => {
  const ev = mp.buildEvent({ name: 'Schedule', eventId: 'resv-x', email: ' A@B.com ', phone: '0912345678', ip: '1.2.3.4', ua: 'UA', time: 1700000000000 });
  assert.deepEqual(ev.user_data.em, [sha('a@b.com')]);
  assert.deepEqual(ev.user_data.ph, [sha('886912345678')]);
  assert.equal(ev.event_id, 'resv-x');
  assert.equal(ev.event_time, 1700000000);
  assert.ok(!JSON.stringify(ev).includes('0912345678'));
  assert.ok(!JSON.stringify(ev).includes('a@b.com'));
});

test('未設定 token 時不送出', async () => {
  assert.deepEqual(await mp.sendEvent({}, { META_PIXEL_ID: '1643272883590523' }), { skipped: true });
});

test('解析訂位來源', () => {
  assert.deepEqual(mp.parseSrc('src:meta|paid|3am_xmas_2026 https://x'), { source: 'meta', medium: 'paid', campaign: '3am_xmas_2026' });
  assert.equal(mp.parseSrc('direct'), null);
  assert.equal(mp.parseSrc(''), null);
});

test('彙總只有數字、依活動與品牌分組', () => {
  const venue = t => (Number(t.slice(0, 2)) >= 8 && Number(t.slice(0, 2)) < 17 ? 'CAFE' : 'BAR');
  const rows = [
    { reserve_time: '19:00', party_size: 4, source: 'src:meta|paid|3am_xmas_2026', status: 'confirmed' },
    { reserve_time: '20:00', party_size: 2, source: 'src:meta|paid|3am_xmas_2026 ig', status: 'arrived' },
    { reserve_time: '10:00', party_size: 1, source: 'direct', status: 'cancelled' },
  ];
  const s = mp.summarize(rows, venue);
  assert.deepEqual(s[0], { source: 'meta', medium: 'paid', campaign: '3am_xmas_2026', venue: 'BAR', bookings: 2, guests: 6, arrived: 1, no_show: 0, cancelled: 0 });
  assert.equal(s[1].source, 'direct'); assert.equal(s[1].cancelled, 1);
  assert.ok(!('name' in s[0]) && !('phone' in s[0]));
});
