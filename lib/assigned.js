'use strict';

const pass = require('./stay-pass');
const { isPeakEntry } = pass;

const { PLAN_PRICE_TWD } = require('./plans');
const { endsAtAfterActivation } = require('./entitlements');

const ASSIGNED_SEATS = 10;
const ASSIGNED_PLANS = [...pass.allPlans, 'assigned_month'];
const ASSIGNED_PEAK_TWD = Object.fromEntries(pass.ALL_HOURS.map(h => [pass.planOf(h), pass.price(h, true)]));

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

function assertAssignedEntry(plan, entryAt, now = new Date(), lang = 'zh') {
  if (plan === 'assigned_month' || !ASSIGNED_PLANS.includes(plan)) return;
  if (+entryAt < +now - 15 * 60000) {
    const e = new Error(lang === 'en' ? 'This entry time has passed.' : lang === 'ja' ? '入場時刻を過ぎています。' : '入場時間已過。'); e.status = 400; throw e;
  }
}

// Every cleaning and peak boundary is on the hour in Taipei. Saturday
// covers both peak windows, Monday has all 24 standard hours.
function isFareAvailable(hours, peak) {
  if (!pass.HOURS.includes(hours)) return false;
  const start = Date.parse(peak ? '2026-12-19T00:00:00+08:00' : '2026-12-21T00:00:00+08:00');
  for (let i = 0; i < 24; i++) {
    const t = start + i * 3600000;
    if (isPeakEntry(t) === peak && !pass.entryLimit(t, hours * 3600000)) return true;
  }
  return false;
}

module.exports = {
  isFareAvailable,
  ASSIGNED_SEATS, ASSIGNED_PLANS, ASSIGNED_PEAK_TWD, OCCUPY_SQL, WALKIN_SQL,
  isPeakEntry, assignedPrice, assignedWindow, parseEntryAt, assertAssignedEntry, taipeiParts,
  posAssignedItemId, isAssignedMenuItem,
};
