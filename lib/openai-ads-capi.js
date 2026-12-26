'use strict';

/* OpenAI Ads Conversions API：僅送使用者明確同意的餐桌訂位或已付款日票。
 * - OPENAI_ADS_ENABLED=true、Pixel ID、CAPI key 三者齊全才會出網；預設關閉。
 * - 不回傳姓名、會員／訂位／付款編號、IP、UA 或 Cookie；事件 ID 是不可逆 HMAC。
 * - 日票跨站付款：只在同意時短暫加密保存點擊參照，成功清除，逾期不送。 */

const crypto = require('crypto');
const { encrypt, decrypt } = require('./system-settings');
const { DAY_PASSES } = require('./booking-attribution');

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
  return send(event, cfg);
}

async function send(event, cfg) {
  const response = await fetch(`${ENDPOINT}?pid=${encodeURIComponent(cfg.pixelId)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ events: [event] }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`OpenAI Ads CAPI HTTP ${response.status}`);
  return { sent: true };
}

async function rememberPass(q, req, session, env = process.env) {
  const body = req.body || {};
  if (body.openai_ads_consent !== true || req.hostname !== 'staysquare.emoji.tw' ||
      req.headers.origin !== 'https://staysquare.emoji.tw' || !validOppref(body.openai_ads_oppref) ||
      session.livemode !== true || session.mode !== 'payment' || session.metadata?.kind !== 'plan' ||
      !DAY_PASSES.includes(session.metadata.plan) || !config(env).enabled) return;
  const lang = ['en','ja'].includes(body.lang) ? body.lang : 'zh';
  const sealed = encrypt('day-pass:' + session.id, body.openai_ads_oppref, env.APP_SECRET);
  await q(`INSERT INTO openai_pass_consent (ref_id, lang, sealed)
    VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [session.id, lang, sealed]);
}

// 只認已提交的票券和非作廢訂單，不信任回跳網址。逾時重試保留相同事件 ID 及原付款時間。
async function deliverPass(q, env = process.env) {
  await q("DELETE FROM openai_pass_consent WHERE expires_at<=now()");
  const cfg = config(env);
  if (!cfg.enabled) return;
  const row = (await q(`WITH due AS (
    SELECT c.ref_id, o.amount, o.paid_at FROM openai_pass_consent c
    JOIN entitlements e ON e.source='stripe' AND e.source_id=c.ref_id
    JOIN table_orders o ON o.payer->>'stripe_session'=c.ref_id
    JOIN table_sessions s ON s.id=o.session_id AND s.venue='STAY'
    WHERE c.retry_at<=now() AND c.expires_at>now() AND e.plan=ANY($1::text[])
      AND o.status<>'void' AND o.amount>0 AND o.paid_at IS NOT NULL
    ORDER BY c.retry_at LIMIT 1 FOR UPDATE OF c SKIP LOCKED
  ) UPDATE openai_pass_consent c SET retry_at=now()+interval '5 minutes'
    FROM due WHERE c.ref_id=due.ref_id RETURNING c.*,due.amount,due.paid_at`, [DAY_PASSES])).rows[0];
  if (!row) return;
  const oppref = decrypt('day-pass:' + row.ref_id, row.sealed, env.APP_SECRET);
  if (!validOppref(oppref)) return;
  const id = 'oai_pass_' + crypto.createHmac('sha256', env.APP_SECRET).update('day-pass:' + row.ref_id).digest('base64url');
  await send({
    id, type: 'order_created', timestamp_ms: row.paid_at.getTime(), action_source: 'web',
    source_url: 'https://staysquare.emoji.tw/' + (row.lang === 'zh' ? '' : row.lang),
    oppref, opt_out: true, data: { type: 'contents', amount: row.amount * 100, currency: 'TWD' },
  }, cfg);
  await q('DELETE FROM openai_pass_consent WHERE ref_id=$1', [row.ref_id]);
}

module.exports = { ENDPOINT, config, sourceUrl, validOppref, eventId, buildEvent, sendReservation, rememberPass, deliverPass };
