import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const A = require('../lib/assigned');

test('尖峰：週五 18:00（含）至週日 06:00（不含），台北時間（KK 12/31）', () => {
  assert.equal(A.isPeakEntry('2026-12-18T10:00:00+08:00'), false); // 五 10:00
  assert.equal(A.isPeakEntry('2026-12-18T17:59:00+08:00'), false);
  assert.equal(A.isPeakEntry('2026-12-18T18:00:00+08:00'), true);
  assert.equal(A.isPeakEntry('2026-12-19T00:00:00+08:00'), true); // 六
  assert.equal(A.isPeakEntry('2026-12-19T23:59:00+08:00'), true);
  assert.equal(A.isPeakEntry('2026-12-20T00:00:00+08:00'), true); // 日 00:00 仍尖峰
  assert.equal(A.isPeakEntry('2026-12-20T05:59:00+08:00'), true);
  assert.equal(A.isPeakEntry('2026-12-20T06:00:00+08:00'), false); // 日 06:00 起一般
  assert.equal(A.isPeakEntry('2026-12-17T20:00:00+08:00'), false); // 四 20:00
  assert.equal(A.isPeakEntry('2027-01-01T02:00:00+08:00'), true); // 12/31 假日前夕例外（KK 12/31 17:05）
});

test('官網與會員卡採用後端報價，POS 尖峰判斷與後端同一條規則', async () => {
  const fs = await import('node:fs');
  const shop = fs.readFileSync('public/brand-sites/stay-square-shop.js', 'utf8');
  const pos = fs.readFileSync('public/pos-space.js', 'utf8');
  const entry = fs.readFileSync('public/brand-sites/stay-entry.js', 'utf8');
  assert.match(shop, /StayEntry\.open\(/);
  assert.match(entry, /\/api\/stay\/assigned\?plan=/);
  assert.doesNotMatch(shop + entry, /isPeakLocal|PEAK_EXTRA|assignedAmt/);
  assert.match(pos, /d\.getDay\(\) === 0 && d\.getHours\(\) < 6/);
  for (const f of ['', 'en/', 'ja/']) for (const page of ['stay-square-cis.html', 'stay-square-book.html']) {
    const h = fs.readFileSync(`public/brand-sites/${f}${page}`, 'utf8');
    assert.doesNotMatch(h, /週六 24:00|Saturday midnight|土曜 24:00|國定假日不加價|public holidays it is off-peak|祝日は加算なし/, f + page);
    assert.match(h, /週日 06:00|Sunday 06:00|日曜 06:00/, f + page);
  }
});

test('二樓專屬區單次依入場收一般／尖峰；月票固定', () => {
  assert.equal(A.assignedPrice('assigned_6h', '2026-12-17T10:00:00+08:00'), 500);
  assert.equal(A.assignedPrice('assigned_6h', '2026-12-18T19:00:00+08:00'), 700);
  assert.equal(A.assignedPrice('assigned_12h', '2026-12-19T09:00:00+08:00'), 1200);
  assert.equal(A.assignedPrice('assigned_month', '2026-12-19T09:00:00+08:00'), 20000);
});

test('佔用窗：半日 6 小時、月票 1 個月', () => {
  const d = A.assignedWindow('assigned_6h', '2026-12-17T10:00:00+08:00');
  assert.equal(+d.end - +d.start, 6 * 3600e3);
  const m = A.assignedWindow('assigned_month', '2026-12-17T10:00:00+08:00');
  assert.ok(+m.end > +m.start);
  assert.equal(A.ASSIGNED_SEATS, 10);
});

test('POS 二樓專屬區依入場切尖峰品項', () => {
  assert.equal(A.posAssignedItemId('m_stay_space_assigned_6_hours', '2026-12-17T10:00:00+08:00'), 'm_stay_space_assigned_6_hours');
  assert.equal(A.posAssignedItemId('m_stay_space_assigned_6_hours', '2026-12-18T19:00:00+08:00'), 'm_stay_space_assigned_6_hours_peak');
  assert.equal(A.posAssignedItemId('m_stay_space_assigned_6_hours_peak', '2026-12-17T10:00:00+08:00'), 'm_stay_space_assigned_6_hours');
});

test('二樓專屬區單次可在 08:00 至半夜 03:00 前入場（KK 12/26）', () => {
  const now = new Date('2026-12-30T12:00:00+08:00');
  for (const t of ['2026-12-31T08:00:00+08:00', '2026-12-31T23:30:00+08:00', '2027-01-01T00:30:00+08:00', '2027-01-01T02:59:00+08:00'])
    assert.doesNotThrow(() => A.assertAssignedEntry('assigned_12h', new Date(t), now), t);
  for (const t of ['2027-01-01T03:00:00+08:00', '2027-01-01T07:59:00+08:00'])
    assert.throws(() => A.assertAssignedEntry('assigned_6h', new Date(t), now), /03:00/, t);
  assert.doesNotThrow(() => A.assertAssignedEntry('assigned_month', new Date('2027-01-01T05:00:00+08:00'), now));
});

test('改版前已結帳的訂單依結帳時的 peak 旗標核對金額，不受新規則影響', async () => {
  const fs = await import('node:fs');
  const srv = fs.readFileSync('server.js', 'utf8');
  assert.match(srv, /function paidAssignedPrice\(plan, meta, entryAt\)/);
  assert.match(srv, /paidAssignedPrice\(meta\.plan, meta, entryAt\)/);
  assert.match(srv, /metaOne\.peak = isPeakEntry\(entryAt\)/);
});

test('假日前夕例外：12/31 18:00（含）至 1/1 06:00（不含）算尖峰，POS 與後端一致', async () => {
  const fs = await import('node:fs');
  assert.equal(A.isPeakEntry('2026-12-31T17:59:00+08:00'), false);
  assert.equal(A.isPeakEntry('2026-12-31T18:00:00+08:00'), true);
  assert.equal(A.isPeakEntry('2026-12-31T20:00:00+08:00'), true);
  assert.equal(A.isPeakEntry('2027-01-01T05:59:00+08:00'), true);
  assert.equal(A.isPeakEntry('2027-01-01T06:00:00+08:00'), false);
  assert.equal(A.isPeakEntry('2027-01-01T08:00:00+08:00'), false);
  assert.equal(A.isPeakEntry('2027-01-01T18:00:00+08:00'), true); // 週五晚上
  assert.equal(A.isPeakEntry('2027-01-07T20:00:00+08:00'), false); // 週四
  assert.equal(A.assignedPrice('assigned_6h', '2026-12-31T20:00:00+08:00'), 700);
  const pos = fs.readFileSync('public/pos-space.js', 'utf8').match(/PEAK_EXTRA = (\[\[[^;]*\]\]);/);
  assert.ok(pos);
  assert.deepEqual(JSON.parse(pos[1].replace(/'/g, '"')), A.PEAK_EXTRA, 'POS 例外清單與後端一致');
});
