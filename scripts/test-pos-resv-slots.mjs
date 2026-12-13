import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const R = require('../lib/reservations.js');
const src = readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');

const slotOf = (from, to) => {
  const o = [];
  for (let m = from; m < to; m += 30) o.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return o;
};

test('POS 櫃檯登記時段與伺服器同一套：假日兩小時一梯、平日 09:00 起每 30 分', () => {
  assert.match(src, /const cafeResvSlots=/);
  assert.doesNotMatch(src, /slotOf\(8\*60,17\*60\)/, '不再列出已取消的 08:00／08:30');
  assert.match(src, /slotOf\(9\*60,17\*60\)/);
  assert.match(src, new RegExp(R.CAFE_HOLIDAY_TIMES.map(t => `'${t}'`).join(',')));
  assert.match(src, /timeSelectHtml\(RESV_FROM\)/);
  assert.match(src, /timeSelectHtml\(editing\.reserve_date,editing\.reserve_time\)/);
  assert.match(src, /bindResvTime\('#resv-new-date'/);
  assert.match(src, /bindResvTime\('#re-date'/);
});

test('抽出 cafeResvSlots：週末兩小時一梯、平日含 09:30 不含 08:00', () => {
  const m = src.match(/const cafeResvSlots=d=>\{[\s\S]*?slotOf\(9\*60,17\*60\);\}/);
  assert.ok(m, 'cafeResvSlots 函式要能從原始碼抽出');
  const cafeResvSlots = new Function('slotOf', `${m[0]}; return cafeResvSlots;`)(slotOf);
  assert.deepEqual(cafeResvSlots('2026-12-13'), R.CAFE_HOLIDAY_TIMES, '週日＝假日整點');
  assert.deepEqual(cafeResvSlots('2026-12-12'), R.CAFE_HOLIDAY_TIMES, '週六＝假日整點');
  const weekday = cafeResvSlots('2026-12-14');
  assert.ok(weekday.includes('09:00') && weekday.includes('09:30') && weekday.includes('16:30'));
  assert.ok(!weekday.includes('08:00') && !weekday.includes('08:30') && !weekday.includes('17:00'));
  assert.equal(weekday.length, 16);
});
