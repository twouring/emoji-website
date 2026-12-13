import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../lib/reservations.js');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const row = (time, n, date = '2026-12-15') => ({ reserve_date: date, reserve_time: time, period: R.SLOTS.get(time), party_size: n });

test('客席上限：17 桌、每桌 2 人、用餐 2 小時（KK 12/13）', () => {
  assert.equal(R.TABLES, 17); assert.equal(R.SEATS_PER_TABLE, 2); assert.equal(R.DINE_MINUTES, 120);
  assert.equal(R.tablesFor(1), 1); assert.equal(R.tablesFor(2), 1); assert.equal(R.tablesFor(3), 2); assert.equal(R.tablesFor(6), 3);
});

test('兩小時內重疊才算佔桌', () => {
  const rows = Array.from({ length: 17 }, () => row('19:00', 2));
  const d = '2026-12-15';
  assert.equal(R.tablesLeft(rows, d, '19:00'), 0);
  assert.equal(R.tablesLeft(rows, d, '18:00'), 0, '18:00 吃到 20:00，會撞到 19:00 的桌');
  assert.equal(R.tablesLeft(rows, d, '20:30'), 0);
  assert.equal(R.tablesLeft(rows, d, '21:00'), 17, '19:00 的桌 21:00 釋出');
  assert.equal(R.tablesLeft([row('19:00', 5)], d, '20:00'), 14);
});

test('在咖啡截到 17:00，不卡三點水；凌晨時段算前一營業日', () => {
  const d = '2026-12-15';
  const cafe = Array.from({ length: 17 }, () => row('16:30', 2));
  assert.equal(R.tablesLeft(cafe, d, '18:00'), 17);
  assert.equal(R.tablesLeft(cafe, d, '15:00'), 0);
  const late = Array.from({ length: 17 }, () => row('00:30', 2, '2026-12-16'));
  assert.equal(R.tablesLeft(late, d, '23:00'), 0, '12/16 00:30 屬 12/15 營業日');
  assert.equal(R.tablesLeft(late, '2026-12-16', '23:00'), 17);
  assert.equal(R.tablesLeft(late, d, '02:30'), 17);
});

test('三條訂位路徑與時段 API 都接上客席上限', () => {
  assert.equal((server.match(/await assertCapacity\(r\)/g) || []).length, 3);
  assert.match(server, /assertTableCap\(r,cur\.id\)/);
  assert.match(server, /tables_left: tablesLeft/);
  assert.match(server, /status IN \('new','confirmed','arrived'\) AND id<>\$2/);
  for (const l of ['zh', 'en', 'ja']) { assert.ok(R.MESSAGES[l].tablesFull); assert.match(R.MESSAGES[l].tablesFew, /\{n\}.*\{p\}/); }
});
