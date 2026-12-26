'use strict';
/* 館內公告與推播（KK 12/19）：有包場或活動時，App 首頁顯示公告，並推播給開啟通知的會員，避免白跑。
 * 資料來源與 POS 訂位分頁的包場／活動占用相同（lib/reservation-buyouts.js）；這裡只輸出不含聯絡資料的公告。
 * 私人包場不露名稱；公開活動顯示活動名。推播：前一天 20:00–22:00 預告明天、當天 08:00–22:00 提醒今天，
 * 同一則公告每個階段只推一次（venue_notice_pushes 去重），當天才新增的包場會在下一輪補推。 */
const { hireZone } = require('./venue-fees');
const { buyoutView, occupancyView, taipeiParts } = require('./reservation-buyouts');

const LANGS = ['zh', 'en', 'ja'];
const BRAND = { CAFE: { zh: '在咖啡', en: 'at cafe', ja: '在咖啡' }, BAR: { zh: '三點水', en: '3AM', ja: '三點水' }, STAY: { zh: '等等空間', en: 'Stay Square', ja: '等等空間' } };
const T = {
  zh: {
    shopClosed: b => `${b}包場，暫停對外營業`,
    lounge: '約書旅交誼廳包場，暫不開放',
    stayAll: '等等空間全站包場，暫停開放',
    zone: (b, z) => `${b}「${z}」包場，其他區域照常開放`,
    buyout: b => `${b}部分區域包場，暫不開放`,
    event: (b, t) => `${b}有活動「${t}」，部分區域使用中`,
    today: '今天館內公告', tomorrow: d => `明天館內公告（${d}）`,
  },
  en: {
    shopClosed: b => `${b} is booked for a private event and closed to the public`,
    lounge: 'Rest Book lounge is booked for a private event',
    stayAll: 'Stay Square is fully booked for a private event and closed',
    zone: (b, z) => `${b} ${z} is booked; other areas stay open`,
    buyout: b => `${b} is partly booked for a private event`,
    event: (b, t) => `Event at ${b}: ${t} (some areas in use)`,
    today: 'Today at Emoji', tomorrow: d => `Tomorrow at Emoji (${d})`,
  },
  ja: {
    shopClosed: b => `${b}は貸切のため一般営業を休止します`,
    lounge: '約書旅ラウンジは貸切のためご利用いただけません',
    stayAll: '等等空間は全館貸切のためご利用いただけません',
    zone: (b, z) => `${b}「${z}」は貸切です（他エリアは通常どおり）`,
    buyout: b => `${b}は一部貸切です`,
    event: (b, t) => `${b}でイベント「${t}」開催（一部エリア使用中）`,
    today: '本日のお知らせ', tomorrow: d => `明日のお知らせ（${d}）`,
  },
};
const lang = l => (LANGS.includes(l) ? l : 'zh');
const md = date => date.slice(5).replace('-', '/').replace(/^0/, '').replace('/0', '/');

/* 一筆場地申請（event_applications 原始列）→ 公告。level：closed＝整個品牌不開放、partial＝部分區域。 */
function fromApplication(a, l) {
  const t = T[l], b = buyoutView(a), brand = BRAND[b.venue][l], z = a.zone ? hireZone(a.zone) : null;
  const zoneName = z ? (z[l] || z.zh) : '';
  if (b.kind === 'event') return { ...base(b, a), level: 'partial', text: t.event(brand, a.title || ''), url: a.event_slug ? '/e/' + encodeURIComponent(a.event_slug) : '' };
  if (b.venue !== 'STAY') return { ...base(b, a), level: 'closed', text: t.shopClosed(brand) };
  if (a.zone === 'LOUNGE') return { ...base(b, a), level: 'partial', text: t.lounge };
  if (a.zone === 'ALL') return { ...base(b, a), level: 'closed', text: t.stayAll };
  if (z) return { ...base(b, a), level: 'partial', text: t.zone(brand, zoneName.replace(/^等等/, '').replace(/^Stay /, '')) };
  return { ...base(b, a), level: 'partial', text: t.buyout(brand) };
}
/* 沒有申請單的活動（自辦／複製場）→ 公告；非公開或 closed 報名的當包場處理，不露名稱。 */
function fromEvent(e, l) {
  const o = occupancyView(e);
  if (!o) return null;
  const t = T[l], brand = BRAND[o.venue][l], open = e.visibility !== 'private' && e.registration_mode !== 'closed';
  return { ...base(o, e), level: 'partial', text: open ? t.event(brand, e.title || '') : t.buyout(brand), url: open && e.slug ? '/e/' + encodeURIComponent(e.slug) : '' };
}
function base(v, raw) {
  return { id: v.id, venue: v.venue, date: v.date, start: v.start, end: v.end, ends_at: new Date(raw.ends_at || raw.starts_at).toISOString(), url: '' };
}
const listableApp = a => a && a.status !== 'rejected' && (a.visibility === 'public' ? a.status === 'approved' : a.visibility === 'private' && (a.status === 'approved' || !(Number(a.deposit_twd) > 0) || !!a.deposit_paid_at));

/* appRows／eventRows＝server.js venueOccupancyRows() 的原始列。回今天（營業日，03:00 換日）起 days 天、尚未結束的公告。 */
function buildNotices(appRows, eventRows, { now = new Date(), days = 7, lang: l = 'zh' } = {}) {
  l = lang(l);
  const today = taipeiParts(now.toISOString()).date;
  const until = new Date(Date.parse(today + 'T00:00:00Z') + days * 86400e3).toISOString().slice(0, 10);
  const seen = new Set(), out = [];
  for (const a of appRows || []) if (listableApp(a)) { const n = fromApplication(a, l); seen.add(n.id); if (a.event_id) seen.add(a.event_id); out.push(n); }
  for (const e of eventRows || []) if (!seen.has(e.id)) { const n = fromEvent(e, l); if (n) out.push(n); }
  return out.filter(n => n.date >= today && n.date < until && Date.parse(n.ends_at) > +now)
    .map(n => ({ ...n, today: n.date === today }))
    .sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start));
}

/* 台北時鐘（非營業日）：當天 08–22 時推今天、20–22 時另推明天。22:00–08:00 靜音。 */
function pushStages(notices, now = new Date()) {
  const hour = new Date(+now + 8 * 3600e3).getUTCHours();
  if (hour < 8 || hour >= 22) return [];
  const today = taipeiParts(now.toISOString()).date;
  const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 86400e3).toISOString().slice(0, 10);
  const out = [{ stage: 'day', date: today, items: notices.filter(n => n.date === today) }];
  if (hour >= 20) out.push({ stage: 'eve', date: tomorrow, items: notices.filter(n => n.date === tomorrow) });
  return out.filter(s => s.items.length);
}
function pushMessage(stage, date, items, l = 'zh') {
  l = lang(l);
  const t = T[l], body = items.map(n => `${n.start}–${n.end} ${n.text}`).join('\n');
  const one = items.length === 1 && items[0].url;
  return { title: stage === 'eve' ? t.tomorrow(md(date)) : t.today, body: body.slice(0, 240), url: one ? items[0].url : '/?notice=1' };
}

// Pilot only. Empty or wildcard configuration never opts the whole membership in.
function testMemberIds(value = '') {
  return [...new Set(value.split(',').map(v => v.trim()).filter(v => v && v !== '*'))];
}
module.exports = { testMemberIds, buildNotices, pushStages, pushMessage, LANGS };
