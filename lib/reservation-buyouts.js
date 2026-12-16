'use strict';
/* POS 訂位分頁顯示包場＋活動占用（KK 12/16）：
 * 包場＝event_applications 私人場（已通過或已付款待審）；公開已通過的場地申請也要列，避免品牌漏掉活動。
 * 沒有申請單的活動（自辦／複製場）依 location 歸品牌後一併列出。未付款私人包場、已婉拒、草稿不列。
 * 品牌歸屬：zone 優先，舊資料依樓層（1F 依開始時間分在咖啡／三點水）。 */
const { hireZone } = require('./venue-fees');
const { reservationVenue } = require('./table-orders');

const tp = ms => new Date(ms + 8 * 3600e3).toISOString();
/** 台北營業日（03:00 前算前一天）與 HH:MM。 */
function taipeiParts(at) {
  const ms = Date.parse(at), iso = tp(ms), time = iso.slice(11, 16);
  const date = time < '03:00' ? tp(ms - 86400e3).slice(0, 10) : iso.slice(0, 10);
  return { date, time };
}
function buyoutVenue(a) {
  const zone = a.zone ? String(a.zone) : '';
  if (zone === 'CAFE' || zone === 'BAR') return zone;
  if (zone === 'LOUNGE') return 'REST';
  const z = zone && hireZone(zone);
  if (z) return z.venue === '2F' ? 'REST' : z.venue === '1F' ? reservationVenue(taipeiParts(a.starts_at).time) : 'STAY';
  if (a.venue === '1F') return reservationVenue(taipeiParts(a.starts_at).time);
  return a.venue === '2F' ? 'REST' : 'STAY';
}
const listable = a => {
  if (!a || a.status === 'rejected') return false;
  if (a.visibility === 'public') return a.status === 'approved';
  return a.visibility === 'private' && (a.status === 'approved' || !(Number(a.deposit_twd) > 0) || !!a.deposit_paid_at);
};
function buyoutView(a) {
  const s = taipeiParts(a.starts_at), e = taipeiParts(a.ends_at), z = a.zone && hireZone(a.zone);
  const kind = a.visibility === 'public' ? 'event' : 'buyout';
  return {
    id: a.id, kind, venue: buyoutVenue(a), date: s.date, start: s.time, end: e.time,
    zone: a.zone || '', place: z ? (z.venue === '3F' ? '等等空間 ' + z.zh : z.zh) : '',
    title: a.title || '', org: a.community_name || '', contact: a.contact_name || '', phone: a.contact_phone || '', email: a.contact_email || '',
    attendees: Number(a.attendees) || 0, requirements: a.requirements || '',
    status: a.status === 'approved' ? 'approved' : 'pending', paid: !!a.deposit_paid_at, fee: Number(a.deposit_twd) || 0,
  };
}
/** rows＝event_applications 原始列；venues＝品牌 POS 可看的品牌（null＝全部）。依日期、開始時間排序。 */
function buyoutsFor(rows, venues) {
  return (rows || []).filter(listable).map(buyoutView).filter(b => !venues || venues.includes(b.venue))
    .sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start));
}
/** 活動場地字串 → 品牌。對不上就略過，不要猜成一樓訂位。 */
function eventVenueFromLocation(location) {
  const t = String(location || '');
  if (/約書旅|Rest\s*Book|交誼廳|二樓|\b2F\b/i.test(t)) return 'REST';
  if (/在咖啡|at\s*cafe/i.test(t)) return 'CAFE';
  if (/三點水|\b3AM\b/i.test(t)) return 'BAR';
  if (/等等空間|Stay Square|共享空間|共享活動|三樓|\b3F\b/i.test(t)) return 'STAY';
  return null;
}
function occupancyView(e) {
  if (!e || !e.starts_at || e.status === '草稿') return null;
  const venue = eventVenueFromLocation(e.location);
  if (!venue) return null;
  const s = taipeiParts(e.starts_at), en = taipeiParts(e.ends_at || e.starts_at);
  return {
    id: e.id, kind: 'event', venue, date: s.date, start: s.time, end: en.time,
    zone: '', place: e.location || '',
    title: e.title || '', org: '言文字活動', contact: '', phone: '', email: '',
    attendees: Number(e.capacity) || 0, requirements: '',
    status: 'approved', paid: false, fee: 0,
  };
}
function occupanciesFor(events, venues) {
  return (events || []).map(occupancyView).filter(Boolean).filter(b => !venues || venues.includes(b.venue));
}
function mergeOccupancy(buyouts, extra) {
  const seen = new Set((buyouts || []).map(b => b.id));
  return (buyouts || []).concat((extra || []).filter(b => b && !seen.has(b.id)))
    .sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start));
}
module.exports = { buyoutsFor, buyoutView, buyoutVenue, taipeiParts, eventVenueFromLocation, occupancyView, occupanciesFor, mergeOccupancy };
