'use strict';

const { PLAN_PRICE_TWD } = require('./plans');
const { endsAtAfterActivation } = require('./entitlements');

const ASSIGNED_SEATS = 10;
const ASSIGNED_PLANS = ['assigned_6h', 'assigned_12h', 'assigned_month'];
const ASSIGNED_PEAK_TWD = { assigned_6h: 700, assigned_12h: 1200 };

const OCCUPY_SQL = `SELECT COUNT(*)::int AS n FROM entitlements
  WHERE plan IN ('assigned_6h','assigned_12h','assigned_month')
    AND COALESCE(starts_at, purchased_at) < $2
    AND COALESCE(ends_at, purchased_at + CASE plan
          WHEN 'assigned_month' THEN interval '1 month'
          WHEN 'assigned_12h' THEN interval '12 hours'
          ELSE interval '6 hours' END) > $1`;
const WALKIN_SQL = `SELECT COUNT(*)::int AS n FROM table_sessions
  WHERE status='open' AND venue='STAY' AND space IS NOT NULL
    AND COALESCE(space->>'out_at','') = ''
    AND COALESCE(space->>'member_id','') = ''
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(items) l WHERE l->>'item_id' LIKE 'm_stay_space_assigned_%')`;

function posAssignedItemId(id, now = new Date()) {
  const peak = isPeakEntry(now);
  if (id === 'm_stay_space_assigned_6_hours') return peak ? 'm_stay_space_assigned_6_hours_peak' : id;
  if (id === 'm_stay_space_assigned_6_hours_peak') return peak ? id : 'm_stay_space_assigned_6_hours';
  if (id === 'm_stay_space_assigned_12_hours') return peak ? 'm_stay_space_assigned_12_hours_peak' : id;
  if (id === 'm_stay_space_assigned_12_hours_peak') return peak ? id : 'm_stay_space_assigned_12_hours';
  return id;
}

function isAssignedMenuItem(id) {
  return String(id || '').startsWith('m_stay_space_assigned_');
}

function taipeiParts(d) {
  const s = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei', weekday: 'short',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(d));
  const g = t => s.find(x => x.type === t)?.value;
  return { wd: { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[g('weekday')], hour: +g('hour'), minute: +g('minute') };
}

/* 尖峰（KK 2026-12-31 更正）：首次入場在台北時間週五 18:00（含）至週日 06:00（不含） */
/* 特定假日前夕的尖峰例外（KK 2026-12-31 17:05：「12/31 算假日」「算尖峰」）：台北時間，[start, end)。比照週五晚上。
   新增日期只改這裡；官網及會員卡透過 /api/stay/assigned 取得報價。POS pos-space.js 另有同值清單（test-assigned 比對）。 */
const PEAK_EXTRA = [
  ['2026-12-31T18:00:00+08:00', '2027-01-01T06:00:00+08:00'],
];
function isPeakEntry(d) {
  const t = +new Date(d);
  if (PEAK_EXTRA.some(([s, e]) => t >= Date.parse(s) && t < Date.parse(e))) return true;
  const p = taipeiParts(d);
  return (p.wd === 5 && p.hour >= 18) || p.wd === 6 || (p.wd === 0 && p.hour < 6);
}

function assignedPrice(plan, entryAt = new Date()) {
  if (!ASSIGNED_PEAK_TWD[plan]) return PLAN_PRICE_TWD[plan];
  return isPeakEntry(entryAt) ? ASSIGNED_PEAK_TWD[plan] : PLAN_PRICE_TWD[plan];
}

function assignedWindow(plan, entryAt) {
  const start = new Date(entryAt);
  return { start, end: endsAtAfterActivation(plan, start) };
}

function parseEntryAt(raw, now = new Date()) {
  if (raw == null || raw === '') return now;
  const d = new Date(raw);
  if (Number.isNaN(+d)) {
    const e = new Error('入場時間不正確。'); e.status = 400; throw e;
  }
  return d;
}

function assertAssignedEntry(plan, entryAt, now = new Date(), lang = 'zh') {
  if (plan === 'assigned_month' || !ASSIGNED_PLANS.includes(plan)) return;
  const h = taipeiParts(entryAt).hour;
  if (h >= 3 && h < 8) {
    const e = new Error(lang === 'en' ? 'Private Area day passes require check-in from 8 am until before 3 am the next day.'
      : lang === 'ja' ? '2階専用エリアの都度券は朝8時から翌朝3時前までにご入場ください。'
      : '二樓專屬區單次票請在 08:00 至半夜 03:00 前入場。'); e.status = 400; throw e;
  }
  if (+entryAt < +now - 15 * 60000) {
    const e = new Error('入場時間已過。'); e.status = 400; throw e;
  }
}

module.exports = {
  ASSIGNED_SEATS, ASSIGNED_PLANS, ASSIGNED_PEAK_TWD, OCCUPY_SQL, WALKIN_SQL,
  PEAK_EXTRA, isPeakEntry, assignedPrice, assignedWindow, parseEntryAt, assertAssignedEntry, taipeiParts,
  posAssignedItemId, isAssignedMenuItem,
};
