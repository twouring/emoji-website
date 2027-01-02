'use strict';

// Standalone copy in both STAY services. No POS, network or process timezone dependencies.
const HOUR = 3600000, DAY = 24 * HOUR;
const DAY_CAP = 2;
const FARES = Object.freeze({
  2: [300, 400], 4: [400, 500], 6: [500, 700], 8: [600, 900],
  10: [700, 1050], 12: [800, 1200], 16: [1000, 1400], 20: [1200, 1600], 24: [1400, 1800],
});
const HOURS = Object.freeze(Object.keys(FARES).map(Number));
const planOf = h => 'assigned_' + h + 'h';
const itemId = (h, peak) => 'm_stay_space_assigned_' + h + '_hours' + (peak ? '_peak' : '');
// Retired passes still count towards capacity and must remain redeemable.
const ALL_HOURS = Object.freeze([...HOURS, 14]);
const price = (h, peak) => h === 14 ? (peak ? 1300 : 900) : FARES[h]?.[peak ? 1 : 0];
const allPlans = Object.freeze(ALL_HOURS.map(planOf));
const plans = Object.freeze(HOURS.map(planOf));
// Only offer the existing POS upgrade products, even when more than two
// durations are eligible at the same time. A new sale does not create a SKU.
const UPGRADES = Object.freeze([[2,12],[10,24],[14,24]].map(Object.freeze));
const hoursOf = id => ALL_HOURS.find(h => id === planOf(h) || id === itemId(h, false) || id === itemId(h, true));
const upgradeId = (from, to, peak) => 'm_stay_upgrade_fixed' +
  (from === 6 && to === 12 ? '' : '_' + from + '_' + to) + (peak ? '_peak' : '');

function stamp(value) {
  const t = typeof value === 'number' ? value : +new Date(value);
  if (!Number.isSafeInteger(t) || t <= 0 || t > 8.64e15 - 2 * DAY) {
    throw Object.assign(new Error('時間格式不正確。'), { code: 'INVALID_TIME', status: 400 });
  }
  return t;
}

// Taipei has a fixed UTC+8 offset. Endpoints are exclusive. Saturday daytime is standard.
function isPeakEntry(value) {
  const d = new Date(stamp(value) + 8 * HOUR);
  const day = d.getUTCDay(), hour = d.getUTCHours();
  return ((day === 5 || day === 6) && hour >= 18) || ((day === 6 || day === 0) && hour < 6);
}

function nextSeatOpening(outAt) {
  const t = stamp(outAt);
  const day = Math.floor((t + 8 * HOUR) / DAY) * DAY - 8 * HOUR;
  return day + (t < day + 12 * HOUR ? 12 : t < day + 22 * HOUR ? 22 : 36) * HOUR;
}

// A scheduled window is not proof that a seat has been cleaned. Only rows
// predating staff confirmation retain the original time-based release.
function cleanUntil(space) {
  const left = stamp(space.out_at);
  if (space.cleaned_at && stamp(space.cleaned_at) >= left) return stamp(space.cleaned_at);
  return space.cleaning_required || space.stay_pass_v === 2 ? Infinity : nextSeatOpening(left);
}

function entryLimit(start, lengthMs) {
  const t = stamp(start);
  if (!Number.isSafeInteger(lengthMs) || lengthMs <= 0) {
    throw Object.assign(new Error('無效的票券時數。'), { code: 'INVALID_PLAN', status: 400 });
  }
  const end = t + lengthMs;
  const cleanTo = nextSeatOpening(end);
  const cleanFrom = cleanTo - 2 * HOUR;
  // Taipei departures: [06:00, 12:00) and [18:00, 22:00). Allow two hours
  // before cleaning, plus the 06:00–08:00 exception for the morning shift.
  // This affects ticket eligibility only. Seat release still needs cleaning.
  const morning = new Date(cleanFrom + 8 * HOUR).getUTCHours() === 10;
  const required = cleanFrom - (morning ? 4 : 2) * HOUR;
  if (end >= required) return null;
  return { cleanFrom, cleanTo, required, nextOpen: required - lengthMs };
}

module.exports = { HOURS, ALL_HOURS, DAY_CAP, UPGRADES, plans, allPlans, planOf, itemId, price, hoursOf, upgradeId, isPeakEntry, nextSeatOpening, cleanUntil, entryLimit };
