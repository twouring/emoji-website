'use strict';

const pass = require('./stay-pass');
const { isPeakEntry } = pass;

const { PLAN_PRICE_TWD } = require('./plans');
const { endsAtAfterActivation } = require('./entitlements');

const ASSIGNED_SEATS = 10;
const ASSIGNED_PLANS = [...pass.plans, 'assigned_month'];
const ASSIGNED_PEAK_TWD = Object.fromEntries(pass.HOURS.map(h => [pass.planOf(h), pass.price(h, true)]));

const OCCUPY_SQL = `SELECT COUNT(*)::int AS n FROM entitlements
  WHERE plan IN (${ASSIGNED_PLANS.map(id => "'"+id+"'").join(',')})
    AND COALESCE(starts_at, purchased_at) < $2
    AND COALESCE(ends_at, purchased_at + CASE plan
          WHEN 'assigned_month' THEN interval '1 month'
          ELSE make_interval(hours => substring(plan from '[0-9]+')::int) END) > $1`;
const WALKIN_SQL = `SELECT COUNT(*)::int AS n FROM table_sessions
  WHERE status='open' AND venue='STAY' AND space IS NOT NULL
    AND COALESCE(space->>'out_at','') = ''
    AND COALESCE(space->>'member_id','') = ''
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(items) l WHERE l->>'item_id' LIKE 'm_stay_space_assigned_%')`;

function posAssignedItemId(id, time = Date.now()) {
  const h = pass.hoursOf(id);
  return h && id.startsWith('m_stay_') ? pass.itemId(h, isPeakEntry(time)) : id;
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

function firstEntryClosed(entryAt) {
  const h = taipeiParts(entryAt).hour;
  return h >= 3 && h < 8;
}

function assertAssignedEntry(plan, entryAt, now = new Date(), lang = 'zh', { preview = false } = {}) {
  if (plan === 'assigned_month' || !ASSIGNED_PLANS.includes(plan)) return;
  if (!preview && firstEntryClosed(entryAt)) {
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
  isPeakEntry, assignedPrice, assignedWindow, parseEntryAt, assertAssignedEntry, firstEntryClosed, taipeiParts,
  posAssignedItemId, isAssignedMenuItem,
};
