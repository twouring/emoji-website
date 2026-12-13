'use strict';

/* OpenAI Ads Conversions API：只送使用者明確同意的餐桌訂位成功事件。
 * - OPENAI_ADS_ENABLED=true、Pixel ID、CAPI key 三者齊全才會出網；預設關閉。
 * - 不接受或保存顧客資料、網址參數、IP、UA、Cookie 或訂位編號；事件 ID 是不可逆 HMAC。
 * - oppref 必須由廣告落地頁同分頁 sessionStorage 暫存，使用者主動勾選才隨成功訂位請求送來。 */
'use strict';

const crypto = require('crypto');

const ENDPOINT = 'https://bzr.openai.com/v1/events';
const PIXEL_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const OPPREF_RE = /^[^\u0000-\u001f\u007f]{1,1024}$/;
const VENUES = {
  CAFE: { eventName: 'atcafe_reservation', origin: 'https://atcafe.emoji.tw' },
  BAR: { eventName: 'threeam_reservation', origin: 'https://3am.emoji.tw' },
};

function config(env = process.env) {
  const pixelId = String(env.OPENAI_ADS_PIXEL_ID || '');
  const key = String(env.OPENAI_ADS_CAPI_KEY || '');
  return {
    enabled: env.OPENAI_ADS_ENABLED === 'true' && PIXEL_ID_RE.test(pixelId) && key.length > 0,
    pixelId: PIXEL_ID_RE.test(pixelId) ? pixelId : '',
    key,
  };
}

function sourceUrl(venue, lang) {
  const target = VENUES[venue];
  if (!target) return '';
  return target.origin + (lang === 'en' ? '/en' : lang === 'ja' ? '/ja' : '') + '/book';
}

function validOppref(value) {
  return typeof value === 'string' && OPPREF_RE.test(value);
}

function eventId({ venue, refId, key }) {
  const target = VENUES[venue];
  if (!target || !refId || !key) return '';
  return 'oai_resv_' + crypto.createHmac('sha256', key).update(`${venue}:${refId}`).digest('base64url').slice(0, 43);
}

function buildEvent({ venue, lang, refId, oppref, key, now = Date.now() }) {
  const target = VENUES[venue];
  const id = eventId({ venue, refId, key });
  const url = sourceUrl(venue, lang);
  if (!target || !id || !url || !validOppref(oppref)) return null;
  return {
    id,
    type: 'custom',
    custom_event_name: target.eventName,
    timestamp_ms: Math.floor(now),
    action_source: 'web',
    source_url: url,
    oppref,
    opt_out: true,
    data: { type: 'custom' },
  };
}

async function sendReservation({ venue, lang, refId, oppref }, env = process.env) {
  const cfg = config(env);
  if (!cfg.enabled || !validOppref(oppref) || !VENUES[venue]) return { skipped: true };
  const event = buildEvent({ venue, lang, refId, oppref, key: cfg.key });
  if (!event) return { skipped: true };
  const response = await fetch(`${ENDPOINT}?pid=${encodeURIComponent(cfg.pixelId)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ events: [event] }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`OpenAI Ads CAPI HTTP ${response.status}`);
  return { sent: true };
}

module.exports = { ENDPOINT, config, sourceUrl, validOppref, eventId, buildEvent, sendReservation };
