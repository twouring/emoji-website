/* Meta Pixel／Conversions API（KK 12/7：廣告要追到官網訂位）。
 * - META_PIXEL_ID 沒設＝整套關閉（/pixel.js 回空殼、不回傳事件）。
 * - 瀏覽器端 /pixel.js 送 PageView；訂位成功前端送 Schedule，伺服器端同時以 Conversions API 送同一個 event_id，Meta 自動去重。
 * - 伺服器端只送雜湊後的 Email／手機（SHA-256），不送姓名、備註。
 * - 訂位來源歸因：dining_reservations.source 以「src:<source>|<medium>|<campaign>」開頭（首次來源 cookie）。 */
'use strict';

const crypto = require('crypto');

const PIXEL_ID_RE = /^\d{6,20}$/;
const pixelId = (env = process.env) => (PIXEL_ID_RE.test(String(env.META_PIXEL_ID || '').trim()) ? String(env.META_PIXEL_ID).trim() : '');

/* 前端載入腳本：id 由伺服器填入；沒有 id 時回傳 no-op（頁面照常載入 /pixel.js，不必改 HTML） */
/* 前端預約追蹤小工具 EmojiTrack（KK 12/8，四個子品牌預約頁共用；Pixel 關閉時照樣產生 event_id，fbq 不存在就略過）：
 *   EmojiTrack.id('resv')            → 事件 id，送給伺服器，CAPI 用同一個 id 去重
 *   EmojiTrack.lead({brand,kind,...}, id)     → 包場申請送出（Lead）
 *   EmojiTrack.schedule({brand,num_guests}, id) → 訂位成立（Schedule）
 *   EmojiTrack.checkout({brand,kind,item,value}) → 前往付款（InitiateCheckout）；付款完成的 Purchase 由伺服器送 */
const TRACK_JS = `(function(){if(window.EmojiTrack)return;var f=function(n,d,id){try{if(window.fbq)fbq('track',n,d||{},id?{eventID:id}:undefined)}catch(e){}};
window.EmojiTrack={id:function(p){return (p||'ev')+'-'+Date.now().toString(36)+Math.random().toString(36).slice(2,10)},
lead:function(d,id){f('Lead',Object.assign({currency:'TWD'},d),id)},schedule:function(d,id){f('Schedule',d,id)},
checkout:function(d){d=d||{};f('InitiateCheckout',{currency:'TWD',value:Number(d.value)||0,content_category:d.kind||'',content_ids:d.item?[String(d.item)]:[],brand:d.brand||''})}};})();\n`;

function pixelScript(id) {
  if (!id) return '/* meta pixel off */\n' + TRACK_JS;
  return `(function(){if(window.fbq)return;!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${id}');fbq('track','PageView');})();\n` + TRACK_JS;
}

const sha = v => crypto.createHash('sha256').update(v).digest('hex');
const normEmail = v => String(v || '').trim().toLowerCase();
/* 台灣手機 09xxxxxxxx → 8869xxxxxxxx；其他只留數字（已含國碼者原樣） */
function normPhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (/^09\d{8}$/.test(d)) d = '886' + d.slice(1);
  return d.length >= 8 ? d : '';
}
const cookieOf = (req, name) => {
  const v = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='));
  return v ? decodeURIComponent(v.slice(name.length + 1)).slice(0, 200) : '';
};

/* 組 Conversions API 事件（純函式，方便測試） */
function buildEvent({ name, eventId, email, phone, ip, ua, fbp, fbc, url, custom, time }) {
  const user_data = {};
  const em = normEmail(email), ph = normPhone(phone);
  if (em) user_data.em = [sha(em)];
  if (ph) user_data.ph = [sha(ph)];
  if (ip) user_data.client_ip_address = ip;
  if (ua) user_data.client_user_agent = String(ua).slice(0, 400);
  if (fbp) user_data.fbp = fbp;
  if (fbc) user_data.fbc = fbc;
  return { event_name: name, event_time: Math.floor((time || Date.now()) / 1000), event_id: eventId, action_source: 'website',
    ...(url ? { event_source_url: String(url).slice(0, 500) } : {}), user_data, ...(custom ? { custom_data: custom } : {}) };
}

/* 送出；未設定就略過。失敗只記 log，不影響訂位。 */
async function sendEvent(ev, env = process.env) {
  const id = pixelId(env), token = String(env.META_CAPI_TOKEN || '').trim();
  if (!id || !token) return { skipped: true };
  const body = { data: [ev], ...(env.META_CAPI_TEST_CODE ? { test_event_code: env.META_CAPI_TEST_CODE } : {}) };
  const r = await fetch(`https://graph.facebook.com/v21.0/${id}/events?access_token=${encodeURIComponent(token)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `HTTP ${r.status}`);
  return j;
}

/* 訂位 source 欄 → { source, medium, campaign }；沒有廣告來源 cookie 的回 null */
function parseSrc(text) {
  const m = /^src:([^\s]*)/.exec(String(text || ''));
  if (!m) return null;
  const [source = '', medium = '', campaign = ''] = m[1].split('|');
  return { source, medium, campaign };
}

/* 訂位列 → 依 (campaign, 品牌) 彙總，只回數字、不含個資 */
function summarize(rows, venueOf) {
  const out = new Map();
  for (const r of rows) {
    const s = parseSrc(r.source) || { source: 'direct', medium: '', campaign: '' };
    const venue = venueOf(r.reserve_time);
    const k = [s.source, s.medium, s.campaign, venue].join('|');
    const o = out.get(k) || { source: s.source, medium: s.medium, campaign: s.campaign, venue, bookings: 0, guests: 0, arrived: 0, no_show: 0, cancelled: 0 };
    o.bookings++; o.guests += Number(r.party_size) || 0;
    if (o[r.status] !== undefined && r.status !== 'bookings') o[r.status]++;
    out.set(k, o);
  }
  return [...out.values()].sort((a, b) => b.bookings - a.bookings);
}

module.exports = { pixelId, pixelScript, normEmail, normPhone, cookieOf, buildEvent, sendEvent, parseSrc, summarize };
