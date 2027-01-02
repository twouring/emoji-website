'use strict';
/* POS 營業情境（KK 11/15）：餐飲（在咖啡、三點水）／空間（等等空間、約書旅）。
   空間情境＝共享空間計時制：一張入場單＝一組客人（headcount 人），先付費，收款當下開始計時；
   方案品項帶 space_role:'plan'＋space_minutes（0＝不限時，例：會員入場）；超時品項 space_role:'overtime'，與方案同店別同分類。
   設定存 site_content `pos_mode:<VENUE>`；入場單資料存 table_sessions.space（{seat,headcount,in_at,out_at,overtime}）。
   本檔只放純函式（可單測），路由在 server.js「POS 空間情境」區塊。 */

const { zoneText, feeNames } = require('./stay-zones');
const VENUES = ['CAFE', 'BAR', 'STAY', 'REST'];
const MODES = ['dining', 'space'];
const MODE_LABEL = { dining: '餐飲', space: '空間' };
const DEFAULTS = {
  CAFE: { mode: 'dining' },
  BAR: { mode: 'dining' },
  // 約書旅：靜讀室對外 10 席要選擇席號；連續 8 小時須離席（KK 11/11 定案）
  REST: { mode: 'space', max_hours: 8, seats: ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'], seat_cats: ['QUIET'] },
  // 等等空間（KK 12/28）：桌況分「固定位」S1–S10（二樓專屬區，入場要選席號）與「公共位」（三樓開放區，不編號，入場單 E01 起）
  STAY: { mode: 'space', max_hours: 0, seats: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10'], seat_cats: [] },
};
const BASE = { grace_min: 15, unit_min: 60, max_hours: 0, warn_min: 10, capacity: 0, seats: [], seat_cats: [], wifi_ssid: 'emoji', wifi_pass: 'meetfriends' };   // Wi-Fi 印在入場單（KK 11/17），設定頁可改
const str = (v, max, d) => (typeof v === 'string' ? v.replace(/[\r\n\t]/g, ' ').trim().slice(0, max) : d);
const SEAT_RE = /^[A-Za-z0-9-]{1,8}$/;
const ENTRY_RE = /^E\d{2}$/;   // 不選席號的入場單編號 E01–E99
const LEAVE_UNCONFIRMED_MIN = 120;   // 超過預計離場＋寬限再 2 小時仍未按離場＝列入「待確認離場」

const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const minutesOf = ms => Math.max(0, Math.floor(ms / 60000));

function contentKey(venue) { return 'pos_mode:' + venue; }

function normalizeSettings(raw, venue) {
  let j = raw;
  if (typeof raw === 'string') { try { j = raw ? JSON.parse(raw) : {}; } catch { j = {}; } }
  j = j && typeof j === 'object' ? j : {};
  const d = { ...BASE, ...(DEFAULTS[venue] || { mode: 'dining' }) };
  // 等等空間舊設定存的是空席位（11/15 自由座時期）；seat_v<2 的空陣列一律換成固定位預設（KK 12/28）
  const seats = Array.isArray(j.seats) && (venue !== 'STAY' || j.seats.length || Number(j.seat_v) >= 2) ? j.seats : d.seats;
  const cats = Array.isArray(j.seat_cats) ? j.seat_cats : d.seat_cats;
  const selectable = [...new Set(seats.map(s => String(s || '').trim().toUpperCase()).filter(s => SEAT_RE.test(s) && !ENTRY_RE.test(s)))].slice(0, 100);
  return {
    mode: MODES.includes(j.mode) ? j.mode : d.mode,
    grace_min: int(j.grace_min, 0, 120, d.grace_min),
    unit_min: int(j.unit_min, 15, 240, d.unit_min),
    max_hours: int(j.max_hours, 0, 24, d.max_hours),
    warn_min: int(j.warn_min, 0, 60, d.warn_min),
    capacity: int(j.capacity, 0, 500, d.capacity),
    seats: selectable,
    ...(venue === 'STAY' && {reserved_seats: d.seats.filter(s => !selectable.includes(s) &&
      Array.isArray(j.reserved_seats) && j.reserved_seats.includes(s))}),
    seat_cats: [...new Set(cats.map(c => String(c || '').trim().toUpperCase()).filter(c => /^[A-Z]{2,12}$/.test(c)))].slice(0, 10),
    wifi_ssid: str(j.wifi_ssid, 32, d.wifi_ssid),
    wifi_pass: str(j.wifi_pass, 63, d.wifi_pass),
    seat_v: 2,
  };
}
/* 設定頁送來的部分欄位合併進現有設定 */
function mergeSettings(cur, body, venue) {
  const b = body && typeof body === 'object' ? body : {};
  const next = { ...cur };
  if (venue === 'STAY' && Array.isArray(b.reserved_seats)) next.reserved_seats = b.reserved_seats;
  for (const k of ['mode', 'grace_min', 'unit_min', 'max_hours', 'warn_min', 'capacity', 'seats', 'seat_cats', 'wifi_ssid', 'wifi_pass']) if (b[k] !== undefined) next[k] = b[k];
  if (typeof next.seats === 'string') next.seats = next.seats.split(/[\s,，、]+/);
  return normalizeSettings(next, venue);
}

/* 超時計算：超過寬限才收；每 unit 分鐘以寬限為界（4h 方案：4:14 不收、4:16 收 1、5:14 收 1、5:16 收 2） */
function overtimeUnits(usedMin, planMin, { grace_min = 15, unit_min = 60 } = {}) {
  if (!(planMin > 0)) return 0;   // 不限時（會員入場）不算超時
  const over = usedMin - planMin;
  if (over <= grace_min) return 0;
  return Math.ceil((over - grace_min) / unit_min);
}

const liveLines = items => (items || []).filter(l => l && !l.cancelled && !l.credit_of);
const planLines = items => liveLines(items).filter(l => l.space_role === 'plan');
/* 方案總分鐘：每一行方案算一次（數量＝人數，不乘）；任一行不限時（0）且沒有其他限時方案＝不限時 */
function planMinutes(items) {
  // 多人分帳會拆出 part_of，原票和同次升級各只算一次。
  const counted = new Set();
  return liveLines(items).reduce((total, l) => {
    if (l.space_role !== 'plan' && !l.stay_hour) return total;
    const key = l.part_of || l.line;
    if (l.venue === 'STAY' && key) {
      if (counted.has(key)) return total;
      counted.add(key);
    }
    return total + (l.stay_hour ? 60 : Number(l.space_minutes) || 0);
  }, 0);
}
function headcountOf(space, items) {
  const h = Math.floor(Number(space && space.headcount));
  if (h >= 1) return Math.min(20, h);
  const first = planLines(items)[0];
  return first ? Math.max(1, Number(first.qty) || 1) : 1;
}
/* 加方案（延長）後是否超過連續使用上限 */
function checkLimit(items, cfg) {
  const max = (cfg && cfg.max_hours) || 0;
  if (!max) return null;
  const m = planMinutes(items);
  if (m > max * 60) return `連續使用上限 ${max} 小時，延長後會變成 ${Math.round(m / 6) / 10} 小時。請先離場，再重新入場計時。`;
  return null;
}
/* 超時要加哪個品項：與最後一行方案同店別、同分類的 overtime 品項 */
function overtimeItemFor(items, menuItems) {
  const last = planLines(items).slice(-1)[0];
  if (!last) return null;
  const list = (menuItems || []).filter(it => it && it.space_role === 'overtime' && it.venue === last.venue);
  if (last.venue === 'STAY') return list.find(it => it.id === stayHourId(items)) || null;
  return list.find(it => it.cat === last.cat) || list[0] || null;
}
function isSpaceSession(s) { return !!(s && s.space && typeof s.space === 'object'); }
/* 空間入場單在客人離場前不清桌（先付費後計時）；按離場後才照一般規則結清即清 */
function holdOpen(s) { return isSpaceSession(s) && !s.space.out_at; }

/* 卡片／單據用的狀態。now 可傳入（測試）；回傳時間一律 ISO。 */
function view(s, cfg, now = Date.now()) {
  if (!isSpaceSession(s)) return null;
  const sp = s.space, items = s.items || [];
  const plan = planMinutes(items), plans = planLines(items);
  const inAt = sp.in_at ? new Date(sp.in_at).getTime() : null;
  const outAt = sp.out_at ? new Date(sp.out_at).getTime() : null;
  const endAt = outAt || now;
  const used = inAt ? minutesOf(endAt - inAt) : 0;
  const due = inAt && plan > 0 ? inAt + plan * 60000 : null;
  const c = cfg || BASE;
  const units = inAt ? overtimeUnits(used, plan, c) : 0;
  const limitAt = inAt && c.max_hours ? inAt + c.max_hours * 3600000 : null;
  let state = 'unpaid';
  const prepaid = !inAt && sp.prepaid === true && liveLines(items).every(l => l.order_id);   // 會員 App 線上已付、客人還沒到（KK 11/17 貴賓室）
  if (outAt) state = 'left';
  else if (prepaid) state = 'ready';
  else if (inAt && !due) state = 'open';
  else if (inAt) {
    const left = (due - now) / 60000;
    state = left > c.warn_min ? 'ok' : left > 0 ? 'soon' : -left <= c.grace_min ? 'grace' : 'over';
    if (-left > c.grace_min + LEAVE_UNCONFIRMED_MIN) state = 'stale';
  }
  const paid = liveLines(items).filter(l => l.order_id);
  return {
    seat: sp.seat || s.table_no || '', headcount: headcountOf(sp, items),
    in_at: sp.in_at || null, out_at: sp.out_at || null, due_at: due ? new Date(due).toISOString() : null,
    limit_at: limitAt ? new Date(limitAt).toISOString() : null, limit_hit: !!(limitAt && !outAt && now >= limitAt),
    plan_minutes: plan, used_minutes: used, overtime_units: units, state,
    ...(s.venue === 'STAY' ? stayChoices(s, now) : {}),
    plans: plans.map(l => ({ line: l.line, item_id: l.item_id, zh: l.zh, cat: l.cat, minutes: Number(l.space_minutes) || 0, qty: l.qty, paid: !!l.order_id })),
    overtime: sp.overtime || null,
    prepaid, online: sp.online === true, member: sp.member_name || '', assigned: sp.assigned === true,
    paid_total: paid.reduce((a, l) => a + (Number(l.price) || 0) * (Number(l.qty) || 0), 0),
  };
}

/* 入場單付款時間（KK 11/17）：含方案（入場／延長）品項的訂單中最近一次付款時間；沒有回 null */
function planPaidAt(orders) {
  let at = null;
  for (const o of orders || []) {
    if (!o || !o.paid_at || !(o.items || []).some(l => l && l.space_role === 'plan' && !l.cancelled)) continue;
    const t = new Date(o.paid_at).getTime();
    if (!isNaN(t) && (at === null || t > at)) at = t;
  }
  return at === null ? null : new Date(at).toISOString();
}

/* 會員 App 線上購買（KK 11/17「貴賓室」分頁）：約書旅已發布、有價格、限時的入場方案（超時、包場不賣） */
function onlinePlans(items, venue = 'REST') {
  return (items || []).filter(it => it && it.published && it.venue === venue && it.space_role === 'plan' && Number(it.price) > 0 && Number(it.space_minutes) > 0)
    .sort((a, b) => String(a.cat).localeCompare(String(b.cat)) || (a.sort || 0) - (b.sort || 0) || a.price - b.price);
}
/* 會籍狀態（等等空間 POS 會員清單用）：pending＝已購買待首次進場、active＝有效、expired＝已到期 */
function entitlementState(e, now = new Date()) {
  if (!e) return 'expired';
  if (!e.activated_at && e.plan !== 'founding') return 'pending';
  const s = e.starts_at ? new Date(e.starts_at) : null, t = e.ends_at ? new Date(e.ends_at) : null;
  if (s && now < s) return 'pending';
  return t && now >= t ? 'expired' : 'active';
}
const maskPhone = p => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 6 ? d.slice(0, -6).replace(/^886/, '0') + '***' + d.slice(-3) : ''; };

/* 不選席號的入場單：取 E01–E99 最小空號 */
function nextEntryNo(used) {
  for (let i = 1; i <= 99; i++) { const t = 'E' + String(i).padStart(2, '0'); if (!used.has(t)) return t; }
  return null;
}
/* 目前在場人數（KK 11/17）：只算開著的單、已入場、未離場。已結束（status≠open，例如作廢、清單）的單一律不算。
   opt.pending＝容量檢查用：另把現場開單待收款（未入場、非線上預付）算進去，避免收款前被別人佔走位子。 */
function occupancy(sessions, opt = {}) {
  return (sessions || []).filter(s => isSpaceSession(s) && (s.status === undefined || s.status === 'open') && !s.space.out_at && (s.space.in_at || (opt.pending && s.space.prepaid !== true))).reduce((a, s) => a + headcountOf(s.space, s.items), 0);
}
/* 等等空間二樓專屬區方案（床墊加購不算）；二樓專屬區坐固定位 */
const isAssignedItemId = id => String(id || '').startsWith('m_stay_space_assigned_') && id !== 'm_stay_space_assigned_mattress';
/* 這個方案入場要不要選席號：設定勾選的分類（約書旅靜讀室），或等等空間二樓專屬區（固定位） */
function seatRequired(cfg, venue, it) {
  if (!cfg || !it || !(cfg.seats || []).length) return false;
  return (cfg.seat_cats || []).includes(it.cat) || (venue === 'STAY' && isAssignedItemId(it.id || it.item_id));
}
// POS stores S1–S10. The physical signs are A3–A7 and B3–B7.
function seatLabel(code, venue) {
  if (venue !== 'STAY' || !/^S(?:[1-9]|10)$/.test(code)) return code;
  const n = Number(code.slice(1)) - 1;
  return (n < 5 ? 'A' : 'B') + (3 + n % 5);
}
function matchesTable(table, venue, needle) {
  const code = String(table || '').toUpperCase();
  if (venue === 'STAY' && /^S\d+$/.test(needle)) return code === needle;
  return seatLabel(code, venue).includes(needle);
}
/* 空間情境換位（KK 12/28「換桌要對應桌況」）：只能換到設定裡的空席位；不併單、不轉外帶；
   需要席位的方案（固定位）只能換固定位，公共位（三樓開放區）不編號、不能換進固定位。回錯誤字串或 null */
function moveCheck(src, target, { cfg, venue, dst, toTakeout } = {}) {
  if (venue === 'STAY' && src?.space?.pos_reserved) return '保留位入場單不能換至公開席位。';
  if (toTakeout) return '入場單不能轉外帶。';
  if (dst) return `${seatLabel(target, venue)} 使用中，入場單不能併單，請選空的席位。`;
  const seats = (cfg && cfg.seats) || [];
  const plan = planLines(src && src.items)[0];
  const needSeat = (src && src.space && src.space.assigned === true) || (!!plan && seatRequired(cfg, venue, { id: plan.item_id, cat: plan.cat }));
  if (!needSeat) {
    if (venue !== 'STAY') return '此方案不需選擇席位。';
    return seats.includes(target) ? '三樓開放區不能換到固定位。請先離場，再以二樓專屬區方案入場。' : '三樓開放區不需換位。';
  }
  if (!seats.includes(target)) return `請選固定位（${seats.map(t => seatLabel(t, venue)).join('、')}）。`;
  return null;
}
function isAssignedSession(s) {
  if (s && s.space && s.space.assigned === true) return true;   // 二樓專屬區會籍掃碼入場（0 元會員入場行，KK 12/28）
  return (s.items || []).some(l => String(l.item_id || '').startsWith('m_stay_space_assigned_') && l.item_id !== 'm_stay_space_assigned_mattress');
}
function occupancyOpen(sessions, opt = {}) {
  return occupancy((sessions || []).filter(s => !isAssignedSession(s)), opt);
}
function occupancyAssigned(sessions, opt = {}) {
  // 二樓專屬區會籍掃碼入場（space.assigned）已由 entitlements（OCCUPY_SQL）計入，不重複算
  return occupancy((sessions || []).filter(s => isAssignedSession(s) && !(s.space && s.space.assigned === true)), opt);
}

/* 今日統計（營業日內入場的單）：人次、平均停留（已離場）、超時收入（已收）、空間方案收入 */
function summary(sessions, isToday) {
  const rows = (sessions || []).filter(s => isSpaceSession(s) && s.space.in_at && isToday(s.space.in_at));
  const left = rows.filter(s => s.space.out_at);
  const stay = left.map(s => minutesOf(new Date(s.space.out_at) - new Date(s.space.in_at)));
  const paidOf = (s, role) => liveLines(s.items).filter(l => l.order_id && (!role || l.space_role === role)).reduce((a, l) => a + (Number(l.price) || 0) * (Number(l.qty) || 0), 0);
  return {
    entries: rows.length,
    people: rows.reduce((a, s) => a + headcountOf(s.space, s.items), 0),
    inside: occupancy(sessions),
    avg_stay_min: stay.length ? Math.round(stay.reduce((a, b) => a + b, 0) / stay.length) : null,
    overtime_amount: rows.reduce((a, s) => a + paidOf(s, 'overtime'), 0),
    overtime_entries: rows.filter(s => paidOf(s, 'overtime') > 0).length,
    plan_amount: rows.reduce((a, s) => a + paidOf(s, 'plan'), 0),
  };
}

/* 開機遷移用：約書旅既有方案補計時欄位，等等空間沿用既有 ID，價格和時數取自官網方案。 */
const { PLAN_PRICE_TWD } = require('./plans');
const { PLAN_DURATION } = require('./entitlements');
const { ASSIGNED_PEAK_TWD, isPeakEntry } = require('./assigned');
const pass = require('./stay-pass');
const STAY_PEAK_NOTE = '含個人席、淋浴間、交誼廳（備有電視、音響等）及同時段的三樓開放區設施。週五、週六各自 18:00 至隔日 06:00 前入場適用尖峰價。';
const REST_PLAN_TAGS = {
  m_rest_space_lounge_entry_1_hour: 60, m_rest_space_lounge_entry_4_hours: 240, m_rest_space_lounge_entry_8_hours: 480,
  m_rest_space_quiet_room_1_hour: 60, m_rest_space_quiet_room_4_hours: 240, m_rest_space_quiet_room_8_hours: 480,
};
const REST_OVERTIME_IDS = ['m_rest_space_lounge_overtime_1_hour', 'm_rest_space_quiet_room_overtime_1_hour'];
/* 等等空間官網／App 會籍方案 → POS 菜單品項（單日才開入場單；月／季／年只入帳） */
const STAY_PLAN_ITEMS = {
  day_4h: 'm_stay_space_entry_4_hours', day_12h: 'm_stay_space_entry_12_hours',
  assigned_month: 'm_stay_space_assigned_month',
};
const assignedItems = [], retiredItems = new Map();
for (const [i,h] of pass.ALL_HOURS.entries()) {
  for (const peak of [false, true]) {
    const id = pass.itemId(h, peak);
    STAY_PLAN_ITEMS[pass.planOf(h) + (peak ? '_peak' : '')] = id;
    const item = {
      id, venue: 'STAY', cat: 'SPACE', pos_only: true, published: true, sort: 20 + i * 2 + Number(peak),
      space_role: 'plan', space_minutes: h * 60, price: pass.price(h, peak),
      zh: '空間使用費｜二樓專屬區 ' + h + ' 小時' + (peak ? '（尖峰）' : ''),
      en: 'Private Area · ' + h + ' hours' + (peak ? ' (peak)' : ''),
      ja: '2階専用エリア・' + h + '時間' + (peak ? '（ピーク）' : ''),
      ko: '2층 전용 구역 · ' + h + '시간' + (peak ? ' (피크)' : ''),
      note: peak ? STAY_PEAK_NOTE : '含個人席、淋浴間、交誼廳（備有電視、音響等）及同時段的三樓開放區設施。依入場時間計價。',
    };
    if (pass.HOURS.includes(h)) assignedItems.push(item);
    else retiredItems.set(id, item);
  }
}
// A retired SKU is added only to a single verified redemption or paid checkout.
function issuedTicket(menu, id) {
  if (retiredItems.has(id)) menu.set(id,retiredItems.get(id));
  return menu.get(id);
}
// Previously issued 6h passes retain their original SKU.
const upgradeItems = [];
for (const [from,to] of pass.UPGRADES) {
  for (const peak of [false,true]) {
    const suffix = peak ? '（尖峰）' : '';
    upgradeItems.push({
      id: pass.upgradeId(from,to,peak), venue: 'STAY', cat: 'SPACE', pos_only: true, published: true,
      space_role: 'plan', space_minutes: (to-from)*60, price: pass.price(to,peak)-pass.price(from,peak),
      sort: 70+upgradeItems.length, note: '從原入場時間起算，按原票時段補差額。',
      zh: '二樓專屬區｜' + from + ' 升 ' + to + ' 小時' + suffix,
      en: 'Private Area · ' + from + ' to ' + to + ' hours' + (peak?' (peak)':''),
      ja: '2階専用エリア・' + from + '時間から' + to + '時間へ' + (peak?'（ピーク）':''),
      ko: '2층 전용 구역 · ' + from + '시간 → ' + to + '시간' + (peak?' (피크)':''),
    });
  }
}
const upgradeById = new Map(upgradeItems.map(it => [it.id,it]));
/* 官網 FAQ 的現場補差額。升全日只補一次時數，個人席只補款，不另開一張入場單。 */
const UPGRADE_FROM = {
  [STAY_PLAN_ITEMS.day_4h]: 'm_stay_upgrade_open',
  [STAY_PLAN_ITEMS.assigned_6h]: 'm_stay_upgrade_fixed',
  [STAY_PLAN_ITEMS.assigned_6h_peak]: 'm_stay_upgrade_fixed_peak',
};
const isStayUpgrade = id => upgradeById.has(id) || Object.values(UPGRADE_FROM).includes(id);
const isPersonalFee = id => /^m_stay_personal_(6h|12h|extend)(_peak)?$/.test(id);
function stayFees() {
  const p = PLAN_PRICE_TWD, peak = ASSIGNED_PEAK_TWD;
  const fees = [];
  function fee(id, zh, price, note, timed = false) {
    fees.push({ id, venue: 'STAY', cat: 'SPACE', zh, ...feeNames(id), price, note, sort: 50 + fees.length,
      pos_only: true, published: true, ...(timed ? { space_role: 'plan', space_minutes: 360 } : {}) });
  }
  const upgrade = (from, label, price) => fee(UPGRADE_FROM[from], label + '｜半日升全日', price,
    '按原票補差額，從首次入場起共 12 小時。無法使用完整票期時請勿升級。', true);
  upgrade(STAY_PLAN_ITEMS.day_4h, '三樓開放區', p.day_12h - p.day_4h);
  upgrade(STAY_PLAN_ITEMS.assigned_6h, '二樓專屬區一般', p.assigned_12h - p.assigned_6h);
  upgrade(STAY_PLAN_ITEMS.assigned_6h_peak, '二樓專屬區尖峰', peak.assigned_12h - peak.assigned_6h);
  for (const [prices, suffix, label] of [[p, '', '一般'], [peak, '_peak', '尖峰']]) {
    const half = prices.assigned_6h - p.day_4h, full = prices.assigned_12h - p.day_12h;
    const note = '三樓開放區加購個人席，請先確認可用席位。只收差額，不變更席號或入場時數。';
    fee('m_stay_personal_6h' + suffix, '加購個人席｜6 小時（' + label + '）', half, note);
    fee('m_stay_personal_12h' + suffix, '加購個人席｜12 小時（' + label + '）', full, note);
    fee('m_stay_personal_extend' + suffix, '個人席加購｜6 延至 12 小時（' + label + '）', full - half, note);
  }
  return fees;
}

// 同一入場單以原票決定費率，跨過尖峰分界或升全日後仍沿用。
const HOURLY = {
  open: 'm_stay_space_overtime_1_hour',
  fixed: 'm_stay_space_overtime_fixed',
  peak: 'm_stay_space_overtime_peak',
};
const isStayHour = id => Object.values(HOURLY).includes(id);
function stayHourId(items) {
  const first = planLines(items)[0];
  if (first?.venue !== 'STAY' || !(first.space_minutes > 0)) return null;
  if (pass.hoursOf(first.item_id)) return first.item_id.endsWith('_peak') ? HOURLY.peak : HOURLY.fixed;
  return HOURLY.open;
}
function stayHours(s) {
  const lines = liveLines(s.items).filter(l => l.stay_hour);
  const hc = headcountOf(s.space, s.items);
  const count = new Set(lines.map(l => l.part_of || l.line)).size;
  const paid = lines.filter(l => l.order_id);
  const credit = paid.reduce((n, l) => n + l.price * l.qty, 0);
  const pending = paid.reduce((n, l) => n + l.qty, 0) !== count * hc || credit % hc !== 0;
  return { hourly_id: stayHourId(s.items), hourly_count: count, hourly_pending: pending,
    hourly_credit: pending ? 0 : credit / hc };
}
function hourConflict(message) { throw Object.assign(Error(message), { status: 409 }); }
function addStayHour(s, menu, orders, device, expectedCount) {
  const sp = s?.space;
  const hours = stayHours(s);
  if (usesFixedUpgrades(s)) hourConflict('二樓限補差額延長至可用票種，無法按小時加時。');
  if (s.venue !== 'STAY' || !sp?.in_at || sp.out_at || !hours.hourly_id ||
      hours.hourly_pending || planLines(s.items).some(l => !l.order_id) || hours.hourly_count !== expectedCount)
    hourConflict('請確認已入場、原票與前次加時已付款，並重新整理後再選。');
  const item = menu.get(hours.hourly_id);
  if (item?.venue !== 'STAY' || item.space_role !== 'overtime' || !(item.price > 0)) hourConflict('找不到原票對應的超時費率。');
  const next = orders.posAddLine(s.items, menu, { item_id: item.id, qty: headcountOf(sp, s.items),
    device_name: device, note: '延長 1 小時' });
  next.at(-1).stay_hour = true;
  return next;
}
function addStayUpgrade(s, menu, orders, device, upgradeId, now = Date.now()) {
  const choice = stayChoices(s, now);
  const offer = menu.get(upgradeId);
  if (!isStayUpgrade(upgradeId) || choice.upgrade_id !== upgradeId || offer?.venue !== 'STAY' ||
      offer.space_role !== 'plan' || !(offer.price > 0)) hourConflict('請確認原票已付款、尚未升級且能使用完整票期。');
  const seed = upgradeById.get(upgradeId);
  if (seed && (!offer.published || offer.custom_price || offer.price !== seed.price || offer.space_minutes !== seed.space_minutes))
    hourConflict('二樓補差額品項與原票不符，請重新確認價目。');
  const credit = Math.min(choice.hourly_credit, offer.price);
  const next = orders.posAddLine(s.items, menu, { item_id: upgradeId, qty: headcountOf(s.space, s.items),
    device_name: device, note: credit ? `每人已抵超時費 NT$${credit}` : '' });
  const line = next.at(-1);
  line.price = (choice.upgrade_price ?? offer.price) - credit;
  line.space_minutes = (choice.upgrade_hours || 12) * 60 - planMinutes(s.items);
  if (choice.hourly_count) line.stay_credit = credit;
  return next;
}

function usesFixedUpgrades(s) {
  if (s?.venue !== 'STAY' || !isAssignedSession(s)) return false;
  const hours = pass.hoursOf(planLines(s.items)[0]?.item_id);
  return s.space?.stay_pass_v === 2 || ![6,12].includes(hours);
}

/* 在已鎖定的入場單上也用這份判斷。原票決定升級價，三樓開放區加購看首次入場時間。 */
function stayChoices(s, now = Date.now()) {
  const choices = { upgrade_id: null, personal_ids: [] };
  const sp = s?.space;
  if (s?.venue !== 'STAY' || !sp?.in_at || sp.out_at) return choices;
  Object.assign(choices, stayHours(s));
  if (usesFixedUpgrades(s)) choices.fixed_upgrades = true;
  if (choices.hourly_pending) return choices;
  const plans = planLines(s.items), first = plans[0];
  if (!first || plans.some(l => !l.order_id)) return choices;
  const start = Date.parse(sp.in_at);
  if (!Number.isFinite(start)) return choices;
  const canFinish = now < start + 12 * 3600000;
  const single = plans.every(l => (l.part_of || l.line) === (first.part_of || first.line));
  if (choices.fixed_upgrades) {
    const from = pass.hoursOf(first.item_id);
    if (!single || !from || planMinutes(s.items) !== from * 60 || choices.hourly_count ||
        pass.entryLimit(start,from * 3600000)) return choices;
    for (const to of pass.HOURS) {
      if (to <= from || now >= start + to * 3600000 || pass.entryLimit(start,to * 3600000)) continue;
      const id = pass.upgradeId(from,to,first.item_id.endsWith('_peak'));
      if (!upgradeById.has(id)) continue;
      choices.upgrade_id = id;
      choices.upgrade_hours = to;
      if (first.item_id === pass.itemId(10,true) && first.price === 1000)
        choices.upgrade_price = pass.price(to,true) - first.price;
      break;
    }
    return choices;
  }
  if (single && first.space_minutes === 360 && canFinish && choices.hourly_count < 6) {
    choices.upgrade_id = UPGRADE_FROM[first.item_id] || null;
  }
  if (sp.assigned || ![STAY_PLAN_ITEMS.day_4h, STAY_PLAN_ITEMS.day_12h, 'm_stay_space_member_entry'].includes(first.item_id)) return choices;
  const minutes = planMinutes(s.items);
  if (minutes && now >= start + minutes * 60000) return choices;
  const suffix = isPeakEntry(start) ? '_peak' : '';
  const half = 'm_stay_personal_6h' + suffix, full = 'm_stay_personal_12h' + suffix, extend = 'm_stay_personal_extend' + suffix;
  const fees = liveLines(s.items).filter(l => isPersonalFee(l.item_id));
  const qty = (id, paidOnly = false) => fees.filter(l => l.item_id === id && (!paidOnly || l.order_id)).reduce((n, l) => n + Number(l.qty), 0);
  const fullDay = !minutes || minutes >= 720;
  if (qty(half) + qty(full) < headcountOf(sp, s.items)) {
    choices.personal_ids.push(half);
    if (fullDay) choices.personal_ids.push(full);
  }
  if (fullDay && qty(half, true) > qty(extend)) choices.personal_ids.push(extend);
  return choices;
}

const STAY_ITEMS = [
  { id: 'm_stay_space_entry_4_hours', venue: 'STAY', cat: 'SPACE', zh: '空間使用費｜三樓開放區半日 6 小時', en: 'Public Area · 6 hours', ja: '3階開放エリア・半日6時間', ko: '3층 개방 구역 · 6시간', price: PLAN_PRICE_TWD.day_4h, note: '含閣樓、貓咪房、電話亭、Wi‑Fi、電源及自助吧。二樓專屬區另計。', space_role: 'plan', space_minutes: PLAN_DURATION.day_4h.hours * 60, pos_only: true, published: true, sort: 10 },
  { id: 'm_stay_space_entry_12_hours', venue: 'STAY', cat: 'SPACE', zh: '空間使用費｜三樓開放區全日 12 小時', en: 'Public Area · 12 hours', ja: '3階開放エリア・全日12時間', ko: '3층 개방 구역 · 12시간', price: PLAN_PRICE_TWD.day_12h, note: '含閣樓、貓咪房、電話亭、Wi‑Fi、電源及自助吧。二樓專屬區另計。', space_role: 'plan', space_minutes: PLAN_DURATION.day_12h.hours * 60, pos_only: true, published: true, sort: 20 },
  ...assignedItems,
  ...upgradeItems,
  { id: 'm_stay_space_assigned_month', venue: 'STAY', cat: 'SPACE', zh: '空間使用費｜二樓專屬區包月', en: 'Private Area monthly', ja: '2階専用エリア 月額', ko: '2층 전용 구역 월권', price: PLAN_PRICE_TWD.assigned_month, note: '整月保留 10 席中的 1 席。全天可使用個人席、淋浴間、交誼廳（備有電視、音響等）及三樓開放區。', space_role: 'plan', space_minutes: 0, pos_only: true, published: true, sort: 26 },
  { id: 'm_stay_space_assigned_mattress', venue: 'STAY', cat: 'SPACE', zh: '二樓專屬區加購｜床墊', en: 'Private Area add-on · mattress', ja: '2階専用エリア 追加｜マット', ko: '2층 전용 구역 추가 · 매트', price: 300, note: '二樓專屬區加購。非住宿、不提供過夜商品。', pos_only: true, published: true, sort: 28 },
  { id: HOURLY.open, venue: 'STAY', cat: 'SPACE', zh: '空間使用費｜三樓開放區超時 1 小時', en: 'Public Area overtime · 1 hour', ja: '3階開放エリア・延長1時間', ko: '3층 개방 구역 연장 · 1시간', price: 50, note: '超時 15 分鐘內不收費；之後每小時以 15 分鐘為界計 1 小時。', space_role: 'overtime', pos_only: true, published: true, sort: 30 },
  { id: HOURLY.fixed, venue: 'STAY', cat: 'SPACE', zh: '空間使用費｜二樓專屬區一般超時 1 小時', en: 'Private Area overtime · 1 hour', ja: '2階専用エリア・通常延長1時間', ko: '2층 전용 구역 일반 연장 1시간', price: 100, note: '依首次入場票別計費，寬限 15 分鐘。', space_role: 'overtime', pos_only: true, published: true, sort: 31 },
  { id: HOURLY.peak, venue: 'STAY', cat: 'SPACE', zh: '空間使用費｜二樓專屬區尖峰超時 1 小時', en: 'Private Area overtime · 1 hour (peak)', ja: '2階専用エリア・ピーク延長1時間', ko: '2층 전용 구역 피크 연장 1시간', price: 150, note: '依首次入場票別計費，寬限 15 分鐘。', space_role: 'overtime', pos_only: true, published: true, sort: 32 },
  { id: 'm_stay_other', venue: 'STAY', cat: 'OTHER', zh: '其他', en: 'Other', ja: 'その他', ko: '기타', price: 0, custom_price: true, note: '現場輸入金額（KK 12/28：等等空間 POS 其他品項）。', pos_only: true, published: true, sort: 999 },
  { id: 'm_stay_space_member_entry', venue: 'STAY', cat: 'SPACE', zh: '會員入場', en: 'Member entry', ja: 'メンバー入場', ko: '멤버 입장', price: 0, note: '有效會籍會員入場登記（0 元、不限時），用來統計席位使用率。', space_role: 'plan', space_minutes: 0, pos_only: true, published: true, sort: 40 },
  ...stayFees(),
];
// Match each previous default by SKU and field. Never replace a store's own wording,
// price, visibility or timing when an existing menu gains another language.
const { stayMenuCopy } = require('./stay-menu-copy');
const previousStayCopy = new Map(STAY_ITEMS.map(item => [item.id, {...item}]));
// The generic menu previously auto-filled the STAY "Other" notes with counter-service wording.
const { noteEnOf, noteJaOf, noteKoOf } = require('./menu-ja');
const oldOther = previousStayCopy.get('m_stay_other');
Object.assign(oldOther, {note_en:noteEnOf(oldOther.zh, 'STAY'), note_ja:noteJaOf(oldOther.zh), note_ko:noteKoOf(oldOther.zh, 'STAY')});
const translatedStayItems = new Map();
for (const item of STAY_ITEMS) {
  Object.assign(item, stayMenuCopy(item));
  translatedStayItems.set(item.id, item);
}
const stayTextFields = ['zh', 'zh_cn', 'en', 'ja', 'ko', 'note', 'note_zh_cn', 'note_en', 'note_ja', 'note_ko'];
function updateStayText(item, seed) {
  const old = previousStayCopy.get(item.id);
  const originalNote = !String(item.note || '').trim() || item.note === old.note || item.note === seed.note;
  const originalName = !String(item.zh || '').trim() || item.zh === old.zh;
  let updated = false;
  for (const field of stayTextFields) {
    if (item[field] === seed[field] || (String(item[field] || '').trim() && item[field] !== old[field])) continue;
    // A missing translation of a custom source must fall back to that source.
    if (field.startsWith('note') ? !originalNote : !originalName) continue;
    item[field] = seed[field];
    updated = true;
  }
  return updated;
}
function alignStayTranslations(items) {
  const changed = [];
  for (const item of items) {
    const seed = translatedStayItems.get(item.id);
    if (seed && item.venue === 'STAY' && item.cat === seed.cat && updateStayText(item, seed)) changed.push(item.id);
  }
  return changed;
}

/* 回傳要寫回的件數（0＝不用寫） */
function planBackfill(items, normalize) {
  let n = 0;
  for (const it of items) {
    if (REST_PLAN_TAGS[it.id] !== undefined && !it.space_role) { it.space_role = 'plan'; it.space_minutes = REST_PLAN_TAGS[it.id]; n++; }
    if (REST_OVERTIME_IDS.includes(it.id) && !it.space_role) { it.space_role = 'overtime'; n++; }
  }
  const have = new Set(items.map(it => it.id));
  for (const raw of STAY_ITEMS) if (!have.has(raw.id)) { items.push(normalize ? normalize(raw) : { ...raw }); n++; }
  return n;
}

/* 只升級舊版預設值。原品項 ID、現場設定與訂單快照都保留。 */
function alignStayMenu(items) {
  const byId = new Map(items.map(it => [it.id, it]));
  const changed = [];
  for (const seed of STAY_ITEMS) {
    const it = byId.get(seed.id);
    if (!it) {
      items.push({ ...seed });
      changed.push(seed.id);
      continue;
    }
    if (it.venue !== 'STAY' || it.cat !== 'SPACE' || it.space_role !== 'plan' || it.custom_price) continue;
    const half = it.id === STAY_PLAN_ITEMS.day_4h;
    if (half || it.id === STAY_PLAN_ITEMS.day_12h) {
      const hours = half ? 4 : 12;
      if (it.price !== (half ? 200 : 500) || it.space_minutes !== hours * 60) continue;
      it.price = seed.price;
      it.space_minutes = seed.space_minutes;
      const previous = {
        zh: `空間使用費｜等等空間 ${hours} 小時`, en: `Stay Square · ${hours} hours`,
        ja: `等等空間・${hours}時間`, ko: `Stay Square · ${hours}시간`,
        note: '3F 共享空間座位、Wi‑Fi、電源、自助吧。超時 15 分鐘內不收費，之後每小時 NT$50。',
      };
      for (const key of Object.keys(previous)) if (!it[key] || it[key] === previous[key]) it[key] = seed[key];
      changed.push(it.id);
    } else if (it.id === STAY_PLAN_ITEMS.assigned_month && it.zh === '空間使用費｜指定席月票') {
      it.zh = seed.zh;
      changed.push(it.id);
    } else if (seed.note === STAY_PEAK_NOTE && it.note === '週五 18:00 起至週六午夜前首次入場。') {
      it.note = seed.note;
      changed.push(it.id);
    }
  }
  return changed;
}

// Restrict migration to the approved pass and upgrade codes. No historical order is rewritten.
function alignStayPasses(items) {
  const changed = [], byId = new Map(items.map(it => [it.id,it]));
  for (const id of [...retiredItems.keys(), pass.upgradeId(4,14,false), pass.upgradeId(4,14,true)]) {
    const old = byId.get(id);
    if (!old || old.published === false) continue;
    if (old.venue !== 'STAY' || old.cat !== 'SPACE' || old.custom_price)
      throw Error('二樓停售代碼已被其他品項使用 ' + id);
    old.published = false;
    changed.push(id);
  }
  for (const seed of [...assignedItems,...upgradeItems]) {
    const old = byId.get(seed.id);
    if (old && (old.venue !== 'STAY' || old.cat !== 'SPACE' || old.custom_price))
      throw Error('二樓票種代碼已被其他品項使用 ' + seed.id);
    if (!old) items.push({...seed});
    else {
      const fields = Object.fromEntries(Object.entries(seed).filter(([key]) => key !== 'published' && !stayTextFields.includes(key)));
      const updated = updateStayText(old, seed);
      if (!updated && Object.keys(fields).every(k => old[k] === fields[k])) continue;
      Object.assign(old,fields);
    }
    changed.push(seed.id);
  }
  return changed;
}

function alignStayOvertime(items) {
  const changes = [];
  for (const seed of STAY_ITEMS.filter(it => isStayHour(it.id))) {
    const it = items.find(i => i.id === seed.id);
    if (!it) items.push({ ...seed });
    else if (it.venue === 'STAY' && it.id === HOURLY.open && it.zh === '空間使用費｜等等空間超時 1 小時') {
      it.zh = seed.zh;
      if (it.en === 'Stay Square overtime · 1 hour') it.en = seed.en;
    } else continue;
    changes.push(seed.id);
  }
  return changes;
}

// Existing branches may already have completed both price migrations. Update
// labels independently, including locally named items, without reseeding rows.
function alignStayZones(items) {
  const changed = [];
  const seeds = new Map(STAY_ITEMS.map(it => [it.id, it]));
  const oldNotes = new Set([
    '公共區座位、Wi‑Fi、電源、自助吧。指定席另計。',
    '含同時段公共區與個人席。線上依入場時間收尖峰價。',
    '整月保留 10 席中的 1 席。公共區與個人席 24 小時。',
    '首次入場為週五 18:00 起至週日 06:00 前，或官網公告的特定假日前夕。',
  ]);
  for (const it of items) {
    if (it.venue !== 'STAY') continue;
    const seed = seeds.get(it.id);
    let updated = false;
    for (const key of ['zh', 'en', 'ja', 'ko', 'note', 'note_en', 'note_ja', 'note_ko']) {
      const old = it[key];
      if (!old || typeof old !== 'string') continue;
      let next = zoneText(old, key.replace(/^note_?/, '') || 'zh');
      if (seed && key === 'note' && seed.space_role === 'plan' && oldNotes.has(old)) next = seed.note;
      if (it.id === HOURLY.open && ((key === 'ja' && old === '等等空間・延長1時間') ||
          (key === 'ko' && old === 'Stay Square 연장 · 1시간'))) next = seed[key];
      if (next !== old) { it[key] = next; updated = true; }
    }
    if (updated) changed.push(it.id);
  }
  return changed;
}

function backfillStayFees(items) {
  const changed = [];
  for (const it of items) {
    if (it.venue !== 'STAY') continue;
    if (!isStayUpgrade(it.id) && !isPersonalFee(it.id)) continue;
    const {en,ja,ko}=translatedStayItems.get(it.id)||{};
    const names = en ? {en,ja,ko} : feeNames(it.id);
    if (!names) continue;
    const missing = Object.keys(names).filter(lang => !String(it[lang] || '').trim());
    if (!missing.length) continue;
    for (const lang of missing) it[lang] = names[lang];
    changed.push(it.id);
  }
  return changed;
}

// Only expose seat and ticket status to the browser, never reservation or member records.
function stayCatalog({ rows, blocked, now, left, cfg, reservedDay }) {
  const peak = pass.isPeakEntry(now);
  const reserved = (cfg.reserved_seats || []).map(seat => ({seat, label:seatLabel(seat, 'STAY')}));
  const tickets = staffOnly => pass.HOURS.map(hours => {
    const limit = pass.entryLimit(now,hours*3600000);
    const available = staffOnly ? hours !== 24 || reservedDay : left[hours];
    const reason = cfg.max_hours && hours > cfg.max_hours ? 'duration' : limit ? 'cleaning'
      : !available ? 'sold' : null;
    const next = reason === 'cleaning' ? limit.nextOpen : undefined;
    return {id:pass.itemId(hours,peak),hours,price:pass.price(hours,peak),reason,next,
      nextPrice: next ? pass.price(hours,pass.isPeakEntry(next)) : undefined};
  });
  const cleaning = {};
  for (const row of rows) {
    const sp = row.space, seat = sp?.seat || row.table_no;
    if (!sp?.out_at || !blocked.includes(seat) ||
        !(cfg.seats.includes(seat) || cfg.reserved_seats?.includes(seat))) continue;
    if (pass.cleanUntil(sp) === Infinity)
      cleaning[seat] = {id:row.id,out_at:sp.out_at};
  }
  return {now:Math.floor(now / 3600000) * 3600000, plans:tickets(false), blocked, cleaning, peak, reserved,
    reserved_plans:reserved.length ? tickets(true) : []};
}

module.exports = { issuedTicket, alignStayTranslations, seatLabel, matchesTable, stayCatalog, usesFixedUpgrades, alignStayPasses, backfillStayFees, alignStayZones, planPaidAt, onlinePlans, entitlementState, maskPhone, STAY_PLAN_ITEMS, REST_PLAN_TAGS, REST_OVERTIME_IDS, STAY_ITEMS, alignStayMenu, alignStayOvertime, isStayHour, stayHourId, stayHours, addStayHour, addStayUpgrade, stayChoices, isStayUpgrade, isPersonalFee, planBackfill, VENUES, MODES, MODE_LABEL, DEFAULTS, BASE, ENTRY_RE, LEAVE_UNCONFIRMED_MIN, contentKey, normalizeSettings, mergeSettings, overtimeUnits, planLines, planMinutes, headcountOf, checkLimit, overtimeItemFor, isSpaceSession, isAssignedSession, isAssignedItemId, seatRequired, moveCheck, holdOpen, view, nextEntryNo, occupancy, occupancyOpen, occupancyAssigned, summary };
