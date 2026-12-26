import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const A = require('../lib/assigned');

test('尖峰：週五 18:00 起至週六結束；週日與週五下午不加', () => {
  assert.equal(A.isPeakEntry('2026-12-18T10:00:00+08:00'), false); // 五 10:00
  assert.equal(A.isPeakEntry('2026-12-18T17:59:00+08:00'), false);
  assert.equal(A.isPeakEntry('2026-12-18T18:00:00+08:00'), true);
  assert.equal(A.isPeakEntry('2026-12-19T00:00:00+08:00'), true); // 六
  assert.equal(A.isPeakEntry('2026-12-19T23:59:00+08:00'), true);
  assert.equal(A.isPeakEntry('2026-12-20T00:00:00+08:00'), false); // 日
});

test('指定席單次依入場收一般／尖峰；月票固定', () => {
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

test('POS 指定席依入場切尖峰品項', () => {
  assert.equal(A.posAssignedItemId('m_stay_space_assigned_6_hours', '2026-12-17T10:00:00+08:00'), 'm_stay_space_assigned_6_hours');
  assert.equal(A.posAssignedItemId('m_stay_space_assigned_6_hours', '2026-12-18T19:00:00+08:00'), 'm_stay_space_assigned_6_hours_peak');
  assert.equal(A.posAssignedItemId('m_stay_space_assigned_6_hours_peak', '2026-12-17T10:00:00+08:00'), 'm_stay_space_assigned_6_hours');
});

test('指定席單次可在 08:00 至半夜 03:00 前入場（KK 12/26）', () => {
  const now = new Date('2026-12-30T12:00:00+08:00');
  for (const t of ['2026-12-31T08:00:00+08:00', '2026-12-31T23:30:00+08:00', '2027-01-01T00:30:00+08:00', '2027-01-01T02:59:00+08:00'])
    assert.doesNotThrow(() => A.assertAssignedEntry('assigned_12h', new Date(t), now), t);
  for (const t of ['2027-01-01T03:00:00+08:00', '2027-01-01T07:59:00+08:00'])
    assert.throws(() => A.assertAssignedEntry('assigned_6h', new Date(t), now), /03:00/, t);
  assert.doesNotThrow(() => A.assertAssignedEntry('assigned_month', new Date('2027-01-01T05:00:00+08:00'), now));
});
