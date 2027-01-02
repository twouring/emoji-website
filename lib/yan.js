/* 點數帳本（純函式）：消費累積、折抵、作廢沖回。餘額由流水重建，不另存快取。 */
'use strict';

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

function normalizeTwPhone(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const d = digits(raw);
  let nine;
  if (/^09\d{8}$/.test(d)) nine = d.slice(1);
  else if (/^9\d{8}$/.test(d)) nine = d;
  else if (/^8869\d{8}$/.test(d)) nine = d.slice(3);
  else return null;
  return '+886' + nine;
}

function earnPoints(amount, { prepay } = {}) {
  if (prepay) return 0;
  const n = Math.floor(Number(amount) || 0);
  if (!Number.isFinite(n) || n < 100) return 0;
  return Math.floor(n / 100);
}

function expiresAt(at) {
  const t = at instanceof Date ? at : new Date(at);
  const y = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Taipei', year: 'numeric' }).format(t));
  return new Date(Date.UTC(y + 1, 3, 30, 15, 59, 59, 999)).toISOString();
}

function iso(v) {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(+d) ? null : d.toISOString();
}

function hasKind(rows, kind, refId) {
  return (rows || []).some(r => r.kind === kind && r.ref_id === refId);
}

function row(partial) {
  return {
    id: partial.id || 'yn_' + Math.random().toString(36).slice(2, 12),
    user_id: partial.user_id,
    kind: partial.kind,
    delta: partial.delta,
    brand: partial.brand || '',
    ref_type: partial.ref_type || 'order',
    ref_id: partial.ref_id,
    reason: partial.reason || '',
    operator_id: partial.operator_id || null,
    operator_name: partial.operator_name || '',
    expires_at: partial.expires_at || null,
    created_at: iso(partial.created_at) || new Date().toISOString(),
  };
}

function liveLots(rows, now = new Date()) {
  const list = Array.isArray(rows) ? rows : [];
  const voidEarn = new Set(list.filter(r => r.kind === 'void_earn').map(r => r.ref_id));
  const voidRedeem = new Set(list.filter(r => r.kind === 'void_redeem').map(r => r.ref_id));
  const lots = list
    .filter(r => (r.kind === 'earn' || r.kind === 'grant') && !voidEarn.has(r.ref_id))
    .map(r => ({ remaining: r.delta, expires_at: r.expires_at, created_at: r.created_at }))
    .filter(l => !l.expires_at || new Date(l.expires_at) > now)
    .sort((a, b) => String(a.expires_at || '9999').localeCompare(String(b.expires_at || '9999')) || String(a.created_at).localeCompare(String(b.created_at)));
  for (const r of list) {
    if (r.kind !== 'redeem' || voidRedeem.has(r.ref_id)) continue;
    let need = Math.max(0, -Number(r.delta) || 0);
    for (const l of lots) {
      if (need <= 0) break;
      const take = Math.min(l.remaining, need);
      l.remaining -= take;
      need -= take;
    }
  }
  return lots;
}

function balance(rows, now = new Date()) {
  return liveLots(rows, now).reduce((s, l) => s + l.remaining, 0);
}

function applyEarn(rows, { userId, orderId, amount, brand, at, prepay } = {}) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (!orderId || hasKind(list, 'earn', orderId)) return { rows: list, delta: 0 };
  const delta = earnPoints(amount, { prepay });
  if (delta <= 0) return { rows: list, delta: 0 };
  const created = at ? new Date(at) : new Date();
  list.push(row({
    user_id: userId,
    kind: 'earn',
    delta,
    brand: brand || '',
    ref_id: orderId,
    expires_at: expiresAt(created),
    created_at: created,
  }));
  return { rows: list, delta };
}

/* POS 手動給點：必須有原因與經手人，帳本留痕；效期同消費累積 */
const MAX_GRANT = 1000;
const REVIEW_POINTS = 5;   // Google 地圖評論獎勵（每位會員一次）
function applyGrant(rows, { userId, points, reason, operator, at } = {}) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  const n = Number(points);
  if (!Number.isInteger(n) || n < 1 || n > MAX_GRANT) throw Object.assign(Error(`給點須為 1–${MAX_GRANT} 的整數。`), { status: 400 });
  const why = String(reason || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 200);
  if (why.length < 2) throw Object.assign(Error('請填寫給點原因。'), { status: 400 });
  if (!operator || !operator.id) throw Object.assign(Error('請先輸入 4 位數識別碼，給點要記是誰操作的。'), { status: 400 });
  const created = at ? new Date(at) : new Date();
  const rec = row({
    user_id: userId, kind: 'grant', delta: n, ref_type: 'manual',
    ref_id: 'gr_' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36),
    reason: why, operator_id: operator.id, operator_name: operator.name || '',
    expires_at: expiresAt(created), created_at: created,
  });
  list.push(rec);
  return { rows: list, delta: n, rec };
}

/* 大家來找碴：認可一件＝會員點數 +1（帳本 grant，ref_type='bug'，ref_id＝回報 id#第幾次）；
   改成非認可就沖回（void_earn 同 ref_id）。再次認可會用新的 ref_id 重新給點。冪等：狀態沒變不會多寫。 */
const BUG_POINTS = 1;
function applyBugPoint(rows, { userId, reportId, accepted, location, actor, at } = {}) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (!userId || !reportId) return { rows: list, delta: 0 };
  const refs = list.filter(r => r.kind === 'grant' && r.ref_type === 'bug' && String(r.ref_id).split('#')[0] === reportId).map(r => r.ref_id);
  const voided = new Set(list.filter(r => r.kind === 'void_earn').map(r => r.ref_id));
  const live = refs.find(ref => !voided.has(ref));
  const created = at ? new Date(at) : new Date();
  if (accepted && !live) {
    const why = ('大家來找碴認可' + (location ? '：' + String(location) : '')).replace(/[\x00-\x1f]/g, ' ').slice(0, 200);
    list.push(Object.assign(row({ user_id: userId, kind: 'grant', delta: BUG_POINTS, ref_type: 'bug', ref_id: reportId + '#' + (refs.length + 1), reason: why, expires_at: expiresAt(created), created_at: created }), { actor: actor || '' }));
    return { rows: list, delta: BUG_POINTS };
  }
  if (!accepted && live) {
    const g = list.find(r => r.kind === 'grant' && r.ref_id === live);
    list.push(Object.assign(row({ user_id: userId, kind: 'void_earn', delta: -g.delta, ref_type: 'bug', ref_id: live, reason: '大家來找碴取消認可', expires_at: g.expires_at, created_at: created }), { actor: actor || '' }));
    return { rows: list, delta: -g.delta };
  }
  return { rows: list, delta: 0 };
}

/* 同一張單的累點／兌換列：原本 ref_id＝單號；取消品項重算後的列用「<單號>#<序號>」（不改資料表），整單作廢時一起沖回 */
const orderRef = (refId, orderId) => refId === orderId || String(refId || '').startsWith(orderId + '#');
const earnRowsOf = (list, orderId) => list.filter(r => r.kind === 'earn' && orderRef(r.ref_id, orderId));
const liveEarnRowsOf = (list, orderId) => earnRowsOf(list, orderId).filter(r => !hasKind(list, 'void_earn', r.ref_id));
const redeemRowsOf = (list, orderId) => list.filter(r => r.kind === 'redeem' && orderRef(r.ref_id, orderId));
const liveRedeemRowsOf = (list, orderId) => redeemRowsOf(list, orderId).filter(r => !hasKind(list, 'void_redeem', r.ref_id));

function applyVoidEarn(rows, { orderId } = {}) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (!orderId) return { rows: list, delta: 0 };
  let delta = 0;
  for (const earn of liveEarnRowsOf(list, orderId)) {
    delta -= earn.delta;
    list.push(row({
      user_id: earn.user_id,
      kind: 'void_earn',
      delta: -earn.delta,
      brand: earn.brand,
      ref_id: earn.ref_id,
      expires_at: earn.expires_at,
      created_at: new Date(),
    }));
  }
  return { rows: list, delta };
}

/* 取消品項後依剩餘金額重算累點（KK 1/2）：沖掉目前有效的累點列，再以 <單號>#<序號> 重新累點；效期沿用原累點。
   沒累過點的單（非會員／預收／未滿 100）不動。回 { rows, delta（本次淨變動）, points（重算後累點） } */
function applyAdjustEarn(rows, { orderId, amount, brand, at } = {}) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (!orderId) return { rows: list, delta: 0, points: 0 };
  const all = earnRowsOf(list, orderId);
  if (!all.length) return { rows: list, delta: 0, points: 0 };
  const live = liveEarnRowsOf(list, orderId);
  const current = live.reduce((s, r) => s + (Number(r.delta) || 0), 0);
  const target = earnPoints(amount);
  if (target === current) return { rows: list, delta: 0, points: current };
  const base = live[0] || all[0];
  const out = applyVoidEarn(list, { orderId }).rows;
  if (target > 0) {
    out.push(row({
      user_id: base.user_id,
      kind: 'earn',
      delta: target,
      brand: brand || base.brand || '',
      ref_id: `${orderId}#${all.length}`,
      expires_at: base.expires_at || expiresAt(at || new Date()),
      created_at: at || new Date(),
    }));
  }
  return { rows: out, delta: target - current, points: target };
}

/* 點數可兌換的空間時數方案；每種要幾點由後台設定（site_content.yan_rewards = {"day_4h":點數,"day_12h":點數}），0 或沒設＝不開放 */
const SPACE_PLANS = ['day_4h', 'day_12h'];
function parseSpaceRewards(value) {
  let j = {};
  try { j = typeof value === 'string' ? JSON.parse(value || '{}') : (value || {}); } catch { j = {}; }
  const out = {};
  for (const p of SPACE_PLANS) out[p] = Math.max(0, Math.min(1000000, Math.floor(Number(j && j[p])) || 0));
  return out;
}

function applyRedeem(rows, { orderId, points, amount, userId, at, now, refType } = {}) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (!orderId || hasKind(list, 'redeem', orderId)) return { rows: list, delta: 0, used: 0 };
  const n = Number(points);
  const due = Math.max(0, Math.floor(Number(amount) || 0));
  if (!Number.isInteger(n) || n < 1) throw Object.assign(Error('折抵點數須為正整數。'), { status: 400 });
  if (amount !== undefined && n > due) throw Object.assign(Error('兌換點數不得超過上限。'), { status: 400 });
  const avail = balance(list, now || at || new Date());
  if (n > avail) throw Object.assign(Error('點數不足。'), { status: 400 });
  list.push(row({
    user_id: userId || (list[0] && list[0].user_id),
    kind: 'redeem',
    delta: -n,
    ref_type: refType || 'order',
    ref_id: orderId,
    expires_at: null,
    created_at: at || new Date(),
  }));
  return { rows: list, delta: -n, used: n };
}

function applyVoidRedeem(rows, { orderId } = {}) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (!orderId) return { rows: list, delta: 0 };
  let delta = 0;
  for (const redeem of liveRedeemRowsOf(list, orderId)) {
    delta -= redeem.delta;
    list.push(row({
      user_id: redeem.user_id,
      kind: 'void_redeem',
      delta: -redeem.delta,
      ref_id: redeem.ref_id,
      expires_at: null,
      created_at: new Date(),
    }));
  }
  return { rows: list, delta };
}

/* 取消櫃檯兌換的品項（KK 1/2）：這張單的兌換點數降為 points（剩下仍兌換的品項點數）：沖掉原兌換列、以 <單號>#<序號> 重扣剩餘點數。
   重扣時餘額不足（原點數已過期）就維持原兌換不動，回 delta 0。回 { rows, delta（退回的點數，≥0） } */
function applyAdjustRedeem(rows, { orderId, points, at, now } = {}) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (!orderId) return { rows: list, delta: 0 };
  const live = liveRedeemRowsOf(list, orderId);
  if (!live.length) return { rows: list, delta: 0 };
  const current = live.reduce((s, r) => s - (Number(r.delta) || 0), 0);
  const target = Math.max(0, Math.floor(Number(points) || 0));
  if (target >= current) return { rows: list, delta: 0 };
  const out = applyVoidRedeem(list, { orderId }).rows;
  if (target > 0) {
    if (balance(out, now || at || new Date()) < target) return { rows: list, delta: 0 };
    out.push(row({
      user_id: live[0].user_id,
      kind: 'redeem',
      delta: -target,
      ref_type: live[0].ref_type || 'order',
      ref_id: `${orderId}#${redeemRowsOf(out, orderId).length}`,
      expires_at: null,
      created_at: at || new Date(),
    }));
  }
  return { rows: out, delta: current - target };
}

function cardClaims({ id, name } = {}) {
  return { sub: id, ent: 'yan-card', plan: 'yan-card', name: String(name || '').slice(0, 40) };
}

function publicYan(rows, now = new Date()) {
  const bal = balance(rows, now);
  return { balance: bal, count: (rows || []).length };
}

module.exports = {
  normalizeTwPhone, SPACE_PLANS, parseSpaceRewards, earnPoints, expiresAt, balance, liveLots,
  applyEarn, applyGrant, MAX_GRANT, REVIEW_POINTS, BUG_POINTS, applyBugPoint, applyVoidEarn, applyAdjustEarn, applyRedeem, applyVoidRedeem, applyAdjustRedeem, orderRef,
  cardClaims, publicYan, hasKind,
};
