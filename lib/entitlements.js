'use strict';

const PLAN_DURATION = {
  opening_unlimited: { ends_at: '2027-01-01T00:00:00+08:00' },
  founding_resident_month: { months: 1 },
  founding_resident_year: { months: 12 },
  day_4h: { hours: 6 },
  day_12h: { hours: 12 },
  ...Object.fromEntries(require('./stay-pass').ALL_HOURS.map(hours => ['assigned_' + hours + 'h', { hours }])),
  assigned_month: { months: 1 },
  resident: { months: 1 }, // 進駐方案：每期扣款開通一個月（入帳時直接帶 starts/ends）
  month: { months: 1 },
  quarter: { months: 3 },
  year: { months: 12 },
  year_promo: { months: 18 },
  founding: null,
};

function addMonthsUTC(date, months) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() < day) d.setUTCDate(0); // clamp month-end
  return d;
}

function addMonthsISO(isoDate /* YYYY-MM-DD */, months) {
  return addMonthsUTC(isoDate + 'T00:00:00.000Z', months).toISOString().slice(0, 10);
}

function endsAtAfterActivation(plan, activatedAt) {
  const spec = PLAN_DURATION[plan];
  if (!spec) throw new Error('founding has fixed window');
  const start = new Date(activatedAt);
  if (spec.ends_at) return new Date(spec.ends_at);
  if (spec.hours) {
    return new Date(start.getTime() + spec.hours * 3600 * 1000);
  }
  return addMonthsUTC(start, spec.months);
}

function autoActivateAt(purchasedAt) {
  return new Date(new Date(purchasedAt).getTime() + 7 * 24 * 3600 * 1000);
}

/* 已預約時段的二樓專屬區單次票（KK 12/26）：starts_at／ends_at 在購買時就定好，未入場前不自動啟用、不覆寫時段 */
function isBookedWindow(ent) {
  return !ent.activated_at && !!ent.starts_at && !!ent.ends_at && ent.plan !== 'founding';
}

function applyLazyAutoActivate(ent, now = new Date()) {
  if (ent.plan === 'founding') return { changed: false, entitlement: ent };
  if (ent.activated_at) return { changed: false, entitlement: ent };
  if (isBookedWindow(ent)) return { changed: false, entitlement: ent };
  const due = autoActivateAt(ent.purchased_at);
  if (now < due) return { changed: false, entitlement: ent };
  const activated_at = due;
  const starts_at = activated_at;
  const ends_at = endsAtAfterActivation(ent.plan, activated_at);
  return {
    changed: true,
    entitlement: { ...ent, activated_at, starts_at, ends_at },
  };
}

function isEntitlementActive(ent, now = new Date()) {
  if (!ent.activated_at || !ent.starts_at || !ent.ends_at) return false;
  const t = +now;
  return t >= +new Date(ent.starts_at) && t < +new Date(ent.ends_at);
}

function deriveMemberAccess(ents, now = new Date()) {
  const normalized = ents.map(e => applyLazyAutoActivate(e, now).entitlement);
  const activeEntitlements = normalized.filter(e => isEntitlementActive(e, now));
  const pending = normalized.filter(
    e => e.plan !== 'founding' && !e.activated_at
  );
  return {
    active: activeEntitlements.length > 0,
    activeEntitlements,
    pending,
    entitlements: normalized,
    lazyChanges: ents
      .map((e, i) => ({ before: e, after: applyLazyAutoActivate(e, now) }))
      .filter(x => x.after.changed)
      .map(x => x.after.entitlement),
  };
}

function pickEntitlementForQr(ents, now = new Date()) {
  const d = deriveMemberAccess(ents, now);
  if (d.activeEntitlements.length) return d.activeEntitlements[0];
  // 預約時段的二樓專屬區：只能在時段內（開始前 15 分鐘起）入場
  const t = +now;
  const pend = d.pending.filter(e => !isBookedWindow(e) || (t >= +new Date(e.starts_at) - 15 * 60000 && t < +new Date(e.ends_at)));
  if (pend.length) return pend[0];
  return null;
}

module.exports = {
  PLAN_DURATION, addMonthsUTC, addMonthsISO, endsAtAfterActivation,
  autoActivateAt, applyLazyAutoActivate, isEntitlementActive,
  deriveMemberAccess, pickEntitlementForQr, isBookedWindow,
};
