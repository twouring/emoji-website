'use strict';
/* 會員個人 API 金鑰（KK 2026-12-30）：外部開發者／AI 代理用自己的言文字會員身分串接活動、場地、訂位。
 * 格式 emk_<43 字 base64url>；資料庫只存 SHA-256（member_api_keys.key_hash），明文只在建立當下回傳一次。
 * 權限＝該會員本人，但刻意「降級」：就算是管理員帳號產生的金鑰也不會有後台權限（role 最多 organizer），
 * 且只能打 ALLOW 列出的路徑；金鑰不能再產生金鑰、不能改撥款帳戶、不能轉讓會籍、不能換綁 Email／LINE。 */
const crypto = require('crypto');

const KEY_RE = /^emk_[A-Za-z0-9_-]{43}$/;
const MAX_ACTIVE = 5;
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const newKey = () => 'emk_' + crypto.randomBytes(32).toString('base64url');
const prefixOf = k => String(k).slice(0, 12);
const cleanName = v => String(v || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60);

/* 金鑰可用的路徑（method + path 正則）。沒列到的一律 403。 */
const ALLOW = [
  [/^POST$/, /^\/mcp\/?$/i],
  [/^POST$/, /^\/api\/dev\/mcp$/],
  [/^GET$/, /^\/api\/auth\/session$/],
  [/^GET$/, /^\/api\/(public|events(\/[^/]+)?|venue\/(schedule|notices)|venue-fee\/quote|stay\/availability|reservations\/slots|lounge\/plans)$/],
  [/^GET$/, /^\/api\/events\/[^/]+\/(ticket|receipt|orders|messages|notification-settings)$/],
  [/^(POST|DELETE)$/, /^\/api\/events\/[^/]+\/register$/],
  [/^POST$/, /^\/api\/events\/[^/]+\/(quote|ticket-options|feedback|join-online|verify)$/],
  [/^GET$/, /^\/api\/events\/[^/]+\/guests$/],
  [/^GET$/, /^\/api\/me\/(summary|registrations|reservations|event-applications|wallet|history|yan|payout-account)$/],
  [/^(POST)$/, /^\/api\/me\/(reservations|event-import)$/],
  [/^DELETE$/, /^\/api\/me\/reservations\/[^/]+$/],
  [/^GET$/, /^\/api\/organizer\/state$/],
  [/^POST$/, /^\/api\/event-applications(\/[^/]+\/deposit\/checkout|\/deposit\/verify)?$/],
  /* 活動管理（eventEditor 仍逐場查負責人／共同管理者；金鑰不會變成平台管理員） */
  [/^(GET|POST|PUT|PATCH|DELETE)$/, /^\/api\/admin\/events(\/[^/]+(\/.*)?)?$/],
];
const DENY = [
  /^\/api\/admin\/events\/[^/]+\/(integration\/key|revenue-share|settlements)(\/|$)/,   // 換金鑰、分潤、結算：只在網站上做
  /^\/api\/me\/api-keys(\/|$)/,
];
function allowed(method, path) {
  const m = String(method || '').toUpperCase(), p = String(path || '');
  if (DENY.some(re => re.test(p))) return false;
  if (m === 'PUT' && p === '/api/me/payout-account') return false;
  return ALLOW.some(([mr, pr]) => mr.test(m) && pr.test(p));
}

const DDL = [
  `CREATE TABLE IF NOT EXISTS member_api_keys (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL DEFAULT '',
    key_hash TEXT UNIQUE NOT NULL, key_prefix TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ)`,
  `CREATE INDEX IF NOT EXISTS member_api_keys_user_idx ON member_api_keys(user_id)`,
];

const view = r => ({ id: r.id, name: r.name, prefix: r.key_prefix, created_at: r.created_at, last_used_at: r.last_used_at || null });

async function list(q, userId) {
  return (await q(`SELECT id,name,key_prefix,created_at,last_used_at FROM member_api_keys WHERE user_id=$1 AND revoked_at IS NULL ORDER BY created_at DESC`, [userId])).rows.map(view);
}
/* 建立：回 {key, item}；超過上限丟 409 */
async function create(q, userId, name, uid) {
  const n = (await q(`SELECT COUNT(*)::int AS n FROM member_api_keys WHERE user_id=$1 AND revoked_at IS NULL`, [userId])).rows[0].n;
  if (n >= MAX_ACTIVE) { const e = new Error(`最多 ${MAX_ACTIVE} 把有效金鑰，請先撤銷不用的。`); e.status = 409; throw e; }
  const key = newKey(), id = uid('mk_');
  const row = (await q(`INSERT INTO member_api_keys(id,user_id,name,key_hash,key_prefix) VALUES($1,$2,$3,$4,$5) RETURNING id,name,key_prefix,created_at,last_used_at`,
    [id, userId, cleanName(name) || 'API 金鑰', hash(key), prefixOf(key)])).rows[0];
  return { key, item: view(row) };
}
async function revoke(q, userId, id) {
  return (await q(`UPDATE member_api_keys SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL RETURNING id`, [String(id || ''), userId])).rowCount > 0;
}
/* 驗證：回 {id,user_id} 或 null；順便記最後使用時間（10 分鐘內不重寫） */
async function lookup(q, token) {
  if (!KEY_RE.test(String(token || ''))) return null;
  const row = (await q(`SELECT id,user_id FROM member_api_keys WHERE key_hash=$1 AND revoked_at IS NULL`, [hash(token)])).rows[0];
  if (!row) return null;
  q(`UPDATE member_api_keys SET last_used_at=now() WHERE id=$1 AND (last_used_at IS NULL OR last_used_at<now()-interval '10 minutes')`, [row.id]).catch(() => {});
  return row;
}

module.exports = { KEY_RE, MAX_ACTIVE, hash, newKey, prefixOf, cleanName, allowed, DDL, list, create, revoke, lookup };
