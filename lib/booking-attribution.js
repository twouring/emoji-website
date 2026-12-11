/* 預約歸因（KK 12/8：每個預約都要能被廣告與行銷追蹤）。
 * 四個子品牌的所有預約管道寫進同一張表 booking_attribution，排程日報與廣告優化只讀這張表：
 *   table  ＝ 訂位（在咖啡／三點水，官網 /reserve、品牌站 /book、會員 App）
 *   hire   ＝ 包場申請（四品牌包場表單；付款後補 paid_at）
 *   plan   ＝ 等等空間方案線上購買（Stripe Checkout 建立時記一筆，付款完成補 paid_at）
 *   lounge ＝ 約書旅入場／靜讀室線上購買（同上）
 *   event  ＝ 活動票券（App /e/<slug> Stripe 報名／加購；付款完成補 paid_at 並送 Purchase）
 * 來源取首次來源 cookie src（utm_source|utm_medium|utm_campaign，.emoji.tw 共用）；沒有就是 direct。
 * fbp／fbc／IP／UA 只為了付款完成時送 Meta Conversions API（延後的 Purchase 事件），送出後即清空 IP 與 UA。 */
'use strict';

const BRANDS = ['CAFE', 'BAR', 'STAY', 'REST', 'EMOJI'];
const KINDS = ['table', 'hire', 'plan', 'lounge', 'event'];

const SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS booking_attribution (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  brand TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'direct',
  medium TEXT NOT NULL DEFAULT '',
  campaign TEXT NOT NULL DEFAULT '',
  landing TEXT NOT NULL DEFAULT '',
  value_twd INT NOT NULL DEFAULT 0,
  fbp TEXT NOT NULL DEFAULT '',
  fbc TEXT NOT NULL DEFAULT '',
  ip TEXT,
  ua TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ,
  UNIQUE (kind, ref_id))`;

/* 包場 zone → 品牌代碼（lib/venue-fees.js HIRE_ZONES：CAFE／BAR／LOUNGE，其餘是等等空間分區） */
function hireBrand(zone, stayZones = {}) {
  if (zone === 'CAFE' || zone === 'BAR') return zone;
  if (zone === 'LOUNGE') return 'REST';
  if (zone && Object.prototype.hasOwnProperty.call(stayZones, zone)) return 'STAY';
  return 'EMOJI';
}

/* src cookie 字串（source|medium|campaign）→ 物件 */
function splitSrc(src) {
  const [source = '', medium = '', campaign = ''] = String(src || '').split('|');
  return { source: source || 'direct', medium, campaign };
}

const cookie = (req, name) => {
  const v = (req.headers?.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='));
  if (!v) return '';
  try { return decodeURIComponent(v.slice(name.length + 1)).slice(0, 200); } catch { return ''; }
};

/* 從請求取出歸因資料（純函式，方便測試） */
function fromRequest(req, src) {
  const s = splitSrc(src);
  return { ...s, landing: String(req.headers?.referer || '').slice(0, 300), fbp: cookie(req, '_fbp'), fbc: cookie(req, '_fbc'),
    ip: req.ip || null, ua: req.headers?.['user-agent'] ? String(req.headers['user-agent']).slice(0, 400) : null };
}

/* 記一筆預約；同一個 (kind, ref_id) 只記第一次。失敗只記 log，不影響預約本身。 */
async function record(q, { kind, brand, refId, value = 0, req, src, uid }) {
  if (!KINDS.includes(kind) || !refId) return null;
  const a = fromRequest(req || { headers: {} }, src);
  try {
    const r = await q(`INSERT INTO booking_attribution (id,kind,brand,ref_id,source,medium,campaign,landing,value_twd,fbp,fbc,ip,ua)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (kind,ref_id) DO NOTHING RETURNING id`,
    [uid(), kind, BRANDS.includes(brand) ? brand : 'EMOJI', String(refId), a.source, a.medium, a.campaign, a.landing,
      Math.max(0, Math.round(Number(value) || 0)), a.fbp, a.fbc, a.ip, a.ua]);
    return r.rows[0] || null;
  } catch (e) { console.error('[booking-attr]', e.message); return null; }
}

/* 付款完成：補 paid_at 與實收金額；只有第一次會回傳該列（冪等，webhook 與回跳重複呼叫不會重送事件） */
async function markPaid(q, { kind, refId, value }) {
  try {
    const r = await q(`UPDATE booking_attribution SET paid_at=now(), value_twd=COALESCE($3, value_twd)
      WHERE kind=$1 AND ref_id=$2 AND paid_at IS NULL RETURNING *`, [kind, String(refId), value == null ? null : Math.round(Number(value) || 0)]);
    const row = r.rows[0] || null;
    if (row) await q('UPDATE booking_attribution SET ip=NULL, ua=NULL WHERE id=$1', [row.id]);
    return row;
  } catch (e) { console.error('[booking-attr]', e.message); return null; }
}

/* 彙總：依 (kind, brand, source, medium, campaign)，只回數字 */
function summarize(rows) {
  const out = new Map();
  for (const r of rows) {
    const k = [r.kind, r.brand, r.source, r.medium, r.campaign].join('|');
    const o = out.get(k) || { kind: r.kind, brand: r.brand, source: r.source, medium: r.medium, campaign: r.campaign, bookings: 0, paid: 0, value_twd: 0 };
    o.bookings++;
    if (r.paid_at) { o.paid++; o.value_twd += Number(r.value_twd) || 0; }
    out.set(k, o);
  }
  return [...out.values()].sort((a, b) => b.bookings - a.bookings || b.value_twd - a.value_twd);
}

module.exports = { BRANDS, KINDS, SCHEMA_SQL, hireBrand, splitSrc, fromRequest, record, markPaid, summarize };
