'use strict';
/* 一樓訂位 × 活動／包場聯動（KK 12/27）：
 * - 包場（一樓私人場地申請已通過或已付款；沒有申請單的一樓私人活動）＝整段不能訂位（客人端、App、櫃檯一律擋）。
 * - 公開活動（一樓公開申請已通過；沒有申請單的一樓公開／會員活動）＝依人數扣桌：ceil(人數/2) 桌，人數不明以 EVENT_DEFAULT_SEATS 計。
 * 每次查空位即時從 event_applications／events 算，不寫進「不可訂位設定」，活動取消、改時間、改區域會自動重開或改關。 */
const { hireZone } = require('./venue-fees');

const EVENT_DEFAULT_SEATS = 20;
const SEATS_PER_TABLE = 2;
const ONE_F_RE = /在咖啡|at\s*cafe|三點水|\b3\s*AM\b|一樓|\b1\s*F\b|1\s*樓|咖啡餐酒館/i;

const isOneF = a => {
  const zone = a && a.zone ? String(a.zone) : '';
  if (zone === 'CAFE' || zone === 'BAR') return true;
  const z = zone && hireZone(zone);
  if (z) return z.venue === '1F';
  return a && a.venue === '1F';
};
/** 活動場地字串是否在一樓（對不上就不算，不要猜）。 */
const locationIsOneF = location => ONE_F_RE.test(String(location || ''));
const tablesOf = seats => Math.ceil((Number(seats) > 0 ? Number(seats) : EVENT_DEFAULT_SEATS) / SEATS_PER_TABLE);
const range = (s, e) => {
  const a = Date.parse(s), b = Date.parse(e || '') || (a + 2 * 3600e3);
  return Number.isFinite(a) && b > a ? { from: a, to: b } : null;
};

/** 場地申請列 → 占用（只取一樓）；未通過且未付款的私人申請、婉拒、活動已取消都不算。 */
function fromApplication(a) {
  if (!a || a.status === 'rejected' || a.event_status === '已取消' || !isOneF(a)) return null;
  const r = range(a.starts_at, a.ends_at);
  if (!r) return null;
  if (a.visibility === 'public') return a.status === 'approved' ? { id: a.id, kind: 'event', title: a.title || '', ...r, tables: tablesOf(a.attendees) } : null;
  const held = a.status === 'approved' || !!a.deposit_paid_at;
  return held ? { id: a.id, kind: 'buyout', title: a.title || '', ...r, tables: Infinity } : null;
}
/** 沒有申請單的活動 → 占用（只取一樓、已對外狀態）。私人＝包場，公開／會員＝扣桌。 */
function fromEvent(e) {
  if (!e || !['預告', '報名中'].includes(e.status) || !locationIsOneF(e.location)) return null;
  const r = range(e.starts_at, e.ends_at);
  if (!r) return null;
  return e.visibility === 'private'
    ? { id: e.id, kind: 'buyout', title: e.title || '', ...r, tables: Infinity }
    : { id: e.id, kind: 'event', title: e.title || '', ...r, tables: tablesOf(e.capacity) };
}
function occupancies(appRows, eventRows) {
  return (appRows || []).map(fromApplication).concat((eventRows || []).map(fromEvent)).filter(Boolean);
}
/** 營業日 bizDay 的分鐘軸（03:00 起，凌晨記成 24:00 之後）上，minute m 時活動占掉的桌數；包場回 Infinity。 */
function occTablesAt(occ, bizDay, m) {
  const ms = Date.parse(bizDay + 'T00:00:00+08:00') + m * 60e3;
  let n = 0;
  for (const o of occ || []) if (o.from <= ms && ms < o.to) n += o.tables;
  return n;
}
/** 指定時段內是否撞到包場（給錯誤訊息用）。 */
function buyoutIn(occ, bizDay, fromMin, toMin) {
  const a = Date.parse(bizDay + 'T00:00:00+08:00') + fromMin * 60e3, b = Date.parse(bizDay + 'T00:00:00+08:00') + toMin * 60e3;
  return (occ || []).find(o => o.kind === 'buyout' && o.from < b && a < o.to) || null;
}
/** 已成立訂位（reserve_date 日曆日＋reserve_time）是否落在 [from,to) 用餐時間內（用餐 2 小時，與客席上限同算法）。 */
function reservationsDuring(rows, from, to, dineMinutes = 120) {
  const f = Date.parse(from), t = Date.parse(to);
  return (rows || []).filter(r => {
    const s = Date.parse(`${String(r.reserve_date).slice(0, 10)}T${r.reserve_time}:00+08:00`);
    return s < t && f < s + dineMinutes * 60e3;
  });
}
/** 兩個時間區間是否重疊。 */
const overlaps = (a1, a2, b1, b2) => Date.parse(a1) < Date.parse(b2) && Date.parse(b1) < Date.parse(a2);

module.exports = { EVENT_DEFAULT_SEATS, isOneF, locationIsOneF, tablesOf, fromApplication, fromEvent, occupancies, occTablesAt, buyoutIn, reservationsDuring, overlaps };
