'use strict';
/* 活動票款分潤（KK 2026-12-28，sciwork）：平台管理員可替單場活動設定
   - host_pct：主辦方分得比例（0–100，預設 100＝現行「票價實收 ×90% 全撥主辦」）
   - deduct_dining_credit：先扣掉票種附贈的當日餐飲額度（言文字已用餐點兌現）再分
   - payout：'bank' 匯款（對方開發票或簽勞報單）｜'wallet' 累積到主辦人會員錢包，折抵社群在店內的消費
   - invoice_required：撥款前需主辦方開立發票
   公式（每筆報名）：可分票款＝票價實收－已退票價－餐飲額度（未退款才扣）；撥款＝Σ可分票款 ×（1－10% 金流手續費）× host_pct%，無條件捨去到元。
   例：379 元票、附 200 元額度、50/50 →（379－200）×0.9×0.5＝80.55／人。 */

const FEE_RATE = 0.1;
const PAYOUTS = ['bank', 'wallet'];
const DEFAULT_SHARE = Object.freeze({ host_pct: 100, deduct_dining_credit: false, payout: 'bank', invoice_required: false });

function normalizeShare(input) {
  if (input === null) return null;
  if (!input || typeof input !== 'object') throw new Error('分潤設定格式不正確。');
  const pct = input.host_pct;
  if (!Number.isFinite(pct) || pct < 0 || pct > 100 || Math.round(pct * 100) !== pct * 100) throw new Error('主辦分潤比例需為 0–100（最多兩位小數）。');
  if (input.deduct_dining_credit !== undefined && typeof input.deduct_dining_credit !== 'boolean') throw new Error('扣除餐飲額度設定格式不正確。');
  if (input.invoice_required !== undefined && typeof input.invoice_required !== 'boolean') throw new Error('發票設定格式不正確。');
  const payout = input.payout === undefined ? 'bank' : input.payout;
  if (!PAYOUTS.includes(payout)) throw new Error('撥款方式只可選匯款（bank）或累積到會員錢包（wallet）。');
  const note = String(input.note || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 300);
  return { host_pct: pct, deduct_dining_credit: input.deduct_dining_credit === true, payout, invoice_required: input.invoice_required === true, note };
}
const shareOf = settings => ({ ...DEFAULT_SHARE, ...((settings && settings.revenue_share) || {}) });

/* rows：每筆已付款報名／加購 { paid, venue, tax, kept, refunded, credit }（credit＝該筆餐飲額度總額）
   回傳明細，與 server.js eventTicketLedger 欄位相容（ticket_gross_twd、ticket_refunded_twd、settlement_twd） */
function ledger(rows, share = DEFAULT_SHARE) {
  const s = { ...DEFAULT_SHARE, ...(share || {}) };
  const out = { ticket_gross_twd: 0, ticket_refunded_twd: 0, venue_fee_twd: 0, tax_twd: 0, refund_fee_kept_twd: 0, refunded_twd: 0, dining_credit_twd: 0, shareable_twd: 0, fee_twd: 0, host_pct: s.host_pct, deduct_dining_credit: s.deduct_dining_credit, payout: s.payout, invoice_required: s.invoice_required, settlement_twd: 0 };
  for (const row of rows || []) {
    const paid = Number(row.paid) || 0, venue = Number(row.venue) || 0, tax = Number(row.tax) || 0, kept = Number(row.kept) || 0, refunded = Number(row.refunded) || 0, credit = Math.max(0, Number(row.credit) || 0);
    const ticket = Math.max(0, paid - venue - tax);
    const ticketRefunded = refunded + kept >= paid ? ticket : Math.min(ticket, refunded);
    const net = Math.max(0, ticket - ticketRefunded);
    const creditDeduct = s.deduct_dining_credit && ticketRefunded < ticket ? Math.min(net, credit) : 0;
    out.ticket_gross_twd += ticket; out.venue_fee_twd += venue; out.tax_twd += tax; out.refunded_twd += refunded; out.refund_fee_kept_twd += kept;
    out.ticket_refunded_twd += ticketRefunded; out.dining_credit_twd += creditDeduct; out.shareable_twd += net - creditDeduct;
  }
  const afterFee = out.shareable_twd * (1 - FEE_RATE);
  out.fee_twd = Math.round(out.shareable_twd * FEE_RATE * 100) / 100;
  out.settlement_twd = Math.floor(afterFee * s.host_pct / 100 + 1e-9);
  return out;
}

/* 每人試算（給文件／App 顯示）：票價、額度 → 每張票撥給主辦多少（保留兩位小數） */
function perTicket({ price = 0, credit = 0, share = DEFAULT_SHARE } = {}) {
  const s = { ...DEFAULT_SHARE, ...(share || {}) };
  const base = Math.max(0, price - (s.deduct_dining_credit ? Math.min(price, credit) : 0));
  return Math.round(base * (1 - FEE_RATE) * s.host_pct) / 100;
}

module.exports = { FEE_RATE, PAYOUTS, DEFAULT_SHARE, normalizeShare, shareOf, ledger, perTicket };
