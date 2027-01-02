/* 桌邊 QR 點餐：桌號簽章、共桌購物車、TapPay pay-by-prime、櫃檯結帳（POS）、日結。
 * 資料模型：table_sessions（一桌一場，多人共用 items）＋ table_orders（每次付款一張出餐單）。
 * 未信任任何前端金額：付款金額一律由伺服器端 items 快照重算。 */
'use strict';

const crypto = require('node:crypto');
require('../public/menu-lib.js'); // 無 window 時掛到 globalThis.MenuLib
const MenuLib = globalThis.MenuLib;

// 「未指定桌號」可同時容納多組：第一組保留原名，之後用 -2 到 -99；總長仍不超過一般桌號 8 碼限制。
const UNSPECIFIED_TABLE = '未指定桌號';
// 「聚落桌」（KK 12/1）：聚落合作用的桌，編號規則同未指定桌號；後台會計對帳依桌號另列聚落桌營收，給拆帳用。
const HUB_TABLE = '聚落桌';
const AUTO_TABLES = [UNSPECIFIED_TABLE, HUB_TABLE];
const TABLE_RE = /^(?:[A-Za-z0-9-]{1,8}|(?:未指定桌號|聚落桌)(?:-(?:[2-9]|[1-9]\d))?)$/;
const TAPPAY_API = { sandbox: 'https://sandbox.tappaysdk.com/tpc/payment/pay-by-prime', production: 'https://prod.tappaysdk.com/tpc/payment/pay-by-prime' };

/* 桌號簽章：QR 內含 t=桌號&k=簽章，避免任何人在家亂點。撤銷＝換 APP_SECRET（ponytail：不做逐桌撤銷）。 */
function tableKey(table, secret) {
  return crypto.createHmac('sha256', secret).update('table:' + String(table).toUpperCase()).digest('base64url').slice(0, 16);
}
function verifyTable(table, key, secret) {
  if (!TABLE_RE.test(String(table || '')) || typeof key !== 'string' || key.length !== 16) return null;
  const expect = tableKey(table, secret);
  return crypto.timingSafeEqual(Buffer.from(expect), Buffer.from(key)) ? String(table).toUpperCase() : null;
}
function tableUrl(origin, table, secret) {
  return `${origin}/order?t=${encodeURIComponent(String(table).toUpperCase())}&k=${tableKey(table, secret)}`;
}
/* 單次 QR（2026-10-26 起）：外場在 POS 開桌才產生，簽章綁這一場（session id），結帳清桌後即失效；
   桌上固定 QR（t/k）不再能開桌或點餐，避免客人離店後／在店外拿舊 QR 惡意點餐 */
const SESSION_RE = /^ts_[a-z0-9]{16}$/;
function sessionKey(id, secret) {
  return crypto.createHmac('sha256', secret).update('session:' + String(id)).digest('base64url').slice(0, 16);
}
function verifySession(id, key, secret) {
  if (!SESSION_RE.test(String(id || '')) || typeof key !== 'string' || key.length !== 16) return null;
  return crypto.timingSafeEqual(Buffer.from(sessionKey(id, secret)), Buffer.from(key)) ? String(id) : null;
}
/* 掃碼點餐依店別分網域（KK 11/4）：在咖啡 atcafe.emoji.tw/order、三點水 3am.emoji.tw/order；子品牌站同一支服務依 host 分流 */
const ORDER_HOSTS = { CAFE: 'atcafe.emoji.tw', BAR: '3am.emoji.tw' };
const ORDER_HOST_VENUE = Object.fromEntries(Object.entries(ORDER_HOSTS).map(([v, h]) => [h, v]));
function orderVenueOf(venue, now) {
  const v = String(venue || '').toUpperCase();
  if (ORDER_HOSTS[v]) return v;
  return MenuLib.orderWindow(now).venue || MenuLib.activeVenue(now) || 'BAR';
}
function orderBase(venue, now) { return 'https://' + ORDER_HOSTS[orderVenueOf(venue, now)]; }
function sessionUrl(origin, id, secret) {
  return `${origin}/order?s=${encodeURIComponent(String(id))}&k=${sessionKey(id, secret)}`;
}

function tappayConfig(env = process.env) {
  const { TAPPAY_APP_ID, TAPPAY_APP_KEY, TAPPAY_PARTNER_KEY, TAPPAY_MERCHANT_ID } = env;
  if (!TAPPAY_APP_ID || !TAPPAY_APP_KEY || !TAPPAY_PARTNER_KEY || !TAPPAY_MERCHANT_ID) return null;
  const mode = env.TAPPAY_ENV === 'production' ? 'production' : 'sandbox';
  return { appId: TAPPAY_APP_ID, appKey: TAPPAY_APP_KEY, partnerKey: TAPPAY_PARTNER_KEY, merchantId: TAPPAY_MERCHANT_ID, mode };
}

/* 由 site_content.menu 取可點品項，以 id 為 key；給 venue 則只留該品牌（null＝非營業時段，無品項）。
 * 預設排除今日估清與不在供應期間的品項；櫃檯重算會員價時用 { all:true } 連估清的都拿（已點品項不該因估清查不到價） */
function menuIndex(menuJson, venue, { all = false, now, posOnly = false } = {}) {
  const doc = MenuLib.parseMenuDoc(menuJson || '');
  // all 模式連 pos_only 的也要拿（結帳重算會員價時，已點的「其他」要查得到）
  const items = (all ? (doc.items || []).filter(it => it.published) : MenuLib.orderableOnly(doc, now, { posOnly, combo: true })).filter(it => venue === undefined || (!!venue && MenuLib.inVenue(it, venue)));   // 品牌判斷唯一來源 MenuLib.inVenue
  return new Map(items.map(it => [it.id, it]));
}

const cleanText = (v, max) => String(v ?? '').replace(/[\x00-\x1f]/g, '').trim().slice(0, max);

/* 來客人數：POS 開桌由店員點選；在咖啡固定 QR 客人自開的桌由第一位客人填（POST /api/orders/party，KK 11/3）；存在 table_sessions.party_votes 的 `__pos` */
const PARTY_MAX = 20;
const PARTY_POS_KEY = '__pos';
/* kids（選填）：其中幾位是小孩，存在 `__kids`；不帶就保留原值（只改總人數時不洗掉小孩數），超過總人數就收斂 */
const PARTY_KIDS_KEY = '__kids';
/* foreign（選填）：其中幾位是外國人，存在 `__foreign`（含小孩）；不帶就保留原值、超過總人數收斂。沒記過＝null（舊桌次），分析時不算進占比 */
const PARTY_FOREIGN_KEY = '__foreign';
const partySetByPos = (votes, size, kids, foreign) => {
  const n = Math.floor(Number(size));
  if (!(n >= 1 && n <= PARTY_MAX)) throw Object.assign(Error('人數請選 1–' + PARTY_MAX + ' 位。'), { status: 400 });
  const cur = votes && typeof votes === 'object' && !Array.isArray(votes) ? votes : {};
  let k = kids === undefined || kids === null || kids === '' ? Number(cur[PARTY_KIDS_KEY]) || 0 : Math.floor(Number(kids));
  if (!(k >= 0 && k < n)) { if (kids === undefined || kids === null || kids === '') k = Math.min(Math.max(0, k || 0), n - 1); else throw Object.assign(Error('小孩人數要小於總人數（至少 1 位大人）。'), { status: 400 }); }
  const out = { ...cur, [PARTY_POS_KEY]: n, [PARTY_KIDS_KEY]: k };
  if (foreign === undefined || foreign === null || foreign === '') { if (cur[PARTY_FOREIGN_KEY] != null) out[PARTY_FOREIGN_KEY] = Math.min(n, Math.max(0, Math.floor(Number(cur[PARTY_FOREIGN_KEY]) || 0))); }
  else { const f = Math.floor(Number(foreign)); if (!(f >= 0 && f <= n)) throw Object.assign(Error('外國人數不能超過總人數。'), { status: 400 }); out[PARTY_FOREIGN_KEY] = f; }
  return out;
};
const partySize = votes => { const n = Number(votes && votes[PARTY_POS_KEY]); return n >= 1 ? n : null; };
/* 桌次：印在開桌 QR 單上方便對帳、查客訴；取場次 id 末 6 碼（大寫），不必另開欄位。與點餐明細的「單號」（每次送單）不同 */
const sessionNo = id => String(id || '').slice(-6).toUpperCase();
const partyKids = votes => (partySize(votes) ? Math.max(0, Math.floor(Number(votes[PARTY_KIDS_KEY]) || 0)) : null);
const partyForeign = votes => (partySize(votes) && votes[PARTY_FOREIGN_KEY] != null ? Math.max(0, Math.floor(Number(votes[PARTY_FOREIGN_KEY]) || 0)) : null);
/* 來源調查（KK 11/8）：結帳時問「怎麼知道我們店」，選填一項，存 payer.source；分析 → 客群統計 */
const SOURCE_OPTIONS = [['walk', '路過'], ['friend', '朋友'], ['ig', 'IG'], ['threads', 'Threads'], ['google', 'Google'], ['gpt', 'GPT'], ['event', '活動'], ['regular', '回頭客'], ['other', '其他']];
const SOURCE_KEYS = new Set(SOURCE_OPTIONS.map(([k]) => k));
const sourceOf = v => { const k = String(v ?? '').trim(); return SOURCE_KEYS.has(k) ? k : ''; };
/* 來客受眾（分析 → 客群）：依開桌場次（POS 選的人數）統計，不看付款單。店別依開桌時間（activeVenue，03–08 歸三點水）；
 * 外國人占比只用「有記外國人數」的桌次當分母（上線前的舊桌次沒記，不能當 0）。sessions: [{table_no,party_votes,created_at}] */
function visitorSummary(sessions, { venues = null, from, to, dayOf = null } = {}) {
  const seg = () => ({ tables: 0, guests: 0, kids: 0, foreign: 0, recorded_tables: 0, recorded_guests: 0 });
  const total = seg(), byVenue = {}, byDay = {}, byWeekday = {};
  const add = (s, n, k, f) => { s.tables++; s.guests += n; s.kids += k; if (f != null) { s.recorded_tables++; s.recorded_guests += n; s.foreign += f; } };
  for (const s of sessions || []) {
    const n = partySize(s.party_votes); if (!n || isTakeout(s.table_no)) continue;
    const day = dayOf ? dayOf(s) : MenuLib.businessDay(s.created_at); if ((from && day < from) || (to && day > to)) continue;
    const venue = MenuLib.activeVenue(s.created_at) || 'BAR';
    if (venues && !venues.includes(venue)) continue;
    const k = partyKids(s.party_votes) || 0, f = partyForeign(s.party_votes);
    add(total, n, k, f); add(byVenue[venue] || (byVenue[venue] = seg()), n, k, f); add(byDay[day] || (byDay[day] = { day, ...seg() }), n, k, f);
    const wd = weekdayOf(day); add(byWeekday[wd] || (byWeekday[wd] = seg()), n, k, f);
  }
  const rate = s => (s.recorded_guests ? Math.round(s.foreign / s.recorded_guests * 1000) / 10 : null);
  const fin = s => ({ ...s, foreign_rate: rate(s) });
  return { ...fin(total), by_venue: Object.fromEntries(Object.entries(byVenue).map(([v, s]) => [v, fin(s)])), by_day: Object.values(byDay).sort((a, b) => a.day < b.day ? -1 : 1).map(fin), by_weekday: Object.fromEntries(Object.entries(byWeekday).map(([w, s]) => [w, fin(s)])) };
}
/* 營業日的星期（0＝日），營業日 03:00 分界，凌晨單算前一天 */
const weekdayOf = day => new Date(day + 'T12:00:00Z').getUTCDay();
const taipeiHour = t => String((new Date(t).getUTCHours() + 8) % 24).padStart(2, '0');   // 台北整點 HH
/* 外國客人分析（KK 11/15）：只看「有記外國人數」的內用桌次，分成有外國客（≥1 位）與本國桌（0 位），
 * 用 session_id 對上該桌的付款單，比較每桌／每人消費、點了什麼、從哪裡知道我們、星期與開桌時段分布。
 * sessions: [{id,table_no,party_votes,created_at}]；orders: [{session_id,items,amount,payer,status,paid_at}] */
function foreignSummary(sessions, orders, { venues = null, from, to, dayOf = null } = {}) {
  const grp = () => ({ tables: 0, guests: 0, foreign: 0, orders: 0, amount: 0 });
  const groups = { foreign: grp(), local: grp() }, bySession = new Map(), byWeekday = {}, byHour = {}, byVenue = {};
  let unrecorded = 0;
  for (const s of sessions || []) {
    const n = partySize(s.party_votes); if (!n || isTakeout(s.table_no)) continue;
    const day = dayOf ? dayOf(s) : MenuLib.businessDay(s.created_at); if ((from && day < from) || (to && day > to)) continue;
    const venue = MenuLib.activeVenue(s.created_at) || 'BAR';
    if (venues && !venues.includes(venue)) continue;
    const f = partyForeign(s.party_votes); if (f == null) { unrecorded++; continue; }
    const key = f > 0 ? 'foreign' : 'local', g = groups[key];
    g.tables++; g.guests += n; g.foreign += f; bySession.set(String(s.id), key);
    const wd = weekdayOf(day), w = byWeekday[wd] || (byWeekday[wd] = { tables: 0, foreign_tables: 0, guests: 0, foreign: 0 });
    w.tables++; w.guests += n; w.foreign += f; if (f > 0) w.foreign_tables++;
    const h = taipeiHour(s.created_at), hr = byHour[h] || (byHour[h] = { tables: 0, foreign_tables: 0, foreign: 0 });
    hr.tables++; hr.foreign += f; if (f > 0) hr.foreign_tables++;
    const v = byVenue[venue] || (byVenue[venue] = { tables: 0, foreign_tables: 0, guests: 0, foreign: 0 });
    v.tables++; v.guests += n; v.foreign += f; if (f > 0) v.foreign_tables++;
  }
  const items = { foreign: new Map(), local: new Map() }, sources = {};
  for (const o of orders || []) {
    if (o.status === 'void') continue;
    const key = bySession.get(String(o.session_id)); if (!key) continue;
    const lines = (o.items || []).filter(l => !l.cancelled && !l.prepay && !l.credit_of && !l.tip && itemInVenues(l, venues));
    if (venues && !lines.length) continue;
    const n = (Number(o.amount) || 0) - orderTip(o); groups[key].orders++; groups[key].amount += n;
    if (key === 'foreign') { const sk = sourceOf(o.payer?.source) || 'none'; const x = sources[sk] || (sources[sk] = { orders: 0, amount: 0 }); x.orders++; x.amount += n; }
    for (const l of lines) {
      const id = l.item_id || l.zh, m = items[key], it = m.get(id) || m.set(id, { id, zh: l.zh, cat: l.cat || 'OTHER', qty: 0, amount: 0 }).get(id);
      it.qty += Number(l.qty) || 0; it.amount += lineTotal(l);
    }
  }
  const fin = g => ({ ...g, avg_table: g.tables ? Math.round(g.amount / g.tables) : 0, avg_guest: g.guests ? Math.round(g.amount / g.guests) : 0 });
  const top = m => [...m.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount).slice(0, 15);
  const recorded = groups.foreign.tables + groups.local.tables;
  return {
    recorded_tables: recorded, unrecorded_tables: unrecorded, foreign_tables: groups.foreign.tables, foreign_guests: groups.foreign.foreign,
    foreign_table_rate: recorded ? Math.round(groups.foreign.tables / recorded * 1000) / 10 : null,
    groups: { foreign: fin(groups.foreign), local: fin(groups.local) },
    by_weekday: byWeekday, by_hour: byHour, by_venue: byVenue, sources,
    items: top(items.foreign), local_items: top(items.local),
  };
}

/* 品牌後台可見店別：brands 為空＝言文字管理員（不限制，回 null）；?venue= 指定單店時不得超出自己的品牌 */
function visibleVenues(brands, requested) {
  const own = Array.isArray(brands) && brands.length ? brands : null;
  const venue = String(requested || '').trim();
  if (venue && (!own || own.includes(venue))) return [venue];
  return own;
}
function itemInVenues(line, venues) {
  return !venues || !line || !line.venue || venues.includes(line.venue);
}
/* 看得到：這張單／這桌至少有一項是自己品牌的；剛開桌還沒點東西的桌大家都看得到 */
function orderVisibleToVenues(order, venues) {
  const items = order?.items || [];
  return !venues || items.length === 0 || items.some(line => itemInVenues(line, venues));
}
/* 可操作（出餐／已取餐／作廢）：整張單都是自己品牌的，避免替別的品牌按出餐 */
function orderOwnedByVenues(order, venues) {
  if (!venues) return true;
  const items = order?.items || [];
  return items.length > 0 && items.every(line => itemInVenues(line, venues));
}
/* 可清桌：整桌都是自己品牌的（空桌也可）；混桌只能由言文字管理員清 */
function sessionClosableByVenues(session, venues) {
  if (!venues) return true;
  return (session?.items || []).every(line => itemInVenues(line, venues));
}
/* 混桌清桌（KK 11/16）：別的品牌品項都已結帳（或整桌都是自己的）就能由品牌 POS 清桌，結帳結清時也自動清桌；
   對方還有未結帳品項＝403，由言文字管理員處理。自家未結帳由呼叫端照舊 409 擋。 */
function sessionClearableByVenues(session, venues) {
  if (!venues) return true;
  return (session?.items || []).every(line => itemInVenues(line, venues) || !!line.order_id);
}
/* 共用座位（KK 11/16）：別的品牌開著的內用桌。品牌 POS 桌位圖標「<品牌>使用中」，不能選來開桌／帶位／換桌。
   venueOf(s)＝開桌品牌（server 的 sessionVenueOf）；言文字管理員（venues=null）不需要 */
function occupiedByOthers(sessions, venues, venueOf) {
  if (!venues) return [];
  const out = new Map();
  for (const s of sessions || []) {
    const t = s && s.table_no;
    if (!t || isTakeout(t) || AUTO_TABLES.includes(t)) continue;
    const v = venueOf(s);
    if (!v || venues.includes(v) || out.has(t)) continue;
    out.set(t, { table: t, venue: v, since: s.created_at || null });
  }
  return [...out.values()];
}
/* 混桌裡別的品牌的未結品項：只給畫面灰色唯讀顯示（不帶價格、不進小計、不可操作；後端寫入一律 403） */
function otherVenueLines(items, venues) {
  if (!venues) return [];
  return unpaid(items || []).filter(l => l && !l.cancelled && !l.credit_of && !l.tip && !itemInVenues(l, venues))
    .map(l => ({ line: l.line, zh: l.zh, qty: l.qty, venue: l.venue, placed_at: l.placed_at || null, served_at: l.served_at || null }));
}
/* 外帶／櫃檯單：POS 開桌時取 W01–W99 最小空號；結完帳且已取餐就自動收掉（內用桌保留「待清桌」給人員確認客人離開） */
const TAKEOUT_RE = /^W\d{2}$/;
const isTakeout = table => TAKEOUT_RE.test(String(table || ''));
function nextTakeoutTable(used) {
  for (let i = 1; i <= 99; i++) { const t = 'W' + String(i).padStart(2, '0'); if (!used.has(t)) return t; }
  return null;
}
const isUnassignedTable = table => table === UNSPECIFIED_TABLE || /^未指定桌號-(?:[2-9]|[1-9]\d)$/.test(String(table || ''));
const isHubTable = table => table === HUB_TABLE || /^聚落桌-(?:[2-9]|[1-9]\d)$/.test(String(table || ''));
/* 自動編號桌的系列名（未指定桌號／聚落桌）；一般桌回 '' */
const autoTableBase = table => isUnassignedTable(table) ? UNSPECIFIED_TABLE : isHubTable(table) ? HUB_TABLE : '';
function nextAutoTable(base, used) {
  if (!used.has(base)) return base;
  for (let i = 2; i <= 99; i++) { const t = base + '-' + i; if (!used.has(t)) return t; }
  return null;
}
const nextUnassignedTable = used => nextAutoTable(UNSPECIFIED_TABLE, used);
const nextHubTable = used => nextAutoTable(HUB_TABLE, used);
function takeoutFinished(session, liveOrders) {
  const items = session?.items || [];
  return items.length > 0 && unpaid(items).length === 0 && !(liveOrders || []).some(o => o.session_id === session.id && (o.status === 'paid' || o.status === 'ready'));
}

/* 新增一行：價格以菜單當下售價快照（桌邊 QR 不登入所以一律一般價；會員價在櫃檯結帳時才套） */
/* 套餐：menu 是 id→品項 的 Map。每個選擇欄必須選一個「套餐內容裡列出」的品項，且該品項今天要點得到；
 * 加價（choice.add）由伺服器依套餐內容算，不信前端。回 { add, parts }，parts 供出餐單逐項列出。 */
function comboParts(it, menu, pick) {
  const all = [...menu.values()];
  const parts = []; let add = 0;
  for (const slot of it.combo || []) {
    const p = pick && pick[slot.key];
    const ch = slot.choices.find(c => (p && p.id && c.id === p.id && !MenuLib.isNoneChoice(c)) || c.zh === (p && p.zh) || (p && p.zh && MenuLib.comboTarget(c, all, it.venue)?.zh === p.zh));
    if (!ch) throw Object.assign(Error(`套餐「${it.zh}」還沒選${slot.label}。`), { status: 400 });
    if (MenuLib.isNoneChoice(ch)) continue;   // 不加購：這欄不出品項、不加價（KK 11/24）
    const m = MenuLib.comboTarget(ch, all, it.venue);
    if (!m) throw Object.assign(Error(`「${ch.zh}」今天無法供應，請改選其他${slot.label}。`), { status: 400 });
    const note = cleanText(p.note, 100);
    add += (ch.add || 0) + MenuLib.optionAdd(m, note);   // 套餐內選品的自訂選項加價（KK 11/30），依 part 備註由伺服器計算
    parts.push({ slot: slot.label, item_id: m.id, zh: m.zh, en: m.en || '', ja: m.ja || '', ko: m.ko || '', cat: m.cat, note });
  }
  return { add, parts };
}
function addLine(items, menu, { item_id, qty, by, guest, note: note0, price: priceOverride, combo, venue: venueOverride, device_name: deviceName0, offNames }) {
  const device_name = cleanText(deviceName0, 40);
  const it = menu.get(String(item_id || ''));
  if (!it) throw Object.assign(Error('品項不存在、已售完或已下架。'), { status: 400 });
  if (it.combo_only) throw Object.assign(Error(`「${it.zh}」只能從套餐點。`), { status: 400 });   // 套餐元件（KK 11/24）
  // 客製價格品項（例：其他）：只有已驗證過的覆寫價才會用上（posAddLine 才會傳，客人端 addLine 呼叫一律用菜單原價）
  let price = it.custom_price && Number.isFinite(priceOverride) ? priceOverride : it.price;
  const cp = it.cat === 'COMBO' ? comboParts(it, menu, combo) : null;
  if (cp) price += cp.add;
  const note = cleanText(note0, 160);
  if (offNames && (offNames.size || offNames.length)) {
    const off = offNames instanceof Set ? offNames : new Set(offNames);
    MenuLib.assertOptionSoldOut(it, note, off);
    if (cp) for (const p of cp.parts || []) { const m = p && p.item_id && menu.get(p.item_id); if (m) MenuLib.assertOptionSoldOut(m, p.note, off); }
  }
  price += MenuLib.optionAdd(it, note);   // 自訂選項加價（KK 11/18），依備註由伺服器計算
  const n = Number(qty);
  if (!Number.isInteger(n) || n < 1 || n > 20) throw Object.assign(Error('數量須為 1–20。'), { status: 400 });
  if (!/^[a-z0-9]{8,32}$/.test(String(guest || ''))) throw Object.assign(Error('缺少來賓識別。'), { status: 400 });
  if (items.filter(l => !l.order_id).length >= 60) throw Object.assign(Error('本桌未結帳品項過多，請先結帳。'), { status: 400 });
  // 同人同品項無備註：合併數量而非另開一行；細項規格需容納糖度、冰塊、麵量、飯量與自由備註。
  // 客製價格品項：不同金額視為不同行，不可合併（否則會吃掉前一筆的金額）
  const same = items.find(l => !l.order_id && !l.placed_at && l.guest === String(guest) && l.item_id === it.id && !cp && !l.note && !note && (!it.custom_price || l.price === price) && (l.device_name || '') === device_name);
  if (same) return items.map(l => l === same ? { ...l, qty: Math.min(20, l.qty + n) } : l);
  const line = {
    // 品項一律記菜單上的品牌（KK 11/11 菜單分開，不再有共用品項）。唯一例外：App 商店品屬言文字聚落、不歸子品牌，
    // 記在下單當下的言文字營業品牌（呼叫端傳 venue），帳才落在言文字法人
    line: crypto.randomUUID().replace(/-/g, '').slice(0, 10), item_id: it.id, venue: MenuLib.isStoreItem(it) && MenuLib.VENUES.includes(venueOverride) ? venueOverride : it.venue, cat: it.cat, zh: it.zh, en: it.en, ja: it.ja || '', ko: it.ko || '', price, qty: n,
    by: cleanText(by, 20) || '客人', guest: String(guest), note, order_id: null, added_at: new Date().toISOString(),
    ...(device_name ? { device_name } : {}),
    ...(cp ? { parts: cp.parts } : {}),
    // 空間情境計時（lib/pos-space.js）：方案分鐘數快照在行上，之後菜單改時數不影響已入場的客人
    ...(it.space_role ? { space_role: it.space_role, ...(it.space_role === 'plan' ? { space_minutes: Number(it.space_minutes) || 0 } : {}) } : {}),
  };
  // 商店零售品不經廚房：一加進來就算「已出」（served_at），結帳後直接完成、不會掛在出餐看板等取餐
  if (MenuLib.isRetail(it)) line.served_at = line.added_at;   // 書籍同理
  return items.concat([line]);
}
/* App 掃桌碼兌換：加一行 0 元、原價留 regular_price、記 redeem_points；app_redeem／redeem_user 讓行被移除時能退點。點數由菜單 points 決定（伺服器值）。 */
/* 桌邊登入的會員清單：去重（同一人留最新）、最多 12 人；不傳 add 時只做正規化 */
function joinMember(list, add) {
  const cur = (Array.isArray(list) ? list : []).filter(m => m && typeof m.id === 'string' && m.id).map(m => ({ id: m.id.slice(0, 64), name: cleanText(m.name, 40), at: String(m.at || '') }));
  if (!add) return cur;
  const next = cur.filter(m => m.id !== String(add.id));
  next.push({ id: String(add.id).slice(0, 64), name: cleanText(add.name, 40), at: new Date().toISOString() });
  return next.slice(-12);
}
function addRedeemLine(items, menu, { item_id, by, guest, userId, venue: venueOverride }) {
  const it = menu.get(String(item_id || ''));
  const per = Math.floor(Number(it && it.points)) || 0;
  if (!it || !(per > 0)) throw Object.assign(Error('這個品項目前不開放兌換，或已售完。'), { status: 400 });
  if (items.filter(l => !l.order_id).length >= 60) throw Object.assign(Error('本桌未結帳品項過多，請先結帳。'), { status: 400 });
  const line = {
    line: crypto.randomUUID().replace(/-/g, '').slice(0, 10), item_id: it.id, venue: it.venue, cat: it.cat, zh: it.zh, en: it.en, ja: it.ja || '', ko: it.ko || '',
    price: 0, regular_price: it.price, redeem_points: per, app_redeem: true, redeem_user: String(userId), qty: 1,
    by: cleanText(by, 20) || '會員', guest: String(guest), note: '點數兌換', order_id: null, added_at: new Date().toISOString(),
  };
  return { items: items.concat([line]), line };
}
/* 客人修改自己還沒送出的品項（KK 11/9）：數量、規格、備註、套餐內容；行號與排序不變，價格依菜單重算 */
function guestEditLine(items, menu, line, { guest, qty, note, combo, venue }) {
  const target = items.find(l => l.line === line);
  if (!target) throw Object.assign(Error('找不到這個品項。'), { status: 404 });
  if (target.order_id) throw Object.assign(Error('已付款品項不可修改。'), { status: 409 });
  if (target.placed_at || target.held_at) throw Object.assign(Error('已送出的品項請洽櫃檯。'), { status: 409 });
  if (target.guest !== String(guest || '')) throw Object.assign(Error('只能修改自己點的品項。'), { status: 403 });
  if (target.app_redeem || target.song || target.tip) throw Object.assign(Error('這個品項不能修改，請移除後重新加入。'), { status: 409 });
  const fresh = addLine([], menu, { item_id: target.item_id, qty, by: target.by, guest, note, combo, venue: venue || target.venue })[0];
  const next = { ...fresh, line: target.line, added_at: target.added_at, by: target.by };
  if (!fresh.parts) delete next.parts;
  return items.map(l => (l.line === line ? next : l));
}
function removeLine(items, line, guest) {
  const target = items.find(l => l.line === line);
  if (!target) throw Object.assign(Error('找不到這個品項。'), { status: 404 });
  if (target.order_id) throw Object.assign(Error('已付款品項不可移除。'), { status: 409 });
  if (target.placed_at || target.held_at) throw Object.assign(Error('已送出的品項請洽櫃檯。'), { status: 409 });
  if (target.guest !== guest) throw Object.assign(Error('只能移除自己點的品項。'), { status: 403 });
  return items.filter(l => l.line !== line);
}

/* ===== 桌邊送單：客人加進購物車後按「送出點餐」，品項立刻進出餐看板（未結帳），用餐完再到櫃檯結帳 =====
 * 行上三個時間戳：placed_at（送單）、served_at（出餐）、order_id（結帳）。沒有新表：看板用 ticketsOf 從場的 items 現算。 */
/* 送單：回 { items, ticket, lines }。客人端帶 guest＝只送自己點的（KK 11/9：每個人處理自己的點單，不替別人送出）；POS 不帶 guest 送整桌 */
function placeLines(items, now = new Date(), venues = null, guest = null, { skipDrafts = false } = {}) {
  // venues 給了就只送自己品牌的品項（共用座位混桌時，員工不會替別家送單）；skipDrafts＝統一點餐桌，客人還沒按送出（未確認）的不送
  const open = items.filter(l => !l.order_id && !l.placed_at && itemInVenues(l, venues) && (guest == null || l.guest === String(guest)) && !(skipDrafts && isDraft(l)));
  if (!open.length) throw Object.assign(Error('沒有待送出的品項。'), { status: 400 });
  const ticket = 'tk_' + crypto.randomUUID().replace(/-/g, '').slice(0, 10), at = new Date(now).toISOString();
  const set = new Set(open.map(l => l.line));
  const out = items.map(l => (set.has(l.line) ? { ...l, ticket, placed_at: at } : l));
  return { items: out, ticket, lines: out.filter(l => l.ticket === ticket) };
}
/* 活動統一點餐（KK 12/28）：桌開了 batch_hold，客人按「送出」只標 held_at（已確認、等統一送單），不進廚房；
   櫃檯按「出餐」（placeLines，不分來賓）才整批送出成同一張送單。已確認前仍可自己改、刪。 */
function holdLines(items, guest, now = new Date()) {
  const open = items.filter(l => !l.order_id && !l.placed_at && !l.held_at && l.guest === String(guest));
  if (!open.length) throw Object.assign(Error('沒有待送出的品項。'), { status: 400 });
  const at = new Date(now).toISOString(), set = new Set(open.map(l => l.line));
  return { items: items.map(l => (set.has(l.line) ? { ...l, held_at: at } : l)), lines: open.length };
}
/* 出餐（品項層級）：看板可一道一道出。lines 給了就只標那幾行 served_at（部分出餐）；沒給＝「整筆出餐」捷徑，整張送單一起標。
   沒有任何一行可標（都出過了、或行不在這張送單）回 404。 */
function serveTicket(items, ticket, now = new Date(), lines = null) {
  const at = new Date(now).toISOString();
  const pick = Array.isArray(lines) && lines.length ? new Set(lines.map(String)) : null;
  let hit = false;
  const out = items.map(l => { if (l.ticket === ticket && !l.served_at && (!pick || pick.has(l.line))) { hit = true; return { ...l, served_at: at }; } return l; });
  if (!hit) throw Object.assign(Error(pick ? '這些品項已經出餐，或不在這張送單裡。' : '找不到這張送單，或已經出餐。'), { status: 404 });
  return out;
}
/* 看板：這桌已送單、未結帳、還有品項沒出完的送單，依送單張次分組，形狀比照出餐單（id、table_no、items、amount、stations）但 status='placed'。
   已出的行一起回（served_at 有值）讓看板劃線；served＝已出幾行、partial＝部分出餐；全部出完的送單才從看板消失。 */
function ticketsOf(session) {
  const by = new Map();
  for (const l of session?.items || []) {
    if (!l.ticket || l.order_id || !l.placed_at) continue;
    if (!by.has(l.ticket)) by.set(l.ticket, { id: l.ticket, ticket: l.ticket, session_id: session.id, table_no: session.table_no, status: 'placed', placed_at: l.placed_at, items: [] });
    by.get(l.ticket).items.push(l);
  }
  return [...by.values()].filter(t => t.items.some(l => !l.served_at))
    .map(t => { const served = t.items.filter(l => l.served_at).length; return { ...t, served, partial: served > 0, amount: sum(t.items), stations: splitByStation(t) }; })
    .sort((a, b) => (a.placed_at < b.placed_at ? -1 : 1));
}
const lineTotal = l => l.price * l.qty;
const unpaid = items => items.filter(l => !l.order_id);
/* 客人手機購物車裡還沒按「送出點餐」的草稿（KK 11/21：結帳就是結已送的單）：
   不收、不擋手動清桌（清桌時丟棄）；結帳後自動清桌仍要整桌沒草稿（KK 11/22）。櫃檯加的、官網建立的、預收抵扣、已出（商店零售品）都不算草稿。 */
const isDraft = l => !!l && !l.order_id && !l.cancelled && !l.placed_at && !l.held_at && !l.served_at && !l.credit_of && l.by !== '櫃檯' && l.by !== '官網' && l.guest !== POS_GUEST;
const billable = items => unpaid(items || []).filter(l => !isDraft(l));
const sum = lines => lines.reduce((a, l) => a + lineTotal(l), 0);
/* 打賞（代收轉付）：不計營收、不開發票、不打折、不算點數；收款總額照算（錢櫃要對得起來） */
const tipSum = lines => (lines || []).filter(l => l && l.tip && !l.cancelled).reduce((a, l) => a + lineTotal(l), 0);
const orderTip = o => Number(o?.payer?.tip_amount) || tipSum(o?.items);

/* 選要付的行：未指定＝全桌未付；指定＝只付那些（可只付自己的） */
function selectLines(items, lines) {
  const open = unpaid(items);
  if (!Array.isArray(lines) || !lines.length) return open;
  const set = new Set(lines.map(String));
  const picked = open.filter(l => set.has(l.line));
  if (picked.length !== set.size) throw Object.assign(Error('部分品項已付款或已被移除，請重新整理。'), { status: 409 });
  return picked;
}

function payer(body) {
  const name = cleanText(body?.name, 40), phone = cleanText(body?.phone, 20), email = cleanText(body?.email, 120).toLowerCase();
  if (!name) throw Object.assign(Error('請填寫持卡人姓名。'), { status: 400 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Object.assign(Error('Email 格式不正確。'), { status: 400 });
  if (phone && !/^\+?[0-9-]{8,20}$/.test(phone)) throw Object.assign(Error('電話格式不正確。'), { status: 400 });
  return { name, phone, email };
}

/* TapPay Pay by Prime；status 0 才算成功。回 TapPay 原始回應（含 rec_trade_id）。 */
async function payByPrime(config, { prime, amount, orderNumber, details, cardholder }, fetcher = fetch) {
  if (typeof prime !== 'string' || !/^[A-Za-z0-9]{20,128}$/.test(prime)) throw Object.assign(Error('付款資料無效，請重新輸入卡號。'), { status: 400 });
  const res = await fetcher(TAPPAY_API[config.mode], {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': config.partnerKey },
    body: JSON.stringify({
      prime, partner_key: config.partnerKey, merchant_id: config.merchantId, amount, currency: 'TWD', details: details.slice(0, 100),
      order_number: orderNumber, remember: false,
      cardholder: { phone_number: cardholder.phone || '+886****0000', name: cardholder.name, email: cardholder.email || 'noreply@emoji.tw' },
    }),
    signal: AbortSignal.timeout(20000),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.status !== 0) throw Object.assign(Error('付款未成功：' + (out.msg || ('HTTP ' + res.status))), { status: 402, tappay: out });
  return out;
}

/* ===== 客人送出「結帳需求」：手機上選好要付的範圍（全部付款／各付各的／平均分攤）送給櫃檯，POS 桌號畫面列成按鈕，一點就把那幾項勾好 =====
   存在 table_sessions.pay_requests（JSON 陣列）；每個 guest 只留最新一筆（再送＝覆蓋）；品項結掉後自動從需求裡剔除，空了就整筆消失 */
const PAY_REQUEST_MAX = 20;
function addPayRequest(requests, items, body, now = Date.now()) {
  const guest = cleanText(body?.guest, 40);
  if (!guest) throw Object.assign(Error('缺少識別碼，請重新整理頁面。'), { status: 400 });
  const lines = selectLines(items, body?.lines);
  if (!lines.length) throw Object.assign(Error('沒有可結帳的品項。'), { status: 400 });
  if (lines.some(l => !l.placed_at)) throw Object.assign(Error('還有品項沒送出，請先「送出點餐」再結帳。'), { status: 409 });
  const name = cleanText(body?.name, 40) || '客人';
  // 三種範圍：all＝全部付款、mine＝各付各的（指定行）、split＝平均分攤（全桌未付 ÷ 人數，POS 分多次收）
  const scope = body?.scope === 'mine' ? 'mine' : body?.scope === 'split' ? 'split' : 'all';
  let people;
  if (scope === 'split') { people = Number(body?.people); if (!Number.isInteger(people) || people < 2 || people > 20) throw Object.assign(Error('分攤人數須為 2–20 人。'), { status: 400 }); }
  const kept = (Array.isArray(requests) ? requests : []).filter(r => r && r.guest !== guest).slice(-(PAY_REQUEST_MAX - 1));
  return kept.concat([{ id: 'pr_' + crypto.randomBytes(6).toString('hex'), guest, name, lines: lines.map(l => l.line), scope, ...(people ? { people } : {}), at: new Date(now).toISOString() }]);
}
/* 結帳／作廢後：需求裡已不在未付清單的行剔掉，沒剩任何行的需求整筆移除；POS 關掉的（dismiss）也從這裡拿掉 */
function prunePayRequests(requests, items) {
  const open = new Set(unpaid(items).map(l => l.line));
  return (Array.isArray(requests) ? requests : []).map(r => r && Array.isArray(r.lines) ? { ...r, lines: r.lines.filter(l => open.has(l)) } : null).filter(r => r && r.lines.length);
}
/* POS 顯示用：帶金額與品項數（金額照未付清單現價算，會員價／折扣由櫃檯結帳時再套） */
function payRequestsView(requests, items) {
  const byLine = new Map(unpaid(items).map(l => [l.line, l]));
  return prunePayRequests(requests, items).map(r => { const ls = r.lines.map(l => byLine.get(l)).filter(Boolean); const amount = sum(ls); const v = { id: r.id, name: r.name, scope: r.scope, at: r.at, lines: r.lines, count: ls.length, amount }; if (r.scope === 'split' && r.people) { v.people = r.people; v.each = Math.floor(amount / r.people); } return v; });
}
/* 每桌一場：沒有未付品項且所有出餐單都完成（或作廢）＝這桌結束，下一組客人掃碼開新場 */
function sessionFinished(items, orders) {
  return unpaid(items).length === 0 && orders.every(o => o.status === 'done' || o.status === 'void') && (items.length > 0 || orders.length > 0);
}

/* ===== 櫃檯結帳（POS）：現場人員在後台替這桌加菜、作廢、收款 ===== */
// ctbc＝中信行動刷卡（2026-10-29 起的信用卡）；card、taishin 是舊代碼，只為歷史單據顯示與更正保留，結帳畫面不再列出
// wallet＝會員錢包（現金點數，KK 12/10）：掃會員卡後折抵，1 點＝NT$1；不是店員經手的錢，日結另列、不開錢櫃、不進帳戶核對
const PAY_METHODS = { cash: '現金', card: '信用卡', linepay: 'LINE Pay', transfer: '轉帳', taishin: '信用卡', ctbc: '信用卡', other: '其他', tappay: '線上刷卡', stripe: 'Stripe 線上刷卡', wallet: '會員錢包' };
const POS_GUEST = 'posstaff00';   // 櫃檯加的品項共用這個 guest；客人端看得到但不能刪
/* extraCodes：言文字管理員自訂新增的收款帳戶代碼（Set 或陣列），見 lib/pos-payment-methods.js */
function payMethod(method, extraCodes) {
  const m = String(method || '');
  const extra = extraCodes instanceof Set ? extraCodes : new Set(Array.isArray(extraCodes) ? extraCodes : []);
  if (m === 'wallet' || m === 'tappay' || m === 'stripe' || (!PAY_METHODS[m] && !extra.has(m))) throw Object.assign(Error('請選擇付款方式：現金、信用卡、LINE Pay、轉帳、其他或已啟用的收款帳戶。'), { status: 400 });
  return m;
}
/* 這張單用會員錢包付了多少（整單錢包＝全額；混合付款＝錢包那一筆），server 依此扣 wallet_ledger、作廢時退回 */
function walletPaid(payer, amount) {
  const n = Math.max(0, Number(amount) || 0);
  if (!payer) return 0;
  if (payer.wallet_paid !== undefined) return Math.max(0, Number(payer.wallet_paid) || 0);
  if (payer.method === 'wallet') return n;
  if (Array.isArray(payer.payments)) return Math.min(n, payer.payments.filter(p => p.method === 'wallet').reduce((a, p) => a + Math.max(0, Number(p.amount) || 0), 0));
  return 0;
}
/* 櫃檯替客人加菜：與 QR 加菜同一套快照規則，by 固定顯示「櫃檯」。
 * 客製價格品項（it.custom_price）才會採信 body.price（店員現場輸入、已由 POS UI 驗證），
 * 其餘品項一律用菜單定價，不接受前端喊價。 */
function posAddLine(items, menu, { item_id, qty, note, price, combo, venue, device_name }) {
  const it = menu.get(String(item_id || ''));
  if (it && MenuLib.isStoreItem(it)) throw Object.assign(Error('商店商品只能在會員 App 線上購買，POS 不能代售。'), { status: 403 });
  let priceOverride;
  if (it && it.custom_price) {
    const p = Number(price);
    if (Number.isFinite(p) && p >= 0 && p <= 100000) priceOverride = Math.round(p);
    else throw Object.assign(Error('請輸入 0–100000 的金額。'), { status: 400 });
  }
  return addLine(items, menu, { item_id, qty, note, price: priceOverride, combo, venue, device_name, by: '櫃檯', guest: POS_GUEST });
}
/* 櫃檯作廢未付品項：不限誰點的，但要寫原因（進操作紀錄）；已付的走 voidOrder */
function voidLine(items, line, reason) {
  const target = items.find(l => l.line === line);
  if (!target) throw Object.assign(Error('找不到這個品項。'), { status: 404 });
  if (target.order_id) throw Object.assign(Error('已結帳品項請改用「作廢整張單」。'), { status: 409 });
  if (target.credit_of) throw Object.assign(Error('預收抵扣不能作廢；要取消請作廢那張「部分付款」的單。'), { status: 409 });
  if (!cleanText(reason, 80)) throw Object.assign(Error('請填寫作廢原因。'), { status: 400 });
  return items.filter(l => l.line !== line);
}
/* 聚落價（有效會籍的會員才適用，server 驗證）：結帳當下重算（有填 emo 用 emo，空白＝原價九折；低於原價才套）；品項已不在菜單則維持原價；贈送（price 0）的不動 */
function applyMemberPrice(lines, menuAll) {
  return lines.map(l => {
    const it = menuAll.get(l.item_id);
    const extra = it && !it.custom_price ? Math.max(0, l.price - it.price) : 0;   // 自訂選項加價不打折，會員價只套在品項本價
    const mp = it && it.cat !== 'COMBO' && !MenuLib.isRetail(it) ? MenuLib.memberPrice(it, l.price - extra) + extra : 0;   // 套餐本身已是優惠價、商店零售品照標價，不套聚落價
    return it && mp > 0 && mp < l.price ? { ...l, price: mp, regular_price: l.price } : l;
  });
}
/* 點數兌換：選定的行改成 0 元（原價留在 regular_price、記 redeem_points）；每份點數取菜單 points（伺服器值，不信前端），
 * 沒開放兌換（points=0）的品項直接 400。點數餘額與身分由 server 在同一交易檢查。贈送行不重複兌換。回 { lines, points } */
function redeemLines(lines, ids, menuAll) {
  const want = new Set((Array.isArray(ids) ? ids : []).map(String));
  if (!want.size) return { lines, points: 0 };
  let points = 0, hit = 0;
  const out = lines.map(l => {
    if (!(want.has(l.line) || (l.part_of && want.has(l.part_of)))) return l;
    hit++;
    if (l.comp_reason || l.app_redeem) return l;   // 贈送、App 已兌換（點數已扣）的行不重複兌換
    const it = menuAll.get(l.item_id), per = Math.floor(Number(it && it.points)) || 0;
    if (!(per > 0)) throw Object.assign(Error(`「${l.zh}」不開放點數兌換。`), { status: 400 });
    const pts = per * l.qty;
    points += pts;
    return { ...l, regular_price: l.regular_price ?? l.price, price: 0, redeem_points: pts };
  });
  if (!hit) throw Object.assign(Error('要兌換的品項不在這次結帳裡。'), { status: 400 });
  return { lines: out, points };
}
/* 櫃檯改未結帳品項：改數量（1–20）、贈送／取消贈送（贈送＝單價 0，原價留在 regular_price，作廢整單時會還原）、改備註（任何品項都能補／改特別需求）；要原因 */
function editLine(items, line, { qty, free, reason, note, item } = {}) {
  const t = items.find(l => l.line === line);
  if (!t) throw Object.assign(Error('找不到這個品項。'), { status: 404 });
  if (t.order_id) throw Object.assign(Error('已結帳品項不能修改，請改用「作廢整張單」。'), { status: 409 });
  if (t.credit_of) throw Object.assign(Error('預收抵扣不能修改；要取消請作廢那張「部分付款」的單。'), { status: 409 });
  const out = { ...t };
  if (note !== undefined) out.note = cleanText(note, 160);
  // 櫃檯改規格：自訂選項加價跟著換（贈送／兌換的 0 元行不動）
  if (note !== undefined && item && t.price > 0 && !t.comp_reason && !t.redeem_points && !t.app_redeem) out.price = Math.max(0, t.price - MenuLib.optionAdd(item, t.note) + MenuLib.optionAdd(item, out.note));
  if (qty !== undefined) {
    const n = Number(qty);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw Object.assign(Error('數量須為 1–20。'), { status: 400 });
    out.qty = n;
  }
  if (free !== undefined) {
    if (free === true) {
      const r = cleanText(reason, 80);
      if (!r) throw Object.assign(Error('請填寫贈送原因。'), { status: 400 });
      out.regular_price = t.regular_price ?? t.price; out.price = 0; out.comp_reason = r;
    } else {
      out.price = t.regular_price ?? t.price; delete out.regular_price; delete out.comp_reason;
    }
  }
  return items.map(l => (l === t ? out : l));
}
/* 整單折扣：percent（1–100％，四捨五入）或 amount（固定金額，不得超過小計）；要原因（進日結與操作紀錄）。沒帶＝不折 */
function discountOf(body, subtotal) {
  const d = body?.discount;
  if (!d || typeof d !== 'object' || !d.type) return null;
  const type = String(d.type), value = Number(d.value), reason = cleanText(d.reason, 40);
  if (!['percent', 'amount'].includes(type)) throw Object.assign(Error('折扣類型無效。'), { status: 400 });
  if (!Number.isInteger(value) || value < 1) throw Object.assign(Error(type === 'percent' ? '折扣％須為 1–100 的整數。' : '折抵金額須為正整數。'), { status: 400 });
  if (type === 'percent' && value > 100) throw Object.assign(Error('折扣％須為 1–100 的整數。'), { status: 400 });
  const amount = type === 'percent' ? Math.round(subtotal * value / 100) : value;
  if (amount > subtotal) throw Object.assign(Error('折抵金額不可超過小計。'), { status: 400 });
  if (!reason) throw Object.assign(Error('請填寫折扣原因。'), { status: 400 });
  const tag = d.tag ? cleanText(d.tag, 20) : '';   // 會員身分折扣（server 依標籤帶入，lib/member-tags.js）
  return tag ? { type, value, amount, reason, tag } : { type, value, amount, reason };
}
/* 現金實收：只在現金時記；要 ≥ 應收，回找零 */
function cashReceived(method, received, amount) {
  if (method !== 'cash' || received === undefined || received === null || received === '') return null;
  const n = Number(received);
  if (!Number.isInteger(n) || n < amount || n > 10000000) throw Object.assign(Error('實收金額須為整數且不少於應收金額。'), { status: 400 });
  return { received: n, change: n - amount };
}
/* 部分結帳：quantities = { 品項行號: 這次要結的份數 }，小於該行數量就只結那幾份（拆出一行 part_of 原行，剩下的留在桌上）；
   沒帶＝整行結。份數須為 1..qty 的整數；拆出來的行用新的 line 編號，原行由 server 扣掉份數。 */
function partialQty(lines, quantities) {
  if (!quantities || typeof quantities !== 'object') return lines;
  return lines.map(l => {
    if (!(l.line in quantities)) return l;
    const n = Number(quantities[l.line]);
    if (!Number.isInteger(n) || n < 1 || n > l.qty) throw Object.assign(Error('部分結帳的份數須為 1 到該品項數量的整數。'), { status: 400 });
    if (n === l.qty) return l;
    return { ...l, line: crypto.randomUUID().replace(/-/g, '').slice(0, 10), qty: n, part_of: l.line };
  });
}
/* 櫃檯收款：選行（可分帳）→ 可套會員價 → 整單折扣 → 回 { lines, subtotal, discount, amount, payer }；寫 DB 由 server 做 */
/* 混合付款：payments = [{ method, amount }]，每筆為已啟用的付款方式與正整數金額，合計須等於應收；只有一筆就視同單一付款方式 */
function splitPayments(list, amount, extraMethodCodes) {
  if (!Array.isArray(list) || !list.length) return null;
  if (list.length > 6) throw Object.assign(Error('混合付款最多 6 筆。'), { status: 400 });
  const out = list.map(p => {
    const n = Number(p?.amount);
    if (!Number.isInteger(n) || n < 1) throw Object.assign(Error('混合付款每筆金額須為正整數。'), { status: 400 });
    return { method: payMethod(p?.method, extraMethodCodes), amount: n };
  });
  const total = out.reduce((a, p) => a + p.amount, 0);
  if (total !== amount) throw Object.assign(Error(`混合付款合計 NT$${total.toLocaleString('zh-TW')} 與應收 NT$${amount.toLocaleString('zh-TW')} 不符。`), { status: 400 });
  return out;
}
/* 這張單實際用現金付了多少（整單現金＝全額；混合付款＝現金那幾筆的合計，不超過單上金額） */
function cashPaid(payer, amount) {
  const n = Math.max(0, Number(amount) || 0);
  if (!payer) return 0;
  if (Array.isArray(payer.payments)) return Math.min(n, payer.payments.filter(p => p.method === 'cash').reduce((a, p) => a + Math.max(0, Number(p.amount) || 0), 0));
  if (payer.method === 'cash') return Math.max(0, n - walletPaid(payer, n));
  return 0;
}
/* 先收部分金額（客人先付 500，餘額留桌上之後再收）：不綁品項，另開一張「部分付款」單，並在桌上留一行負數「已預收」抵扣（credit_of＝那張單），
   下次結帳自然扣掉；要取消預收就作廢那張單（server 會把抵扣行拿掉）。金額須為正整數且小於這桌目前未結金額（付清請直接收款） */
function prepayLines(items, body, now = Date.now()) {
  const n = Number(body?.prepay);
  const open = unpaid(items);
  const due = sum(open);
  if (!Number.isInteger(n) || n < 1) throw Object.assign(Error('預收金額須為正整數。'), { status: 400 });
  if (n >= due) throw Object.assign(Error(`預收金額須小於這桌未結金額 NT$${due.toLocaleString('zh-TW')}；要付清請直接收款。`), { status: 400 });
  const venue = (open.find(l => l.venue) || {}).venue || '';
  const id = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);
  const at = new Date(now).toISOString();
  // 平均分攤（split:{people,index}）：同一套預收機制，只是品名寫成「平均分攤 第 k／N 人」，收據與查單一眼看出
  const sp = body?.split && Number.isInteger(Number(body.split.people)) && Number.isInteger(Number(body.split.index)) ? { people: Math.min(20, Math.max(2, Number(body.split.people))), index: Math.max(1, Number(body.split.index)) } : null;
  const zh = sp ? `平均分攤 第 ${sp.index}／${sp.people} 人` : '部分付款', en = sp ? `Split ${sp.index}/${sp.people}` : 'Partial payment';
  const line = { line: id(), item_id: '', venue, cat: '', zh, en, price: n, qty: 1, by: '櫃檯', guest: POS_GUEST, prepay: true, placed_at: at, served_at: at };
  const credit = { line: id(), item_id: '', venue, cat: '', zh: '已預收', en: 'Prepaid', price: -n, qty: 1, by: '櫃檯', guest: POS_GUEST, credit_of: '', added_at: at, placed_at: at, served_at: at };
  return { lines: [line], credit, split: sp };
}
/* 三點水服務費（計算在 MenuLib.serviceCharge，POS 畫面共用同一套）；這裡加「客訴免收」：要原因、記原本該收多少，進日結 */
function serviceChargeOf(lines, { table, discount = 0, waive = null, now = Date.now() } = {}) {
  const sc = MenuLib.serviceCharge(lines, { takeout: isTakeout(table), discount, now });
  if (!sc) return null;
  if (waive) {
    const reason = cleanText(typeof waive === 'object' ? waive.reason : waive, 40);
    if (!reason) throw Object.assign(Error('免收服務費請填原因（例如客訴）。'), { status: 400 });
    return { rate: sc.rate, base: sc.base, amount: 0, would: sc.amount, waived: true, reason };
  }
  return sc;
}
function posCheckout(items, body, menuAll, extraMethodCodes, { table = '', now = Date.now(), sentOnly = false } = {}) {   // sentOnly：櫃檯結帳／LINE Pay 收款路由一律帶 true（KK 11/22，只收已送出的；草稿不計費、被指定時 409）
  if ((items || []).some(l => l && l.cat === 'SHOP' && !l.order_id && !l.cancelled)) throw Object.assign(Error('這桌有商店商品，商店商品只能在會員 App 線上付款，請先移除。'), { status: 403 });
  const mixed = Array.isArray(body?.payments) && body.payments.length > 1;
  const requestedMethod = Array.isArray(body?.payments) && body.payments.length === 1 ? body.payments[0]?.method : body?.method;
  /* 結帳只收已送出的（KK 11/22）：客人手機裡還沒送出的草稿不收、也不能被指定收（否則可繞過送單驗證，例如每日供應時段停售）；預收的未結金額同樣不含草稿 */
  const draftPicked = sentOnly && Array.isArray(body?.lines) ? (items || []).filter(l => isDraft(l) && body.lines.map(String).includes(l.line)) : [];
  if (draftPicked.length) throw Object.assign(Error('客人還沒送出的品項不能結帳：' + draftPicked.map(l => l.zh).join('、') + '。請客人先送出點餐（或由櫃檯代點）。'), { status: 409 });
  const sendable = sentOnly ? billable(items || []) : (items || []);
  const prepay = body?.prepay !== undefined && body?.prepay !== null && body?.prepay !== '' ? prepayLines(sendable, body) : null;
  if (prepay && Number(body?.wallet_amount || 0) !== 0) throw Object.assign(Error('預收（部分付款／平均分攤前幾人）不能用會員錢包，請在最後結帳時折抵。'), { status: 400 });
  let lines = prepay ? prepay.lines : selectLines(sendable, body?.lines);
  if (!lines.length) throw Object.assign(Error('沒有可結帳的品項。'), { status: 400 });
  if (!prepay) lines = partialQty(lines, body?.quantities);
  const member = !prepay && body?.member === true;
  if (member) lines = applyMemberPrice(lines, menuAll);
  const redeemed = prepay ? { lines, points: 0 } : redeemLines(lines, body?.redeem_lines, menuAll);
  lines = redeemed.lines;
  const subtotal = sum(lines);
  const tipAmount = prepay ? 0 : tipSum(lines);
  const discount = prepay ? null : discountOf(body, subtotal - tipAmount);
  // 服務費：預收（平均分攤前幾人）不另算，金額由前端已含服務費的分攤數字決定；最後一次結帳依全部品項計
  const service = prepay ? null : serviceChargeOf(lines, { table, discount: discount ? discount.amount : 0, waive: body?.service_waive || null, now });
  const amount = subtotal - (discount ? discount.amount : 0) + (service ? service.amount : 0);
  if (amount < 0) throw Object.assign(Error('已預收的金額超過這次要結的品項，請先把其他品項一起結，或作廢預收單。'), { status: 400 });
  const deduction = body?.wallet_amount == null || body.wallet_amount === '' ? 0 : Number(body.wallet_amount);
  if (!Number.isSafeInteger(deduction) || deduction < 0 || deduction > amount) throw Object.assign(Error('錢包折抵金額須為不超過應付總額的非負整數。'), { status: 400 });
  const due = amount - deduction;
  if (!due && deduction > 0 && (body?.method || (Array.isArray(body?.payments) && body.payments.length))) throw Object.assign(Error('全額折抵無須選擇付款方式。'), { status: 400 });
  const method = due === 0 && !requestedMethod && !mixed ? 'none' : mixed ? 'mixed' : payMethod(requestedMethod, extraMethodCodes);
  if (deduction && Array.isArray(body?.payments) && body.payments.length === 1 && Number(body.payments[0].amount) !== due) throw Object.assign(Error('付款金額與折抵後應收不符。'), { status: 400 });
  const payments = mixed ? splitPayments(body.payments, due, extraMethodCodes) : null;
  // 現金實收／找零只對現金的部分算：整單現金＝應收全額，混合付款＝現金那幾筆合計
  const cashPart = payments ? payments.filter(p => p.method === 'cash').reduce((a, p) => a + p.amount, 0) : method === 'cash' ? due : 0;
  const cash = cashPart > 0 ? cashReceived('cash', body?.received, cashPart) : null;
  const who = { name: cleanText(body?.name, 40) || '現場', method, member, staff: cleanText(body?.staff, 120), note: cleanText(body?.note, 80) };
  if (payments) who.payments = payments;
  if (deduction) { who.wallet_paid = deduction; if (!payments && due) who.payments = [{ method, amount: due }]; }
  if (prepay) { who.prepay = true; if (prepay.split) who.split = prepay.split; }
  // 操作人員（4 位數識別碼認人，疊在品牌帳號之上）：server 先驗過 id 才會給，這裡只負責塞進 payer
  if (body?.operator?.id) { who.operator_id = cleanText(body.operator.id, 32); who.operator_name = cleanText(body.operator.name, 40); }
  if (discount) who.discount = discount;
  if (service) who.service_charge = service;
  if (redeemed.points) who.yan_redeem_points = redeemed.points;
  if (tipAmount) who.tip_amount = tipAmount;   // 打賞代收：amount 含打賞（實收），營收／發票／點數另扣掉
  if (cash) { who.received = cash.received; who.change = cash.change; }
  const source = prepay ? '' : sourceOf(body?.source);
  if (source) who.source = source;
  return { lines, subtotal, discount, service, amount, tip: tipAmount, revenue: amount - tipAmount, payer: who, credit: prepay ? prepay.credit : null };
}
/* 結帳後更新桌上品項：整行結的標 order_id 與結帳單價；部分結帳的原行扣掉份數留在桌上，已結那幾份以新行（part_of）附在後面標 order_id */
function settleItems(items, paidLines, orderId, credit = null) {
  if (credit) return items.concat([{ ...credit, credit_of: orderId }]);
  const byLine = new Map(paidLines.map(l => [l.line, l]));
  const splits = paidLines.filter(l => l.part_of);
  const out = items.map(l => {
    const split = splits.find(x => x.part_of === l.line);
    if (split) return { ...l, qty: l.qty - split.qty };
    const paid = byLine.get(l.line);
    return paid ? { ...l, order_id: orderId, price: paid.price, ...(paid.ticket && !l.ticket ? { ticket: paid.ticket, placed_at: paid.placed_at } : {}) } : l;   // 櫃檯結帳補送單的 ticket 帶回桌上
  });
  return out.concat(splits.map(l => ({ ...l, order_id: orderId })));
}
/* 換桌／併桌：來源桌的未結帳品項接到目標桌後面（併桌）；已結帳的單由 server 改 session_id／桌號 */
function mergeItems(targetItems, sourceItems) {
  return (targetItems || []).concat(sourceItems || []);
}
/* 以付款時間及品牌確認唯一原帳本；缺資料或帳本重疊一律不可作廢。 */
function voidLedgerVenue(order) {
  const items = (Array.isArray(order?.items) ? order.items : []).filter(l => !l?.credit_of && !l?.cancelled);
  if (!items.length || items.some(l => typeof l?.venue !== 'string' || !l.venue.trim())) return null;
  const venues = [...new Set(items.map(l => l.venue))];
  const reportVenue=(Array.isArray(order?.items)?order.items:[]).find(l=>l&&l.venue)?.venue;
  return venues.length === 1 && reportVenue === venues[0] ? venues[0] : null;
}
/* 作廢資格（KK 12/19「還沒關帳之前都要可以作廢」）：只看原訂單所屬品牌帳本是否仍開著，不看營業日、不分付款方式；
   線上付款照舊由路由先退款、成功才作廢。`display` 參數保留給前端相容，目前與後端判斷相同。 */
function voidLedgerEligible(order, registers, { display = false } = {}) {   // eslint-disable-line no-unused-vars
  const venue = voidLedgerVenue(order);
  if (!venue) return false;
  const venues = [venue];
  const t = order?.paid_at ? new Date(order.paid_at).getTime() : NaN;
  if (venues.length !== 1 || !Number.isFinite(t)) return false;
  const matches = (registers || []).filter(r => r.venue === venues[0] && Number.isFinite(new Date(r.opened_at).getTime()) && new Date(r.opened_at).getTime() <= t && (!r.closed_at || t < new Date(r.closed_at).getTime()));
  return matches.length === 1 && !matches[0].closed_at && order.status !== 'void' && !order.payer?.linepay_payment;
}
/* 作廢資格由路由在鎖定原帳本後確認；其餘退款規則不變。 */
function voidOrder(order, reason, now = Date.now()) {
  if (!order) throw Object.assign(Error('找不到這筆出餐單。'), { status: 404 });
  if (order.payer?.linepay_payment) throw Object.assign(Error('LINE Pay API 實收訂單請先由管理員辦理退款與對帳，不可直接作廢或取消品項。'), { status: 409 });
  if (order.status === 'void') throw Object.assign(Error('這張單已作廢。'), { status: 409 });
  // 線上刷卡（TapPay／Stripe）不再擋：作廢路由先自動全額退款，成功才作廢（KK 11/17，lib/online-refund.js）
  const r = cleanText(reason, 80);
  if (!r) throw Object.assign(Error('請填寫作廢原因。'), { status: 400 });
  return r;
}
/* 更正已結帳單的付款方式（現場點錯）：整張改成單一付款方式；作廢單／線上刷卡不可改，限當個營業日（跨日要動日結報表，交言文字管理員）。
   現金→其他：清掉實收／找零；其他→現金：視為剛好收足額。每次更正留一筆 method_changes，日結與稽核可追。 */
function changePayMethod(order, method, { extraCodes, by = '', operator = null, now = Date.now(), editable } = {}) {
  if (!order) throw Object.assign(Error('找不到這筆出餐單。'), { status: 404 });
  if (order.status === 'void') throw Object.assign(Error('這張單已作廢，不能改付款方式。'), { status: 409 });
  if ((order.tappay && order.tappay.rec_trade_id) || order.payer?.stripe_session || order.payer?.payment_intent) throw Object.assign(Error('線上刷卡的單不能改付款方式。'), { status: 409 });
  if (order.payer?.prepay) throw Object.assign(Error('部分付款（預收）單不能改付款方式，請作廢後重收。'), { status: 409 });
  /* 營業日依開帳日（KK 12/19）：路由傳 editable＝原帳本還開著；沒傳（單元測試）才退回 03:00 同營業日 */
  if (!(editable ?? MenuLib.businessDay(order.paid_at) === MenuLib.businessDay(now))) throw Object.assign(Error('原帳本已關帳，不能更正付款方式；請聯絡言文字管理員調整報表。'), { status: 409 });
  /* 線上刷卡（KK 11/18）：客人實際在 Stripe 刷卡、櫃檯卻登記成別的，可補登為 stripe（stripe_manual 標記，沒有 Stripe 付款編號，作廢時不會自動退款） */
  const m = method === 'stripe' ? 'stripe' : payMethod(method, extraCodes);
  const prev = order.payer || {};
  // 會員錢包已在結帳時實扣帳本，不能事後改成／改掉錢包（要改請作廢重收，作廢會自動退回錢包）
  if (m === 'wallet' || walletPaid(prev, order.amount) > 0) throw Object.assign(Error('會員錢包付款不能用更正付款方式處理；請作廢這張單重收，作廢會自動退回錢包。'), { status: 409 });
  const from = Array.isArray(prev.payments) && prev.payments.length ? prev.payments : [{ method: prev.method || 'cash', amount: Number(order.amount) || 0 }];
  if (from.length === 1 && from[0].method === m) throw Object.assign(Error('付款方式沒有變更。'), { status: 400 });
  const { payments, received, change, stripe_manual, ...rest } = prev;
  const next = { ...rest, method: m };
  if (m === 'stripe') next.stripe_manual = true;
  if (m === 'cash') { next.received = Number(order.amount) || 0; next.change = 0; }
  next.method_changes = [...(Array.isArray(prev.method_changes) ? prev.method_changes : []), { from, to: m, at: new Date(now).toISOString(), by: cleanText(by, 120), operator: operator ? cleanText(operator.name || operator.id, 40) : '' }].slice(-10);
  return next;
}
/* 查單補入會員（KK 11/5）：結帳時忘了帶會員，事後在查單把會員綁到這張單並補累點。
   只綁一次（已有會員回 409）；作廢、部分付款（預收）不行；結帳 7 天內才能補，避免舊單被拿來灌點。不動金額、品項、發票、會員價。 */
const MEMBER_ATTACH_DAYS = 7;
function attachMemberCheck(order, now = Date.now()) {
  if (!order) throw Object.assign(Error('找不到這筆出餐單。'), { status: 404 });
  if (order.status === 'void') throw Object.assign(Error('這張單已作廢，不能入會員。'), { status: 409 });
  if (order.payer?.prepay) throw Object.assign(Error('部分付款（預收）單不累點，請在最後結帳那張單入會員。'), { status: 409 });
  if (order.user_id || order.payer?.member_id) throw Object.assign(Error('這張單已經有會員了。'), { status: 409 });
  if (now - new Date(order.paid_at).getTime() > MEMBER_ATTACH_DAYS * 86400e3) throw Object.assign(Error(`只能補登 ${MEMBER_ATTACH_DAYS} 天內的單。`), { status: 409 });
  return true;
}
/* 取消已結帳單裡的單一品項（做不出來／客人退菜），不必作廢整張單：
   比照贈送把單價歸零、原價留底（regular_price），從整張單金額扣除這項小計；要原因、限當個營業日，
   已開立發票的單無法只動一項（金額對不起來），只能整張作廢；線上刷卡由路由自動部分退款。最後一項未取消的不能再取消，請改走作廢整張單。 */
function voidOrderLine(order, line, reason, now = Date.now(), { editable } = {}) {
  if (!order) throw Object.assign(Error('找不到這筆出餐單。'), { status: 404 });
  if (order.payer?.linepay_payment) throw Object.assign(Error('LINE Pay API 實收訂單請先由管理員辦理退款與對帳，不可直接作廢或取消品項。'), { status: 409 });
  if (order.status === 'void') throw Object.assign(Error('這張單已作廢。'), { status: 409 });
  // 線上刷卡取消品項：路由自動部分退款（KK 11/17）
  if (order.invoice?.status === 'issued') throw Object.assign(Error('已開立發票的單無法只取消一項，請作廢整張單後重開。'), { status: 409 });
  if (!(editable ?? MenuLib.businessDay(order.paid_at) === MenuLib.businessDay(now))) throw Object.assign(Error('原帳本已關帳，不能取消品項；請聯絡言文字管理員調整報表。'), { status: 409 });
  const items = order.items || [];
  const target = items.find(l => l.line === line);
  if (!target) throw Object.assign(Error('找不到這個品項。'), { status: 404 });
  if (target.cancelled) throw Object.assign(Error('這個品項已取消。'), { status: 409 });
  if (items.filter(l => !l.cancelled).length <= 1) throw Object.assign(Error('這是這張單最後一項，請改用「作廢整張單」。'), { status: 409 });
  const r = cleanText(reason, 80);
  if (!r) throw Object.assign(Error('請填寫取消原因。'), { status: 400 });
  const nextItems = items.map(l => l !== target ? l : { ...l, regular_price: l.regular_price ?? l.price, price: 0, cancelled: true, cancel_reason: r, cancelled_at: new Date(now).toISOString() });
  // 有收服務費的單：依剩下的品項重算服務費（同一個基準、同樣扣掉整單折扣），差額一起退
  const sc = order.payer?.service_charge;
  let service = null, refund = lineTotal(target);
  if (sc && !sc.waived && Number(sc.amount) > 0) {
    const live = nextItems.filter(l => !l.cancelled);
    const next = MenuLib.serviceCharge(live, { discount: Number(order.payer?.discount?.amount) || 0, force: true });
    service = next ? { ...sc, base: next.base, amount: next.amount } : { ...sc, base: 0, amount: 0 };
    refund += Number(sc.amount) - service.amount;
  }
  return { items: nextItems, amount: Math.max(0, Math.round((Number(order.amount) || 0) - refund)), reason: r, refund, service };
}

/* ===== 出餐看板輔助 ===== */
function elapsedMin(since, now = Date.now()) {
  const t = +new Date(since);
  return t ? Math.max(0, Math.floor((now - t) / 60000)) : 0;
}
/* 分站：同一張單拆成吧台（飲品酒水甜點）與廚房（餐點）兩份；空的站不列 */
function splitByStation(order) {
  const out = { bar: [], kitchen: [] };
  for (const l of order?.items || []) if (!l.prepay && !l.credit_of && !l.song && !l.tip && !MenuLib.isRetail(l)) out[MenuLib.stationOf(l)].push(l); // 預收／抵扣／點歌／打賞／商店零售品不是餐點，不上出餐單
  return out;
}
/* 桌況：empty（剛開桌還沒點）、open（有未付）、ordered（已送單待出餐）、preparing／ready（有出餐單未取）、idle（都處理完，等清桌或自動結束） */
function tableStatus(session, orders) {
  const items = session?.items || [];
  const open = unpaid(items);
  const live = (orders || []).filter(o => o.session_id === session.id && (o.status === 'paid' || o.status === 'ready'));
  if (live.some(o => o.status === 'ready')) return 'ready';
  if (live.length) return 'preparing';
  if (open.some(l => l.placed_at && !l.served_at)) return 'ordered';
  return open.length ? 'open' : items.length ? 'idle' : 'empty';
}

/* 混合付款含錢包的取消品項：錢包優先退，餘額依原付款來源分攤；累計退款不得超過各來源實收。 */
function allocateWalletRefund(payer, refund) {
  const paid = Array.isArray(payer?.payments) && payer.payments.length ? payer.payments : payer?.method === 'wallet' ? [{ method: 'wallet', amount: payer.wallet_paid || 0 }] : [];
  const source = {}, used = { ...(payer?.payment_refunds || {}) };
  if (payer?.wallet_paid !== undefined && payer?.method !== 'wallet' && !paid.some(p => p.method === 'wallet')) source.wallet = Number(payer.wallet_paid) || 0;
  for (const p of paid) source[p.method] = (source[p.method] || 0) + (Number(p.amount) || 0);
  let left = Math.max(0, Number(refund) || 0);
  const wallet = Math.min(left, Math.max(0, (source.wallet || 0) - (used.wallet || 0)));
  if (wallet) { used.wallet = (used.wallet || 0) + wallet; left -= wallet; }
  for (const method of Object.keys(source).filter(m => m !== 'wallet')) {
    const n = Math.min(left, Math.max(0, source[method] - (used[method] || 0)));
    if (n) { used[method] = (used[method] || 0) + n; left -= n; }
  }
  if (left) throw Object.assign(Error('退款金額超過付款來源的可退餘額。'), { status: 409 });
  return { wallet, by_method: used };
}
/* ===== 日結：依營業日彙總（作廢的單另列、不計營收） ===== */
function salesSummary(orders, { venues = null, now, names = {} } = {}) {
  const rows = (orders || []).filter(o => orderOwnedByVenues(o, venues));
  const byMethod = {}, byHour = {}, items = new Map();
  let amount = 0, count = 0, voided = 0, voidAmount = 0, serviceAmount = 0, serviceWaived = 0, discountAmount = 0, discountCount = 0, compCount = 0, redeemPoints = 0, redeemCount = 0, redeemValue = 0, tipAmount = 0, tipCount = 0, collected = 0;
  for (const o of rows) {
    if (o.status === 'void') { voided++; voidAmount += Number(o.amount) || 0; continue; }
    const method = o.payer?.method || (o.tappay?.rec_trade_id ? 'tappay' : 'cash');
    const n = Number(o.amount) || 0, tipN = orderTip(o);
    amount += n - tipN; collected += n; count++;
    if (o.payer?.wallet_paid !== undefined && o.payer?.method !== 'wallet' && !(o.payer?.payments || []).some(p => p.method === 'wallet')) {
      byMethod.wallet = (byMethod.wallet || 0) + (Number(o.payer.wallet_paid) || 0);
      for (const p of o.payer.payments || []) byMethod[p.method] = (byMethod[p.method] || 0) + (Number(p.amount) || 0);
      for (const [m, value] of Object.entries(o.payer.payment_refunds || {})) byMethod[m] = (byMethod[m] || 0) - (Number(value) || 0);
    } else if (Array.isArray(o.payer?.payments) && o.payer.payments.length) {
      for (const p of o.payer.payments) byMethod[p.method] = (byMethod[p.method] || 0) + (Number(p.amount) || 0);
      for (const [m, amount] of Object.entries(o.payer?.payment_refunds || {})) byMethod[m] = (byMethod[m] || 0) - (Number(amount) || 0);
    } else byMethod[method] = (byMethod[method] || 0) + n;
    const disc = Number(o.payer?.discount?.amount) || 0;
    if (disc > 0) { discountAmount += disc; discountCount++; }
    const sc = o.payer?.service_charge;
    if (sc) { serviceAmount += Number(sc.amount) || 0; if (sc.waived) serviceWaived++; }
    compCount += (o.items || []).filter(l => l.comp_reason && !l.cancelled).length;
    const rl = (o.items || []).filter(l => l.redeem_points > 0 && !l.cancelled);
    if (rl.length) { redeemCount++; for (const l of rl) { redeemPoints += Number(l.redeem_points) || 0; redeemValue += (Number(l.regular_price) || 0) * (Number(l.qty) || 1); } }
    const h = taipeiHour(o.opened_at || o.paid_at);   // 時段看開桌時間（後結帳，KK 11/15）；沒對到桌次才退回結帳時間
    byHour[h] = (byHour[h] || 0) + n - tipN;
    for (const l of o.items || []) {
      if (!l.cancelled && l.tip) { tipAmount += lineTotal(l); tipCount++; continue; } // 打賞：代收給表演者，另列、不進熱銷
      if (l.cancelled || l.prepay || l.credit_of) continue; // 取消的品項沒出餐、預收／抵扣不是品項，不列入熱銷統計
      const key = l.item_id || l.zh;
      const prev = items.get(key) || { zh: l.zh, venue: l.venue || '', qty: 0, amount: 0 };
      if (names[key]) prev.zh = names[key];
      prev.qty += l.qty; prev.amount += lineTotal(l);
      items.set(key, prev);
    }
  }
  return { day: MenuLib.businessDay(now), orders: count, amount, collected, by_method: byMethod, by_hour: byHour, voided, void_amount: voidAmount, service_amount: serviceAmount, service_waived: serviceWaived, discount_amount: discountAmount, discount_count: discountCount, comp_count: compCount, redeem_points: redeemPoints, redeem_count: redeemCount, redeem_value: redeemValue, tip_amount: tipAmount, tip_count: tipCount, items: [...items.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount) };
}
/* 銷量／客群分析：跨營業日區間彙總（POS「銷量」「客群」分頁）。orders 已是區間內、未作廢的單；
   firstPaid = { member_id: 最早一單 ISO }（全期間，算「新客」＝第一單落在這個區間）。
   會員單＝結帳時有帶會員（payer.member_id）或套了聚落價（payer.member）；桌邊 QR 單＝有任何一行不是櫃檯加的（guest ≠ POS_GUEST）。
   星期以營業日算（凌晨的單歸前一天）。 */
function analyticsRange(query = {}, now = Date.now(), today = null) {
  const add = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
  const valid = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day + 'T12:00:00Z')) && add(day, 0) === day;
  const to = query.to === undefined ? (today || MenuLib.businessDay(now)) : String(query.to);
  if (!valid(to)) throw Object.assign(Error('日期格式不正確。'), { status: 400 });
  let from = query.from === undefined ? add(to, -6) : String(query.from);
  if (!valid(from) || from > to) throw Object.assign(Error('日期區間不正確。'), { status: 400 });
  if (from < add(to, -92)) from = add(to, -92);
  return { from, to, start: new Date(from + 'T03:00:00+08:00'), end: new Date(add(to, 1) + 'T03:00:00+08:00') };
}
function analyticsSummary(orders, { venues = null, from, to, firstPaid = {}, names = {} } = {}) {
  const dayOf = o => o.ledger_day || MenuLib.businessDay(o.paid_at);   // 營業日依開帳日（路由帶 ledger_day，KK 12/19）
  const rows = (orders || []).filter(o => o.status !== 'void' && orderOwnedByVenues(o, venues) && (!from || dayOf(o) >= from) && (!to || dayOf(o) <= to));
  const items = new Map(), cats = new Map(), byHour = {}, byWeekday = {}, byDay = {}, byMethod = {}, members = new Map(), sources = {};
  const seg = () => ({ orders: 0, amount: 0 });
  const bump = (s, n) => { s.orders++; s.amount += n; };
  const segs = { member: seg(), guest: seg(), takeout: seg(), dinein: seg(), qr: seg(), counter: seg() };
  let amount = 0, qty = 0;
  const fromIso = from ? new Date(from + 'T03:00:00+08:00').toISOString() : '';
  for (const o of rows) {
    const n = (Number(o.amount) || 0) - orderTip(o); amount += n;   // 營收不含打賞（代收轉付）
    const day = dayOf(o);
    bump(byDay[day] || (byDay[day] = { day, orders: 0, amount: 0 }), n);
    const h = taipeiHour(o.opened_at || o.paid_at);   // 時段看開桌時間（後結帳，KK 11/15）；沒對到桌次才退回結帳時間
    bump(byHour[h] || (byHour[h] = seg()), n);
    const wd = weekdayOf(day);
    { const w = byWeekday[wd] || (byWeekday[wd] = { ...seg(), _days: new Set(), by_hour: {} }); bump(w, n); w._days.add(day); bump(w.by_hour[h] || (w.by_hour[h] = seg()), n); }
    if (Array.isArray(o.payer?.payments) && o.payer.payments.length) for (const p of o.payer.payments) bump(byMethod[p.method] || (byMethod[p.method] = seg()), Number(p.amount) || 0);
    else { const m = o.payer?.method || (o.tappay?.rec_trade_id ? 'tappay' : 'cash'); bump(byMethod[m] || (byMethod[m] = seg()), n); }
    const mid = o.payer?.member_id ? String(o.payer.member_id) : '';
    if (mid) bump(members.get(mid) || members.set(mid, seg()).get(mid), n);
    bump(mid || o.payer?.member ? segs.member : segs.guest, n);
    bump(isTakeout(o.table_no) ? segs.takeout : segs.dinein, n);
    { const sk = sourceOf(o.payer?.source) || 'none'; bump(sources[sk] || (sources[sk] = seg()), n); }
    const lines = (o.items || []).filter(l => !l.cancelled && !l.prepay && !l.credit_of);
    bump(lines.some(l => l.guest && l.guest !== POS_GUEST) ? segs.qr : segs.counter, n);
    const addProduct = ({ id, zh, cat, venue, q, amt = 0, combo = false }) => {
      const key = id || zh;
      if (!key || !zh || q <= 0) return;
      const it = items.get(key) || items.set(key, { id: key, zh, cat: cat || 'OTHER', venue: venue || '', qty: 0, solo_qty: 0, combo_qty: 0, amount: 0, orders: 0, _last: '' }).get(key);
      if (names[key]) it.zh = names[key];   // 改名後銷量仍併同一 id，畫面用現在菜單名
      it.qty += q; it.amount += amt;
      if (combo) it.combo_qty += q; else it.solo_qty += q;
      if (it._last !== o.id) { it.orders++; it._last = o.id; }
      const ck = cat || 'OTHER';
      const c = cats.get(ck) || cats.set(ck, { cat: ck, qty: 0, solo_qty: 0, combo_qty: 0, amount: 0 }).get(ck);
      c.qty += q; c.amount += amt;
      if (combo) c.combo_qty += q; else c.solo_qty += q;
    };
    for (const l of lines) {
      if (l.tip) continue;   // 打賞不是商品，不進銷量排行（金額仍在營收內，明細看「設定 → 打賞」）
      const q = Number(l.qty) || 0, amt = lineTotal(l); qty += q;
      addProduct({ id: l.item_id, zh: l.zh, cat: l.cat, venue: l.venue, q, amt });
      // 套餐選項計入實際使用／需求量；套餐的營收仍只記在套餐本身，避免重複計算。
      for (const p of l.parts || []) addProduct({ id: p?.item_id, zh: p?.zh, cat: p?.cat, venue: p?.venue || l.venue, q, combo: true });
    }
  }
  const mv = [...members.values()];
  const newMembers = [...members.keys()].filter(id => firstPaid[id] && new Date(firstPaid[id]).toISOString() >= fromIso && (!to || MenuLib.businessDay(firstPaid[id]) <= to)).length;
  const sortAmt = (a, b) => b.qty - a.qty || b.amount - a.amount;
  return {
    from, to, orders: rows.length, amount, qty, avg_ticket: rows.length ? Math.round(amount / rows.length) : 0, avg_items: rows.length ? Math.round(qty / rows.length * 10) / 10 : 0,
    by_day: Object.values(byDay).sort((a, b) => a.day < b.day ? -1 : 1), by_hour: byHour, by_weekday: Object.fromEntries(Object.entries(byWeekday).map(([w, { _days, ...x }]) => [w, { ...x, days: _days.size }])), by_method: byMethod, sources,
    items: [...items.values()].sort(sortAmt).map(({ _last, ...it }) => it), categories: [...cats.values()].sort(sortAmt),
    customers: { ...segs, unique_members: members.size, repeat_members: mv.filter(m => m.orders >= 2).length, new_members: newMembers, member_avg_ticket: segs.member.orders ? Math.round(segs.member.amount / segs.member.orders) : 0, guest_avg_ticket: segs.guest.orders ? Math.round(segs.guest.amount / segs.guest.orders) : 0 },
  };
}
/* CSV 列（給會計）：前台 downloadCSV 已做公式注入防護，這裡只排欄位。整單折扣另列一列負數，讓「小計」欄加總＝營收 */
function salesCsvRows(orders, { venues = null, methodLabels = {}, names = {} } = {}) {
  const head = ['營業日', '付款時間', '桌號', '品項', '數量', '單價', '小計', '付款方式', '聚落價', '發票狀態', '發票號碼', '狀態', '作廢原因'];
  const body = [];
  for (const o of (orders || []).filter(o => orderOwnedByVenues(o, venues))) {
    // 沒記 payer.method 的舊單（啟用付款方式紀錄之前）視同現金；自訂收款帳戶的名稱由呼叫端傳入 methodLabels
    const methodCode = o.payer?.method || (o.tappay?.rec_trade_id ? 'tappay' : 'cash');
    const labelOf = c => methodLabels[c] || PAY_METHODS[c] || c;
    const method = Array.isArray(o.payer?.payments) && o.payer.payments.length ? '混合：' + o.payer.payments.map(p => `${labelOf(p.method)} ${Number(p.amount) || 0}`).join('＋') : labelOf(methodCode);
    const paid = new Date(o.paid_at).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
    const inv = o.invoice || {};
    const invStatus = inv.status === 'issued' ? '已開立' : inv.status === 'failed' ? '開立失敗' : inv.status === 'void' ? '已作廢' : inv.requested ? '待補開' : '';
    const tail = [method, o.payer?.member ? '是' : '', invStatus, inv.number || '', o.status === 'void' ? '作廢' : '成立', o.void_reason || ''];
    for (const l of o.items || []) {
      const zh = (l.item_id && names[l.item_id]) || l.zh;
      body.push([o.ledger_day || MenuLib.businessDay(o.paid_at), paid, o.table_no, l.cancelled ? `${zh}（已取消：${l.cancel_reason || ''}）` : l.comp_reason ? `${zh}（贈送：${l.comp_reason}）` : l.redeem_points > 0 ? `${zh}（點數兌換 ${l.redeem_points} 點，折抵 NT$${(Number(l.regular_price) || 0) * (Number(l.qty) || 1)}）` : zh, l.qty, l.price, lineTotal(l), ...tail]);
    }
    const d = o.payer?.discount;
    const sc = o.payer?.service_charge;
    if (sc && (Number(sc.amount) > 0 || sc.waived)) body.push([o.ledger_day || MenuLib.businessDay(o.paid_at), paid, o.table_no, sc.waived ? `服務費 10%（免收：${sc.reason || ''}）` : '服務費 10%', 1, Number(sc.amount) || 0, Number(sc.amount) || 0, ...tail]);
    if (d && Number(d.amount) > 0) body.push([o.ledger_day || MenuLib.businessDay(o.paid_at), paid, o.table_no, `折扣（${d.type === 'percent' ? d.value + '％' : 'NT$' + d.value}：${d.reason || ''}）`, 1, -Number(d.amount), -Number(d.amount), ...tail]);
  }
  return [head, ...body];
}

/* ===== 暫停點餐：site_content.ordering_pause = { CAFE:{paused,message}, BAR:{...} } ===== */
function parsePause(json) {
  let j = {}; try { j = JSON.parse(json || '{}') || {}; } catch { j = {}; }
  const out = {};
  for (const v of MenuLib.VENUES) out[v] = { paused: j[v]?.paused === true, message: cleanText(j[v]?.message, 80) };
  return out;
}
function setPause(json, venue, { paused, message }) {
  if (!MenuLib.VENUES.includes(venue)) throw Object.assign(Error('店別無效。'), { status: 400 });
  const cur = parsePause(json);
  cur[venue] = { paused: paused === true, message: cleanText(message, 80) };
  return JSON.stringify(cur);
}
/* 客人加菜前檢查：目前營業品牌若暫停，回該品牌的文案 */
function pauseFor(json, venue) {
  if (!venue) return null;
  const p = parsePause(json)[venue];
  return p && p.paused ? (p.message || '目前暫停點餐，請洽櫃檯。') : null;
}

/* ===== 估清：只動單一品項的 sold_out 欄位，其他欄位原樣保留（避免兩台平板互相覆蓋整份菜單） ===== */
function setSoldOut(menuJson, itemId, soldOut, venues, now) {
  const doc = MenuLib.parseMenuDoc(menuJson || '');
  const it = doc.items.find(x => x.id === itemId);
  if (!it) throw Object.assign(Error('找不到這個品項。'), { status: 404 });
  if (!itemInVenues(it, venues)) throw Object.assign(Error('只能估清自己店別的品項。'), { status: 403 });
  if (MenuLib.isBook(it)) throw Object.assign(Error('書籍請到約書旅書冊後台改本數。'), { status: 400 });   // 估清會清掉本數
  it.sold_out = soldOut ? MenuLib.businessDay(now) : '';
  it.sold_out_by = [];   // 手動估清／恢復＝不再算原物料造成的
  it.stock_day = ''; it.stock_left = null;   // 估清／恢復供應都清掉剩餘份數
  return MenuLib.stringifyDoc(MenuLib.touch(doc));
}

/* ===== 原物料估清（KK 11/15）：例如黑糖、紅烏龍缺貨 → 配方用到它的品項（menuIds，由 posInventory.menuIdsUsing 算）一起估清。
   品項記 sold_out_by=[原物料 id]；已手動估清的不動。恢復時只拿掉這個原物料，沒有其他原因了才恢復供應 ===== */
function setMaterialSoldOut(menuJson, invId, menuIds, soldOut, venues, now) {
  const doc = MenuLib.parseMenuDoc(menuJson || '');
  const day = MenuLib.businessDay(now), ids = new Set(menuIds || []), changed = [];
  for (const it of doc.items) {
    if (!itemInVenues(it, venues)) continue;
    const today = it.sold_out === day, by = today ? it.sold_out_by || [] : [];
    if (soldOut) {
      if (!ids.has(it.id) || !it.published || MenuLib.isBook(it)) continue;
      if (today && !by.length) continue;   // 已手動估清：不接手，恢復原物料時也不會被誤恢復
      if (by.includes(invId)) continue;
      it.sold_out = day; it.sold_out_by = by.concat([invId]); changed.push(it.id);
    } else if (by.includes(invId)) {
      const rest = by.filter(x => x !== invId);
      it.sold_out_by = rest; if (!rest.length) it.sold_out = '';
      changed.push(it.id);
    }
  }
  return { json: MenuLib.stringifyDoc(MenuLib.touch(doc)), changed };
}
/* 今天估清中的原物料：site_content.material_sold_out＝{ inv_id: 營業日 }，隔天 03:00 自動失效 */
function materialSoldOutToday(json, now) {
  let m; try { m = JSON.parse(json || '{}'); } catch { m = {}; }
  const day = MenuLib.businessDay(now);
  return Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([, d]) => d === day));
}

/* ===== 剩餘份數：只動單一品項的 stock_day／stock_left；left=null＝不限量。設份數同時解除今日估清 ===== */
function setStock(menuJson, itemId, left, venues, now) {
  const doc = MenuLib.parseMenuDoc(menuJson || '');
  const it = doc.items.find(x => x.id === itemId);
  if (!it) throw Object.assign(Error('找不到這個品項。'), { status: 404 });
  if (!itemInVenues(it, venues)) throw Object.assign(Error('只能設定自己店別的品項。'), { status: 403 });
  if (left === null || left === undefined || left === '') { it.stock_day = ''; it.stock_left = null; }
  else {
    const n = Number(left);
    if (!Number.isInteger(n) || n < 0 || n > MenuLib.STOCK_MAX) throw Object.assign(Error(`剩餘份數請填 0–${MenuLib.STOCK_MAX} 的整數。`), { status: 400 });
    it.stock_day = MenuLib.businessDay(now); it.stock_left = n; it.sold_out = ''; it.sold_out_by = [];
  }
  return MenuLib.stringifyDoc(MenuLib.touch(doc));
}
/* 這批品項各用掉幾份（套餐的選項也算，例：套餐選了可麗露＝可麗露少一份） */
function stockUse(lines) {
  const m = new Map();
  for (const l of lines || []) {
    const q = Number(l && l.qty) || 0;
    if (!l || l.cancelled || q <= 0) continue;
    m.set(l.item_id, (m.get(l.item_id) || 0) + q);
    for (const p of l.parts || []) if (p && p.item_id) m.set(p.item_id, (m.get(p.item_id) || 0) + q);
  }
  return m;
}
/* 有沒有任何一項今天有設剩餘份數（沒有就不必鎖菜單） */
function stockTouches(menuJson, lines, now) {
  const use = stockUse(lines); if (!use.size) return false;
  const byId = new Map(MenuLib.parseMenuDoc(menuJson || '').items.map(it => [it.id, it]));
  return [...use.keys()].some(id => MenuLib.stockLeft(byId.get(id), now) !== null);
}
/* 份數不夠的品項：[{item_id, zh, need, left}] */
function stockShortage(menuJson, lines, now) {
  const byId = new Map(MenuLib.parseMenuDoc(menuJson || '').items.map(it => [it.id, it]));
  const out = [];
  for (const [id, need] of stockUse(lines)) {
    const it = byId.get(id), left = MenuLib.stockLeft(it, now);
    if (left !== null && need > left) out.push({ item_id: id, zh: it.zh, need, left });
  }
  return out;
}
function stockMessage(short) {
  return short.map(s => s.left > 0 ? `「${s.zh}」今天只剩 ${s.left} 份` : `「${s.zh}」今天已售完`).join('、') + '，請調整數量或改點其他品項。';
}
/* 扣（sign=-1，最少扣到 0）／回補（sign=+1）。只動今天有設份數的品項；沒變動回 null */
function applyStock(menuJson, lines, sign, now) {
  const use = stockUse(lines); if (!use.size) return null;
  const doc = MenuLib.parseMenuDoc(menuJson || '');
  let changed = false;
  for (const it of doc.items) {
    const n = use.get(it.id), left = MenuLib.stockLeft(it, now);
    if (!n || left === null) continue;
    const next = Math.max(0, Math.min(MenuLib.STOCK_MAX, left + sign * n));
    if (next !== left) { it.stock_left = next; changed = true; }
  }
  return changed ? MenuLib.stringifyDoc(MenuLib.touch(doc)) : null;
}
/* 後台整份菜單存檔時，估清與剩餘份數一律沿用資料庫現值（由 POS 快速鍵與送單即時維護；後台草稿裡的是舊值，蓋回去會把份數倒回） */
const LIVE_MENU_FIELDS = ['sold_out', 'sold_out_by', 'stock_day', 'stock_left'];
function keepLiveMenuFields(oldJson, newJson) {
  let next; try { next = JSON.parse(String(newJson || '')); } catch { return newJson; }
  if (!next || !Array.isArray(next.items)) return newJson;
  let old; try { old = JSON.parse(String(oldJson || '')); } catch { old = null; }
  const byId = new Map(((old && Array.isArray(old.items)) ? old.items : []).map(it => [it && it.id, it]));
  for (const it of next.items) {
    if (!it || typeof it !== 'object') continue;
    const o = byId.get(it.id);
    for (const k of LIVE_MENU_FIELDS) { if (o && o[k] !== undefined) it[k] = o[k]; else delete it[k]; }
    // 舊後台整份存檔不負責翻譯，避免舊草稿把後來在 POS 更新的譯文蓋掉。
    if (it.id && o && o.venue === it.venue && Array.isArray(it.options) && Array.isArray(o.options)) {
      it.options = MenuLib.preserveOptionTranslations(o.options, it.options);
    }
  }
  return JSON.stringify(next);
}

/* ===== 訂位：依時段歸屬品牌（08:00–17:59 在咖啡，其餘三點水）；狀態機 ===== */
function reservationVenue(time) {
  const h = Number(String(time || '').slice(0, 2));
  return Number.isFinite(h) && h >= 8 && h < 18 ? 'CAFE' : 'BAR';
}
const RESERVATION_FLOW = { new: ['confirmed', 'cancelled'], confirmed: ['arrived', 'no_show', 'cancelled'], arrived: ['confirmed'], no_show: ['confirmed'], cancelled: ['confirmed'] };
const RESERVATION_LABEL = { new: '待確認', confirmed: '已確認', arrived: '已到', no_show: '未到', cancelled: '已取消' };
function reservationTransition(current, next) {
  if (!RESERVATION_FLOW[current] || !RESERVATION_FLOW[current].includes(next)) throw Object.assign(Error(`「${RESERVATION_LABEL[current] || current}」不能改成「${RESERVATION_LABEL[next] || next}」。`), { status: 409 });
  return next;
}
/* 桌況用：今天營業日（三點水到翌日 03:00，凌晨 00:00–02:59 的訂位算前一個營業日）已排桌號、還沒到的訂位（new／confirmed），依桌號分組、時間排序。
   只給桌況格顯示提示，不自動開桌——客人沒來的桌不該被佔住 */
function reservationsByTable(rows, now) {
  const day = MenuLib.businessDay(now);
  const next = new Date(new Date(day + 'T12:00:00Z').getTime() + 86400e3).toISOString().slice(0, 10);
  const out = {};
  for (const r of rows || []) {
    if (!['new', 'confirmed'].includes(r?.status)) continue;
    const table = cleanText(r.table_no, 8).toUpperCase();
    if (!table) continue;
    const time = String(r.reserve_time || '').slice(0, 5), early = time < '03:00';
    const date = r.reserve_date instanceof Date ? new Date(r.reserve_date.getTime() + 8 * 3600e3).toISOString().slice(0, 10) : String(r.reserve_date || '').slice(0, 10);
    if (date !== (early ? next : day)) continue;
    (out[table] = out[table] || []).push({ id: r.id, time, name: cleanText(r.name, 12), party_size: Number(r.party_size) || 0, status: r.status, ...(r.internal_note ? { internal_note: cleanText(r.internal_note, 200) } : {}), sort: (early ? '2' : '1') + time });
  }
  for (const list of Object.values(out)) { list.sort((a, b) => a.sort.localeCompare(b.sort)); list.forEach(x => { delete x.sort; }); }
  return out;
}
/* 回覆客人的信（只有 confirmed／cancelled 需要寄；沒留 Email 或其他狀態回 null） */
function reservationReplyMail(r, status, { origin, staffNote }) {
  if (!r.email) return null;
  const when = `${r.reserve_date} ${r.reserve_time}（${r.period}）`;
  if (status === 'confirmed') return { to: r.email, subject: `[言文字] 訂位確認：${when}｜${r.party_size} 位`, text: `${r.name} 您好，\n\n您的訂位已確認：\n日期時間：${when}\n人數：${r.party_size} 位\n申請編號：${r.request_id}${r.table_no ? `\n桌號：${r.table_no}` : ''}${staffNote ? `\n\n店內留言：${staffNote}` : ''}\n\n若需更改請直接撥電話或回覆此信。期待您的光臨。\n\n言文字｜台灣人才聚落\n${origin}/reserve` };
  if (status === 'cancelled') return { to: r.email, subject: `[言文字] 訂位無法安排：${when}`, text: `${r.name} 您好，\n\n很抱歉，${when} 這個時段目前無法安排 ${r.party_size} 位的座位。${staffNote ? `\n\n店內留言：${staffNote}` : ''}\n\n歡迎改選其他時段再送出申請：${origin}/reserve\n\n言文字｜台灣人才聚落` };
  return null;
}

module.exports = { isDraft, billable, occupiedByOthers, otherVenueLines, tipSum, orderTip, serviceChargeOf, setStock, stockUse, stockTouches, stockShortage, stockMessage, applyStock, keepLiveMenuFields, changePayMethod, attachMemberCheck, MEMBER_ATTACH_DAYS, MenuLib, TABLE_RE, UNSPECIFIED_TABLE, HUB_TABLE, AUTO_TABLES, isHubTable, autoTableBase, nextAutoTable, nextHubTable, TAKEOUT_RE, TAPPAY_API, PAY_METHODS, POS_GUEST, RESERVATION_LABEL, tableKey, verifyTable, tableUrl, ORDER_HOSTS, ORDER_HOST_VENUE, orderVenueOf, orderBase, SESSION_RE, sessionKey, verifySession, sessionUrl, tappayConfig, menuIndex, visibleVenues, itemInVenues, orderVisibleToVenues, orderOwnedByVenues, sessionClosableByVenues, sessionClearableByVenues, isTakeout, isUnassignedTable, nextTakeoutTable, nextUnassignedTable, takeoutFinished, addLine, guestEditLine, removeLine, placeLines, holdLines, serveTicket, ticketsOf, selectLines, unpaid, sum, payer, payByPrime, sessionFinished, addPayRequest, prunePayRequests, payRequestsView, PAY_REQUEST_MAX,
  setMaterialSoldOut, materialSoldOutToday, payMethod, joinMember, addRedeemLine, posAddLine, voidLine, editLine, discountOf, cashReceived, applyMemberPrice, redeemLines, posCheckout, partialQty, settleItems, splitPayments, cashPaid, walletPaid, allocateWalletRefund, prepayLines, mergeItems, voidOrder, voidLedgerVenue, voidLedgerEligible, voidOrderLine, elapsedMin, splitByStation, tableStatus, salesSummary, analyticsSummary, analyticsRange, salesCsvRows, parsePause, setPause, pauseFor, setSoldOut, reservationVenue, reservationTransition, reservationsByTable, reservationReplyMail, cleanText, PARTY_MAX, partySize, partyKids, partyForeign, partySetByPos, visitorSummary, foreignSummary, weekdayOf, sessionNo, SOURCE_OPTIONS, sourceOf };
