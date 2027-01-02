'use strict';
const passes = require('./stay-pass');

// 方案牌價（NT$），線上 Stripe 結帳與現場開通共用。
// 二樓專屬區方案也可使用三樓開放區。
// 現行販售：三樓開放區 250／400／月 5,000；二樓專屬區依 stay-pass 時數定價／月 20,000。二樓專屬區共 10 席。day_4h 代號沿用、時數 6。
// 開幕季單日不限時至 2026/12/31；創始進駐一次付清至 2027/01/31。
// 月／季／年會員與舊開幕優惠已停售；價格保留給既有權益的標籤、補單與退款對帳。
const PLAN_PRICE_TWD = {
  opening_unlimited: 200,
  founding_resident_month: 3000,
  founding_resident_year: 30000,
  day_4h: 250,
  day_12h: 400,
  ...Object.fromEntries(passes.ALL_HOURS.map(h => [passes.planOf(h), passes.price(h, false)])),
  assigned_month: 20000,
  resident: 5000, // 每月扣款金額
  month: 4000,
  quarter: 10000,
  year: 35000,
  year_promo: 35000,
};
const SALE_PLANS = ['opening_unlimited', 'founding_resident_month', 'founding_resident_year', 'day_4h', 'day_12h', ...passes.plans, 'assigned_month', 'resident'];
const RESIDENT_TERM_MONTHS = 12;
const PLAN_SALE_ENDS_AT = {
  opening_unlimited: '2027-01-01T00:00:00+08:00',
  founding_resident_month: '2027-02-01T00:00:00+08:00',
  founding_resident_year: '2027-02-01T00:00:00+08:00',
};

function planIsForSale(plan, now = new Date()) {
  if (!SALE_PLANS.includes(plan)) return false;
  const cutoff = PLAN_SALE_ENDS_AT[plan];
  return !cutoff || new Date(now) < new Date(cutoff);
}

module.exports = { PLAN_PRICE_TWD, SALE_PLANS, RESIDENT_TERM_MONTHS, PLAN_SALE_ENDS_AT, planIsForSale };
