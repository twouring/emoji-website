'use strict';

// Employee grants are opaque capabilities. Neither the SSO cookie nor an ordinary
// website session is an MCP credential. Only the consent page ever sees the PIN.
const crypto = require('node:crypto');
const express = require('express');
const { signToken, verifyToken } = require('./security');
const { VENUES, LABEL } = require('./pos-mcp');
const { staffBrands } = require('./pos-staff');
const posMember = require('./pos-member');

const ISSUER = 'https://sso.emoji.tw';
const RESOURCE = 'https://pos.emoji.tw/mcp';
const HERMES = 'twouring-hermes-pos';
const CALLBACK = 'https://hermes.twouring.com/portal-api/oauth/callback';
const BASE = '/oauth/pos';
const ACCESS_SECONDS = 3600;
const venues = Object.values(VENUES);
const random = prefix => prefix + crypto.randomBytes(32).toString('base64url');
const digest = (key, value) => crypto.createHmac('sha256', key).update(value).digest('hex');
const validToken = (token, prefix) => typeof token === 'string' &&
  token.startsWith(prefix) && /^[A-Za-z0-9_-]{43}$/.test(token.slice(prefix.length));
const bad = (res, error = 'invalid_request', status = 400) => res.status(status).json({ error });

async function init(q) {
  // The composite FK deletes every code and token when a pairing is revoked,
  // even if the same employee later re-enrolls with the same member and venue.
  await q(`DO $init$
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('pos_oauth:init'));
      CREATE TABLE IF NOT EXISTS pos_oauth_limits (
        bucket TEXT PRIMARY KEY, attempts INT NOT NULL, until_at TIMESTAMPTZ NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pos_oauth_clients (
        id TEXT PRIMARY KEY, redirects TEXT[] NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pos_oauth_grants (
        id UUID PRIMARY KEY, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL,
        user_id TEXT NOT NULL, venue TEXT NOT NULL, challenge TEXT NOT NULL,
        code_hash TEXT UNIQUE, access_hash TEXT UNIQUE, refresh_hash TEXT UNIQUE,
        access_until TIMESTAMPTZ, expires_at TIMESTAMPTZ NOT NULL,
        FOREIGN KEY (user_id, venue) REFERENCES pos_member_links(user_id, venue) ON DELETE CASCADE
      );
      ALTER TABLE pos_oauth_grants ADD COLUMN IF NOT EXISTS web_admin BOOLEAN NOT NULL DEFAULT false;
      CREATE INDEX IF NOT EXISTS pos_oauth_links_idx ON pos_oauth_grants(user_id, venue);
      CREATE INDEX IF NOT EXISTS pos_oauth_expiry_idx ON pos_oauth_grants(expires_at);
    END
  $init$`);
}

// Atomic across instances. Store no identifying information or employee PIN in these counters.
async function withinLimit(q, bucket, limit) {
  const { rows } = await q(`INSERT INTO pos_oauth_limits AS lim (bucket, attempts, until_at)
    VALUES ($1, 1, now()+interval '15 minutes') ON CONFLICT (bucket) DO UPDATE SET
      attempts=CASE WHEN lim.until_at<=now() THEN 1 ELSE lim.attempts+1 END,
      until_at=CASE WHEN lim.until_at<=now() THEN excluded.until_at ELSE lim.until_at END
      WHERE lim.attempts<$2 OR lim.until_at<=now() RETURNING attempts`, [bucket, limit]);
  return rows.length === 1;
}

async function authorize(q, SECRET, token) {
  if (!validToken(token, 'epos_a_')) return null;
  const { rows } = await q(`SELECT g.venue, g.user_id, g.client_id, g.web_admin, s.id, s.name, s.role, s.venues
    FROM pos_oauth_grants g JOIN pos_member_links l USING (user_id, venue)
    JOIN pos_staff s ON s.id = l.staff_id
    WHERE g.access_hash=$1 AND g.access_until>now() AND g.expires_at>now() AND s.active`,
    [digest(SECRET, token)]);
  const row = rows[0];
  if (!row || !venues.includes(row.venue) || !staffBrands(row.venues).includes(row.venue)) return null;
  const { id, name, role } = row;
  return { venue: row.venue, userId: row.user_id, staff: { id, name, role },
    ...(row.client_id === HERMES && row.web_admin === true && { webAdmin: true }) };
}

function validRedirect(uri) {
  // Register canonical HTTPS callbacks only. Never follow the URI server-side.
  if (typeof uri !== 'string' || uri.length > 512) return false;
  let url;
  try { url = new URL(uri); } catch { return false; }
  return uri === url.href && url.protocol === 'https:' && !url.username && !url.password &&
    !url.port && !url.search && !url.hash && !/[?#%]/.test(uri) &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) &&
    !/(^|\.)(localhost|internal|local)$/.test(url.hostname) && url.hostname !== 'hermes.twouring.com' &&
    /^\/(?:[A-Za-z0-9_~-]+\/)*(?:callback|(?:auth|oauth2?)[_-]callback|connector_platform_oauth_redirect)\/?$/.test(url.pathname);
}

async function allowed(q, client, redirect) {
  if (client === HERMES) return redirect === CALLBACK;
  if (!validToken(client, 'epos_client_') || !validRedirect(redirect)) return false;
  const row = await q('SELECT 1 FROM pos_oauth_clients WHERE id=$1 AND $2=ANY(redirects)', [client, redirect]);
  return row.rows.length === 1;
}

const escape = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
const back = (uri, params) => uri + '?' + new URLSearchParams(params);

function consentPage(user, form, proof, nonce) {
  const host = new URL(form.redirect_uri).hostname;
  const client = form.client_id === HERMES ? '遊遊愛馬仕' : host;
  const cancel = back(form.redirect_uri, { error: 'access_denied', state: form.state });
  const options = (form.venue ? [form.venue] : venues).map(v => `<option value="${v}">${LABEL[v]}</option>`).join('');
  return `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>綁定門市 POS · 言文字</title>
<style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f7f5ef;color:#1b1a17;font:16px/1.55 system-ui,sans-serif}
main{max-width:440px;margin:6vh auto;padding:28px}b{background:#ffde34;padding:5px 10px;border-radius:6px}
h1{margin:22px 0 6px;font-size:27px}p{overflow-wrap:anywhere;margin:6px 0 18px}small{display:block;color:#57534c}
label{display:block;font-weight:600;margin-top:18px}input,select,button{display:block;width:100%;font:inherit;padding:12px;margin:6px 0;border:1px solid #938f85;border-radius:10px;background:white;color:inherit}
button{cursor:pointer;background:#ffde34;font-weight:700;border-color:#151515}button:disabled{opacity:.65}
input[type=checkbox]{display:inline-block;width:20px;height:20px;vertical-align:middle;margin:0 8px 0 0}
a{display:block;text-align:center;color:inherit;padding:10px}#error{color:#ab2b17;margin:14px 0}
</style></head><body><main><b>言文字 POS</b><h1>綁定門市員工帳號</h1>
<p>${escape(user.email || user.name || '已登入言文字會員')}</p>
<p>允許 <strong>${escape(client)}</strong> 以你的員工身分查詢及操作下方門市的 POS。每次操作依當時的職務權限執行。</p>
<form id="consent" method="post" action="${BASE}/authorize" autocomplete="off">
<input type="hidden" name="proof" value="${escape(proof)}">
<label>門市<select name="venue" required>${form.venue ? '' : '<option value="" selected disabled>選擇門市</option>'}${options}</select></label>
<label>員工識別碼<input name="pin" type="password" inputmode="numeric" minlength="4" maxlength="4" pattern="[0-9]{4}" placeholder="輸入本人四位數識別碼" required autocomplete="off"></label>
<small>每次綁定都會驗證。識別碼只送到言文字，連線的應用程式不會收到。</small>
${form.allowAdmin ? '<label><input type="checkbox" name="web_admin" value="1">同時授權官網後台</label><small>選填。允許遊遊愛馬仕依你的總公司後台權限，查詢及管理全站活動、公告和會員（含發放使用權）。不勾選仍可操作本店 POS。</small>' : ''}
<div id="error" role="alert"></div><button type="submit">確認並授權</button><a href="${escape(cancel)}">取消</a>
</form></main><script nonce="${nonce}">
history.replaceState(null,'',location.pathname+location.search);
const form=document.getElementById('consent'), button=form.querySelector('button'), error=document.getElementById('error');
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(button.disabled)return;
  button.disabled=true;
  error.textContent='';
  const body=new URLSearchParams(new FormData(form));
  form.elements.pin.value='';
  try {
    const r=await fetch(form.action,{method:'POST',body,credentials:'same-origin',redirect:'error'});
    const data=await r.json();
    if(r.ok && data.redirect){location.replace(data.redirect);return;}
    error.textContent=data.message||'授權已失效，請回到原本的應用程式重新綁定。';
  } catch {error.textContent='連線失敗，請稍後再試。';}
  button.disabled=false;
});
</script></body></html>`;
}

function register({ app, q, SECRET, ssoUser, staffByPin, wrap, requireDb, canManageWeb = async () => false }) {
  const onHost = origin => (req, res, next) => {
    if (req.hostname !== new URL(origin).hostname) return res.sendStatus(404);
    res.set('Cache-Control', 'no-store');
    next();
  };
  const sso = onHost(ISSUER);
  const formBody = express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 20 });
  app.get(['/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource'],
    onHost(RESOURCE), (_req, res) => res.json({
      resource: RESOURCE, authorization_servers: [ISSUER], scopes_supported: ['pos'],
      bearer_methods_supported: ['header'], resource_name: '言文字 POS',
    }));
  app.get('/.well-known/oauth-authorization-server', sso, (_req, res) => res.json({
    issuer: ISSUER, authorization_endpoint: ISSUER + BASE + '/authorize',
    registration_endpoint: ISSUER + BASE + '/register', token_endpoint: ISSUER + BASE + '/token',
    revocation_endpoint: ISSUER + BASE + '/revoke', token_endpoint_auth_methods_supported: ['none'],
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
    scopes_supported: ['pos'], code_challenge_methods_supported: ['S256'],
  }));

  app.post(BASE + '/register', sso, requireDb, express.json({ limit: '16kb' }), wrap(async (req, res) => {
    const b = req.body || {};
    const redirects = b.redirect_uris;
    if (!Array.isArray(redirects) || !redirects.length || redirects.length > 10 || !redirects.every(validRedirect))
      return bad(res, 'invalid_redirect_uri');
    const subset = (list, opts) => list == null || (Array.isArray(list) && list.length && list.every(x => opts.includes(x)));
    if ((b.token_endpoint_auth_method != null && b.token_endpoint_auth_method !== 'none') ||
        !subset(b.grant_types, ['authorization_code', 'refresh_token']) ||
        !subset(b.response_types, ['code']) || (b.scope != null && b.scope !== 'pos'))
      return bad(res, 'invalid_client_metadata');
    if (!await withinLimit(q, digest(SECRET, 'client:' + req.ip), 30)) return bad(res, 'slow_down', 429);
    const id = random('epos_client_');
    await q('INSERT INTO pos_oauth_clients(id, redirects) VALUES ($1,$2)', [id, redirects]);
    res.status(201).json({ client_id: id, redirect_uris: redirects, scope: 'pos',
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
  }));

  app.get(BASE + '/authorize', sso, requireDb, wrap(async (req, res) => {
    const { client_id, redirect_uri, response_type, code_challenge, code_challenge_method,
      state = '', scope = 'pos', resource = RESOURCE, venue = '' } = req.query;
    if (!await allowed(q, client_id, redirect_uri)) return bad(res, 'invalid_client');
    if (response_type !== 'code' || code_challenge_method !== 'S256' ||
        typeof code_challenge !== 'string' || !/^[\w-]{43}$/.test(code_challenge) ||
        typeof state !== 'string' || state.length > 1024 || scope !== 'pos' || resource !== RESOURCE ||
        (venue !== '' && !venues.includes(venue))) return bad(res);
    const user = await ssoUser(req);
    if (!user) return res.redirect(302, '/login?redirect=' + encodeURIComponent(ISSUER + req.originalUrl));
    const allowAdmin = client_id === HERMES && !!await canManageWeb(user.id);
    const form = { allowAdmin, p: 'pos-consent', sub: user.id, id: crypto.randomUUID(), client_id, redirect_uri, code_challenge, state, venue };
    const proof = signToken(form, SECRET, { purpose: 'oauth' });
    const nonce = crypto.randomBytes(16).toString('base64');
    res.set({ 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'` });
    res.type('html').send(consentPage(user, form, proof, nonce));
  }));

  app.post(BASE + '/authorize', sso, requireDb, formBody, wrap(async (req, res) => {
    if (req.headers.origin !== ISSUER) return bad(res, 'access_denied', 403);
    const b = req.body || {};
    const form = verifyToken(b.proof, SECRET, { purpose: 'oauth' });
    const user = await ssoUser(req);
    if (!user || form?.p !== 'pos-consent' || user.id !== form.sub ||
        !venues.includes(b.venue) || (form.venue && form.venue !== b.venue)) return bad(res, 'access_denied', 403);
    const webAdmin = b.web_admin === '1';
    if (b.web_admin !== undefined && (!webAdmin || !form.allowAdmin || form.client_id !== HERMES ||
        !await canManageWeb(user.id))) return bad(res, 'access_denied', 403);
    const bucket = digest(SECRET, 'enroll:' + b.venue + ':' + user.id);
    if (!await withinLimit(q, bucket, 8))
      return res.status(429).json({ error: 'slow_down', message: '驗證次數過多，請 15 分鐘後再試。' });
    const pair = await posMember.manage({ q, userId: user.id, venue: b.venue, action: 'link', pin: b.pin, staffByPin });
    if (!pair.data.linked) return res.status(pair.status).json({ error: 'access_denied', message: pair.data.error });
    await q('DELETE FROM pos_oauth_limits WHERE bucket=$1 OR until_at<=now()', [bucket]);
    const code = random('epos_c_');
    await q('DELETE FROM pos_oauth_grants WHERE expires_at <= now()');
    const created = await q(`INSERT INTO pos_oauth_grants
      (id, client_id, redirect_uri, user_id, venue, challenge, code_hash, expires_at, web_admin)
      SELECT $1, $2, $3, l.user_id, l.venue, $4, $5, now() + interval '5 minutes', $10
      FROM pos_member_links l JOIN pos_staff s ON s.id=l.staff_id
      WHERE l.user_id=$6 AND l.venue=$7 AND l.staff_id=$8 AND s.active AND s.pin=$9
      ON CONFLICT DO NOTHING RETURNING id`,
      [form.id, form.client_id, form.redirect_uri, form.code_challenge, digest(SECRET, code), user.id, b.venue, pair.data.id, b.pin, webAdmin]);
    if (!created.rowCount) return bad(res, 'access_denied', 403);
    res.json({ redirect: back(form.redirect_uri, { code, state: form.state }) });
  }));

  app.post(BASE + '/token', sso, requireDb, formBody, wrap(async (req, res) => {
    const b = req.body || {};
    if ((b.scope !== undefined && b.scope !== 'pos') || (b.resource !== undefined && b.resource !== RESOURCE))
      return bad(res, 'invalid_target');
    if (b.client_id !== HERMES && !validToken(b.client_id, 'epos_client_')) return bad(res, 'invalid_client', 401);
    const params = [b.client_id];
    let match;
    if (b.grant_type === 'authorization_code') {
      if (!validToken(b.code, 'epos_c_') || typeof b.redirect_uri !== 'string' ||
          typeof b.code_verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(b.code_verifier)) return bad(res, 'invalid_grant');
      match = 'g.code_hash=$4 AND g.redirect_uri=$5 AND g.challenge=$6';
      params.push(digest(SECRET, b.code), b.redirect_uri, crypto.createHash('sha256').update(b.code_verifier).digest('base64url'));
    } else if (b.grant_type === 'refresh_token') {
      if (!validToken(b.refresh_token, 'epos_r_')) return bad(res, 'invalid_grant');
      match = 'g.refresh_hash=$4';
      params.push(digest(SECRET, b.refresh_token));
    } else return bad(res, 'unsupported_grant_type');

    // One compare-and-swap consumes the code or previous refresh token across all instances.
    const access = random('epos_a_'), refresh = random('epos_r_');
    params.splice(1, 0, digest(SECRET, access), digest(SECRET, refresh));
    const { rows } = await q(`UPDATE pos_oauth_grants g SET code_hash=NULL, access_hash=$2,
      refresh_hash=$3, access_until=now()+interval '1 hour', expires_at=now()+interval '30 days'
      FROM pos_member_links l JOIN pos_staff s ON s.id=l.staff_id JOIN users u ON u.id=l.user_id
      WHERE l.user_id=g.user_id AND l.venue=g.venue AND s.active AND g.expires_at>now()
        AND g.client_id=$1 AND ${match} RETURNING g.venue, u.email`, params);
    if (!rows.length) return bad(res, 'invalid_grant');
    res.json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, scope: 'pos',
      refresh_token: refresh, venue: rows[0].venue, user: { email: rows[0].email || '' } });
  }));

  app.post(BASE + '/revoke', sso, requireDb, formBody, wrap(async (req, res) => {
    const { client_id, token } = req.body || {};
    if (typeof client_id !== 'string' || typeof token !== 'string' || token.length > 256) return bad(res);
    await q('DELETE FROM pos_oauth_grants WHERE client_id=$1 AND (access_hash=$2 OR refresh_hash=$2)',
      [client_id, digest(SECRET, token)]);
    res.sendStatus(200);
  }));
}

module.exports = { init, register, authorize };
