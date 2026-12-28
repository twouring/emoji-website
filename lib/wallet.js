/* 會員錢包（現金點數，KK 12/10）：1 點＝NT$1，無到期日，跨四品牌折抵；不可兌現、不可轉讓。
   與會員點數（lib/yan.js，消費累積／兌換品項）完全分開：這裡是新臺幣餘額，只做「入金／調整／結帳扣款／退回」。
   純函式；餘額一律由 wallet_ledger 流水加總重建，不另存快取欄位。寫 DB 由 server.js 做（鎖會員、同一交易）。 */
'use strict';

const MAX_AMOUNT = 100000;
const KINDS = ['topup', 'adjust', 'spend', 'void_spend', 'refund', 'event_credit', 'event_credit_expire', 'event_credit_void'];

function iso(v) {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(+d) ? null : d.toISOString();
}
function row(partial) {
  return {
    id: partial.id || 'wl_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36),
    user_id: partial.user_id,
    kind: partial.kind,
    delta: partial.delta,
    brand: partial.brand || '',
    ref_type: partial.ref_type || 'order',
    ref_id: partial.ref_id,
    reason: partial.reason || '',
    operator_id: partial.operator_id || null,
    operator_name: partial.operator_name || '',
    actor: partial.actor || '',
    created_at: iso(partial.created_at) || new Date().toISOString(),
  };
}
const list = rows => (Array.isArray(rows) ? rows : []);
const has = (rows, kind, refId) => list(rows).some(r => r.kind === kind && r.ref_id === refId);
const err = (msg, status = 400) => Object.assign(Error(msg), { status });

function balance(rows) {
  return list(rows).reduce((s, r) => s + (Number(r.delta) || 0), 0);
}
function reasonText(reason) {
  const why = String(reason || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 200);
  if (why.length < 2) throw err('請填寫原因（2 字以上），錢包異動要留痕。');
  return why;
}
function needOperator(operator) {
  if (!operator || !operator.id) throw err('請先輸入經手人 4 位數識別碼，錢包異動要記是誰操作的。');
  return operator;
}

/* 管理員入金：正整數 1–100000 */
function applyTopup(rows, { userId, amount, reason, operator, actor, at } = {}) {
  const out = list(rows).slice();
  const n = Number(amount);
  if (!Number.isInteger(n) || n < 1 || n > MAX_AMOUNT) throw err(`入金金額須為 1–${MAX_AMOUNT} 的整數。`);
  const why = reasonText(reason), op = needOperator(operator);
  const rec = row({ user_id: userId, kind: 'topup', delta: n, ref_type: 'manual', ref_id: 'tp_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36), reason: why, operator_id: op.id, operator_name: op.name || '', actor: actor || '', created_at: at });
  out.push(rec);
  return { rows: out, delta: n, rec };
}
/* 管理員調整：可正可負（更正誤入金、補發），負數不得讓餘額低於 0 */
function applyAdjust(rows, { userId, amount, reason, operator, actor, at } = {}) {
  const out = list(rows).slice();
  const n = Number(amount);
  if (!Number.isInteger(n) || Math.abs(n) > MAX_AMOUNT) throw err(`調整金額須為 ±1–${MAX_AMOUNT} 的整數。`);
  if (n === 0) throw err('調整金額不得為 0。');
  const why = reasonText(reason), op = needOperator(operator);
  if (n < 0 && balance(out) + n < 0) throw err(`扣減超過目前餘額 NT$${balance(out).toLocaleString('zh-TW')}。`);
  const rec = row({ user_id: userId, kind: 'adjust', delta: n, ref_type: 'manual', ref_id: 'aj_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36), reason: why, operator_id: op.id, operator_name: op.name || '', actor: actor || '', created_at: at });
  out.push(rec);
  return { rows: out, delta: n, rec };
}
/* 結帳扣款：ref_id＝出餐單號，同一張單只扣一次（冪等）；餘額不足 400 */
function applySpend(rows, { userId, orderId, amount, brand, at } = {}) {
  const out = list(rows).slice();
  if (!orderId || has(out, 'spend', orderId)) return { rows: out, used: 0 };
  const n = Number(amount);
  if (!Number.isInteger(n) || n < 1) throw err('錢包折抵金額須為正整數。');
  const avail = balance(out);
  if (n > avail) throw err(`錢包餘額不足（需要 NT$${n.toLocaleString('zh-TW')}，目前 NT$${avail.toLocaleString('zh-TW')}）。`);
  out.push(row({ user_id: userId || (out[0] && out[0].user_id), kind: 'spend', delta: -n, brand: brand || '', ref_type: 'order', ref_id: orderId, created_at: at }));
  return { rows: out, used: n };
}
/* 這張單目前還留在錢包裡的實扣（扣款 − 已退）；整單作廢／取消品項都只退這個數 */
function spentOn(rows, orderId) {
  let n = 0;
  for (const r of list(rows)) {
    if (r.kind === 'spend' && r.ref_id === orderId) n += -Number(r.delta) || 0;
    if (r.kind === 'void_spend' && r.ref_id === orderId) n -= Number(r.delta) || 0;
    if (r.kind === 'refund' && String(r.ref_id).startsWith(orderId + ':')) n -= Number(r.delta) || 0;
  }
  return Math.max(0, n);
}
/* 整單作廢：退回剩餘實扣，冪等；沒扣過＝空操作 */
function applyVoidSpend(rows, { orderId, at } = {}) {
  const out = list(rows).slice();
  if (!orderId || has(out, 'void_spend', orderId)) return { rows: out, delta: 0 };
  const spend = out.find(r => r.kind === 'spend' && r.ref_id === orderId);
  const left = spentOn(out, orderId);
  if (!spend || left <= 0) return { rows: out, delta: 0 };
  out.push(row({ user_id: spend.user_id, kind: 'void_spend', delta: left, brand: spend.brand, ref_type: 'order', ref_id: orderId, created_at: at }));
  return { rows: out, delta: left };
}
/* 取消單一品項：退該品項金額，但不超過這張單還留在錢包裡的實扣；ref_id＝單號:行號（同一行重送不重退） */
function applyRefund(rows, { orderId, line, amount, at } = {}) {
  const out = list(rows).slice();
  const ref = orderId + ':' + line;
  if (!orderId || !line || has(out, 'refund', ref)) return { rows: out, delta: 0 };
  const spend = out.find(r => r.kind === 'spend' && r.ref_id === orderId);
  const n = Math.min(Math.max(0, Math.floor(Number(amount) || 0)), spentOn(out, orderId));
  if (!spend || n <= 0) return { rows: out, delta: 0 };
  out.push(row({ user_id: spend.user_id, kind: 'refund', delta: n, brand: spend.brand, ref_type: 'line', ref_id: ref, created_at: at }));
  return { rows: out, delta: n };
}
/* 會員 App／POS 顯示用：新到舊，不露 actor／operator_id；原因只在手動入金／調整 */
function publicView(rows, { limit = 200 } = {}) {
  const sorted = list(rows).slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at) || String(b.id).localeCompare(String(a.id)));
  return {
    balance: balance(rows),
    entries: sorted.slice(0, limit).map(r => ({ id: r.id, at: r.created_at, type: r.kind, delta: Number(r.delta) || 0, brand: r.brand || '', reason: r.ref_type === 'manual' || r.ref_type === 'event' ? (r.reason || '') : '', ref: r.ref_type === 'order' || r.ref_type === 'line' ? String(r.ref_id).split(':')[0] : '' })),
  };
}

module.exports = { MAX_AMOUNT, KINDS, balance, applyTopup, applyAdjust, applySpend, spentOn, applyVoidSpend, applyRefund, publicView };
