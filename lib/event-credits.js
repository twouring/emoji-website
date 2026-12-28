'use strict';
/* 活動當日餐飲額度（KK 2026-12-28，sciwork scitalks）：票種設 dining_credit_twd（每張票 NT$），
   報名成立（registered）的參加者在「活動開始前 3 小時」自動入會員錢包（wallet_ledger kind='event_credit'），
   到櫃檯出示 App 會員卡即可用「會員錢包」付款；只在活動當天有效，過期收回未用完的部分（event_credit_expire），
   退票／取消收回（event_credit_void）。額度優先於一般錢包餘額扣用（先到期先用）。
   純函式；寫 DB 在 server.js（鎖會員、同一交易、以 kind+ref_id 唯一索引保證冪等）。 */

const MAX_CREDIT = 10000;
const OPEN_BEFORE_MS = 3 * 3600e3;   // 活動開始前 3 小時入帳
const GRACE_AFTER_END_MS = 3600e3;   // 活動結束後至少再留 1 小時
const CREDIT_KINDS = ['event_credit', 'event_credit_expire', 'event_credit_void'];
const VOID_STATUSES = ['refunded', 'refund_pending', 'cancelled', 'expired', 'declined'];

function normalizeCredit(v) {
  if (v === undefined || v === null || v === '') return 0;
  if (!Number.isSafeInteger(v) || v < 0 || v > MAX_CREDIT) throw new Error(`餐飲額度必須是 0–${MAX_CREDIT} 的整數。`);
  return v;
}

/* 台北日期當天 23:59:59.999 */
function taipeiDayEnd(ms) {
  const d = new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);
  return Date.parse(d + 'T23:59:59.999+08:00');
}

/* 可用時段：開始前 3 小時 ～ max(活動當天台北 23:59, 結束後 1 小時)。沒有開始時間＝不發。 */
function creditWindow(event) {
  const start = Date.parse(event && event.starts_at);
  if (!Number.isFinite(start)) return null;
  const endRaw = Date.parse(event.ends_at);
  const end = Number.isFinite(endRaw) ? endRaw : start + 6 * 3600e3;
  return { opens_at: new Date(start - OPEN_BEFORE_MS).toISOString(), expires_at: new Date(Math.max(taipeiDayEnd(start), end + GRACE_AFTER_END_MS)).toISOString() };
}

/* 一筆報名應得的額度：以報名當下的票種快照為準（之後改票種不影響已報名者）；
   舊報名的快照沒有這個欄位時，退回活動目前同 id 票種的設定。多張票＝每張都給，入買票人的錢包。 */
function creditFor(reg, tickets) {
  const snap = (reg && reg.ticket_snapshot) || {};
  let per = snap.dining_credit_twd;
  if (per === undefined) { const t = (tickets || []).find(x => x && x.id === snap.id); per = t ? t.dining_credit_twd : 0; }
  per = Math.floor(Number(per) || 0);
  if (per <= 0) return 0;
  return Math.min(MAX_CREDIT * 100, per * Math.max(1, Math.floor(Number(reg.quantity) || 1)));
}
const creditRef = reg => `${reg.id}:v${Math.max(1, Number(reg.ticket_version) || 1)}`;

/* 依時間順序重播錢包流水，算出每筆活動額度目前還剩多少：
   - 結帳扣款（spend）先扣仍有效的活動額度（依入帳先後），不足再扣一般餘額
   - 作廢退回（void_spend）／取消品項退回（refund）優先還給當初被扣的活動額度（該額度尚未收回時）
   - 收回（expire／void）把該額度歸零 */
function creditBuckets(rows) {
  const sorted = (Array.isArray(rows) ? rows : []).slice().sort((a, b) => (Date.parse(a.created_at) - Date.parse(b.created_at)) || String(a.id).localeCompare(String(b.id)));
  const buckets = new Map(), used = new Map();
  for (const r of sorted) {
    const d = Number(r.delta) || 0;
    if (r.kind === 'event_credit') buckets.set(r.ref_id, { left: Math.max(0, d), granted: Math.max(0, d), closed: false });
    else if (r.kind === 'event_credit_expire' || r.kind === 'event_credit_void') { const b = buckets.get(r.ref_id); if (b) { b.left = 0; b.closed = true; } }
    else if (r.kind === 'spend' && d < 0) {
      let need = -d; const takes = [];
      for (const [ref, b] of buckets) { if (need <= 0) break; if (b.closed || b.left <= 0) continue; const t = Math.min(b.left, need); b.left -= t; need -= t; takes.push([ref, t]); }
      used.set(String(r.ref_id), takes);
    } else if ((r.kind === 'void_spend' || r.kind === 'refund') && d > 0) {
      const order = String(r.ref_id).split(':')[0], takes = used.get(order) || [];
      let back = d;
      for (let i = takes.length - 1; i >= 0 && back > 0; i--) { const [ref, t] = takes[i], b = buckets.get(ref); if (!b || b.closed || t <= 0) continue; const g = Math.min(t, back); b.left += g; takes[i][1] -= g; back -= g; }
    }
  }
  return buckets;
}
const balanceOf = rows => (Array.isArray(rows) ? rows : []).reduce((s, r) => s + (Number(r.delta) || 0), 0);

/* 某筆額度目前可收回的金額（不超過錢包餘額，避免收成負數） */
function remaining(rows, ref) {
  const b = creditBuckets(rows).get(ref);
  if (!b || b.closed) return 0;
  return Math.max(0, Math.min(b.left, balanceOf(rows)));
}

const newId = () => 'wl_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
const has = (rows, kind, ref) => (rows || []).some(r => r.kind === kind && r.ref_id === ref);

/* 入帳：同一筆報名（同票券版本）只入一次 */
function applyGrant(rows, { userId, reg, amount, eventTitle, at }) {
  const ref = creditRef(reg);
  if (!(amount > 0) || has(rows, 'event_credit', ref)) return null;
  return { id: newId(), user_id: userId, kind: 'event_credit', delta: amount, brand: '', ref_type: 'event', ref_id: ref, reason: `活動餐飲額度：${String(eventTitle || '').slice(0, 150)}`, operator_id: null, operator_name: '', actor: 'system', created_at: new Date(at || Date.now()).toISOString() };
}
/* 收回（kind＝event_credit_expire 到期／event_credit_void 退票）：金額 0 也寫一筆，當作「已處理」標記 */
function applyClose(rows, { userId, ref, kind, eventTitle, at }) {
  if (!CREDIT_KINDS.includes(kind) || kind === 'event_credit') throw new Error('收回種類不正確。');
  if (!has(rows, 'event_credit', ref) || has(rows, 'event_credit_expire', ref) || has(rows, 'event_credit_void', ref)) return null;
  const n = remaining(rows, ref);
  return { id: newId(), user_id: userId, kind, delta: -n, brand: '', ref_type: 'event', ref_id: ref, reason: `${kind === 'event_credit_void' ? '退票收回' : '活動結束收回'}：${String(eventTitle || '').slice(0, 150)}`, operator_id: null, operator_name: '', actor: 'system', created_at: new Date(at || Date.now()).toISOString() };
}

module.exports = { MAX_CREDIT, OPEN_BEFORE_MS, CREDIT_KINDS, VOID_STATUSES, normalizeCredit, creditWindow, creditFor, creditRef, creditBuckets, remaining, applyGrant, applyClose };
