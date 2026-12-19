/* 開關帳（帳本）：在咖啡 (CAFE)、三點水 (BAR) 各自獨立（KK 11/4）：各有各的抽屜帳，帳本以「品牌 × 營業日」記，
 * 兩店開關帳互不影響（可同時開著），關帳只看自己品牌的桌。
 * 交接：同品牌同營業日重開時，零用金預設承接自己上一本關帳的留存金（keep_cash）。
 * 流程（對照 iCHEF 帳務管理）：開帳（放零用金）→ 營業中可記「現金臨時收支」（進／出，要原因）→ 小結（看目前應有現金，不關）
 * → 關帳（點鈔，可按面額；系統算應有現金＝零用金＋現金營收＋臨時收入－臨時支出＋已退現金作廢不計，差額＝短溢）。
 * 關帳後該品牌當日不可再結帳；言文字管理員可「重開」補單。
 * 本檔只做純邏輯（可單測），讀寫 DB 在 server.js。 */
'use strict';
require('../public/menu-lib.js');   // 無 window 時掛到 globalThis.MenuLib

/* 營業日一律以開帳日認列（KK 12/19「所有 03:00 都要以開帳日期作為營業日」）：
 * 時間點落在某品牌帳本的開帳～關帳（沒關＝到現在）之間，就算那本帳的 day；不在任何帳內（沒開帳的時段）才退回 03:00 換日。
 * 沒關的舊帳只延到隔一個營業日（BOWEN 11/5：10/12 測試帳沒關，吃掉 11/3 起的單）。venues 為 null＝任何品牌的帳都算。
 * 訂單、LINE Pay／中信實收、查單、改付款、分析、打賞、高管總覽全部走這一個函式，不要另寫一份。 */
const ledgerDayStr = d => d instanceof Date ? d.toISOString().slice(0, 10) : String(d || '').slice(0, 10);
const prevDay = d => new Date(Date.parse(d + 'T12:00:00Z') - 86400e3).toISOString().slice(0, 10);
function ledgerOf(at, registers, venues = null) {
  const t = +new Date(at); if (!Number.isFinite(t)) return null;
  const bd = globalThis.MenuLib.businessDay(t), floor = prevDay(bd);
  return (registers || []).filter(r => r && r.opened_at && (!venues || venues.includes(r.venue)) && +new Date(r.opened_at) <= t && (!r.closed_at || t < +new Date(r.closed_at))
    && (!/^\d{4}-\d{2}-\d{2}$/.test(ledgerDayStr(r.day)) || (ledgerDayStr(r.day) >= floor && ledgerDayStr(r.day) <= bd))).sort((a, b) => +new Date(b.opened_at) - +new Date(a.opened_at))[0] || null;
}
function ledgerDay(at, registers, venues = null) {
  const r = ledgerOf(at, registers, venues);
  return r ? ledgerDayStr(r.day) : (Number.isFinite(+new Date(at)) ? globalThis.MenuLib.businessDay(at) : '');
}
/* 訂單的帳本品牌＝第一個有品牌的品項（同日結／帳本小結 orderLedgerVenue） */
const orderVenue = o => ((Array.isArray(o?.items) ? o.items : []).find(l => l && l.venue) || {}).venue || '';
const orderLedgerDay = (o, registers) => ledgerDay(o.paid_at, registers, [orderVenue(o)]);
/* 原帳本是否還開著（改付款方式、取消品項用；作廢另有 table-orders.voidLedgerEligible 的較嚴格判斷） */
function orderLedgerOpen(o, registers) {
  const r = o && o.paid_at ? ledgerOf(o.paid_at, registers, [orderVenue(o)]) : null;
  return !!(r && !r.closed_at);
}
/* 已結帳單能不能事後更正（改付款方式、取消品項）：原帳本還開著才行；付款時沒有任何帳開著的單，退回 03:00 同營業日 */
function orderEditable(o, registers, now = Date.now()) {
  if (!o || !o.paid_at) return false;
  const r = ledgerOf(o.paid_at, registers, [orderVenue(o)]);
  return r ? !r.closed_at : globalThis.MenuLib.businessDay(o.paid_at) === globalThis.MenuLib.businessDay(now);
}
/* 某品牌「現在」的營業日：該品牌還開著（未過期）的帳本 day；沒有才用 03:00 換日。venues 不是單一品牌時一律 03:00 */
function currentLedgerDay(registers, venues, now = Date.now()) {
  const bd = globalThis.MenuLib.businessDay(now);
  if (!venues || venues.length !== 1) return bd;
  const open = (registers || []).filter(r => r && r.venue === venues[0] && !r.closed_at && ledgerDayStr(r.day) >= prevDay(bd) && ledgerDayStr(r.day) <= bd)
    .sort((a, b) => +new Date(b.opened_at) - +new Date(a.opened_at))[0];
  return open ? ledgerDayStr(open.day) : bd;
}

const VENUES = ['CAFE', 'BAR', 'STAY', 'REST'];
const VENUE_NAME = { CAFE: '在咖啡', BAR: '三點水', STAY: '等等空間', REST: '約書旅' };
const DENOMS = [2000, 1000, 500, 200, 100, 50, 20, 10, 5, 1];
const MAX_CASH = 10000000;
/* 錢櫃／錢盒／零用金拆開（KK 11/17）：錢櫃開班一定是空的，從錢盒放 3,000 開班；關帳取出現金營收＋關帳單進保險箱，
 * 剩下 3,000 清空放回錢盒。臨時收支一律用零用金袋（在咖啡／三點水各 5,000），不經過錢櫃、不算進錢櫃應有現金。
 * 只有打賞支付（從錢櫃代收再付出）仍算錢櫃。這套規則從營業日 PETTY_SPLIT_FROM 起開的帳適用，舊帳照舊算。 */
/* 錢盒開班現金（KK 12/1）：在咖啡／三點水 10,000，等等空間／約書旅 1,000 */
const DRAWER_FLOATS = { CAFE: 10000, BAR: 10000, STAY: 1000, REST: 1000 };
const DRAWER_FLOAT = 3000;
const drawerFloat = venue => DRAWER_FLOATS[venue] ?? DRAWER_FLOAT;
const PETTY_SPLIT_FROM = '2026-11-17';
const pettySplit = day => String(day || '').slice(0, 10) >= PETTY_SPLIT_FROM;
/* 零用金袋：PETTY_FUND＝應有底數（KK 12/1：在咖啡／三點水 10,000、等等空間／約書旅 3,000）；
 * PETTY_START＝11/17 起算時袋裡實際的錢（在咖啡／三點水 5,000；等等空間／約書旅 KK 代墊各 5,000）。
 * 餘額＝起始＋11/17 起所有零用金收入－支出；補到底數或會計核銷補回就記一筆臨時收入，畫面顯示與底數的差額。 */
const PETTY_FUND = { CAFE: 10000, BAR: 10000, STAY: 3000, REST: 3000 };
const PETTY_START = { CAFE: 5000, BAR: 5000, STAY: 5000, REST: 5000 };
function pettyBalance(venue, moves) {
  if (!Object.hasOwn(PETTY_FUND, venue)) return null;
  return (moves || []).filter(m => !isDrawerMove(m)).reduce((a, m) => a + (m.type === 'in' ? 1 : -1) * Number(m.amount || 0), PETTY_START[venue] ?? PETTY_FUND[venue]);
}
const isDrawerMove = m => !!(m && (m.locked === 'tip' || m.drawer));
const cleanText = (v, max) => String(v ?? '').replace(/[\x00-\x1f]/g, '').trim().slice(0, max);
const err = (msg, status = 400) => Object.assign(Error(msg), { status });
const intIn = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };

/* 帳本歸屬的品牌：子帳號只能開自己品牌；言文字管理員要明講 venue（不能「全店」開一本，否則兩品牌帳就混了） */
function registerVenue(requested, brands) {
  const v = String(requested || '').toUpperCase();
  if (!VENUES.includes(v)) throw err('請選擇要開帳的品牌。');
  if (Array.isArray(brands) && brands.length && !brands.includes(v)) throw err('只能替自己店別開帳。', 403);
  return v;
}

const LABEL = v => VENUE_NAME[v] || v;

/* 開帳：零用金（找零準備金）可按面額填張數、或直接填總額，須為 0 以上整數。
 * `open`＝當天同品牌還開著的帳 → 請先關帳再重開（另一品牌開著不影響）。
 * `handover`＝當天同品牌最後一本已關帳的帳：沒填零用金時預設承接它的留存金 */
function openRegister(body, { venue, open, handover }) {
  if (open && open.venue === venue) throw err(`${LABEL(venue)}今天的帳已經開了（${open.opened_by || ''}），請先關帳再重開。`, 409);
  if (handover && handover.venue && handover.venue !== venue) handover = null;   // 不承接別的品牌的留存金
  const byDenom = denominationTotal(body?.denominations);
  const given = body?.opening_cash !== undefined && body?.opening_cash !== null && body?.opening_cash !== '';
  const carried = !given && byDenom === null && handover ? intIn(handover.keep_cash, 0, MAX_CASH) : null;
  const opening = byDenom !== null ? byDenom : carried !== null ? carried : intIn(body?.opening_cash, 0, MAX_CASH);
  if (opening === null) throw err('零用金須為 0 以上的整數，可按面額填張數或直接填總額。');
  return { venue, opening_cash: opening, denominations: byDenom !== null ? body.denominations : null, note: cleanText(body?.note, 120) };
}

/* 現金臨時收支：in＝臨時收入（如代收、找零補鈔）、out＝臨時支出（如買耗材、付小費）；金額正整數、原因必填 */
function cashMove(body) {
  const type = String(body?.type || '');
  if (!['in', 'out'].includes(type)) throw err('請選擇臨時收入或臨時支出。');
  const amount = intIn(body?.amount, 1, MAX_CASH);
  if (amount === null) throw err('金額須為正整數。');
  const reason = cleanText(body?.reason, 80);
  if (!reason) throw err('請填寫原因（會印在關帳單上）。');
  return { type, amount, reason, drawer: body?.drawer === true || body?.drawer === 'true' };   /* drawer＝放錢櫃，不算零用金袋 */
}

/* 面額點鈔：{ "1000": 張數, "500": ... } → 合計；允許只填部分面額 */
function denominationTotal(d) {
  if (!d || typeof d !== 'object') return null;
  let total = 0, any = false;
  for (const [k, v] of Object.entries(d)) {
    if(v === null || typeof v === 'boolean' || (typeof v === 'string' && !/^\d+$/.test(v))) throw err(`面額 ${k} 的張數須明確填入整數。`);
    const face = Number(k), n = intIn(v, 0, 100000);
    if (!DENOMS.includes(face)) throw err(`面額 ${k} 無效。`);
    if (n === null) throw err(`面額 ${k} 的張數須為 0 以上的整數。`);
    total += face * n; any = any || n > 0;
  }
  return any || Object.keys(d).length ? total : null;
}

/* 錢櫃應有現金：開班現金 ＋ 現金營收（作廢不計）＋ 錢櫃收支。
 * split（KK 11/17 起的帳）：臨時收支走零用金袋，不算錢櫃（另回 petty_in／petty_out）；只有打賞支付算錢櫃。舊帳全部算錢櫃。 */
function expectedCash({ opening_cash, cash_sales, moves, split = false }) {
  const list = moves || [], drawer = split ? list.filter(isDrawerMove) : list, petty = split ? list.filter(m => !isDrawerMove(m)) : [];
  const sum = (arr, t) => arr.filter(m => m.type === t).reduce((a, m) => a + Number(m.amount), 0);
  const inSum = sum(drawer, 'in'), outSum = sum(drawer, 'out');
  return { opening_cash: Number(opening_cash) || 0, cash_sales: Math.max(0, Math.round(Number(cash_sales) || 0)), cash_in: inSum, cash_out: outSum,
    petty_split: !!split, petty_in: sum(petty, 'in'), petty_out: sum(petty, 'out'),
    expected: (Number(opening_cash) || 0) + Math.max(0, Math.round(Number(cash_sales) || 0)) + inSum - outSum };
}
/* 關帳後留在店裡、不進保險箱的錢：split＝開班現金（放回錢盒）；舊帳＝零用金（開帳＋臨時收入－臨時支出） */
const floatOf = s => s.petty_split ? (Number(s.opening_cash) || 0) : (Number(s.opening_cash) || 0) + (Number(s.cash_in) || 0) - (Number(s.cash_out) || 0);

/* 日結逐一核對的非現金帳戶：salesSummary 的 by_method → { 代碼: POS 登記金額 }。現金另走點鈔（expectedCash）；
 * 信用卡一律併入 ctbc（中信行動刷卡，2026-10-29 起）；歷史舊代碼 card、taishin 一起算進來 */
const LEGACY_CARD = ['card', 'taishin'];
const MERGE_INTO = { card: 'ctbc', taishin: 'ctbc' };
function accountsOf(byMethod) {
  const out = { linepay: 0, ctbc: 0, transfer: 0 };
  for (const [m, v] of Object.entries(byMethod || {})) {
    if (m === 'cash' || m === 'wallet') continue;   // 會員錢包（KK 12/10）不是店員經手的錢：日結另列，不進帳戶核對
    const code = MERGE_INTO[m] || m;
    out[code] = (out[code] || 0) + Math.round(Number(v) || 0);
  }
  return out;
}

/* 每個伺服器列出的帳戶都必須明確填入實收並確認；不接受額外帳戶或空值轉零。 */
const actualAmount = v => (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v))) ? intIn(v, 0, MAX_CASH) : null;
function reconcileAccounts(input, posByCode, labels = {}) {
  const given = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  for (const code of Object.keys(given)) if (!Object.hasOwn(posByCode, code)) throw err('收款帳戶已變更，請重新載入日結。');
  const out = {};
  for (const code of Object.keys(posByCode)) {
    const pos = Math.round(Number(posByCode[code]) || 0), row = given[code], label = labels[code] || code;
    const actual = actualAmount(row?.actual);
    if (actual === null) throw err(`${label} 實收須明確填入 0 以上的整數。`);
    if (row.confirmed !== true) throw err(`請逐一確認 ${label} 帳戶。`);
    const reason = cleanText(row.reason, 200), diff = actual - pos;
    if (diff !== 0 && !reason) throw err(`${label} 實收與 POS 登記差 ${diff > 0 ? '+' : ''}${diff}，請填寫原因。`);
    out[code] = { pos, actual, diff, reason, confirmed: true, label };
  }
  return out;
}

/* 關帳：點鈔（直接填總額或按面額）vs 應有現金；差額＝點鈔－應有（正＝溢、負＝短）；差額非 0 要填說明。
 * 2026-10-17 日結流程：再逐一核對非現金帳戶（opts.accounts＝{ 代碼: POS 登記 }，body.accounts＝實收與原因），
 * 最後比「訂單總額」（當日營收）與「帳戶總額」（現金實收＝點鈔－零用金－臨時收入＋臨時支出，加各帳戶實收）：不同就一定要填說明才能關帳。 */
function closeRegister(body, summary, { accounts: posByCode = accountsOf({}), labels = {}, order_total } = {}) {
  const byDenom = denominationTotal(body?.denominations);
  const counted = byDenom !== null ? actualAmount(byDenom) : actualAmount(body?.counted_cash);
  if (counted === null) throw err('請輸入點鈔現金（可按面額填張數）。');
  if (body?.cash_confirmed !== true) throw err('請先確認錢櫃點鈔。');
  const diff = counted - summary.expected;
  const note = cleanText(body?.note, 200);
  if (diff !== 0 && !note) throw err(`點鈔與應有現金差 ${diff > 0 ? '+' : ''}${diff}，請填寫說明。`);
  const accounts = reconcileAccounts(body?.accounts, posByCode, labels);
  const cashActual = counted - summary.opening_cash - summary.cash_in + summary.cash_out;
  const totalPos = order_total ?? (summary.cash_sales + Object.values(accounts).reduce((a, x) => a + x.pos, 0));
  const totalActual = cashActual + Object.values(accounts).reduce((a, x) => a + x.actual, 0);
  const totalDiff = totalActual - totalPos;
  const totalReason = cleanText(body?.total_reason, 200);
  // 各帳戶差異原因已在逐項核對時填過，總差異不再要求重填（total_reason 選填）
  // 關帳後留在抽屜的錢：預設以點鈔總額扣除本班現金營收；可指定留存金
  const petty = floatOf(summary);
  if (petty < 0 || counted < petty) throw err(summary.petty_split ? `點鈔少於開班現金 NT$${petty}（要放回錢盒），請先查明差額。` : '點鈔不足應有零用金，請先查明臨時收支與差額。');
  const keep = body?.keep_cash === undefined ? 0 : actualAmount(body?.keep_cash);
  if (keep !== 0) throw err('本次日結須取出所有零用金；留存金必須為 0。');
  return { counted_cash: counted, expected_cash: summary.expected, diff, note, keep_cash: Math.min(keep, counted), take_cash: Math.max(0, counted - Math.min(keep, counted)), denominations: byDenom !== null ? body.denominations : null,
    cash_confirmed: true, accounts, cash_actual: cashActual, total_pos: totalPos, total_actual: totalActual, total_diff: totalDiff, total_reason: totalReason };
}

/* 小結點驗：點鈔（直接填總額或按面額），用來核對目前抽屜現金是否正確，不關帳、不影響關帳流程；差額僅顯示供參考，說明選填，可多次記錄留痕 */
function countRegister(body, summary) {
  const byDenom = denominationTotal(body?.denominations);
  const counted = byDenom !== null ? byDenom : intIn(body?.counted_cash, 0, MAX_CASH);
  if (counted === null) throw err('請輸入點鈔現金（可按面額填張數或直接填總額）。');
  const diff = counted - summary.expected;
  const note = cleanText(body?.note, 200);
  return { counted_cash: counted, expected_cash: summary.expected, diff, note, denominations: byDenom !== null ? body.denominations : null };
}

/* 結帳前檢查：這些品項所屬品牌今天的帳要開著；超管沒開帳也放行但回 warning（開幕初期不卡人） */
function checkoutAllowed(lines, openByVenue, { strict = true } = {}) {
  const venues = [...new Set((lines || []).map(l => l.venue).filter(Boolean))];
  const missing = venues.filter(v => !openByVenue || !openByVenue[v]);
  const closed = venues.filter(v => openByVenue && openByVenue[v] && openByVenue[v].closed_at);
  if (closed.length) throw err(`${closed.map(v => LABEL(v)).join('、')}今天已經關帳，不能再結帳；要補單請由言文字管理員重開帳。`, 409);
  if (missing.length && strict) throw err(`${missing.map(v => LABEL(v)).join('、')}今天還沒開帳，請先到「日結」開帳（填零用金）。`, 409);
  return { ok: true, warning: missing.length ? `${missing.map(v => LABEL(v)).join('、')}尚未開帳，這筆現金不會算進關帳。` : '' };
}

/* 關帳單／小結單（80mm 列印用的純資料；畫 HTML 在前端）；小結沒關帳時用最近一次點驗（count）當點鈔／差額，沒點驗過就沒有 */
/* 線上預付（KK 11/18）：官網／App 付款完成的單（payer.online、Stripe、非櫃檯刷卡 QR）。營收照收款日認列，但不是店員經手的錢，
 * 日結不列入店員核對帳戶，由總部對 Stripe 後台。 */
const isOnlinePrepaid = o => !!(o && o.payer && o.payer.online === true && o.payer.method === 'stripe' && !o.payer.card_qr);
/* 預付效期（KK 11/18）：線上付款後 30 天內到店使用；過期的列在日結與高管總覽，由總部決定退款或沒收 */
const PREPAID_VALID_DAYS = 30;
function prepaidWaiting(rows, now = Date.now()) {
  const list = (rows || []).map(r => {
    const lines = (Array.isArray(r.items) ? r.items : []).filter(l => l && l.space_role === 'plan' && !l.cancelled);
    const paid = r.paid_at ? new Date(r.paid_at).getTime() : null;
    const days = paid ? Math.floor((now - paid) / 86400e3) : null;
    return { table_no: r.table_no, member: r.space?.member_name || '', paid_at: r.paid_at || null, plan: lines.map(l => l.zh).join('、'),
      amount: lines.reduce((a, l) => a + (Number(l.price) || 0) * (Number(l.qty) || 0), 0), days, expired: days != null && days > PREPAID_VALID_DAYS };
  }).sort((a, b) => (b.days ?? 0) - (a.days ?? 0));
  return { count: list.length, amount: list.reduce((a, x) => a + x.amount, 0), expired: list.filter(x => x.expired).length, valid_days: PREPAID_VALID_DAYS, list };
}

function registerReport(reg, summary, sales, moves, count) {
  const live = !reg.closed_at;
  return {
    venue: reg.venue, day: reg.day, opened_at: reg.opened_at, opened_by: reg.opened_by, closed_at: reg.closed_at || null, closed_by: reg.closed_by || '',
    opening_cash: summary.opening_cash, cash_sales: summary.cash_sales, cash_in: summary.cash_in, cash_out: summary.cash_out, expected_cash: summary.expected,
    petty_split: !!summary.petty_split, petty_in: summary.petty_in || 0, petty_out: summary.petty_out || 0, float_cash: floatOf(summary),
    counted_cash: live ? (count?.counted_cash ?? null) : (reg.counted_cash ?? null),
    diff: live ? (count?.diff ?? null) : (reg.diff ?? null),
    counted_at: live ? (count?.created_at || null) : null,
    keep_cash: reg.keep_cash ?? null, take_cash: reg.take_cash ?? null,
    note: live ? (count?.note || reg.note || '') : (reg.note || ''),
    // 關帳時逐一核對的收款帳戶（{ 代碼:{pos,actual,diff,reason} }）與訂單總額／帳戶總額；小結沒有
    accounts: live ? null : (reg.accounts || null),
    cash_confirmed: live ? false : reg.cash_confirmed === true, total_reason: live ? '' : (reg.total_reason || ''),
    cash_actual: live ? null : (reg.cash_actual ?? null), total_pos: live ? null : (reg.total_pos ?? null), total_actual: live ? null : (reg.total_actual ?? null), total_diff: live ? null : (reg.total_diff ?? null),
    orders: sales?.orders || 0, amount: sales?.amount || 0, by_method: sales?.by_method || {}, voided: sales?.voided || 0, void_amount: sales?.void_amount || 0,
    discount_amount: sales?.discount_amount || 0, comp_count: sales?.comp_count || 0,
    online_prepaid: summary.online_prepaid?.amount || 0, online_prepaid_count: summary.online_prepaid?.count || 0, prepaid_checkins: (summary.prepaid_checkins || []).length,
    redeem_points: sales?.redeem_points || 0, redeem_count: sales?.redeem_count || 0, redeem_value: sales?.redeem_value || 0, tip_amount: sales?.tip_amount || 0, tip_count: sales?.tip_count || 0,
    moves: (moves || []).map(m => ({ type: m.type, amount: Number(m.amount), reason: m.reason, receipt_photo: m.receipt_photo || '', staff: m.staff || '', at: m.created_at, drawer: summary.petty_split ? isDrawerMove(m) : true })),
  };
}

/* 關帳前要清桌（KK 11/4）：還開著的桌（內用、外帶）一律擋關帳；
 * 未到時間的預約取餐（還沒送單）與 App 商店未付款單是客人自己下的、系統會自動逾時收掉，不擋。
 * 帶 venue 時只看這個品牌的桌（品牌各自獨立）：桌上有該品牌品項；空桌依開桌時間歸屬（03–17 在咖啡、其餘三點水）。 */
function sessionVenues(s) {
  const items = Array.isArray(s.items) ? s.items : [];
  const vs = new Set(items.map(l => l && l.venue).filter(v => VENUES.includes(v)));
  if (!vs.size) {
    if (VENUES.includes(s.venue)) return [s.venue];   // 開桌時記的品牌（KK 11/10）
    if (!s.created_at) return VENUES.slice();
    const h = (new Date(s.created_at).getUTCHours() + 8) % 24;
    vs.add(h >= 3 && h < 18 ? 'CAFE' : 'BAR');
  }
  return [...vs];
}
/* 一行品項算哪個品牌：行上 venue；沒記的退回開桌品牌（table_sessions.venue），再退回 sessionVenues 推定 */
function lineVenue(l, s) {
  if (l && VENUES.includes(l.venue)) return l.venue;
  if (s && VENUES.includes(s.venue)) return s.venue;
  return sessionVenues({ ...(s || {}), items: [] })[0] || null;
}
/* 還沒結的行（取消的 0 元行不算） */
const unpaidLines = s => (Array.isArray(s.items) ? s.items : []).filter(l => l && !l.order_id && !l.cancelled);
/* 這桌擋不擋 venue 關帳（KK 11/16：關帳只看自家未結桌）：
 * 有未結品項 → 只擋「有自家未結品項」的品牌（共用場域混桌時，另一品牌的未結品項不擋本店；本店 POS 也看不到、結不了）；
 * 沒有未結品項（空桌、已結清待清桌）→ 擋開桌品牌（舊資料沒記品牌依品項／開桌時間）。 */
function sessionBlocks(s, venue) {
  if (!venue) return true;
  const open = unpaidLines(s);
  if (open.length) return open.some(l => lineVenue(l, s) === venue);
  return VENUES.includes(s.venue) ? s.venue === venue : sessionVenues(s).includes(venue);
}
function blockingTables(sessions, venue) {
  return (sessions || []).filter(s => {
    const items = Array.isArray(s.items) ? s.items : [];
    if (s.pickup_at && !s.pickup_placed_at) return false;
    if (s.shop_at && !items.some(l => l && l.order_id)) return false;
    // 空間入場單（KK 11/15）：已付清、客人還在場內的不擋關帳（24 小時營業，入場費已入當日營收）
    if (s.space && typeof s.space === 'object' && !items.some(l => l && !l.order_id)) return false;
    return sessionBlocks(s, venue);
  }).map(s => String(s.table_no || '')).filter(Boolean).sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
}

/* 當班未結帳（KK 11/7：POS 要看目前當班營收，含尚未結帳）：開著的桌（同 blockingTables 規則認桌、認品牌）上還沒結的品項。
 * 只算這個品牌的行（共用甜點依行上 venue）；取消、打賞（代收不計營收）不算；已預收抵扣（負數行）要扣掉，因為預收那張單已算進已結營收。
 * 服務費依目前規則預估（MenuLib.serviceCharge，外帶不收）；實際以結帳為準（折扣、免收會再變）。 */
function pendingRevenue(sessions, venue, { now = Date.now(), serviceCharge } = {}) {
  const open = new Set(blockingTables(sessions, venue));
  const tables = [];
  for (const s of sessions || []) {
    const no = String(s.table_no || '');
    if (!open.has(no)) continue;
    const lines = unpaidLines(s).filter(l => !l.tip && lineVenue(l, s) === venue);
    if (!lines.length) continue;
    const goods = lines.reduce((a, l) => a + (Number(l.price) || 0) * (Number(l.qty) || 0), 0);
    const sc = typeof serviceCharge === 'function' ? serviceCharge(lines, { takeout: /^W\d{2}$/.test(no), now }) : null;
    const service = sc ? Number(sc.amount) || 0 : 0;
    const amount = Math.max(0, goods + service);
    tables.push({ table_no: no, amount, service, items: lines.filter(l => !l.credit_of).reduce((a, l) => a + (Number(l.qty) || 0), 0), unsent: lines.some(l => !l.placed_at), opened_at: s.created_at || null });
  }
  tables.sort((a, b) => a.table_no.localeCompare(b.table_no, 'zh-Hant', { numeric: true }));
  return { tables: tables.length, amount: tables.reduce((a, t) => a + t.amount, 0), service: tables.reduce((a, t) => a + t.service, 0), list: tables };
}

/* 帳本狀態總覽（給前端畫狀態列），每個品牌各算各的（KK 11/4：兩店開關帳不連動）：
 * can_open[venue]＝這個品牌現在能不能開帳（自己沒有開著的帳就能）；handover[venue]＝這個品牌當天最後一本已關帳的帳（重開時預設承接其留存金）；
 * wait 一律空字串（不用等另一店）；open_venue／next_venue＝第一本還開著的帳（相容舊前端，店別網址頁以網址為準） */
function registerOverview(rows) {
  const list = (rows || []).slice().sort((a, b) => new Date(a.opened_at) - new Date(b.opened_at));
  const open = list.find(r => !r.closed_at) || null;
  const out = { open_venue: open ? open.venue : null, handover: {}, can_open: {}, wait: {}, next_venue: open ? open.venue : null };
  for (const v of VENUES) {
    const mine = list.filter(r => r.venue === v);
    const last = mine.filter(r => r.closed_at).sort((a, b) => new Date(b.closed_at) - new Date(a.closed_at))[0] || null;
    out.can_open[v] = !mine.some(r => !r.closed_at);
    out.wait[v] = '';
    out.handover[v] = last ? { id: last.id, venue: v, keep_cash: Number(last.keep_cash) || 0, closed_at: last.closed_at } : null;
  }
  return out;
}

module.exports = { ledgerOf, ledgerDay, orderVenue, orderLedgerDay, orderLedgerOpen, orderEditable, currentLedgerDay, isOnlinePrepaid, prepaidWaiting, PREPAID_VALID_DAYS, PETTY_FUND, PETTY_START, pettyBalance, DRAWER_FLOAT, DRAWER_FLOATS, drawerFloat, PETTY_SPLIT_FROM, pettySplit, isDrawerMove, floatOf, VENUES, DENOMS, LABEL, MERGE_INTO, LEGACY_CARD, registerVenue, openRegister, registerOverview, cashMove, denominationTotal, expectedCash, accountsOf, reconcileAccounts, closeRegister, countRegister, checkoutAllowed, registerReport, blockingTables, sessionBlocks, sessionVenues, pendingRevenue };
