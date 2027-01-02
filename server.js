/* =========================================================================
   言文字｜台灣人才聚落 — backend
   Express 同時提供前端靜態檔與 /api REST API；資料存 Postgres。
   開機自動建表 + （可選）種子；DB 未設定時優雅降級（API 回 503，前端照常）。
   ========================================================================= */
'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const multer = require('multer');
const { Pool } = require('pg');
const Stripe = require('stripe');
const {
  endsAtAfterActivation, deriveMemberAccess, pickEntitlementForQr,
  applyLazyAutoActivate, addMonthsUTC, autoActivateAt,
} = require('./lib/entitlements');
const { signAccessToken, verifyAccessToken } = require('./lib/access-token');
const { isAdminApiKey, ADMIN_API_KEY_MIN } = require('./lib/admin-key');
const posMcp = require('./lib/pos-mcp');
const unifiedMcp = require('./lib/unified-mcp');
const posMember = require('./lib/pos-member');
const posOauth = require('./lib/pos-oauth');
const posAdmin = require('./lib/pos-admin-tools');
// Process-local marker for the four validated website writes sent to our own loopback API.
const posAdminChannel = crypto.randomBytes(32).toString('hex');
const devKeys = require('./lib/dev-keys');   // 會員個人 API 金鑰 emk_（KK 12/30）
const devMcp = require('./lib/dev-mcp');     // 開發者 MCP /api/dev/mcp（KK 12/30）
const menuContent = require('./lib/menu-content');   // 內容管理員：POS／MCP 改菜單品項與照片（KK 11/15）   // 品牌 AI 代理串接 POS（MCP，KK 11/5）
const { SSO_TTL_MS, safeEqual, signToken: signSession, verifyToken: verifySession,
  PUBLIC_CONTENT_KEYS, rateLimit } = require('./lib/security');
const {embedOrigins}=require('./lib/event-embed');
const {richText,contentFileType}=require('./lib/event-rich-text');
const {normalizeBlast,blastAudienceSQL}=require('./lib/event-mailer');
const {normalizeTickets,selectTicket,ticketPrice,publicTickets,normalizeCoupons,discountPrice,normalizeTax,taxPrice,defaultTicket} = require('./lib/event-tickets');
const {eventCalendar,eventsCalendar,googleCalendarUrl} = require('./lib/event-calendar');
const {refundTotals}=require('./lib/event-refunds');
const {EVENT_TYPES:EVENT_WEBHOOK_TYPES,normalizeWebhook,sendWebhook}=require('./lib/event-webhooks');
const eventCredits=require('./lib/event-credits');
const revenueShare=require('./lib/revenue-share');
const {oauthUrl,meetingRequest,meetingResult}=require('./lib/event-meetings');
const eventWallets=require('./lib/event-wallets');
const eventCrypto=require('./lib/event-crypto');
const eventChannels=require('./lib/event-channels');
const tableOrders=require('./lib/table-orders');
const menuBrands=require('./lib/menu-per-brand');
const songs=require('./lib/songs');
const ktv=require('./lib/ktv');
const songTickets=require('./lib/song-tickets');
const serviceCalls=require('./lib/service-calls');
const guestNotices=require('./lib/guest-notices');
const orderFeedback=require('./lib/order-feedback');
const bugReports=require('./lib/bug-reports');
const tips=require('./lib/tips');
const yan=require('./lib/yan');
const memberTags=require('./lib/member-tags');
const line = require('./lib/line');
const { createLineService } = require('./lib/line-service');
const kitchenPrint=require('./lib/pos-kitchen-print');
const remotePrint=require('./lib/pos-remote-print');
const tableLive=require('./lib/table-live');
const ezpayInvoice=require('./lib/ezpay-invoice');
const accountingReport=require('./lib/accounting-report');
const linepay=require('./lib/linepay');
const linepayOffline=require('./lib/linepay-offline');
const ctbc=require('./lib/ctbc');
const posRegister=require('./lib/pos-register');
const posStaff=require('./lib/pos-staff');
const execBoard=require('./lib/exec-board');
const posLog=require('./lib/pos-log');
const posStay=require('./lib/pos-stay');
const posCapacity=require('./lib/stay-capacity');
const posSpace=require('./lib/pos-space');   // 營業情境：餐飲／空間（計時入場，KK 11/15）
const posInventory=require('./lib/pos-inventory');
const posPaymentMethods=require('./lib/pos-payment-methods');
const eventQuestions = require('./lib/event-questions');
const { eventSlug, normalizeEventInput, localizeEvent, normalizeAttribution } = require('./lib/events');
const { zoneSlots: zoneSlotsOf } = require('./lib/event-applications');
const entities = require('./lib/entities');
const { addonsText, normalizeEventApplication, safeHttpUrl, applicationDeposit, approvalVenueFee, venueLabel, applicationVenueText, venuesOfLocation } = require('./lib/event-applications');
const venueFees = require('./lib/venue-fees');
const partnersLib = require('./lib/partners');
const { sendMail, sendMailQuietly, NOTIFY_EMAIL } = require('./lib/mail');
const { checkoutProduct } = require('./lib/stay-zones');
const stayOnline = require('./lib/stay-online');
const { PLAN_PRICE_TWD, SALE_PLANS, RESIDENT_TERM_MONTHS, planIsForSale } = require('./lib/plans');
const { ASSIGNED_SEATS, ASSIGNED_PLANS, ASSIGNED_PEAK_TWD, OCCUPY_SQL, WALKIN_SQL, assignedPrice, assignedWindow, parseEntryAt, assertAssignedEntry, isPeakEntry, posAssignedItemId, isAssignedMenuItem } = require('./lib/assigned');
const { FEATURED_ID, eventPage, featuredEvent } = require('./lib/event-page');
const { sendPage, layoutMiddleware, composeEventMeta, resolvePublicHtml } = require('./lib/layout');
const ai = require('./lib/ai-referrals');
const crawlers = require('./lib/ai-crawlers');
const bookingAttr = require('./lib/booking-attribution');  // 預約歸因（KK 12/8）：四品牌所有預約管道的來源與付款
const { SPACE_SEED, missingSpaceSeedKeys } = require('./lib/space-content');
const publicRender = require('./lib/public-render');
const brands = require('./lib/brand-catalog');
const { publicText, publicContent, publicEventCopy } = require('./lib/public-copy');
const { assertSpaceImageFile, buildSafeSpaceFilename } = require('./lib/space-upload');
const { assertSocialImageFile, buildSafeSocialFilename, sniffImageType } = require('./lib/social-upload');
const { loadSocialSeedPosts } = require('./lib/social-seed');
const {
  MENU_CONTENT_KEY,
  loadMenuSeedRows,
  buildMenuSeedDoc,
  validateMenuSeedDoc,
  shouldWriteMenuSeed,
  stringifyMenuDoc,
} = require('./lib/menu-seed');

const PORT = process.env.PORT || 8080;
const PRICE = 35000;                    // 創始會費（固定）
const TARGET = 3500000;                 // 預收會費總額（100 名 × NT$35,000）
const MIN_TERM = 18, MAX_TERM = 18;     // 會籍期間固定 18 個月（term 以月計）
// 超級管理員：以 Google 帳號（email）認定，非代碼。超管可於後台指派其他管理員（users.is_admin）。
const POS_ACCOUNT_EMAIL = (process.env.POS_ACCOUNT_EMAIL || 'pos@emoji.tw').toLowerCase(); // 只有這個帳號登入過的裝置才能用員工 PIN
const SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || 'us@twouring.com').toLowerCase();
const SECRET = process.env.APP_SECRET || 'dev-insecure-secret-change-me';
const ACCESS_QR_SECRET = process.env.ACCESS_QR_SECRET || '';
const ACCESS_DOOR_SECRET = process.env.ACCESS_DOOR_SECRET || '';
const EVENT_QR_SECRET = process.env.EVENT_QR_SECRET || ACCESS_QR_SECRET;
// AI agent 管理金鑰：以 Authorization: Bearer <key> 取得超級管理員權限打 /api/admin/*。
// 等同超管密碼，僅存於環境變數、勿寫入前端；外洩即全後台淪陷，換金鑰即撤銷。
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || '';
// POS MCP 品牌金鑰版本：改值＝所有品牌金鑰作廢（金鑰由 APP_SECRET 衍生，不存 DB）
const POS_MCP_KEY_VERSION = process.env.POS_MCP_KEY_VERSION || 'v1';
// 會籍預售：限量 100 名，售罄不補
const MAX_PARTICIPANTS = Number(process.env.MAX_PARTICIPANTS || 100);
// ponytail: 未限活動名額仍需擋單筆資源耗盡；真有千人團體訂單再改批次寫入。
const MAX_EVENT_TICKETS_PER_ORDER = 1000;
// 個資加密金鑰（身分證字號等敏感欄位 at-rest 加密）；建議獨立設 PII_KEY，預設沿用 APP_SECRET 衍生
const PII_KEY = require('crypto').createHash('sha256').update(process.env.PII_KEY || SECRET).digest();
const EVENT_WEBHOOK_ALLOW_LOOPBACK=process.env.EVENT_WEBHOOK_ALLOW_LOOPBACK==='1'&&process.env.NODE_ENV!=='production';

if (SECRET === 'dev-insecure-secret-change-me') {
  // 正式環境 fail closed：session 簽章與 PII 加密金鑰皆由 APP_SECRET 衍生，預設值等同無保護
  if (process.env.NODE_ENV === 'production') { console.error('[fatal] APP_SECRET 未設定，正式環境拒絕啟動。'); process.exit(1); }
  console.warn('[warn] APP_SECRET 未設定，使用不安全的預設值，請於 Zeabur 設定 APP_SECRET。');
}
if (!ACCESS_QR_SECRET) console.warn('[warn] ACCESS_QR_SECRET 未設定，會員卡 QR 改用 APP_SECRET 簽章。');
if (!ACCESS_DOOR_SECRET) console.warn('[warn] ACCESS_DOOR_SECRET 未設定，access/scan 停用。');
if (!ADMIN_API_KEY) console.warn('[warn] ADMIN_API_KEY 未設定，AI agent 管理 API 停用（後台 Google 登入不受影響）。');
else if (ADMIN_API_KEY.length < ADMIN_API_KEY_MIN)
  console.warn(`[warn] ADMIN_API_KEY 長度不足 ${ADMIN_API_KEY_MIN} 字元，已忽略；請改用 openssl rand -hex 32 產生。`);

/* ---------- Stripe（開放購買；未設金鑰時 /api/checkout 回 503） ---------- */
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY, { timeout: 15000, maxNetworkRetries: 1 }) : null;
if (!stripe) console.warn('[warn] STRIPE_SECRET_KEY 未設定，購買功能停用（/api/checkout 回 503）。');
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
if (stripe && !STRIPE_WEBHOOK_SECRET) console.warn('[warn] STRIPE_WEBHOOK_SECRET 未設定，付費活動停用。');
if (!EVENT_QR_SECRET) console.warn('[warn] EVENT_QR_SECRET／ACCESS_QR_SECRET 未設定，活動票券 QR 停用。');
const MEMBERSHIP_START = process.env.MEMBERSHIP_START || '2026-11-01'; // 會籍起算＝開幕日（/api/commitments 與 Stripe 共用此單一來源）

/* ---------- Google 登入（會員 App 用；未設 GOOGLE_CLIENT_ID 時 /auth/google 回 503） ---------- */
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
// 站台對外網址，供 Google 導回 callback；本地測試設 PUBLIC_ORIGIN=http://localhost:8080
const SITE_BASE = (process.env.PUBLIC_ORIGIN || 'https://www.emoji.tw').replace(/\/$/, '');
// 服務角色：SERVICE_ROLE=admin 的服務只當後台（admin.emoji.tw）——自己處理 OAuth callback、不跑任何排程（排程由官網服務負責）；
// 未設定＝官網服務（www／pos），其 /admin 一律轉到 ADMIN_BASE；舊活動主入口 /organizer 已搬到會員 App（APP_BASE/host），任何網域一律 302 過去。兩個服務跑同一個 image、同一個 DB。
const ADMIN_MODE = process.env.SERVICE_ROLE === 'admin';
const RAILWAY_MODE = !!process.env.RAILWAY_ENVIRONMENT; // Railway 備援環境：不跑任何排程（見 boot()）
// 排程模式：CRON_MODE=scheduler 時程序內不啟動 node-cron／setInterval，改由 Cloud Scheduler 打 POST /internal/cron/*（帶 X-Cron-Secret）
// 觸發，Cloud Run 才能改成依請求計費、minScale=0。未設定＝原本的程序內排程。ADMIN_MODE／RAILWAY_MODE 兩種模式都不跑排程、端點也關閉。
const cronJobs = require('./lib/cron-jobs');
const CRON_SCHEDULER = process.env.CRON_MODE === 'scheduler';
const CRON_SECRET = process.env.CRON_SECRET || '';
// 排程由 Hermes 觸發（KK 2026-11-19：所有排程由 Hermes 負責）：後台系統設定 CRON_DRIVER=hermes（live，免重新部署）時，程序內 node-cron 全部跳過，
// 改由 Hermes 每分鐘打 POST /internal/cron/tick；密鑰取系統設定 CRON_SECRET（優先）或部署環境變數。改回 app 即恢復程序內排程。
const hermesDriven = () => process.env.CRON_DRIVER === 'hermes';
const cronSecret = () => process.env.CRON_SECRET || CRON_SECRET;
const hub = require('./lib/hub');
// 後台對外網址：寄給員工／主辦的後台連結、官網轉後台都用這個
const ADMIN_BASE = (process.env.ADMIN_ORIGIN || 'https://admin.emoji.tw').replace(/\/$/, '');
// 會員 App 對外網址（app.emoji.tw）：登入／LINE 綁定／會籍付款完成後一律導回這裡；官網不再有會員頁
const APP_BASE = (process.env.APP_ORIGIN || 'https://app.emoji.tw').replace(/\/$/, '');
// 本服務自己的對外網址：OAuth callback、state cookie、Email 登入連結都必須落在同一個 host 才讀得到 cookie
const OWN_BASE = ADMIN_MODE ? ADMIN_BASE : SITE_BASE;
const hostOf = u => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
const SITE_HOST = hostOf(SITE_BASE), OWN_HOST = hostOf(OWN_BASE);
const GOOGLE_REDIRECT_URI = OWN_BASE + '/auth/google/callback';
const GOOGLE_MEET_CLIENT_ID = process.env.GOOGLE_MEET_CLIENT_ID || '';
const GOOGLE_MEET_CLIENT_SECRET = process.env.GOOGLE_MEET_CLIENT_SECRET || '';
const GOOGLE_MEET_REDIRECT_URI = OWN_BASE + '/integrations/google-meet/callback';
const ZOOM_CLIENT_ID = process.env.ZOOM_CLIENT_ID || '';
const ZOOM_CLIENT_SECRET = process.env.ZOOM_CLIENT_SECRET || '';
const ZOOM_REDIRECT_URI = OWN_BASE + '/integrations/zoom/callback';
if (!GOOGLE_CLIENT_ID) console.warn('[warn] GOOGLE_CLIENT_ID 未設定，Google 登入停用（/auth/google 回 503）。');
// 允許的登入完成導回目標與 CORS 來源（官網子網域），防 open redirect；逗號分隔可覆寫
// 官網與後台自己的 origin 一律納入（環境變數漏列 admin.emoji.tw 曾讓後台登入後被退回 /member）
// 單一登入（sso.emoji.tw）：言文字會員帳號的中央登入點。sso.emoji.tw 自己的 cookie（host-only）記住「這個瀏覽器登入的是誰」，
// 各站（app／pos／admin／www／各品牌站）沒有 token 時導到 /authorize 取一張自己的 session token（以 #token= 帶回）。
const SSO_BASE = (process.env.SSO_ORIGIN || 'https://sso.emoji.tw').replace(/\/$/, '');
const SSO_HOSTS = [hostOf(SSO_BASE)].filter(Boolean);
const isSsoHost = req => SSO_HOSTS.includes(String(req.hostname || '').toLowerCase());
// 子品牌獨立站 host → 頁面 slug（public/brand-sites/<slug>.html）；BRAND_HOST_OWN＝這些子網域自己提供的路徑（資源與 API）
const BRAND_HOSTS = { 'atcafe.emoji.tw': 'at-cafe', '3am.emoji.tw': '3am', 'staysquare.emoji.tw': 'stay-square', 'restbook.emoji.tw': 'rest-book' };
const WEB_ORIGINS = [...new Set([...(process.env.WEB_ORIGINS ||
  'https://www.emoji.tw,https://emoji.tw,https://pos.emoji.tw,https://admin.emoji.tw,https://app.emoji.tw,http://localhost:5500,http://127.0.0.1:5500')
  .split(',').map(s => s.trim()).filter(Boolean), SITE_BASE, ADMIN_BASE, APP_BASE,
  // 掃碼點餐分店網域（atcafe／3am.emoji.tw/order）：會員登入完成要能導回點餐頁
  ...Object.values(tableOrders.ORDER_HOSTS).map(h => 'https://' + h),
  // SSO 與各品牌站：登入完成都可以導回
  SSO_BASE, ...Object.keys(BRAND_HOSTS).map(h => 'https://' + h),
  // KTV（言文字系統，不分品牌）：登入完成導回
  ...(process.env.KTV_HOSTS || 'ktv.emoji.tw').split(',').map(s => 'https://' + s.trim().toLowerCase()).filter(s => s.length > 8)])];
// 平板 POS 子站（pos.emoji.tw）：同一支服務依 host 分流到 public/pos.html；逗號分隔可覆寫
const POS_HOSTS = (process.env.POS_HOSTS || 'pos.emoji.tw').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const isPosHost = req => POS_HOSTS.includes(String(req.hostname || '').toLowerCase());
// KTV 子站（ktv.emoji.tw，KK 11/6）：點歌從 POS 抽出成獨立系統，屬言文字、不分品牌；同一支服務依 host 回 public/ktv.html
const KTV_HOSTS = (process.env.KTV_HOSTS || 'ktv.emoji.tw').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const isKtvHost = req => KTV_HOSTS.includes(String(req.hostname || '').toLowerCase());
const KTV_BASE = 'https://' + KTV_HOSTS[0];
// 後台子網域（admin.emoji.tw）：同一支服務依 host 把首頁導到 /admin；逗號分隔可覆寫
// 消費者 App 子站（app.emoji.tw）：同一支服務依 host 分流，首頁就是會員 PWA（public/m.html）；逗號分隔可覆寫
const APP_HOSTS = (process.env.APP_HOSTS || 'app.emoji.tw').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const isAppHost = req => APP_HOSTS.includes(String(req.hostname || '').toLowerCase());
// App 子站只提供 PWA 本身、API、登入與必要靜態檔；其餘頁面（活動、官網）一律回官網，避免兩個網域出現重複內容
// /host、/host/<eventId>：會員在 App 主辦活動（列表／單場管理），同樣回 m.html 由前端路由
// /e/<slug>：活動報名頁（規格 v2 §4.1：報名一律在 App），由下方 /e/:slug 路由回 m.html（可訪客瀏覽與報名）
// 同一組實景相簿供官網、會員與櫃檯使用，只放行這組靜態資源。
const STAY_GALLERY_ASSET = /^\/brand-sites\/(?:stay-area-(?:photos\.js|gallery\.(?:css|js))|assets\/stay\/gallery\/stay-[\w-]+\.webp)$/;
const APP_HOST_OWN = /^\/($|index\.html$|host($|\/)|e\/[^/]+\/?$|m-host\.js$|m-event\.js$|event-rich\.css$|pixel\.js$|m($|\/|\.webmanifest$|-sw\.js$|-icon-)|order\/?$|ktv\/?$|menu-lib\.js$|order-lib\.js$|song-picks\.js$|line-handoff\.js$|sso-client\.js$|event-push-sw\.js$|sfx\/|uploads\/|api\/|auth\/|vendor\/|favicon|logo\.png$|cis\/assets\/|brand-sites\/stay-entry\.js$|brand-sites\/assets\/[\w-]+-avatar\.webp$)/;
// 會員 App 活動頁網址：APP_BASE/e/<slug>，可帶 lang（en/ja）與額外查詢字串（例：result=paid&s=…）；Stripe 的 {CHECKOUT_SESSION_ID} 佔位符不可編碼
const appEventUrl = (slug, lang, extra) => {
  const qs = [['en', 'ja'].includes(lang) ? 'lang=' + lang : '', extra || ''].filter(Boolean).join('&');
  return APP_BASE + '/e/' + encodeURIComponent(slug) + (qs ? '?' + qs : '');
};
// admin 子網域／後台服務只提供：後台 SPA、API、登入與 OAuth callback、Email 登入頁、簽到工作台、後台用到的模擬頁、
// puppeteer 本機截圖頁（IG／LINE 圖文選單），以及靜態資源（任何 .css/.js/圖檔/字型與資源目錄）
const ADMIN_HOST_OWN = /^\/(admin($|\/|\.html$)|api\/|auth\/|integrations\/|internal\/|event-(login|checkin)\.html$|access-mock(\.html)?$|ig-render\.html$|line-richmenu\.html$|robots\.txt$|vendor\/|cis\/|stylebook\/|uploads\/|ig-media\/|fonts?\/|[^/]+\.(css|js|mjs|map|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|json|webmanifest)$)/;
const BRAND_HOST_OWN = /^\/(api\/|vendor\/|cis\/(assets|brands\/assets|logo|moji)\/|cis\/brands\/styles\.css$|assets\/|brand-sites\/|ig-media\/|uploads\/|fonts?\/|[^/]+\.(css|js|svg|png|jpe?g|webp|ico|woff2?)$)/;
const ADMIN_HOSTS = (process.env.ADMIN_HOSTS || 'admin.emoji.tw').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const isAdminHost = req => ADMIN_HOSTS.includes(String(req.hostname || '').toLowerCase());
const DEFAULT_MEMBER_URL = (process.env.MEMBER_URL || APP_BASE + '/');
function safeRedirect(u) {
  try { return WEB_ORIGINS.includes(new URL(u).origin) ? u : null; } catch { return null; }
}

/* ---------- DB ---------- */
const connStr = process.env.DATABASE_URL || process.env.POSTGRES_CONNECTION_STRING || '';
function poolConfig() {
  // SSL：Zeabur 內網 Postgres 不需 SSL（預設關閉，不會停用任何驗證）。
  // 託管型外部 DB 需要 SSL 時：設 PGSSL=true（完整驗證憑證）；
  // 僅當憑證鏈無法驗證、且你信任該網路時，才用 PGSSL=relax（放寬驗證）。
  let ssl = false;
  if (process.env.PGSSL === 'true') ssl = true;
  else if (process.env.PGSSL === 'relax') ssl = { rejectUnauthorized: false };
  if (connStr) return { connectionString: connStr, ssl };
  // 退而求其次：用個別環境變數組裝（相容 Zeabur POSTGRES_* 與標準 PG*）
  const host = process.env.POSTGRES_HOST || process.env.PGHOST;
  if (!host) return null;
  return {
    host,
    port: Number(process.env.POSTGRES_PORT || process.env.PGPORT || 5432),
    user: process.env.POSTGRES_USERNAME || process.env.POSTGRES_USER || process.env.PGUSER,
    password: process.env.POSTGRES_PASSWORD || process.env.PGPASSWORD,
    database: process.env.POSTGRES_DATABASE || process.env.POSTGRES_DB || process.env.PGDATABASE,
    ssl,
  };
}
const cfg = poolConfig();
const pool = cfg ? new Pool({ ...cfg, connectionTimeoutMillis: 5000, statement_timeout: 15000 }) : null;
let dbReady = false;
const q = (text, params) => pool.query(text, params);

/* ---------- 日期工具 ---------- */
function addMonthsISO(iso, m) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + m);
  return d.toISOString().slice(0, 10);
}
const todayISO = () => new Date().toISOString().slice(0, 10);
const uid = (p = '') => p + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
const certNo = seq => 'TTHM-2026-' + String(seq).padStart(3, '0');

/* ---------- 敏感個資 at-rest 加密（AES-256-GCM） ---------- */
function decPII(v) {
  if (!v || typeof v !== 'string' || !v.startsWith('enc:')) return v;
  try {
    const raw = Buffer.from(v.slice(4), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', PII_KEY, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch (e) { return '***'; }
}
function encSecret(value){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',PII_KEY,iv),body=Buffer.concat([c.update(value,'utf8'),c.final()]);return 'enc:'+Buffer.concat([iv,c.getAuthTag(),body]).toString('base64');}
const pubUser = u => u ? { ...u, id_no: decPII(u.id_no) } : u;

/* ---------- migrate + seed ---------- */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS bonds (
  id TEXT PRIMARY KEY,
  project_name TEXT,
  target_amount BIGINT,
  interest_rate NUMERIC,
  min_term INT, max_term INT,
  status TEXT,
  progress INT
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT, email TEXT, phone TEXT,
  invite_code TEXT UNIQUE,
  id_no TEXT, address TEXT, bank TEXT,
  status TEXT, can_view BOOLEAN DEFAULT true,
  is_admin BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS commitments (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  amount BIGINT, interest_rate NUMERIC, term_years INT,
  start_date DATE, maturity_date DATE,
  contract_status TEXT, payment_status TEXT, membership_status TEXT,
  cert_no TEXT UNIQUE, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  commitment_id TEXT REFERENCES commitments(id) ON DELETE CASCADE,
  type TEXT, amount BIGINT,
  due_date DATE, paid_date DATE, status TEXT
);
CREATE TABLE IF NOT EXISTS updates (
  id TEXT PRIMARY KEY,
  title TEXT, content TEXT, type TEXT,
  visible_to TEXT DEFAULT 'all',
  published_at DATE
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  slug TEXT,
  title TEXT, description TEXT, location TEXT,
  starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ,
  capacity INT DEFAULT 0,               -- 0 = 不限名額
  price_twd INT NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public', -- public / private / members
  status TEXT DEFAULT '報名中',          -- 草稿 / 報名中 / 已結束
  checkin_mode TEXT NOT NULL DEFAULT 'standard',
  checkin_mode_locked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS event_applications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id UUID NOT NULL,
  request_hash TEXT NOT NULL,
  community_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
  attendees INT NOT NULL CHECK (attendees BETWEEN 1 AND 10000),
  requirements TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'community' CHECK (kind IN ('community','business')),
  venue TEXT NOT NULL DEFAULT '3F' CHECK (venue IN ('1F','2F','3F','4F')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT,
  consent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, request_id)
);
CREATE INDEX IF NOT EXISTS event_applications_created_idx ON event_applications(created_at DESC);
CREATE TABLE IF NOT EXISTS event_application_updates (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL REFERENCES event_applications(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('submitted','approved','rejected','update')),
  message TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT '',
  mail_state TEXT NOT NULL DEFAULT 'queued' CHECK (mail_state IN ('queued','processing','retry','sent','failed')),
  mail_attempts INT NOT NULL DEFAULT 0,
  mail_resends INT NOT NULL DEFAULT 0,
  mail_next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  mail_sent_at TIMESTAMPTZ,
  mail_provider_id TEXT,
  mail_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_application_updates_app_idx ON event_application_updates(application_id, created_at);
CREATE INDEX IF NOT EXISTS event_application_updates_due_idx ON event_application_updates(mail_next_attempt_at) WHERE mail_state IN ('queued','processing','retry');
CREATE TABLE IF NOT EXISTS admin_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  status INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_logs_created_idx ON admin_logs(created_at DESC);
CREATE TABLE IF NOT EXISTS dining_reservations (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,
  reserve_date DATE NOT NULL,
  reserve_time TEXT NOT NULL,
  period TEXT NOT NULL,
  party_size INT NOT NULL CHECK (party_size BETWEEN 1 AND 50),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  lang TEXT NOT NULL DEFAULT 'zh',
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('new','confirmed','cancelled','no_show')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS dining_reservations_date_idx ON dining_reservations(reserve_date, reserve_time);
CREATE INDEX IF NOT EXISTS dining_reservations_created_idx ON dining_reservations(created_at DESC);
CREATE TABLE IF NOT EXISTS event_regs (
  id TEXT PRIMARY KEY,
  event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  note TEXT,
  entry_source TEXT NOT NULL DEFAULT 'self_service',
  status TEXT NOT NULL DEFAULT 'registered', -- pending_payment / registered / refunded / cancelled / expired
  amount_due INT NOT NULL DEFAULT 0,
  amount_paid INT NOT NULL DEFAULT 0,
  stripe_session_id TEXT,
  stripe_payment_intent_id TEXT,
  checkout_expires_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  stripe_refund_id TEXT,
  checked_in_at TIMESTAMPTZ,
  checked_in_by TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (event_id, user_id)
);
CREATE TABLE IF NOT EXISTS entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL,
  source TEXT,
  source_id TEXT,
  purchased_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  activated_at TIMESTAMPTZ,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (source, source_id)
);
CREATE INDEX IF NOT EXISTS entitlements_user_idx ON entitlements(user_id);
CREATE TABLE IF NOT EXISTS pos_membership_grants (
  request_id TEXT PRIMARY KEY,
  entitlement_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('day_4h','day_12h','month','quarter','year')),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 80),
  operator_id TEXT NOT NULL,
  operator_name TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS pos_membership_grants_user_idx ON pos_membership_grants(user_id,created_at DESC);
-- Append-only audit: even deleting an entitlement/account must not erase grant evidence.
CREATE OR REPLACE FUNCTION reject_pos_membership_grant_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'pos_membership_grants is append-only'; END;
$$;
DROP TRIGGER IF EXISTS pos_membership_grants_immutable ON pos_membership_grants;
CREATE TRIGGER pos_membership_grants_immutable BEFORE UPDATE OR DELETE ON pos_membership_grants FOR EACH ROW EXECUTE FUNCTION reject_pos_membership_grant_change();
CREATE TABLE IF NOT EXISTS access_scans (
  id TEXT PRIMARY KEY,
  entitlement_id TEXT REFERENCES entitlements(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  token_iat INT,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (entitlement_id, token_iat)
);
CREATE TABLE IF NOT EXISTS site_content (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL DEFAULT 'ig',
  post_type TEXT NOT NULL DEFAULT 'image',
  status TEXT NOT NULL DEFAULT 'draft',
  title TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  caption_en TEXT NOT NULL DEFAULT '',
  caption_ja TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '',
  pages JSONB NOT NULL DEFAULT '[]',
  images JSONB NOT NULL DEFAULT '[]',
  scheduled_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  external_url TEXT NOT NULL DEFAULT '',
  series TEXT NOT NULL DEFAULT '',
  phase TEXT NOT NULL DEFAULT '',
  cta TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT '',
  metrics JSONB NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS social_posts_sched_idx ON social_posts(scheduled_at);
CREATE TABLE IF NOT EXISTS ig_assets (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  used_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ad_campaigns (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL DEFAULT '',
  layer TEXT NOT NULL DEFAULT 'awareness',
  status TEXT NOT NULL DEFAULT 'planned',
  start_date DATE,
  end_date DATE,
  budget INT NOT NULL DEFAULT 0,
  spent INT NOT NULL DEFAULT 0,
  metrics JSONB NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS utm_hits (
  day DATE NOT NULL,
  source TEXT NOT NULL,
  medium TEXT NOT NULL DEFAULT '',
  campaign TEXT NOT NULL DEFAULT '',
  hits INT NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source, medium, campaign)
);
CREATE TABLE IF NOT EXISTS chatgpt_map_clicks (
  day DATE NOT NULL, brand TEXT NOT NULL, campaign TEXT NOT NULL,
  clicks INT NOT NULL DEFAULT 0, PRIMARY KEY (day,brand,campaign)
);
CREATE TABLE IF NOT EXISTS openai_pass_consent (
  ref_id TEXT PRIMARY KEY, lang TEXT NOT NULL CHECK (lang IN ('zh','en','ja')),
  sealed TEXT NOT NULL, retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now()+interval '24 hours'
);
`;

async function migrate() {
  await q(SCHEMA_SQL);
  // 既有 DB 補欄位：管理員旗標（超管以 Google email 認定，其餘管理員存此旗標）
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_password_hash TEXT`);
  await q(`CREATE TABLE IF NOT EXISTS admin_password_attempts (
    bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL)`);
  await q(`CREATE INDEX IF NOT EXISTS admin_password_attempts_expiry ON admin_password_attempts(expires_at)`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT false`);
  await q(`CREATE TABLE IF NOT EXISTS email_login_tokens (
    token_hash TEXT PRIMARY KEY,email TEXT NOT NULL,name TEXT NOT NULL,redirect TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),expires_at TIMESTAMPTZ NOT NULL,used_at TIMESTAMPTZ)`);
  await q(`CREATE INDEX IF NOT EXISTS email_login_recent ON email_login_tokens(email,created_at)`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_event_organizer BOOLEAN NOT NULL DEFAULT false`);
  // 後台品牌子帳號：NULL＝言文字管理員（全部）；否則為逗號分隔的品牌清單（如 CAFE,BAR），只看得到這些品牌的後台
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_brand TEXT`);
  await q(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_admin_brand_check`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ`);
  // 會員身分標籤（KK 11/19，lib/member-tags.js）：staff／shareholder／partner，NULL＝一般會員
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS member_tag TEXT`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS message_channel TEXT NOT NULL DEFAULT 'sms'`);
  await q(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_message_channel_check`);
  await q(`ALTER TABLE users ADD CONSTRAINT users_message_channel_check CHECK(message_channel IN ('sms','whatsapp'))`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS owner_id TEXT REFERENCES users(id) ON DELETE SET NULL`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS checkin_mode TEXT NOT NULL DEFAULT 'standard'`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS checkin_mode_locked BOOLEAN NOT NULL DEFAULT false`);
  await q(`ALTER TABLE events DROP CONSTRAINT IF EXISTS events_checkin_mode_check`);
  await q(`ALTER TABLE events ADD CONSTRAINT events_checkin_mode_check CHECK(checkin_mode IN ('standard','express'))`);
  await q(`CREATE TABLE IF NOT EXISTS event_hosts (
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    email TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
    is_visible BOOLEAN NOT NULL DEFAULT false, can_manage BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY(event_id,email))`);
  await q(`ALTER TABLE event_hosts ADD COLUMN IF NOT EXISTS can_checkin BOOLEAN NOT NULL DEFAULT false`);
  await q(`ALTER TABLE event_hosts ADD COLUMN IF NOT EXISTS checkin_ticket_ids JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await q(`CREATE INDEX IF NOT EXISTS event_hosts_email_idx ON event_hosts(email) WHERE can_manage=true`);
  await q(`CREATE TABLE IF NOT EXISTS event_notification_preferences (
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 blasts BOOLEAN NOT NULL DEFAULT true,reminders BOOLEAN NOT NULL DEFAULT true,feedback BOOLEAN NOT NULL DEFAULT true,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(event_id,user_id))`);
  await q(`ALTER TABLE event_notification_preferences ADD COLUMN IF NOT EXISTS channels JSONB NOT NULL DEFAULT '{"blasts":{"email":true,"text":true,"push":true},"reminders":{"email":true,"text":true,"push":true},"feedback":{"email":true,"text":false,"push":false}}'::jsonb`);
  await q(`CREATE TABLE IF NOT EXISTS event_feedback (
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id),
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),comment TEXT NOT NULL DEFAULT '',updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(event_id,user_id))`);
  await q(`CREATE TABLE IF NOT EXISTS event_messages (
    id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,body TEXT NOT NULL,audience TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'draft',
    send_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS event_deliveries (
    id TEXT PRIMARY KEY,message_id TEXT NOT NULL REFERENCES event_messages(id) ON DELETE CASCADE,
    email TEXT NOT NULL,subject TEXT NOT NULL,body TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'queued',
    provider_id TEXT,next_attempt_at TIMESTAMPTZ NOT NULL,first_attempt_at TIMESTAMPTZ,last_error TEXT,
    UNIQUE(message_id,email))`);
  await q(`CREATE TABLE IF NOT EXISTS event_delivery_events (
    id TEXT PRIMARY KEY,provider_id TEXT NOT NULL,event_type TEXT NOT NULL,occurred_at TIMESTAMPTZ NOT NULL)`);
  await q(`CREATE INDEX IF NOT EXISTS event_delivery_events_provider ON event_delivery_events(provider_id,occurred_at)`);
  await q(`CREATE TABLE IF NOT EXISTS event_views (
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,day DATE NOT NULL,
    source TEXT NOT NULL DEFAULT '',campaign TEXT NOT NULL DEFAULT '',views INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(event_id,day,source,campaign))`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS coupons JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS coupon_snapshot JSONB`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS tax_snapshot JSONB`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS event_details JSONB NOT NULL DEFAULT '{}'::jsonb`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS tickets JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1`);
  // Existing bookings must not receive surprise confirmation emails after deployment.
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS confirmation_queued BOOLEAN NOT NULL DEFAULT true`);
  await q(`ALTER TABLE event_regs ALTER COLUMN confirmation_queued SET DEFAULT false`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'zh'`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS attribution JSONB NOT NULL DEFAULT '{}'::jsonb`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS capture_required BOOLEAN NOT NULL DEFAULT false`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS authorization_expires_at TIMESTAMPTZ`);
  await q(`CREATE TABLE IF NOT EXISTS event_online_joins (
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    first_joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),last_joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),clicks INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(event_id,user_id))`);
  await q(`CREATE TABLE IF NOT EXISTS event_visitors (
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,visitor_hash TEXT NOT NULL,day DATE NOT NULL,
    first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(event_id,visitor_hash,day))`);
  await q(`ALTER TABLE event_deliveries ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await q(`ALTER TABLE event_messages ADD COLUMN IF NOT EXISTS registration_id TEXT`);
  await q(`ALTER TABLE event_messages ADD COLUMN IF NOT EXISTS ticket_version INTEGER`);
  await q(`ALTER TABLE event_messages ADD COLUMN IF NOT EXISTS expected_status TEXT`);
  await q(`ALTER TABLE event_messages ADD COLUMN IF NOT EXISTS body_html TEXT NOT NULL DEFAULT ''`);
  await q(`ALTER TABLE event_deliveries ADD COLUMN IF NOT EXISTS body_html TEXT NOT NULL DEFAULT ''`);
  await q(`ALTER TABLE event_deliveries ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'email'`);
  await q(`ALTER TABLE event_deliveries ADD COLUMN IF NOT EXISTS provider_channel TEXT`);
  await q(`ALTER TABLE event_deliveries ADD COLUMN IF NOT EXISTS recipient TEXT`);
  await q(`ALTER TABLE event_deliveries ADD COLUMN IF NOT EXISTS push_subscription JSONB`);
  await q(`UPDATE event_deliveries SET recipient=email WHERE recipient IS NULL`);
  await q(`ALTER TABLE event_deliveries ALTER COLUMN recipient SET NOT NULL`);
  await q(`ALTER TABLE event_deliveries DROP CONSTRAINT IF EXISTS event_deliveries_message_id_email_key`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS event_deliveries_message_recipient_channel ON event_deliveries(message_id,recipient,channel)`);
  await q(`CREATE TABLE IF NOT EXISTS event_push_subscriptions (
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,endpoint TEXT NOT NULL UNIQUE,subscription JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),last_used_at TIMESTAMPTZ)`);
  /* 館內公告推播（KK 12/19）：會員開關與語言；每則公告每階段（eve 前一晚／day 當天）只推一次 */
  await q(`CREATE TABLE IF NOT EXISTS venue_notice_prefs (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,enabled BOOLEAN NOT NULL DEFAULT true,lang TEXT NOT NULL DEFAULT 'zh',updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS venue_notice_pushes (notice_id TEXT NOT NULL,stage TEXT NOT NULL,date DATE NOT NULL,sent INT NOT NULL DEFAULT 0,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(notice_id,stage,date))`);
  await q(`ALTER TABLE event_messages ADD COLUMN IF NOT EXISTS audiences JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await q(`ALTER TABLE event_messages ADD COLUMN IF NOT EXISTS ticket_ids JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await q(`CREATE TABLE IF NOT EXISTS event_attendees (
    id TEXT PRIMARY KEY,registration_id TEXT NOT NULL REFERENCES event_regs(id) ON DELETE CASCADE,
    name TEXT NOT NULL,email TEXT NOT NULL,ordinal INTEGER NOT NULL DEFAULT 0,
    checked_in_at TIMESTAMPTZ,checked_in_by TEXT)`);
  await q(`ALTER TABLE event_attendees ADD COLUMN IF NOT EXISTS show_name BOOLEAN NOT NULL DEFAULT false`);
  await q(`CREATE TABLE IF NOT EXISTS event_ticket_orders (
    id TEXT PRIMARY KEY,registration_id TEXT NOT NULL REFERENCES event_regs(id),ticket_version INTEGER NOT NULL,
    ticket_snapshot JSONB,quantity INTEGER NOT NULL,attendees JSONB NOT NULL DEFAULT '[]'::jsonb,
    amount_due INTEGER NOT NULL,amount_paid INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL,
    stripe_session_id TEXT,stripe_payment_intent_id TEXT,expires_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`ALTER TABLE event_attendees ADD COLUMN IF NOT EXISTS order_id TEXT REFERENCES event_ticket_orders(id)`);
  await q(`ALTER TABLE event_ticket_orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ`);
  await q(`ALTER TABLE event_ticket_orders ADD COLUMN IF NOT EXISTS tax_snapshot JSONB`);

  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS refund_status TEXT`);
  await q(`CREATE TABLE IF NOT EXISTS event_refunds (
    id TEXT PRIMARY KEY,registration_id TEXT NOT NULL REFERENCES event_regs(id),payment_intent TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(amount>0),status TEXT NOT NULL,request_id TEXT UNIQUE,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS event_settlements (
    id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    amount_twd INTEGER NOT NULL CHECK(amount_twd>0),status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','paid','cancelled')),
    due_on DATE NOT NULL,reference TEXT NOT NULL DEFAULT '',note TEXT NOT NULL DEFAULT '',created_by TEXT,
    paid_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS event_settlements_event_idx ON event_settlements(event_id,created_at DESC)`);
  await q(`INSERT INTO event_refunds(id,registration_id,payment_intent,amount,status)
    SELECT stripe_refund_id,id,stripe_payment_intent_id,amount_paid*100,COALESCE(refund_status,'succeeded') FROM event_regs
    WHERE stripe_refund_id IS NOT NULL AND stripe_payment_intent_id IS NOT NULL AND amount_paid>0
    AND NOT EXISTS(SELECT 1 FROM event_refunds f WHERE f.payment_intent=event_regs.stripe_payment_intent_id) ON CONFLICT DO NOTHING`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS ticket_version INTEGER NOT NULL DEFAULT 1`);
  await q(`CREATE TABLE IF NOT EXISTS event_registration_history (
    id BIGSERIAL PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    registration_id TEXT NOT NULL,user_id TEXT NOT NULL,snapshot JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS ticket_snapshot JSONB`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS answers JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS wallet_chain TEXT`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS wallet_address TEXT`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS solana_wallet_address TEXT`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS nft_contract TEXT`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS nft_token_id TEXT`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS event_regs_wallet_unique ON event_regs(event_id,wallet_chain,wallet_address) WHERE wallet_address IS NOT NULL`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS event_regs_solana_wallet_unique ON event_regs(event_id,solana_wallet_address) WHERE solana_wallet_address IS NOT NULL`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS event_regs_nft_unique ON event_regs(event_id,nft_contract,nft_token_id) WHERE nft_token_id IS NOT NULL`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS registration_settings JSONB NOT NULL DEFAULT '{}'::jsonb`);
  await q(`CREATE TABLE IF NOT EXISTS event_activity (
    id BIGSERIAL PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    registration_id TEXT,actor_id TEXT,action TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS event_wallet_issues (
    provider TEXT NOT NULL CHECK(provider IN ('apple','google')),serial TEXT NOT NULL,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    language TEXT NOT NULL DEFAULT 'zh',updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),last_sync_at TIMESTAMPTZ,last_error TEXT,
    PRIMARY KEY(provider,serial))`);
  await q(`CREATE TABLE IF NOT EXISTS event_apple_devices (
    device_id TEXT NOT NULL,provider TEXT NOT NULL DEFAULT 'apple' CHECK(provider='apple'),serial TEXT NOT NULL,push_token TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),last_notified_at TIMESTAMPTZ,
    PRIMARY KEY(device_id,serial),FOREIGN KEY(provider,serial) REFERENCES event_wallet_issues(provider,serial) ON DELETE CASCADE)`);
  await q(`CREATE INDEX IF NOT EXISTS event_apple_devices_serial_idx ON event_apple_devices(serial)`);
  for (const sql of devKeys.DDL) await q(sql);
  await q(`CREATE TABLE IF NOT EXISTS event_api_keys (
    event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,key_hash TEXT UNIQUE NOT NULL,key_prefix TEXT NOT NULL,
    created_by TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS event_webhooks (
    id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,url TEXT NOT NULL,secret TEXT NOT NULL,
    events JSONB NOT NULL DEFAULT '[]'::jsonb,state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','paused')),
    created_by TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS event_webhooks_event_idx ON event_webhooks(event_id,state)`);
  await q(`CREATE TABLE IF NOT EXISTS event_webhook_deliveries (
    id TEXT PRIMARY KEY,webhook_id TEXT NOT NULL REFERENCES event_webhooks(id) ON DELETE CASCADE,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,payload JSONB NOT NULL,state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','processing','retry','delivered','failed')),
    attempts INTEGER NOT NULL DEFAULT 0,next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),response_status INTEGER,last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),delivered_at TIMESTAMPTZ)`);
  await q(`CREATE INDEX IF NOT EXISTS event_webhook_due_idx ON event_webhook_deliveries(state,next_attempt_at)`);
  await q(`CREATE TABLE IF NOT EXISTS event_meeting_connections (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,provider TEXT NOT NULL CHECK(provider IN ('google-meet','zoom')),
    access_token TEXT NOT NULL,refresh_token TEXT NOT NULL DEFAULT '',expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(user_id,provider))`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS entry_source TEXT NOT NULL DEFAULT 'self_service'`);
  await q(`UPDATE event_regs r SET entry_source='imported'
    WHERE entry_source='self_service' AND COALESCE((SELECT a.action LIKE 'guest_imported:%'
      FROM event_activity a WHERE a.registration_id=r.id AND
      (a.action LIKE 'guest_imported:%' OR (a.actor_id=r.user_id AND a.action IN ('registered','pending_approval','waitlisted','capture_pending')))
      ORDER BY a.id DESC LIMIT 1),false)`);
  // 活動模組：由既有免費報名原地升級；舊活動網址先沿用 id，避免資料遺失。
  await q(`ALTER TABLE event_applications ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'community'`);
  await q(`ALTER TABLE entitlements ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ`);
  await q(`ALTER TABLE entitlements ADD COLUMN IF NOT EXISTS transferred_from TEXT`);   // 二樓專屬區轉讓（KK 12/26）：原持有人
  await q(`ALTER TABLE entitlements ADD COLUMN IF NOT EXISTS transferred_at TIMESTAMPTZ`);
  await q(`ALTER TABLE event_applications ADD COLUMN IF NOT EXISTS venue TEXT NOT NULL DEFAULT '3F'`);
  // 可申請空間擴為四個：重建舊的 ('2F','3F') 檢查
  await q(`ALTER TABLE event_applications DROP CONSTRAINT IF EXISTS event_applications_venue_check`);
  await q(`ALTER TABLE event_applications ADD CONSTRAINT event_applications_venue_check CHECK (venue IN ('1F','2F','3F','4F'))`);
  await q(`ALTER TABLE event_applications ADD COLUMN IF NOT EXISTS visibility TEXT,
    ADD COLUMN IF NOT EXISTS registration_mode TEXT, ADD COLUMN IF NOT EXISTS registration_url TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS event_id TEXT REFERENCES events(id)`);
  // 包場活動場地費：deposit_twd 在送件時定額（舊申請為 0＝免收），付款後記 deposit_paid_at；退款於 Stripe 後台人工處理。
  await q(`ALTER TABLE event_applications ADD COLUMN IF NOT EXISTS deposit_twd INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS deposit_paid_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS deposit_payment_intent TEXT`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS registration_mode TEXT NOT NULL DEFAULT 'native',
    ADD COLUMN IF NOT EXISTS registration_url TEXT NOT NULL DEFAULT ''`);
  // 會員活動場地費與退費（規格 v2 §4.6–§4.8）：deposit_twd 改存「主辦人應付場地費」（私人＝送件時定額；公開外部售票＝審核通過時設定 150×人數）。
  // refund_policy 同步寫入 events.registration_settings.refund_policy；source_url 為匯入來源網址（選填）。
  // 等等空間分區包場（staysquare.emoji.tw）：A–E 單區或組合，NULL＝舊式依人數級距
  await q(`ALTER TABLE event_applications ADD COLUMN IF NOT EXISTS zone TEXT`);
  // 等等空間包場加購（KK 11/29）：{ catering, alcohol, outside_food, equipment[] }；NULL＝舊申請或其他品牌
  await q(`ALTER TABLE event_applications ADD COLUMN IF NOT EXISTS addons JSONB`);
  await q(`ALTER TABLE event_applications ADD COLUMN IF NOT EXISTS refund_policy TEXT NOT NULL DEFAULT 'accept',
    ADD COLUMN IF NOT EXISTS source_url TEXT NOT NULL DEFAULT ''`);
  // 每筆報名／加購內含的場地茶飲費（元，150×張數；平台自建活動為 0）與參加者自行退票扣下的 10% 手續費（元）
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS venue_fee_twd INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS refund_fee_twd INTEGER NOT NULL DEFAULT 0`);
  await q(`ALTER TABLE event_ticket_orders ADD COLUMN IF NOT EXISTS venue_fee_twd INTEGER NOT NULL DEFAULT 0`);
  // 自動建立的待撥款（kind='auto'）每場活動只一筆
  await q(`ALTER TABLE event_settlements ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'manual'`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS event_settlements_auto_uidx ON event_settlements(event_id) WHERE kind='auto'`);
  // 主辦人手續費扣款（活動前 7 日內取消公開活動＝已售票款 10%）；之後的自動撥款優先扣抵（deducted），沒有後續撥款由主辦人支付（paid）
  await q(`CREATE TABLE IF NOT EXISTS event_host_charges (
    id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,user_id TEXT,
    kind TEXT NOT NULL DEFAULT 'cancellation',amount_twd INTEGER NOT NULL CHECK(amount_twd>0),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','deducted','paid','waived')),
    settlement_id TEXT,note TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(event_id,kind))`);
  // 主辦人撥款帳戶：帳號 AES-GCM 加密，只存末 4 碼明文供遮罩顯示；完整帳號只回給平台管理員
  await q(`CREATE TABLE IF NOT EXISTS member_payout_accounts (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,account_name TEXT NOT NULL,bank_code TEXT NOT NULL,
    account_number_enc TEXT NOT NULL,account_last4 TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);

  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS translations JSONB NOT NULL DEFAULT '{}'::jsonb`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS embed_origins JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS rich_content JSONB NOT NULL DEFAULT '{}'::jsonb`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS slug TEXT`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS price_twd INT NOT NULL DEFAULT 0`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'public'`);
  await q(`UPDATE events SET slug=id WHERE slug IS NULL OR slug=''`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS events_slug_uidx ON events(slug)`);
  await q(`CREATE TABLE IF NOT EXISTS event_slug_redirects (
    old_slug TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'registered'`);
  const halloween = require('./lib/halloween-seed.json');
  await q(`INSERT INTO events (id,slug,title,description,location,starts_at,ends_at,status,translations)
    VALUES ($1,'halloween-2026',$2,$3,$4,'2026-10-31T18:00:00+08:00','2026-11-01T00:00:00+08:00','預告',$5)
    ON CONFLICT DO NOTHING`, [FEATURED_ID,halloween.zh.title,halloween.zh.description,halloween.zh.location,JSON.stringify(halloween)]);
  // 一次性：2026-10-17 活動文案改版（新增三幕流程）；以 flow_label 是否存在判斷，後台再編輯不會被覆蓋
  await q(`UPDATE events SET translations=COALESCE(translations,'{}'::jsonb)||(SELECT jsonb_object_agg(l.k,COALESCE(translations->l.k,'{}'::jsonb)||($1::jsonb->l.k)) FROM (VALUES ('zh'),('en'),('ja')) l(k)),
    description=$2 WHERE id=$3 AND COALESCE(translations->'zh'->>'flow_label','')=''`, [JSON.stringify(halloween),halloween.zh.description,FEATURED_ID]);

  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS amount_due INT NOT NULL DEFAULT 0`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS amount_paid INT NOT NULL DEFAULT 0`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS stripe_session_id TEXT`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS checkout_expires_at TIMESTAMPTZ`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS stripe_refund_id TEXT`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ`);
  await q(`ALTER TABLE event_regs ADD COLUMN IF NOT EXISTS checked_in_by TEXT`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS event_regs_stripe_session_uidx ON event_regs(stripe_session_id) WHERE stripe_session_id IS NOT NULL`);
  // 一次性：ig_assets 首批 4 筆由容器 uploads（rebuild 即蒸發）遷至 MinIO（冪等，可於 2026-09 後清除）
  await q(`UPDATE ig_assets SET url='https://emoji-minio.zeabur.app/ig-media/assets/260708_survey_009.jpg' WHERE url='/uploads/social/social-msx84m3a-3056807d.jpg'`);
  await q(`UPDATE ig_assets SET url='https://emoji-minio.zeabur.app/ig-media/assets/260720_demolition_009.jpg' WHERE url='/uploads/social/social-msx84no8-ae03ef4a.jpg'`);
  await q(`UPDATE ig_assets SET url='https://emoji-minio.zeabur.app/ig-media/assets/260815_plumbing_012.jpg' WHERE url='/uploads/social/social-msx84p7h-1f493f24.jpg'`);
  await q(`UPDATE ig_assets SET url='https://emoji-minio.zeabur.app/ig-media/assets/260806_render_1f_bar_night.png' WHERE url='/uploads/social/social-msx84qrt-b5a05a4e.png'`);
  // 一次性：首批素材已人工織入排程（2026-08-18），標記 used_by 防補產器重複選用（冪等）
  await q(`UPDATE ig_assets SET used_by = CASE
    WHEN url LIKE '%demolition%' THEN 'sp_seed_ig_s01'
    WHEN url LIKE '%survey%' THEN 'sp_seed_ig_w02'
    WHEN url LIKE '%plumbing%' THEN 'sp_seed_ig_w06'
    WHEN url LIKE '%render_1f%' THEN 'sp_seed_ig_w05'
    ELSE used_by END WHERE used_by=''`);
  // 社群貼文雙語欄位（IG 中英、X 中日）
  await q(`ALTER TABLE social_posts ADD COLUMN IF NOT EXISTS caption_en TEXT NOT NULL DEFAULT ''`);
  await q(`ALTER TABLE social_posts ADD COLUMN IF NOT EXISTS caption_ja TEXT NOT NULL DEFAULT ''`);
  // Founding rebrand：既有資料的舊編號一次改過（冪等，無舊資料時不影響）
  await q(`UPDATE commitments SET cert_no = replace(replace(cert_no,'TTHB-','TTHM-'),'TTHF-','TTHM-') WHERE cert_no LIKE 'TTHB-%' OR cert_no LIKE 'TTHF-%'`);
  // 創始會員計畫改版：舊版專案參數一次改過（冪等）
  await q(`UPDATE bonds SET target_amount=$1, interest_rate=0, min_term=$2, max_term=$3, status='預售中' WHERE id='b1' AND target_amount=10000000`,
    [TARGET, MIN_TERM, MAX_TERM]);
  // 正式上線：下架示範資料（僅刪固定示範 id，真實資料不受影響；冪等）
  await q(`DELETE FROM users WHERE id IN ('u_demo','u_invite','u2','u3','u4','u5','u6','u7')`);
  await q(`DELETE FROM updates WHERE id IN ('up1','up2','up3')`);
  const { rows } = await q('SELECT COUNT(*)::int AS n FROM bonds');
  if (rows[0].n === 0) await seedBond();
  const paid = (await q(`SELECT ${SEL_C} FROM commitments WHERE payment_status='已付款'`)).rows;
  for (const c of paid) await ensureFoundingEntitlement(c);
  await seedSpaceContent();
  await seedMenuContent();
  await alignStayMenuOnce();
  await alignStayMenuOnce('menu_stay_hourly_v1', posSpace.alignStayOvertime);
  await alignStayMenuOnce('menu_stay_zones_v1', posSpace.alignStayZones);
  await alignStayMenuOnce('menu_stay_localized_areas_v2', posSpace.alignStayZones);
  await alignStayMenuOnce('menu_stay_fee_names_v1', posSpace.backfillStayFees);
  await alignStayMenuOnce('menu_stay_pass_v3', posSpace.alignStayPasses);
  await alignStayMenuOnce('menu_stay_five_languages_v1', posSpace.alignStayTranslations);
  await alignKioskCatalog();
  await seedSocialPosts();
  // 桌邊 QR 點餐：一桌一場（共桌購物車）＋每次付款一張出餐單
  await q(`CREATE TABLE IF NOT EXISTS table_sessions (
    id TEXT PRIMARY KEY, table_no TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', items JSONB NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS table_sessions_open_idx ON table_sessions(table_no) WHERE status='open'`);
  // 在咖啡現場候位：候位不開桌、不建立點餐帳，入座後才由桌位圖正常開桌。
  await q(`CREATE TABLE IF NOT EXISTS pos_waitlist (id TEXT PRIMARY KEY, venue TEXT NOT NULL, name TEXT NOT NULL, party_size INT NOT NULL CHECK(party_size BETWEEN 1 AND 20), phone TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','cancelled')), created_by_staff_id TEXT, created_by_staff_name TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS pos_waitlist_open_idx ON pos_waitlist(venue,created_at) WHERE status='waiting'`);
  // 操作人員（排班打卡用的 4 位數識別碼，疊在品牌帳號之上）：開桌記下是誰開的
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS opened_by_staff_id TEXT, ADD COLUMN IF NOT EXISTS opened_by_staff_name TEXT`);
  // 桌況處理中：在咖啡 POS 長按桌號切換；存操作人員，所有 POS 輪詢／SSE 同步紅色標記
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS handling_staff_id TEXT, ADD COLUMN IF NOT EXISTS handling_staff_name TEXT`);
  // 客人手機送出的「結帳需求」（要付哪幾項）：POS 桌號畫面一點就勾好；結掉的品項自動剔除
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS pay_requests JSONB NOT NULL DEFAULT '[]'`);
  // 來客人數：只由 POS 店員設定（POST /api/admin/orders/sessions/:id/party），存 { __pos: n }
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS party_votes JSONB NOT NULL DEFAULT '{}'`);
  // 桌邊點餐登入的會員（[{id,name,at}]）：POS 結帳一點就帶入，不用再問手機或掃條碼
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS members JSONB NOT NULL DEFAULT '[]'`);
  // POS 通知客人（lib/guest-notices.js，KK 11/7）：[{id,kind,minutes?,text?,at,by}]；改這欄觸發器就把新狀態推給客人手機
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS notices JSONB NOT NULL DEFAULT '[]'`);
  // 開桌品牌（KK 11/10：POS 開桌頁各品牌獨立）：同一個桌號兩店可各開一場；舊的開著的桌依品項／開桌時間補上
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS venue TEXT`);
  // 空間情境入場單（lib/pos-space.js，KK 11/15）：{seat,headcount,in_at,out_at,overtime}；null＝一般餐飲桌
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS space JSONB`);
  for(const r of (await q("SELECT id,items,created_at FROM table_sessions WHERE status='open' AND venue IS NULL")).rows){const vs=posRegister.sessionVenues(r);if(vs.length===1)await q('UPDATE table_sessions SET venue=$2 WHERE id=$1 AND venue IS NULL',[r.id,vs[0]]);}
  // 桌邊點餐意見回饋（lib/order-feedback.js）：客人在 /order 送出，POS「設定 → 回饋」查看
  await q(`CREATE TABLE IF NOT EXISTS order_feedback (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, table_no TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, rating INT, text TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT 'zh', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS order_feedback_created_idx ON order_feedback(created_at DESC)`);
  // 會員 App 意見回饋：已登入會員可直接送出，POS「設定 → 回饋」與桌邊點餐回饋一起查看。
  await q(`CREATE TABLE IF NOT EXISTS member_feedback (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, rating INT, text TEXT NOT NULL,
    lang TEXT NOT NULL DEFAULT 'zh', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS member_feedback_created_idx ON member_feedback(created_at DESC)`);
  // 大家來找碴（lib/bug-reports.js）：會員在 App 拍照回報，POS「設定 → 找碴」審核；認可一件＝會員點數 +1（yan_ledger，取消認可沖回）
  await q(`CREATE TABLE IF NOT EXISTS bug_reports (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user_name TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, location TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
    photos JSONB NOT NULL DEFAULT '[]', lang TEXT NOT NULL DEFAULT 'zh', status TEXT NOT NULL DEFAULT 'pending', review_note TEXT NOT NULL DEFAULT '',
    reviewed_by TEXT NOT NULL DEFAULT '', reviewed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS bug_reports_created_idx ON bug_reports(created_at DESC)`);
  await q(`CREATE INDEX IF NOT EXISTS bug_reports_user_idx ON bug_reports(user_id, created_at DESC)`);
  await q(`CREATE TABLE IF NOT EXISTS table_orders (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES table_sessions(id), table_no TEXT NOT NULL, items JSONB NOT NULL,
    amount INT NOT NULL, payer JSONB NOT NULL DEFAULT '{}', tappay JSONB NOT NULL DEFAULT '{}', invoice JSONB NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'paid',
    push JSONB NOT NULL DEFAULT '[]', paid_at TIMESTAMPTZ NOT NULL DEFAULT now(), ready_at TIMESTAMPTZ, done_at TIMESTAMPTZ)`);
  await q(`CREATE INDEX IF NOT EXISTS table_orders_status_idx ON table_orders(status,paid_at)`);
  // 櫃檯作廢：status='void' 另記原因與誰作廢（舊庫補欄位）
  await q(`ALTER TABLE table_orders ADD COLUMN IF NOT EXISTS invoice JSONB NOT NULL DEFAULT '{}'`);
  await q(`ALTER TABLE table_orders ADD COLUMN IF NOT EXISTS void_reason TEXT, ADD COLUMN IF NOT EXISTS voided_by TEXT, ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ`);
  await q(`CREATE TABLE IF NOT EXISTS pos_kitchen_print_jobs (
    id TEXT PRIMARY KEY, job JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_at TIMESTAMPTZ, actor TEXT, operator_id TEXT
  )`);
  // 桌邊點餐即時同步：同桌任何異動（加點、送單、出餐、收款）由觸發器 pg_notify，server LISTEN 後走 SSE 推給手機
  await q(tableLive.TRIGGER_SQL);
  // 只記錄開錢櫃請求，不代表硬體已成功開啟；event_key 唯一限制負責跨平板去重。
  await q(`CREATE TABLE IF NOT EXISTS pos_drawer_events (
    id TEXT PRIMARY KEY, event_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('checkout','refund','manual','register')),
    order_id TEXT REFERENCES table_orders(id), line TEXT, reason TEXT NOT NULL, actor TEXT NOT NULL,
    operator_id TEXT, operator_name TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  // 開帳後自動開錢櫃（放零用金）：kind 'register'，事件代碼 register:<帳本 id>，一本帳只開一次
  await q(`ALTER TABLE pos_drawer_events DROP CONSTRAINT IF EXISTS pos_drawer_events_kind_check, ADD CONSTRAINT pos_drawer_events_kind_check CHECK (kind IN ('checkout','refund','manual','register'))`);
  // POS 操作紀錄：現場每個寫入動作（誰、哪個品牌、做了什麼），供 POS「紀錄」分頁查看
  await q(`CREATE TABLE IF NOT EXISTS pos_logs (
    id TEXT PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), venue TEXT NOT NULL DEFAULT '',
    actor TEXT NOT NULL DEFAULT '', operator_id TEXT, operator_name TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', method TEXT NOT NULL DEFAULT '', path TEXT NOT NULL DEFAULT '')`);
  await q('CREATE INDEX IF NOT EXISTS pos_logs_created_idx ON pos_logs(created_at DESC)');
  // POS 庫存：原物料＋備料（醬料等店內半成品，bom＝每批配方）；菜單配方 pos_menu_recipes；異動 pos_inventory_moves（ref_key 唯一＝出餐自動扣不重複）
  await q(`CREATE TABLE IF NOT EXISTS pos_inventory_items (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'raw' CHECK (kind IN ('raw','prep')), unit TEXT NOT NULL,
    venue TEXT NOT NULL DEFAULT 'TTH', category TEXT NOT NULL DEFAULT '', safety_qty NUMERIC NOT NULL DEFAULT 0, batch_yield NUMERIC,
    bom JSONB NOT NULL DEFAULT '[]', qty NUMERIC NOT NULL DEFAULT 0, avg_cost NUMERIC, note TEXT NOT NULL DEFAULT '', active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  // 進貨單位換算（斤＝600 g）、使用率（可食率）、保存方式／天數、供應商（2026-10-20 依 Drive 食材成本表補）
  await q(`ALTER TABLE pos_inventory_items ADD COLUMN IF NOT EXISTS pack_unit TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS pack_size NUMERIC, ADD COLUMN IF NOT EXISTS yield_rate NUMERIC NOT NULL DEFAULT 1, ADD COLUMN IF NOT EXISTS supplier TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS storage TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS shelf_life TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS ref_cost NUMERIC`);
  await q(`CREATE TABLE IF NOT EXISTS pos_menu_recipes (item_id TEXT PRIMARY KEY, lines JSONB NOT NULL DEFAULT '[]', updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS pos_inventory_moves (
    id TEXT PRIMARY KEY, inv_id TEXT NOT NULL REFERENCES pos_inventory_items(id), type TEXT NOT NULL, delta NUMERIC NOT NULL, qty_after NUMERIC,
    unit_cost NUMERIC, amount INT, note TEXT NOT NULL DEFAULT '', ref_key TEXT, ref_id TEXT, actor TEXT NOT NULL DEFAULT '',
    operator_id TEXT, operator_name TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q('CREATE UNIQUE INDEX IF NOT EXISTS pos_inventory_moves_ref_idx ON pos_inventory_moves(ref_key,inv_id) WHERE ref_key IS NOT NULL');
  await q('CREATE INDEX IF NOT EXISTS pos_inventory_moves_created_idx ON pos_inventory_moves(created_at DESC)');
  // POS 交班結算（舊，已由開關帳 pos_registers 取代；表保留供歷史查詢，不再寫入）
  await q(`CREATE TABLE IF NOT EXISTS pos_shift_closes (
    id TEXT PRIMARY KEY, day DATE NOT NULL, venue TEXT NOT NULL DEFAULT '', counted_cash INT NOT NULL, expected_cash INT NOT NULL, diff INT NOT NULL,
    note TEXT NOT NULL DEFAULT '', staff TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS pos_shift_closes_day_idx ON pos_shift_closes(day)`);
  // 開關帳（帳本）：品牌 × 營業日一本；在咖啡／三點水各自獨立（KK 11/4，不連動、可同時開著）；臨時收支掛在帳本下
  await q(`CREATE TABLE IF NOT EXISTS pos_registers (
    id TEXT PRIMARY KEY, day DATE NOT NULL, venue TEXT NOT NULL, opening_cash INT NOT NULL DEFAULT 0, opening_denominations JSONB, note TEXT NOT NULL DEFAULT '',
    opened_by TEXT NOT NULL DEFAULT '', opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_by TEXT, closed_at TIMESTAMPTZ, counted_cash INT, expected_cash INT, diff INT, keep_cash INT, take_cash INT, denominations JSONB, close_note TEXT NOT NULL DEFAULT '',
    report JSONB NOT NULL DEFAULT '{}', reopened_at TIMESTAMPTZ, reopened_by TEXT)`);
  await q(`ALTER TABLE pos_registers ADD COLUMN IF NOT EXISTS opening_denominations JSONB`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS pos_registers_open_idx ON pos_registers(day,venue) WHERE closed_at IS NULL`);
  // KK 11/4：兩品牌各自獨立開關帳（可同時開著）→ 拿掉 10/16「同日全店只能一本」的索引，只留品牌 × 營業日一本（pos_registers_open_idx）
  await q(`DROP INDEX IF EXISTS pos_registers_open_day_idx`);
  await q(`CREATE INDEX IF NOT EXISTS pos_registers_day_idx ON pos_registers(day,venue)`);
  await q(`CREATE TABLE IF NOT EXISTS pos_cash_moves (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL REFERENCES pos_registers(id), type TEXT NOT NULL CHECK (type IN ('in','out')), amount INT NOT NULL,
    reason TEXT NOT NULL, staff TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`ALTER TABLE pos_cash_moves ADD COLUMN IF NOT EXISTS receipt_photo TEXT`);
  await q(`ALTER TABLE pos_cash_moves ADD COLUMN IF NOT EXISTS drawer BOOLEAN NOT NULL DEFAULT false`);   /* true＝錢櫃（補開班現金），不算零用金袋（KK 12/1） */
  await q(`CREATE INDEX IF NOT EXISTS pos_cash_moves_reg_idx ON pos_cash_moves(register_id)`);
  // 小結點驗：不關帳的現金核對，可多次記錄留痕（跟關帳的點鈔分開存，關帳仍以 pos_registers.counted_cash 為準）
  await q(`CREATE TABLE IF NOT EXISTS pos_register_counts (
    id TEXT PRIMARY KEY, register_id TEXT NOT NULL REFERENCES pos_registers(id), counted_cash INT NOT NULL, expected_cash INT NOT NULL, diff INT NOT NULL,
    denominations JSONB, note TEXT NOT NULL DEFAULT '', counted_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS pos_register_counts_reg_idx ON pos_register_counts(register_id,created_at DESC)`);
  // 收款帳戶：言文字管理員自訂新增的付款方式（現金／刷卡／LINE Pay／轉帳為內建，寫死在 table-orders.js，不存這張表）
  await q(`CREATE TABLE IF NOT EXISTS pos_payment_methods (
    code TEXT PRIMARY KEY, label TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT true, created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  // 收款帳戶分組共用（KK 11/5）：FNB＝在咖啡＋三點水、SPACE＝等等空間＋約書旅；既有帳戶都是餐飲時期建的，預設 FNB
  await q(`ALTER TABLE pos_payment_methods ADD COLUMN IF NOT EXISTS pm_group TEXT NOT NULL DEFAULT 'FNB'`);
  // 排班與打卡：員工（4 位數識別碼，不綁登入帳號）、排班（員工 × 營業日 × 店別 × 起訖）、出勤（上班開一筆、下班補 clock_out）
  await require('./lib/outreach').init(q, uid);
  await hub.init(q);   // 資料中樞：五品牌社群／廣告／BD／KOC／自動化狀態（lib/hub.js）
  await q(`CREATE TABLE IF NOT EXISTS pos_staff (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, pin TEXT NOT NULL, venues TEXT, role TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true, created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  // 識別碼以品牌為範圍（KK 11/4）：同品牌不可重複、跨品牌可重複 → 拿掉全域唯一索引，改由 API（posStaff.pinTaken）擋同品牌重複
  await q(`DROP INDEX IF EXISTS pos_staff_pin_idx`);
  await q(`CREATE INDEX IF NOT EXISTS pos_staff_pin_lookup_idx ON pos_staff(pin) WHERE active`);
  await posMember.init(q);
  await posOauth.init(q);
  // 裝置綁定：店長在店內 iPad 用管理員帳號登入一次完成綁定，之後該裝置才能用四位數密碼登入；未綁定的裝置不給 PIN 登入
  await q(`CREATE TABLE IF NOT EXISTS pos_devices (
    device_id TEXT PRIMARY KEY, bound_by TEXT NOT NULL DEFAULT '', bound_by_email TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '', bound_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS pos_shifts (
    id TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES pos_staff(id), day DATE NOT NULL, venue TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS pos_shifts_day_idx ON pos_shifts(day,venue)`);
  await q(`CREATE INDEX IF NOT EXISTS pos_shifts_staff_idx ON pos_shifts(staff_id,day)`);
  await q(`CREATE TABLE IF NOT EXISTS pos_attendance (
    id TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES pos_staff(id), day DATE NOT NULL, venue TEXT NOT NULL, shift_id TEXT,
    clock_in TIMESTAMPTZ NOT NULL, clock_out TIMESTAMPTZ, minutes INT, late_minutes INT NOT NULL DEFAULT 0, early_minutes INT NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '', edited_by TEXT, edited_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS pos_attendance_day_idx ON pos_attendance(day,venue)`);
  // 休息（勞基法第 35 條）：breaks 存每段 [{start,end}]，break_minutes 為合計；minutes（工時）已扣休息
  await q(`ALTER TABLE pos_attendance ADD COLUMN IF NOT EXISTS breaks JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await q(`ALTER TABLE pos_attendance ADD COLUMN IF NOT EXISTS break_minutes INT NOT NULL DEFAULT 0`);
  // 舊 TTH 出勤保留待核對；不得在啟動時覆寫品牌歸屬。
  // 排休：員工自己填不能上班的日期；自動排班不會排進去
  await q(`CREATE TABLE IF NOT EXISTS pos_days_off (
    id TEXT PRIMARY KEY, staff_id TEXT NOT NULL REFERENCES pos_staff(id), day DATE NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(staff_id,day))`);
  // 人力需求：各店各時段要幾個人（自動排班的目標）；一列一個時段
  await q(`CREATE TABLE IF NOT EXISTS pos_staffing (
    id SERIAL PRIMARY KEY, venue TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, headcount INT NOT NULL DEFAULT 1)`);
  await q(`CREATE INDEX IF NOT EXISTS pos_attendance_staff_idx ON pos_attendance(staff_id,clock_in DESC)`);
  // LINE Pay 商家後台實收明細（每日同步），日結報表拿來與 POS 登記的 LINE Pay 對帳；退款金額為負
  await q(`CREATE TABLE IF NOT EXISTS linepay_transactions (
    id TEXT PRIMARY KEY, type TEXT NOT NULL, amount INT NOT NULL, paid_at TIMESTAMPTZ NOT NULL, method TEXT NOT NULL DEFAULT '', provider TEXT NOT NULL DEFAULT '',
    origin_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', card_last4 TEXT NOT NULL DEFAULT '', confirm_no TEXT NOT NULL DEFAULT '', synced_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS linepay_transactions_paid_idx ON linepay_transactions(paid_at)`);
  // 營業時間外的交易由品牌 POS 認領（KK 11/15）：claim_venue 有值就以它為準，不再依時間歸屬
  await q(`ALTER TABLE linepay_transactions ADD COLUMN IF NOT EXISTS claim_venue TEXT, ADD COLUMN IF NOT EXISTS claimed_by TEXT, ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS claim_reason TEXT`);
  // LINE Pay 同步狀態（單列）：失敗不寄信，記在這裡由 POS 日結畫面顯示；成功即清除
  await q(`CREATE TABLE IF NOT EXISTS linepay_sync_state (id INT PRIMARY KEY DEFAULT 1, error TEXT, failed_at TIMESTAMPTZ, ok_at TIMESTAMPTZ)`);
  // 付款依法人分開（KK 11/11 D2）：entity NULL＝言文字（舊資料只有言文字一個商店）；遊遊交易 id 加 TWOURING: 前綴避免撞號；同步狀態 id=1 言文字、id=2 遊遊
  await q(`ALTER TABLE linepay_transactions ADD COLUMN IF NOT EXISTS entity TEXT`);
  // Cloud Scheduler 觸發的排程租約：多個 Cloud Run 執行個體同時收到觸發時只有一個在跑（程序內排程不用）
  await q(`CREATE TABLE IF NOT EXISTS cron_leases (name TEXT PRIMARY KEY, token TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL)`);
  await q(linepayOffline.schema);
  // 中信行動刷卡對帳（2026-10-29 取代台新手機付手填）：每日從中信 mPOS 商店管理平台抓實收明細，日結報表比對 POS 登記為信用卡的單。
  // 舊表 pos_taishin_daily 保留不刪（歷史手填紀錄），程式不再讀寫
  await q(`CREATE TABLE IF NOT EXISTS ctbc_transactions (
    id TEXT PRIMARY KEY, type TEXT NOT NULL, amount INT NOT NULL, paid_at TIMESTAMPTZ NOT NULL,
    card_no TEXT NOT NULL DEFAULT '', card_last4 TEXT NOT NULL DEFAULT '', auth_code TEXT NOT NULL DEFAULT '', biz TEXT NOT NULL DEFAULT '',
    progress TEXT NOT NULL DEFAULT '', settle TEXT NOT NULL DEFAULT '', settle_date TEXT NOT NULL DEFAULT '', pay_date TEXT NOT NULL DEFAULT '',
    terminal_id TEXT NOT NULL DEFAULT '', device_user TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', raw JSONB, synced_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS ctbc_transactions_paid_idx ON ctbc_transactions(paid_at)`);
  await q(`ALTER TABLE ctbc_transactions ADD COLUMN IF NOT EXISTS claim_venue TEXT, ADD COLUMN IF NOT EXISTS claimed_by TEXT, ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS claim_reason TEXT`);
  await q(`CREATE TABLE IF NOT EXISTS ctbc_sync_state (id INT PRIMARY KEY DEFAULT 1, error TEXT, failed_at TIMESTAMPTZ, ok_at TIMESTAMPTZ)`);
  // 付款依法人分開（KK 11/11 D2）：entity NULL＝言文字（舊資料只有言文字一個商店）；遊遊交易 id 加 TWOURING: 前綴避免撞號；同步狀態 id=1 言文字、id=2 遊遊
  await q(`ALTER TABLE ctbc_transactions ADD COLUMN IF NOT EXISTS entity TEXT`);
  // 1F 訂位申請（Google Maps／官方 LINE 連結 /reserve）：不登入、存 DB、寄通知；舊庫補建
  await q(`CREATE TABLE IF NOT EXISTS dining_reservations (
    id TEXT PRIMARY KEY,
    request_id TEXT NOT NULL UNIQUE,
    reserve_date DATE NOT NULL,
    reserve_time TEXT NOT NULL,
    period TEXT NOT NULL,
    party_size INT NOT NULL CHECK (party_size BETWEEN 1 AND 50),
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    lang TEXT NOT NULL DEFAULT 'zh',
    note TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('new','confirmed','cancelled','no_show')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`ALTER TABLE dining_reservations ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT ''`);
  await q(`ALTER TABLE dining_reservations ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'zh'`);
  await q(`CREATE INDEX IF NOT EXISTS dining_reservations_date_idx ON dining_reservations(reserve_date, reserve_time)`);
  await q(`CREATE INDEX IF NOT EXISTS dining_reservations_created_idx ON dining_reservations(created_at DESC)`);
  // 預約歸因（KK 12/8）：訂位／包場／方案／入場一張表，記首次來源 cookie 與付款完成時間（lib/booking-attribution.js）
  await q(bookingAttr.SCHEMA_SQL);
  await q(ai.SCHEMA_SQL);
  await q(crawlers.SCHEMA_SQL);
  await q(`CREATE INDEX IF NOT EXISTS booking_attribution_created_idx ON booking_attribution(created_at DESC)`);
  // 訂位後台：客人 Email（寄確認信）、排桌、店內備註、處理人；狀態多 arrived（舊庫改 CHECK）
  await q(`ALTER TABLE dining_reservations ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS table_no TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS staff_note TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS handled_by TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`);
  await q(`ALTER TABLE dining_reservations ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`);
  // 內部備註（招待、股東、老闆朋友等）：只給店內看，不寄給客人、不回 App
  await q(`ALTER TABLE dining_reservations ADD COLUMN IF NOT EXISTS internal_note TEXT NOT NULL DEFAULT ''`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_e164 TEXT`);
  // LINE 官方帳號：會員綁定、訂位通知／提醒、webhook 去重、推播紀錄
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS line_user_id TEXT, ADD COLUMN IF NOT EXISTS line_linked_at TIMESTAMPTZ`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS users_line_user_id_uidx ON users(line_user_id) WHERE line_user_id IS NOT NULL`);
  await q(`ALTER TABLE dining_reservations ADD COLUMN IF NOT EXISTS line_user_id TEXT, ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ`);
  // 會員 App 訂位／預約取餐：訂位綁會員；取餐單（table_sessions 外帶單）記會員、取餐時間與自動送單時間
  await q(`ALTER TABLE dining_reservations ADD COLUMN IF NOT EXISTS user_id TEXT`);
  await q(`CREATE INDEX IF NOT EXISTS dining_reservations_user_idx ON dining_reservations(user_id) WHERE user_id IS NOT NULL`);
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS user_id TEXT, ADD COLUMN IF NOT EXISTS pickup_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS pickup_note TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS pickup_placed_at TIMESTAMPTZ`);
  await q(`CREATE INDEX IF NOT EXISTS table_sessions_pickup_idx ON table_sessions(pickup_at) WHERE status='open' AND pickup_at IS NOT NULL`);
  // 會員 App 商店：零售品訂單也是一張外帶單（W 號），shop_at＝下單時間；到櫃檯付款取貨
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS shop_at TIMESTAMPTZ`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS table_orders_stripe_session_uidx ON table_orders((payer->>'stripe_session')) WHERE payer->>'stripe_session' IS NOT NULL`);
  await q(require('./lib/line-delivery').SCHEMA);
  await q(`CREATE INDEX IF NOT EXISTS line_deliveries_due_idx ON line_deliveries(available_at) WHERE state='pending'`);
  await q(`CREATE TABLE IF NOT EXISTS line_events (id TEXT PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  // LINE 好友問卷標籤（不必是會員）：怎麼認識我們、想做什麼 → 分眾邀請（lib/line-service.js sendInvites）
  await q(`CREATE TABLE IF NOT EXISTS line_profiles (line_user_id TEXT PRIMARY KEY, lang TEXT NOT NULL DEFAULT 'zh', source TEXT, interests TEXT[] NOT NULL DEFAULT '{}',
    opted_out BOOLEAN NOT NULL DEFAULT false, answered_at TIMESTAMPTZ, asked_at TIMESTAMPTZ, followed_at TIMESTAMPTZ, unfollowed_at TIMESTAMPTZ, last_invited_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS line_invites (id TEXT PRIMARY KEY, kind TEXT NOT NULL, lang TEXT NOT NULL, event_id TEXT, recipients INT NOT NULL DEFAULT 0, sent_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS line_broadcasts (id TEXT PRIMARY KEY, segment TEXT NOT NULL, text TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', recipients INT NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS users_phone_e164_uidx ON users(phone_e164) WHERE phone_e164 IS NOT NULL AND phone_e164<>''`);
  await q(`CREATE TABLE IF NOT EXISTS yan_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('earn','void_earn','redeem','void_redeem')),
    delta INT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    ref_type TEXT NOT NULL DEFAULT 'order',
    ref_id TEXT NOT NULL,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await q(`ALTER TABLE yan_ledger ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS operator_id TEXT, ADD COLUMN IF NOT EXISTS operator_name TEXT NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS actor TEXT NOT NULL DEFAULT ''`);
  await q(`ALTER TABLE yan_ledger DROP CONSTRAINT IF EXISTS yan_ledger_kind_check`);
  await q(`ALTER TABLE yan_ledger ADD CONSTRAINT yan_ledger_kind_check CHECK (kind IN ('earn','void_earn','redeem','void_redeem','grant'))`);
  await q(`CREATE INDEX IF NOT EXISTS yan_ledger_user_idx ON yan_ledger(user_id, created_at)`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS yan_ledger_kind_ref_uidx ON yan_ledger(kind, ref_id)`);
  // 會員錢包（現金點數，KK 12/10）：1 點＝NT$1、無到期、跨品牌折抵；append-only 流水，餘額由加總重建（lib/wallet.js）。與 yan_ledger（消費點數）分開
  await q(`CREATE TABLE IF NOT EXISTS wallet_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('topup','adjust','spend','void_spend','refund')),
    delta INT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    ref_type TEXT NOT NULL DEFAULT 'order',
    ref_id TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    operator_id TEXT,
    operator_name TEXT NOT NULL DEFAULT '',
    actor TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  // 活動當日餐飲額度（lib/event-credits.js）：event_credit 入帳／event_credit_expire 到期收回／event_credit_void 退票收回
  await q(`ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS wallet_ledger_kind_check`);
  await q(`ALTER TABLE wallet_ledger ADD CONSTRAINT wallet_ledger_kind_check CHECK (kind IN ('topup','adjust','spend','void_spend','refund','event_credit','event_credit_expire','event_credit_void'))`);
  await q(`ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ`);
  // 活動統一點餐（KK 12/28）：桌開「統一送單」後，客人送出＝確認（held_at），櫃檯按「整批送出」才進廚房
  await q(`ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS batch_hold BOOLEAN NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS batch_label TEXT NOT NULL DEFAULT ''`);
  await q(`CREATE INDEX IF NOT EXISTS wallet_ledger_user_idx ON wallet_ledger(user_id, created_at)`);
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS wallet_ledger_kind_ref_uidx ON wallet_ledger(kind, ref_id)`);
  await q(`ALTER TABLE table_orders ADD COLUMN IF NOT EXISTS user_id TEXT`);
  // POS 合併會員紀錄：被刪掉那個帳號的快照、搬了哪些資料、誰合併的（永久留存）
  await q(`CREATE TABLE IF NOT EXISTS pos_member_merges (
    id TEXT PRIMARY KEY, keep_id TEXT NOT NULL, drop_id TEXT NOT NULL, drop_snapshot JSONB NOT NULL, keep_before JSONB NOT NULL,
    moved JSONB NOT NULL DEFAULT '{}', operator_id TEXT, operator_name TEXT NOT NULL DEFAULT '', actor TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE INDEX IF NOT EXISTS pos_member_merges_keep_idx ON pos_member_merges(keep_id, created_at DESC)`);
  await q(`ALTER TABLE dining_reservations DROP CONSTRAINT IF EXISTS dining_reservations_status_check`);
  await q(`ALTER TABLE dining_reservations ADD CONSTRAINT dining_reservations_status_check CHECK (status IN ('new','confirmed','arrived','cancelled','no_show'))`);
  // 場地申請＝待審的活動：申請送出即建立草稿活動，review_status 記審核結果（NULL＝平台自建）。舊申請補建。
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS review_status TEXT CHECK (review_status IN ('pending','approved','rejected'))`);
  // 合作夥伴：管理員設定；夥伴信箱（完整 Email 或 @網域）底下的會員建立的活動可標註為該夥伴活動，參加者依場數累積夥伴徽章
  await q(`CREATE TABLE IF NOT EXISTS partners (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', logo_url TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '', emails JSONB NOT NULL DEFAULT '[]'::jsonb, visible BOOLEAN NOT NULL DEFAULT true, sort INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`ALTER TABLE events ADD COLUMN IF NOT EXISTS partner_id TEXT REFERENCES partners(id) ON DELETE SET NULL`);
  await q(`CREATE INDEX IF NOT EXISTS events_partner_idx ON events(partner_id) WHERE partner_id IS NOT NULL`);
  await q(`UPDATE events e SET review_status=a.status FROM event_applications a WHERE a.event_id=e.id AND e.review_status IS NULL`);
  for (const a of (await q(`SELECT * FROM event_applications WHERE event_id IS NULL ORDER BY created_at`)).rows) {
    const client = await pool.connect();
    try { await client.query('BEGIN'); await createApplicationEvent(client, a); await client.query('COMMIT'); }
    catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  // 票種是唯一售票來源：沒有票種＝尚未開賣（不再自動補「一般票」）；開賣／截止時間只看各票種
}

async function seedBond() {
  await q(
    `INSERT INTO bonds (id,project_name,target_amount,interest_rate,min_term,max_term,status,progress)
     VALUES ('b1','Taiwan Talent Hub',$1,0,$2,$3,'預售中',42) ON CONFLICT (id) DO NOTHING`,
    [TARGET, MIN_TERM, MAX_TERM]
  );
}

// 空間介紹（menu 頁四樓文案）：既有內容不覆蓋，僅補缺漏的語系鍵值
async function seedSpaceContent() {
  const content = await readContent();
  const miss = missingSpaceSeedKeys(content);
  for (const key of miss) {
    const value = SPACE_SEED[key];
    if (!value) continue;
    await q(
      `INSERT INTO site_content (key,value,updated_at) VALUES ($1,$2,now())
       ON CONFLICT (key) DO NOTHING`,
      [key, value]
    );
  }
}

// 社群貼文：依固定 id 補缺（不覆蓋後台編輯）；FORCE_SOCIAL_SEED=1 時覆寫內容欄位
async function seedSocialPosts() {
  const force = process.env.FORCE_SOCIAL_SEED === '1' || process.env.FORCE_SOCIAL_SEED === 'true';
  let posts;
  try {
    posts = loadSocialSeedPosts();
  } catch (e) {
    console.warn('[social-seed] 讀取 seed 失敗，略過：', e && e.message);
    return;
  }
  // 墓碑：後台刪除過的種子 id 不再復活（FORCE_SOCIAL_SEED=1 無視墓碑重灌）
  let dead = [];
  if (!force) {
    const row = (await q(`SELECT value FROM site_content WHERE key='social_seed_deleted'`)).rows[0];
    try { dead = JSON.parse((row && row.value) || '[]'); } catch (_) { dead = []; }
    if (!Array.isArray(dead)) dead = [];
  }
  for (const p of posts) {
    if (dead.includes(p.id)) continue;
    const scheduledAt = parseTaipei(p.scheduled_at);   // seed 排程以台北時間解讀（function 宣告有 hoisting，先用後定義無妨）
    if (scheduledAt && isNaN(scheduledAt.getTime())) {
      console.warn('[social-seed] 排程時間格式錯誤，略過：', p.id, p.scheduled_at);
      continue;
    }
    const vals = [
      p.id, p.platform, p.post_type, p.status, p.title, p.caption, p.caption_en || '', p.caption_ja || '', p.hashtags,
      JSON.stringify(p.pages || []), JSON.stringify(p.images || []),
      scheduledAt,
      p.external_url || '', p.series || '', p.phase || '', p.cta || '', p.audience || '', p.notes || '',
    ];
    try {
      if (force) {
        await q(
          `INSERT INTO social_posts (id,platform,post_type,status,title,caption,caption_en,caption_ja,hashtags,pages,images,scheduled_at,external_url,series,phase,cta,audience,notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           ON CONFLICT (id) DO UPDATE SET platform=EXCLUDED.platform, post_type=EXCLUDED.post_type,
             title=EXCLUDED.title, caption=EXCLUDED.caption, caption_en=EXCLUDED.caption_en, caption_ja=EXCLUDED.caption_ja,
             hashtags=EXCLUDED.hashtags, pages=EXCLUDED.pages,
             scheduled_at=EXCLUDED.scheduled_at, series=EXCLUDED.series, phase=EXCLUDED.phase,
             cta=EXCLUDED.cta, audience=EXCLUDED.audience, notes=EXCLUDED.notes, updated_at=now()`,
          vals
        );
      } else {
        await q(
          `INSERT INTO social_posts (id,platform,post_type,status,title,caption,caption_en,caption_ja,hashtags,pages,images,scheduled_at,external_url,series,phase,cta,audience,notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           ON CONFLICT (id) DO NOTHING`,
          vals
        );
      }
    } catch (e) {
      // 單筆匯入失敗不擋 migrate（否則整站 API 會因 dbReady=false 全回 503）
      console.warn('[social-seed] 匯入失敗，略過：', p.id, e && e.message);
    }
  }
  if (force) console.warn('[social-seed] FORCE_SOCIAL_SEED=1：已覆寫種子貼文內容。請勿長期開啟此旗標。');
}

// 菜單：缺鍵時灌入 seed（全部 published:true）；FORCE_MENU_SEED=1 時覆寫
const REDEEM_CATS = ['COFFEE', 'BEVERAGE', 'TEA', 'SPARKLING', 'DESSERT', 'SNACK', 'BREAD', 'COLD_APP', 'HOT_APP', 'FRIED'];
function redeemPointsBackfill(items) {
  let n = 0;
  for (const it of items || []) {
    if (!it.published || it.pos_only || it.custom_price || it.alcohol || !REDEEM_CATS.includes(it.cat) || Number(it.points) > 0 || !(it.price > 0)) continue;
    it.points = Math.ceil(it.price / 10); n++;
  }
  return n;
}
async function seedMenuContent() {
  const force = process.env.FORCE_MENU_SEED === '1' || process.env.FORCE_MENU_SEED === 'true';
  await migrateMenuPerBrand();   // 一次性：舊單一菜單 → 各品牌一份（KK 11/11），要在任何菜單回填之前
  const content = { [MENU_CONTENT_KEY]: await menuJson() };
  if (!shouldWriteMenuSeed(content, force)) {
    // 一次性：咖啡、飲品、小點補上兌換點數（1 點＝NT$10）；只補 points 為 0 的，做過就不再動，KK 之後在後台改的不會被蓋掉
    try {
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_points_seed_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const n = redeemPointsBackfill(doc.items);
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_points_seed_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 已補上兌換點數：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 兌換點數回填略過：', e && e.message); }
    // 一次性：在咖啡四個套餐（貝果／飯糰／早午餐／下午茶）；已有同名就略過，做過就不再動，之後在後台改的不會被蓋掉
    try {
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_combo_seed_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const n = require('./lib/menu-combos').comboBackfill(doc.items);
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_combo_seed_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 已補上在咖啡套餐：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 套餐回填略過：', e && e.message); }
    try {
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_combo_open_v2'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const n = require('./lib/menu-combos').comboOpen(doc.items);
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_combo_open_v2',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 套餐開放給客人掃碼點餐：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 套餐開放略過：', e && e.message); }
    try {   // 一次性：新增「麵套餐」（已有同名就略過）；直接開放給客人
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_combo_noodle_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const n = require('./lib/menu-combos').comboBackfill(doc.items, { open: true });
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_combo_noodle_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 已補上麵套餐：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 麵套餐略過：', e && e.message); }
    try {   // 一次性：在咖啡套餐飲品補莓果／鳳梨氣泡
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_combo_sparkling_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const n = require('./lib/menu-combos').comboAddSparkling(doc.items);
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_combo_sparkling_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 套餐飲品補上氣泡飲：' + n + ' 個套餐。');
      }
    } catch (e) { console.warn('[menu-seed] 套餐氣泡飲略過：', e && e.message); }
    try {   // 一次性：三點水麵套餐
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_combo_bar_noodle_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const n = require('./lib/menu-combos').barComboBackfill(doc.items);
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_combo_bar_noodle_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 已補上三點水麵套餐：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 三點水麵套餐略過：', e && e.message); }
    try {   // 一次性：約書旅 POS 方案；只補缺項，絕不覆寫現場已調整的價格或估清狀態
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_restbook_plans_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const seed = buildMenuSeedDoc(loadMenuSeedRows()).items.filter(it => it.venue === 'REST');
        const have = new Set((doc.items || []).map(it => it.id));
        const add = seed.filter(it => !have.has(it.id));
        if (add.length) {
          doc.items.push(...add);
          await menuReplace(JSON.stringify(doc));
        }
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_restbook_plans_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(add.length)]);
        console.log('[menu-seed] 已補上約書旅 POS 方案：' + add.length + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 約書旅 POS 方案略過：', e && e.message); }
    try {   // 一次性：約書旅空間方案由 SPACE 拆成交誼廳／靜讀室兩類；只改仍是 SPACE 的分類，價格／估清／圖片不動
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_restbook_plan_cats_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const cats = new Map(buildMenuSeedDoc(loadMenuSeedRows()).items.filter(it => it.venue === 'REST').map(it => [it.id, it.cat]));
        let n = 0;
        for (const it of doc.items || []) {
          const cat = cats.get(it.id);
          if (cat && it.cat === 'SPACE') { it.cat = cat; n++; }
        }
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_restbook_plan_cats_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 約書旅空間方案已分成交誼廳／靜讀室：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 約書旅方案分類略過：', e && e.message); }
    try {   // 一次性：約書旅 POS 插圖；只補空白圖片，現場上傳實拍圖優先
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_restbook_plan_images_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const images = new Map(buildMenuSeedDoc(loadMenuSeedRows()).items.filter(it => it.venue === 'REST').map(it => [it.id, it.image]));
        let n = 0;
        for (const it of doc.items || []) {
          const image = images.get(it.id);
          if (image && !String(it.image || '').trim()) { it.image = image; n++; }
        }
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_restbook_plan_images_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 已補上約書旅 POS 插圖：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 約書旅 POS 插圖略過：', e && e.message); }
    try {   // 一次性（KK 11/15 空間情境）：約書旅方案補計時欄位（space_role／space_minutes）、新增等等空間方案；只補缺的，價格與估清不動
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_space_plans_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const n = posSpace.planBackfill(doc.items || (doc.items = []));
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_space_plans_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 空間情境方案已補上計時欄位／等等空間方案：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 空間情境方案略過：', e && e.message); }
    try {   // 二樓專屬區尖峰／月票 POS 品項（既有 menu_space_plans_v1 不會再跑）
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_space_assigned_peak_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const n = posSpace.planBackfill(doc.items || (doc.items = []));
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_space_assigned_peak_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 二樓專屬區尖峰／月票 POS 品項：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 二樓專屬區尖峰品項略過：', e && e.message); }
    try {   // 一次性（KK 12/28）：等等空間 POS 補「其他」（現場輸入金額），與在咖啡／三點水一致；只補缺的
      const done = (await q(`SELECT 1 FROM site_content WHERE key='menu_stay_other_v1'`)).rows.length;
      if (!done) {
        const doc = JSON.parse(await menuJson());
        const n = posSpace.planBackfill(doc.items || (doc.items = []));
        if (n > 0) await menuReplace(JSON.stringify(doc));
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_stay_other_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[menu-seed] 等等空間「其他」品項：' + n + ' 項。');
      }
    } catch (e) { console.warn('[menu-seed] 等等空間其他品項略過：', e && e.message); }
    try {   // 一次性：把已付、還沒入 POS 帳的等等空間 Stripe 會籍補成查單／入場單（KK 11/17 官網付款 POS 看不到）
      const done = (await q(`SELECT 1 FROM site_content WHERE key='online_plan_pos_v1'`)).rows.length;
      if (!done) {
        const rows = (await q(`SELECT e.id,e.user_id,e.plan,e.source_id,e.purchased_at,u.name,u.phone,u.phone_e164
          FROM entitlements e JOIN users u ON u.id=e.user_id
          WHERE e.source='stripe' AND e.source_id LIKE 'cs_%'
            AND NOT EXISTS (SELECT 1 FROM table_orders o WHERE o.payer->>'stripe_session'=e.source_id)`)).rows;
        let n = 0;
        for (const r of rows) {
          const client = await pool.connect();
          try {
            await client.query('BEGIN');
            const built = await stayPlanLines(r.plan, PLAN_PRICE_TWD[r.plan] || 0);
            const pos = await ensureOnlineSpaceOrder(client, { venue: 'STAY', user: { id: r.user_id, name: r.name, phone: r.phone, phone_e164: r.phone_e164 }, stripeSession: r.source_id, amount: PLAN_PRICE_TWD[r.plan] || 0, lines: built.lines, prepaid: built.prepaid, earnYan: false });
            if (pos.mismatch) await client.query('ROLLBACK');
            else { await client.query('COMMIT'); n++; }
          } catch (e) { await client.query('ROLLBACK').catch(() => {}); console.warn('[online-plan-pos]', r.source_id, e.message); }
          finally { client.release(); }
        }
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('online_plan_pos_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(n)]);
        console.log('[online-plan-pos] 已補上 POS 訂單：' + n + ' 筆。');
      }
    } catch (e) { console.warn('[online-plan-pos] 略過：', e && e.message); }
    try {   // 補單的 paid_at 曾是部署當下，改回 entitlement 購買時間，查單才落在付款日
      const done = (await q(`SELECT 1 FROM site_content WHERE key='online_plan_pos_paid_at_v1'`)).rows.length;
      if (!done) {
        const r = await q(`UPDATE table_orders o SET paid_at=e.purchased_at FROM entitlements e
          WHERE e.source='stripe' AND e.source_id=o.payer->>'stripe_session' AND o.payer->>'method'='stripe'
            AND o.paid_at>e.purchased_at+interval '10 minutes'`);
        await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('online_plan_pos_paid_at_v1',$1,now()) ON CONFLICT (key) DO NOTHING`, [String(r.rowCount||0)]);
        console.log('[online-plan-pos] 已把付款時間改回購買時間：' + (r.rowCount||0) + ' 筆。');
      }
    } catch (e) { console.warn('[online-plan-pos-paid-at] 略過：', e && e.message); }
    try {   // 每次開機：套餐選項補 id、同步品名（品項改名不脫鉤）
      const doc = JSON.parse(await menuJson());
      const n = require('./lib/menu-combos').comboRelink(doc.items);
      if (n > 0) { await menuReplace(JSON.stringify(doc)); console.log('[menu-seed] 套餐選項已對應品項：' + n + ' 個套餐。'); }
    } catch (e) { console.warn('[menu-seed] 套餐對應略過：', e && e.message); }
    // 既有菜單：僅補上缺少的日文品名（不動已填內容）
    try {
      const doc = JSON.parse(await menuJson());   // 重新讀：前面的一次性回填已更新 DB，用啟動時的舊 content.menu 會把它們蓋回去
      if (require('./lib/menu-ja').fillMenuJa(doc.items) > 0) {
        await menuReplace(JSON.stringify(doc));
        console.log('[menu-seed] 已補上菜單日文品名。');
      }
    } catch (e) { console.warn('[menu-seed] 日文回填略過：', e && e.message); }
    return;
  }
  let rows;
  try {
    rows = loadMenuSeedRows();
  } catch (e) {
    console.warn('[menu-seed] 讀取 seed 失敗，略過：', e && e.message);
    return;
  }
  const doc = buildMenuSeedDoc(rows);
  const v = validateMenuSeedDoc(doc);
  if (!v.ok) {
    console.warn('[menu-seed] 驗證失敗，略過：', v.error);
    return;
  }
  const value = stringifyMenuDoc(doc);
  await menuReplace(value, { all: true });
  if (force) {
    console.warn('[menu-seed] FORCE_MENU_SEED=1：已覆寫各品牌菜單（全部已發布）。請勿長期開啟此旗標。');
  } else {
    console.log('[menu-seed] 已灌入各品牌菜單（全部已發布）。');
  }
}
/* ===== 菜單依品牌分開（KK 11/11，lib/menu-per-brand.js）：site_content 每品牌一列 menu:CAFE／BAR／STAY／REST，商店品 menu:TTH。
   讀：五列合併成一份（品項 id 全域唯一，各畫面再依 venue 過濾）；寫：只回寫有變動的品牌列，品牌之間互不覆蓋。
   舊單一列 `menu` 遷移後保留不動（回滾用），程式不再讀寫。所有菜單寫入都要在交易裡先 menuLock。 ===== */
const MENU_ROWS=[menuBrands.LEGACY_KEY,...menuBrands.KEYS];
async function menuRead(query=q){const rows=(await query('SELECT key,value FROM site_content WHERE key=ANY($1::text[])',[MENU_ROWS])).rows;return {json:menuBrands.fromRows(rows),brand:menuBrands.hasBrandRows(rows)};}
async function menuJson(query=q){return (await menuRead(query)).json;}
async function menuLock(query){await query('SELECT pg_advisory_xact_lock(hashtext($1))',['site_content:menu']);}
/* before→after 只寫變動的品牌列；all＝五列全寫（初次灌入） */
async function menuWrite(query,before,after,{all=false,brand=true}={}){
  // 還沒遷移成品牌列（遷移失敗）：照舊寫回單一列，不要在沒複製甜點的情況下默默拆分
  const rows=all?menuBrands.split(after):!brand?{[menuBrands.LEGACY_KEY]:after}:menuBrands.changedRows(before,after);
  for(const [key,value] of Object.entries(rows))await query(`INSERT INTO site_content (key,value,updated_at) VALUES ($1,$2,now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,[key,value]);
  try{snapshotCache.at=0;}catch{}   // 開機遷移時快取可能還沒宣告
  return Object.keys(rows);
}
/* 開機回填用：整份換掉（自帶交易與鎖） */
async function menuReplace(next,opt={}){
  const client=await pool.connect();
  try{await client.query('BEGIN');await menuLock(client.query.bind(client));const cur=await menuRead(client.query.bind(client));
    await menuWrite(client.query.bind(client),cur.json,next,{...opt,brand:cur.brand});await client.query('COMMIT');}
  catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
/* 舊版 planBackfill 只新增品項。兩個服務共用同一把菜單鎖，更新和版本標記一起提交。 */
async function alignStayMenuOnce(mark = 'menu_stay_site_v1', align = posSpace.alignStayMenu) {
  const client = await pool.connect();
  const Q = client.query.bind(client);
  try {
    await Q('BEGIN');
    await menuLock(Q);
    if ((await Q('SELECT 1 FROM site_content WHERE key=$1', [mark])).rowCount) {
      await Q('COMMIT');
      return;
    }
    const row = (await Q('SELECT value FROM site_content WHERE key=$1 FOR UPDATE', [menuBrands.keyFor('STAY')])).rows[0];
    if (!row) { await Q('ROLLBACK'); return; }
    const doc = JSON.parse(row.value);
    if (!Array.isArray(doc.items) || doc.items.some(it => menuBrands.keyOfItem(it) !== 'menu:STAY') ||
        new Set(doc.items.map(it => it.id)).size !== doc.items.length) throw Error('等等空間菜單格式或品項代碼有誤');
    const changed = align(doc.items);
    if (changed.length) {
      doc.updated_at = new Date().toISOString();
      await menuWrite(Q, row.value, JSON.stringify(doc));
    }
    await Q('INSERT INTO site_content (key,value,updated_at) VALUES ($1,$2,now())', [mark, JSON.stringify(changed)]);
    await Q('COMMIT');
    console.log('[menu-seed] 等等空間官網方案更新 ' + changed.length + ' 項。');
  } catch (e) {
    await Q('ROLLBACK').catch(() => {});
    console.warn('[menu-seed] 等等空間方案未更新：', e.message);
  } finally { client.release(); }
}
async function alignKioskCatalog() {
  const client = await pool.connect();
  const query = client.query.bind(client);
  try {
    await query('BEGIN');
    await menuLock(query);
    const changed = await require('./lib/stay-catalog-view').alignCatalogView(query);
    await query('COMMIT');
    if (changed) console.log('[menu-seed] 自助機查價已同步二樓九種時數。');
  } catch (error) {
    await query('ROLLBACK').catch(() => {});
    console.warn('[menu-seed] 自助機查價未更新', error.code || error.message);
  } finally { client.release(); }
}
/* 一次性遷移（menu_per_brand_v1）：舊 menu 拆成各品牌；甜點取消共用——近 30 天在別的品牌賣過的複製一份給那個品牌
   （新 id＝原 id_品牌小寫，連配方一起複製），之後各自維護、各自估清。報告寫在 site_content.menu_per_brand_v1 */
async function migrateMenuPerBrand(){
  const client=await pool.connect();
  try{await client.query('BEGIN');const Q=client.query.bind(client);await menuLock(Q);
    const rows=(await Q('SELECT key,value FROM site_content WHERE key=ANY($1::text[])',[MENU_ROWS])).rows;
    const legacy=rows.find(r=>r.key===menuBrands.LEGACY_KEY)?.value;
    if(menuBrands.hasBrandRows(rows)||!legacy||!String(legacy).trim()){await client.query('ROLLBACK');return;}
    const sales={},has=async t=>!!(await Q('SELECT to_regclass($1) AS t',[t])).rows[0]?.t;
    if(await has('public.table_orders'))for(const r of (await Q(`SELECT DISTINCT l->>'item_id' AS id,l->>'venue' AS venue FROM table_orders o,jsonb_array_elements(o.items) l WHERE o.status<>'void' AND o.paid_at>now()-interval '30 days' AND l->>'cat'='DESSERT' AND NOT COALESCE((l->>'cancelled')::boolean,false)`)).rows)(sales[r.id]=sales[r.id]||[]).push(r.venue);
    const out=menuBrands.migrateLegacy(legacy,sales);
    for(const [key,value] of Object.entries(out.rows))await Q('INSERT INTO site_content (key,value,updated_at) VALUES ($1,$2,now()) ON CONFLICT (key) DO NOTHING',[key,value]);
    if(await has('public.pos_menu_recipes'))for(const c of out.copies)await Q('INSERT INTO pos_menu_recipes (item_id,lines,updated_at) SELECT $2,lines,now() FROM pos_menu_recipes WHERE item_id=$1 ON CONFLICT (item_id) DO NOTHING',[c.from,c.to]);
    const counts=Object.fromEntries(Object.entries(out.rows).map(([k,v])=>[k,JSON.parse(v).items.length]));
    await Q(`INSERT INTO site_content (key,value,updated_at) VALUES ('menu_per_brand_v1',$1,now()) ON CONFLICT (key) DO NOTHING`,[JSON.stringify({at:new Date().toISOString(),source:JSON.parse(legacy).items.length,counts,copies:out.copies})]);
    await client.query('COMMIT');
    console.log('[menu-per-brand] 已拆成各品牌菜單：'+JSON.stringify(counts)+'；甜點複製 '+out.copies.length+' 項');
  }catch(e){await client.query('ROLLBACK').catch(()=>{});console.warn('[menu-per-brand] 遷移失敗，維持舊菜單：',e&&e.message);}finally{client.release();}
}

/* ---------- token (HMAC) ---------- */
const signToken = (payload, options) => signSession(payload, SECRET, options);
const verifyToken = (token, options) => verifySession(token, SECRET, options);

/* ---------- SELECT 片段（日期格式化成 YYYY/MM/DD） ---------- */
const SEL_USER = `id,name,email,phone,invite_code,id_no,address,bank,status,can_view,is_admin,admin_brand,to_char(created_at,'YYYY/MM/DD') AS created_at`;
const SEL_C = `id,user_id,amount::bigint,interest_rate,term_years,
  to_char(start_date,'YYYY/MM/DD') AS start_date,
  to_char(maturity_date,'YYYY/MM/DD') AS maturity_date,
  contract_status,payment_status,membership_status,cert_no`;
const SEL_UPD = `id,title,content,type,to_char(published_at,'YYYY/MM/DD') AS published_at`;
const SEL_EVENT = `e.id,e.slug,e.title,e.description,e.location,e.translations,e.rich_content,e.event_details,e.tickets,e.registration_settings,e.owner_id,(SELECT name FROM users WHERE id=e.owner_id) AS organizer_name,COALESCE((SELECT jsonb_agg(h.name ORDER BY h.name) FROM event_hosts h WHERE h.event_id=e.id AND h.is_visible=true),'[]'::jsonb) AS host_names,e.capacity,e.price_twd,e.visibility,e.registration_mode,e.registration_url,e.status,e.review_status,e.partner_id,(SELECT jsonb_build_object('id',p.id,'name',p.name,'slug',p.slug,'logo_url',p.logo_url,'url',p.url) FROM partners p WHERE p.id=e.partner_id) AS partner,
  to_char(e.starts_at AT TIME ZONE 'Asia/Taipei','YYYY/MM/DD HH24:MI') AS starts_at,
  to_char(e.starts_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD"T"HH24:MI') AS starts_at_iso,
  to_char(e.ends_at AT TIME ZONE 'Asia/Taipei','YYYY/MM/DD HH24:MI') AS ends_at,
  to_char(e.ends_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD"T"HH24:MI') AS ends_at_iso`;
const SEL_ENT = `id,user_id,plan,source,source_id,
  purchased_at, activated_at, starts_at, ends_at, transferred_from`;
const numify = rows => rows.map(r => ({ ...r, amount: r.amount != null ? Number(r.amount) : r.amount }));
const FLOOR_PLANS = ['opening_unlimited', 'founding_resident_month', 'founding_resident_year', 'day_4h', 'day_12h', ...ASSIGNED_PLANS, 'month', 'quarter', 'year', 'year_promo']; // 後台補發可用；線上販售只限 SALE_PLANS
const PROMO_SALE_END = '2026-12-31'; // 開幕優惠（年會員 18 個月）售止日，含當日
const promoOpen = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) <= PROMO_SALE_END;

function rowToEnt(r) {
  if (!r) return null;
  return {
    ...r,
    purchased_at: r.purchased_at ? new Date(r.purchased_at) : null,
    activated_at: r.activated_at ? new Date(r.activated_at) : null,
    starts_at: r.starts_at ? new Date(r.starts_at) : null,
    ends_at: r.ends_at ? new Date(r.ends_at) : null,
  };
}

async function loadEntitlements(userId) {
  return (await q(
    `SELECT ${SEL_ENT} FROM entitlements WHERE user_id=$1 ORDER BY purchased_at`,
    [userId]
  )).rows.map(rowToEnt);
}

async function persistLazyActivations(ents, now = new Date()) {
  const out = [];
  for (const e of ents) {
    const { changed, entitlement } = applyLazyAutoActivate(e, now);
    if (!changed) { out.push(e); continue; }
    const r = await q(
      `UPDATE entitlements SET activated_at=$2, starts_at=$3, ends_at=$4
       WHERE id=$1 AND activated_at IS NULL
       RETURNING ${SEL_ENT}`,
      [e.id, entitlement.activated_at, entitlement.starts_at, entitlement.ends_at]
    );
    out.push(r.rows[0] ? rowToEnt(r.rows[0]) : (await loadEntitlements(e.user_id)).find(x => x.id === e.id) || entitlement);
  }
  return out;
}

async function memberAccessFor(userId, now = new Date()) {
  let ents = await loadEntitlements(userId);
  ents = await persistLazyActivations(ents, now);
  return deriveMemberAccess(ents, now);
}

function accessSummary(access) {
  return [
    ...(access.activeEntitlements || []).map(e => e.plan),
    ...(access.pending || []).map(e => e.plan + '（待啟用）'),
  ].join('、') || '—';
}

async function ensureFoundingEntitlement(commitment) {
  // commitment: { id, user_id, start_date, maturity_date, payment_status, membership_status }
  if (commitment.payment_status !== '已付款') return null;
  const starts = new Date(String(commitment.start_date).replace(/\//g, '-') + 'T00:00:00.000Z');
  const maturityDay = String(commitment.maturity_date).replace(/\//g, '-');
  const maturityStart = new Date(maturityDay + 'T00:00:00.000Z');
  // maturity_date 是會籍末日；ends_at 為末日次日 00:00 UTC，採半開區間 [starts, ends)。
  const endsExclusive = new Date(maturityStart.getTime() + 24 * 3600 * 1000);
  const id = uid('en_');
  const r = await q(
    `INSERT INTO entitlements
      (id,user_id,plan,source,source_id,purchased_at,activated_at,starts_at,ends_at)
     VALUES ($1,$2,'founding','commitment',$3,now(),$4,$4,$5)
     ON CONFLICT (source, source_id) DO UPDATE SET
       starts_at=EXCLUDED.starts_at, ends_at=EXCLUDED.ends_at,
       activated_at=COALESCE(entitlements.activated_at, EXCLUDED.activated_at)
     RETURNING ${SEL_ENT}`,
    [id, commitment.user_id, commitment.id, starts, endsExclusive]
  );
  return rowToEnt(r.rows[0]);
}

/* ---------- 活動付款核銷（webhook 與成功頁共用；冪等） ---------- */
async function activateAdditionalOrder(client,order,reg){
 if(!(await client.query('SELECT 1 FROM event_attendees WHERE registration_id=$1 LIMIT 1',[reg.id])).rowCount){const buyer=(await client.query('SELECT name,email FROM users WHERE id=$1',[reg.user_id])).rows[0];for(let i=0;i<reg.quantity;i++)await client.query('INSERT INTO event_attendees(id,registration_id,name,email,ordinal) VALUES($1,$2,$3,$4,$5)',[uid('att_'),reg.id,buyer.name,buyer.email,i]);}

 for(const [i,a] of order.attendees.entries())await client.query('INSERT INTO event_attendees(id,registration_id,name,email,ordinal,order_id) VALUES($1,$2,$3,$4,$5,$6)',[uid('att_'),reg.id,a.name,a.email,reg.quantity+i,order.id]);
 await client.query("UPDATE event_ticket_orders SET status='registered',amount_paid=amount_due,paid_at=CASE WHEN amount_due>0 THEN now() ELSE NULL END WHERE id=$1",[order.id]);
 await client.query('UPDATE event_regs SET quantity=quantity+$2,checked_in_at=NULL WHERE id=$1',[reg.id,order.quantity]);
 await recordEventActivity(client,reg.event_id,reg.id,reg.user_id,'additional_registered');
}
async function fulfillAdditionalCheckout(session){
 const meta=session?.metadata;if(meta?.kind!=='event-additional-tickets'||session.payment_status!=='paid')return {ignored:true};
 const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[meta.event_id]);
 const reg=(await client.query('SELECT * FROM event_regs WHERE id=$1 FOR UPDATE',[meta.registration_id])).rows[0];
 const order=(await client.query('SELECT * FROM event_ticket_orders WHERE id=$1 FOR UPDATE',[meta.order_id])).rows[0];
 if(!reg||!order||reg.user_id!==meta.user_id||reg.event_id!==meta.event_id||order.registration_id!==reg.id||order.ticket_version!==reg.ticket_version||order.stripe_session_id!==session.id)return {ignored:true};
 if(order.status==='registered'){await client.query('COMMIT');return {already:true};}
 if(order.status!=='pending_payment'||reg.status!=='registered')return {ignored:true};
 if(session.currency!=='twd'||session.amount_total!==order.amount_due*100)throw new Error('加購付款金額與訂單不符');
 await client.query('UPDATE event_ticket_orders SET stripe_payment_intent_id=$2 WHERE id=$1',[order.id,typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id]);
 await activateAdditionalOrder(client,order,reg);await client.query('COMMIT');
 trackPaid('event', session.id, Math.round(Number(session.amount_total) / 100), session.customer_details?.email || session.customer_email);
 return {paid:true};
 }finally{await client.query('ROLLBACK');client.release();}
}

async function fulfillEventCheckout(session) {
  const meta = session && session.metadata;
  if(!meta||meta.kind!=='event-registration')return {ignored:true};
  const authorization=meta.capture_required==='true'&&session.payment_status!=='paid';
  if(!authorization&&session.payment_status!=='paid')return {ignored:true};
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const reg = (await client.query(`SELECT * FROM event_regs WHERE id=$1 FOR UPDATE`, [meta.registration_id])).rows[0];
    if (!reg || reg.event_id !== meta.event_id || reg.user_id !== meta.user_id || reg.stripe_session_id !== session.id) {
      await client.query('ROLLBACK');
      return { ignored: true };
    }
    if (reg.status === 'registered') {
      await client.query('COMMIT');
      return { already: true, registrationId: reg.id };
    }
    if (reg.status !== 'pending_payment') {
      await client.query('ROLLBACK');
      return { ignored: true };
    }
    if (session.currency !== 'twd' || !Number.isSafeInteger(session.amount_total) || session.amount_total !== Number(reg.amount_due) * 100)
      throw new Error('活動付款金額或幣別與報名快照不符');
    if(authorization){
      const intent=await stripe.paymentIntents.retrieve(typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id,{expand:['latest_charge']});
      if(intent.status!=='requires_capture'||intent.amount!==reg.amount_due*100||intent.currency!=='twd'){await client.query('ROLLBACK');return {ignored:true};}
      const deadline=intent.latest_charge?.payment_method_details?.card?.capture_before;
      const expires=new Date(Math.min(deadline?deadline*1000:Infinity,Date.now()+24*3600000));
      await client.query("UPDATE event_regs SET status='pending_approval',stripe_payment_intent_id=$2,authorization_expires_at=$3,checkout_expires_at=NULL WHERE id=$1",[reg.id,intent.id,expires]);
      await client.query('COMMIT');return {authorized:true,registrationId:reg.id};
    }
    const paidTwd = session.amount_total / 100;
    const paymentIntent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
    await client.query(
      `UPDATE event_regs SET status='registered',amount_paid=$2,stripe_payment_intent_id=$3,paid_at=now()
       WHERE id=$1`,
      [reg.id, paidTwd, paymentIntent || null]
    );
    await client.query('COMMIT');
    notifyRegistration(reg.user_id, reg.event_id);
    trackPaid('event', session.id, paidTwd, session.customer_details?.email || session.customer_email);
    return { already: false, registrationId: reg.id };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function expireEventCheckout(session) {
  const meta = session && session.metadata;
  if (!meta || meta.kind !== 'event-registration') return;
  await q(
    `UPDATE event_regs SET status='expired'
     WHERE id=$1 AND stripe_session_id=$2 AND status='pending_payment'`,
    [meta.registration_id, session.id]
  );
}

/* ---------- 一般會籍線上購買：Stripe 結帳完成後開通 ---------- */

/* 線上付款入 POS 帳（KK 11/17）：Stripe 會籍／貴賓室付款完成後寫 table_orders，查單與日結才看得到。
   單日／計時方案再開一張「線上已付・未入場」入場單（space.prepaid）；月季年會籍只入帳、不佔席。冪等＝payer.stripe_session。 */
async function ensureOnlineSpaceOrder(client, { venue, user, stripeSession, intent, amount, lines, prepaid, booking, earnYan = true }) {
  const dup = (await client.query("SELECT id,table_no,session_id FROM table_orders WHERE payer->>'stripe_session'=$1", [stripeSession])).rows[0];
  if (dup) return { already: true, order_id: dup.id, table: dup.table_no, id: dup.session_id };
  const open = (await client.query("SELECT table_no FROM table_sessions WHERE status='open'")).rows;
  const table = posSpace.nextEntryNo(new Set(open.map(r => r.table_no)));
  if (!table) return { mismatch: true };
  const orderId = uid('to_'), sid = uid('ts_');
  const payer = { method: 'stripe', name: user?.name || '', stripe_session: stripeSession, payment_intent: intent || null, online: true, member_id: user.id, member_phone: user?.phone_e164 || user?.phone || '' };
  const orderLines = lines.map(l => ({ ...l, order_id: orderId }));
  if (earnYan && user && amount > 0) {
    try { const yanOut = await applyYanForCheckout(client, { user, orderId, amount, brand: venue }); payer.yan_earned = yanOut.earned; }
    catch (e) { console.warn('[online-space] 累點失敗', e.message); }
  }
  const space = prepaid ? { seat: '', headcount: 1, in_at: null, out_at: null, prepaid: true, online: true, member_id: user.id, member_name: user?.name || '', ...booking } : null;
  await client.query(
    `INSERT INTO table_sessions(id,table_no,status,party_votes,venue,items,space,user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [sid, table, prepaid ? 'open' : 'closed', JSON.stringify(tableOrders.partySetByPos({}, 1)), venue, JSON.stringify(orderLines), space ? JSON.stringify(space) : null, user.id]);
  await client.query(
    `INSERT INTO table_orders(id,session_id,table_no,items,amount,payer,status,done_at,user_id) VALUES($1,$2,$3,$4,$5,$6,'done',now(),$7)`,
    [orderId, sid, table, JSON.stringify(orderLines), amount, JSON.stringify(payer), user.id]);
  return { already: false, order_id: orderId, table, id: sid };
}
/* 二樓專屬區床墊加購單價（KK 12/25：500→300）；舊結帳單沒有 mattress_twd，沿用當時的 500 核對 */
const MATTRESS_TWD = 300;
const MATTRESS_LEGACY_TWD = 500;
function mattressPaidTwd(meta) { const v = Number(meta && meta.mattress_twd); return Number.isInteger(v) && v > 0 ? v : MATTRESS_LEGACY_TWD; }

/* 已結帳的二樓專屬區依結帳當下記在 metadata 的 peak 旗標計價（KK 12/31 尖峰規則改版前的訂單不受新規則影響）；舊單沒旗標才依入場時間重算 */
function paidAssignedPrice(plan, meta, entryAt) {
  // Stripe sessions issued before the new tariff keep their original peak amount.
  if (!meta.fare_v && meta.peak === '1') {
    if (plan === 'assigned_8h') return 800;
    if (plan === 'assigned_10h') return 1000;
  }
  if (ASSIGNED_PEAK_TWD[plan] && (meta?.peak === '1' || meta?.peak === '0')) return meta.peak === '1' ? ASSIGNED_PEAK_TWD[plan] : PLAN_PRICE_TWD[plan];
  return assignedPrice(plan, entryAt);
}
async function stayPlanLines(plan, price, extra = {}) {
  let itemKey = plan;
  const base = ASSIGNED_PLANS.includes(plan) ? (extra.base || assignedPrice(plan, extra.entryAt || new Date())) : (PLAN_PRICE_TWD[plan] || price);
  if (ASSIGNED_PEAK_TWD[plan] && (extra.paidPeak || base === ASSIGNED_PEAK_TWD[plan])) itemKey = plan + '_peak';
  const itemId = posSpace.STAY_PLAN_ITEMS[itemKey];
  if (itemId) {
    const menu = extra.client ? (await menuRead(extra.client.query.bind(extra.client))).json : await contentValue('menu');
    const menuAll = tableOrders.menuIndex(menu, 'STAY', { posOnly: true });
    if (extra.base) {
      const item = posSpace.issuedTicket(menuAll, itemId);
      if (item && extra.paidPeak && base !== ASSIGNED_PEAK_TWD[plan]) menuAll.set(itemId, { ...item, price: base });
    }
    try {
      let lines = tableOrders.posAddLine([], menuAll, { item_id: itemId, qty: 1, device_name: '官網' });
      if (extra.mattress) {
        try { lines = tableOrders.posAddLine(lines, menuAll, { item_id: 'm_stay_space_assigned_mattress', qty: 1, device_name: '官網' }); }
        catch (e) { console.warn('[online-space] 菜單沒有床墊加購', e.message); }
      }
      return { lines, prepaid: true };
    } catch (e) { console.warn('[online-space] 菜單沒有', itemId, e.message); }
  }
  return { lines: [{ line: uid('ln_').slice(0, 16), item_id: 'plan:' + plan, zh: PLAN_LABEL[plan] || plan, cat: 'SPACE', venue: 'STAY', qty: 1, price, by: '官網' }], prepaid: false };
}

async function fulfillPlanCheckout(session) {
  const meta = session && session.metadata;
  if (!meta || meta.kind !== 'plan' || session.payment_status !== 'paid') return { ignored: true };
  trackPaid('plan', session.id, Math.round(Number(session.amount_total) / 100), session.customer_details?.email || session.customer_email);
  if (session.mode === 'subscription') return session.invoice ? fulfillResidentInvoice(typeof session.invoice === 'string' ? session.invoice : session.invoice.id) : { ignored: true };
  if (!FLOOR_PLANS.includes(meta.plan) || !meta.user_id) return { ignored: true };
  const entryAt = ASSIGNED_PLANS.includes(meta.plan) ? parseEntryAt(meta.entry_at, new Date()) : null;
  const planBase = ASSIGNED_PLANS.includes(meta.plan) ? paidAssignedPrice(meta.plan, meta, entryAt) : PLAN_PRICE_TWD[meta.plan];
  const expectAmt = planBase * 100 + (meta.mattress === '1' ? mattressPaidTwd(meta) * 100 : 0);
  if (session.currency !== 'twd' || session.amount_total !== expectAmt) throw new Error('會籍付款金額與方案不符');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (ASSIGNED_PLANS.includes(meta.plan)) {
      const decision = await stayOnline.checkPaid(client, session, entryAt);
      if (decision !== 'ok') {
        await client.query('COMMIT');
        if (decision === 'already') return { already: true };
        if (decision === 'refund') await stayOnline.refundRejected(client, stripe, session);
        return { soldOut: true };
      }
    }
    const id = uid('en_');
    const immediate = meta.plan === 'founding_resident_month' || meta.plan === 'founding_resident_year' || meta.plan === 'assigned_month';
    const activatedAt = immediate ? new Date() : null;
    let startsAt = activatedAt, endsAt = activatedAt ? endsAtAfterActivation(meta.plan, activatedAt) : null;
    if (ASSIGNED_PLANS.includes(meta.plan) && meta.plan !== 'assigned_month') {
      const win = assignedWindow(meta.plan, entryAt);
      startsAt = win.start; endsAt = win.end;
    }
    const inserted = (await client.query(
      `INSERT INTO entitlements (id,user_id,plan,source,source_id,purchased_at,activated_at,starts_at,ends_at)
       VALUES ($1,$2,$3,'stripe',$4,now(),$5,$6,$7) ON CONFLICT (source,source_id) DO NOTHING RETURNING id`,
      [id, meta.user_id, meta.plan, session.id, activatedAt, startsAt, endsAt])).rows[0];
    const user = (await client.query('SELECT id,name,phone,phone_e164 FROM users WHERE id=$1', [meta.user_id])).rows[0];
    const amount = expectAmt / 100;
    const booking = ASSIGNED_PLANS.includes(meta.plan) ? {
      assigned: true, entitlement: id, plan: meta.plan, starts_at: startsAt, ends_at: endsAt,
      ...(meta.stay_pass_v === '2' && meta.plan !== 'assigned_month' ? { stay_pass_v: 2 } : {})
    } : undefined;
    const built = await stayPlanLines(meta.plan, amount, { client, mattress: meta.mattress === '1', entryAt, paidPeak: meta.peak === '1', base: booking ? planBase : undefined });
    if (booking?.stay_pass_v && (!built.prepaid || built.lines.reduce((sum, l) => sum + l.qty * l.price, 0) !== amount)) {
      throw new Error('二樓專屬區 POS 品項或金額不符');
    }
    const pos = user ? await ensureOnlineSpaceOrder(client, { venue: 'STAY', user, stripeSession: session.id, intent: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id, amount, lines: built.lines, prepaid: built.prepaid, booking, earnYan: !!inserted }) : { mismatch: true };
    if (booking && pos.mismatch) throw new Error('二樓專屬區 POS 尚未建單');
    if (!inserted) { await client.query('COMMIT'); return { already: true, table: pos.table }; }
    await client.query('COMMIT');
    issueOnlineInvoiceLater(pos.order_id);
    notifyPlanPurchased(meta.user_id, meta.plan, amount, booking);
    const where = built.prepaid ? `等等空間 POS 入場管理「${pos.table || ''}」線上已付，客人到場出示會員卡掃碼入場` : `等等空間 POS 查單看得到這筆（${PLAN_LABEL[meta.plan]} NT$${amount}）`;
    userContact(meta.user_id).then(u => lineService.notifyStaff(`🪪 等等空間線上購買：${u?.name || '會員'}｜${PLAN_LABEL[meta.plan] || meta.plan}（NT$${amount}）${pos.table ? '｜'+pos.table : ''}\n${where}`)).catch(() => {});
    return { already: false, entitlementId: id, table: pos.table };
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}

/* 進駐方案（KK 11/19）：年約 12 期、每月 Stripe 訂閱自動扣款。每張已付款 invoice 開通一期（invoice 的計費區間），
   入 POS 帳並開發票；第一期付款後把訂閱 cancel_at 設在第 12 期結束，滿期自動停扣。冪等＝entitlements(source='stripe_inv', invoice id)。 */
const invoiceSubId = inv => { const s = inv?.parent?.subscription_details?.subscription || inv?.subscription; return typeof s === 'string' ? s : s?.id || null; };
async function fulfillResidentInvoice(invoiceOrId) {
  if (!stripe) return { ignored: true };
  const inv = typeof invoiceOrId === 'string' ? await stripe.invoices.retrieve(invoiceOrId) : invoiceOrId;
  const subId = invoiceSubId(inv);
  if (!inv || inv.status !== 'paid' || !subId) return { ignored: true };
  const sub = await stripe.subscriptions.retrieve(subId);
  const meta = sub.metadata || {};
  if (meta.kind !== 'plan' || meta.plan !== 'resident' || !meta.user_id) return { ignored: true };
  if (inv.currency !== 'twd' || inv.amount_paid !== PLAN_PRICE_TWD.resident * 100) throw new Error('進駐方案扣款金額與方案不符');
  const line = (inv.lines?.data || [])[0];
  const startsAt = new Date((line?.period?.start || inv.period_start) * 1000);
  let endsAt = new Date((line?.period?.end || inv.period_end) * 1000);
  if (!(endsAt > startsAt)) endsAt = addMonthsUTC(startsAt, 1);
  if (!sub.cancel_at && sub.status !== 'canceled') {
    const anchor = sub.start_date || Math.floor(startsAt.getTime() / 1000);
    const cancelAt = Math.floor(addMonthsUTC(new Date(anchor * 1000), RESIDENT_TERM_MONTHS).getTime() / 1000);
    try { await stripe.subscriptions.update(sub.id, { cancel_at: cancelAt, proration_behavior: 'none' }); }
    catch (e) { console.error('[resident] 設定滿期停扣失敗', sub.id, e.message); lineService.notifyStaff(`⚠️ 進駐方案訂閱 ${sub.id} 未能設定 12 期後停扣，請到 Stripe 手動設定取消日。`).catch(() => {}); }
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = uid('en_');
    const inserted = (await client.query(
      `INSERT INTO entitlements (id,user_id,plan,source,source_id,purchased_at,activated_at,starts_at,ends_at)
       VALUES ($1,$2,'resident','stripe_inv',$3,now(),$4,$4,$5) ON CONFLICT (source,source_id) DO NOTHING RETURNING id`,
      [id, meta.user_id, inv.id, startsAt, endsAt])).rows[0];
    const user = (await client.query('SELECT id,name,phone,phone_e164 FROM users WHERE id=$1', [meta.user_id])).rows[0];
    const amount = PLAN_PRICE_TWD.resident;
    const built = await stayPlanLines('resident', amount);
    const intent = inv.payments?.data?.[0]?.payment?.payment_intent || inv.payment_intent || null;
    const pos = user ? await ensureOnlineSpaceOrder(client, { venue: 'STAY', user, stripeSession: inv.id, intent: typeof intent === 'string' ? intent : intent?.id, amount, lines: built.lines, prepaid: false, earnYan: !!inserted }) : { mismatch: true };
    await client.query('COMMIT');
    if (!inserted) return { already: true };
    issueOnlineInvoiceLater(pos.order_id);
    const first = inv.billing_reason === 'subscription_create';
    if (first) notifyPlanPurchased(meta.user_id, 'resident');
    userContact(meta.user_id).then(u => lineService.notifyStaff(`🪪 等等空間進駐方案${first ? '新訂閱' : '月扣款'}：${u?.name || '會員'}（NT$${amount}）｜效期 ${fmtTaipeiDate(startsAt)}–${fmtTaipeiDate(new Date(endsAt.getTime() - 1))}`)).catch(() => {});
    return { already: false, entitlementId: id };
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
  finally { client.release(); }
}

/* ---------- 交易通知信（失敗只記 log） ---------- */
const PLAN_LABEL = { opening_unlimited: '開幕季單日不限時', founding_resident_month: '創始進駐方案 1 個月', founding_resident_year: '創始進駐方案 12 個月', day_4h: '三樓開放區半日 6 小時', day_12h: '三樓開放區全日 12 小時', ...Object.fromEntries(require('./lib/stay-pass').ALL_HOURS.map(h => ['assigned_' + h + 'h', '二樓專屬區 ' + h + ' 小時'])), assigned_month: '二樓專屬區包月', resident: '三樓開放區年約（月繳 12 期）', month: '月會員', quarter: '季會員', year: '年會員', founding: '創始會員', year_promo: '開幕優惠 年會員 18 個月' };
const fmtTaipei = d => d ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d)) : '';
const fmtTaipeiDate = d => d ? new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d)) : '';
const appKind = a => a.kind === 'business' ? '企業包場' : '社群活動';
const appVenue = a => applicationVenueText(a);
async function userContact(userId) {
  return (await q(`SELECT name,email FROM users WHERE id=$1`, [userId])).rows[0] || null;
}
/* 申請者通知一律寫入 event_application_updates 佇列（與狀態變更同一交易），由 drainApplicationMail 寄出並記錄；
 * 後台收件通知仍即時寄出，失敗只記 log。 */
function notifyAdminApplication(a) {
  sendMailQuietly({ to: NOTIFY_EMAIL, subject: `[後台] 新${appKind(a)}申請：${a.title}（${appVenue(a)}）`,
    text: `${appKind(a)}｜${appVenue(a)}\n單位：${a.community_name}\n聯絡：${a.contact_name} ${a.contact_email} ${a.contact_phone || ''}\n時段：${fmtTaipei(a.starts_at)} – ${fmtTaipei(a.ends_at)}\n人數：${a.attendees}\n\n${a.description}\n\n需求：${a.requirements || '—'}${a.addons ? '\n\n加購：\n' + (addonsText(a) || '—') + '\n應付合計：NT$' + Number(a.deposit_twd).toLocaleString('en-US') : ''}\n\n審核：${ADMIN_BASE}/admin/events`, replyTo: a.contact_email });
}
const applicationMail = require('./lib/event-application-mail');
let applicationMailDraining = false;
/** 立即寄出佇列中到期的申請者通知；同時只跑一個迴圈，其餘由每分鐘排程接手。 */
async function drainApplicationMail() {
  if (applicationMailDraining || !dbReady || !process.env.RESEND_API_KEY) return;
  applicationMailDraining = true;
  try { for (let i = 0; i < 50 && await applicationMail.deliverApplicationMailOnce(q, sendMail, { origin: SITE_BASE, replyTo: NOTIFY_EMAIL }); i++); }
  catch (e) { console.error('[application-mail]', e.message); }
  finally { applicationMailDraining = false; }
}
/** 申請即活動：建立草稿活動、申請人為負責人並加入主辦團隊（可在 App /host/<id> 先準備頁面）；公開與否由審核決定。 */
async function createApplicationEvent(client, a) {
  const id = `e_${a.id}`, slug = `${a.visibility === 'private' ? 'private-event' : eventSlug(a.title) || 'event'}-${a.id.slice(-8)}`;
  // 退票政策存在 registration_settings.refund_policy（參加者退票 DELETE /api/events/:id/register 讀這裡）
  await client.query(`INSERT INTO events(id,slug,title,description,location,starts_at,ends_at,capacity,price_twd,visibility,status,owner_id,registration_mode,registration_url,review_status,registration_settings,tickets)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,0,$9,'草稿',$10,$11,$12,$13,$14,$15)`,
    [id, slug, a.title, a.description, appVenue(a), a.starts_at, a.ends_at, a.attendees, a.visibility || 'public', a.user_id, a.registration_mode || 'native', a.registration_url || '', a.status || 'pending', JSON.stringify({ refund_policy: a.refund_policy === 'none' ? 'none' : 'accept' }), '[]']);
  await client.query('UPDATE event_applications SET event_id=$2 WHERE id=$1', [a.id, id]);
  const applicant = (await client.query('SELECT email,name FROM users WHERE id=$1', [a.user_id])).rows[0];
  await client.query(`INSERT INTO event_hosts(event_id,email,name,is_visible,can_manage,can_checkin) VALUES($1,lower($2),$3,false,true,true) ON CONFLICT(event_id,email) DO UPDATE SET can_manage=true,can_checkin=true`,
    [id, applicant?.email || a.contact_email, a.contact_name || applicant?.name || '']);
  a.event_id = id;
  return { id, slug };
}
async function queueApplicationUpdate(client, { application, kind, message = '', actor = '' }) {
  return (await client.query(
    `INSERT INTO event_application_updates (id,application_id,kind,message,actor) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [uid('eau_'), application.id, kind, message, actor])).rows[0];
}
/** 為申請列表附上進度紀錄（含每封通知信的寄送狀態）。 */
async function attachApplicationUpdates(applications, { admin = false } = {}) {
  if (!applications.length) return applications;
  const rows = (await q(`SELECT * FROM event_application_updates WHERE application_id=ANY($1) ORDER BY created_at, id`,
    [applications.map(a => a.id)])).rows;
  const byApp = new Map();
  for (const u of rows) { if (!byApp.has(u.application_id)) byApp.set(u.application_id, []); byApp.get(u.application_id).push(applicationMail.publicUpdate(u, { admin })); }
  for (const a of applications) a.updates = byApp.get(a.id) || [];
  return applications;
}
async function expireEventAuthorizations(){
 const expired=(await q("SELECT id FROM event_regs WHERE capture_required=true AND status='pending_approval' AND authorization_expires_at<=now() AND stripe_payment_intent_id IS NOT NULL LIMIT 50")).rows;
 for(const row of expired){const client=await pool.connect();try{await client.query('BEGIN');const reg=(await client.query("SELECT * FROM event_regs WHERE id=$1 AND status='pending_approval' FOR UPDATE",[row.id])).rows[0];
  if(reg){let intent=await stripe.paymentIntents.retrieve(reg.stripe_payment_intent_id);if(intent.status==='requires_capture')intent=await stripe.paymentIntents.cancel(intent.id);
   if(intent.status==='canceled')await client.query("UPDATE event_regs SET status='expired' WHERE id=$1",[reg.id]);
  }await client.query('COMMIT');
 }finally{await client.query('ROLLBACK');client.release();}}
}
async function notifyRegistration(userId,eventId){
 // Independent from email configuration / confirmation_queued. Durable scan recovers transient failures.
 await lineService.quiet('活動票券排程', () => lineDelivery.enqueueTickets(userId,eventId));
 try{
 const row=(await q(`SELECT r.id AS booking_id,r.ticket_version,r.language,r.confirmation_queued,u.email,u.name,e.* FROM event_regs r JOIN users u ON u.id=r.user_id JOIN events e ON e.id=r.event_id WHERE r.user_id=$1 AND r.event_id=$2 AND r.status='registered' AND e.status<>'已取消'`,[userId,eventId])).rows[0];
 if(!row||row.confirmation_queued)return;
 const reg={id:row.booking_id,ticket_version:row.ticket_version};
 const lang=['en','ja'].includes(row.language)?row.language:'zh',event=localizeEvent({...row,registered:true},lang);
 const mail=require('./lib/event-mailer').registrationMail({event,settings:row.registration_settings,lang,status:'registered',name:row.name,origin:APP_BASE});
 const attachments=event.starts_at?[{filename:'event.ics',content:Buffer.from(eventCalendar(event,SITE_BASE)).toString('base64')}]:[];
 await require('./lib/event-mailer').queueEventMail(q,{id:'confirmation_'+reg.id+'_'+reg.ticket_version,eventId,registrationId:reg.id,ticketVersion:reg.ticket_version,email:row.email,...mail,attachments});
 await q('UPDATE event_regs SET confirmation_queued=true WHERE id=$1 AND ticket_version=$2',[reg.id,reg.ticket_version]);
 }catch(e){console.error('[event-confirmation]',e.message);}
}
async function notifyRegistrationStatus(userId,eventId,status){
 try{const row=(await q(`SELECT r.id AS booking_id,r.ticket_version,r.language,u.email,u.name,e.* FROM event_regs r JOIN users u ON u.id=r.user_id JOIN events e ON e.id=r.event_id WHERE r.user_id=$1 AND r.event_id=$2 AND r.status=$3 AND e.status<>'已取消'`,[userId,eventId,status])).rows[0];if(!row)return;
  const lang=['en','ja'].includes(row.language)?row.language:'zh',event=localizeEvent(row,lang),mail=require('./lib/event-mailer').registrationMail({event,settings:row.registration_settings,lang,status,name:row.name,origin:APP_BASE});
  await require('./lib/event-mailer').queueEventMail(q,{id:'status_initial_'+row.booking_id+'_'+row.ticket_version+'_'+status,eventId,registrationId:row.booking_id,ticketVersion:row.ticket_version,expectedStatus:status,email:row.email,...mail});
 }catch(e){console.error('[event-status-mail]',e.message);}
}
async function notifyPlanPurchased(userId, plan, amount = PLAN_PRICE_TWD[plan], booking) {
  try {
    const u = await userContact(userId); if (!u || !u.email) return;
    const how = booking
      ? `預約時段為台北時間 ${fmtTaipei(booking.starts_at)} 至 ${fmtTaipei(booking.ends_at)}。請到等等空間三樓櫃檯出示會員卡報到。`
      : plan === 'resident'
      ? `進駐方案為年約 12 期，每月自動扣款 NT$${PLAN_PRICE_TWD.resident.toLocaleString('en-US')}，付款後立即生效；到等等空間櫃檯出示會員 App 的會員卡即可入場。`
      : plan === 'founding_resident_month'
        ? '創始進駐方案一次付清 NT$3,000，付款後立即生效，效期 1 個月；到等等空間櫃檯出示會員 App 的會員卡即可入場。'
        : plan === 'founding_resident_year'
          ? '創始進駐方案一次付清 NT$30,000，付款後立即生效，效期 12 個月；到等等空間櫃檯出示會員 App 的會員卡即可入場。'
          : '請到等等空間櫃檯出示會員 App 的會員卡，掃碼入場後才開始計時。';
    const text = `${u.name || ''} 您好，\n\n您已購買「${PLAN_LABEL[plan] || plan}」（NT$${amount.toLocaleString('en-US')}${plan === 'resident' ? '／月' : ''}）。\n\n${how}\n會員 App：${APP_BASE}/\n\n言文字｜台灣人才聚落`;
    await sendMailQuietly({ to: u.email, subject: `[言文字] 方案已購買：${PLAN_LABEL[plan] || plan}`, text, replyTo: NOTIFY_EMAIL });
  } catch (e) { console.error('[mail] 方案通知失敗：', e.message); }
}
/* 會籍到期前 7 天提醒（每日一次；只寄月／季／年會籍，各寄一次） */
async function remindExpiringMemberships() {
  if (!pool || !dbReady) return;
  const rows = (await q(
    `SELECT e.id,e.plan,e.ends_at,u.email,u.name FROM entitlements e JOIN users u ON u.id=e.user_id
     WHERE e.plan IN ('month','quarter','year','year_promo') AND e.reminded_at IS NULL
       AND e.ends_at IS NOT NULL AND e.ends_at > now() AND e.ends_at <= now() + interval '7 days'`)).rows;
  for (const r of rows) {
    if (!r.email) continue;
    const text = `${r.name || ''} 您好，\n\n您的「${PLAN_LABEL[r.plan]}」會籍將於 ${fmtTaipeiDate(r.ends_at)} 到期。\n要續約或升級，可在會員 App 線上購買，或到現場辦理：${APP_BASE}/\n\n言文字｜台灣人才聚落`;
    await sendMailQuietly({ to: r.email, subject: `[言文字] 會籍將於 ${fmtTaipeiDate(r.ends_at)} 到期`, text, replyTo: NOTIFY_EMAIL });
    await q(`UPDATE entitlements SET reminded_at=now() WHERE id=$1`, [r.id]);
  }
  if (rows.length) console.log(`[remind] 會籍到期提醒 ${rows.length} 封`);
}

/* ---------- app ---------- */
const app = express();
app.disable('x-powered-by');
// 僅信任指定代理；預設信任一層部署 ingress，不採信攻擊者自填的 X-Forwarded-For 最左值。
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));
// MCP 必須原地處理，跨主機轉址可能讓用戶端丟失 Authorization。
const isMcpPath = path => /^\/mcp\/?$/i.test(path);
app.use((req, res, next) => !isMcpPath(req.path) && /^emoji\.tw(?::\d+)?$/i.test(req.headers.host || '')
  ? res.redirect(308, 'https://www.emoji.tw' + req.originalUrl) : next());
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self' https://checkout.stripe.com",
  });
  if (SITE_BASE.startsWith('https://')) res.set('Strict-Transport-Security', 'max-age=31536000');
  if (isMcpPath(req.path) || req.path.startsWith('/api/') || req.path.startsWith('/auth/')) res.set('Cache-Control', 'no-store');
  next();
});
// gzip 由 Node 端壓縮（Cloud Run 前無 CDN）；SSE 回應自帶 no-transform，compression 會略過
app.use(compression());
// 後台「系統設定」的 live 鍵：CRON_MODE=scheduler 時改成請求進來、距上次載入超過 60 秒才從 DB 重載（官網與後台兩個服務都設
// CRON_MODE=scheduler 即適用；依請求計費下閒置時計時器拿不到 CPU）。最多等 1.5 秒，DB 慢就先用舊值放行，重載在背景完成。
// 未設定 CRON_MODE 時維持 boot() 裡的每分鐘計時器，這個中介層不動作（行為與原本相同）。
const liveSettings = cronJobs.createLazyReloader({ reload: () => refreshLiveSettings(), ttlMs: 60000 });
app.use((req, res, next) => {
  if (!CRON_SCHEDULER || !pool || !dbReady || !liveSettings.stale()) return next();
  let done = false; const go = () => { if (!done) { done = true; next(); } };
  liveSettings.maybe().then(go, go);
  const t = setTimeout(go, 1500); t.unref?.();
});
// Cloud Scheduler 觸發排程：POST /internal/cron/tick（依排程時間分派）、/internal/cron/minute｜five-minute（群組）或 /internal/cron/<job>。
// 未啟用（非 CRON_MODE=scheduler、未設 CRON_SECRET、後台服務、Railway）或密鑰不符一律 404，不透露端點存在。
// 等工作做完才回應：依請求計費時，回應後 CPU 會被限制。工作失敗仍回 200（與原本排程一樣不自動重試，錯誤在 log／告警信），結果放在 body。
app.post('/internal/cron/:job', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!(CRON_SCHEDULER || hermesDriven()) || ADMIN_MODE || RAILWAY_MODE || !cronJobs.secretMatches(req.get('x-cron-secret'), cronSecret())) return res.sendStatus(404);
  if (!pool || !dbReady) return res.status(503).json({ error: 'database not ready' });
  const name = String(req.params.job), at = cronJobs.scheduleTime(req.get('x-cloudscheduler-scheduletime'));
  const names = name === 'tick' ? cronJobs.dueJobs(at) : cronJobs.GROUPS[name] || (cronRunner.has(name) ? [name] : null);
  if (!names) return res.sendStatus(404);
  try {
    // 同一分鐘的 tick 只分派一次：Hermes 補送漏掉的分鐘或重送都不會重複寄信／發文
    if (name === 'tick' && !(await hub.claimTick(q, at))) return res.json({ ok: true, at: at.toISOString(), duplicate: true, results: [] });
    const results = await Promise.all(names.map(n => cronRunner.run(n, { http: true, lease: true })));
    await hub.recordWebsiteRuns(q, results, cronJobs.SCHEDULE).catch(e => console.error('[cron] 寫入執行紀錄失敗：', e.message));
    res.json({ ok: results.every(r => r.status !== 'error'), at: at.toISOString(), results });
  } catch (e) { console.error('[cron] 觸發失敗：', e.message); res.status(500).json({ error: 'cron failed' }); }
});
// pos.emoji.tw 的首頁就是 POS（/pos）；官網首頁與其他頁面不在這個子網域提供，避免現場平板誤入官網
app.use((req, res, next) => {
  if (!isPosHost(req)) return next();
  // 沒有 /pos（KK 11/4）：首頁＝品牌選擇頁，品牌 POS 在 /atcafe、/3am；舊的 /pos、/pos/*、/admin 一律轉回首頁選品牌
  if ((req.method === 'GET' || req.method === 'HEAD') && req.path === '/') return sendPosPage(res);
  // POS 整站 noindex，不提供 sitemap（Search Console 11/26：原本會回官網 sitemap，造成跨網域重複清單）
  if (req.path === '/sitemap.xml') return res.status(404).set('X-Robots-Tag', 'noindex').type('text/plain').send('Not found');
  if (req.path === '/index.html' || req.path === '/admin' || req.path === '/admin.html' || /^\/pos(\/|\.html$|$)/.test(req.path)) return res.redirect(302, '/');
  // POS 依店別分網址（KK 11/4）：/atcafe＝在咖啡、/3am＝三點水（含子分頁 /atcafe/sales…）；要在官網 /3am 品牌頁路由之前攔下
  if ((req.method === 'GET' || req.method === 'HEAD') && /^\/restbook(\/|$)/.test(req.path)) {
    const rest = req.path.replace(/^\/restbook/, '') || '/';
    const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    return res.redirect(302, '/staysquare' + (rest === '/' ? '' : rest) + qs);
  }
  if ((req.method === 'GET' || req.method === 'HEAD') && /^\/(atcafe|3am|staysquare)(\/|$)/.test(req.path)) return sendPosPage(res);
  // KTV 備用入口（ktv.emoji.tw DNS 生效前，KK 11/6）：pos.emoji.tw/ktv、/ktv/tv…回 KTV 頁
  if ((req.method === 'GET' || req.method === 'HEAD') && /^\/ktv(\/(tv|remote|playlists|stats|settings))?\/?$/.test(req.path)) return sendKtvPage(res);
  next();
});
// ktv.emoji.tw：控台（/）、電視播放畫面（/tv）、遙控（/remote）、歌單（/playlists）、統計（/stats）、設定（/settings）都回同一頁；
// 只放行 API、登入與靜態資源，其他路徑回首頁（不在這個網域出現官網內容）
const KTV_PAGES = /^\/($|tv\/?$|remote\/?$|playlists\/?$|stats\/?$|settings\/?$)/;
const KTV_GUEST = /^\/s\/?$/;   // 舊的播放裝置 QR 客人點歌頁，已併入 App（app.emoji.tw/ktv）
const KTV_OWN = /^\/(api\/|auth\/|event-login\.html$|vendor\/|sfx\/|cis\/|fonts?\/|[^/]+\.(css|js|svg|png|jpe?g|webp|ico|woff2?|webmanifest)$)/;
app.use((req, res, next) => {
  if (!isKtvHost(req)) return next();
  // 舊的播放裝置 QR（ktv.emoji.tw/s?d=）轉到 App（app.emoji.tw/ktv?d=），已開著的電視畫面不用換
  if ((req.method === 'GET' || req.method === 'HEAD') && KTV_GUEST.test(req.path)) return res.redirect(302, APP_BASE + '/ktv' + (req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : ''));
  if ((req.method === 'GET' || req.method === 'HEAD') && KTV_PAGES.test(req.path)) return sendKtvPage(res);
  if (req.path === '/robots.txt') return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  if (!KTV_OWN.test(req.path)) return res.redirect(302, '/');
  next();
});
// 舊活動主入口 /organizer（www、admin 及任何網域）→ 會員 App 主辦頁；/organizer/events/<id>/… → /host/<id>，查詢字串原樣帶過去
const organizerToHost = p => { const m = /^\/organizer\/events\/([^/]+)/.exec(p); return '/host' + (m ? '/' + m[1] : ''); };
app.use((req, res, next) => {
  if (!/^\/organizer(\/|$)/.test(req.path)) return next();
  const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  res.set('X-Robots-Tag', 'noindex');
  res.redirect(302, APP_BASE + organizerToHost(req.path) + qs);
});
// app.emoji.tw：首頁直接出會員 PWA（網址維持 /）；/host 主辦頁也是同一個 PWA；不屬於 App 的頁面導回官網
app.use((req, res, next) => {
  if (!isAppHost(req)) return next();
  if (req.path === '/' || req.path === '/index.html' || /^\/host(\/|$)/.test(req.path)) { res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-cache' }); return res.sendFile(path.join(PUB, 'm.html')); }
  // KTV 客人點歌整合進 App（KK 11/6）：電視上的播放裝置 QR 指向 app.emoji.tw/ktv?d=，與會員 App 共用登入（tth_token）
  if ((req.method === 'GET' || req.method === 'HEAD') && /^\/ktv\/?$/.test(req.path)) { res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-cache' }); return res.sendFile(path.join(PUB, 'ktv-song.html')); }
  if (/^\/admin(\/|\.html$|$)/.test(req.path)) return res.redirect(302, ADMIN_BASE + (req.path === '/admin.html' ? '/admin' : req.originalUrl));
  if (!APP_HOST_OWN.test(req.path) && !STAY_GALLERY_ASSET.test(req.path)) return res.redirect(302, SITE_BASE + req.originalUrl);
  next();
});
// 導流歸因：帶 utm_source 的到訪按日計數，並記首次來源 cookie（只存來源字串、不追蹤個人），結帳時寫進 Stripe metadata、訂位時寫進 source。
// 必須排在子品牌站分流之前：廣告落地頁是 atcafe／3am／staysquare／restbook.emoji.tw，排在後面會被直接回應而漏記（KK 11/23）。
// cookie 設在 .emoji.tw，客人從子品牌站點到 www 訂位、app 買會籍時才讀得到同一個來源。
const srcCookieDomain = req => /(^|\.)emoji\.tw$/.test(String(req.hostname || '').toLowerCase()) ? '.emoji.tw' : undefined;
const utmPart = v => String(v || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
const srcOf = req => {
  const v = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('src='))?.slice(4) || '';
  try { return decodeURIComponent(v).slice(0, 130); } catch { return ''; }
};
// 只對有來源的公開頁歸因。首次來源保留 30 天，最近一次可識別來源只存 AI 類別。
const paymentSrc = req => ai.firstAI(srcOf(req)) ? undefined : srcOf(req) || undefined;
app.use((req, res, next) => {
  const crawl = !ADMIN_MODE && crawlers.classify(req);
  if (crawl) {
    if (crawl.bot === 'search-ip' || crawl.bot === 'oai-searchbot') void crawlers.refresh();
    res.once('finish', () => {
      if (pool && dbReady) crawlers.record(q, crawl, res.statusCode).catch(() => console.error('[ai-crawlers] daily count failed'));
    });
    return next(); // 爬蟲含 UTM 也不算廣告造訪，不寫歸因 cookie。
  }
  const entry = !ADMIN_MODE && ai.referral(req);
  if (entry) {
    const options = { maxAge: 30 * 86400e3, httpOnly: true, sameSite: 'lax', secure: SITE_BASE.startsWith('https://'), domain: srcCookieDomain(req), path: '/' };
    if (!srcOf(req)) res.cookie('src', entry.engine + '|ai_referral|', options);
    res.cookie('latest_ai', entry.engine, options);
    res.locals.aiEntry = true;
    // 語言轉址只在最後一頁計數。
    res.once('finish', () => {
      if (res.statusCode === 200 && pool && dbReady)
        ai.count(q, entry.brand, entry.engine).catch(e => console.error('[ai-referral]', e.message));
    });
    return next();
  }
  const source = req.method === 'GET' ? utmPart(req.query.utm_source) : '';
  if (!source) return next();
  if (req.headers.cookie?.includes('latest_ai=')) res.clearCookie('latest_ai', { domain: srcCookieDomain(req), path: '/' });
  const medium = utmPart(req.query.utm_medium), campaign = utmPart(req.query.utm_campaign);
  if (medium === 'ai_referral') return next(); // 保留給已驗證分類的站內統計
  if (pool && dbReady) q(`INSERT INTO utm_hits (day,source,medium,campaign,hits) VALUES ((now() AT TIME ZONE 'Asia/Taipei')::date,$1,$2,$3,1)
    ON CONFLICT (day,source,medium,campaign) DO UPDATE SET hits=utm_hits.hits+1`, [source, medium, campaign]).catch(e => console.error('[utm]', e.message));
  if (!srcOf(req)) res.cookie('src', [source, medium, campaign].join('|'), { maxAge: 30 * 86400e3, httpOnly: true, sameSite: 'lax', secure: SITE_BASE.startsWith('https://'), path: '/', domain: srcCookieDomain(req) });
  next();
});
// 官網上的子品牌頁一律轉到各自的子品牌官網（KK 12/1）：/at-cafe、/3am、/stay-square、/rest-book（含 /en、/ja、結尾斜線、.html）
// → https://<子網域>{,/en,/ja}；保留查詢字串（utm）。排在語系中介層之前，中文網址只跳一次。用 302，日後要改回不會被瀏覽器永久記住。
const WWW_BRAND_PAGES = { 'at-cafe': 'atcafe.emoji.tw', '3am': '3am.emoji.tw', 'stay-square': 'staysquare.emoji.tw', 'rest-book': 'staysquare.emoji.tw' };
app.use((req, res, next) => {
  if ((req.method !== 'GET' && req.method !== 'HEAD') || ADMIN_MODE || String(req.hostname || '').toLowerCase() !== SITE_HOST) return next();
  const m = /^(?:\/(en|ja))?\/(at-cafe|3am|stay-square|rest-book)(?:\.html|\/)?$/.exec(req.path);
  if (!m) return next();
  const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  res.redirect(302, `https://${WWW_BRAND_PAGES[m[2]]}${m[1] ? '/' + m[1] : '/'}${qs}`);
});
// 語系預設（KK 11/5）：官網與子品牌站從外部進入中文網址時，依上次選擇（cookie）→ 瀏覽器語系導向 /en、/ja；瀏覽器沒設定就英文
app.use(require('./lib/lang-pref').langPrefMiddleware({
  applies: req => { const h = String(req.hostname || '').toLowerCase(); return !!BRAND_HOSTS[h] || (h === SITE_HOST && !ADMIN_MODE); },
  supported: (req, p) => String(req.hostname || '').toLowerCase() === 'atcafe.emoji.tw' && /^\/(?:ko\/?(?:index\.html)?|(?:ko\/)?book\/?|(?:index\.html)?)$/.test(p) ? ['zh', 'en', 'ja', 'ko'] : ['zh', 'en', 'ja'],
  localized: (req, p) => BRAND_HOSTS[String(req.hostname || '').toLowerCase()]
    ? /^\/(index\.html|cis\/?|book\/?)?$/.test(p) || (String(req.hostname || '').toLowerCase() === 'staysquare.emoji.tw' && /^\/(venue|photos)\/?$/.test(p))
    : p === '/' || /^\/(events|event-application|halloween-2026|space|menu|at-cafe|3am|stay-square)\/?$/.test(p) || !!resolvePublicHtml(path.join(PUB, 'en'), p),
}));
// 子品牌 sitemap：首頁（＋等等空間子頁）× 三語，loc 與各頁 canonical 一致，每筆附 xhtml:link hreflang
function brandSitemap(slug, host) {
  const subs = ['', 'book'].concat(slug === 'stay-square' ? ['venue', 'photos'] : []);  // 首頁＋預約頁（KK 12/8）；等等空間另有包場獨立頁（11/29）
  const loc = (lang, sub) => `https://${host}` + (lang === 'zh' ? (sub ? '/' + sub : '/') : '/' + lang + (sub ? '/' + sub : ''));
  const languages = slug === 'at-cafe' ? ['zh', 'en', 'ja', 'ko'] : ['zh', 'en', 'ja'];
  const alts = sub => languages.map(l => `    <xhtml:link rel="alternate" hreflang="${l === 'zh' ? 'zh-Hant' : l}" href="${loc(l, sub)}"/>`).join('\n') + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${loc('zh', sub)}"/>`;
  const urls = subs.flatMap(sub => languages.map(lang => `  <url>\n    <loc>${loc(lang, sub)}</loc>\n${alts(sub)}\n  </url>`));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
}
// 子品牌獨立站（atcafe／3am／staysquare／restbook.emoji.tw）：同一支服務依 host 分流，首頁是 public/brand-sites/<slug>.html，
// 菜單與空間文案由 renderSpace 伺服器端填入；只放行靜態資源與 /api，其餘路徑（訂位、活動、會員…）一律導回官網同路徑。
const withOpenAiAdsConsent = (html, slug) => {
  if (!openAiAdsCapi.config().enabled || !['at-cafe', '3am', 'stay-square'].includes(slug) || html.includes('/openai-ads-consent.js')) return html;
  /* 同步置於 head 最前，先從網址拿掉 oppref，再讓任何 async 第三方腳本有機會載入。 */
  return html.replace('<head>', '<head><script src="/openai-ads-consent.js"></script>');
};
app.use((req, res, next) => {
  const slug = BRAND_HOSTS[String(req.hostname || '').toLowerCase()];
  // 約書旅站併入等等空間（KK 2026-12-17）：公開頁、後台、POS 入口一律 302；API／靜態檔不轉
  if (slug === 'rest-book' && (req.method === 'GET' || req.method === 'HEAD')) {
    const p = req.path || '/';
    const pass = /^(?:\/api|\/auth|\/brand-sites\/|\/assets\/|\/vendor\/|\/cis\/assets)/.test(p)
      || p === '/pixel.js' || p === '/sso-client.js' || p === '/openai-ads-consent.js'
      || /\.(?:css|js|mjs|map|webp|png|jpe?g|svg|ico|woff2?)$/i.test(p);
    if (!pass) {
      const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      const destPath = p.replace(/\/+$/, '') || '/';
      return res.redirect(302, 'https://staysquare.emoji.tw' + destPath + qs);
    }
  }
  if (!slug) {
    // 官網上的模板原檔（未填菜單）不直接提供，導到對應子網域
    const m = /^\/brand-sites\/(at-cafe|3am|stay-square|rest-book)(?:\.html)?$/.exec(req.path);
    if (!m) return next();
    const host = Object.keys(BRAND_HOSTS).find(h => BRAND_HOSTS[h] === m[1]);
    return res.redirect(301, 'https://' + host + '/');
  }
  // 三語：/ 中文、/en、/ja，以及等等空間 CIC 式子頁；內容依語系伺服器端填入
  const departureM = slug === 'stay-square' && /^(?:\/(en|ja))?\/departure\/?$/.exec(req.path);
  if (departureM && (req.method === 'GET' || req.method === 'HEAD')) {
    const locale = departureM[1] || '';
    const canonical = (locale ? '/' + locale : '') + '/departure';
    if (req.path !== canonical) return res.redirect(302, canonical);
    publicPageCache(req, res);
    return res.sendFile(path.join(PUB, 'brand-sites', locale, 'stay-square-departure.html'));
  }
  const querySuffix = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  const staySub = slug === 'stay-square' && /^(?:\/(en|ja))?\/(about|spaces|membership|venue|photos|access)\/?$/.exec(req.path);
  if (staySub && staySub[2] === 'photos') {  // 場地照片頁 /photos（依區域分頁，tools/build-stay-photos.py 產生）
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const lang = staySub[1] || 'zh', wanted = (lang === 'zh' ? '' : '/' + lang) + '/photos';
    if (req.path !== wanted) return res.redirect(301, wanted + querySuffix);
    publicPageCache(req, res);
    return sendPage(res, path.join(PUB, 'brand-sites', lang === 'zh' ? '' : lang, 'stay-square-photos-cis.html'), '/' + slug, html => brands.renderStaySales(html, lang));
  }
  if (staySub && staySub[2] !== 'venue') {  // KK 11/17 改一頁式：舊子頁 301 到首頁對應錨點
    const lang = staySub[1] || 'zh', sub = staySub[2];
    return res.redirect(301, (lang === 'zh' ? '/' : '/' + lang) + querySuffix + '#' + sub);
  }
  if (staySub) {  // KK 11/29：包場獨立頁 /venue、/en/venue、/ja/venue
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const lang = staySub[1] || 'zh', wanted = (lang === 'zh' ? '' : '/' + lang) + '/venue';
    if (req.path !== wanted) return res.redirect(301, wanted + querySuffix);
    // Approved CIS redesign is served in all three locales.
    const file = path.join(PUB, 'brand-sites', lang === 'zh' ? '' : lang, 'stay-square-venue-cis.html');
    return publicSnapshot().then(snapshot => { publicPageCache(req, res); sendPage(res, file, '/' + slug, html => publicRender.renderSpace(html, snapshot, lang, slug)); }, next);
  }
  // 各品牌預約頁（KK 12/8）：/book、/en/book、/ja/book（tools/build-brand-sites.py page_booking 產生）
  const bookM = /^(?:\/(en|ja|ko))?\/book\/?$/.exec(req.path);
  if (bookM && bookM[1] === 'ko' && slug !== 'at-cafe') return next();
  if (bookM && (req.method === 'GET' || req.method === 'HEAD')) {
    const lang = bookM[1] || 'zh', wanted = (lang === 'zh' ? '' : '/' + lang) + '/book';
    if (req.path !== wanted) return res.redirect(302, wanted + querySuffix);
    publicPageCache(req, res);
    return sendPage(res, path.join(PUB, 'brand-sites', lang === 'zh' ? '' : lang, slug + '-book.html'), '/' + slug + '/book', html => withOpenAiAdsConsent(slug === 'stay-square' ? brands.renderStaySales(html, lang) : html, slug));
  }
  const langM = /^\/(?:index\.html|(en|ja|ko)\/?(?:index\.html)?)?$/.exec(req.path);
  if (langM && langM[1] === 'ko' && slug !== 'at-cafe') return next();
  if (langM) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const lang = langM[1] || 'zh';
    if (langM[1] && req.path !== '/' + langM[1]) return res.redirect(301, '/' + langM[1] + querySuffix);
    // Approved CIS redesign is served in all three locales.
    const file = brands.homeFile(slug, lang);
    return publicSnapshot().then(snapshot => {
      publicPageCache(req, res);
      sendPage(res, file, '/' + slug, html => withOpenAiAdsConsent(publicRender.renderSpace(html, snapshot, lang, slug), slug));
    }, next);
  }
  // 子品牌 CIS（2026-11-04 自 cis.emoji.tw 搬來）：<子品牌網站>/cis、/en/cis、/ja/cis，頁面由 tools/build-cis-brands.py 產生
  const cisM = /^\/(?:(en|ja)\/)?cis\/?$/.exec(req.path);
  if (cisM && (req.method === 'GET' || req.method === 'HEAD')) {
    const want = (cisM[1] ? '/' + cisM[1] : '') + '/cis';
    if (req.path !== want) return res.redirect(301, want);
    publicPageCache(req, res);
    return res.sendFile(path.join(PUB, cisM[1] || '', 'cis', 'brands', slug, 'index.html'));
  }
  // SEO／GEO（KK 11/10）：robots 擋 API、列 sitemap 與 llms.txt；sitemap 含等等空間子頁、三語 hreflang 與 lastmod（頁面檔修改日）
  // 書籍造冊後台改掛等等空間（KK 12/17）：staysquare.emoji.tw/admin；restbook.emoji.tw/admin 已 302
  if (slug === 'stay-square' && /^\/admin\/?$/.test(req.path) && (req.method === 'GET' || req.method === 'HEAD')) { res.set('X-Robots-Tag', 'noindex').set('Cache-Control', 'no-store'); return res.sendFile(path.join(PUB, 'rest-book-admin.html')); }
  if (req.path === '/robots.txt') return res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nDisallow: /order\n\nSitemap: https://${req.hostname}/sitemap.xml\n# LLM 摘要：https://${req.hostname}/llms.txt\n`);
  if (req.path === '/llms.txt') { publicPageCache(req, res); return res.type('text/plain; charset=utf-8').sendFile(path.join(PUB, 'brand-sites', 'llms', slug + '.txt')); }
  if (req.path === '/sitemap.xml') return res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(brandSitemap(slug, String(req.hostname).toLowerCase()));
  // 掃碼點餐分店網域（KK 11/4）：atcafe.emoji.tw/order、3am.emoji.tw/order 回桌邊點餐頁（主色依 CIS 店別），點餐頁音效 /sfx 一併放行
  if (tableOrders.ORDER_HOST_VENUE[String(req.hostname || '').toLowerCase()] && /^\/(order\/?$|sfx\/|line-handoff\.js$|event-push-sw\.js$)/.test(req.path)) return next();
  if (BRAND_HOST_OWN.test(req.path)) return next();
  res.redirect(302, SITE_BASE + req.originalUrl);
});
// sso.emoji.tw（單一登入）：只提供登入頁（/、/login、/callback 都回 public/sso.html 由前端分流）、/authorize、/logout、API、OAuth 與靜態資源；其餘導回首頁
const SSO_HOST_OWN = /^\/(api\/|auth\/|oauth\/pos\/|\.well-known\/oauth-authorization-server$|authorize$|logout$|vendor\/|cis\/assets\/|fonts?\/|[^/]+\.(css|js|svg|png|jpe?g|webp|ico|woff2?)$)/;
app.use((req, res, next) => {
  if (!isSsoHost(req)) return next();
  res.set('X-Robots-Tag', 'noindex');
  if ((req.method === 'GET' || req.method === 'HEAD') && /^\/(login|callback)?$/.test(req.path)) { res.set('Cache-Control', 'no-store'); return res.sendFile(path.join(PUB, 'sso.html')); }
  if (req.path === '/robots.txt') return res.type('text/plain').send('User-agent: *\nDisallow: /\n');
  if (SSO_HOST_OWN.test(req.path)) return next();
  res.redirect(302, '/');
});
// 後台服務（SERVICE_ROLE=admin）或 admin.emoji.tw：只給管理者用。首頁就是後台（/admin）；
// 只放行後台頁、API、登入、簽到工作台與靜態資源（ADMIN_HOST_OWN），官網公開頁一律轉回官網、會員頁（/e、/host）轉 App
app.use((req, res, next) => {
  if (!ADMIN_MODE && !isAdminHost(req)) return next();
  if (req.path === '/' || req.path === '/index.html') return res.redirect(302, '/admin');
  if (ADMIN_HOST_OWN.test(req.path) || STAY_GALLERY_ASSET.test(req.path)) return next();
  res.set('X-Robots-Tag', 'noindex');
  if (/^\/(e|host)(\/|$)/.test(req.path)) return res.redirect(302, APP_BASE + req.originalUrl);
  res.redirect(302, SITE_BASE + req.originalUrl);
});
// 官網服務不再提供後台畫面：正式網域（SITE_HOST）上的 /admin 轉到 ADMIN_BASE，保留路徑與查詢字串。
// 只在正式 https 網域生效：本機開發（PUBLIC_ORIGIN=http://…）與 admin 子網域暫由官網服務代管時都不轉，避免迴圈。
// /api/admin/* 不在此限（AI agent 以 ADMIN_API_KEY 打 www 的管理 API 仍可用）。
app.use((req, res, next) => {
  if (ADMIN_MODE || !SITE_BASE.startsWith('https://') || String(req.hostname || '').toLowerCase() !== SITE_HOST) return next();
  if (req.path === '/admin.html') return res.redirect(301, ADMIN_BASE + '/admin');
  if (/^\/admin(\/|$)/.test(req.path)) return res.redirect(302, ADMIN_BASE + req.originalUrl);
  next();
});
app.use('/auth', rateLimit({ max: 30 }));
app.use('/api', (req, res, next) => req.path === '/stripe/webhook' ? next() : apiLimit(req, res, next));
const apiLimit = rateLimit({ max: 240 });
app.use('/mcp', apiLimit);
app.use('/api/checkout', rateLimit({ max: 20 }));
// Stripe 簽章必須驗證原始 body；此路由需在 express.json() 之前。
app.post('/api/email/webhook',express.raw({type:'application/json',limit:'256kb'}),async(req,res)=>{
 if(!process.env.RESEND_WEBHOOK_SECRET)return res.status(503).send('webhook not configured');
 if(!pool||!dbReady)return res.status(503).send('database not ready');
 let event;try{event=require('./lib/mail').verifyMailWebhook(req.body,req.headers,process.env.RESEND_WEBHOOK_SECRET);}catch{return res.status(400).send('invalid webhook');}
 if(!['email.sent','email.delivered','email.delivery_delayed','email.bounced','email.complained','email.failed','email.opened','email.clicked'].includes(event.type))return res.json({received:true});
 const providerId=event.data?.email_id,at=new Date(event.created_at);
 if(typeof providerId!=='string'||providerId.length>200||!Number.isFinite(+at))return res.status(400).send('invalid event');
 try{await q('INSERT INTO event_delivery_events(id,provider_id,event_type,occurred_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[req.headers['svix-id'],providerId,event.type,at]);res.json({received:true});}
 catch(e){console.error('[email-webhook]',e.message);res.status(503).send('retry later');}
});
app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
  if (!stripe || !STRIPE_WEBHOOK_SECRET) return res.status(503).send('webhook not configured');
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET);
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      if (!pool || !dbReady) return res.status(503).send('database not ready');
      await fulfillEventCheckout(event.data.object);
      await fulfillAdditionalCheckout(event.data.object);
      await fulfillPlanCheckout(event.data.object);
      await fulfillApplicationDeposit(event.data.object);
      await fulfillShopCheckout(event.data.object);
      await fulfillLoungeCheckout(event.data.object);
      await markPosCardQrPaid(event.data.object);
    } else if (event.type === 'invoice.paid') {
      if (!pool || !dbReady) return res.status(503).send('database not ready');
      await fulfillResidentInvoice(event.data.object.id);
    } else if (['refund.created','refund.updated','refund.failed'].includes(event.type)) {
      if(!pool||!dbReady)return res.status(503).send('database not ready');
      // Read the current provider state: webhook events may arrive out of order.
      const refund=await stripe.refunds.retrieve(event.data.object.id),intent=typeof refund.payment_intent==='string'?refund.payment_intent:refund.payment_intent?.id;
      const client=await pool.connect();try{await client.query('BEGIN');
       const reg=(await client.query('SELECT * FROM event_regs WHERE stripe_payment_intent_id=$1 FOR UPDATE',[intent])).rows[0];
       if(reg&&refund.currency==='twd')await saveEventRefund(client,reg,refund);
       else{
        const parent=(await client.query('SELECT r.id FROM event_regs r JOIN event_ticket_orders o ON o.registration_id=r.id WHERE o.stripe_payment_intent_id=$1 FOR UPDATE OF r',[intent])).rows[0];
        const order=parent&&(await client.query('SELECT * FROM event_ticket_orders WHERE stripe_payment_intent_id=$1 FOR UPDATE',[intent])).rows[0];
        if(order&&refund.currency==='twd')await saveAdditionalRefund(client,order,refund);
        else await client.query('UPDATE event_refunds SET status=$2 WHERE id=$1 AND payment_intent=$3',[refund.id,refund.status,intent]);
       }
       await client.query('COMMIT');
      }finally{await client.query('ROLLBACK');client.release();}
    } else if(['payment_intent.succeeded','payment_intent.canceled','payment_intent.payment_failed'].includes(event.type)){
      if(!pool||!dbReady)return res.status(503).send('database not ready');
      const intent=await stripe.paymentIntents.retrieve(event.data.object.id),client=await pool.connect();
      try{await client.query('BEGIN');const reg=(await client.query('SELECT * FROM event_regs WHERE stripe_payment_intent_id=$1 AND capture_required=true FOR UPDATE',[intent.id])).rows[0];
       if(reg&&['capture_pending','pending_approval'].includes(reg.status)){
        if(intent.status==='succeeded'&&intent.currency==='twd'&&intent.amount_received===reg.amount_due*100)await client.query("UPDATE event_regs SET amount_paid=amount_due,paid_at=now(),status=CASE WHEN status='capture_pending' THEN 'registered' ELSE status END WHERE id=$1",[reg.id]);
        else if(['canceled','requires_payment_method'].includes(intent.status))await client.query("UPDATE event_regs SET status='expired' WHERE id=$1",[reg.id]);
       }await client.query('COMMIT');if(reg)notifyRegistration(reg.user_id,reg.event_id);
      }finally{await client.query('ROLLBACK');client.release();}
    } else if (event.type === 'checkout.session.expired') {
      if (!pool || !dbReady) return res.status(503).send('database not ready');
      await stayOnline.expire(pool, event.data.object.metadata);
      await expireEventCheckout(event.data.object);
      if(event.data.object.metadata?.kind==='event-additional-tickets')await q("UPDATE event_ticket_orders SET status='expired' WHERE id=$1 AND stripe_session_id=$2 AND status='pending_payment'",[event.data.object.metadata.order_id,event.data.object.id]);
    }
    res.json({ received: true });
  } catch (e) {
    console.error('[stripe webhook]', e.message);
    res.status(400).send('invalid webhook');
  }
});
/* LINE webhook：驗章要原始 body，所以掛在全域 express.json() 之前。永遠回 200（驗章失敗除外），事件處理錯誤只記 log */
app.post('/api/line/webhook', express.raw({ type: '*/*', limit: '256kb' }), async (req, res) => {
  const c = line.config();
  if (!c) return res.sendStatus(503);
  if (!line.verifySignature(req.body, String(req.headers['x-line-signature'] || ''), c.channelSecret)) return res.sendStatus(401);
  if (!pool || !dbReady) return res.sendStatus(503);
  let body; try { body = JSON.parse(req.body.toString('utf8')); } catch { return res.sendStatus(400); }
  try { await lineService.handleWebhook(body); } catch (e) { console.error('[line] webhook：', e.message); }
  res.sendStatus(200);
});
const bigJson = express.json({ limit: '8mb' });   // 菜單照片（≤5MB 原檔）與批次多語選項；body-parser 解析過的請求全域 json 會跳過（用函式判斷路徑：vm 測試裡跨 realm 的 RegExp 路徑 Express 不認）
app.use((req, res, next) => (isMcpPath(req.path) || /^\/api\/(admin\/menu\/items\/(?:[^/]+\/photo|translations)|mcp)$/.test(req.path) ? bigJson(req, res, next) : next()));
app.use(express.json({ limit: '256kb' }));

/* POS 操作紀錄：只記輸入識別碼的人（KK 12/4：嚴禁退回登入帳號） */
async function recordPosLog(req, action, payload, extra = {}) {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const auth = req.auth || {};
    let opId = (auth.pin_operator && auth.pin_operator.id) || null, opName = (auth.pin_operator && auth.pin_operator.name) || '';
    if (opId && !opName) opName = (await q('SELECT name FROM pos_staff WHERE id=$1', [String(opId)])).rows[0]?.name || '';
    if (!opName && payload && typeof payload.name === 'string' && payload.name) { opName = payload.name; opId = payload.id && String(payload.id).startsWith('st_') ? payload.id : opId; }
    const venue = (auth.brands && auth.brands[0]) || String(body.venue || req.query?.venue || '').toUpperCase().slice(0, 10);
    const actor = auth.agent ? 'admin-api-key' : auth.mcp ? 'pos-mcp:' + auth.mcp + (auth.pin_operator ? ':' + auth.pin_operator.name : '') : ((auth.pin_operator && auth.pin_operator.name) || '');
    await q('INSERT INTO pos_logs(id,venue,actor,operator_id,operator_name,action,detail,method,path) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [uid('pl_'), venue, String(actor).slice(0, 120), opId, opName, action, extra.detail ?? posLog.summarize(body), req.method, String(req.originalUrl || '').split('?')[0].slice(0, 200)]);
  } catch (e) { console.error('[pos-log]', e.message); }
}
// 後台操作紀錄：/api/admin 的寫入（成功者）記 actor／路徑／摘要；GET 不記。
app.use('/api/admin', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'OPTIONS') return next();
  // 路徑要在這裡先記：finish 時 Express 已把 req.path 還原成完整的 /api/admin/...，POS 動作規則（/menu/…）會對不上而整筆漏記（11/15 前只剩「登入 POS」有紀錄）
  const subPath = req.path;
  let payload = null;
  const rawJson = res.json.bind(res);
  res.json = d => { payload = d; return rawJson(d); };
  res.on('finish', () => {
    if (!pool || !dbReady || !req.auth || res.statusCode >= 400) return;
    const posAction = posLog.describe(req.method, subPath);
    if (posAction) recordPosLog(req, posAction, payload, req.posLogDetail ? { detail: req.posLogDetail } : {});
    const actor = req.auth.posAdmin ? 'pos-admin:' + req.auth.sub + ':' + req.auth.operator_staff_id :
      req.auth.agent ? 'admin-api-key' : req.auth.mcp ? 'pos-mcp:' + req.auth.mcp + (req.auth.operator_staff_id ? ':' + req.auth.name : '') : (req.auth.email || req.auth.sub || 'unknown');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const summary = req.path === '/system-settings' ? `key=${String(body.key||'').slice(0,60)}` : Object.entries(body)
      .filter(([k]) => !/token|secret|password|key/i.test(k))
      .map(([k, v]) => `${k}=${typeof v === 'string' ? v.slice(0, 60) : JSON.stringify(v)?.slice(0, 60)}`)
      .join(' ').slice(0, 500);
    q(`INSERT INTO admin_logs (id,actor,method,path,summary,status) VALUES ($1,$2,$3,$4,$5,$6)`,
      [uid('log_'), actor, req.method, String(req.originalUrl||'').split('?')[0] || ('/api/admin' + req.path), summary, res.statusCode])
      .catch(e => console.error('[admin-log]', e.message));
  });
  next();
});

// CORS：會員 App（app.emoji.tw）與官網以 Bearer token 跨網域打 /api；只放行白名單來源
app.use((req, res, next) => {
  const o = req.headers.origin;
  if (o && WEB_ORIGINS.includes(o)) {
    res.set('Access-Control-Allow-Origin', o);
    res.vary('Origin');
    res.set('Access-Control-Allow-Headers', 'authorization, content-type, x-operator-ticket, x-manager-pin, x-staff-pin');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// 503 if DB not ready（讓前端照常運作，但 API 明確回報）
function requireDb(req, res, next) {
  if (!pool) return res.status(503).json({ error: '尚未設定資料庫連線（DATABASE_URL）。' });
  if (!dbReady) return res.status(503).json({ error: '資料庫尚未就緒，請稍候再試。' });
  next();
}
/* 操作者標籤（KK 12/4）：只記輸入識別碼的人；登入帳號／Email／token sub 一律不算 */
const actorOf = a => (a && a.pin_operator && a.pin_operator.name) || (a && a.agent ? 'admin-api-key' : '') || '';
/* 自動列印／心跳／登入／認人本身：不要求這次動作的識別碼，也不得因此改記登入帳號 */
function pinOperatorExempt(req) {
  if (!req || req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  if (!isPosHost(req)) return true;
  if (req.auth && (req.auth.agent || req.auth.mcp)) return true;
  const p = String(req.path || '');
  if (p === '/api/admin/staff/verify') return true;
  if (p.startsWith('/api/auth/')) return true;
  if (p === '/api/admin/pos-devices/bind' || (p.startsWith('/api/pos-devices/') && p.endsWith('/pin-login'))) return true;
  if (p.includes('/kitchen-print-jobs/') && p.endsWith('/claim')) return true;
  if (p.startsWith('/api/admin/orders/remote-print')) return true;
  if (p === '/api/admin/orders/print-station') return true;
  if (p.endsWith('/linepay/check') || p.endsWith('/card-qr/check')) return true;
  if (p.endsWith('/sales/linepay/sync') || p.endsWith('/sales/ctbc/sync')) return true;
  return false;
}
/* 認人：X-Operator-Ticket（staff/verify 簽的 pos-operator 票）或這次請求的識別碼（X-Manager-Pin／body.pin／MCP X-Staff-Pin）。不接受裸 operator_id（可冒名）。 */
async function attachPinOperator(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' || !req.auth) return;
  if (req.auth.mcp && req.auth.operator_staff_id) {
    req.auth.pin_operator = { id: req.auth.operator_staff_id, name: req.auth.name, venues: req.auth.brands };
    return;
  }
  const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const mgrPin = String(req.get('x-manager-pin') || '').trim();
  const bodyPin = String(b.pin || '').trim();
  const pin = /^\d{4}$/.test(mgrPin) ? mgrPin : (/^\d{4}$/.test(bodyPin) ? bodyPin : '');
  if (pin) {
    const staff = await staffByPin(pin, pinVenue(req, b.venue || req.query?.venue));
    if (staff && posStaff.staffVisible(staff, tableOrders.visibleVenues(req.auth.brands)))
      req.auth.pin_operator = { id: staff.id, name: staff.name, venues: staff.venues };
    return;
  }
  const ticket = String(req.get('x-operator-ticket') || '').trim();
  if (!ticket) return;
  const p = verifyToken(ticket, { purpose: 'pos-operator' });
  if (!p || !p.op) return;
  const staff = staffRow((await q(`SELECT ${STAFF_SEL} FROM pos_staff WHERE id=$1 AND active`, [String(p.op)])).rows[0]);
  if (!staff || !posStaff.staffVisible(staff, tableOrders.visibleVenues(req.auth.brands))) return;
  req.auth.pin_operator = { id: staff.id, name: staff.name, venues: staff.venues };
}
async function sessionAuth(t) {
  const p = verifyToken(t);
  if (!p || !pool || !dbReady) return p;
  if (p.operator_staff_id) {
    // POS 操作人員（四位數密碼＋裝置綁定登入）：身分來自 pos_staff，不是 users；每次請求都重查 active，停用即失效
    const staff = (await q('SELECT id,name,venues,active FROM pos_staff WHERE id=$1', [p.operator_staff_id])).rows[0];
    if (!staff || !staff.active) return null;
    const brands = staff.venues ? String(staff.venues).split(',').map(x => x.trim().toUpperCase()).filter(x => posStaff.VENUES.includes(x)) : posStaff.VENUES.slice(); // venues 為空＝所有品牌都可
    if (!brands.length) return null; // 沒設所屬品牌的操作人員：一律視為未登入（不給預設全開權限）
    const deviceId=String(p.pos_device||'').replace(/[\x00-\x1f]/g,'').trim().slice(0,80);
    if(!deviceId||!(await q("SELECT 1 FROM pos_devices WHERE device_id=$1 AND lower(bound_by_email)=$2 AND label<>''",[deviceId,POS_ACCOUNT_EMAIL])).rows[0])return null;
    // 品牌跟著登入的人走：雙品牌員工登入時選一個，token 內的 pos_venue 鎖定本次登入；舊 token 沒帶品牌時，只有單品牌員工可沿用，雙品牌須重登
    const venue = p.pos_venue ? (brands.includes(p.pos_venue) ? p.pos_venue : null) : (brands.length === 1 ? brands[0] : null);
    if (!venue) return null;
    return { ...p, role: 'admin', super: false, brands: [venue], pos_venue: venue, name: staff.name };
  }
  const user = (await q(`SELECT id,email,is_admin,admin_brand FROM users WHERE id=$1`, [p.sub])).rows[0];
  if (!user) return null;
  const isSuper = String(user.email || '').toLowerCase() === SUPER_ADMIN_EMAIL;
  // 合作開發權限旗標：只對言文字管理員查（獨立查詢，查不到欄位時視為沒有）
  const outreach_access = !isSuper && user.is_admin === true && !user.admin_brand
    ? ((await q(`SELECT outreach_access FROM users WHERE id=$1`, [user.id]).catch(() => ({ rows: [] }))).rows[0]?.outreach_access === true) : false;
  // 沒有全域「活動主」角色：活動負責人或該場可管理的主辦團隊成員才進得了活動主入口；新活動只由平台建立
  const host = !isSuper && !user.is_admin
    ? (await q(`SELECT EXISTS(SELECT 1 FROM events WHERE owner_id=$1) OR EXISTS(SELECT 1 FROM event_hosts WHERE email=lower($2) AND can_manage=true) AS allowed`,[user.id,user.email])).rows[0]?.allowed : false;
  /* 內容管理員 Email（KK 11/22）：一般會員帳號（含遊遊愛馬仕 OAuth 服務帳號）只多開菜單品項 API，見 adminOnly */
  const content_editor = !isSuper && user.is_admin !== true && menuContent.isContentEmail(user.email);
  return { ...p, email: user.email, super: isSuper, outreach_access, content_editor, brands: isSuper ? null : parseBrands(user.admin_brand), can_create_events:isSuper || user.is_admin === true,
    role: isSuper || user.is_admin === true ? 'admin' : host ? 'organizer' : ['admin','organizer'].includes(p.role) ? 'invited' : p.role };
}
async function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (t.startsWith('epos_a_')) {
    // Never accept a POS bearer as a general web login. Recheck the actual user and staff
    // on the final hop, even after permission was checked at MCP dispatch.
    if (req.get('x-pos-admin-channel') !== posAdminChannel || !posAdmin.writePath(req.method, req.path))
      return res.status(401).json({ error: '請使用專屬 POS MCP 工具。' });
    try {
      const grant = await posOauth.authorize(q, SECRET, t);
      const admin = grant?.webAdmin && await posAdmin.authority(q, grant.userId, SUPER_ADMIN_EMAIL);
      if (!admin) return res.status(403).json({ error: '官網後台授權失效。' });
      const { staff, venue } = grant;
      req.auth = { ...admin, posAdmin: true, name: staff.name, mcp: venue, linked_staff: staff,
        operator_staff_id: staff.id, pin_operator: { id: staff.id, name: staff.name, venues: [venue] } };
      return next();
    } catch (error) { return next(error); }
  }
  // AI agent：金鑰即超管身分，sub 為 null（不綁任何會員，故 /api/me/* 一律拒絕）
  if (isAdminApiKey(t, ADMIN_API_KEY)) {
    req.auth = { role: 'admin', super: true, sub: null, agent: true };
    return next();
  }
  /* 品牌 MCP 金鑰（pmk_…）：等同該品牌的 POS 帳號（brands:[品牌]），只放行 POS API（FOOD_API，KK 11/5 全功能開放） */
  const mcpVenue = t.startsWith('pmk_') ? posMcp.venueOfKey(t, SECRET, POS_MCP_KEY_VERSION) : null;
  if (mcpVenue) {
    const mcpRequest = req.method === 'POST' && req.path === '/api/mcp';
    if (!mcpRequest && !posMcp.allowed(req.method, req.path, FOOD_API)) return res.status(403).json({ error: 'MCP 金鑰只能使用 POS 功能。' });
    req.auth = { role: 'admin', super: false, sub: null, mcp: mcpVenue, brands: [mcpVenue], name: `POS MCP（${posMcp.LABEL[mcpVenue]}）` };
    // A linked member is always a POS employee, never the member's web admin role.
    // The expected staff id only pins the earlier selection. It cannot authorize a call.
    if (req.get('x-emoji-member') !== undefined) return res.status(403).json({ error: '請另外綁定言文字 POS MCP。' });
    const linked = req.get('x-pos-access') !== undefined || req.get('x-pos-staff') !== undefined;
    if (!mcpRequest && (linked || (req.method !== 'GET' && req.method !== 'HEAD'))) {
      try {
        if (!pool || !dbReady) return requireDb(req, res, next);
        let staff;
        if (linked) {
          if (req.get('x-staff-pin') || req.get('x-manager-pin') || req.body?.operator_pin)
            return res.status(400).json({ error: '同一筆操作不可混用配對帳號和識別碼。' });
          const grant = await posOauth.authorize(q, SECRET, req.get('x-pos-access'));
          if (!grant) return res.status(401).json({ error: '請重新綁定言文字 POS MCP。' });
          staff = grant.staff;
          if (grant.venue !== mcpVenue || staff.id !== req.get('x-pos-staff'))
            return res.status(403).json({ error: '本店員工配對已變更或失效，請重新確認。' });
          req.auth.linked_staff = { id: staff.id, name: staff.name, role: staff.role };
        } else {
          const lock = posMcp.pinLocked(mcpVenue);
          if (lock) return res.status(429).json({ error: `員工識別碼錯誤太多次，請 ${lock} 分鐘後再試。` });
          const pin = String(req.get('x-staff-pin') || '').trim();
          if (!/^\d{4}$/.test(pin)) return res.status(403).json({ error: '這個動作要帶員工 4 位數識別碼（staff_pin）。', need_staff_pin: true });
          staff = await staffByPin(pin, mcpVenue);
          if (!staff) { posMcp.pinFail(mcpVenue); return res.status(403).json({ error: '員工識別碼錯誤。', need_staff_pin: true }); }
          posMcp.pinOk(mcpVenue);
        }
        Object.assign(req.auth, { operator_staff_id: staff.id, name: staff.name, sub: 'staff:' + staff.id, pin_operator: { id: staff.id, name: staff.name, venues: [mcpVenue] } });
        if (req.body && typeof req.body === 'object' && !Array.isArray(req.body) && 'operator_id' in req.body) req.body.operator_id = staff.id;
      } catch (e) { return next(e); }
    }
    return next();
  }
  /* 會員個人 API 金鑰（emk_…，KK 12/30）：權限＝該會員本人但不含任何後台權限，只放行 devKeys.allowed 的路徑 */
  if (t.startsWith('emk_')) {
    try {
      if (!pool || !dbReady) return requireDb(req, res, next);
      const p = await devKeyAuth(t);
      if (!p) return res.status(401).json({ error: 'API 金鑰無效或已撤銷。' });
      if (!devKeys.allowed(req.method, req.path)) return res.status(403).json({ error: 'API 金鑰不能使用這個功能，請改在網站上操作。' });
      req.auth = p;
      return next();
    } catch (e) { return next(e); }
  }
  try {
    const p = await sessionAuth(t);
    if (!p) return res.status(401).json({ error: '請先登入。' });
    if (!pool || !dbReady) return requireDb(req, res, next);
    req.auth = p;
    await attachPinOperator(req);
    if (!pinOperatorExempt(req) && !req.auth.pin_operator) return res.status(403).json({ error: '請輸入 4 位數識別碼，操作會記下是你。', need_operator_pin: true });
    next();
  } catch (e) { next(e); }
}
async function eventSessionOrKey(req,res,next){
 const h=req.headers.authorization||'',token=h.startsWith('Bearer ')?h.slice(7):'';
 if(!token.startsWith('evk_'))return auth(req,res,next);
 if(!pool||!dbReady)return requireDb(req,res,next);
 if(!/^evk_[A-Za-z0-9_-]{43}$/.test(token))return res.status(401).json({error:'活動 API 金鑰無效。'});
 try{
  const row=(await q('SELECT event_id,key_prefix FROM event_api_keys WHERE key_hash=$1',[crypto.createHash('sha256').update(token).digest('hex')])).rows[0];
  if(!row||row.event_id!==req.params.id)return res.status(401).json({error:'活動 API 金鑰無效。'});
  req.auth={role:'event_api',event_id:row.event_id,key_prefix:row.key_prefix,sub:null};next();
 }catch(error){next(error);}
}
async function optionalAuth(req, _res, next) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  try {
    if (t.startsWith('emk_')) { req.auth = pool && dbReady && devKeys.allowed(req.method, req.path) ? await devKeyAuth(t) : null; return next(); }
    req.auth = await sessionAuth(t); next();
  } catch (e) { next(e); }
}
/* emk_ 金鑰 → 會員身分。刻意降級：管理員帳號的金鑰也不會有後台／建立活動權限；活動管理仍靠負責人／共同管理者逐場判斷 */
async function devKeyAuth(t) {
  const row = await devKeys.lookup(q, t);
  if (!row) return null;
  const user = (await q('SELECT id,name,email FROM users WHERE id=$1', [row.user_id])).rows[0];
  if (!user) return null;
  const host = (await q(`SELECT EXISTS(SELECT 1 FROM events WHERE owner_id=$1) OR EXISTS(SELECT 1 FROM event_hosts WHERE email=lower($2) AND can_manage=true) AS allowed`, [user.id, user.email || ''])).rows[0]?.allowed === true;
  return { sub: user.id, email: user.email, name: user.name || '', super: false, brands: null, can_create_events: false, outreach_access: false, content_editor: false, role: host ? 'organizer' : 'invited', dev_key: row.id };
}
function doorAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!ACCESS_DOOR_SECRET || !safeEqual(t, ACCESS_DOOR_SECRET))
    return res.status(401).json({ error: '門禁憑證無效。' });
  next();
}
/* 品牌子帳號可用的後台 API；言文字管理員（brand 為空）不受限。
   餐飲兩店（在咖啡／三點水）＝ POS 完整功能（給 pos.emoji.tw 用；admin 後台已不提供這些畫面，只留日結報表）。
   言文字共用（會員發點、會費、消息、社群、廣告、活動、行事曆／場地申請）對「所有」品牌子帳號開放，
   不分品牌——對應 admin 後台把這些分頁併入言文字工作區、開放給所有品牌子帳號的決定；
   「權限管理」「系統設定」「操作紀錄」刻意不在這裡，維持言文字管理員專屬。 */
const FOOD_API = /^\/api\/admin\/(orders|tables|content|menu|reservations|sales|analytics|registers|staff|shifts|attendance|payment-methods|pos-devices|yan|reservation-hours|inventory)(\/|$)/;
const SHARED_API = /^\/api\/admin\/(updates|commitments|events|event-applications|social|ads|upload\/social|x\/compose|ig)(\/|$)/;
/* FOOD_API 以外、品牌 POS 也能用的路徑：抽屜事件；操作紀錄（每次都要店長識別碼，KK 12/1 開給品牌帳號與 MCP） */
const POS_EXTRA_PATHS = new Set(['/api/admin/pos/drawer-events', '/api/admin/pos-logs']);
const BRAND_API = { CAFE: FOOD_API, BAR: FOOD_API, STAY: FOOD_API, REST: FOOD_API };   // KK 11/4：等等空間、約書旅各自有 POS
const ADMIN_BRANDS = Object.keys(BRAND_API);
// SPACE 僅為相容舊資料（2026-10 前的等等空間子帳號），不再是獨立工作區／品牌，也不可再被指派
const KNOWN_BRANDS = [...ADMIN_BRANDS, 'SPACE'];
// users.admin_brand（逗號分隔）→ 品牌陣列；空＝null＝言文字管理員
const parseBrands = v => { const b = KNOWN_BRANDS.filter(x => String(v || '').split(',').includes(x)); return b.length ? b : null; };
const brandDenied = req => !!req.auth.brands && !req.auth.brands.some(b => BRAND_API[b]?.test(req.path) || (BRAND_API[b] === FOOD_API && POS_EXTRA_PATHS.has(req.path))) && !SHARED_API.test(req.path);
const eventAdmin = req => req.auth.role === 'admin';
function adminOnly(req, res, next) {
  if (req.auth.role !== 'admin' && req.auth.content_editor && menuContent.CONTENT_API.test(req.path)) {
    req.auth = { ...req.auth, brands: ADMIN_BRANDS.slice() };   // 內容管理員 Email：四品牌菜單品項，其餘仍是會員權限
    return next();
  }
  if (req.auth.role !== 'admin') return res.status(403).json({ error: '需要後台權限。' });
  if (brandDenied(req)) return res.status(403).json({ error: '此功能由言文字管理員管理。' });
  next();
}
async function eventEditor(req, res, next) {
  if (eventAdmin(req)) return next();
  if (req.auth.role !== 'organizer' || !req.auth.sub) return res.status(403).json({error:'需要活動主權限，請聯絡言文字授權。'});
  const id = req.params.id || req.body?.id;
  if (!id) return next();
  try {
    const row = (await q(`SELECT owner_id,EXISTS(SELECT 1 FROM event_hosts h WHERE h.event_id=events.id AND h.email=lower($2) AND h.can_manage=true) AS shared FROM events WHERE id=$1`,[id,req.auth.email])).rows[0];
    if(!row || row.owner_id !== req.auth.sub && !row.shared) return res.status(404).json({error:'找不到可管理的活動。'});
    next();
  } catch(error) { next(error); }
}

async function eventCheckinAccess(req,res,next){
 if(eventAdmin(req)){req.eventCheckin={can_manage:true,ticket_ids:[]};return next();}
 if(req.auth.role==='event_api'&&req.auth.event_id===req.params.id){req.eventCheckin={can_manage:false,ticket_ids:[]};return next();}
 try{
  const row=(await q(`SELECT e.owner_id,h.can_manage,h.can_checkin,h.checkin_ticket_ids FROM events e LEFT JOIN event_hosts h ON h.event_id=e.id AND h.email=lower($2) WHERE e.id=$1`,[req.params.id,req.auth.email])).rows[0];
  if(!row||row.owner_id!==req.auth.sub&&!row.can_manage&&!row.can_checkin)return res.status(404).json({error:'找不到可簽到的活動。'});
  const canManage=row.owner_id===req.auth.sub||row.can_manage===true;
  req.eventCheckin={can_manage:canManage,ticket_ids:canManage?[]:(Array.isArray(row.checkin_ticket_ids)?row.checkin_ticket_ids.filter(id=>typeof id==='string'):[])};
  next();
 }catch(e){next(e);}
}

function superOnly(req, res, next) {
  if (req.auth.super !== true) return res.status(403).json({ error: '需要超級管理員權限。' });
  next();
}
// 員工管理（新增／編輯員工、修正出勤）只給用 Gmail／Email 登入的管理員：平板上用四位數密碼登入的現場人員（operator_staff_id）不能改員工資料，避免現場亂動
function notOperator(req, res, next) {
  if (req.auth.operator_staff_id) return res.status(403).json({ error: '員工管理請用管理員帳號到後台（admin.emoji.tw）操作。' });
  next();
}
/* 員工管理授權店長（KK 12/1）：識別碼身分（平板 PIN 登入／MCP staff_pin）職稱含「店長」可新增／修改／停用員工、修正／刪除出勤，
   範圍＝自己品牌（brands 已鎖）；跨品牌員工與自己的出勤仍要後台管理員（路由內另擋）。非店長照舊 403。 */
async function managerOrAdmin(req, res, next) {
  if (req.auth.agent || req.auth.super === true) return next();
  const op = req.auth.pin_operator;
  if (!op) {
    if (req.auth.operator_staff_id) return res.status(403).json({ error: '員工管理要店長的識別碼（職稱含「店長」）；或請管理員到後台（admin.emoji.tw）操作。', need_manager_pin: true });
    return next();
  }
  try {
    const role = (await q('SELECT role FROM pos_staff WHERE id=$1 AND active', [op.id])).rows[0]?.role;
    if (!String(role || '').includes('店長')) return res.status(403).json({ error: '員工管理要店長的識別碼（職稱含「店長」）；或請管理員到後台（admin.emoji.tw）操作。', need_manager_pin: true });
    req.auth.manager = true;
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) req.body.operator_id = op.id;   // 操作紀錄記輸入識別碼的店長（不是被新增／修改的員工，也不是登入帳號）
    next();
  } catch (e) { next(e); }
}
/* 店長只能動「只屬於自己品牌」的員工：看輸入識別碼的人，不看登入帳號 */
const ownBrandOnly = (auth, venues) => {
  const brands = (auth.pin_operator && auth.pin_operator.venues) || auth.brands || [];
  if (auth.pin_operator) return Array.isArray(venues) && venues.length > 0 && venues.every(v => brands.includes(v));
  return !auth.operator_staff_id || (Array.isArray(venues) && venues.length > 0 && venues.every(v => (auth.brands || []).includes(v)));
};
/* 店長不能新增／指派「店長」職稱，也不能改別的店長（防自行擴權），店長人事由後台管理員處理 */
const managerRoleBlocked = (auth, ...roles) => !!(auth.pin_operator || auth.operator_staff_id) && roles.some(r => isManagerRole(r));
const wrap = fn => (req, res) => fn(req, res).catch(e => {
  if(e?.code==='55P03'&&/^LINEPAY_(PAYMENT_LOCK|REFUND_REQUIRED):/.test(e.message||''))return res.status(423).json({error:e.message,code:'LINEPAY_LOCKED'});
  const paymentUnavailable = e && (e.code === 'api_key_expired' ||
    ['StripeAuthenticationError', 'StripePermissionError', 'StripeConnectionError', 'StripeRateLimitError', 'StripeAPIError'].includes(e.type));
  console.error('[api error]', paymentUnavailable
    ? [e.type, e.code, e.requestId].filter(Boolean).join(' ')
    : e.message);
  res.status(paymentUnavailable ? 503 : 500).json(paymentUnavailable
    ? { error: '付款服務暫時無法使用，請稍後再試。', code: 'PAYMENT_UNAVAILABLE' }
    : { error: '伺服器處理失敗。' });
});
app.post('/api/twilio/events/status',express.urlencoded({extended:false,limit:'32kb'}),wrap(async(req,res)=>{const config=eventChannels.twilioConfig();if(!config)return res.sendStatus(503);const url=SITE_BASE+req.originalUrl;if(!eventChannels.verifyTwilioSignature(config.authToken,url,req.body,req.get('x-twilio-signature')))return res.sendStatus(401);const sid=String(req.body.MessageSid||''),status=String(req.body.MessageStatus||'');if(!/^SM[A-Za-z0-9]{20,64}$/.test(sid)||!['accepted','queued','sending','sent','delivered','undelivered','failed','read'].includes(status))return res.sendStatus(400);const state=['delivered','read'].includes(status)?'delivered':['undelivered','failed'].includes(status)?'failed':'accepted';await q('UPDATE event_deliveries SET state=$2,last_error=CASE WHEN $2=\'failed\' THEN $3 ELSE NULL END WHERE provider_id=$1',[sid,state,String(req.body.ErrorMessage||req.body.ErrorCode||'').slice(0,500)]);await q('INSERT INTO event_delivery_events(id,provider_id,event_type,occurred_at) VALUES($1,$2,$3,now()) ON CONFLICT DO NOTHING',['twilio_'+sid+'_'+status,sid,'text.'+status]);res.sendStatus(204);}));
posOauth.register({ app, q, SECRET, ssoUser, staffByPin, wrap, requireDb,
  canManageWeb: userId => posAdmin.authority(q, userId, SUPER_ADMIN_EMAIL) });

/* ---- POS MCP：官網會員、舊版品牌金鑰和 POS 員工授權不可合併使用。 ---- */
function mixedMcpHeaders(req) {
  return ['x-emoji-member', 'x-emoji-dev-key', 'x-pos-staff', 'x-pos-access', 'x-operator-ticket',
    'x-staff-pin', 'x-manager-pin'].some(h => req.get(h) !== undefined);
}
function posChallenge(res) {
  return res.set('WWW-Authenticate', 'Bearer resource_metadata="https://pos.emoji.tw/.well-known/oauth-protected-resource/mcp", scope="pos"')
    .status(401).json({ error: '請在言文字 POS MCP 授權頁綁定員工。' });
}
function posAccess(req, res, next) {
  return checkPosAccess(req, res, next).catch(next);
}
async function checkPosAccess(req, res, next) {
  if (mixedMcpHeaders(req)) return res.status(400).json({ error: '請只使用 POS 專屬授權。' });
  if (!pool || !dbReady) return requireDb(req, res, next);
  const token = /^Bearer (\S+)$/i.exec(req.get('authorization') || '')?.[1];
  const grant = await posOauth.authorize(q, SECRET, token);
  if (!grant) return posChallenge(res);
  req.posAccess = { grant, token };
  next();
}
// Enrollment is only available in the browser on the authorization server.
app.post('/api/mcp/staff-link', (req, res, next) => isPosHost(req) ? next() : res.sendStatus(404),
  posAccess, wrap(async (req, res) => {
    const { userId, venue } = req.posAccess.grant;
    if (venue !== req.body?.venue) return res.status(403).json({ error: '請核對 POS 品牌。' });
    const action = req.body.action;
    if (!['status', 'unlink'].includes(action)) return res.status(400).json({ error: '請在授權頁綁定 POS。' });
    const { status, data } = await posMember.manage({ q, userId, venue, action });
    res.status(status).json(data);
}));

const posMcpCall = (token, identity = {}) => async (method, p, body, headers = {}) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method, redirect: 'error', headers: { ...headers, ...identity, Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await r.json(); } catch { data = null; }
  return { status: r.status, data };
};
/* MCP 能用的 POS API＝執行中 Express 實際註冊的路由裡符合 FOOD_API 者：POS 新增路由自動出現在 pos_endpoints */
let posMcpRouteCache = null;
const posMcpRoutes = () => posMcpRouteCache || (posMcpRouteCache = (app._router?.stack || []).flatMap(l => {
  const r = l.route; if (!r) return [];
  return (Array.isArray(r.path) ? r.path : [r.path]).filter(p => typeof p === 'string').flatMap(p => Object.keys(r.methods).filter(m => r.methods[m] && m !== '_all').map(m => ({ method: m.toUpperCase(), path: p })));
}).filter(x => posMcp.allowed(x.method, x.path, FOOD_API) && x.path !== '/api/mcp'));
function mcpGet(_req, res) {
  return res.set('Allow', 'POST, DELETE').status(405).json({ error: 'MCP 只接受 POST（Streamable HTTP，無 SSE）。' });
}
function mcpDelete(_req, res) { return res.status(204).end(); }
async function sendMcp(body, res, handle) {
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(handle))).filter(Boolean);
    return out.length ? res.json(out) : res.status(202).end();
  }
  const out = await handle(body);
  if (!out) return res.status(202).end();
  if (out.result && body.method === 'initialize') res.set('Mcp-Session-Id', crypto.randomBytes(12).toString('hex'));
  return res.json(out);
}

// The legacy POS connection remains isolated from individual OAuth sessions.

app.get('/api/mcp', mcpGet);
app.delete('/api/mcp', mcpDelete);
app.post('/api/mcp', auth, wrap(async (req, res) => {
  if (!req.auth.agent && !req.auth.mcp) return res.status(403).json({ error: '需要 POS MCP 金鑰。' });
  if (mixedMcpHeaders(req)) return res.status(400).json({ error: '請只使用一種授權。' });
  const pos = { venue: req.auth.mcp || null, call: posMcpCall(req.headers.authorization.slice(7)), routes: posMcpRoutes };
  return sendMcp(req.body, res, msg => posMcp.handle(msg, pos));
}));
/* ---- POS MCP end ---- */
/* ---- 開發者 API（KK 12/30）：會員個人 API 金鑰＋開發者 MCP；文件 /developers（tools/build-dev-docs.mjs 由 docs/API.md 產生） ---- */
const memberSessionOnly = (req, res, next) => (!req.auth.sub || req.auth.dev_key || req.auth.operator_staff_id) ? res.status(403).json({ error: '請在會員 App 登入後管理 API 金鑰。' }) : next();
app.get('/api/me/api-keys', auth, requireDb, memberSessionOnly, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store').json({ keys: await devKeys.list(q, req.auth.sub), max: devKeys.MAX_ACTIVE });
}));
app.post('/api/me/api-keys', auth, requireDb, memberSessionOnly, wrap(async (req, res) => {
  try {
    const out = await devKeys.create(q, req.auth.sub, req.body?.name, uid);
    res.status(201).set('Cache-Control', 'no-store').json({ ok: true, key: out.key, item: out.item });
  } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
}));
app.delete('/api/me/api-keys/:id', auth, requireDb, memberSessionOnly, wrap(async (req, res) => {
  if (!(await devKeys.revoke(q, req.auth.sub, req.params.id))) return res.status(404).json({ error: '找不到這把金鑰。' });
  res.json({ ok: true });
}));
const devMcpCall = token => async (method, p, body) => {
  const headers = { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method, redirect: 'error', headers, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await r.json(); } catch { data = null; }
  return { status: r.status, data };
};
const devMcpAuth = (req, res, next) => (req.headers.authorization ? auth(req, res, next) : (req.auth = null, next()));
app.get('/api/dev/mcp', mcpGet);
app.delete('/api/dev/mcp', mcpDelete);
app.post('/api/dev/mcp', devMcpAuth, wrap(async (req, res) => {
  const token = req.auth ? String(req.headers.authorization || '').slice(7) : '';
  const ctx = { member: !!(req.auth && req.auth.sub), call: devMcpCall(token), uuid: () => crypto.randomUUID() };
  return sendMcp(req.body, res, msg => devMcp.handle(msg, ctx));
}));

// Choose the service before authentication. A credential never changes the tool family.
app.get('/mcp', mcpGet);
app.delete('/mcp', mcpDelete);
app.post('/mcp', (req, res, next) => {
  const origin = req.get('origin');
  if (origin && !WEB_ORIGINS.includes(origin)) return res.sendStatus(403);
  if (isPosHost(req)) return posAccess(req, res, next);
  if (mixedMcpHeaders(req)) return res.status(400).json({ error: '請只使用官網會員授權。' });
  return devMcpAuth(req, res, next);
}, wrap(async (req, res) => {
  if (req.posAccess) {
    const { grant: { venue, staff }, token } = req.posAccess;
    const key = posMcp.keyFor(venue, SECRET, POS_MCP_KEY_VERSION);
    const call = posMcpCall(key, { 'X-Pos-Access': token, 'X-Pos-Staff': staff.id });
    const { grant } = req.posAccess;
    const admin = grant.webAdmin && await posAdmin.authority(q, grant.userId, SUPER_ADMIN_EMAIL);
    const write = (path, body) => {
      if (!admin || !posAdmin.writePath('POST', path)) throw new Error('Invalid POS admin operation');
      return posMcpCall(token, { 'X-Pos-Admin-Channel': posAdminChannel })('POST', path, body);
    };
    return sendMcp(req.body, res, unifiedMcp.staffHandler({ venue, call, routes: posMcpRoutes, grant, admin, q, write }));
  }
  if (req.auth && (!req.auth.sub || req.auth.mcp || req.auth.agent || req.auth.operator_staff_id))
    return res.status(403).json({ error: '官網只接受會員授權。' });
  const token = req.auth ? req.headers.authorization.slice(7) : '';
  const dev = { member: !!token, call: devMcpCall(token), uuid: () => crypto.randomUUID() };
  return sendMcp(req.body, res, unifiedMcp.websiteHandler(dev));
}));
/* ---- 開發者 API end ---- */
app.get('/api/health', (req, res) =>
  res.json({ ok: true, db: dbReady, dbConfigured: !!pool }));

/* ---- 1F 訂位（/reserve；不登入）：驗證 → 存 dining_reservations（confirmed）→ 寄確認信給客人＋通知 NOTIFY_EMAIL ----
   後台「訂位」分頁（/api/admin/reservations）可排桌、取消（寄婉拒信）、標記已到／未到。 */
const reservations = require('./lib/reservations');
const metaPixel = require('./lib/meta-pixel');
const openAiAdsCapi = require('./lib/openai-ads-capi');
/* 預約歸因（KK 12/8）：預約成立時記來源（不阻擋流程），付款完成時補 paid_at 並以 Conversions API 送 Purchase（event_id 固定，重送會被 Meta 去重） */
function trackBooking(req, { kind, brand, refId, value }) {
  if (!pool || !dbReady) return;
  bookingAttr.record(q, { kind, brand, refId, value, req, src: srcOf(req), uid: () => uid('ba_') });
}
function trackPaid(kind, refId, value, email) {
  if (!pool || !dbReady || !refId) return;
  bookingAttr.markPaid(q, { kind, refId, value }).then(row => {
    if (!row) return;
    return metaPixel.sendEvent(metaPixel.buildEvent({ name: 'Purchase', eventId: `${kind}-paid-${refId}`.slice(0, 64), email, ip: row.ip, ua: row.ua, fbp: row.fbp, fbc: row.fbc,
      url: row.landing, custom: { currency: 'TWD', value: row.value_twd, brand: row.brand, kind, campaign: row.campaign } }));
  }).catch(e => console.error('[booking-paid]', e.message));
}
/* OpenAI Ads：只在明確同意、有效 oppref、餐桌訂位已成功後送最小事件；沒有設定一律 no-op。 */
function trackOpenAiReservation(req, { venue, lang, refId }) {
  if (req.body?.openai_ads_consent !== true || !['CAFE', 'BAR'].includes(venue)) return;
  openAiAdsCapi.sendReservation({ venue, lang, refId, oppref: req.body?.openai_ads_oppref })
    .catch(e => console.error('[openai-ads-capi]', e.message));
}
/* Meta Pixel 載入腳本（KK 12/7）：META_PIXEL_ID 未設時回空殼；各頁固定引用 /pixel.js，不必隨設定改 HTML */
app.get('/pixel.js', (req, res) => {
  res.set({ 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
  res.send(bookingAttr.MAP_CLICK_JS + metaPixel.pixelScript(metaPixel.pixelId()));
});
// 僅存每日加總。地圖連結點擊不代表已導航或到店，不傳送給廣告平台。
app.post('/api/attribution/map', requireDb, wrap(async (req, res) => {
  const engine = ai.firstAI(srcOf(req));
  const site = ai.brands.get(req.hostname);
  if (engine && site && req.headers.origin === 'https://' + req.hostname) {
    await ai.count(q, site, engine, true);
    return res.sendStatus(204);
  }
  if (req.query.referral) return res.sendStatus(204);
  const brand = bookingAttr.mapBrand(req.hostname, req.headers.origin, srcOf(req));
  if (brand) await q(`INSERT INTO chatgpt_map_clicks(day,brand,campaign,clicks)
    VALUES ((now() AT TIME ZONE 'Asia/Taipei')::date,$1,$2,1)
    ON CONFLICT (day,brand,campaign) DO UPDATE SET clicks=chatgpt_map_clicks.clicks+1`,
  [brand, bookingAttr.splitSrc(srcOf(req)).campaign]);
  res.sendStatus(204);
}));
/* 廣告歸因唯讀 API（KK 12/7）：給排程日報用，只回各來源／活動的訂位數與人數，不含姓名電話。
 * 金鑰 ATTRIBUTION_API_KEY（≥24 字元，與 ADMIN_API_KEY 分開，外洩也只能看統計數字）；ADMIN_API_KEY 亦可。
 * ?from=YYYY-MM-DD&to=YYYY-MM-DD 以「訂位送出時間」（台北）篩選，預設近 30 天。 */
app.get('/api/agent/reservation-attribution', requireDb, wrap(async (req, res) => {
  const h = req.headers.authorization || '', t = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!isAdminApiKey(t, process.env.ATTRIBUTION_API_KEY || '') && !isAdminApiKey(t, ADMIN_API_KEY)) return res.status(401).json({ error: 'unauthorized' });
  const d = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
  const to = d(req.query.to) || today, from = d(req.query.from) || new Date(Date.parse(to + 'T00:00:00Z') - 29 * 86400e3).toISOString().slice(0, 10);
  const rows = (await q(`SELECT reserve_time,party_size,source,status FROM dining_reservations
    WHERE deleted_at IS NULL AND (created_at AT TIME ZONE 'Asia/Taipei')::date BETWEEN $1::date AND $2::date`, [from, to])).rows;
  const visits = (await q(`SELECT source,medium,campaign,sum(hits)::int AS hits FROM utm_hits WHERE day BETWEEN $1::date AND $2::date GROUP BY 1,2,3 ORDER BY 4 DESC`, [from, to])).rows;
  // 四品牌全部預約（訂位、包場、方案、入場；KK 12/8）：依類型／品牌／來源彙總，含已付款筆數與金額
  const booked = (await q(`SELECT kind,brand,source,medium,campaign,value_twd,paid_at,latest_ai FROM booking_attribution
    WHERE (created_at AT TIME ZONE 'Asia/Taipei')::date BETWEEN $1::date AND $2::date`, [from, to])).rows;
  res.set('Cache-Control', 'no-store');
  const chatgpt = await bookingAttr.chatgptOutcomes(q, from, to);
  const ai_referrals = await ai.report(q, from, to, bookingAttr);
  const ai_latest = bookingAttr.summarize(booked.filter(r => r.latest_ai).map(r =>
    ({...r, source:r.latest_ai, medium:'ai_referral', campaign:''})));
  const ai_crawlers = await crawlers.report(q, from, to);
  res.json({ ai_crawlers, ai_referrals, ai_latest, from, to, total: rows.length, by_source: metaPixel.summarize(rows, tableOrders.reservationVenue), visits, bookings: bookingAttr.summarize(booked), chatgpt });
}));
/* 訂位編號 MMDD-NN（當天第 NN 筆，電話裡好報）：同一天先算已有幾筆再 +1，撞號（並發）就往後挪再試 */
async function insertWithRequestId(run) {
  const mmdd = reservations.requestIdPrefix(new Date());
  const seq0 = Number((await q('SELECT COUNT(*)::int AS n FROM dining_reservations WHERE request_id LIKE $1', [mmdd + '-%'])).rows[0].n);
  for (let i = 1; i <= 8; i++) {
    const rid = reservations.requestId(new Date(), seq0 + i);
    try { await run(rid); return rid; }
    catch (e) { if (!(e && e.code === '23505' && /request_id/.test(String(e.constraint || e.detail || '')))) throw e; }
  }
  throw new Error('訂位編號產生失敗，請再試一次。');
}
const reservationAdminUrl = r => `${ADMIN_BASE}/admin/${tableOrders.reservationVenue(r.time) === 'CAFE' ? 'cafe' : 'bar'}/reservations`;
const reservationHours = require('./lib/reservation-hours');
const reservationBuyouts = require('./lib/reservation-buyouts');
const resvOccupancy = require('./lib/resv-occupancy');
/* 一樓活動／包場占用（KK 12/27）：營業日 03:00 起 24 小時內重疊的場地申請與沒有申請單的活動，每次即時算；查不到不擋訂位以外的流程 */
const OCC_APP_SQL = `SELECT a.id,a.venue,a.zone,a.visibility,a.status,a.title,a.attendees,a.starts_at,a.ends_at,a.deposit_twd,a.deposit_paid_at,e.status AS event_status
  FROM event_applications a LEFT JOIN events e ON e.id=a.event_id WHERE a.status<>'rejected' AND a.starts_at<$2 AND a.ends_at>$1`;
const OCC_EVENT_SQL = `SELECT id,title,location,starts_at,ends_at,capacity,status,visibility FROM events e WHERE status IN ('預告','報名中') AND starts_at IS NOT NULL
  AND starts_at<$2 AND COALESCE(ends_at,starts_at+interval '2 hours')>$1 AND NOT EXISTS (SELECT 1 FROM event_applications a WHERE a.event_id=e.id)`;
async function loadOccupancy(bizDay, db = { query: q }) {
  const from = new Date(Date.parse(bizDay + 'T03:00:00+08:00') - 3 * 3600e3).toISOString(), to = new Date(Date.parse(bizDay + 'T03:00:00+08:00') + 27 * 3600e3).toISOString();
  const [a, e] = await Promise.all([db.query(OCC_APP_SQL, [from, to]), db.query(OCC_EVENT_SQL, [from, to])]);
  return resvOccupancy.occupancies(a.rows, e.rows);
}
const loadReservationHours = async () => reservationHours.parse(await contentValue('reservation_hours'));
const CAFE_HOLIDAY_TAKEN_SQL = `SELECT COALESCE(SUM(party_size),0)::int AS n FROM dining_reservations WHERE reserve_date=$1 AND reserve_time=$2 AND period='在咖啡' AND deleted_at IS NULL AND status IN ('new','confirmed')`;
async function assertCafeHolidayCap(r) {
  if (r.period !== '在咖啡' || !reservations.cafeHolidayDate(r.date)) return;
  const n = (await q(CAFE_HOLIDAY_TAKEN_SQL, [r.date, r.time])).rows[0].n;
  if (n + r.partySize > reservations.CAFE_HOLIDAY_CAP) {
    const err = new Error((reservations.MESSAGES[r.lang] || reservations.MESSAGES.zh).full);
    err.status = 409;
    throw err;
  }
}
/* 客席上限（lib/reservations.js tablesLeft）：同營業日、前後兩小時內的訂位佔掉的桌數；exceptId＝改訂位時排除自己 */
const RESV_LOAD_SQL = `SELECT to_char(reserve_date,'YYYY-MM-DD') AS reserve_date,reserve_time,period,party_size FROM dining_reservations WHERE reserve_date BETWEEN $1::date AND $1::date+1 AND deleted_at IS NULL AND status IN ('new','confirmed','arrived') AND id<>$2`;
const resvOfBizDay = (bizDay, exceptId = '') => q(RESV_LOAD_SQL, [bizDay, exceptId || '']).then(x => x.rows);
async function assertTableCap(r, exceptId = '') {
  const day = reservations.businessDate(r.date, r.time);
  const occ = await loadOccupancy(day);
  const t = reservations.MESSAGES[r.lang] || reservations.MESSAGES.zh;
  { const m = Number(r.time.slice(0, 2)) * 60 + Number(r.time.slice(3, 5)), s = m < 180 ? m + 1440 : m;   /* 包場：整段不能訂（含櫃檯登記，KK 12/27） */
    if (resvOccupancy.buyoutIn(occ, day, s, s + reservations.DINE_MINUTES)) throw Object.assign(new Error(t.buyout), { status: 409, code: 'buyout' }); }
  const left = reservations.tablesLeft(await resvOfBizDay(day, exceptId), day, r.time, occ);
  if (reservations.tablesFor(r.partySize) <= left) return;
  throw Object.assign(new Error(left ? t.tablesFew.replace('{n}', left).replace('{p}', left * reservations.SEATS_PER_TABLE) : t.tablesFull), { status: 409 });
}
async function assertCapacity(r, exceptId = '') { await assertCafeHolidayCap(r); await assertTableCap(r, exceptId); }
/* 客人端某天可訂的時段（/reserve、會員 App 換日期時抓）；沒設定＝全部開放。date＝營業日；已無空桌的時段不列，tables_left 給前端參考 */
app.get('/api/reservations/slots', rateLimit({ max: 300, windowMs: 3600000 }), requireDb, wrap(async (req, res) => {
  const date = String(req.query.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date 格式不正確。' });
  res.set('Cache-Control', 'no-store');
  let slots = reservationHours.slotsFor(await loadReservationHours(), date);
  if (reservations.cafeHolidayDate(date)) {
    const used = Object.fromEntries((await q(`SELECT reserve_time, COALESCE(SUM(party_size),0)::int AS n FROM dining_reservations WHERE reserve_date=$1 AND period='在咖啡' AND deleted_at IS NULL AND status IN ('new','confirmed') GROUP BY reserve_time`, [date])).rows.map(x => [x.reserve_time, x.n]));
    slots = slots.filter(t => reservations.SLOTS.get(t) !== '在咖啡' || reservations.CAFE_HOLIDAY_CAP - (used[t] || 0) > 0);
  }
  const booked = await resvOfBizDay(date), occ = await loadOccupancy(date), tablesLeft = {};   /* 活動扣桌、包場整段不開（KK 12/27） */
  slots = slots.filter(t => (tablesLeft[t] = reservations.tablesLeft(booked, date, t, occ)) > 0);
  for (const k of Object.keys(tablesLeft)) if (!slots.includes(k)) delete tablesLeft[k];
  res.json({ ok: true, date, slots, tables_left: tablesLeft, seats_per_table: reservations.SEATS_PER_TABLE });
}));
app.post('/api/reservations', rateLimit({ max: 30, windowMs: 3600000 }), requireDb, wrap(async (req, res) => {
  let r;
  try { r = reservations.normalizeReservation(req.body, new Date(), { hours: await loadReservationHours() }); }
  catch (error) { return res.status(error.status || 400).json({ error: error.message }); }
  try { await assertCapacity(r); } catch (error) { return res.status(error.status || 409).json({ error: error.message }); }
  { const src = srcOf(req); if (src) r.source = ('src:' + src + (r.source ? ' ' + r.source : '')).slice(0, 200); }  // 廣告歸因：首次來源 cookie 優先
  const id = uid('dr_');
  const requestId = await insertWithRequestId(rid => q(`INSERT INTO dining_reservations(id,request_id,reserve_date,reserve_time,period,party_size,name,phone,email,lang,note,source,status)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [id, rid, r.date, r.time, r.period, r.partySize, r.name, r.phone, r.email, r.lang, r.note, r.source, 'confirmed']));
  sendMailQuietly({ to: r.email, subject: reservations.guestSubject(r), text: reservations.guestMail(r, requestId), replyTo: NOTIFY_EMAIL, idempotencyKey: 'reservation-confirm/' + id });
  sendMailQuietly({ to: NOTIFY_EMAIL, subject: `[訂位] ${r.date} ${r.time}｜${r.partySize} 位｜${r.name}`, text: reservations.staffMail(r, requestId, SITE_BASE) + `\n\n後台「訂位」分頁（排桌、取消、已到／未到）：${reservationAdminUrl(r)}`, replyTo: r.email });
  lineService.notifyStaffReservation(r, requestId, 'web');
  trackBooking(req, { kind: 'table', brand: tableOrders.reservationVenue(r.time), refId: id });
  trackOpenAiReservation(req, { venue: tableOrders.reservationVenue(r.time), lang: r.lang, refId: id });
  /* Meta Conversions API：與前端 fbq('track','Schedule') 用同一個 event_id 去重；失敗不影響訂位 */
  { const eventId = /^[\w-]{8,64}$/.test(String(req.body?.event_id || '')) ? String(req.body.event_id) : 'resv-' + id;
    metaPixel.sendEvent(metaPixel.buildEvent({ name: 'Schedule', eventId, email: r.email, phone: r.phone, ip: req.ip, ua: req.headers['user-agent'],
      fbp: metaPixel.cookieOf(req, '_fbp'), fbc: metaPixel.cookieOf(req, '_fbc'), url: req.headers.referer || SITE_BASE + '/reserve',
      custom: { venue: tableOrders.reservationVenue(r.time), num_guests: r.partySize, campaign: (metaPixel.parseSrc(r.source) || {}).campaign || '' } }))
      .catch(e => console.error('[meta-capi]', e.message)); }
  const lineUrl = line.loginConfig() ? `${OWN_BASE}/auth/line?resv=${encodeURIComponent(signToken({ resv: id }, { purpose: 'line-resv' }))}` : '';
  res.status(201).json({ ok: true, request_id: requestId, period: r.period, hold_until: reservations.holdUntil(r.time), hold_minutes: reservations.HOLD_MINUTES, line_url: lineUrl });
}));

/* ---- 會員 App：訂位綁帳號、我的訂位、取消 ---- */
const SEL_RESV_ME=`id,request_id,to_char(reserve_date,'YYYY-MM-DD') AS reserve_date,reserve_time,period,party_size,name,phone,note,status,table_no,created_at`;
app.post('/api/me/reservations', auth, requireDb, rateLimit({ max: 20, windowMs: 3600000 }), wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const me = (await q('SELECT id,name,email,phone,phone_e164 FROM users WHERE id=$1', [req.auth.sub])).rows[0];
  if (!me) return res.status(401).json({ error: '帳號不存在，請重新登入。' });
  let r;
  try { r = reservations.normalizeReservation({ ...req.body, name: req.body?.name || me.name, phone: req.body?.phone || me.phone_e164 || me.phone, email: req.body?.email ?? me.email ?? '', source: 'member-app' }, new Date(), { member: true, hours: await loadReservationHours() }); }
  catch (error) { return res.status(error.status || 400).json({ error: error.message }); }
  try { await assertCapacity(r); } catch (error) { return res.status(error.status || 409).json({ error: error.message }); }
  { const src = srcOf(req); if (src) r.source = ('src:' + src + ' ' + r.source).slice(0, 200); }  // 廣告歸因（App 與官網同在 .emoji.tw）
  const open = Number((await q("SELECT COUNT(*)::int AS n FROM dining_reservations WHERE user_id=$1 AND deleted_at IS NULL AND status IN ('new','confirmed') AND reserve_date>=(now() AT TIME ZONE 'Asia/Taipei')::date", [me.id])).rows[0].n);
  if (open >= 5) return res.status(409).json({ error: '你已有 5 筆未到的訂位，請先取消其中一筆。' });
  const id = uid('dr_');
  const requestId = await insertWithRequestId(rid => q(`INSERT INTO dining_reservations(id,request_id,reserve_date,reserve_time,period,party_size,name,phone,email,lang,note,source,status,user_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [id, rid, r.date, r.time, r.period, r.partySize, r.name, r.phone, r.email, r.lang, r.note, r.source, 'confirmed', me.id]));
  if (r.email) sendMailQuietly({ to: r.email, subject: reservations.guestSubject(r), text: reservations.guestMail(r, requestId), replyTo: NOTIFY_EMAIL, idempotencyKey: 'reservation-confirm/' + id });
  sendMailQuietly({ to: NOTIFY_EMAIL, subject: `[訂位] ${r.date} ${r.time}｜${r.partySize} 位｜${r.name}`, text: reservations.staffMail(r, requestId, SITE_BASE) + `\n\n後台「訂位」分頁（排桌、取消、已到／未到）：${reservationAdminUrl(r)}`, replyTo: r.email || undefined });
  lineService.notifyStaffReservation(r, requestId, 'app');
  trackBooking(req, { kind: 'table', brand: tableOrders.reservationVenue(r.time), refId: id });
  res.status(201).json({ ok: true, id, request_id: requestId, period: r.period, hold_until: reservations.holdUntil(r.time), hold_minutes: reservations.HOLD_MINUTES });
}));
app.get('/api/me/reservations', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const rows = (await q(`SELECT ${SEL_RESV_ME} FROM dining_reservations WHERE user_id=$1 AND deleted_at IS NULL AND reserve_date>=(now() AT TIME ZONE 'Asia/Taipei')::date-1 ORDER BY reserve_date,reserve_time`, [req.auth.sub])).rows;
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, reservations: rows.map(r => ({ ...r, venue: tableOrders.reservationVenue(r.reserve_time), label: tableOrders.RESERVATION_LABEL[r.status] || r.status, can_cancel: ['new', 'confirmed'].includes(r.status) })) });
}));
app.delete('/api/me/reservations/:id', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const r = (await q(`UPDATE dining_reservations SET status='cancelled',updated_at=now() WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL AND status IN ('new','confirmed') AND reserve_date>=(now() AT TIME ZONE 'Asia/Taipei')::date RETURNING ${SEL_RESV_ME}`, [String(req.params.id), req.auth.sub])).rows[0];
  if (!r) return res.status(404).json({ error: '找不到可取消的訂位。' });
  lineService.notifyStaff(`❌ 訂位已由客人在會員 App 取消 ${r.request_id}\n${r.reserve_date} ${r.reserve_time}｜${r.party_size} 位｜${r.name}`);
  res.json({ ok: true });
}));

async function accountByEmail(client,email,name,fillName=false){
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[email]);
  const accounts=(await client.query('SELECT id, name FROM users WHERE lower(email)=$1 LIMIT 2',[email])).rows;
  if(accounts.length>1){const error=new Error('此信箱存在重複帳號，請聯絡管理員確認身分。');error.code='AMBIGUOUS_EMAIL';throw error;}
  let user=accounts[0];
  if(!user){user={id:uid('u_'),name};await client.query("INSERT INTO users(id,name,email,status) VALUES($1,$2,$3,'已查看')",[user.id,name,email]);}
  else if(fillName&&!user.name){await client.query("UPDATE users SET name=$2 WHERE id=$1 AND (name IS NULL OR name='')",[user.id,name]);user.name=name;}
  return user;
}

app.post('/api/auth/email/start',rateLimit({max:10}),requireDb,wrap(async(req,res)=>{
 if(!process.env.RESEND_API_KEY)return res.status(503).json({error:'Email 登入尚未開通，請使用 Google 登入。'});
 const email=String(req.body?.email||'').trim().toLowerCase(),name=String(req.body?.name||'').trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!name||name.length>120)return res.status(400).json({error:'請填寫姓名與有效 Email。'});
 const redirect=safeRedirect(req.body?.redirect)||DEFAULT_MEMBER_URL,code=crypto.randomBytes(32).toString('hex'),hash=crypto.createHash('sha256').update(code).digest('hex');
 const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[email]);
 const recent=(await client.query("SELECT COUNT(*)::int AS n,MAX(created_at) AS latest FROM email_login_tokens WHERE email=$1 AND created_at>now()-interval '1 hour'",[email])).rows[0];
 if(recent.n>=6||recent.latest&&Date.now()-+new Date(recent.latest)<60000)return res.status(429).json({error:'寄送過於頻繁，請稍後再試。'});
 await client.query("INSERT INTO email_login_tokens(token_hash,email,name,redirect,expires_at) VALUES($1,$2,$3,$4,now()+interval '20 minutes')",[hash,email,name,redirect]);await client.query('COMMIT');
 }finally{await client.query('ROLLBACK');client.release();}
 const lang=['en','ja'].includes(req.body?.lang)?req.body.lang:'zh',url=OWN_BASE+'/event-login.html?lang='+lang+'#code='+code;
 const copy={zh:['言文字登入連結','請開啟以下連結並按「確認登入」。連結 20 分鐘內有效，僅可使用一次。若不是您提出的請求，請忽略此信。'],en:['Sign in to emoji','Open the link and select Confirm sign-in. It expires in 20 minutes and can be used once. Ignore this email if you did not request it.'],ja:['言文字へのログイン','リンクを開き「ログインを確認」を押してください。有効期限は20分、1回限り使用できます。心当たりがなければ無視してください。']}[lang];
 await sendMail({to:email,subject:copy[0],text:copy[1]+'\n\n'+url,idempotencyKey:'email-login/'+hash});res.json({ok:true});
}));
const { hashPassword, verifyPassword, validPassword } = require('./lib/admin-password');
const authHandoff = require('./lib/auth-handoff');
// Shared DB buckets enforce limits across both services and all Cloud Run replicas.
async function adminPasswordLimit(req, res, next) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
    for (const [kind, value, max] of [['email', email, 10]]) {
      const bucket = crypto.createHash('sha256').update(kind + ':' + value).digest('hex');
      const row = (await q(`INSERT INTO admin_password_attempts(bucket,attempts,expires_at) VALUES($1,1,now()+interval '15 minutes')
        ON CONFLICT(bucket) DO UPDATE SET
        attempts=CASE WHEN admin_password_attempts.expires_at<=now() THEN 1 ELSE admin_password_attempts.attempts+1 END,
        expires_at=CASE WHEN admin_password_attempts.expires_at<=now() THEN now()+interval '15 minutes' ELSE admin_password_attempts.expires_at END
        RETURNING attempts`, [bucket])).rows[0];
      if (row.attempts > max) { res.set('Retry-After', '900'); return res.status(429).json({error:'密碼錯誤次數過多，請 15 分鐘後再試。'}); }
    }
    await q('DELETE FROM admin_password_attempts WHERE expires_at < now()');
    next();
  } catch (error) { next(error); }
}
app.post('/api/auth/admin/password', rateLimit({max:40,windowMs:900000}), requireDb, adminPasswordLimit, wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const users = (await q('SELECT id,name,is_admin,admin_password_hash FROM users WHERE lower(email)=$1', [email.slice(0,254)])).rows;
  const user = users.length === 1 ? users[0] : null;
  const matches = await verifyPassword(req.body?.password, user?.admin_password_hash);
  if (!matches || !user || user.is_admin !== true || email.length>254) return res.status(401).json({error:'Email 或密碼錯誤。'});
  // Role/brands always rehydrated by sessionAuth from DB, never a hardcoded email override.
  res.json({token:signToken({role:'invited',sub:user.id,name:user.name||''})});
}));
// Explicit super-only provisioning; never return a hash or include request body in logs.
app.post('/api/admin/users/password', auth, requireDb, superOnly, rateLimit({max:10}), wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const {email:rawEmail,password,admin,brands,name} = req.body || {};
  const email = typeof rawEmail==='string' ? rawEmail.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || !validPassword(password) || admin!==true || !Array.isArray(brands) || brands.some(b=>!ADMIN_BRANDS.includes(b)))
    return res.status(400).json({error:'請提供有效 Email、至少 8 個字元的密碼、admin:true 與 brands 陣列。'});
  if (email===SUPER_ADMIN_EMAIL) return res.status(400).json({error:'此端點不能設定超級管理員密碼。'});
  const hash = await hashPassword(password), client = await pool.connect();
  try {
    await client.query('BEGIN');
    const user = await accountByEmail(client,email,typeof name==='string'?name.slice(0,120):'',true);
    await client.query('UPDATE users SET is_admin=true,admin_brand=$2,admin_password_hash=$3 WHERE id=$1', [user.id,brands.length?[...new Set(brands)].join(','):null,hash]);
    await client.query('COMMIT');
    res.json({ok:true,user:{id:user.id,email,admin:true,brands:[...new Set(brands)]}});
  } catch(error) {
    if(error.code==='AMBIGUOUS_EMAIL') return res.status(409).json({error:'Email 對應多筆帳號，請先合併。'});
    throw error;
  } finally { await client.query('ROLLBACK'); client.release(); }
}));

app.get('/api/auth/session',auth,requireDb,(req,res)=>req.auth.sub?res.json({authenticated:true,user_id:req.auth.sub}):res.status(403).json({error:'請以會員身分登入。'}));
// 續期：現場平板（POS）長期開著，token 快到期前換一張新的，免得營業中突然被登出；身分已由 sessionAuth 重新查過 DB（被移除管理員就拿不到）
app.post('/api/auth/renew',auth,requireDb,(req,res)=>{
  if(!req.auth.sub||req.auth.agent)return res.status(403).json({error:'請以會員身分登入。'});
  res.set('Cache-Control','no-store');res.json({token:signToken({role:req.auth.role==='admin'?'admin':req.auth.role==='organizer'?'invited':req.auth.role,sub:req.auth.sub,super:req.auth.super===true,name:req.auth.name||'',...(req.auth.operator_staff_id?{operator_staff_id:req.auth.operator_staff_id,pos_venue:req.auth.pos_venue,pos_device:req.auth.pos_device}:{})})});
});

app.post('/api/auth/email/verify',rateLimit({max:20}),requireDb,wrap(async(req,res)=>{
 const code=req.body?.code;if(typeof code!=='string'||!/^[a-f0-9]{64}$/.test(code))return res.status(400).json({error:'登入連結無效或已過期。'});
 const hash=crypto.createHash('sha256').update(code).digest('hex'),client=await pool.connect();
 try{await client.query('BEGIN');const login=(await client.query('SELECT * FROM email_login_tokens WHERE token_hash=$1 FOR UPDATE',[hash])).rows[0];
 if(!login||login.used_at||+new Date(login.expires_at)<=Date.now())return res.status(400).json({error:'登入連結無效或已過期。'});
 const user=await accountByEmail(client,login.email,login.name,true);await client.query('UPDATE email_login_tokens SET used_at=now() WHERE token_hash=$1',[hash]);await client.query('COMMIT');
 res.set('Cache-Control','no-store');res.json({token:signToken({role:'invited',sub:user.id,name:user.name}),redirect:safeRedirect(login.redirect)||DEFAULT_MEMBER_URL});
 }catch(e){if(e.code==='AMBIGUOUS_EMAIL')return res.status(409).json({error:e.message});throw e;}finally{await client.query('ROLLBACK');client.release();}
}));

/* ---- 會員補綁 Email：LINE 登入沒給信箱的帳號，在 App 寄 6 位數驗證碼到信箱，驗證後寫入。
   不新增資料表：驗證碼的 HMAC 放在簽章票券裡交給前端，伺服器只比對。信箱已屬另一個會員帳號時，把目前帳號併過去（保留原帳號）。 */
const EMAIL_BIND_TTL_MS = 15 * 60_000;
const emailBindHash = (sub, email, code) => crypto.createHmac('sha256', SECRET).update(`email-bind:${sub}:${email}:${code}`).digest('hex');
async function memberSessionToken(u) {
  const isSuper = !!u.email && String(u.email).toLowerCase() === SUPER_ADMIN_EMAIL;
  const isAdmin = isSuper || (await q('SELECT is_admin FROM users WHERE id=$1', [u.id])).rows[0]?.is_admin === true;
  const n = (await q('SELECT COUNT(*)::int AS n FROM commitments WHERE user_id=$1', [u.id])).rows[0].n;
  return signToken({ role: isAdmin ? 'admin' : (n > 0 ? 'participant' : 'invited'), sub: u.id, super: isSuper, name: u.name || '' });
}
app.post('/api/me/email/start', auth, requireDb, rateLimit({ max: 5, windowMs: 3600000 }), wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!process.env.RESEND_API_KEY) return res.status(503).json({ error: '寄信服務尚未設定，請洽櫃檯。' });
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ error: '請輸入有效 Email。' });
  const me = (await q('SELECT id,email FROM users WHERE id=$1', [req.auth.sub])).rows[0];
  if (!me) return res.status(404).json({ error: '找不到帳號。' });
  if (me.email) return res.status(409).json({ error: '這個帳號已有 Email。' });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0'), exp = Date.now() + EMAIL_BIND_TTL_MS;
  const ticket = signToken({ sub: me.id, email, h: emailBindHash(me.id, email, code), x: exp }, { purpose: 'email-bind' });
  const lang = ['en', 'ja'].includes(req.body?.lang) ? req.body.lang : 'zh';
  const copy = { zh: ['言文字 Email 驗證碼', '您的驗證碼是', '15 分鐘內有效。若不是您提出的請求，請忽略此信。'],
    en: ['Your emoji verification code', 'Your code is', 'It expires in 15 minutes. Ignore this email if you did not request it.'],
    ja: ['言文字 メール認証コード', '認証コード：', '有効期限は15分です。心当たりがなければ無視してください。'] }[lang];
  await sendMail({ to: email, subject: copy[0], text: `${copy[1]} ${code}\n\n${copy[2]}`, idempotencyKey: 'email-bind/' + crypto.createHash('sha256').update(ticket).digest('hex') });
  res.set('Cache-Control', 'no-store'); res.json({ ok: true, ticket });
}));
app.post('/api/me/email/verify', auth, requireDb, rateLimit({ max: 10, windowMs: 3600000 }), wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  res.set('Cache-Control', 'no-store');
  const t = verifyToken(String(req.body?.ticket || ''), { purpose: 'email-bind' }), code = String(req.body?.code || '').trim();
  if (!t || t.sub !== req.auth.sub || !(t.x > Date.now()) || !/^\d{6}$/.test(code) || !safeEqual(t.h, emailBindHash(t.sub, t.email, code)))
    return res.status(400).json({ error: '驗證碼不正確或已過期。' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [t.email]);
    const me = (await client.query(`SELECT ${MERGE_USER_SEL} FROM users WHERE id=$1 FOR UPDATE`, [t.sub])).rows[0];
    if (!me) { await client.query('ROLLBACK'); return res.status(404).json({ error: '找不到帳號。' }); }
    if (me.email) { await client.query('ROLLBACK'); return res.status(409).json({ error: '這個帳號已有 Email。' }); }
    const owners = (await client.query(`SELECT ${MERGE_USER_SEL} FROM users WHERE lower(email)=$1 AND id<>$2 FOR UPDATE`, [t.email, t.sub])).rows;
    if (owners.length > 1) { await client.query('ROLLBACK'); return res.status(409).json({ error: '此信箱存在重複帳號，請洽櫃檯處理。' }); }
    let keep = me, merged = false;
    if (!owners.length) {
      await client.query('UPDATE users SET email=$2 WHERE id=$1', [me.id, t.email]);
      keep = { ...me, email: t.email };
    } else {
      // 信箱已是另一個會員（例如先前用 Google／Email 登入）：保留那個帳號，把目前帳號的 LINE、點數、訂位等併過去
      const owner = owners[0], blocker = memberMerge.mergeBlocker(owner, me);
      if (blocker) { await client.query('ROLLBACK'); return res.status(409).json({ error: blocker }); }
      for (const id of [owner.id, me.id].sort()) await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))', [id]);
      const snap = u => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, phone_e164: u.phone_e164, line_user_id: u.line_user_id, created_at: u.created_at });
      let out;
      try { out = await memberMerge.mergeMembers(client, owner, me); }
      catch (e) { await client.query('ROLLBACK'); if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
      await client.query(`INSERT INTO pos_member_merges(id,keep_id,drop_id,drop_snapshot,keep_before,moved,operator_id,operator_name,actor) VALUES($1,$2,$3,$4,$5,$6,NULL,'',$7)`,
        [uid('mm_'), owner.id, me.id, JSON.stringify(snap(me)), JSON.stringify(snap(owner)), JSON.stringify(out.moved), 'member-email-verify']);
      keep = { ...owner, ...out.profile, id: owner.id }; merged = true;
    }
    await client.query('COMMIT');
    res.json({ ok: true, email: t.email, merged, token: await memberSessionToken(keep) });
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
  finally { client.release(); }
}));

/* ---- 單一登入 SSO（sso.emoji.tw）----
   sso.emoji.tw 自己的 HttpOnly cookie（host-only，30 天）只記 {sub}，不直接當 API 憑證。
   各站沒有 token 時導到 /authorize?redirect=<自己的網址>：有 cookie 就重查 DB、核發一張該站用的 7 天 session token，以 #token= 帶回；
   prompt=none（靜默檢查）沒登入時帶 #sso=none 回去，否則轉 /login。各站登入鈕的 redirect 包成 SSO_BASE/callback?r=<原網址>，
   登入完成後 /callback 頁把 token 交給 POST /api/sso/session 種 cookie，再走 /authorize 回原站。登出走 /logout 清 cookie。
   POS 操作人員（四位數密碼）與 AI agent 金鑰不進 SSO。 */
const SSO_COOKIE = 'emoji_sso';
const cookieOf = (req, name) => { const v = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(name + '='))?.slice(name.length + 1); try { return v ? decodeURIComponent(v) : ''; } catch { return ''; } };
const ssoCookieOpts = () => ({ httpOnly: true, sameSite: 'lax', secure: SSO_BASE.startsWith('https://'), path: '/' });
const setSsoCookie = (res, sub) => res.cookie(SSO_COOKIE, signToken({ sub, role: 'invited' }, { purpose: 'sso' }), { ...ssoCookieOpts(), maxAge: SSO_TTL_MS });
async function ssoUser(req) {
  const st = verifyToken(cookieOf(req, SSO_COOKIE), { purpose: 'sso' });
  if (!st || typeof st.sub !== 'string' || !pool || !dbReady) return null;
  return (await q('SELECT id,name,email FROM users WHERE id=$1', [st.sub])).rows[0] || null;
}
const withHash = (u, kv) => u.split('#')[0] + '#' + kv;
// /authorize 只把 token 交給 https://*.emoji.tw（白名單裡的 localhost 開發來源不給）；本機開發（SSO_ORIGIN 為 http）不限
const ssoRedirect = u => { const r = safeRedirect(u); return r && (!SSO_BASE.startsWith('https://') || /^https:\/\/([a-z0-9-]+\.)*emoji\.tw(\/|$)/i.test(r)) ? r : null; };
app.get('/authorize', rateLimit({ max: 120 }), wrap(async (req, res) => {
  if (!isSsoHost(req)) return res.sendStatus(404);
  res.set('Cache-Control', 'no-store');
  if (!pool || !dbReady) return res.status(503).send('系統暫時無法使用，請稍後再試。');   // DB 未就緒時不可誤判成未登入而清掉 cookie
  const redirect = ssoRedirect(String(req.query.redirect || '')) || DEFAULT_MEMBER_URL;
  const u = await ssoUser(req);
  if (u) { setSsoCookie(res, u.id); return res.redirect(302, withHash(redirect, 'token=' + encodeURIComponent(await memberSessionToken(u)))); }
  if (cookieOf(req, SSO_COOKIE)) res.clearCookie(SSO_COOKIE, ssoCookieOpts());
  if (req.query.prompt === 'none') return res.redirect(302, withHash(redirect, 'sso=none'));
  res.redirect(302, '/login?redirect=' + encodeURIComponent(redirect) + (['en', 'ja'].includes(req.query.lang) ? '&lang=' + req.query.lang : ''));
}));
app.get('/logout', (req, res) => {
  if (!isSsoHost(req)) return res.sendStatus(404);
  res.set('Cache-Control', 'no-store');
  res.clearCookie(SSO_COOKIE, ssoCookieOpts());
  const redirect = ssoRedirect(String(req.query.redirect || ''));
  res.redirect(302, redirect ? withHash(redirect, 'sso=none') : '/login');
});
// 登入完成（/callback 頁）：把剛拿到的 session token 換成 SSO cookie。只收 sso.emoji.tw 同源請求（防 login CSRF）
app.post('/api/sso/session', rateLimit({ max: 30 }), requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!isSsoHost(req) || req.headers.origin !== SSO_BASE) return res.status(403).json({ error: '請從 sso.emoji.tw 登入。' });
  const p = verifyToken(String(req.body?.token || ''));
  if (!p || !p.sub || p.operator_staff_id) return res.status(401).json({ error: '登入已失效，請重新登入。' });
  const u = (await q('SELECT id FROM users WHERE id=$1', [p.sub])).rows[0];
  if (!u) return res.status(401).json({ error: '登入已失效，請重新登入。' });
  setSsoCookie(res, u.id); res.json({ ok: true });
}));
// sso.emoji.tw 帳號頁：目前這個瀏覽器以誰登入（只回顯示用的姓名與 Email）
app.get('/api/sso/me', requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!isSsoHost(req)) return res.status(404).json({ error: 'not found' });
  const u = await ssoUser(req);
  res.json(u ? { authenticated: true, user: { name: u.name || '', email: u.email || '' } } : { authenticated: false });
}));
/* ---- 言文字會員 OAuth（KK 11/16）：讓遊遊愛馬仕（hermes.twouring.com）把成員的言文字帳號綁成服務帳號 ----
   授權碼＋PKCE（S256）。GET /api/oauth/authorize 在 sso.emoji.tw：有 SSO cookie 就核發 10 分鐘的簽章授權碼導回登記的 redirect_uri，
   沒登入先走 /login 再回來。POST /api/oauth/token：authorization_code 換 7 天 session token（memberSessionToken，權限＝該會員）；
   refresh_token 就是那張 session token，refresh 時重查 DB 換新的（同 /api/auth/renew）。不新增資料表。 */
const OAUTH_CLIENTS = { 'twouring-hermes': ['https://hermes.twouring.com/portal-api/oauth/callback'] };
const OAUTH_USED = new Map();   // ponytail: 授權碼一次性記在記憶體（各 Cloud Run 執行個體各自記）；PKCE 已擋外人兌換
const oauthBack = (uri, kv) => uri + (uri.includes('?') ? '&' : '?') + new URLSearchParams(kv);
app.get('/api/oauth/authorize', rateLimit({ max: 60 }), wrap(async (req, res) => {
  if (!isSsoHost(req)) return res.status(404).json({ error: 'not found' });
  res.set('Cache-Control', 'no-store');
  const { client_id: client, redirect_uri: uri, state = '', code_challenge: cc, code_challenge_method: ccm, response_type: rt } = req.query;
  if (!OAUTH_CLIENTS[client]?.includes(uri)) return res.status(400).send('未登記的應用程式或導回網址。');
  if (rt !== 'code' || ccm !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(String(cc || ''))) return res.redirect(302, oauthBack(uri, { error: 'invalid_request', state }));
  if (!pool || !dbReady) return res.status(503).send('系統暫時無法使用，請稍後再試。');
  const u = await ssoUser(req);
  if (!u) return res.redirect(302, '/login?redirect=' + encodeURIComponent(SSO_BASE + req.originalUrl));
  const code = signToken({ p: 'oauth-code', sub: u.id, c: client, ru: uri, cc, n: crypto.randomBytes(12).toString('hex') }, { purpose: 'oauth' });
  res.redirect(302, oauthBack(uri, { code, state }));
}));
app.post('/api/oauth/token', express.urlencoded({ extended: false, limit: '16kb' }), rateLimit({ max: 60 }), requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const b = req.body || {}, bad = (error, s = 400) => res.status(s).json({ error });
  if (!OAUTH_CLIENTS[b.client_id]) return bad('invalid_client', 401);
  let sub;
  if (b.grant_type === 'authorization_code') {
    const c = verifyToken(String(b.code || ''), { purpose: 'oauth' });
    const challenge = crypto.createHash('sha256').update(String(b.code_verifier || '')).digest('base64url');
    if (!c || c.p !== 'oauth-code' || c.c !== b.client_id || c.ru !== b.redirect_uri || !safeEqual(challenge, c.cc) || OAUTH_USED.has(c.n)) return bad('invalid_grant');
    for (const [n, exp] of OAUTH_USED) if (exp < Date.now()) OAUTH_USED.delete(n);
    OAUTH_USED.set(c.n, c.exp); sub = c.sub;
  } else if (b.grant_type === 'refresh_token') {
    const p = verifyToken(String(b.refresh_token || ''));
    if (!p || p.operator_staff_id) return bad('invalid_grant');
    sub = p.sub;
  } else return bad('unsupported_grant_type');
  const u = (await q('SELECT id,name,email FROM users WHERE id=$1', [sub])).rows[0];
  if (!u) return bad('invalid_grant');
  const token = await memberSessionToken(u);
  res.json({ access_token: token, token_type: 'Bearer', expires_in: 7 * 86400, refresh_token: token, user: { name: u.name || '', email: u.email || '' } });
}));

/* ---- Google 登入（OAuth 2.0 授權碼流程；重用既有 signToken 與 users 表） ---- */
app.get('/auth/google', (req, res) => {
  if (!GOOGLE_CLIENT_ID) return res.status(503).send('Google 登入尚未開通（未設定 GOOGLE_CLIENT_ID）。');
  // 子網域（pos；admin 由官網服務代管時）：state cookie 與 Google callback 都在 OWN_BASE，先跳回去再發起，否則 callback 讀不到 cookie
  if ((isPosHost(req) || isKtvHost(req) || isAdminHost(req) || isAppHost(req) || isSsoHost(req)) && String(req.hostname || '').toLowerCase() !== OWN_HOST) return res.redirect(302, OWN_BASE + req.originalUrl);
  const redirect = safeRedirect(req.query.redirect) || DEFAULT_MEMBER_URL;
  // state：HMAC 簽章保護導回目標並帶 nonce（CSRF 防護），callback 端驗章與時效
  const state = signToken({ r: redirect, n: crypto.randomBytes(24).toString('hex') }, { purpose: 'oauth' });
  res.cookie('oauth_state', state, { httpOnly: true, sameSite: 'lax', secure: SITE_BASE.startsWith('https://'),
    path: '/auth/google', maxAge: 10 * 60 * 1000 });
  const p = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID, redirect_uri: GOOGLE_REDIRECT_URI,
    response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account',
  });
  res.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + p);
});

app.get('/auth/google/callback', wrap(async (req, res) => {
  if (!GOOGLE_CLIENT_ID) return res.status(503).send('Google 登入尚未開通。');
  const state = String(req.query.state || '');
  const st = verifyToken(state, { purpose: 'oauth' });
  const cookieState = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('oauth_state='))?.slice(12);
  res.clearCookie('oauth_state', { path: '/auth/google', httpOnly: true, sameSite: 'lax', secure: SITE_BASE.startsWith('https://') });
  if (!st || !st.r || !safeEqual(state, cookieState))
    return res.status(400).send('登入連結已失效，請重新登入。');
  const redirect = safeRedirect(st.r) || DEFAULT_MEMBER_URL;
  if (!req.query.code) return res.status(400).send('登入未完成。');
  // 以授權碼換 access_token（後端持 client_secret）
  const tok = await fetch('https://oauth2.googleapis.com/token', {
    signal: AbortSignal.timeout(10000),
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: String(req.query.code), client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET, redirect_uri: GOOGLE_REDIRECT_URI,
      grant_type: 'authorization_code',
    }),
  }).then(r => r.json()).catch(() => ({}));
  if (!tok.access_token) return res.status(400).send('Google 驗證失敗，請重試。');
  const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    signal: AbortSignal.timeout(10000),
    headers: { authorization: 'Bearer ' + tok.access_token },
  }).then(r => r.json()).catch(() => ({}));
  if (typeof info.email !== 'string' || info.email_verified !== true)
    return res.status(400).send('無法取得已驗證的 Google Email。');
  if (!pool || !dbReady) return res.status(503).send('資料庫尚未就緒，請稍後再試。');
  // upsert：以已驗證 email 為鍵（Google 保證 email_verified 時為本人所有）
  const email = String(info.email).toLowerCase();
  const accountClient=await pool.connect();let u;
  try{await accountClient.query('BEGIN');u=await accountByEmail(accountClient,email,info.name||info.email,true);await accountClient.query('COMMIT');}
  catch(e){await accountClient.query('ROLLBACK');if(e.code==='AMBIGUOUS_EMAIL')return res.status(409).send(e.message);throw e;}
  finally{accountClient.release();}
  // 管理權限：超管以 email 認定；其餘管理員讀 users.is_admin（由超管指派）
  const isSuper = email === SUPER_ADMIN_EMAIL;
  const isAdmin = isSuper || (await q(`SELECT is_admin FROM users WHERE id=$1`, [u.id])).rows[0]?.is_admin === true;
  const n = (await q(`SELECT COUNT(*)::int AS n FROM commitments WHERE user_id=$1`, [u.id])).rows[0].n;
  const role = isAdmin ? 'admin' : (n > 0 ? 'participant' : 'invited');
  const token = signToken({ role, sub: u.id, super: isSuper, name: u.name || info.name || '' });
  // token 以 URL fragment 帶回官網（不進伺服器存取記錄）；官網讀取後即從網址移除
  const sep = redirect.includes('#') ? '&' : '#';
  res.redirect(redirect + sep + 'token=' + encodeURIComponent(token));
}));

/* ---- LINE 官方帳號：服務層、LINE Login（會員綁定／訂位通知）、後台 API ---- */
const lineService = createLineService({
  q: (t, p) => q(t, p), uid, origin: () => SITE_BASE,
  yanBalance: async userId => yan.balance(await yanRowsFor({ query: (...a) => q(...a) }, userId)),
});
const lineDelivery = require('./lib/line-delivery').createLineDelivery({
  q:(t,p)=>q(t,p),origin:()=>SITE_BASE,
  buildTicket:async(serial,lang)=>EVENT_QR_SECRET ? eventWalletTicketBySerial(serial,lang) : null,
});
const LINE_REDIRECT_URI = OWN_BASE + '/auth/line/callback';
// Start account linking only with an authenticated member request; never accept a user id from a URL.
app.post('/api/me/line-link', auth, requireDb, wrap(async(req,res)=>{
  if(!req.auth.sub)return res.status(403).json({error:'請先登入會員。'});
  const lc=line.loginConfig();if(!lc)return res.status(503).json({error:'LINE 登入尚未開通。'});
  // App 在 app.emoji.tw 呼叫這支 API，cookie 會落在 app 網域，但 LINE 回跳到 www（LINE_REDIRECT_URI），讀不到就判定「連結已失效」。
  // 改成回傳 www 的 /auth/line/bind：先在 www 種 line_state 再轉 LINE，callback 才拿得到同網域 cookie。票券 5 分鐘內有效。
  const t=signToken({b:req.auth.sub},{purpose:'line-bind-start'});
  res.set('Cache-Control','no-store');
  res.json({url:OWN_BASE+'/auth/line/bind?t='+encodeURIComponent(t)});
}));
const LINE_BIND_TTL=10*60*1000;
app.get('/auth/line/bind',(req,res)=>{
  const lc=line.loginConfig();if(!lc)return res.status(503).send('LINE 登入尚未開通。');
  if(String(req.hostname||'').toLowerCase()!==OWN_HOST)return res.redirect(302,OWN_BASE+req.originalUrl);
  const t=verifyToken(String(req.query.t||''),{purpose:'line-bind-start'});
  if(!t||!t.b||Date.now()-t.iat>5*60*1000)return res.status(400).send('綁定連結已失效，請回 App 重新按「綁定 LINE」。');
  const nonce=crypto.randomBytes(16).toString('hex');
  const state=signToken({b:t.b,r:DEFAULT_MEMBER_URL,n:nonce},{purpose:'line-oauth'});
  res.cookie('line_state',state,{httpOnly:true,sameSite:'lax',secure:SITE_BASE.startsWith('https://'),path:'/auth/line',maxAge:LINE_BIND_TTL});
  res.set('Cache-Control','no-store');
  res.redirect(line.authorizeUrl(lc,{redirectUri:LINE_REDIRECT_URI,state,nonce}));
});
app.get('/api/line/qr/:token.png', requireDb, rateLimit({max:120,windowMs:60000}), wrap(async(req,res)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
  const ticket=verifyAccessToken(String(req.params.token||''),EVENT_QR_SECRET);
  if(!ticket||ticket.plan!=='event-ticket'||!Number.isInteger(ticket.version))return res.status(400).json({error:'票券無效或已過期。'});
  const valid=await q(`SELECT 1 FROM event_regs r JOIN events e ON e.id=r.event_id
    LEFT JOIN event_attendees a ON a.registration_id=r.id LEFT JOIN event_ticket_orders o ON o.id=a.order_id
    WHERE r.id=$1 AND r.event_id=$2 AND r.ticket_version=$3 AND r.status='registered' AND e.status NOT IN ('已取消','草稿') AND COALESCE(e.event_details->>'mode','offline')<>'online'
    AND (($4::text IS NULL AND r.quantity=1) OR a.id=$4) AND (a.order_id IS NULL OR o.status='registered') LIMIT 1`,
    [ticket.ent,ticket.event,ticket.version,ticket.attendee||null]);
  if(!valid.rowCount)return res.status(404).json({error:'找不到有效票券。'});
  res.type('png').send(line.qrPng(String(req.params.token)));
}));
app.get('/api/auth/methods', (_req, res) => { res.set('Cache-Control', 'no-store'); res.json({ line: !!line.loginConfig() }); });
app.get('/auth/line', (req, res) => {
  const lc = line.loginConfig();
  if (!lc) return res.status(503).send('LINE 登入尚未開通。');
  if ((isPosHost(req) || isKtvHost(req) || isAdminHost(req) || isAppHost(req) || isSsoHost(req)) && String(req.hostname || '').toLowerCase() !== OWN_HOST) return res.redirect(302, OWN_BASE + req.originalUrl);
  const resvTok = String(req.query.resv || '');
  if (resvTok && !verifyToken(resvTok, { purpose: 'line-resv' })) return res.status(400).send('連結已失效，請重新訂位。');
  const redirect = safeRedirect(req.query.redirect) || DEFAULT_MEMBER_URL;
  const nonce = crypto.randomBytes(16).toString('hex');
  const handoff = authHandoff.valid(String(req.query.handoff || '')) ? String(req.query.handoff) : undefined;   // 主畫面 App 發起（public/line-handoff.js）
  const state = signToken({ r: redirect, n: nonce, v: resvTok, ...(handoff ? { h: handoff } : {}) }, { purpose: 'line-oauth' });
  res.cookie('line_state', state, { httpOnly: true, sameSite: 'lax', secure: SITE_BASE.startsWith('https://'), path: '/auth/line', maxAge: 10 * 60 * 1000 });
  res.redirect(line.authorizeUrl(lc, { redirectUri: LINE_REDIRECT_URI, state, nonce }));
});
app.get('/auth/line/callback', wrap(async (req, res) => {
  const lc = line.loginConfig();
  if (!lc) return res.status(503).send('LINE 登入尚未開通。');
  const state = String(req.query.state || '');
  const st = verifyToken(state, { purpose: 'line-oauth' });
  const cookieState = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('line_state='))?.slice(11);
  res.clearCookie('line_state', { path: '/auth/line', httpOnly: true, sameSite: 'lax', secure: SITE_BASE.startsWith('https://') });
  // 手機上 LINE 會改用 LINE App 授權，回跳時常落在另一個瀏覽器（LINE 內建瀏覽器、主畫面 App 與 Safari 不共用 cookie），
  // 拿不到 line_state。單純登入（非綁定既有帳號、非訂位綁定）在 10 分鐘內仍放行：state 有 HMAC 簽章，nonce 由 LINE id_token 驗證。
  const crossBrowser = !cookieState && st && !st.b && !st.v && Date.now() - st.iat <= 10 * 60 * 1000;
  // 綁定既有帳號回跳到另一個瀏覽器：不直接綁（避免被別人的綁定連結把自己的 LINE 掛到對方帳號），改顯示確認頁讓本人核對帳號
  const bindConfirm = !cookieState && st && st.b && !st.v && Date.now() - st.iat <= LINE_BIND_TTL;
  if (st && st.b && !bindConfirm && !safeEqual(state, cookieState)) return res.status(400).send('綁定連結已失效，請回 App 重新按「綁定 LINE」。');
  if (!st || !st.r || !(crossBrowser || bindConfirm || safeEqual(state, cookieState))) return res.status(400).send('登入連結已失效，請重新登入。');
  if (!req.query.code) return res.status(400).send('登入未完成。');
  const prof = await line.exchangeCode(lc, { code: String(req.query.code), redirectUri: LINE_REDIRECT_URI, nonce: st.n });
  if (!prof) return res.status(400).send('LINE 驗證失敗，請重試。');
  if (!pool || !dbReady) return res.status(503).send('資料庫尚未就緒，請稍後再試。');
  if (bindConfirm) {
    const who = (await q('SELECT id,name,email FROM users WHERE id=$1', [st.b])).rows[0];
    if (!who) return res.status(400).send('找不到要綁定的會員帳號，請回 App 重新操作。');
    const ticket = signToken({ b: st.b, l: prof.sub }, { purpose: 'line-bind-confirm' });
    return res.set('Cache-Control', 'no-store').type('html').send(lineBindConfirmPage(who, ticket));
  }
  const accountClient = await pool.connect(); let u;
  try {
    if(st.b){
      await lineService.bindUser(st.b,prof.sub);
      u=(await q('SELECT id,name,email FROM users WHERE id=$1',[st.b])).rows[0];
    } else u = await lineService.resolveLoginUser(prof, async (email, name) => {
      await accountClient.query('BEGIN');
      try { const a = await accountByEmail(accountClient, email, name, true); await accountClient.query('COMMIT'); return a; }
      catch (e) { await accountClient.query('ROLLBACK'); throw e; }
    });
  } catch (e) { if (e.code === 'AMBIGUOUS_EMAIL' || e.status===409) return res.status(409).send('帳號綁定衝突，請聯絡店家處理。'); throw e; }
  finally { accountClient.release(); }
  await lineService.quiet('綁定後活動票券',()=>lineDelivery.enqueueTickets(u.id));
  // 訂位完成頁帶來的綁定：把這個 LINE 掛到那筆訂位，並馬上推確認卡
  const rv = st.v ? verifyToken(st.v, { purpose: 'line-resv' }) : null;
  if (rv?.resv) {
    const linked=await lineService.quiet('訂位綁定',()=>lineService.linkReservation(String(rv.resv), prof.sub));
    if(!linked)return res.status(409).send('此訂位無法綁定，請聯絡店家。');
    return res.redirect(302, `${SITE_BASE}/line-linked.html`);
  }
  const isSuper = u.email && String(u.email).toLowerCase() === SUPER_ADMIN_EMAIL;
  const isAdmin = isSuper || (await q('SELECT is_admin FROM users WHERE id=$1', [u.id])).rows[0]?.is_admin === true;
  const n = (await q('SELECT COUNT(*)::int AS n FROM commitments WHERE user_id=$1', [u.id])).rows[0].n;
  const token = signToken({ role: isAdmin ? 'admin' : (n > 0 ? 'participant' : 'invited'), sub: u.id, super: isSuper, name: u.name || prof.name || '' });
  const redirect = safeRedirect(st.r) || DEFAULT_MEMBER_URL;
  // 主畫面 App 按 LINE 登入、回跳落在 Safari（沒有 line_state cookie）：token 暫存給 App 取回，Safari 頁請使用者核對號碼後確認
  if (crossBrowser && authHandoff.valid(st.h)) {
    const c = await withHandoffs(m => authHandoff.put(m, st.h, encSecret(token), Date.now()));
    if (c) return res.set('Cache-Control', 'no-store').type('html').send(handoffPage(st.h, c, redirect + (redirect.includes('#') ? '&' : '#') + 'token=' + encodeURIComponent(token)));
  }
  res.redirect(redirect + (redirect.includes('#') ? '&' : '#') + 'token=' + encodeURIComponent(token));
}));
/* ---- LINE 登入帶回主畫面 App（lib/auth-handoff.js）：暫存在 site_content.auth_handoffs（不公開），10 分鐘、只能取一次 ---- */
async function withHandoffs(fn){
  const client=await pool.connect();
  try{await client.query('BEGIN');
    await client.query(`INSERT INTO site_content(key,value) VALUES('auth_handoffs','{}') ON CONFLICT(key) DO NOTHING`);
    let m={};try{m=JSON.parse((await client.query(`SELECT value FROM site_content WHERE key='auth_handoffs' FOR UPDATE`)).rows[0]?.value||'{}')||{};}catch{m={};}
    authHandoff.prune(m,Date.now());const out=fn(m);
    await client.query(`UPDATE site_content SET value=$1,updated_at=now() WHERE key='auth_handoffs'`,[JSON.stringify(m)]);
    await client.query('COMMIT');return out;
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
const maskEmail=e=>{const m=String(e||'').match(/^(.)(.*)(@.+)$/);return m?m[1]+'***'+m[3]:'';};
function lineBindConfirmPage(who,ticket){
  const e=s=>String(s).replace(/[&<>"]/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[x]));
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>綁定 LINE</title>
<style>body{font:1rem/1.6 system-ui,-apple-system,"PingFang TC",sans-serif;background:#FBFAF6;color:#1B1A17;margin:0;padding:32px 20px;text-align:center}main{max-width:420px;margin:auto}.acct{border:1px solid #E4E0D6;border-radius:16px;background:#fff;padding:16px;margin:16px 0}.acct b{display:block;font-size:1.2rem}button{font:inherit;font-weight:700;width:100%;min-height:52px;border:0;border-radius:12px;background:#1B1A17;color:#FBFAF6}.muted{color:#5A5448}#ok{display:none}</style></head><body><main>
<h1>綁定 LINE</h1><div id="ask"><p>要把這個 LINE 綁定到下面的言文字會員帳號嗎？</p><div class="acct"><b>${e(who.name||'會員')}</b><span class="muted">${e(maskEmail(who.email))}</span></div><button type="button" id="go">確認綁定</button><p class="muted">不是你的帳號就關掉這一頁，不會綁定。</p></div>
<div id="ok"><p style="font-size:3rem;margin:0">✓</p><p>已綁定 LINE，活動票券與訂位提醒會傳到 LINE。</p><p><a href="${e(DEFAULT_MEMBER_URL)}">回言文字 App</a></p></div></main>
<script>document.getElementById('go').onclick=function(){var b=this;b.disabled=true;fetch('/auth/line/bind/confirm',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({t:${JSON.stringify(ticket)}})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'綁定失敗');});}).then(function(){document.getElementById('ask').style.display='none';document.getElementById('ok').style.display='block';}).catch(function(x){alert(x.message);b.disabled=false;});};</script></body></html>`;
}
app.post('/auth/line/bind/confirm',rateLimit({max:20}),requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const t=verifyToken(String(req.body?.t||''),{purpose:'line-bind-confirm'});
  if(!t||!t.b||!t.l||Date.now()-t.iat>LINE_BIND_TTL)return res.status(400).json({error:'綁定已逾時，請回 App 重新按「綁定 LINE」。'});
  try{await lineService.bindUser(t.b,t.l);}catch(e){if(e.status===409)return res.status(409).json({error:e.message});throw e;}
  await lineService.quiet('綁定後活動票券',()=>lineDelivery.enqueueTickets(t.b));
  res.json({ok:true});
}));
function handoffPage(h,c,here){
  const e=s=>String(s).replace(/[&<>"]/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[x]));
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>LINE 登入</title>
<style>body{font:1rem/1.6 system-ui,-apple-system,"PingFang TC",sans-serif;background:#FBFAF6;color:#1B1A17;margin:0;padding:32px 20px;text-align:center}main{max-width:420px;margin:auto}.code{font-size:3rem;font-weight:700;letter-spacing:.2em;margin:8px 0}button{font:inherit;font-weight:700;width:100%;min-height:52px;border:0;border-radius:12px;background:#FFDE34;color:#1B1A17;margin-top:16px}a{color:#1B1A17}.muted{color:#6b665c}#ok{display:none}</style></head><body><main>
<h1>LINE 登入成功</h1><div id="ask"><p>請確認言文字 App 畫面上的號碼與這裡相同：</p><p class="code">${e(authHandoff.code(h))}</p><button type="button" id="go">號碼相同，登入 App</button><p class="muted">Confirm the number matches the one shown in the emoji app.</p></div>
<div id="ok"><p class="code">✓</p><p>已完成，請切回<b>言文字 App</b>（主畫面圖示）。</p><p class="muted">Done. Please switch back to the emoji app.</p></div>
<p class="muted"><a href="${e(here)}">改在這個瀏覽器繼續</a></p></main>
<script>document.getElementById('go').onclick=function(){var b=this;b.disabled=true;fetch('/api/auth/handoff/confirm',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({h:${JSON.stringify(h)},c:${JSON.stringify(c)}})}).then(function(r){if(!r.ok)throw 0;document.getElementById('ask').style.display='none';document.getElementById('ok').style.display='block';}).catch(function(){b.disabled=false;alert('已逾時，請回 App 重新登入。');});};</script></body></html>`;
}
app.post('/api/auth/handoff/confirm',rateLimit({max:20}),requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const ok=await withHandoffs(m=>authHandoff.confirm(m,String(req.body?.h||''),String(req.body?.c||''),Date.now()));
  ok?res.json({ok:true}):res.status(400).json({error:'登入已逾時，請回 App 重新登入。'});
}));
app.post('/api/auth/handoff',rateLimit({max:40}),requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const h=String(req.body?.h||'');if(!authHandoff.valid(h))return res.status(400).json({error:'參數錯誤。'});
  const enc=await withHandoffs(m=>authHandoff.take(m,h,Date.now()));
  const token=enc?decPII(enc):null;res.json(token&&token!=='***'?{token}:{pending:true});
}));
app.get('/api/admin/line/status', auth, adminOnly, superOnly, requireDb, wrap(async (_req, res) => res.json(await lineService.status())));
app.post('/api/admin/line/broadcast', auth, adminOnly, superOnly, requireDb, rateLimit({ max: 10, windowMs: 3600000 }), wrap(async (req, res) => {
  try { res.json({ ok: true, ...(await lineService.broadcast(req.body, { preview: req.body?.preview === true })) }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
}));
app.post('/api/admin/line/webhook', auth, adminOnly, superOnly, requireDb, wrap(async (_req, res) => {
  try { res.json({ ok: true, ...(await lineService.registerWebhook()) }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
}));
app.post('/api/admin/line/richmenu', auth, adminOnly, superOnly, requireDb, rateLimit({ max: 5, windowMs: 3600000 }), wrap(async (_req, res) => {
  try { res.json({ ok: true, rich_menu_id: await lineService.publishRichMenu({ port: PORT }) }); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
}));

async function googleMeetAccessToken(userId){
 const row=(await q("SELECT access_token,refresh_token,expires_at FROM event_meeting_connections WHERE user_id=$1 AND provider='google-meet'",[userId])).rows[0];
 if(!row)throw Object.assign(Error('請先連接 Google Meet。'),{status:409});
 const access=decPII(row.access_token);if(access!=='***'&&+new Date(row.expires_at)>Date.now()+60000)return access;
 const refresh=decPII(row.refresh_token);if(!refresh||refresh==='***')throw Object.assign(Error('Google Meet 授權已失效，請重新連接。'),{status:409});
 const response=await fetch('https://oauth2.googleapis.com/token',{signal:AbortSignal.timeout(10000),method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:GOOGLE_MEET_CLIENT_ID,client_secret:GOOGLE_MEET_CLIENT_SECRET,refresh_token:refresh,grant_type:'refresh_token'})});
 const token=await response.json().catch(()=>({}));if(!response.ok||!token.access_token)throw Object.assign(Error('Google Meet 授權更新失敗，請重新連接。'),{status:502});
 await q("UPDATE event_meeting_connections SET access_token=$3,expires_at=now()+($4::int*interval '1 second'),updated_at=now() WHERE user_id=$1 AND provider=$2",[userId,'google-meet',encSecret(token.access_token),Number(token.expires_in)||3600]);return token.access_token;
}
async function zoomAccessToken(userId){
 const row=(await q("SELECT access_token,refresh_token,expires_at FROM event_meeting_connections WHERE user_id=$1 AND provider='zoom'",[userId])).rows[0];if(!row)throw Object.assign(Error('請先連接 Zoom。'),{status:409});
 const access=decPII(row.access_token);if(access!=='***'&&+new Date(row.expires_at)>Date.now()+60000)return access;
 const refresh=decPII(row.refresh_token);if(!refresh||refresh==='***')throw Object.assign(Error('Zoom 授權已失效，請重新連接。'),{status:409});
 const response=await fetch('https://zoom.us/oauth/token',{signal:AbortSignal.timeout(10000),method:'POST',headers:{authorization:'Basic '+Buffer.from(ZOOM_CLIENT_ID+':'+ZOOM_CLIENT_SECRET).toString('base64'),'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({refresh_token:refresh,grant_type:'refresh_token'})});
 const token=await response.json().catch(()=>({}));if(!response.ok||!token.access_token)throw Object.assign(Error('Zoom 授權更新失敗，請重新連接。'),{status:502});
 await q("UPDATE event_meeting_connections SET access_token=$3,refresh_token=$4,expires_at=now()+($5::int*interval '1 second'),updated_at=now() WHERE user_id=$1 AND provider=$2",[userId,'zoom',encSecret(token.access_token),encSecret(token.refresh_token||refresh),Number(token.expires_in)||3600]);return token.access_token;
}

// Meet／Zoom 授權完成後回到發起處：主辦人（舊 /organizer 或 App /host）回 App 主辦頁，管理員回後台
const meetingReturnUrl = st => [`/organizer/events/${encodeURIComponent(st.e)}`, `${APP_BASE}/host/${encodeURIComponent(st.e)}`].includes(st.r) ? `${APP_BASE}/host/${encodeURIComponent(st.e)}` : `/admin/events/${encodeURIComponent(st.e)}`;
app.get('/integrations/google-meet/callback',wrap(async(req,res)=>{
 const state=String(req.query.state||''),st=verifyToken(state,{purpose:'oauth'}),cookie=(req.headers.cookie||'').split(';').map(value=>value.trim()).find(value=>value.startsWith('meeting_oauth_state='))?.slice(20);
 res.clearCookie('meeting_oauth_state',{path:'/integrations',httpOnly:true,sameSite:'lax',secure:SITE_BASE.startsWith('https://')});
 if(!st||st.p!=='google-meet'||!st.sub||!st.e||!safeEqual(state,cookie))return res.status(400).send('Google Meet 連接已失效，請重新操作。');
 if(!req.query.code)return res.status(400).send('Google Meet 連接未完成。');if(!GOOGLE_MEET_CLIENT_ID||!GOOGLE_MEET_CLIENT_SECRET||!pool||!dbReady)return res.status(503).send('Google Meet 整合尚未設定。');
 const response=await fetch('https://oauth2.googleapis.com/token',{signal:AbortSignal.timeout(10000),method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:String(req.query.code),client_id:GOOGLE_MEET_CLIENT_ID,client_secret:GOOGLE_MEET_CLIENT_SECRET,redirect_uri:GOOGLE_MEET_REDIRECT_URI,grant_type:'authorization_code'})});
 const token=await response.json().catch(()=>({}));if(!response.ok||!token.access_token||!token.refresh_token)return res.status(400).send('Google Meet 授權失敗，請重新連接並允許離線存取。');
 await q(`INSERT INTO event_meeting_connections(user_id,provider,access_token,refresh_token,expires_at) VALUES($1,'google-meet',$2,$3,now()+($4::int*interval '1 second'))
  ON CONFLICT(user_id,provider) DO UPDATE SET access_token=$2,refresh_token=$3,expires_at=EXCLUDED.expires_at,updated_at=now()`,[st.sub,encSecret(token.access_token),encSecret(token.refresh_token),Number(token.expires_in)||3600]);
 res.redirect(meetingReturnUrl(st)+'?task=details&meeting=connected');
}));
app.get('/integrations/zoom/callback',wrap(async(req,res)=>{
 const state=String(req.query.state||''),st=verifyToken(state,{purpose:'oauth'}),cookie=(req.headers.cookie||'').split(';').map(value=>value.trim()).find(value=>value.startsWith('meeting_oauth_state='))?.slice(20);
 res.clearCookie('meeting_oauth_state',{path:'/integrations',httpOnly:true,sameSite:'lax',secure:SITE_BASE.startsWith('https://')});
 if(!st||st.p!=='zoom'||!st.sub||!st.e||!safeEqual(state,cookie))return res.status(400).send('Zoom 連接已失效，請重新操作。');
 if(!req.query.code)return res.status(400).send('Zoom 連接未完成。');if(!ZOOM_CLIENT_ID||!ZOOM_CLIENT_SECRET||!pool||!dbReady)return res.status(503).send('Zoom 整合尚未設定。');
 const response=await fetch('https://zoom.us/oauth/token',{signal:AbortSignal.timeout(10000),method:'POST',headers:{authorization:'Basic '+Buffer.from(ZOOM_CLIENT_ID+':'+ZOOM_CLIENT_SECRET).toString('base64'),'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:String(req.query.code),redirect_uri:ZOOM_REDIRECT_URI,grant_type:'authorization_code'})});
 const token=await response.json().catch(()=>({}));if(!response.ok||!token.access_token||!token.refresh_token)return res.status(400).send('Zoom 授權失敗，請重新連接。');
 await q(`INSERT INTO event_meeting_connections(user_id,provider,access_token,refresh_token,expires_at) VALUES($1,'zoom',$2,$3,now()+($4::int*interval '1 second'))
  ON CONFLICT(user_id,provider) DO UPDATE SET access_token=$2,refresh_token=$3,expires_at=EXCLUDED.expires_at,updated_at=now()`,[st.sub,encSecret(token.access_token),encSecret(token.refresh_token),Number(token.expires_in)||3600]);
 res.redirect(meetingReturnUrl(st)+'?task=details&meeting=connected');
}));

// 網站內容（首頁公告等）：讀成 { key: value } 物件
async function readContent() {
  const rows = (await q(`SELECT key, value FROM site_content WHERE key = ANY($1::text[])`, [PUBLIC_CONTENT_KEYS.filter(k => k !== menuBrands.LEGACY_KEY)])).rows;
  const content = Object.fromEntries(rows.map(r => [r.key, r.value]));
  const menu = await menuJson();   // 各品牌菜單合併（KK 11/11 菜單分開）
  if (menu) content.menu = menu;
  return content;
}

app.get('/api/state', auth, requireDb, wrap(async (req, res) => {
  const raised = Number((await q(`SELECT COALESCE(SUM(amount),0)::bigint AS s FROM commitments WHERE payment_status='已付款'`)).rows[0].s);
  const bond = { target_amount: TARGET, raised };
  const updates = numify((await q(`SELECT ${SEL_UPD} FROM updates ORDER BY published_at DESC`)).rows);

  // 會員 App（?view=member）：管理員也拿會員資料，不拿後台總表；活動管理走 App /host
  const memberView = req.query.view === 'member' && !req.auth.operator_staff_id;
  if (!memberView && req.auth.role === 'admin' && req.auth.brands && !req.auth.brands.includes('SPACE')) {
    // 餐飲子帳號：只需菜單內容，不帶會員、金流、活動資料。操作人員（PIN 登入）沒有 users 列，身分直接用 token 裡的姓名
    const me = req.auth.operator_staff_id ? { id: req.auth.sub, name: req.auth.name || '', email: '', is_admin: true, operator: true }
      : pubUser((await q(`SELECT ${SEL_USER} FROM users WHERE id=$1`, [req.auth.sub])).rows[0]);
    return res.json({ role: 'admin', super: false, brands: req.auth.brands, me, bond, users: [], commitments: [], entitlements: [], events: [], content: await readContent(), updates: [], invoice: { provider: 'ezpay', configured: ezpayInvoice.configured() }, payment_methods: await paymentMethodsList() });
  }
  if (!memberView && req.auth.role === 'admin') {
    const users = (await q(`SELECT ${SEL_USER} FROM users ORDER BY created_at`)).rows.map(pubUser);
    const commitments = numify((await q(`SELECT ${SEL_C} FROM commitments ORDER BY created_at`)).rows);
    const now = new Date();
    const entitlements = await persistLazyActivations((await q(`SELECT ${SEL_ENT} FROM entitlements`)).rows.map(rowToEnt), now);
    const byUser = new Map();
    for (const entitlement of entitlements) {
      if (!byUser.has(entitlement.user_id)) byUser.set(entitlement.user_id, []);
      byUser.get(entitlement.user_id).push(entitlement);
    }
    const yanByUser = new Map();
    for (const r of (await q('SELECT user_id,kind,delta,ref_id,expires_at,created_at FROM yan_ledger')).rows) {
      if (!yanByUser.has(r.user_id)) yanByUser.set(r.user_id, []);
      yanByUser.get(r.user_id).push(r);
    }
    for (const u of users) {
      const access = deriveMemberAccess(byUser.get(u.id) || [], now);
      u.access_active = access.active;
      u.access_summary = accessSummary(access);
      u.yan_balance = yan.balance(yanByUser.get(u.id) || [], now);
    }
    // 活動 + 每場報名人數（後台總覽用）
    const events = (await q(
      `SELECT ${SEL_EVENT},
         (SELECT COALESCE(SUM(r.quantity),0)::int FROM event_regs r WHERE r.event_id=e.id AND r.status='registered') AS reg_count,
         (SELECT COALESCE(SUM(CASE WHEN r.quantity>1 THEN (SELECT COUNT(*) FROM event_attendees a WHERE a.registration_id=r.id AND a.checked_in_at IS NOT NULL) ELSE (r.checked_in_at IS NOT NULL)::int END),0)::int FROM event_regs r WHERE r.event_id=e.id AND r.status='registered') AS checkin_count
       FROM events e ORDER BY starts_at DESC NULLS LAST, created_at DESC`)).rows;
    const content = await readContent();
    const me = users.find(u => u.id === req.auth.sub) || null;  // 管理員自己：供會員頁顯示姓名
    const self = {};
    if (me) {
      self.access = deriveMemberAccess(byUser.get(me.id) || [], now);
    }
    const outreachIds = new Set((await q(`SELECT id FROM users WHERE outreach_access=true`)).rows.map(r => r.id));
    for (const u of users) u.outreach_access = outreachIds.has(u.id);
    return res.json({ role: 'admin', super: req.auth.super === true, brands: req.auth.brands, outreach: !req.auth.brands && (req.auth.super === true || req.auth.outreach_access === true), me, bond, users, commitments: req.auth.brands ? [] : commitments, entitlements, events, content, updates, invoice: { provider: 'ezpay', configured: ezpayInvoice.configured() }, payment_methods: await paymentMethodsList(), ...self });
  }
  const me = pubUser((await q(`SELECT ${SEL_USER} FROM users WHERE id=$1`, [req.auth.sub])).rows[0]);
  if (!me) return res.status(401).json({ error: '帳號不存在，請重新登入。' });
  const commitments = numify((await q(`SELECT ${SEL_C} FROM commitments WHERE user_id=$1 ORDER BY created_at`, [me.id])).rows);
  const access = await memberAccessFor(me.id);
  const lang = ['en', 'ja'].includes(String(req.query.lang || '')) ? String(req.query.lang) : 'zh';
  // 會員 App：報名中的活動 + 我是否已報名（活動標題依 ?lang= 回對應語系）
  await autoEndEvents.maybe();
  const events = (await q(
    `SELECT ${SEL_EVENT},
       (SELECT COALESCE(SUM(r.quantity),0)::int FROM event_regs r WHERE r.event_id=e.id AND r.status='registered') AS reg_count,
       mine.id AS registration_id, mine.status AS registration_status,
       mine.checked_in_at, mine.amount_paid,
       (mine.status='registered') AS registered
     FROM events e
     LEFT JOIN event_regs mine ON mine.event_id=e.id AND mine.user_id=$1
     WHERE (e.status IN ('預告','報名中') OR (mine.status='registered' AND e.status NOT IN ('草稿','已取消'))) AND (e.visibility='public' OR mine.id IS NOT NULL OR (e.visibility='members' AND $2))
     ORDER BY e.starts_at ASC NULLS LAST`, [me.id, access.active])).rows;
  res.json({
    role: commitments.length ? 'participant' : 'invited',
    organizer: req.auth.role === 'organizer' || (req.auth.role === 'admin' && !req.auth.brands),
    me, bond, users: [me], commitments, events:events.map(e=>publicEventCopy(localizeEvent(e,lang))), updates:updates.map(publicEventCopy),
    badges: await partnerBadgesFor(me.id),
    access: {
      active: access.active,
      entitlements: access.entitlements,
      pending: access.pending,
      activeEntitlements: access.activeEntitlements,
    },
  });
}));

/* 進出一律用會員卡 QR（KK 11/17：移除另一張「進出 QR」）：會員卡 token＝plan:'yan-card'，以 ACCESS_QR_SECRET（沒設則 SECRET）簽，120 秒有效。
   門禁與 POS 掃碼都只認這張；有沒有權益由伺服器查會籍決定。 */
const CARD_SECRET = () => process.env.ACCESS_QR_SECRET || SECRET;
function memberCardOf(token) {
  const p = verifyAccessToken(String(token || '').trim().slice(0, 4096), CARD_SECRET());
  return p && p.plan === 'yan-card' && p.sub ? p : null;
}
app.post('/api/access/verify', wrap(async (req, res) => {
  const p = memberCardOf(req.body && req.body.token);
  if (!p) return res.status(401).json({ ok: false, error: '無效或過期的會員卡 QR。' });
  res.json({ ok: true, claims: p });
}));

app.post('/api/access/scan', doorAuth, requireDb, wrap(async (req, res) => {
  const p = memberCardOf(req.body && req.body.token);
  if (!p) return res.status(401).json({ ok: false, error: '無效或過期的會員卡 QR。' });
  const now = new Date();
  const ent = pickEntitlementForQr(await persistLazyActivations(await loadEntitlements(p.sub), now), now);
  if (!ent) return res.status(403).json({ ok: false, error: '沒有有效方案，無法開門。' });
  // 冪等：同一 token_iat + entitlement 只記一次
  const ins = await q(
    `INSERT INTO access_scans (id,entitlement_id,user_id,token_iat,scanned_at)
     VALUES ($1,$2,$3,$4,now())
     ON CONFLICT (entitlement_id, token_iat) DO NOTHING
     RETURNING id`,
    [uid('as_'), ent.id, ent.user_id, p.iat]
  );
  let activated = false;
  if (!ent.activated_at && ent.plan !== 'founding') {
    const booked = ASSIGNED_PLANS.includes(ent.plan) && ent.starts_at && ent.ends_at;   // 預約時段不覆寫
    const upd = await q(
      `UPDATE entitlements SET activated_at=$2, starts_at=$3, ends_at=$4
       WHERE id=$1 AND activated_at IS NULL
       RETURNING ${SEL_ENT}`,
      [ent.id, now, booked ? ent.starts_at : now, booked ? ent.ends_at : endsAtAfterActivation(ent.plan, now)]
    );
    activated = !!upd.rows[0];
  }
  res.json({ ok: true, door: 'open', activated, duplicate: !ins.rows[0], access: await memberAccessFor(ent.user_id, now) });
}));

// Same editorial templates, sale windows and public menu used by the brand hosts.
app.get('/api/brand-catalog', (req, res) => {
  res.set('Cache-Control', 'no-store').json(brands.catalog(req.query.lang));
});
app.get('/api/brand-menu', wrap(async (req, res) => {
  const { venue, lang } = req.query;
  if (!['CAFE', 'BAR'].includes(venue)) return res.sendStatus(400);
  const snapshot = await publicSnapshot();
  if (!snapshot) return res.sendStatus(503);
  res.set('Cache-Control', 'no-store').json({ html: publicRender.brandMenu(snapshot, venue, lang) });
}));

// 公開唯讀：進度、專案更新、報名中活動、首頁公告（無 PII，供未登入者瀏覽）
app.get('/api/public', requireDb, wrap(async (req, res) => {
  const raised = Number((await q(`SELECT COALESCE(SUM(amount),0)::bigint AS s FROM commitments WHERE payment_status='已付款'`)).rows[0].s);
  const updates = numify((await q(`SELECT ${SEL_UPD} FROM updates ORDER BY published_at DESC`)).rows);
  const events = (await q(
    `SELECT ${SEL_EVENT},
       (SELECT COALESCE(SUM(r.quantity),0)::int FROM event_regs r WHERE r.event_id=e.id AND r.status='registered') AS reg_count
     FROM events e WHERE status IN ('預告','報名中') AND visibility='public' ORDER BY starts_at ASC NULLS LAST`)).rows;
  const content = await readContent();
  res.json({ raised, updates: updates.map(publicEventCopy), events: events.map(publicEventCopy), content: publicContent(content), material_off: await materialOffNames() });
}));

app.post('/api/commitments', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '後台無法以參與者身分送出。' });
  const b = req.body || {};
  const amount = Number(b.amount || 0);
  const term = Number(b.term || 0);
  if (amount !== PRICE) return res.status(400).json({ error: '創始會費為固定 NT$35,000。' });
  if (!(term >= MIN_TERM && term <= MAX_TERM)) return res.status(400).json({ error: '會籍期間為固定 18 個月。' });
  if (!b.name || !b.email || !b.phone)
    return res.status(400).json({ error: '請填寫姓名、電話與 Email。' });
  if (typeof b.name !== 'string' || typeof b.email !== 'string' || typeof b.phone !== 'string' ||
      b.name.length > 200 || b.phone.length > 80 || b.email.length > 320)
    return res.status(400).json({ error: '姓名、電話與 Email 格式不正確。' });
  if (b.email.trim().toLowerCase() !== String(req.auth.email || '').toLowerCase())
    return res.status(400).json({ error: '請使用目前 Google 登入帳號的 Email，登入信箱不能由表單變更。' });

  // 名額上限：限量 100 名、售罄不補
  const agg = (await q(`SELECT COALESCE(SUM(amount),0)::bigint AS s, COUNT(DISTINCT user_id)::int AS p FROM commitments`)).rows[0];
  const isExisting = (await q(`SELECT 1 FROM commitments WHERE user_id=$1 LIMIT 1`, [req.auth.sub])).rowCount > 0;
  if (!isExisting && agg.p >= MAX_PARTICIPANTS)
    return res.status(400).json({ error: '創始名額已滿（限量 100 名，售罄不補），請與發起方聯繫。' });
  if (Number(agg.s) + amount > TARGET)
    return res.status(400).json({ error: '創始名額已售罄，請與發起方聯繫。' });

  await q(`UPDATE users SET name=$2,phone=$3,status='已參與' WHERE id=$1`,
    [req.auth.sub, b.name.trim(), b.phone.trim()]);

  const seq = (await q(`SELECT COUNT(*)::int AS n FROM commitments`)).rows[0].n + 1;
  const id = uid('c_');
  // 會籍起訖：以正式開幕日起算 18 個月；開幕延後時改 MEMBERSHIP_START 環境變數即可
  const start = MEMBERSHIP_START;
  const maturity = addMonthsISO(start, term);
  await q(
    `INSERT INTO commitments
       (id,user_id,amount,interest_rate,term_years,start_date,maturity_date,contract_status,payment_status,membership_status,cert_no,created_at)
     VALUES ($1,$2,$3,0,$4,$5,$6,'已簽','未付款',$7,$8,now())`,
    [id, req.auth.sub, amount, term, start, maturity, b.agree_member ? '待啟用' : '未啟用', certNo(seq)]);

  const row = numify((await q(`SELECT ${SEL_C} FROM commitments WHERE id=$1`, [id])).rows)[0];
  res.json({ commitment: row });
}));

/* ---- 合作夥伴與徽章 ---- */
const PARTNER_FIELDS = `id,name,slug,url,logo_url,description,emails,visible,sort,to_char(created_at AT TIME ZONE 'Asia/Taipei','YYYY/MM/DD') AS created_at`;
async function loadPartners(onlyVisible){
  return (await q(`SELECT ${PARTNER_FIELDS} FROM partners ${onlyVisible?'WHERE visible=true':''} ORDER BY sort,name`)).rows;
}
/** 這個帳號（或活動負責人）可標註哪些夥伴：管理員＝全部；其他人＝信箱符合夥伴所屬信箱者 */
async function partnersFor(auth, extraEmails=[]){
  const all=await loadPartners(false);
  if(eventAdmin({auth}))return all;
  const emails=[auth.email,...extraEmails].filter(Boolean);
  return all.filter(p=>emails.some(e=>partnersLib.emailMatches(p.emails,e)));
}
/** 會員的夥伴徽章：已報名且（已簽到，或活動已結束）的夥伴活動，每場算一次 */
async function partnerBadgesFor(userId){
  if(!userId)return [];
  const counts=(await q(`SELECT e.partner_id,COUNT(DISTINCT e.id)::int AS count FROM event_regs r JOIN events e ON e.id=r.event_id
    WHERE r.user_id=$1 AND r.status='registered' AND e.partner_id IS NOT NULL AND (r.checked_in_at IS NOT NULL OR e.status='已結束'
      OR EXISTS(SELECT 1 FROM event_attendees a WHERE a.registration_id=r.id AND a.checked_in_at IS NOT NULL))
    GROUP BY e.partner_id`,[userId])).rows;
  if(!counts.length)return [];
  return partnersLib.buildBadges(await loadPartners(false),counts);
}
app.get('/api/partners', requireDb, wrap(async (req,res) => {
  res.set('Cache-Control','public, max-age=60');
  res.json({ partners:(await loadPartners(true)).map(partnersLib.publicPartner) });
}));
app.get('/api/admin/partners', auth, adminOnly, requireDb, wrap(async (req,res) => {
  const partners=await loadPartners(false);
  const stats=(await q(`SELECT partner_id,COUNT(*)::int AS events FROM events WHERE partner_id IS NOT NULL GROUP BY partner_id`)).rows;
  const by=new Map(stats.map(r=>[r.partner_id,r.events]));
  res.json({ partners:partners.map(p=>({...p,event_count:by.get(p.id)||0})), levels:partnersLib.LEVELS });
}));
app.post('/api/admin/partners', auth, adminOnly, requireDb, wrap(async (req,res) => {
  const parsed=partnersLib.normalizePartnerInput(req.body);
  if(parsed.error)return res.status(400).json({error:parsed.error});
  const v=parsed.value,id=req.body?.id;
  if(id){
    const r=await q(`UPDATE partners SET name=$2,slug=$3,url=$4,logo_url=$5,description=$6,emails=$7,visible=$8,sort=$9,updated_at=now() WHERE id=$1 RETURNING id`,
      [id,v.name,v.slug,v.url,v.logo_url,v.description,JSON.stringify(v.emails),v.visible,v.sort]);
    if(!r.rowCount)return res.status(404).json({error:'找不到合作夥伴。'});
    snapshotCache.at=0;
    return res.json({ok:true,id});
  }
  const newId=uid('pt_');
  await q(`INSERT INTO partners(id,name,slug,url,logo_url,description,emails,visible,sort) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [newId,v.name,v.slug,v.url,v.logo_url,v.description,JSON.stringify(v.emails),v.visible,v.sort]);
  snapshotCache.at=0;
  res.json({ok:true,id:newId});
}));
app.delete('/api/admin/partners/:id', auth, adminOnly, requireDb, wrap(async (req,res) => {
  const r=await q(`DELETE FROM partners WHERE id=$1`,[req.params.id]);
  if(!r.rowCount)return res.status(404).json({error:'找不到合作夥伴。'});
  snapshotCache.at=0;
  res.json({ok:true});
}));
// 活動標註合作夥伴：管理員可選任何夥伴；主辦人只能選自己（或活動負責人）信箱所屬的夥伴。partner_id 空值＝取消標註
app.post('/api/admin/events/:id/partner', auth, requireDb, eventEditor, wrap(async (req,res) => {
  const ev=(await q(`SELECT e.id,u.email AS owner_email FROM events e LEFT JOIN users u ON u.id=e.owner_id WHERE e.id=$1`,[req.params.id])).rows[0];
  if(!ev)return res.status(404).json({error:'找不到活動。'});
  const pid=req.body?.partner_id?String(req.body.partner_id):null;
  if(pid&&!(await partnersFor(req.auth,[ev.owner_email])).some(p=>p.id===pid))return res.status(403).json({error:'你的信箱不屬於這個合作夥伴，無法標註。'});
  await q(`UPDATE events SET partner_id=$2 WHERE id=$1`,[ev.id,pid]);
  try{await q('INSERT INTO event_activity(event_id,action) VALUES($1,$2)',[ev.id,pid?'partner_tagged':'partner_untagged']);}catch(e){}
  snapshotCache.at=0;
  res.json({ok:true,partner_id:pid});
}));
app.get('/api/me/badges', auth, requireDb, wrap(async (req,res) => {
  if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});
  res.json({ badges:await partnerBadgesFor(req.auth.sub), levels:partnersLib.LEVELS });
}));

app.get('/api/organizer/state', auth, requireDb, eventEditor, wrap(async (req,res) => {
  const me = (await q(`SELECT id,name,email FROM users WHERE id=$1`,[req.auth.sub])).rows[0] || null;
  const events = (await q(`SELECT ${SEL_EVENT},
    (SELECT COALESCE(SUM(r.quantity),0)::int FROM event_regs r WHERE r.event_id=e.id AND r.status='registered') AS reg_count,
    (SELECT COALESCE(SUM(CASE WHEN r.quantity>1 THEN (SELECT COUNT(*) FROM event_attendees a WHERE a.registration_id=r.id AND a.checked_in_at IS NOT NULL) ELSE (r.checked_in_at IS NOT NULL)::int END),0)::int FROM event_regs r WHERE r.event_id=e.id AND r.status='registered') AS checkin_count
    FROM events e WHERE $3 OR e.owner_id=$1 OR EXISTS(SELECT 1 FROM event_hosts h WHERE h.event_id=e.id AND h.email=lower($2) AND h.can_manage=true) ORDER BY e.created_at DESC`,[req.auth.sub,req.auth.email,req.auth.role==='admin'&&!req.auth.brands])).rows;
  const applications = (await q(`SELECT ${APPLICATION_FIELDS} FROM event_applications WHERE user_id=$1 ORDER BY created_at DESC`,[req.auth.sub])).rows;
  await attachApplicationUpdates(applications);
  const partners=(await partnersFor(req.auth)).map(partnersLib.publicPartner);
  res.json({role:req.auth.role,organizer:true,can_create_events:req.auth.can_create_events,me,events,applications,partners,users:[],commitments:[],updates:[],content:{}});
}));

require('./lib/outreach').register(app, { auth, adminOnly, requireDb, wrap, q, uid, actorOf, superOnly });

/* ---- 超管：指派／取消其他管理員（以 user id；對象需已於系統有帳號，通常先以 Google 登入過） ---- */
app.post('/api/admin/users/:id/admin', auth, adminOnly, superOnly, requireDb, wrap(async (req, res) => {
  const list = [].concat(req.body.brands ?? req.body.brand ?? []).filter(Boolean);
  if (list.some(b => !ADMIN_BRANDS.includes(b))) return res.status(400).json({ error: '品牌無效。' });
  const makeAdmin = req.body.admin === true, brand = makeAdmin ? parseBrands(list.join(','))?.join(',') || null : null;
  const r = await q(`UPDATE users SET is_admin=$2,admin_brand=$3 WHERE id=$1 RETURNING id,email`, [req.params.id, makeAdmin, brand]);
  if (!r.rows[0]) return res.status(404).json({ error: '找不到使用者。' });
  res.json({ ok: true, id: r.rows[0].id, is_admin: makeAdmin, admin_brand: brand });
}));

app.post('/api/admin/commitments/:id/confirm', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `UPDATE commitments SET payment_status='已付款', membership_status='已啟用' WHERE id=$1 RETURNING user_id`,
      [req.params.id]
    );
    if (!r.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: '找不到參與紀錄。' });
    }
    await client.query(`UPDATE users SET status='已參與' WHERE id=$1`, [r.rows[0].user_id]);
    const c = (await client.query(`SELECT ${SEL_C} FROM commitments WHERE id=$1`, [req.params.id])).rows[0];
    await client.query('COMMIT');
    await ensureFoundingEntitlement(c);
    res.json({ ok: true });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}));

app.post('/api/admin/entitlements', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const userId = (req.body.user_id || '').trim();
  const plan = req.body.plan;
  if (!userId || !FLOOR_PLANS.includes(plan) || plan === 'assigned_14h')
    return res.status(400).json({ error: '需要 user_id 與合法 plan（day_4h／day_12h／month／quarter／year）。' });
  const u = (await q(`SELECT id FROM users WHERE id=$1`, [userId])).rows[0];
  if (!u) return res.status(404).json({ error: '找不到使用者。' });
  const id = uid('en_');
  const sourceId = req.body.source_id || id;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO entitlements (id,user_id,plan,source,source_id,purchased_at)
       VALUES ($1,$2,$3,'admin',$4,now())`,
      [id, userId, plan, sourceId]
    );
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  const row = rowToEnt((await q(`SELECT ${SEL_ENT} FROM entitlements WHERE id=$1`, [id])).rows[0]);
  res.json({ entitlement: row });
}));

// 帶 id＝改寫既有消息，否則新增（同 events／social posts 的 upsert 慣例）
app.post('/api/admin/updates', auth, adminOnly, requireDb, wrap(async (req, res) => {
  if (req.auth.posAdmin && req.body?.id) {
    const current = (await q("SELECT title,content,type,to_char(published_at,'YYYY-MM-DD') AS date FROM updates WHERE id=$1",[req.body.id])).rows[0];
    if (!current) return res.status(404).json({ error: '找不到最新消息。' });
    req.body = { ...current, ...req.body };
  }
  const title = (req.body.title || '').trim();
  if (!title) return res.status(400).json({ error: '請輸入標題。' });
  const types = ['月報', '季報', '重大事項', '活動通知', '財務摘要'];
  const type = types.includes(req.body.type) ? req.body.type : '重大事項';
  const content = (req.body.content || '').trim();
  const date = req.body.date || todayISO();
  if (req.body.id) {
    const r = await q(`UPDATE updates SET title=$2,content=$3,type=$4,published_at=$5 WHERE id=$1 RETURNING id`,
      [req.body.id, title, content, type, date]);
    if (!r.rows[0]) return res.status(404).json({ error: '找不到最新消息。' });
    return res.json({ ok: true, id: req.body.id });
  }
  const id = uid('up_');
  await q(`INSERT INTO updates (id,title,content,type,published_at) VALUES ($1,$2,$3,$4,$5)`,
    [id, title, content, type, date]);
  res.json({ ok: true, id });
}));

app.delete('/api/admin/updates/:id', auth, adminOnly, requireDb, wrap(async (req, res) => {
  await q(`DELETE FROM updates WHERE id=$1`, [req.params.id]);
  res.json({ ok: true });
}));

/* ---- 場地與活動統一申請，通過後建立對應活動 ---- */
const APPLICATION_FIELDS = `id,user_id,kind,venue,visibility,registration_mode,registration_url,event_id,community_name,contact_name,contact_email,contact_phone,
  title,description,starts_at,ends_at,attendees,requirements,status,review_note,created_at,reviewed_at,deposit_twd,deposit_paid_at,refund_policy,source_url,zone,addons`;

/** 申請的場地費試算（顯示用）：舊申請沒有 visibility 時視為公開外部。 */
function applicationVenueQuote(a) {
  if (a.zone && a.addons && venueFees.STAY_ZONES[a.zone]) return { ...venueFees.quoteStayHire({ zone: a.zone, slots: zoneSlotsOf(a), attendees: Number(a.attendees), ...a.addons }), fee_twd: a.deposit_twd, payer: 'organizer', due: 'submission' };
  if (a.zone) return { ...venueFees.quoteZoneFee({ zone: a.zone, slots: zoneSlotsOf(a) }), fee_twd: a.deposit_twd, payer: 'organizer', due: 'submission' };
  // 舊申請（11/17 前的 2F 交誼廳、未分區 3F 包場）：試算規則已停用，顯示送件時定額的場地費
  if (a.visibility === 'private' && a.venue !== '1F') return { venue: a.venue, visibility: 'private', attendees: Number(a.attendees), fee_twd: a.deposit_twd, slot_hours: venueFees.SLOT_HOURS, payer: 'organizer', due: 'submission', registration_mode: 'closed' };
  return venueFees.quoteVenueFee({ venue: a.venue, visibility: a.visibility || 'public', attendees: Number(a.attendees), registration_mode: a.registration_mode === 'native' ? 'native' : 'external' });
}

// 場地費試算（公開，不需登入）：建立活動表單即時顯示用；error 為 400，等等空間共享活動區超過 60 人的 warning 不擋送出。
app.get('/api/venue-fee/quote', (req, res) => {
  const quote = venueFees.quoteVenueFee({ venue: String(req.query.venue || ''), visibility: String(req.query.visibility || ''), attendees: String(req.query.attendees ?? ''), registration_mode: String(req.query.registration_mode || '') });
  res.set('Cache-Control', 'public, max-age=300');
  res.status(quote.error ? 400 : 200).json(quote);
});

app.post('/api/event-applications', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請使用個人帳號登入後申請。' });
  const requestId = req.body?.request_id;
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))
    return res.status(400).json({ error: '申請識別碼不正確，請重新載入頁面。' });
  const parsed = normalizeEventApplication(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const v = parsed.value;
  if(v.status==='已取消')return res.status(400).json({error:'請使用取消活動功能，以關閉待付款結帳。'});
  const hash = crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
  // 分區包場：E 會議室會員免費，以送出當下的有效會籍判定（交易外先查，避免交易中另開連線）
  const zoneMember = v.zone ? (await memberAccessFor(req.auth.sub)).active : false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // 同一帳號的申請序列化，讓重試與頻率限制在多個服務程序間一致。
    const user = (await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.auth.sub])).rows[0];
    if (!user) { await client.query('ROLLBACK'); return res.status(401).json({ error: '登入已失效，請重新登入。' }); }
    const old = (await client.query(
      `SELECT ${APPLICATION_FIELDS},request_hash FROM event_applications WHERE user_id=$1 AND request_id=$2`,
      [req.auth.sub, requestId])).rows[0];
    if (old) {
      await client.query('COMMIT');
      if (old.request_hash !== hash) return res.status(409).json({ error: '這筆申請已送出，請重新整理查看原申請。' });
      delete old.request_hash;
      await attachApplicationUpdates([old]);
      return res.json({ ok: true, application: old });
    }
    if (new Date(v.starts_at).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: '請選擇未來的時間。' });
    }
    const recent = (await client.query(
      `SELECT COUNT(*)::int AS n FROM event_applications WHERE user_id=$1 AND created_at>now()-interval '1 hour'`,
      [req.auth.sub])).rows[0].n;
    if (recent >= 10) {
      await client.query('ROLLBACK');
      return res.status(429).json({ error: '申請送出過於頻繁，請稍後再試。' });
    }
    // 等等空間分區包場：同一時段、共用區塊的申請不重複收件（全站序列化，避免兩人同時付款搶同一檔）
    if (v.zone && venueFees.STAY_ZONES[v.zone]) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('stay-hire'))`);
      const parts = venueFees.STAY_PARTS[v.zone];
      if ((await stayBusy(client, v.starts_at, v.ends_at)).some(b => b.parts.some(x => parts.includes(x)))) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: '這個時段所選區域已有預約，請改選其他時段或區域。' });
      }
    }
    // 一樓包場（KK 12/27）：同時段已有通過或已付款的一樓包場就不收件
    if (v.visibility === 'private' && resvOccupancy.isOneF(v)) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('1f-hire'))`);
      const busy = (await client.query(OCC_APP_SQL, [v.starts_at, v.ends_at])).rows.map(resvOccupancy.fromApplication).filter(o => o && o.kind === 'buyout');
      if (busy.length) { await client.query('ROLLBACK'); return res.status(409).json({ error: '這個時段一樓已有包場，請改選其他時段。' }); }
    }
    const application = (await client.query(
      `INSERT INTO event_applications
       (id,user_id,request_id,request_hash,community_name,contact_name,contact_email,contact_phone,
        title,description,starts_at,ends_at,attendees,requirements,kind,venue,visibility,registration_mode,registration_url,deposit_twd,refund_policy,source_url,zone,addons)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24) RETURNING ${APPLICATION_FIELDS}`,
      [uid('ea_'),req.auth.sub,requestId,hash,v.community_name,v.contact_name,v.contact_email,v.contact_phone,
        v.title,v.description,v.starts_at,v.ends_at,v.attendees,v.requirements,v.kind,v.venue,v.visibility||null,v.registration_mode||null,v.registration_url||'',
        applicationDeposit(v,{member:zoneMember}),v.refund_policy||'accept',v.source_url||'',v.zone||null,v.addons?JSON.stringify(v.addons):null])).rows[0];
    // 收件確認與狀態同一交易寫入佇列：申請成立就一定有對應通知，寄送由背景工作保證完成。
    await createApplicationEvent(client, application);
    const update = await queueApplicationUpdate(client, { application, kind: 'submitted', actor: req.auth.sub });
    await client.query('COMMIT');
    application.updates = [applicationMail.publicUpdate(update)];
    notifyAdminApplication(application);
    drainApplicationMail();
    // 預約歸因＋Meta Lead（前端 fbq 與 CAPI 同一個 event_id 去重；KK 12/8）
    trackBooking(req, { kind: 'hire', brand: bookingAttr.hireBrand(application.zone, venueFees.STAY_ZONES), refId: application.id, value: application.deposit_twd });
    { const eventId = /^[\w-]{8,64}$/.test(String(req.body?.event_id || '')) ? String(req.body.event_id) : 'hire-' + application.id;
      metaPixel.sendEvent(metaPixel.buildEvent({ name: 'Lead', eventId, email: application.contact_email, phone: application.contact_phone, ip: req.ip, ua: req.headers['user-agent'],
        fbp: metaPixel.cookieOf(req, '_fbp'), fbc: metaPixel.cookieOf(req, '_fbc'), url: req.headers.referer || '',
        custom: { currency: 'TWD', value: application.deposit_twd || 0, kind: 'hire', brand: bookingAttr.hireBrand(application.zone, venueFees.STAY_ZONES) } })).catch(e => console.error('[meta-capi]', e.message)); }
    res.status(201).json({ ok: true, application, venue_fee: applicationVenueQuote(application) });
  } catch (err) { await client.query('ROLLBACK'); throw err; }
  finally { client.release(); }
}));

// 主辦人場地費（包場活動場地費、公開外部售票預付茶飲費；舊稱訂金）：Stripe Checkout；webhook 與 verify 皆走同一個冪等入帳。
async function fulfillApplicationDeposit(session) {
  const meta = session && session.metadata;
  if (!meta || meta.kind !== 'application-deposit' || session.payment_status !== 'paid' || !meta.application_id) return { ignored: true };
  const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null;
  const row = (await q(`UPDATE event_applications SET deposit_paid_at=now(),deposit_payment_intent=$3
    WHERE id=$1 AND user_id=$2 AND deposit_paid_at IS NULL AND $4='twd' AND deposit_twd*100=$5 RETURNING id`,
    [meta.application_id, meta.user_id, intent, session.currency, session.amount_total])).rows[0];
  if (!row && !(await q('SELECT 1 FROM event_applications WHERE id=$1 AND deposit_paid_at IS NOT NULL', [meta.application_id])).rowCount)
    throw new Error('訂金付款與申請不符');
  trackPaid('hire', meta.application_id, Math.round(Number(session.amount_total) / 100), session.customer_details?.email || session.customer_email);
  return { ok: true, already: !row };
}

app.post('/api/event-applications/:id/deposit/checkout', auth, requireDb, wrap(async (req, res) => {
  if (!stripe) return res.status(503).json({ error: '線上付款尚未開通，請來信 contact@emoji.tw 安排場地費付款。' });
  const a = (await q(`SELECT id,title,status,visibility,deposit_twd,deposit_paid_at,contact_email,zone,addons FROM event_applications WHERE id=$1 AND user_id=$2`, [req.params.id, req.auth.sub])).rows[0];
  if (!a) return res.status(404).json({ error: '找不到這筆申請。' });
  if (!a.deposit_twd || a.deposit_paid_at || a.status === 'rejected') return res.status(409).json({ error: '這筆申請目前不需要支付場地費。' });
  const base = ['en','ja'].includes(req.body?.lang) ? '/' + req.body.lang : '';
  const session = await stripe.checkout.sessions.create({
    mode: 'payment', payment_method_types: ['card'], customer_email: a.contact_email,
    line_items: [{ price_data: { currency: 'twd', product_data: { name: `${a.zone ? (venueFees.hireZone(a.zone)?.brand || '言文字') + (a.addons ? '包場費用' : '包場場地費') : a.visibility === 'private' ? '言文字包場活動場地費' : '言文字場地茶飲費'}｜${a.title}`.slice(0, 250) }, unit_amount: a.deposit_twd * 100 }, quantity: 1 }],
    success_url: appPaidUrl(req.body, 'deposit_paid={CHECKOUT_SESSION_ID}'),
    cancel_url: brandReturnBase(req.body) ? `${brandReturnBase(req.body)}?deposit_canceled=1` : `${SITE_BASE}${base}/events?apply=1`,
    metadata: { kind: 'application-deposit', application_id: a.id, user_id: req.auth.sub, src: paymentSrc(req) },
  });
  res.json({ url: session.url });
}));

app.post('/api/event-applications/deposit/verify', auth, requireDb, wrap(async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Stripe 尚未設定。' });
  const id = String(req.body?.session_id || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return res.status(400).json({ error: '付款識別碼格式不正確。' });
  const session = await stripe.checkout.sessions.retrieve(id);
  if (session.metadata?.kind !== 'application-deposit' || session.metadata.user_id !== req.auth.sub) return res.status(404).json({ error: '找不到這筆訂金付款。' });
  if (session.payment_status !== 'paid') return res.status(402).json({ error: '尚未付款。' });
  await fulfillApplicationDeposit(session);
  res.json({ ok: true });
}));

app.get('/api/me/event-applications', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請使用個人帳號登入。' });
  res.set('Cache-Control', 'no-store');
  const applications = (await q(
    `SELECT ${APPLICATION_FIELDS} FROM event_applications WHERE user_id=$1 ORDER BY created_at DESC`,
    [req.auth.sub])).rows;
  await attachApplicationUpdates(applications);
  res.json({ applications });
}));

/* ---- 從其他活動平台匯入（規格 4.5）：抓網址讀 JSON-LD／Open Graph，回傳欄位給 App 建立表單預填；不寫入資料、不下載圖片 ---- */
const eventImport = require('./lib/event-import');
const eventImportLimit = rateLimit({ max: 20, windowMs: 3600000 });
// 每個帳號每小時 20 次（rateLimit 依 req.ip 分桶，這裡改用會員 id 當鍵）
const perAccountImportLimit = (req, res, next) => eventImportLimit({ ip: 'import:' + req.auth.sub, socket: {} }, res, next);
app.post('/api/me/event-import', auth, requireDb, (req, res, next) => req.auth.sub ? next() : res.status(403).json({ error: '請使用個人帳號登入。' }), perAccountImportLimit, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const raw = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const source_url = eventImport.normalizeSourceUrl(raw);
  if (!source_url) return res.status(400).json({ error: '請貼上完整的活動網址（https:// 開頭）。' });
  // 同一使用者重複匯入同一原網址：source_url 欄位由場地費分支新增；欄位還不存在時查詢失敗就當作沒有
  let duplicate = null;
  try {
    duplicate = (await q(`SELECT id AS application_id,event_id,title,status FROM event_applications WHERE user_id=$1 AND source_url=$2 ORDER BY created_at DESC LIMIT 1`, [req.auth.sub, source_url])).rows[0] || null;
  } catch (e) { if (e.code !== '42703') console.warn('[event-import] 重複檢查失敗：', e.message); }
  const empty = { title: '', description: '', starts_at: '', ends_at: '', location: '', image_url: '', organizer: '', timezone_assumed: false, fields_found: [] };
  try {
    const page = await eventImport.fetchEventPage(source_url);
    res.json({ ...eventImport.parseEventHtml(page.html, page.final_url), source_url, duplicate });
  } catch (e) {
    // 被擋的位址（內網／http／metadata）明確拒絕；抓不到資料、逾時、非 HTML 一律回 200＋空欄位，前端改顯示「請手動填寫」
    if (e instanceof eventImport.ImportError && ['blocked', 'invalid_url'].includes(e.code)) return res.status(400).json({ error: e.message, code: e.code });
    if (!(e instanceof eventImport.ImportError)) console.warn('[event-import]', e.message);
    res.json({ ...empty, source_url, duplicate, reason: e instanceof eventImport.ImportError ? e.code : 'unreachable' });
  }
}));

app.get('/api/admin/event-applications', auth, adminOnly, requireDb, wrap(async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const applications = (await q(`SELECT ${APPLICATION_FIELDS} FROM event_applications ORDER BY created_at DESC`)).rows;
  await attachApplicationUpdates(applications, { admin: true });
  res.json({ applications });
}));

app.post('/api/admin/event-applications/:id/review', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  if (!['approved','rejected'].includes(b.status) || b.expected_status !== 'pending')
    return res.status(400).json({ error: '請選擇通過或未通過，且只可審核待審申請。' });
  if (typeof b.review_note !== 'string' || b.review_note.includes('\0') || !b.review_note.trim() || b.review_note.trim().length > 2000)
    return res.status(400).json({ error: '請填寫給申請人的審核回覆（2000 字以內）。' });
  const actor = req.auth.agent ? 'admin-api-key' : req.auth.sub;
  if (b.status === 'approved' && (await q('SELECT 1 FROM event_applications WHERE id=$1 AND deposit_twd>0 AND deposit_paid_at IS NULL', [req.params.id])).rowCount)
    return res.status(409).json({ error: '包場活動場地費尚未付款，付款後才可通過。' });
  const publishPublic = b.status === 'approved' && b.publish_public === true;
  const client = await pool.connect();
  let application, event = null, buyoutClosed = null;
  try {
    await client.query('BEGIN');
    application = (await client.query(
      `UPDATE event_applications SET status=$2,review_note=$3,reviewed_at=now(),reviewed_by=$4
       WHERE id=$1 AND status='pending' RETURNING ${APPLICATION_FIELDS}`,
      [req.params.id,b.status,b.review_note.trim(),actor])).rows[0];
    if (!application) {
      await client.query('ROLLBACK');
      const exists = (await q('SELECT id FROM event_applications WHERE id=$1', [req.params.id])).rows.length;
      return res.status(exists ? 409 : 404).json({ error: exists ? '此申請已完成審核，請重新載入。' : '找不到這筆申請。' });
    }
    // 活動在送件時已建立；通過且有公開方式才翻成對外狀態，其餘維持草稿由主辦人自行發布。未通過一律留在草稿。
    const publish = b.status === 'approved' && (application.visibility || publishPublic);
    event = (await client.query(`UPDATE events SET review_status=$2,status=CASE WHEN $3 THEN $4 ELSE status END WHERE id=$1 RETURNING id,slug,status`,
      [application.event_id, b.status, !!publish, application.registration_mode === 'native' ? '報名中' : '預告'])).rows[0] || null;
    if (!publish) event = null;
    // 公開外部售票：審核通過後主辦人依預估人數先付場地茶飲費（150×人數），金額寫進 deposit_twd 並沿用場地費付款流程。
    let feeNote = '';
    const dueAfterApproval = b.status === 'approved' && !application.deposit_twd ? approvalVenueFee(application) : 0;
    if (dueAfterApproval > 0) {
      application = (await client.query(`UPDATE event_applications SET deposit_twd=$2 WHERE id=$1 AND deposit_paid_at IS NULL RETURNING ${APPLICATION_FIELDS}`, [application.id, dueAfterApproval])).rows[0];
      feeNote = `\n\n場地茶飲費：NT$${dueAfterApproval.toLocaleString('en-US')}（NT$150 × 預估 ${application.attendees} 人），請登入後於申請紀錄線上付款；當天實到超過的人數，請在櫃檯每人補 NT$150。`;
    }
    // 在咖啡／三點水包場（KK 12/27）：時段內已有成立的訂位就不能通過，先請店內聯絡客人改期或取消；通過後訂位由占用即時擋下，不再寫「不可訂位設定」。
    if (b.status === 'approved' && application.visibility === 'private' && resvOccupancy.isOneF(application)) {
      const d0 = new Date(Date.parse(application.starts_at) - 86400e3).toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }), d1 = new Date(Date.parse(application.ends_at) + 86400e3).toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
      const rows = (await client.query(`SELECT request_id,to_char(reserve_date,'YYYY-MM-DD') AS reserve_date,reserve_time,party_size,name,phone FROM dining_reservations WHERE reserve_date BETWEEN $1::date AND $2::date AND deleted_at IS NULL AND status IN ('new','confirmed','arrived') ORDER BY reserve_date,reserve_time`, [d0, d1])).rows;
      const hit = resvOccupancy.reservationsDuring(rows, application.starts_at, application.ends_at, reservations.DINE_MINUTES);
      if (hit.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: `包場時段內已有 ${hit.length} 筆訂位，請先到 POS 訂位頁聯絡客人改期或取消，再審核通過。`, conflicts: hit });
      }
      buyoutClosed = true;
    }
    // 審核、公開預告與通知佇列同一交易完成，不會出現只有部分成功的狀態。
    const publicLink=event?`\n\n活動資訊：${SITE_BASE}/events/${encodeURIComponent(event.slug)}`:'';
    await queueApplicationUpdate(client, { application, kind: b.status, message: application.review_note+feeNote+publicLink, actor });
    await client.query('COMMIT');
  } catch (err) { await client.query('ROLLBACK'); throw err; }
  finally { client.release(); }
  if (buyoutClosed) {
    sendMailQuietly({ to: NOTIFY_EMAIL, subject: `[包場] 在咖啡／三點水餐飲空間包場活動已通過：${application.title}（${fmtTaipei(application.starts_at)}）——請排班`,
      text: `在咖啡／三點水餐飲空間包場已審核通過，當天停止對外營業，請店長安排排班。\n\n活動：${application.title}\n時段：${fmtTaipei(application.starts_at)} – ${fmtTaipei(application.ends_at)}\n人數：${application.attendees}\n聯絡：${application.contact_name} ${application.contact_email} ${application.contact_phone || ''}\n場地費：NT$${Number(application.deposit_twd).toLocaleString('en-US')}（可全額折抵當場餐飲，含酒水、不折現）\n\n包場時段已自動停止線上與櫃檯訂位（活動取消或改時間會自動重開），審核時已確認時段內沒有成立的訂位。`, replyTo: application.contact_email });
  }
  await attachApplicationUpdates([application], { admin: true });
  drainApplicationMail();
  res.json({ ok: true, application, event, venue_fee: applicationVenueQuote(application), reservations_blocked: buyoutClosed || undefined });
}));

// 其他進度更新（補件、檔期／費用確認、場地安排…）：寫入紀錄並寄信通知申請者，任何狀態皆可。
/* 更正包場區域（KK 11/24：12/26 達義社包場實際在二樓約書旅交誼廳）：只改 zone／venue 並同步活動地點，不重算或補收場地費、不寄信；品牌子帳號不可用 */
app.post('/api/admin/event-applications/:id/zone', auth, adminOnly, requireDb, wrap(async (req, res) => {
  if (tableOrders.visibleVenues(req.auth.brands)) return res.status(403).json({ error: '只有總公司管理員可以更正包場區域。' });
  const zone = String(req.body?.zone || ''), z = venueFees.hireZone(zone);
  if (!z) return res.status(400).json({ error: '請選擇包場區域。' });
  const cur = (await q('SELECT id,visibility,event_id FROM event_applications WHERE id=$1', [req.params.id])).rows[0];
  if (!cur) return res.status(404).json({ error: '找不到這筆申請。' });
  if (cur.visibility !== 'private') return res.status(409).json({ error: '只有包場可以更正區域。' });
  const a = (await q(`UPDATE event_applications SET zone=$2,venue=$3 WHERE id=$1 RETURNING ${APPLICATION_FIELDS}`, [cur.id, zone, z.venue])).rows[0];
  const location = applicationVenueText(a);
  if (a.event_id) await q('UPDATE events SET location=$2 WHERE id=$1', [a.event_id, location]);
  res.json({ ok: true, application: a, location });
}));
app.post('/api/admin/event-applications/:id/updates', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const message = typeof req.body?.message === 'string' && !req.body.message.includes('\0') ? req.body.message.trim() : '';
  if (!message || message.length > 2000) return res.status(400).json({ error: '請填寫給申請人的進度更新內容（2000 字以內）。' });
  const application = (await q(`SELECT ${APPLICATION_FIELDS} FROM event_applications WHERE id=$1`, [req.params.id])).rows[0];
  if (!application) return res.status(404).json({ error: '找不到這筆申請。' });
  const update = await queueApplicationUpdate(pool, { application, kind: 'update', message, actor: req.auth.agent ? 'admin-api-key' : req.auth.sub });
  await attachApplicationUpdates([application], { admin: true });
  drainApplicationMail();
  res.status(201).json({ ok: true, update: applicationMail.publicUpdate(update, { admin: true }), application });
}));

// 重寄某一筆進度通知（寄送失敗，或申請者表示未收到）。
app.post('/api/admin/event-applications/:id/updates/:updateId/resend', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const update = (await q(`UPDATE event_application_updates SET mail_state='queued',mail_attempts=0,mail_resends=mail_resends+1,mail_next_attempt_at=now(),mail_error=NULL
    WHERE id=$1 AND application_id=$2 AND mail_state IN ('sent','failed','retry') RETURNING *`, [req.params.updateId, req.params.id])).rows[0];
  if (!update) return res.status(404).json({ error: '找不到這筆通知，或它正在寄送中。' });
  drainApplicationMail();
  res.json({ ok: true, update: applicationMail.publicUpdate(update, { admin: true }) });
}));

/* ---- 活動管理：建/改/刪、名單、退款與簽到 ---- */
async function reconcileExpiredEventCheckouts(){
 // Release inventory only after Stripe confirms expiry; delayed paid webhooks must not cause overselling.
 const rows=(await q("SELECT stripe_session_id FROM event_regs WHERE status='pending_payment' AND checkout_expires_at<=now() AND stripe_session_id IS NOT NULL UNION ALL SELECT stripe_session_id FROM event_ticket_orders WHERE status='pending_payment' AND expires_at<=now() AND stripe_session_id IS NOT NULL LIMIT 100")).rows;
 for(const row of rows){try{const session=await stripe.checkout.sessions.retrieve(row.stripe_session_id);if(session.payment_status==='paid'||session.status==='complete'){await fulfillEventCheckout(session);await fulfillAdditionalCheckout(session);}else if(session.status==='expired'){await q("UPDATE event_regs SET status='expired' WHERE stripe_session_id=$1 AND status='pending_payment'",[session.id]);await q("UPDATE event_ticket_orders SET status='expired' WHERE stripe_session_id=$1 AND status='pending_payment'",[session.id]);}}catch(e){console.error('[event-checkout-reconcile]',e.message);}}
}

async function reservedEventSeats(client,eventId,ticketId=null,excludeUser=null){
 const result=await client.query(`WITH active AS (
 SELECT * FROM event_regs WHERE event_id=$1 AND ($3::text IS NULL OR user_id<>$3) AND
 (status IN ('registered','capture_pending','pending_payment','refund_pending') OR (status='approved' AND checkout_expires_at>now()))),
 extras AS (SELECT o.* FROM event_ticket_orders o JOIN active r ON r.id=o.registration_id AND r.ticket_version=o.ticket_version
 WHERE o.status IN ('registered','refund_pending') OR o.status='pending_payment')
 SELECT (COALESCE((SELECT SUM(CASE WHEN $2::text IS NULL THEN r.quantity*COALESCE(NULLIF(r.ticket_snapshot->>'attendees_per_unit','')::int,1) WHEN r.ticket_snapshot->>'id'=$2 THEN r.quantity*COALESCE(NULLIF(r.ticket_snapshot->>'attendees_per_unit','')::int,1)-COALESCE((SELECT SUM(o.quantity*COALESCE(NULLIF(o.ticket_snapshot->>'attendees_per_unit','')::int,1)) FROM extras o WHERE o.registration_id=r.id AND o.status IN ('registered','refund_pending')),0) ELSE 0 END) FROM active r),0)+
 COALESCE((SELECT SUM(quantity*COALESCE(NULLIF(ticket_snapshot->>'attendees_per_unit','')::int,1)) FROM extras WHERE ($2::text IS NULL AND status='pending_payment') OR ($2::text IS NOT NULL AND ticket_snapshot->>'id'=$2)),0))::int AS n`,[eventId,ticketId,excludeUser]);return result.rows[0].n;
}

async function changeRegistrationTicket(client,event,reg,ticket){
 if(event.status==='已取消')return {error:'活動已取消，不能變更票種。'};
 if(['cancelled','refunded','expired'].includes(reg.status))return {error:'此報名已失效，不能變更票種。'};
 if(['pending_payment','capture_pending','refund_pending','approved'].includes(reg.status))return {error:'票款仍在處理中，請完成付款、退款或審核後再變更票種。'};
 if(reg.checked_in_at||(await client.query('SELECT 1 FROM event_attendees WHERE registration_id=$1 AND checked_in_at IS NOT NULL LIMIT 1',[reg.id])).rowCount)return {error:'請先撤銷簽到，再變更票種。'};
 if(reg.ticket_snapshot?.id===ticket.id)return {changed:false};
 const baseCount=(await client.query('SELECT COUNT(*)::int AS n FROM event_attendees WHERE registration_id=$1 AND order_id IS NULL',[reg.id])).rows[0].n||reg.quantity;
 if(reg.status==='registered'&&ticket.capacity>0&&(await reservedEventSeats(client,event.id,ticket.id))+baseCount>ticket.capacity)return {error:'目標票種的剩餘名額不足。'};
 await client.query('UPDATE event_regs SET ticket_snapshot=$2,ticket_version=ticket_version+1 WHERE id=$1',[reg.id,JSON.stringify({...ticket,administrative_change:true,previous_ticket_id:reg.ticket_snapshot?.id||null})]);
 return {changed:true,base_count:baseCount};
}

function eventWebhookType(action){
 if(['event_created','event_cloned'].includes(action))return 'event.created';
 if(action==='event_cancelled')return 'event.canceled';
 if(action.startsWith('refund_')||action.startsWith('additional_refund_'))return 'guest.refunded';
 if(action==='registered'||action.startsWith('guest_imported:'))return 'guest.registered';
 if(['pending_approval','waitlisted','capture_pending','approved','declined','guest_ticket_updated','tickets_granted','ticket_removed_without_refund','checked_in','checkin_repeated','checkin_undone','attendee_updated','additional_registered','additional_cancelled'].includes(action))return 'guest.updated';
 if(['event_updated','coupons_updated','cover_updated','embed_updated','rich_content_updated','details_updated','tickets_updated','questions_updated','registration_settings_updated','host_updated','host_removed','checkin_settings_updated'].includes(action))return 'event.updated';
 return null;
}

async function queueEventWebhook(client,eventId,registrationId,action){
 const type=eventWebhookType(action);if(!type)return;
 const hooks=(await client.query("SELECT id FROM event_webhooks WHERE event_id=$1 AND state='active' AND events @> $2::jsonb",[eventId,JSON.stringify([type])])).rows;if(!hooks.length)return;
 const event=(await client.query('SELECT id,slug,title,description,location,starts_at,ends_at,capacity,visibility,status FROM events WHERE id=$1',[eventId])).rows[0];if(!event)return;
 let guest=null;
 if(registrationId)guest=(await client.query(`SELECT r.id,r.status,r.quantity,r.amount_due,r.amount_paid,r.ticket_snapshot,r.checked_in_at,r.created_at,u.name,u.email
   FROM event_regs r JOIN users u ON u.id=r.user_id WHERE r.id=$1 AND r.event_id=$2`,[registrationId,eventId])).rows[0]||null;
 const occurred_at=new Date().toISOString(),payload={type,id:uid('evt_'),occurred_at,data:{event,...(guest?{guest}:{}),action}};
 for(const hook of hooks)await client.query('INSERT INTO event_webhook_deliveries(id,webhook_id,event_id,event_type,payload) VALUES($1,$2,$3,$4,$5)',[uid('whd_'),hook.id,eventId,type,JSON.stringify(payload)]);
}

async function recordEventActivity(client,eventId,registrationId,actorId,action){
 const activity=(await client.query('INSERT INTO event_activity(event_id,registration_id,actor_id,action) VALUES($1,$2,$3,$4) RETURNING id',[eventId,registrationId||null,actorId||null,action])).rows[0];
 await client.query('UPDATE event_wallet_issues SET updated_at=now() WHERE event_id=$1',[eventId]);
 await queueEventWebhook(client,eventId,registrationId,action);
 return activity?.id;
}

async function eventMutation(req,eventId,action,sql,args){
 const client=await pool.connect();try{await client.query('BEGIN');
 const result=await client.query(sql,args);
 if(result.rowCount)await recordEventActivity(client,eventId,null,req.auth.sub||null,action);
 await client.query('COMMIT');return result;
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}

app.get('/api/admin/events/:id/integration',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const row=(await q('SELECT k.key_prefix,k.created_at FROM events e LEFT JOIN event_api_keys k ON k.event_id=e.id WHERE e.id=$1',[req.params.id])).rows[0];
 if(!row)return res.status(404).json({error:'找不到活動。'});const key=row.key_prefix?row:null;
 res.json({enabled:!!key,key,endpoints:{event:`/api/integrations/events/${req.params.id}`,checkin:`/api/integrations/events/${req.params.id}/check-in`,lookup:`/api/integrations/events/${req.params.id}/check-in/lookup`}});
}));

app.post('/api/admin/events/:id/integration/key',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const key='evk_'+crypto.randomBytes(32).toString('base64url'),hash=crypto.createHash('sha256').update(key).digest('hex'),prefix=key.slice(0,12);
 const result=await eventMutation(req,req.params.id,'integration_key_rotated',`INSERT INTO event_api_keys(event_id,key_hash,key_prefix,created_by)
   SELECT $1,$2,$3,$4 FROM events WHERE id=$1 ON CONFLICT(event_id) DO UPDATE SET key_hash=EXCLUDED.key_hash,key_prefix=EXCLUDED.key_prefix,created_by=EXCLUDED.created_by,created_at=now()`,[req.params.id,hash,prefix,req.auth.sub||null]);
 if(!result.rowCount)return res.status(404).json({error:'找不到活動。'});
 res.status(201).json({key,prefix,created_at:new Date().toISOString()});
}));

app.delete('/api/admin/events/:id/integration/key',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 if(!(await q('SELECT 1 FROM events WHERE id=$1',[req.params.id])).rowCount)return res.status(404).json({error:'找不到活動。'});
 const result=await eventMutation(req,req.params.id,'integration_key_revoked','DELETE FROM event_api_keys WHERE event_id=$1',[req.params.id]);
 res.json({ok:true,revoked:result.rowCount>0});
}));

app.get('/api/admin/events/:id/webhooks',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 if(!(await q('SELECT 1 FROM events WHERE id=$1',[req.params.id])).rowCount)return res.status(404).json({error:'找不到活動。'});
 const webhooks=(await q(`SELECT id,url,events,state,created_at,updated_at FROM event_webhooks WHERE event_id=$1 ORDER BY created_at DESC`,[req.params.id])).rows;
 const deliveries=(await q(`SELECT d.id,d.webhook_id,d.event_type,d.state,d.attempts,d.response_status,d.last_error,d.created_at,d.updated_at,d.delivered_at
   FROM event_webhook_deliveries d WHERE d.event_id=$1 ORDER BY d.created_at DESC LIMIT 50`,[req.params.id])).rows;
 res.json({event_types:EVENT_WEBHOOK_TYPES,webhooks,deliveries});
}));

app.post('/api/admin/events/:id/webhooks',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const parsed=normalizeWebhook(req.body,{allowLoopback:EVENT_WEBHOOK_ALLOW_LOOPBACK});if(parsed.error)return res.status(400).json({error:parsed.error});
 const client=await pool.connect();try{await client.query('BEGIN');
  if(!(await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'找不到活動。'});}
  if(Number((await client.query('SELECT COUNT(*) AS n FROM event_webhooks WHERE event_id=$1',[req.params.id])).rows[0].n)>=10){await client.query('ROLLBACK');return res.status(409).json({error:'每場活動最多設定 10 個 Webhook。'});}
  const id=uid('wh_'),secret='whsec_'+crypto.randomBytes(32).toString('base64url');await client.query('INSERT INTO event_webhooks(id,event_id,url,secret,events,created_by) VALUES($1,$2,$3,$4,$5,$6)',[id,req.params.id,parsed.value.url,encSecret(secret),JSON.stringify(parsed.value.events),req.auth.sub||null]);
  await recordEventActivity(client,req.params.id,null,req.auth.sub||null,'webhook_created');await client.query('COMMIT');
  res.status(201).json({id,url:parsed.value.url,events:parsed.value.events,state:'active',secret});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));

app.patch('/api/admin/events/:id/webhooks/:webhookId',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const current=(await q('SELECT * FROM event_webhooks WHERE id=$1 AND event_id=$2',[req.params.webhookId,req.params.id])).rows[0];if(!current)return res.status(404).json({error:'找不到 Webhook。'});
 const state=req.body?.state??current.state;if(!['active','paused'].includes(state))return res.status(400).json({error:'Webhook 狀態不正確。'});
 const parsed=normalizeWebhook({url:req.body?.url??current.url,events:req.body?.events??current.events},{allowLoopback:EVENT_WEBHOOK_ALLOW_LOOPBACK});if(parsed.error)return res.status(400).json({error:parsed.error});
 await eventMutation(req,req.params.id,'webhook_updated','UPDATE event_webhooks SET url=$3,events=$4,state=$5,updated_at=now() WHERE id=$1 AND event_id=$2',[current.id,req.params.id,parsed.value.url,JSON.stringify(parsed.value.events),state]);
 res.json({ok:true,id:current.id,url:parsed.value.url,events:parsed.value.events,state});
}));

app.delete('/api/admin/events/:id/webhooks/:webhookId',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const result=await eventMutation(req,req.params.id,'webhook_deleted','DELETE FROM event_webhooks WHERE id=$1 AND event_id=$2',[req.params.webhookId,req.params.id]);if(!result.rowCount)return res.status(404).json({error:'找不到 Webhook。'});res.json({ok:true});
}));

app.post('/api/admin/events/:id/webhooks/:webhookId/test',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const client=await pool.connect();try{await client.query('BEGIN');
  const hook=(await client.query('SELECT id FROM event_webhooks WHERE id=$1 AND event_id=$2',[req.params.webhookId,req.params.id])).rows[0];if(!hook){await client.query('ROLLBACK');return res.status(404).json({error:'找不到 Webhook。'});}
  const event=(await client.query('SELECT id,slug,title,starts_at,ends_at,status FROM events WHERE id=$1',[req.params.id])).rows[0],id=uid('whd_');
  await client.query('INSERT INTO event_webhook_deliveries(id,webhook_id,event_id,event_type,payload) VALUES($1,$2,$3,$4,$5)',[id,hook.id,req.params.id,'webhook.test',JSON.stringify({type:'webhook.test',id:uid('evt_'),occurred_at:new Date().toISOString(),data:{event}})]);await client.query('COMMIT');res.status(202).json({ok:true,delivery_id:id});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));

app.get('/api/integrations/events/:id',eventSessionOrKey,requireDb,wrap(async(req,res)=>{
 const event=(await q(`SELECT e.id,e.slug,e.title,e.description,e.location,e.starts_at,e.ends_at,e.capacity,e.visibility,e.status,e.translations,e.event_details,e.tickets,e.registration_settings,
   COALESCE((SELECT COUNT(*) FROM event_attendees a JOIN event_regs r ON r.id=a.registration_id LEFT JOIN event_ticket_orders o ON o.id=a.order_id WHERE r.event_id=e.id AND r.status='registered' AND (a.order_id IS NULL OR o.status='registered')),0)::int AS registered,
   COALESCE((SELECT COUNT(*) FROM event_attendees a JOIN event_regs r ON r.id=a.registration_id LEFT JOIN event_ticket_orders o ON o.id=a.order_id WHERE r.event_id=e.id AND r.status='registered' AND (a.order_id IS NULL OR o.status='registered') AND a.checked_in_at IS NOT NULL),0)::int AS checked_in
   FROM events e WHERE e.id=$1`,[req.params.id])).rows[0];
 if(!event)return res.status(404).json({error:'找不到活動。'});res.json({event});
}));

app.post('/api/admin/events', auth, requireDb, eventEditor, wrap(async (req, res) => {
  let b = req.body || {};
  if (req.auth.posAdmin && b.id) {
    const current = (await q('SELECT title,description,location,starts_at,ends_at,capacity,price_twd,visibility,status FROM events WHERE id=$1',[b.id])).rows[0];
    if (!current) return res.status(404).json({ error: '找不到活動。' });
    if (current.status === '已取消') return res.status(409).json({error:'已取消的活動無法透過 POS 修改。'});
    b = { ...current, ...b };
  }
  if(!b.id && req.auth.role !== 'admin' && !req.auth.can_create_events) return res.status(403).json({error:'你只能管理受邀活動；建立新活動需要平台授權。'});
  const parsed = normalizeEventInput(b);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const v = parsed.value;
  // 外部報名網址只由平台管理員設定：空字串＝站內報名；私人（closed）活動不受影響。
  const regUrl = req.auth.role === 'admin' && b.id && typeof b.registration_url === 'string' ? b.registration_url.trim() : undefined;
  if (regUrl && !safeHttpUrl(regUrl)) return res.status(400).json({ error: '外部報名網址須為有效的 HTTP 或 HTTPS 網址。' });
  // Ownership is assigned by the platform, never trusted from an organizer payload.
  const owner = req.auth.role !== 'admin' || b.owner_id === undefined ? undefined : b.owner_id || null;
  if (owner && !(await q(`SELECT 1 FROM users WHERE id=$1`,[owner])).rowCount) return res.status(400).json({error:'找不到指定的活動負責人。'});
  try {
    if (b.id) {
      const client=await pool.connect();
      try{await client.query('BEGIN');
      const old=(await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE',[b.id])).rows[0];
      if(!old){await client.query('ROLLBACK');return res.status(404).json({error:'找不到活動。'});}
      if(req.auth.role!=='admin'&&['pending','rejected'].includes(old.review_status)&&(v.status!=='草稿'||+new Date(v.startsAt)!==+old.starts_at||+new Date(v.endsAt)!==+old.ends_at||v.location!==old.location)){
        await client.query('ROLLBACK');return res.status(409).json({error:'這場活動的場地申請尚未通過：可先準備內容，但不能公開，也不能改時間與地點。需要調整請聯絡言文字。'});}
      const slug=v.slug||old.slug;
      const updated=await client.query(
        `UPDATE events SET slug=$2,title=$3,description=$4,location=$5,starts_at=$6,ends_at=$7,
           capacity=$8,price_twd=$9,visibility=$10,status=$11,rich_content=COALESCE((SELECT jsonb_object_agg(key,value) FROM jsonb_each(rich_content) WHERE CASE WHEN key='zh' THEN description IS NOT DISTINCT FROM $4 ELSE $12::jsonb IS NULL OR translations->key->>'description' IS NOT DISTINCT FROM $12::jsonb->key->>'description' END),'{}'::jsonb),translations=COALESCE($12::jsonb,translations),owner_id=CASE WHEN $13 THEN $14::text ELSE owner_id END WHERE id=$1 AND ($15::text IS NULL OR owner_id=$15 OR EXISTS(SELECT 1 FROM event_hosts h WHERE h.event_id=events.id AND h.email=lower($16) AND h.can_manage=true))`,
        [b.id, slug, v.title, v.description, v.location, v.startsAt, v.endsAt,
          v.capacity, old.price_twd, v.visibility, v.status, v.translations ? JSON.stringify(v.translations) : null, owner !== undefined, owner ?? null, req.auth.role === 'organizer' ? req.auth.sub : null, req.auth.email || null]
      );
      if(!updated.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'找不到可管理的活動。'});}
      if(regUrl!==undefined)await client.query(`UPDATE events SET registration_url=$2,registration_mode=CASE WHEN $2='' THEN 'native' ELSE 'external' END WHERE id=$1 AND registration_mode<>'closed'`,[b.id,safeHttpUrl(regUrl)]);
      if(old.slug!==slug)await client.query(`INSERT INTO event_slug_redirects(old_slug,event_id) VALUES($1,$2) ON CONFLICT(old_slug) DO UPDATE SET event_id=EXCLUDED.event_id,created_at=now()`,[old.slug,b.id]);
      const updateId=await recordEventActivity(client,b.id,null,req.auth.sub||null,'event_updated');
      const event=(await client.query('SELECT * FROM events WHERE id=$1',[b.id])).rows[0],notification=await require('./lib/event-mailer').queueEventUpdate((sql,args)=>client.query(sql,args),{previous:old,event,origin:APP_BASE,emailEnabled:!!process.env.RESEND_API_KEY,updateId});
      await client.query('COMMIT');
      const notice=!notification.changes.length?'已更新活動。':notification.recipients===0?'已更新活動；目前沒有已報名來賓需要通知。':notification.deliveries>0?`已更新活動；已為 ${notification.recipients} 位來賓排入活動更新與行事曆通知。`:`已更新活動；通知服務尚未設定或來賓沒有可用通路，${notification.recipients} 位已報名來賓尚未收到更新。`;
      return res.json({ok:true,id:b.id,slug,notice,notification_recipients:notification.recipients,notification_deliveries:notification.deliveries,critical_changes:notification.changes,redirected_from:old.slug!==slug?old.slug:null});
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }
    const id = uid('e_');
    const slug = v.slug || `${eventSlug(v.title) || 'event'}-${crypto.randomBytes(3).toString('hex')}`;
    await eventMutation(req,id,'event_created',
      `INSERT INTO events (id,slug,title,description,location,starts_at,ends_at,capacity,price_twd,visibility,status,translations,owner_id,tickets)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id, slug, v.title, v.description, v.location, v.startsAt, v.endsAt,
        v.capacity, v.priceTwd, v.visibility, v.status, JSON.stringify(v.translations || {}), owner === undefined ? req.auth.sub : owner, '[]']
    );
    res.json({ ok: true, id, slug });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: '活動網址代稱已被使用。' });
    throw e;
  }
}));

/** 會員活動票款帳（規格 §4.7）：逐筆付款拆出票價、場地茶飲費、稅金與已退款；撥款基數只算票價。
 *  退款先沖票價（保守，不會多撥）；整張已退（含自行退票扣手續費後退完）的票不計入撥款。金額單位：元。 */
async function eventTicketLedger(client,eventId){
 const rows=(await client.query(`SELECT r.amount_paid AS paid,r.venue_fee_twd AS venue,r.refund_fee_twd AS kept,COALESCE((r.tax_snapshot->>'tax_twd')::int,0) AS tax,r.ticket_snapshot AS snap,r.quantity AS qty,r.id AS rid,
   COALESCE((SELECT SUM(f.amount) FROM event_refunds f WHERE f.payment_intent=r.stripe_payment_intent_id AND f.status='succeeded'),0)::bigint/100 AS refunded
   FROM event_regs r WHERE r.event_id=$1 AND r.amount_paid>0 AND r.stripe_payment_intent_id IS NOT NULL
  UNION ALL SELECT o.amount_paid,o.venue_fee_twd,0,COALESCE((o.tax_snapshot->>'tax_twd')::int,0),o.ticket_snapshot,o.quantity,r.id,
   COALESCE((SELECT SUM(f.amount) FROM event_refunds f WHERE f.payment_intent=o.stripe_payment_intent_id AND f.status='succeeded'),0)::bigint/100
   FROM event_ticket_orders o JOIN event_regs r ON r.id=o.registration_id WHERE r.event_id=$1 AND o.amount_paid>0 AND o.stripe_payment_intent_id IS NOT NULL`,[eventId])).rows;
 // 分潤（lib/revenue-share.js）：沒設定＝主辦 100%、不扣餐飲額度，結果與舊公式（票價實收−退款）×90% 相同
 const ev=(await client.query('SELECT tickets,registration_settings FROM events WHERE id=$1',[eventId])).rows[0]||{};
 const share=revenueShare.shareOf(ev.registration_settings);
 return revenueShare.ledger(rows.map(row=>({paid:row.paid,venue:row.venue,tax:row.tax,kept:row.kept,refunded:row.refunded,credit:eventCredits.creditFor({ticket_snapshot:row.snap,quantity:row.qty},ev.tickets)})),share);
}

/** 活動結束後自動建立待撥款（scheduled，due_on＝結束日隔天起算第 10 個工作日）。只處理會員活動，冪等：每場活動只有一筆 kind='auto'。
 *  金額＝（票價實收−已退款）×90%，扣掉管理員已手動排定／已撥的金額，再扣抵同一主辦人尚未扣款的手續費扣款（金額足夠才扣）。 */
// 已辦完的活動自動改「已結束」：預告／報名中且結束時間已過（沒填結束時間＝開始後 6 小時）。
// 排程每 5 分鐘跑；公開讀取（活動列表、單場、會員 state）前也以 60 秒節流補跑一次，不必等排程。
async function closeEndedEvents(){
 const ended=(await q(`UPDATE events SET status='已結束' WHERE status IN ('預告','報名中') AND COALESCE(ends_at,starts_at+interval '6 hours')<=now() RETURNING id`)).rows;
 for(const {id} of ended){try{await q('INSERT INTO event_activity(event_id,action) VALUES($1,$2)',[id,'event_ended_auto']);}catch(e){console.warn('[event-auto-end] activity',e.message);}}
 if(ended.length){snapshotCache={at:0,value:null,pending:null};console.log('[event-auto-end] 已結束',ended.length,'場');}
 return ended.length;
}
const autoEndEvents=cronJobs.createLazyReloader({reload:()=>closeEndedEvents().catch(e=>console.error('[event-auto-end]',e.message)),ttlMs:60000});
async function scheduleEndedEventSettlements(){
 const due=(await q(`SELECT e.id FROM events e WHERE (e.review_status IS NOT NULL OR e.registration_settings ? 'revenue_share') AND e.status<>'已取消' AND e.ends_at<=now() AND e.ends_at>now()-interval '120 days'
   AND NOT EXISTS(SELECT 1 FROM event_settlements s WHERE s.event_id=e.id AND s.kind='auto')
   AND EXISTS(SELECT 1 FROM event_regs r WHERE r.event_id=e.id AND r.amount_paid>0) ORDER BY e.ends_at LIMIT 50`)).rows;
 let created=0;
 for(const {id} of due){
  const client=await pool.connect();
  try{await client.query('BEGIN');
   const event=(await client.query('SELECT id,owner_id,ends_at FROM events WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!event||(await client.query("SELECT 1 FROM event_settlements WHERE event_id=$1 AND kind='auto'",[id])).rowCount){await client.query('ROLLBACK');continue;}
   // 退款處理中就先不結算，下次排程再看
   if((await client.query("SELECT 1 FROM event_regs WHERE event_id=$1 AND status='refund_pending' LIMIT 1",[id])).rowCount){await client.query('ROLLBACK');continue;}
   const ledger=await eventTicketLedger(client,id),manual=Number((await client.query("SELECT COALESCE(SUM(amount_twd),0)::bigint AS n FROM event_settlements WHERE event_id=$1 AND status IN ('scheduled','paid')",[id])).rows[0].n);
   let amount=ledger.settlement_twd-manual;const notes=[ledger.host_pct!==100||ledger.deduct_dining_credit?`自動結算（分潤）：票價實收 NT$${ledger.ticket_gross_twd}－已退款 NT$${ledger.ticket_refunded_twd}${ledger.dining_credit_twd?`－餐飲額度 NT$${ledger.dining_credit_twd}`:''}＝NT$${ledger.shareable_twd}，×90%×主辦 ${ledger.host_pct}%＝NT$${ledger.settlement_twd}；撥款方式：${ledger.payout==='wallet'?'累積到主辦人會員錢包':'匯款'}${ledger.invoice_required?'（需主辦方開立發票）':''}`:`自動結算：票價實收 NT$${ledger.ticket_gross_twd}－已退款 NT$${ledger.ticket_refunded_twd}，×90%＝NT$${ledger.settlement_twd}`];
   if(manual)notes.push(`扣除已排定／已撥 NT$${manual}`);
   const charges=event.owner_id?(await client.query("SELECT id,amount_twd,event_id FROM event_host_charges WHERE user_id=$1 AND status='pending' AND event_id<>$2 ORDER BY created_at FOR UPDATE",[event.owner_id,id])).rows:[],deducted=[];
   for(const c of charges)if(c.amount_twd<amount){amount-=c.amount_twd;deducted.push(c);notes.push(`扣抵手續費 NT$${c.amount_twd}（活動 ${c.event_id} 取消）`);}
   if(amount<=0){await client.query('ROLLBACK');continue;}
   const sid=uid('settlement_'),dueOn=venueFees.taiwanBusinessDayAfter(event.ends_at,venueFees.PAYOUT_BUSINESS_DAYS);
   await client.query("INSERT INTO event_settlements(id,event_id,amount_twd,due_on,note,created_by,kind) VALUES($1,$2,$3,$4,$5,'system','auto')",[sid,id,amount,dueOn,notes.join('；').slice(0,1000)]);
   for(const c of deducted)await client.query("UPDATE event_host_charges SET status='deducted',settlement_id=$2,updated_at=now() WHERE id=$1",[c.id,sid]);
   await client.query("INSERT INTO event_activity(event_id,actor_id,action) VALUES($1,NULL,'settlement_scheduled')",[id]);
   await client.query('COMMIT');created++;
  }catch(e){await client.query('ROLLBACK');if(e.code!=='23505')console.error('[event-settlements]',id,e.message);}finally{client.release();}
 }
 return created;
}


/* ---- 活動當日餐飲額度（lib/event-credits.js，KK 2026-12-28）----
   排程 event-credits 每 5 分鐘：
   1) 活動開始前 3 小時起，替 registered 報名入帳（kind=event_credit，ref＝報名id:v票券版本，冪等）
   2) 已入帳但報名已退票／取消／逾期 → 收回剩餘（event_credit_void）
   3) 過了可用期限 → 收回剩餘（event_credit_expire）
   寫入一律鎖會員（與結帳扣款同一把 advisory lock），金額由流水重播算出，不另存餘額。 */
async function grantOrCloseCredit({userId,reg,event,mode,now}){
 const client=await pool.connect();
 try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,3))',[userId]);
  const before=await walletRowsFor(client,userId);let rec=null;
  if(mode==='grant'){const amount=eventCredits.creditFor(reg,event.tickets);const win=eventCredits.creditWindow(event);rec=eventCredits.applyGrant(before,{userId,reg,amount,eventTitle:event.title,at:now});if(rec)rec.expires_at=win?.expires_at||null;}
  else rec=eventCredits.applyClose(before,{userId,ref:eventCredits.creditRef(reg),kind:mode==='void'?'event_credit_void':'event_credit_expire',eventTitle:event.title,at:now});
  if(rec)await client.query(`INSERT INTO wallet_ledger(id,user_id,kind,delta,brand,ref_type,ref_id,reason,operator_id,operator_name,actor,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[rec.id,rec.user_id,rec.kind,rec.delta,'',rec.ref_type,rec.ref_id,rec.reason,null,'',rec.actor,rec.created_at,rec.expires_at||null]);
  await client.query('COMMIT');return rec;
 }catch(e){await client.query('ROLLBACK').catch(()=>{});if(e.code==='23505')return null;throw e;}finally{client.release();}
}
async function syncEventCredits(now=new Date()){
 const out={granted:0,voided:0,expired:0};
 // 1) 入帳：活動有任何票種設了額度、開始前 3 小時內到期限前、報名 registered、還沒入過這個票券版本
 const due=(await q(`SELECT r.id,r.user_id,r.quantity,r.ticket_version,r.ticket_snapshot,e.id AS event_id,e.title,e.starts_at,e.ends_at,e.tickets
   FROM event_regs r JOIN events e ON e.id=r.event_id
   WHERE r.status='registered' AND r.user_id IS NOT NULL AND e.status<>'已取消' AND e.starts_at IS NOT NULL
   AND e.starts_at-interval '3 hours'<=$1 AND e.starts_at>$1-interval '2 days'
   AND EXISTS(SELECT 1 FROM jsonb_array_elements(e.tickets) t WHERE COALESCE((t->>'dining_credit_twd')::int,0)>0)
   AND NOT EXISTS(SELECT 1 FROM wallet_ledger w WHERE w.kind='event_credit' AND w.ref_id=r.id||':v'||GREATEST(1,COALESCE(r.ticket_version,1)))
   ORDER BY e.starts_at LIMIT 300`,[now])).rows;
 for(const row of due){const event={id:row.event_id,title:row.title,starts_at:row.starts_at,ends_at:row.ends_at,tickets:row.tickets};const win=eventCredits.creditWindow(event);if(!win||Date.parse(win.expires_at)<=+now)continue;
  try{if(await grantOrCloseCredit({userId:row.user_id,reg:row,event,mode:'grant',now}))out.granted++;}catch(e){console.error('[event-credits] 入帳失敗',row.id,e.message);}}
 // 2) 退票收回、3) 到期收回：找出已入帳、尚未收回的額度
 const toClose=(await q(`SELECT w.user_id,w.ref_id,w.expires_at,r.id,r.status,r.ticket_version,e.title FROM wallet_ledger w
   JOIN event_regs r ON r.id=split_part(w.ref_id,':',1) JOIN events e ON e.id=r.event_id
   WHERE w.kind='event_credit' AND NOT EXISTS(SELECT 1 FROM wallet_ledger x WHERE x.kind IN ('event_credit_expire','event_credit_void') AND x.ref_id=w.ref_id)
   AND (r.status<>'registered' OR w.ref_id<>r.id||':v'||GREATEST(1,COALESCE(r.ticket_version,1)) OR w.expires_at<=$1 OR e.status='已取消') LIMIT 300`,[now])).rows;
 for(const row of toClose){
  const expired=row.expires_at&&Date.parse(row.expires_at)<=+now;
  const mode=expired?'expire':'void';
  const reg={id:row.ref_id.split(':')[0],ticket_version:Number(row.ref_id.split(':v')[1])||1};
  try{if(await grantOrCloseCredit({userId:row.user_id,reg,event:{title:row.title},mode,now}))out[mode==='void'?'voided':'expired']++;}catch(e){console.error('[event-credits] 收回失敗',row.ref_id,e.message);}
 }
 return out;
}

/** 主辦人撥款帳戶：本人只看得到末 4 碼；完整帳號只回給平台管理員。 */
async function payoutAccountOf(userId,{full=false}={}){
 const row=(await q('SELECT account_name,bank_code,account_number_enc,account_last4,updated_at FROM member_payout_accounts WHERE user_id=$1',[userId])).rows[0];
 if(!row)return null;
 return {account_name:row.account_name,bank_code:row.bank_code,account_number_masked:'*'.repeat(6)+row.account_last4,account_last4:row.account_last4,...(full?{account_number:decPII(row.account_number_enc)}:{}),updated_at:row.updated_at};
}
function normalizePayoutAccount(body){
 const name=typeof body?.account_name==='string'?body.account_name.trim():'',bank=typeof body?.bank_code==='string'?body.bank_code.trim():'',number=typeof body?.account_number==='string'?body.account_number.replace(/[\s-]/g,''):'';
 if(!name||name.length>60||name.includes('\0'))return {error:'請填寫戶名（60 字以內）。'};
 if(!/^\d{3}$/.test(bank))return {error:'銀行代碼為 3 碼數字。'};
 if(!/^\d{10,16}$/.test(number))return {error:'帳號為 10–16 碼數字。'};
 return {value:{account_name:name,bank_code:bank,account_number:number}};
}
const hasPayoutAccount=async userId=>!!userId&&(await q('SELECT 1 FROM member_payout_accounts WHERE user_id=$1',[userId])).rowCount>0;

app.get('/api/me/payout-account',auth,requireDb,wrap(async(req,res)=>{
 if(!req.auth.sub)return res.status(403).json({error:'請使用個人帳號登入。'});
 res.set('Cache-Control','no-store');res.json({account:await payoutAccountOf(req.auth.sub)});
}));
app.put('/api/me/payout-account',auth,requireDb,wrap(async(req,res)=>{
 if(!req.auth.sub)return res.status(403).json({error:'請使用個人帳號登入。'});
 const parsed=normalizePayoutAccount(req.body);if(parsed.error)return res.status(400).json({error:parsed.error});const v=parsed.value;
 await q(`INSERT INTO member_payout_accounts(user_id,account_name,bank_code,account_number_enc,account_last4,updated_at) VALUES($1,$2,$3,$4,$5,now())
   ON CONFLICT(user_id) DO UPDATE SET account_name=EXCLUDED.account_name,bank_code=EXCLUDED.bank_code,account_number_enc=EXCLUDED.account_number_enc,account_last4=EXCLUDED.account_last4,updated_at=now()`,
  [req.auth.sub,v.account_name,v.bank_code,encSecret(v.account_number),v.account_number.slice(-4)]);
 res.set('Cache-Control','no-store');res.json({ok:true,account:await payoutAccountOf(req.auth.sub)});
}));
app.get('/api/admin/users/:id/payout-account',auth,adminOnly,requireDb,wrap(async(req,res)=>{
 res.set('Cache-Control','no-store');res.json({account:await payoutAccountOf(req.params.id,{full:true})});
}));

function notifyMemberEventCancelled(n,reason){
 const lines=[`會員活動已取消：${n.event.title}`,`活動時間：${fmtTaipei(n.event.starts_at)}（取消時距活動 ${n.days} 日）`,`取消者：${n.actor}`,`原因：${reason}`,''];
 if(n.pendingPlatformRefunds)lines.push(`待平台退款：${n.pendingPlatformRefunds} 筆已付款報名，請到票款紀錄逐筆全額退款（含場地茶飲費，非消費者因素不收手續費）。`);
 if(n.hostCharge)lines.push(`主辦人手續費扣款：NT$${n.hostCharge}（已售票款 NT$${n.ticketGross} × 10%），已記入 event_host_charges，將從主辦人之後的撥款扣除。`);
 if(n.privateFee)lines.push(`場地費：已收 NT$${n.privateFee.paid_twd}，依取消規則應退 NT$${n.privateFee.refund_twd}（14 日前全退、8–13 日退 50%、7 日內不退；不可抗力全退），請到 Stripe 退回原付款卡。`);
 lines.push('',`票款紀錄：${ADMIN_BASE}/admin/events`);
 sendMailQuietly({to:NOTIFY_EMAIL,subject:`[活動取消] ${n.event.title}${n.pendingPlatformRefunds?`｜待退款 ${n.pendingPlatformRefunds} 筆`:''}`,text:lines.join('\n')});
}

async function eventSettlementSummary(client,eventId){
 const row=(await client.query(`WITH payment_rows AS (
   SELECT stripe_payment_intent_id AS payment_intent,amount_paid FROM event_regs WHERE event_id=$1 AND amount_paid>0
   UNION ALL SELECT snapshot->>'stripe_payment_intent_id',CASE WHEN snapshot->>'amount_paid' ~ '^[0-9]+$' THEN (snapshot->>'amount_paid')::integer ELSE 0 END FROM event_registration_history WHERE event_id=$1
   UNION ALL SELECT o.stripe_payment_intent_id,o.amount_paid FROM event_ticket_orders o JOIN event_regs r ON r.id=o.registration_id WHERE r.event_id=$1 AND o.amount_paid>0
  ),paid AS (SELECT payment_intent,MAX(amount_paid)::integer AS amount_paid FROM payment_rows WHERE payment_intent IS NOT NULL GROUP BY payment_intent)
  SELECT COALESCE((SELECT SUM(amount_paid) FROM paid),0)::bigint AS gross_twd,
   COALESCE((SELECT SUM(f.amount)/100 FROM event_refunds f JOIN paid p ON p.payment_intent=f.payment_intent WHERE f.status='succeeded'),0)::bigint AS refunded_twd,
   COALESCE((SELECT SUM(amount_twd) FROM event_settlements WHERE event_id=$1 AND status='scheduled'),0)::bigint AS scheduled_twd,
   COALESCE((SELECT SUM(amount_twd) FROM event_settlements WHERE event_id=$1 AND status='paid'),0)::bigint AS settled_twd`,[eventId])).rows[0];
 const summary=Object.fromEntries(Object.entries(row).map(([key,value])=>[key,Number(value)]));
 summary.net_collected_twd=summary.gross_twd-summary.refunded_twd;
 summary.available_twd=summary.net_collected_twd-summary.scheduled_twd-summary.settled_twd;
 return summary;
}

app.get('/api/admin/events/:id/payments',auth,requireDb,eventEditor,wrap(async(req,res)=>{
  const payments=(await q(`SELECT r.id AS registration_id,u.name,u.email,r.status,r.amount_due,r.amount_paid,r.tax_snapshot,
    r.stripe_payment_intent_id,r.stripe_refund_id,r.refund_status,r.paid_at,r.refunded_at,COALESCE((SELECT jsonb_agg(f ORDER BY f.created_at) FROM event_refunds f WHERE f.payment_intent=r.stripe_payment_intent_id),'[]') AS refunds
    FROM event_regs r JOIN users u ON u.id=r.user_id
    WHERE r.event_id=$1 AND (r.amount_due>0 OR r.amount_paid>0)
    ORDER BY r.created_at DESC`,[req.params.id])).rows;
  const historical=(await q(`SELECT h.snapshot,u.name,u.email,COALESCE((SELECT jsonb_agg(f ORDER BY f.created_at) FROM event_refunds f WHERE f.payment_intent=h.snapshot->>'stripe_payment_intent_id'),'[]') AS refunds FROM event_registration_history h JOIN users u ON u.id=h.user_id WHERE h.event_id=$1 AND ((h.snapshot->>'amount_paid')::integer>0 OR (h.snapshot->>'amount_due')::integer>0) ORDER BY h.id DESC`,[req.params.id])).rows.map(h=>({...h.snapshot,registration_id:h.snapshot.id,name:h.name,email:h.email,refunds:h.refunds,historical:true}));
  const additional=(await q(`SELECT r.id AS registration_id,o.id AS order_id,u.name,u.email,o.status,o.amount_due,o.amount_paid,o.tax_snapshot,o.stripe_payment_intent_id,o.paid_at,COALESCE((SELECT jsonb_agg(f ORDER BY f.created_at) FROM event_refunds f WHERE f.payment_intent=o.stripe_payment_intent_id),'[]') AS refunds FROM event_ticket_orders o JOIN event_regs r ON r.id=o.registration_id JOIN users u ON u.id=r.user_id WHERE r.event_id=$1 ORDER BY o.created_at DESC`,[req.params.id])).rows;
  const settlements=(await q(`SELECT id,amount_twd,status,due_on::text AS due_on,reference,note,paid_at,created_at,updated_at FROM event_settlements WHERE event_id=$1 ORDER BY created_at DESC`,[req.params.id])).rows;
  const settlement_summary=await eventSettlementSummary({query:q},req.params.id);
  // 會員活動：代收金流手續費 10%、預計撥款（金額與日期）、撥款帳戶是否已設定、主辦人手續費扣款
  const feeEvent=(await q('SELECT owner_id,ends_at,review_status FROM events WHERE id=$1',[req.params.id])).rows[0];
  const shareSet=!!(await q("SELECT 1 FROM events WHERE id=$1 AND registration_settings ? 'revenue_share'",[req.params.id])).rowCount;
  const member=feeEvent?.review_status!=null||shareSet,ledger=member?await eventTicketLedger({query:q},req.params.id):null;
  const payout=member?{fee_rate:venueFees.FEE_RATE,ticket_ledger:ledger,revenue_share:{host_pct:ledger.host_pct,deduct_dining_credit:ledger.deduct_dining_credit,payout:ledger.payout,invoice_required:ledger.invoice_required},estimated_payout_twd:ledger.settlement_twd,
    expected_payout_on:feeEvent.ends_at?venueFees.taiwanBusinessDayAfter(feeEvent.ends_at,venueFees.PAYOUT_BUSINESS_DAYS):null,
    payout_account_set:await hasPayoutAccount(feeEvent.owner_id),
    host_charges:(await q('SELECT id,kind,amount_twd,status,note,created_at FROM event_host_charges WHERE event_id=$1 ORDER BY created_at',[req.params.id])).rows}:{};
  res.json({...payout,collector:'言文字',currency:'TWD',can_refund:req.auth.role==='admin',can_manage_settlement:req.auth.role==='admin',settlement_status:settlements.some(row=>row.status==='scheduled')?'scheduled':settlements.some(row=>row.status==='paid')?'paid':'none',settlement_summary,settlements,payments:[...payments,...historical,...additional]});
}));



/* 活動統一點餐桌（KK 12/28，sciwork）：管理員或活動主辦替活動開一張「統一送單」的桌，回點餐 QR 網址給主辦轉發給參加者。
   參加者掃 QR 登入會員點餐，按送出＝確認；櫃檯在 POS 這桌按「出餐」整批送進廚房、一次出餐；結帳時各自用會員錢包（含活動餐飲額度）付款。
   body { table（英數 1–8 字，預設 EV+日期）, venue（CAFE｜BAR，預設依時段）}；同桌號已開就沿用並轉成統一點餐。 */
app.post('/api/admin/events/:id/batch-table',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const ev=(await q('SELECT id,title,starts_at FROM events WHERE id=$1',[req.params.id])).rows[0];if(!ev)return res.status(404).json({error:'找不到活動。'});
 const day=ev.starts_at?new Date(Date.parse(ev.starts_at)+8*3600e3).toISOString().slice(5,10).replace('-',''):'';
 const table=String(req.body?.table||('EV'+day)).trim().toUpperCase();if(!/^[A-Z0-9-]{1,8}$/.test(table))return res.status(400).json({error:'桌號只能用英數字與 -，最長 8 字。'});
 const venue=['CAFE','BAR'].includes(req.body?.venue)?req.body.venue:tableOrders.orderVenueOf(null,ev.starts_at?new Date(ev.starts_at):new Date());
 const label=String(ev.title||'').slice(0,80);
 const client=await pool.connect();let s;
 try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['table:'+table]);
  s=(await client.query("SELECT id,table_no,created_at FROM table_sessions WHERE table_no=$1 AND status='open' ORDER BY created_at DESC LIMIT 1",[table])).rows[0];
  if(s)await client.query('UPDATE table_sessions SET batch_hold=true,batch_label=$2,updated_at=now() WHERE id=$1',[s.id,label]);
  else s=(await client.query('INSERT INTO table_sessions(id,table_no,opened_by_staff_name,party_votes,venue,batch_hold,batch_label) VALUES($1,$2,$3,$4,$5,true,$6) RETURNING id,table_no,created_at',[uid('ts_'),table,'活動統一點餐',JSON.stringify(tableOrders.partySetByPos({},1)),venue,label])).rows[0];
  await client.query("INSERT INTO event_activity(event_id,actor_id,action) VALUES($1,$2,'batch_table_opened')",[ev.id,req.auth.sub||null]);
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
 lineService.notifyStaff(`🍽️ 活動統一點餐桌 ${s.table_no} 已開（${label}）：客人送出的品項不會直接進廚房，請在 POS 這桌按「出餐」整批送出`);
 res.json({ok:true,session_id:s.id,table:s.table_no,venue,qr_url:tableOrders.sessionUrl(tableOrders.orderBase(venue,s.created_at),s.id,SECRET)});
}));

/* 分潤設定（lib/revenue-share.js）：只限平台管理員，屬金流承諾；body { host_pct, deduct_dining_credit, payout:'bank'|'wallet', invoice_required, note } 或 null 清除 */
app.get('/api/admin/events/:id/revenue-share',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const ev=(await q('SELECT tickets,registration_settings FROM events WHERE id=$1',[req.params.id])).rows[0];if(!ev)return res.status(404).json({error:'找不到活動。'});
 const share=revenueShare.shareOf(ev.registration_settings),set=!!ev.registration_settings?.revenue_share;
 const examples=(ev.tickets||[]).filter(t=>t.active).map(t=>({ticket_id:t.id,name:t.name,price_twd:t.price_twd,dining_credit_twd:t.dining_credit_twd||0,host_per_ticket_twd:revenueShare.perTicket({price:t.price_twd,credit:t.dining_credit_twd||0,share})}));
 res.json({set,revenue_share:share,fee_rate:revenueShare.FEE_RATE,examples});
}));
app.post('/api/admin/events/:id/revenue-share',auth,adminOnly,requireDb,wrap(async(req,res)=>{
 if(req.auth.brands)return res.status(403).json({error:'分潤只限言文字平台管理員設定。'});
 let share;try{share=revenueShare.normalizeShare(req.body?.revenue_share===undefined?req.body:req.body.revenue_share);}catch(e){return res.status(400).json({error:e.message});}
 const sql=share?"UPDATE events SET registration_settings=COALESCE(registration_settings,'{}'::jsonb)||jsonb_build_object('revenue_share',$2::jsonb) WHERE id=$1":"UPDATE events SET registration_settings=COALESCE(registration_settings,'{}'::jsonb)-'revenue_share' WHERE id=$1 AND $2::jsonb IS NULL";
 const r=await eventMutation(req,req.params.id,'revenue_share_updated',sql,[req.params.id,share?JSON.stringify(share):null]);if(!r.rowCount)return res.status(404).json({error:'找不到活動。'});
 res.json({ok:true,revenue_share:share});
}));

app.post('/api/admin/events/:id/settlements',auth,adminOnly,requireDb,wrap(async(req,res)=>{
 const amount=Number(req.body?.amount_twd),due=String(req.body?.due_on||''),note=String(req.body?.note||'').trim();
 const dueDate=new Date(due+'T00:00:00Z');if(!Number.isSafeInteger(amount)||amount<=0||!/^\d{4}-\d{2}-\d{2}$/.test(due)||!Number.isFinite(+dueDate)||dueDate.toISOString().slice(0,10)!==due||note.length>1000)return res.status(400).json({error:'請填寫正整數結算金額、有效日期與 1000 字內備註。'});
 const client=await pool.connect();try{await client.query('BEGIN');
  if(!(await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'找不到活動。'});}
  const summary=await eventSettlementSummary(client,req.params.id);if(amount>summary.available_twd){await client.query('ROLLBACK');return res.status(409).json({error:'結算金額超過目前可結算票款。',available_twd:summary.available_twd});}
  const id=uid('settlement_');await client.query("INSERT INTO event_settlements(id,event_id,amount_twd,due_on,note,created_by) VALUES($1,$2,$3,$4,$5,$6)",[id,req.params.id,amount,due,note,req.auth.sub||null]);
  await client.query("INSERT INTO event_activity(event_id,actor_id,action) VALUES($1,$2,'settlement_scheduled')",[req.params.id,req.auth.sub||null]);await client.query('COMMIT');res.json({ok:true,id,status:'scheduled'});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));

app.patch('/api/admin/events/:id/settlements/:settlementId',auth,adminOnly,requireDb,wrap(async(req,res)=>{
 const status=req.body?.status,reference=String(req.body?.reference||'').trim();if(!['paid','cancelled'].includes(status)||reference.length>200||status==='paid'&&!reference)return res.status(400).json({error:'結算只能標記為已撥款或取消；已撥款須填交易參考。'});
 const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[req.params.id]);
  const current=(await client.query('SELECT * FROM event_settlements WHERE id=$1 AND event_id=$2 FOR UPDATE',[req.params.settlementId,req.params.id])).rows[0];if(!current){await client.query('ROLLBACK');return res.status(404).json({error:'找不到結算紀錄。'});}
  if(current.status!== 'scheduled'){await client.query('ROLLBACK');return res.status(409).json({error:'只有待結算紀錄可以核銷或取消。'});}
  await client.query("UPDATE event_settlements SET status=$3,reference=$4,paid_at=CASE WHEN $3='paid' THEN now() ELSE NULL END,updated_at=now() WHERE id=$1 AND event_id=$2",[current.id,req.params.id,status,reference]);
  // 分潤撥款方式＝累積到會員錢包：核銷時把金額入主辦人錢包（ref＝結算 id，冪等），之後社群在店內消費可直接折抵
  if(status==='paid'){const ev=(await client.query('SELECT owner_id,title,registration_settings FROM events WHERE id=$1',[req.params.id])).rows[0];
   if(ev&&revenueShare.shareOf(ev.registration_settings).payout==='wallet'){if(!ev.owner_id){await client.query('ROLLBACK');return res.status(409).json({error:'這場活動沒有負責人，無法撥入會員錢包。'});}
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,3))',[ev.owner_id]);
    await client.query(`INSERT INTO wallet_ledger(id,user_id,kind,delta,brand,ref_type,ref_id,reason,operator_id,operator_name,actor) VALUES($1,$2,'topup',$3,'','settlement',$4,$5,NULL,'',$6) ON CONFLICT DO NOTHING`,[uid('wl_'),ev.owner_id,current.amount_twd,current.id,`活動分潤：${String(ev.title||'').slice(0,150)}`,actorOf(req.auth)||'']);}}
  await client.query('INSERT INTO event_activity(event_id,actor_id,action) VALUES($1,$2,$3)',[req.params.id,req.auth.sub||null,'settlement_'+status]);await client.query('COMMIT');res.json({ok:true,status});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));

app.get('/api/admin/events/:id/feedback',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const feedback=(await q(`SELECT f.rating,f.comment,f.updated_at,u.name,u.email FROM event_feedback f JOIN users u ON u.id=f.user_id WHERE f.event_id=$1 ORDER BY f.updated_at DESC`,[req.params.id])).rows;
 res.json({feedback});
}));

app.get('/api/admin/events/:id/coupons',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const event=(await q('SELECT coupons FROM events WHERE id=$1',[req.params.id])).rows[0];if(!event)return res.status(404).json({error:'找不到活動。'});res.json({coupons:event.coupons});
}));
app.post('/api/admin/events/:id/coupons',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 let coupons;try{coupons=normalizeCoupons(req.body?.coupons);}catch(e){return res.status(400).json({error:e.message});}
 await eventMutation(req,req.params.id,'coupons_updated','UPDATE events SET coupons=$2 WHERE id=$1',[req.params.id,JSON.stringify(coupons)]);res.json({ok:true,coupons});
}));

const UPLOAD_EVENT_DIR=path.join(__dirname,'uploads','events');fs.mkdirSync(UPLOAD_EVENT_DIR,{recursive:true});
const eventCoverUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:0,parts:2}});
app.post('/api/admin/events/:id/cover',auth,requireDb,eventEditor,(req,res)=>{
 eventCoverUpload.single('file')(req,res,async err=>{
  if(err)return res.status(400).json({error:err.message});
  try{
   if(!(await q('SELECT id FROM events WHERE id=$1',[req.params.id])).rowCount)return res.status(404).json({error:'找不到活動。'});
   const file=req.file,invalid=file?assertSocialImageFile({mimetype:file.mimetype,size:file.size}):'請選擇圖片。';
   if(invalid||sniffImageType(file.buffer.subarray(0,12))!==file.mimetype)return res.status(400).json({error:invalid||'圖片內容與格式不符。'});
   const filename='event-'+buildSafeSocialFilename(file.originalname,file.mimetype);let url=await igPublisher.uploadAsset(file.buffer,filename,file.mimetype);
   if(!url){fs.writeFileSync(path.join(UPLOAD_EVENT_DIR,filename),file.buffer);url='/uploads/events/'+filename;}
   await eventMutation(req,req.params.id,'cover_updated',"UPDATE events SET event_details=event_details || jsonb_build_object('cover_url',$2::text) WHERE id=$1",[req.params.id,url]);res.json({url});
  }catch(e){console.error('[event-cover]',e.message);res.status(500).json({error:'封面上傳失敗，請稍後再試。'});}
 });
});

const eventContentUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:1,fields:0,parts:2}});
app.post('/api/admin/events/:id/content/upload',auth,requireDb,eventEditor,(req,res)=>{
 eventContentUpload.single('file')(req,res,async err=>{
  if(err)return res.status(400).json({error:err.code==='LIMIT_FILE_SIZE'?'檔案上限為 10 MB。':'請選擇一個圖片或 PDF 檔案。'});
  let fileType;try{fileType=contentFileType(req.file);}catch(e){return res.status(400).json({error:e.message});}
  try{
   if(!(await q('SELECT id FROM events WHERE id=$1',[req.params.id])).rowCount)return res.status(404).json({error:'找不到活動。'});
   const filename='content-'+crypto.randomBytes(16).toString('hex')+fileType.extension;
   let url=await igPublisher.uploadAsset(req.file.buffer,filename,fileType.contentType);
   if(!url){await fs.promises.writeFile(path.join(UPLOAD_EVENT_DIR,filename),req.file.buffer,{flag:'wx'});url='/uploads/events/'+filename;}
   res.json({url,type:fileType.type,name:String(req.file.originalname||'附件').slice(0,200),size:req.file.size});
  }catch(e){console.error('[event-content-upload]',e.message);res.status(500).json({error:'附件上傳失敗，請稍後再試。'});}
 });
});

app.get('/api/admin/events/:id/embed',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const event=(await q('SELECT embed_origins FROM events WHERE id=$1',[req.params.id])).rows[0];if(!event)return res.status(404).json({error:'找不到活動。'});res.json({origins:event.embed_origins});
}));
app.put('/api/admin/events/:id/embed',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 let origins;try{origins=embedOrigins(req.body?.origins,/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(SITE_BASE));}catch(e){return res.status(400).json({error:e.message});}
 const result=await eventMutation(req,req.params.id,'embed_updated','UPDATE events SET embed_origins=$2 WHERE id=$1',[req.params.id,JSON.stringify(origins)]);if(!result.rowCount)return res.status(404).json({error:'找不到活動。'});res.json({ok:true,origins});
}));

app.get('/api/admin/events/:id/content',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const event=(await q('SELECT rich_content,description,translations FROM events WHERE id=$1',[req.params.id])).rows[0];if(!event)return res.status(404).json({error:'找不到活動。'});res.json(event);
}));
app.post('/api/admin/events/:id/content/preview',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 try{res.json({html:richText(req.body?.html,req.body?.pasted_text)});}catch(e){res.status(400).json({error:e.message});}
}));
app.put('/api/admin/events/:id/content',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const lang=req.body?.lang,text=req.body?.text;if(!['zh','en','ja'].includes(lang)||typeof text!=='string'||text.length>10000)return res.status(400).json({error:'請選擇語系，純文字摘要最多 10000 字。'});
 let html;try{html=richText(req.body?.html);}catch(e){return res.status(400).json({error:e.message});}
 await eventMutation(req,req.params.id,'rich_content_updated',`UPDATE events SET rich_content=rich_content || jsonb_build_object($2::text,$3::text),description=CASE WHEN $2='zh' THEN $4 ELSE description END,translations=translations || jsonb_build_object($2::text,COALESCE(translations->$2,'{}'::jsonb)||jsonb_build_object('description',$4::text)) WHERE id=$1`,[req.params.id,lang,html,text.trim()]);res.json({ok:true,html});
}));
app.post('/api/admin/events/:id/details',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const b=req.body||{},details={};
 if(!['offline','online','hybrid'].includes(b.mode)||typeof b.hide_location!=='boolean')return res.status(400).json({error:'活動形式或地點設定不正確。'});
 details.mode=b.mode;details.hide_location=b.hide_location;
 const theme=b.theme||'minimal',appearance=b.appearance||'light',accent=b.accent||'#FFDE34';
 if(!['minimal','gradient','dots','grid','confetti','emoji','seasonal','polaroid'].includes(theme)||!['light','dark'].includes(appearance)||!/^#[0-9a-fA-F]{6}$/.test(accent))return res.status(400).json({error:'主題或色彩格式不正確。'});
 if(b.show_guest_list!==undefined&&typeof b.show_guest_list!=='boolean')return res.status(400).json({error:'來賓名單開關格式錯誤。'});
 Object.assign(details,{theme,appearance,accent,show_guest_list:b.show_guest_list===true});
 if(b.hide_attendance!==undefined){if(typeof b.hide_attendance!=='boolean')return res.status(400).json({error:'隱藏報名人數開關格式錯誤。'});details.hide_attendance=b.hide_attendance;}// 只在有帶欄位時改，其他後台存檔不會洗掉

 for(const key of ['cover_url','online_url']){
  const value=String(b[key]||'').trim();if(value.length>2000)return res.status(400).json({error:'網址過長。'});
  if(value){let url;try{url=new URL(value,SITE_BASE);}catch{}if(!url||url.protocol!=='https:'&&!(key==='cover_url'&&value.startsWith('/uploads/')))return res.status(400).json({error:'請使用有效 https 網址，或已上傳的封面圖片。'});}
  details[key]=value;
 }
 const email=String(b.contact_email||'').trim();if(email&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254))return res.status(400).json({error:'聯絡 Email 格式不正確。'});details.contact_email=email;
 const saved=await eventMutation(req,req.params.id,'details_updated','UPDATE events SET event_details=event_details || $2::jsonb WHERE id=$1 RETURNING event_details',[req.params.id,JSON.stringify(details)]);if(!saved.rowCount)return res.status(404).json({error:'找不到活動。'});res.json({ok:true,details:saved.rows[0].event_details});
}));
app.get('/api/admin/events/:id/meeting',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const event=(await q('SELECT event_details FROM events WHERE id=$1',[req.params.id])).rows[0];if(!event)return res.status(404).json({error:'找不到活動。'});
 const connected=req.auth.sub?(await q('SELECT provider FROM event_meeting_connections WHERE user_id=$1',[req.auth.sub])).rows.map(row=>row.provider):[];
 res.json({google_meet:{configured:!!(GOOGLE_MEET_CLIENT_ID&&GOOGLE_MEET_CLIENT_SECRET),connected:connected.includes('google-meet')},zoom:{configured:!!(ZOOM_CLIENT_ID&&ZOOM_CLIENT_SECRET),connected:connected.includes('zoom')},meeting:{provider:event.event_details?.meeting_provider||'',kind:event.event_details?.meeting_kind||'',id:event.event_details?.meeting_id||'',pending:event.event_details?.meeting_pending===true,url:event.event_details?.online_url||''}});
}));
app.post('/api/admin/events/:id/meeting/connect',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 if(!req.auth.sub)return res.status(403).json({error:'請先使用個人帳號登入。'});const provider=req.body?.provider||'google-meet';if(!['google-meet','zoom'].includes(provider))return res.status(400).json({error:'線上會議服務不正確。'});
 const configured=provider==='google-meet'?GOOGLE_MEET_CLIENT_ID&&GOOGLE_MEET_CLIENT_SECRET:ZOOM_CLIENT_ID&&ZOOM_CLIENT_SECRET;if(!configured)return res.status(503).json({error:(provider==='zoom'?'Zoom':'Google Meet')+' 整合尚未設定。'});
 const state=signToken({sub:req.auth.sub,p:provider,e:req.params.id,r:String(req.body?.redirect||''),n:crypto.randomBytes(24).toString('hex')},{purpose:'oauth'});
 res.cookie('meeting_oauth_state',state,{httpOnly:true,sameSite:'lax',secure:SITE_BASE.startsWith('https://'),path:'/integrations',maxAge:10*60*1000});
 res.json({url:oauthUrl(provider,{clientId:provider==='zoom'?ZOOM_CLIENT_ID:GOOGLE_MEET_CLIENT_ID,redirectUri:provider==='zoom'?ZOOM_REDIRECT_URI:GOOGLE_MEET_REDIRECT_URI,state})});
}));
app.delete('/api/admin/events/:id/meeting/connection',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 if(!req.auth.sub)return res.status(403).json({error:'請先使用個人帳號登入。'});const provider=req.query.provider||'google-meet';if(!['google-meet','zoom'].includes(provider))return res.status(400).json({error:'線上會議服務不正確。'});await q('DELETE FROM event_meeting_connections WHERE user_id=$1 AND provider=$2',[req.auth.sub,provider]);res.json({ok:true});
}));
app.post('/api/admin/events/:id/meeting/create',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 if(!req.auth.sub)return res.status(403).json({error:'請先使用個人帳號登入。'});
 const event=(await q('SELECT id,title,description,location,starts_at,ends_at,event_details FROM events WHERE id=$1',[req.params.id])).rows[0];if(!event)return res.status(404).json({error:'找不到活動。'});
 const provider=req.body?.provider||'google-meet',requestedKind=req.body?.kind||'meeting';if(!['google-meet','zoom'].includes(provider))return res.status(400).json({error:'線上會議服務不正確。'});if(provider==='zoom'&&!['meeting','webinar'].includes(requestedKind))return res.status(400).json({error:'Zoom 類型不正確。'});
 let access;try{access=await (provider==='zoom'?zoomAccessToken(req.auth.sub):googleMeetAccessToken(req.auth.sub));}catch(error){return res.status(error.status||502).json({error:error.message});}
 const kind=provider==='zoom'&&event.event_details?.meeting_provider==='zoom'&&event.event_details?.meeting_id?(event.event_details.meeting_kind||'meeting'):requestedKind,request=meetingRequest(provider,event,kind),calendarId=event.event_details?.meeting_provider==='google-meet'&&event.event_details?.meeting_id||request.body.id;
 if(provider==='zoom'){
  let response;try{response=event.event_details?.meeting_provider==='zoom'&&event.event_details?.meeting_id
   ?await fetch(`https://api.zoom.us/v2/${event.event_details.meeting_kind==='webinar'?'webinars':'meetings'}/${encodeURIComponent(event.event_details.meeting_id)}`,{signal:AbortSignal.timeout(10000),headers:{authorization:'Bearer '+access}})
   :await fetch(request.url,{signal:AbortSignal.timeout(10000),method:'POST',headers:{authorization:'Bearer '+access,'content-type':'application/json'},body:JSON.stringify(request.body)});}catch{return res.status(502).json({error:'無法確認 Zoom 是否已建立，請先到 Zoom 檢查再重試。'});}
  const data=await response.json().catch(()=>({}));if(!response.ok)return res.status(502).json({error:'Zoom 建立失敗，請確認 Meeting／Webinar 權限與方案後重試。'});const result=meetingResult('zoom',data);if(!result.id||!result.url)return res.status(502).json({error:'Zoom 未回傳可用的加入連結。'});
  const details={...event.event_details,meeting_provider:'zoom',meeting_kind:kind,meeting_id:result.id,meeting_pending:false,online_url:result.url};await eventMutation(req,req.params.id,'zoom_created','UPDATE events SET event_details=$2 WHERE id=$1',[req.params.id,JSON.stringify(details)]);return res.json({ok:true,pending:false,url:result.url});
 }
 let response;if(event.event_details?.meeting_provider==='google-meet'&&event.event_details?.meeting_id){response=await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(calendarId)}`,{signal:AbortSignal.timeout(10000),headers:{authorization:'Bearer '+access}});}else{
  response=await fetch(request.url,{signal:AbortSignal.timeout(10000),method:'POST',headers:{authorization:'Bearer '+access,'content-type':'application/json'},body:JSON.stringify(request.body)});
  if(response.status===409)response=await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(calendarId)}`,{signal:AbortSignal.timeout(10000),headers:{authorization:'Bearer '+access}});
 }
 const data=await response.json().catch(()=>({}));if(!response.ok)return res.status(502).json({error:'Google Meet 建立失敗，請確認行事曆權限後重試。'});
 const result=meetingResult('google-meet',data);if(!result.id)return res.status(502).json({error:'Google Meet 未回傳活動識別碼。'});
 const details={...event.event_details,meeting_provider:'google-meet',meeting_id:result.id,meeting_pending:!result.url};if(result.url)details.online_url=result.url;
 await eventMutation(req,req.params.id,result.url?'google_meet_created':'google_meet_pending','UPDATE events SET event_details=$2 WHERE id=$1',[req.params.id,JSON.stringify(details)]);res.json({ok:true,pending:!result.url,url:result.url||''});
}));
app.post('/api/admin/events/:id/cancel',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 if(req.body?.notify!==undefined&&typeof req.body.notify!=='boolean')return res.status(400).json({error:'通知選項格式不正確。'});
 if(req.body?.refund_paid!==undefined&&typeof req.body.refund_paid!=='boolean')return res.status(400).json({error:'退款選項格式不正確。'});
 if(req.body?.notify&&!process.env.RESEND_API_KEY)return res.status(503).json({error:'寄信服務尚未設定；取消勾選通知後可取消活動。'});
 if(req.body?.refund_paid&&req.auth.role!=='admin')return res.status(403).json({error:'僅言文字平台管理員可從統一收款帳戶退款。'});
 if(req.body?.refund_paid&&!stripe)return res.status(503).json({error:'Stripe 尚未設定，不能自動退款。'});
 const reason=String(req.body?.reason||'').trim();if(!reason||reason.length>1000)return res.status(400).json({error:'請填寫取消原因（最多 1000 字）。'});
 const translations=req.body?.reason_translations??{};if(typeof translations!=='object'||Array.isArray(translations)||Object.keys(translations).some(lang=>!['en','ja'].includes(lang)||typeof translations[lang]!=='string'||translations[lang].length>1000))return res.status(400).json({error:'取消原因翻譯僅支援 en／ja，各最多 1000 字。'});
 if(req.body?.force_majeure!==undefined&&typeof req.body.force_majeure!=='boolean')return res.status(400).json({error:'不可抗力選項格式不正確。'});
 let cancelNotice=null;
 const client=await pool.connect();try{await client.query('BEGIN');
 const event=(await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
 if(!event){await client.query('ROLLBACK');return res.status(404).json({error:'找不到活動。'});}
 if(event.status==='已取消'){await client.query('COMMIT');return res.json({ok:true,already:true});}
 const open=(await client.query("SELECT stripe_session_id FROM event_regs WHERE event_id=$1 AND status='pending_payment' AND stripe_session_id IS NOT NULL UNION ALL SELECT o.stripe_session_id FROM event_ticket_orders o JOIN event_regs r ON r.id=o.registration_id WHERE r.event_id=$1 AND o.status='pending_payment' AND o.stripe_session_id IS NOT NULL",[event.id])).rows;
 if(open.length&&!stripe){await client.query('ROLLBACK');return res.status(503).json({error:'須先連線 Stripe 關閉待付款結帳，再取消活動。'});}
 for(const row of open){const session=await stripe.checkout.sessions.retrieve(row.stripe_session_id);if(session.status==='open')await stripe.checkout.sessions.expire(session.id);}
 const held=(await client.query("SELECT stripe_payment_intent_id FROM event_regs WHERE event_id=$1 AND capture_required=true AND status='pending_approval' AND stripe_payment_intent_id IS NOT NULL FOR UPDATE",[event.id])).rows;
 if(held.length&&!stripe){await client.query('ROLLBACK');return res.status(503).json({error:'須連線 Stripe 解除預授權，再取消活動。'});}
 for(const r of held){const intent=await stripe.paymentIntents.retrieve(r.stripe_payment_intent_id);if(intent.status==='requires_capture')await stripe.paymentIntents.cancel(intent.id);}

 const queued=req.body?.notify?await require('./lib/event-mailer').queueCancellation((sql,args)=>client.query(sql,args),event,reason,APP_BASE,translations):0;
 let refunds=0;
 if(req.body?.refund_paid){
  // 參加者已自行退票（refund_fee_twd>0）的票不再退回扣下的手續費
  const regs=(await client.query('SELECT * FROM event_regs WHERE event_id=$1 AND stripe_payment_intent_id IS NOT NULL AND amount_paid>0 AND refund_fee_twd=0 FOR UPDATE',[event.id])).rows;
  for(const reg of regs){const previous=(await client.query('SELECT * FROM event_refunds WHERE payment_intent=$1',[reg.stripe_payment_intent_id])).rows,amount=refundTotals(reg.amount_paid*100,previous).remaining;if(amount<=0)continue;const key=reg.stripe_payment_intent_id+':cancel-'+event.id,refund=await stripe.refunds.create({payment_intent:reg.stripe_payment_intent_id,amount,metadata:{kind:'event-registration',registration_id:reg.id,event_cancelled:'true'}},{idempotencyKey:'event-refund-'+key});await saveEventRefund(client,reg,refund,key);refunds++;}
  const orders=(await client.query('SELECT o.* FROM event_ticket_orders o JOIN event_regs r ON r.id=o.registration_id WHERE r.event_id=$1 AND o.stripe_payment_intent_id IS NOT NULL AND o.amount_paid>0 FOR UPDATE OF o',[event.id])).rows;
  for(const order of orders){const previous=(await client.query('SELECT * FROM event_refunds WHERE payment_intent=$1',[order.stripe_payment_intent_id])).rows,amount=refundTotals(order.amount_paid*100,previous).remaining;if(amount<=0)continue;const key=order.stripe_payment_intent_id+':cancel-'+event.id,refund=await stripe.refunds.create({payment_intent:order.stripe_payment_intent_id,amount,metadata:{kind:'event-additional-tickets',order_id:order.id,event_cancelled:'true'}},{idempotencyKey:'event-refund-'+key});await saveAdditionalRefund(client,order,refund,key);refunds++;}
 }
 await client.query("UPDATE events SET status='已取消',event_details=event_details || jsonb_build_object('cancellation_reason',$2::text,'cancelled_at',now(),'cancellation_translations',$3::jsonb) WHERE id=$1",[event.id,reason,JSON.stringify(translations)]);
 await recordEventActivity(client,event.id,null,req.auth.sub||null,'event_cancelled');
 // 會員活動（review_status 非 NULL）取消的金流處理（規格 §4.8 A、C）
 let hostCharge=0,pendingPlatformRefunds=0,privateFee=null;
 if(event.review_status!=null){
  const days=event.starts_at?venueFees.daysBefore(new Date(),event.starts_at):0,forceMajeure=req.body?.force_majeure===true&&req.auth.role==='admin';
  // C. 公開活動：活動前 7 日內取消，按已售票款（不含場地茶飲費與稅金、不含已自行退票）10% 記主辦人手續費扣款，從之後的撥款扣除
  const ticketGross=(await eventTicketLedger(client,event.id)).ticket_gross_twd;
  hostCharge=event.visibility==='public'?venueFees.hostCancellationCharge({ticketGross,daysBefore:days,forceMajeure}):0;
  if(hostCharge>0)await client.query(`INSERT INTO event_host_charges(id,event_id,user_id,kind,amount_twd,note) VALUES($1,$2,$3,'cancellation',$4,$5) ON CONFLICT(event_id,kind) DO NOTHING`,
   [uid('hc_'),event.id,event.owner_id,hostCharge,`活動前 ${days} 日取消，已售票款 NT$${ticketGross} × 10%`]);
  // 主辦人不能直接觸發統一收款帳戶退款：有已付款參加者時記一筆「待平台退款」並通知言文字，由管理員到票款紀錄執行全額退款
  if(!req.body?.refund_paid)pendingPlatformRefunds=Number((await client.query(`SELECT (SELECT COUNT(*) FROM event_regs WHERE event_id=$1 AND amount_paid>0 AND stripe_payment_intent_id IS NOT NULL AND status IN ('registered','refund_pending','pending_approval'))+(SELECT COUNT(*) FROM event_ticket_orders o JOIN event_regs r ON r.id=o.registration_id WHERE r.event_id=$1 AND o.amount_paid>0 AND o.status IN ('registered','refund_pending')) AS n`,[event.id])).rows[0].n);
  if(pendingPlatformRefunds>0)await client.query("INSERT INTO event_activity(event_id,actor_id,action) VALUES($1,$2,$3)",[event.id,req.auth.sub||null,'refund_requested:'+pendingPlatformRefunds]);
  // A. 包場活動場地費：依取消日計算應退金額，由管理員到 Stripe 退回原付款卡
  const app=(await client.query('SELECT id,deposit_twd,deposit_paid_at,visibility,registration_mode FROM event_applications WHERE event_id=$1',[event.id])).rows[0];
  if(app?.deposit_paid_at&&app.deposit_twd>0)privateFee={paid_twd:app.deposit_twd,refund_twd:venueFees.privateRefundAmount(app.deposit_twd,days,{forceMajeure}),days_before:days};
  if(pendingPlatformRefunds>0||hostCharge>0||privateFee)cancelNotice={event,days,ticketGross,hostCharge,pendingPlatformRefunds,privateFee,actor:req.auth.agent?'admin-api-key':actorOf(req.auth)||'admin'};
 }
 await client.query('COMMIT');
 if(cancelNotice)notifyMemberEventCancelled(cancelNotice,reason);
 res.json({ok:true,notifications_queued:queued,refunds_requested:refunds,pending_platform_refunds:pendingPlatformRefunds,host_charge_twd:hostCharge,venue_fee_refund:privateFee||undefined,notice:'活動已取消。'+(req.body?.refund_paid?'已送出 '+refunds+' 筆可退款餘額；請在票款紀錄確認最終狀態。':pendingPlatformRefunds?'已通知言文字為 '+pendingPlatformRefunds+' 筆已付款報名辦理全額退款（含場地茶飲費）。':'已付款票款尚未退款，請由言文字平台辦理。')+(hostCharge?'活動前 7 日內取消，手續費 NT$'+hostCharge+'（已售票款 10%）將從之後的撥款扣除。':'')+(req.body?.notify?'取消通知已排入佇列 '+queued+' 封，寄送狀態請見來賓通知。':'本次未發送取消通知。')});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));

app.get('/api/admin/events/:id/messages',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const messages=(await q(`SELECT m.*,COALESCE((SELECT jsonb_agg(jsonb_build_object('state',d.state,'email',d.email,'recipient',d.recipient,'channel',d.channel,'error',d.last_error,'events',COALESCE((SELECT jsonb_agg(jsonb_build_object('type',x.event_type,'at',x.occurred_at) ORDER BY x.occurred_at) FROM event_delivery_events x WHERE x.provider_id=d.provider_id),'[]'::jsonb))) FROM event_deliveries d WHERE d.message_id=m.id),'[]') AS deliveries FROM event_messages m WHERE event_id=$1 ORDER BY created_at DESC`,[req.params.id])).rows;
 const tickets=(await q('SELECT tickets FROM events WHERE id=$1',[req.params.id])).rows[0]?.tickets||[];
 res.json({messages,tickets:tickets.map(t=>({id:t.id,name:t.name})),configured:deliveryChannels()});
}));
app.post('/api/admin/events/:id/messages',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 let value;try{value=normalizeBlast(req.body);}catch(e){return res.status(400).json({error:e.message});}
 const id=uid('msg_');await eventMutation(req,req.params.id,'message_drafted','INSERT INTO event_messages(id,event_id,subject,body,audience,audiences,ticket_ids,body_html) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,req.params.id,value.subject,value.body,value.audiences[0],JSON.stringify(value.audiences),JSON.stringify(value.ticketIds),value.bodyHtml||'']);res.json({ok:true,id});
}));
app.patch('/api/admin/events/:id/messages/:messageId',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 let value;try{value=normalizeBlast(req.body);}catch(e){return res.status(400).json({error:e.message});}
 const result=await eventMutation(req,req.params.id,'message_edited',"UPDATE event_messages SET subject=$3,body=$4,audience=$5,audiences=$6,ticket_ids=$7,body_html=CASE WHEN $8::text IS NOT NULL THEN $8 WHEN body=$4 THEN body_html ELSE '' END WHERE id=$1 AND event_id=$2 AND state='draft' AND registration_id IS NULL RETURNING id",[req.params.messageId,req.params.id,value.subject,value.body,value.audiences[0],JSON.stringify(value.audiences),JSON.stringify(value.ticketIds),value.bodyHtml??null]);
 if(!result.rowCount)return res.status(409).json({error:'僅能編輯此活動尚未發布的草稿。'});res.json({ok:true,html:value.bodyHtml||''});
}));
app.get('/api/admin/events/:id/messages/:messageId/preview',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const message=(await q('SELECT id,subject,body,body_html,audiences,ticket_ids,state FROM event_messages WHERE id=$1 AND event_id=$2',[req.params.messageId,req.params.id])).rows[0];
 if(!message)return res.status(404).json({error:'找不到訊息。'});
 const recipients=(await q(`SELECT DISTINCT u.id,u.email,u.phone,u.phone_verified_at IS NOT NULL AS phone_verified,u.message_channel,COALESCE(p.channels,$3::jsonb) AS channels,EXISTS(SELECT 1 FROM event_push_subscriptions s WHERE s.user_id=u.id) AS push_subscribed FROM event_regs r JOIN users u ON u.id=r.user_id JOIN event_messages m ON m.event_id=r.event_id LEFT JOIN event_notification_preferences p ON p.event_id=r.event_id AND p.user_id=r.user_id WHERE r.event_id=$1 AND m.id=$2 AND ${blastAudienceSQL} AND COALESCE(p.blasts,true) ORDER BY u.email`,[req.params.id,message.id,JSON.stringify(defaultNotificationChannels)])).rows,available=deliveryChannels(),channel_counts={email:0,text:0,push:0};for(const row of recipients){const channels=notificationChannels(row.channels).blasts;if(available.email&&channels.email)channel_counts.email++;if(available.text&&channels.text&&row.phone_verified)channel_counts.text++;if(available.push&&channels.push&&row.push_subscribed)channel_counts.push++;}
 res.json({message,count:recipients.length,recipients:recipients.map(({email})=>({email})),channel_counts,configured:available});
}));
app.post('/api/admin/events/:id/messages/:messageId/publish',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const result=await eventMutation(req,req.params.id,'message_published',"UPDATE event_messages SET state='published',send_at=now() WHERE id=$1 AND event_id=$2 AND state='draft' AND registration_id IS NULL RETURNING id",[req.params.messageId,req.params.id]);
 if(!result.rowCount)return res.status(409).json({error:'此草稿已發布或取消。'});res.json({ok:true,email_sent:false});
}));
app.post('/api/events/unsubscribe',rateLimit({max:30,windowMs:60000}),requireDb,wrap(async(req,res)=>{
 const {verifyUnsubscribe,notificationCategory}=require('./lib/event-mailer'),id=verifyUnsubscribe(req.body?.token,SECRET);
 if(!id)return res.status(400).json({error:'退訂連結無效。'});
 const row=(await q(`SELECT d.id,d.email,m.event_id,e.title,jsonb_build_object('registration_id',m.registration_id) AS context FROM event_deliveries d JOIN event_messages m ON m.id=d.message_id JOIN events e ON e.id=m.event_id WHERE d.id=$1`,[id])).rows[0];
 const category=row&&notificationCategory(row);if(!category)return res.status(400).json({error:'此連結不能用於退訂。'});
 if(req.body.action==='preview')return res.json({event:row.title,category});
 if(req.body.action!=='unsubscribe')return res.status(400).json({error:'請確認是否退訂。'});
 await q(`INSERT INTO event_notification_preferences(event_id,user_id,blasts,reminders,feedback)
 SELECT $1,id,$3<>'blasts',$3<>'reminders',$3<>'feedback' FROM users WHERE lower(email)=lower($2)
 ON CONFLICT(event_id,user_id) DO UPDATE SET blasts=CASE WHEN $3='blasts' THEN false ELSE event_notification_preferences.blasts END,reminders=CASE WHEN $3='reminders' THEN false ELSE event_notification_preferences.reminders END,feedback=CASE WHEN $3='feedback' THEN false ELSE event_notification_preferences.feedback END,updated_at=now()`,[row.event_id,row.email,category]);
 res.json({ok:true,category});
}));

const defaultNotificationChannels={blasts:{email:true,text:true,push:true},reminders:{email:true,text:true,push:true},feedback:{email:true,text:false,push:false}};
function notificationChannels(value){if(value==null)return defaultNotificationChannels;if(!value||typeof value!=='object'||Array.isArray(value))throw Error('通知通路格式不正確。');const out={};for(const category of ['blasts','reminders','feedback']){const row=value[category];if(!row||typeof row!=='object'||Array.isArray(row))throw Error('通知通路格式不正確。');out[category]={};for(const channel of ['email','text','push']){if(typeof row[channel]!=='boolean')throw Error('通知通路必須為開啟或關閉。');out[category][channel]=row[channel];}}out.feedback.text=false;out.feedback.push=false;return out;}
const deliveryChannels=()=>({email:!!process.env.RESEND_API_KEY,text:!!eventChannels.twilioConfig(),push:!!eventChannels.pushConfig()});

app.post('/api/me/phone/verify/start',auth,requireDb,rateLimit({max:5,windowMs:3600000}),wrap(async(req,res)=>{if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});const config=eventChannels.twilioConfig(),phone=eventChannels.normalizePhone(req.body?.phone),channel=String(req.body?.channel||'sms');if(!config)return res.status(503).json({error:'簡訊／WhatsApp 驗證尚未設定。'});if(!phone||!['sms','whatsapp'].includes(channel))return res.status(400).json({error:'請輸入含國碼的電話，例如 +886912345678，並選擇有效通路。'});await eventChannels.startPhoneVerification(config,{phone,channel});res.json({ok:true});}));
app.post('/api/me/phone/verify/confirm',auth,requireDb,rateLimit({max:10,windowMs:3600000}),wrap(async(req,res)=>{if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});const config=eventChannels.twilioConfig(),phone=eventChannels.normalizePhone(req.body?.phone),channel=String(req.body?.channel||'sms');if(!config)return res.status(503).json({error:'簡訊／WhatsApp 驗證尚未設定。'});if(!phone||!['sms','whatsapp'].includes(channel))return res.status(400).json({error:'電話或通路格式不正確。'});if(!await eventChannels.checkPhoneVerification(config,{phone,code:req.body?.code}))return res.status(400).json({error:'驗證碼不正確或已過期。'});await q('UPDATE users SET phone=$2,phone_verified_at=now(),message_channel=$3 WHERE id=$1',[req.auth.sub,phone,channel]);res.json({ok:true,phone,channel});}));
app.delete('/api/me/phone',auth,requireDb,wrap(async(req,res)=>{if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});await q("UPDATE users SET phone='',phone_verified_at=NULL WHERE id=$1",[req.auth.sub]);res.json({ok:true});}));
app.post('/api/me/push-subscriptions',auth,requireDb,wrap(async(req,res)=>{if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});if(!eventChannels.pushConfig())return res.status(503).json({error:'瀏覽器推播尚未設定。'});const subscription=req.body?.subscription,endpoint=String(subscription?.endpoint||''),authKey=subscription?.keys?.auth,p256dh=subscription?.keys?.p256dh;let url;try{url=new URL(endpoint);}catch{}if(!url||url.protocol!=='https:'||endpoint.length>2048||typeof authKey!=='string'||!authKey||authKey.length>1024||typeof p256dh!=='string'||!p256dh||p256dh.length>1024)return res.status(400).json({error:'推播訂閱格式不正確。'});await q(`INSERT INTO event_push_subscriptions(id,user_id,endpoint,subscription) VALUES($1,$2,$3,$4) ON CONFLICT(endpoint) DO UPDATE SET user_id=$2,subscription=$4`,[uid('push_'),req.auth.sub,endpoint,JSON.stringify({endpoint,expirationTime:subscription.expirationTime||null,keys:{auth:authKey,p256dh}})]);res.json({ok:true});}));
app.delete('/api/me/push-subscriptions',auth,requireDb,wrap(async(req,res)=>{if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});const endpoint=String(req.body?.endpoint||'');if(endpoint.length>2048)return res.status(400).json({error:'推播訂閱格式不正確。'});await q("DELETE FROM event_push_subscriptions WHERE user_id=$1 AND ($2='' OR endpoint=$2)",[req.auth.sub,endpoint]);res.json({ok:true});}));

async function eventParticipant(req,res,next){
 try{const found=await q(`SELECT 1 FROM events e JOIN event_regs r ON r.event_id=e.id WHERE e.id=$1 AND e.status<>'草稿' AND (r.user_id=$2 OR EXISTS(SELECT 1 FROM event_attendees a WHERE a.registration_id=r.id AND a.email=lower($3))) LIMIT 1`,[req.params.id,req.auth.sub,req.auth.email||'']);if(!found.rowCount)return res.status(404).json({error:'找不到你的活動報名。'});next();}catch(e){next(e);}
}
app.post('/api/events/:id/join-online',auth,requireDb,wrap(async(req,res)=>{
 const event=(await q(`SELECT e.event_details FROM events e WHERE e.id=$1 AND e.status NOT IN ('草稿','預告','已取消') AND EXISTS(
 SELECT 1 FROM event_regs r WHERE r.event_id=e.id AND r.status='registered' AND (r.user_id=$2 OR EXISTS(
 SELECT 1 FROM event_attendees a LEFT JOIN event_ticket_orders o ON o.id=a.order_id WHERE a.registration_id=r.id AND a.email=lower($3) AND (a.order_id IS NULL OR o.status='registered'))))`,[req.params.id,req.auth.sub,req.auth.email||''])).rows[0];
 if(!event)return res.status(404).json({error:'找不到有效的活動報名。'});
 let url;try{url=new URL(event.event_details?.online_url);if(url.protocol!=='https:'||url.username||url.password)throw Error();}catch{return res.status(409).json({error:'主辦人尚未提供有效的線上活動連結。'});}
 await q(`INSERT INTO event_online_joins(event_id,user_id) VALUES($1,$2) ON CONFLICT(event_id,user_id) DO UPDATE SET last_joined_at=now(),clicks=event_online_joins.clicks+1`,[req.params.id,req.auth.sub]);
 res.json({url:url.href});
}));
app.post('/api/events/:id/contact-host',auth,requireDb,rateLimit({max:5,windowMs:3600000}),wrap(async(req,res)=>{
 if(!process.env.RESEND_API_KEY)return res.status(503).json({error:'聯絡主辦人的寄信服務尚未設定。'});
 let message;try{message=require('./lib/event-contact').normalizeHostMessage(req.body?.message);}catch(error){return res.status(400).json({error:error.message});}
 const event=(await q(`SELECT e.id,e.slug,e.title,COALESCE(u.email,NULLIF(e.event_details->>'contact_email','')) AS contact_email FROM events e LEFT JOIN users u ON u.id=e.owner_id WHERE e.id=$1 AND e.status<>'草稿'`,[req.params.id])).rows[0];
 if(!event)return res.status(404).json({error:'找不到活動。'});if(!event.contact_email)return res.status(409).json({error:'此活動尚未設定可聯絡的主辦人。'});
 const sender=(await q('SELECT id,name,email FROM users WHERE id=$1',[req.auth.sub])).rows[0];if(!sender)return res.status(401).json({error:'請重新登入。'});
 const mail=require('./lib/event-contact').hostContactMail({event,sender,message,origin:SITE_BASE}),sent=await sendMail(mail);if(!sent?.id)return res.status(502).json({error:'訊息尚未送達寄信服務，請稍後再試。'});
 await q("INSERT INTO event_activity(event_id,actor_id,action) VALUES($1,$2,'host_contacted')",[event.id,sender.id]);res.json({ok:true});
}));
app.get('/api/events/:id/notification-settings',auth,requireDb,eventParticipant,wrap(async(req,res)=>{
 const settings=(await q('SELECT blasts,reminders,feedback,channels FROM event_notification_preferences WHERE event_id=$1 AND user_id=$2',[req.params.id,req.auth.sub])).rows[0]||{blasts:true,reminders:true,feedback:true,channels:defaultNotificationChannels},account=(await q(`SELECT phone,phone_verified_at IS NOT NULL AS phone_verified,message_channel,EXISTS(SELECT 1 FROM event_push_subscriptions s WHERE s.user_id=users.id) AS push_subscribed FROM users WHERE id=$1`,[req.auth.sub])).rows[0],push=eventChannels.pushConfig();res.json({settings:{...settings,channels:notificationChannels(settings.channels)},account,providers:deliveryChannels(),vapid_public_key:push?.publicKey||null});
}));
app.put('/api/events/:id/notification-settings',auth,requireDb,eventParticipant,wrap(async(req,res)=>{
 const b=req.body||{};if(['blasts','reminders','feedback'].some(k=>typeof b[k]!=='boolean'))return res.status(400).json({error:'通知設定必須為開啟或關閉。'});
 let channels;try{channels=notificationChannels(b.channels);}catch(error){return res.status(400).json({error:error.message});}await q(`INSERT INTO event_notification_preferences(event_id,user_id,blasts,reminders,feedback,channels) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(event_id,user_id) DO UPDATE SET blasts=$3,reminders=$4,feedback=$5,channels=$6,updated_at=now()`,[req.params.id,req.auth.sub,b.blasts,b.reminders,b.feedback,JSON.stringify(channels)]);res.json({ok:true});
}));
app.get('/api/events/:id/messages',auth,requireDb,wrap(async(req,res)=>{
 const messages=(await q(`SELECT DISTINCT m.id,m.subject,m.body,m.body_html,m.send_at FROM event_messages m JOIN events e ON e.id=m.event_id JOIN event_regs r ON r.event_id=m.event_id
 WHERE m.event_id=$1 AND e.status<>'草稿' AND m.registration_id IS NULL AND m.state IN ('published','scheduled') AND m.send_at<=now()
 AND (r.user_id=$2 OR EXISTS(SELECT 1 FROM event_attendees a LEFT JOIN event_ticket_orders o ON o.id=a.order_id WHERE a.registration_id=r.id AND a.email=lower($3)
 AND (a.order_id IS NULL OR o.status='registered')
 AND (jsonb_array_length(m.ticket_ids)=0 OR m.ticket_ids ? (CASE WHEN a.order_id IS NULL THEN r.ticket_snapshot->>'id' ELSE o.ticket_snapshot->>'id' END))
 AND ((CASE WHEN jsonb_array_length(m.audiences)>0 THEN m.audiences ELSE jsonb_build_array(m.audience) END) ? r.status OR a.checked_in_at IS NOT NULL))) AND ${blastAudienceSQL}
 ORDER BY m.send_at DESC,m.id DESC LIMIT 100`,[req.params.id,req.auth.sub,req.auth.email||''])).rows;
 res.json({messages});
}));
app.post('/api/admin/events/:id/messages/:messageId/schedule',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const available=deliveryChannels();if(!Object.values(available).some(Boolean))return res.status(503).json({error:'通知服務尚未設定，草稿已保留，未寄送。'});
 const sendAt=req.body?.send_at?new Date(req.body.send_at):new Date();
 if(!Number.isFinite(+sendAt)||+sendAt<Date.now()-60000)return res.status(400).json({error:'請選擇有效的未來時間。'});
 const client=await pool.connect();try{await client.query('BEGIN');
 const message=(await client.query('SELECT * FROM event_messages WHERE id=$1 AND event_id=$2 FOR UPDATE',[req.params.messageId,req.params.id])).rows[0];
 if(!message){await client.query('ROLLBACK');return res.status(404).json({error:'找不到訊息。'});}
 if(message.state!=='draft'){await client.query('ROLLBACK');return res.status(409).json({error:'訊息已排程或取消，請勿重複寄送。'});}
 const recipients=(await client.query(`SELECT DISTINCT u.id,u.email,u.phone,u.phone_verified_at IS NOT NULL AS phone_verified,u.message_channel,COALESCE(p.channels,$3::jsonb) AS channels,COALESCE((SELECT jsonb_agg(s.subscription) FROM event_push_subscriptions s WHERE s.user_id=u.id),'[]'::jsonb) AS subscriptions FROM event_regs r JOIN users u ON u.id=r.user_id JOIN event_messages m ON m.event_id=r.event_id LEFT JOIN event_notification_preferences p ON p.event_id=r.event_id AND p.user_id=r.user_id WHERE r.event_id=$1 AND m.id=$2 AND ${blastAudienceSQL} AND COALESCE(p.blasts,true)`,[req.params.id,message.id,JSON.stringify(defaultNotificationChannels)])).rows;
 if(!recipients.length){await client.query('ROLLBACK');return res.status(409).json({error:'此分眾目前沒有收件人。'});}
 const counts={email:0,text:0,push:0};for(const r of recipients){const channels=notificationChannels(r.channels).blasts;if(available.email&&channels.email){await client.query('INSERT INTO event_deliveries(id,message_id,email,recipient,channel,subject,body,next_attempt_at,body_html) VALUES($1,$2,$3,$3,\'email\',$4,$5,$6,$7)',[uid('mail_'),message.id,r.email,message.subject,message.body,sendAt,message.body_html]);counts.email++;}if(available.text&&channels.text&&r.phone_verified){await client.query('INSERT INTO event_deliveries(id,message_id,email,recipient,channel,provider_channel,subject,body,next_attempt_at) VALUES($1,$2,$3,$4,\'text\',$5,$6,$7,$8)',[uid('text_'),message.id,r.email,r.phone,r.message_channel,message.subject,message.body,sendAt]);counts.text++;}if(available.push&&channels.push)for(const subscription of r.subscriptions){await client.query('INSERT INTO event_deliveries(id,message_id,email,recipient,channel,subject,body,next_attempt_at,push_subscription) VALUES($1,$2,$3,$4,\'push\',$5,$6,$7,$8)',[uid('push_'),message.id,r.email,subscription.endpoint,message.subject,message.body,sendAt,JSON.stringify(subscription)]);counts.push++;}}
 if(!Object.values(counts).some(Boolean)){await client.query('ROLLBACK');return res.status(409).json({error:'符合條件的來賓都未啟用可用通知通路。'});}
 await client.query("UPDATE event_messages SET state='scheduled',send_at=$2 WHERE id=$1",[message.id,sendAt]);await client.query('COMMIT');res.json({ok:true,recipients:recipients.length,channel_counts:counts,send_at:sendAt});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));
app.post('/api/admin/events/:id/messages/:messageId/cancel',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const client=await pool.connect();try{await client.query('BEGIN');
 const m=(await client.query('SELECT * FROM event_messages WHERE id=$1 AND event_id=$2 FOR UPDATE',[req.params.messageId,req.params.id])).rows[0];
 if(!m){await client.query('ROLLBACK');return res.status(404).json({error:'找不到訊息。'});}
 const cancelled=await client.query("UPDATE event_deliveries SET state='cancelled' WHERE message_id=$1 AND state='queued' AND first_attempt_at IS NULL RETURNING id",[m.id]);
 await client.query("UPDATE event_messages SET state='cancelled' WHERE id=$1",[m.id]);await client.query('COMMIT');res.json({ok:true,cancelled:cancelled.rowCount});
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));

app.get('/api/admin/events/:id/insights',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const days=Number(req.query.days||30);if(![1,7,30,90].includes(days))return res.status(400).json({error:'可查詢 1、7、30 或 90 天。'});
 const views=(await q(`SELECT day::text AS day,source,campaign,views FROM event_views WHERE event_id=$1 AND day>=(now() AT TIME ZONE 'Asia/Taipei')::date-$2::int ORDER BY day DESC,views DESC`,[req.params.id,days-1])).rows;
 const guests=(await q(`SELECT status,COALESCE(SUM(quantity),0)::int AS count,COALESCE(SUM(CASE WHEN quantity>1 THEN (SELECT COUNT(*) FROM event_attendees a WHERE a.registration_id=event_regs.id AND a.checked_in_at IS NOT NULL) ELSE (checked_in_at IS NOT NULL)::int END),0)::int AS checked_in FROM event_regs WHERE event_id=$1 GROUP BY status`,[req.params.id])).rows;
 const visitors=(await q(`SELECT COUNT(DISTINCT visitor_hash)::int AS unique_sessions,COUNT(DISTINCT visitor_hash) FILTER(WHERE last_seen>now()-interval '5 minutes')::int AS active_sessions FROM event_visitors WHERE event_id=$1 AND day>=(now() AT TIME ZONE 'Asia/Taipei')::date-$2::int`,[req.params.id,days-1])).rows[0];
 const attribution=(await q(`SELECT COALESCE(NULLIF(r.attribution->>'source',''),'direct') AS source,COALESCE(r.attribution->>'campaign','') AS campaign,COALESCE(inviter.name,r.attribution->>'referral','') AS referral,COUNT(*)::int AS bookings,COALESCE(SUM(r.quantity) FILTER(WHERE r.status='registered'),0)::int AS registered FROM event_regs r LEFT JOIN event_regs source ON 'guest:'||source.id=r.attribution->>'referral' LEFT JOIN users inviter ON inviter.id=source.user_id WHERE r.event_id=$1 AND r.created_at>=((now() AT TIME ZONE 'Asia/Taipei')::date-$2::int) AT TIME ZONE 'Asia/Taipei' GROUP BY 1,2,3 ORDER BY bookings DESC`,[req.params.id,days-1])).rows;
 const online=(await q('SELECT COUNT(*)::int AS participants,COALESCE(SUM(clicks),0)::int AS clicks FROM event_online_joins WHERE event_id=$1',[req.params.id])).rows[0];
 const registrations=(await q(`SELECT (created_at AT TIME ZONE 'Asia/Taipei')::date::text AS day,
   COUNT(*)::int AS bookings,
   COUNT(*) FILTER(WHERE entry_source='self_service')::int AS self_service_bookings,
   COALESCE(SUM(quantity) FILTER(WHERE status='registered'),0)::int AS registered,
   COALESCE(SUM(quantity) FILTER(WHERE entry_source='self_service' AND status='registered'),0)::int AS self_service_registered,
   COALESCE(SUM(CASE WHEN entry_source='self_service' AND status='registered' THEN CASE WHEN quantity>1 THEN (SELECT COUNT(*) FROM event_attendees a WHERE a.registration_id=event_regs.id AND a.checked_in_at IS NOT NULL) ELSE (checked_in_at IS NOT NULL)::int END ELSE 0 END),0)::int AS self_service_checked_in
   FROM event_regs WHERE event_id=$1 AND created_at>=((now() AT TIME ZONE 'Asia/Taipei')::date-$2::int) AT TIME ZONE 'Asia/Taipei' GROUP BY 1 ORDER BY 1 DESC`,[req.params.id,days-1])).rows;
 res.json({days,views,guests,visitors,attribution,online,registrations});
}));

app.post('/api/admin/events/:id/tickets',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 let tickets;try{tickets=normalizeTickets(req.body?.tickets);}catch(e){return res.status(400).json({error:e.message});}
 // 主辦人開賣付費票前要先填撥款帳戶（規格 §4.7）；免費票與平台管理員不受影響
 if(req.auth.role==='organizer'&&tickets.some(t=>t.price_twd>0)){
  const ev=(await q('SELECT owner_id,review_status FROM events WHERE id=$1',[req.params.id])).rows[0];
  if(ev&&ev.review_status!=null&&!(await hasPayoutAccount(ev.owner_id)))return res.status(409).json({error:'開賣付費票前，請先在 App 填寫撥款帳戶（戶名、銀行代碼、帳號）。',code:'PAYOUT_ACCOUNT_REQUIRED'});
 }
 await eventMutation(req,req.params.id,'tickets_updated','UPDATE events SET tickets=$2 WHERE id=$1',[req.params.id,JSON.stringify(tickets)]);
 res.json({ok:true,tickets});
}));

app.post('/api/admin/events/:id/questions',auth,requireDb,eventEditor,wrap(async(req,res)=>{
  let questions;try{questions=eventQuestions.questions(req.body?.questions);}catch(e){return res.status(400).json({error:e.message});}
  await eventMutation(req,req.params.id,'questions_updated',`UPDATE events SET registration_settings=jsonb_set(registration_settings,'{questions}',$2::jsonb) WHERE id=$1`,[req.params.id,JSON.stringify(questions)]);
  res.json({ok:true,questions});
}));

app.post('/api/admin/events/:id/registration-settings', auth, requireDb, eventEditor, wrap(async(req,res)=>{
  const b=req.body || {};
  if(typeof b.requires_approval!=='boolean'||typeof b.waitlist!=='boolean')return res.status(400).json({error:'審核與候補設定格式不正確。'});
  const settings={requires_approval:b.requires_approval,waitlist:b.waitlist};
  if(b.group_registration!==undefined){if(typeof b.group_registration!=='boolean')return res.status(400).json({error:'團體報名設定格式不正確。'});settings.group_registration=b.group_registration;}
  if(b.split_name!==undefined){if(typeof b.split_name!=='boolean')return res.status(400).json({error:'姓名拆分設定格式不正確。'});settings.split_name=b.split_name;}
  if(b.wallet_collection!==undefined){const wallets=b.wallet_collection;if(!wallets||typeof wallets.ethereum!=='boolean'||typeof wallets.solana!=='boolean')return res.status(400).json({error:'錢包地址收集設定格式不正確。'});settings.wallet_collection={ethereum:wallets.ethereum,solana:wallets.solana};}
  if(b.tax!==undefined){if(req.auth.role!=='admin')return res.status(403).json({error:'稅金由言文字統一收款帳戶設定。'});try{settings.tax=normalizeTax(b.tax);}catch(error){return res.status(400).json({error:error.message});}}
  if(b.payment_approval!==undefined){if(!['after_approval','authorize'].includes(b.payment_approval))return res.status(400).json({error:'付費審核方式無效。'});settings.payment_approval=b.payment_approval;}
  if(b.feedback!==undefined){const f=b.feedback;if(!f||typeof f.enabled!=='boolean'||!Number.isInteger(f.delay_hours)||f.delay_hours<0||f.delay_hours>168||typeof f.subject!=='string'||f.subject.length>160||typeof f.body!=='string'||f.body.length>5000)return res.status(400).json({error:'回饋邀請需設定開關、活動結束後 0–168 小時、有效主旨與內容。'});settings.feedback={enabled:f.enabled,delay_hours:f.delay_hours,subject:f.subject.trim(),body:f.body.trim()};}
  if(b.email_templates!==undefined){try{settings.email_templates=require('./lib/event-mailer').normalizeRegistrationEmails(b.email_templates);}catch(error){return res.status(400).json({error:error.message});}}
  if(b.reminders!==undefined){if(!Array.isArray(b.reminders)||b.reminders.some(h=>![1,24].includes(h)))return res.status(400).json({error:'提醒時間只可選活動前 24 小時或 1 小時。'});settings.reminders=[...new Set(b.reminders)];}
  // 開賣／截止時間只在票種設定；清掉舊的活動層級時間
  settings.opens_at=null;settings.closes_at=null;
  await eventMutation(req,req.params.id,'registration_settings_updated','UPDATE events SET registration_settings=registration_settings || $2::jsonb WHERE id=$1',[req.params.id,JSON.stringify(settings)]);
  res.json({ok:true,settings});
}));
app.get('/api/admin/events/:id/activity',auth,requireDb,eventEditor,wrap(async(req,res)=>{
  const activity=(await q(`SELECT a.id,a.registration_id,a.actor_id,u.name AS actor_name,a.action,a.created_at FROM event_activity a LEFT JOIN users u ON u.id=a.actor_id WHERE a.event_id=$1 AND ($2::bigint IS NULL OR a.id<$2) ORDER BY a.id DESC LIMIT 100`,[req.params.id,/^[0-9]{1,18}$/.test(req.query.before||'')?req.query.before:null])).rows;
  res.json({activity,next:activity.length===100?activity.at(-1).id:null});
}));
app.post('/api/admin/events/:id/regs/:registrationId/status',auth,requireDb,eventEditor,wrap(async(req,res)=>{
  let status=req.body?.status;
  if(!['registered','declined','pending_approval','waitlisted'].includes(status))return res.status(400).json({error:'請選擇有效報名狀態。'});
  if(req.body?.notify!==undefined&&typeof req.body.notify!=='boolean'||req.body?.message!==undefined&&(typeof req.body.message!=='string'||req.body.message.length>5000))return res.status(400).json({error:'通知設定格式不正確。'});
  if(req.body?.notify&&!process.env.RESEND_API_KEY)return res.status(503).json({error:'寄信服務尚未設定；可取消通知後更新狀態。'});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const ev=(await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    const reg=(await client.query('SELECT * FROM event_regs WHERE event_id=$1 AND id=$2 FOR UPDATE',[req.params.id,req.params.registrationId])).rows[0];
    if(!reg){await client.query('ROLLBACK');return res.status(404).json({error:'找不到報名。'});}
    if(reg.status===status){await client.query('COMMIT');return res.json({ok:true,status});}
    if(!['registered','pending_approval','waitlisted','declined','cancelled'].includes(reg.status)){await client.query('ROLLBACK');return res.status(409).json({error:'這筆報名目前有付款處理中或已退款，請先完成款項處理。'});}
    if(reg.checked_in_at||(await client.query('SELECT 1 FROM event_attendees WHERE registration_id=$1 AND checked_in_at IS NOT NULL LIMIT 1',[reg.id])).rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'請先撤銷簽到，再變更報名狀態。'});}
    if(status!=='registered'&&(reg.amount_paid>0||(await client.query("SELECT 1 FROM event_ticket_orders WHERE registration_id=$1 AND ticket_version=$2 AND status IN ('registered','pending_payment','refund_pending') AND amount_due>0 LIMIT 1",[reg.id,reg.ticket_version])).rowCount)){await client.query('ROLLBACK');return res.status(409).json({error:'此報名尚有票款，請先由言文字處理退款。'});}
    if(['pending_approval','waitlisted'].includes(status)&&reg.capture_required&&reg.stripe_payment_intent_id){await client.query('ROLLBACK');return res.status(409).json({error:'預授權報名請先完成核准請款或拒絕解除。'});}
    if(status==='registered'){
      if(ev.status!=='報名中'){await client.query('ROLLBACK');return res.status(409).json({error:'活動目前未開放報名。'});}
      const count=await reservedEventSeats(client,ev.id);
      if(ev.capacity>0&&count+reg.quantity>ev.capacity){await client.query('ROLLBACK');return res.status(409).json({error:'名額已滿，請先釋出名額。'});}
      const additional=(await client.query("SELECT quantity,ticket_snapshot FROM event_ticket_orders WHERE registration_id=$1 AND ticket_version=$2 AND status IN ('registered','refund_pending')",[reg.id,reg.ticket_version])).rows;
      const quantities=new Map();if(reg.ticket_snapshot?.id)quantities.set(reg.ticket_snapshot.id,reg.quantity-additional.reduce((n,o)=>n+o.quantity,0));
      for(const order of additional)if(order.ticket_snapshot?.id)quantities.set(order.ticket_snapshot.id,(quantities.get(order.ticket_snapshot.id)||0)+order.quantity);
      for(const [ticketId,quantity] of quantities){if(quantity<=0)continue;
        const ticket=(ev.tickets||[]).find(t=>t.id===ticketId);
        if(!ticket||!ticket.active){await client.query('ROLLBACK');return res.status(409).json({error:'此報名包含已停用票種。'});}
        const used=await reservedEventSeats(client,ev.id,ticket.id);
        if(ticket.capacity>0&&used+quantity>ticket.capacity){await client.query('ROLLBACK');return res.status(409).json({error:'此票種名額已滿。'});}
      }
      if(reg.amount_due>reg.amount_paid&&!reg.capture_required)status='approved';
    }
    if(reg.capture_required&&reg.stripe_payment_intent_id){
      if(!stripe){await client.query('ROLLBACK');return res.status(503).json({error:'須連線 Stripe 核對預授權。'});}
      let intent=await stripe.paymentIntents.retrieve(reg.stripe_payment_intent_id);
      if(status==='declined'){
        if(intent.status==='requires_capture')intent=await stripe.paymentIntents.cancel(intent.id);
        if(intent.status!=='canceled'){await client.query('ROLLBACK');return res.status(409).json({error:'此款項已請款或處理中，請由言文字核對並退款。'});}
      }else{
        if(intent.status==='requires_capture'&&reg.authorization_expires_at&&+new Date(reg.authorization_expires_at)<=Date.now())intent=await stripe.paymentIntents.cancel(intent.id);
        if(intent.status==='canceled'){await client.query("UPDATE event_regs SET status='expired' WHERE id=$1",[reg.id]);await client.query('COMMIT');return res.status(409).json({error:'信用卡預授權已失效，請參加者重新報名。'});}
        if(intent.status==='requires_capture')intent=await stripe.paymentIntents.capture(intent.id,{amount_to_capture:reg.amount_due*100},{idempotencyKey:'event-capture-'+intent.id});
        if(intent.status==='succeeded'&&intent.currency==='twd'&&intent.amount_received===reg.amount_due*100){status='registered';await client.query('UPDATE event_regs SET amount_paid=amount_due,paid_at=now() WHERE id=$1',[reg.id]);}
        else if(intent.status==='processing')status='capture_pending';
        else throw new Error('信用卡請款結果與報名資料不符，請在 Stripe 核對');
      }
    }
    await client.query("UPDATE event_regs SET status=$2,checkout_expires_at=CASE WHEN $2='approved' THEN now()+interval '24 hours' ELSE NULL END WHERE id=$1",[reg.id,status]);
    await recordEventActivity(client,ev.id,reg.id,req.auth.sub||null,status);
    if(req.body?.notify){
      const user=(await client.query('SELECT email,name FROM users WHERE id=$1',[reg.user_id])).rows[0];
      const lang=['en','ja'].includes(reg.language)?reg.language:'zh',localized={...ev,title:ev.translations?.[lang]?.title||ev.title},mail=require('./lib/event-mailer').registrationMail({event:localized,settings:ev.registration_settings,lang,status,name:user.name,message:req.body.message,origin:APP_BASE});
      await require('./lib/event-mailer').queueEventMail((sql,args)=>client.query(sql,args),{id:uid('status_'),eventId:ev.id,registrationId:reg.id,ticketVersion:reg.ticket_version,expectedStatus:status,email:user.email,...mail});
    }
    await client.query('COMMIT');res.json({ok:true,status});
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}));

app.post('/api/admin/events/:id/duplicate', auth, requireDb, eventEditor, wrap(async (req,res) => {
  // eventEditor 已確認可管理來源活動；副本沿用原負責人與主辦團隊。非平台管理員的副本＝新的場地申請，須再審核才能公開。
  const requested=req.body?.times,visibility=req.body?.visibility;
  if(requested!==undefined&&(!Array.isArray(requested)||!requested.length||requested.length>30)||visibility!==undefined&&!['public','private','members'].includes(visibility))return res.status(400).json({error:'請提供 1–30 組有效時間與可見性。'});
  const client=await pool.connect();try{await client.query('BEGIN');
   const source=(await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];if(!source){await client.query('ROLLBACK');return res.status(404).json({error:'找不到活動。'});}
   const times=requested===undefined?[{starts_at:source.starts_at,ends_at:source.ends_at}]:requested.map(item=>({starts_at:new Date(item?.starts_at),ends_at:new Date(item?.ends_at)}));
   if(requested!==undefined&&times.some(item=>!Number.isFinite(+item.starts_at)||!Number.isFinite(+item.ends_at)||item.ends_at<=item.starts_at)){await client.query('ROLLBACK');return res.status(400).json({error:'每一場都需要有效的開始與結束時間。'});}
   const details={...(source.event_details||{})};for(const key of ['cancellation_reason','cancellation_translations','cancelled_at'])delete details[key];
   const coupons=(source.coupons||[]).map(coupon=>({...coupon,expires_at:null})),events=[],submitted=[];
   for(const time of times){const id=uid('e_'),slug=(eventSlug(source.slug)||'event')+'-'+crypto.randomBytes(4).toString('hex');
    await client.query(`INSERT INTO events(id,slug,title,description,location,starts_at,ends_at,capacity,price_twd,visibility,status,translations,owner_id,registration_settings,tickets,event_details,coupons,rich_content,checkin_mode,checkin_mode_locked)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'草稿',$11,$12,$13,$14,$15,$16,$17,$18,$19)`,[id,slug,requested===undefined?source.title+'（副本）':source.title,source.description,source.location,time.starts_at,time.ends_at,source.capacity,source.price_twd,visibility||source.visibility,JSON.stringify(source.translations||{}),source.owner_id,JSON.stringify(source.registration_settings||{}),JSON.stringify(source.tickets||[]),JSON.stringify(details),JSON.stringify(coupons),JSON.stringify(source.rich_content||{}),source.checkin_mode,source.checkin_mode_locked]);
    await client.query(`INSERT INTO event_hosts(event_id,email,name,is_visible,can_manage,can_checkin,checkin_ticket_ids) SELECT $1,email,name,is_visible,can_manage,can_checkin,checkin_ticket_ids FROM event_hosts WHERE event_id=$2`,[id,source.id]);
    if(req.auth.role!=='admin'){
     const base=(await client.query('SELECT * FROM event_applications WHERE event_id=$1',[source.id])).rows[0]||{},me=(await client.query('SELECT name,email FROM users WHERE id=$1',[req.auth.sub])).rows[0]||{};
     const application=(await client.query(`INSERT INTO event_applications(id,user_id,request_id,request_hash,community_name,contact_name,contact_email,contact_phone,title,description,starts_at,ends_at,attendees,requirements,kind,venue,visibility,registration_mode,registration_url,event_id,deposit_twd)
       VALUES($1,$2,$3,'duplicate',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
       [uid('ea_'),req.auth.sub,crypto.randomUUID(),base.community_name||me.name||me.email||'—',base.contact_name||me.name||'—',base.contact_email||me.email,base.contact_phone||'',source.title,source.description||source.title,time.starts_at,time.ends_at,Math.min(10000,Math.max(1,base.attendees||source.capacity||1)),base.requirements||'',base.kind||'community',base.venue||'3F',base.visibility||null,base.registration_mode||null,base.registration_url||'',id,applicationDeposit(base)])).rows[0];
     await client.query("UPDATE events SET review_status='pending' WHERE id=$1",[id]);
     await queueApplicationUpdate(client,{application,kind:'submitted',actor:req.auth.sub});submitted.push(application);
    }
    await recordEventActivity(client,id,null,req.auth.sub||null,'event_cloned');events.push({id,slug,starts_at:time.starts_at,ends_at:time.ends_at});
   }
   await client.query("INSERT INTO event_activity(event_id,actor_id,action) VALUES($1,$2,'event_duplicated')",[source.id,req.auth.sub||null]);await client.query('COMMIT');submitted.forEach(notifyAdminApplication);drainApplicationMail();res.json({ok:true,id:events[0].id,slug:events[0].slug,events});
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));

app.get('/api/admin/events/:id/hosts', auth, requireDb, eventEditor, wrap(async (req,res) => {
  const owner = (await q(`SELECT u.name,u.email FROM events e JOIN users u ON u.id=e.owner_id WHERE e.id=$1`,[req.params.id])).rows[0] || null;
  const event = (await q(`SELECT title,tickets,checkin_mode,checkin_mode_locked FROM events WHERE id=$1`,[req.params.id])).rows[0];
  const hosts = (await q(`SELECT email,name,is_visible,can_manage,can_checkin,checkin_ticket_ids FROM event_hosts WHERE event_id=$1 ORDER BY name,email`,[req.params.id])).rows;
  res.json({owner,hosts,tickets:event?.tickets||[],checkin:{mode:event?.checkin_mode||'standard',locked:event?.checkin_mode_locked===true}});
}));
app.post('/api/admin/events/:id/hosts', auth, requireDb, eventEditor, wrap(async (req,res) => {
  const b=req.body || {}, email=String(b.email || '').trim().toLowerCase(), name=String(b.name || '').trim();
  const ticketIds=Array.isArray(b.checkin_ticket_ids)?[...new Set(b.checkin_ticket_ids.map(String))]:[];
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254 || !name || name.length>120 || typeof b.is_visible!=='boolean' || typeof b.can_manage!=='boolean' || (b.can_checkin!==undefined&&typeof b.can_checkin!=='boolean')) return res.status(400).json({error:'請填寫姓名、有效 Email 與權限。'});
  const tickets=(await q('SELECT tickets FROM events WHERE id=$1',[req.params.id])).rows[0]?.tickets||[],validIds=new Set(tickets.map(ticket=>ticket.id));
  if(ticketIds.length>30||ticketIds.some(id=>!validIds.has(id)))return res.status(400).json({error:'簽到票種範圍不正確。'});
  const client=await pool.connect();let exists,invitation_queued=false;try{await client.query('BEGIN');
   const event=(await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
   exists=(await client.query('SELECT 1 FROM event_hosts WHERE event_id=$1 AND email=$2',[req.params.id,email])).rowCount;
   await client.query(`INSERT INTO event_hosts(event_id,email,name,is_visible,can_manage,can_checkin,checkin_ticket_ids) VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(event_id,email) DO UPDATE SET name=$3,is_visible=$4,can_manage=$5,can_checkin=$6,checkin_ticket_ids=$7`,[req.params.id,email,name,b.is_visible,b.can_manage,b.can_checkin===true,JSON.stringify(b.can_checkin===true&&!b.can_manage?ticketIds:[])]);
   await recordEventActivity(client,req.params.id,null,req.auth.sub||null,'host_updated');
   if(!exists&&process.env.RESEND_API_KEY){const role=b.can_manage?'manager':b.can_checkin?'checkin':'host';await require('./lib/event-mailer').queueHostInvitation((sql,args)=>client.query(sql,args),{event,email,name,role,origin:SITE_BASE,appOrigin:APP_BASE,ics:eventCalendar(event,SITE_BASE)});invitation_queued=true;}
   await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  res.json({ok:true,invitation_queued,notice:exists?'已更新主辦團隊。':invitation_queued?'已新增主辦人，邀請與行事曆附件已排入寄送。':'已新增主辦人；寄信服務未設定，尚未寄出邀請，請分享活動主入口。'});
}));
app.post('/api/admin/events/:id/check-in/settings',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const mode=req.body?.mode,locked=req.body?.locked;if(!['standard','express'].includes(mode)||typeof locked!=='boolean')return res.status(400).json({error:'簽到模式設定不正確。'});
 await eventMutation(req,req.params.id,'checkin_settings_updated','UPDATE events SET checkin_mode=$2,checkin_mode_locked=$3 WHERE id=$1',[req.params.id,mode,locked]);
 res.json({ok:true,mode,locked});
}));
app.delete('/api/admin/events/:id/hosts', auth, requireDb, eventEditor, wrap(async (req,res) => {
  const email=String(req.body?.email || '').trim().toLowerCase();
  const owner=(await q(`SELECT u.email FROM events e JOIN users u ON u.id=e.owner_id WHERE e.id=$1`,[req.params.id])).rows[0];
  if(owner?.email.toLowerCase()===email) return res.status(409).json({error:'建立者的管理權限不可移除；活動負責人只能由平台調整。'});
  await eventMutation(req,req.params.id,'host_removed',`DELETE FROM event_hosts WHERE event_id=$1 AND email=$2`,[req.params.id,email]);
  res.json({ok:true});
}));

app.delete('/api/admin/events/:id', auth, requireDb, eventEditor, wrap(async (req, res) => {
  if(req.params.id === FEATURED_ID) return res.status(409).json({error:'專屬活動請設為草稿以取消公開，或設為已結束以保留紀錄。'});
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT id FROM events WHERE id=$1 FOR UPDATE`, [req.params.id]);
    if ((await client.query(`SELECT 1 FROM event_applications WHERE event_id=$1`, [req.params.id])).rowCount) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: '這場活動來自場地申請，為保留審核紀錄不能刪除；請改為草稿或已結束。' });
    }
    const n = (await client.query(`SELECT COALESCE(SUM(quantity),0)::int AS n FROM event_regs WHERE event_id=$1`, [req.params.id])).rows[0].n;
    if (n) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: '已有報名紀錄，請改為「已結束」以保留付款與簽到稽核。' });
    }
    await client.query(`DELETE FROM events WHERE id=$1`, [req.params.id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}));

app.post('/api/admin/events/:id/guests/import',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const b=req.body||{},status=b.status||'invited',sendInvites=b.send_invites===true,language=['en','ja'].includes(b.language)?b.language:'zh',inviteMessage=String(b.message||'').trim();
 if(!['invited','registered','pending_approval','waitlisted'].includes(status)||!Array.isArray(b.guests)||!b.guests.length||b.guests.length>500)return res.status(400).json({error:'每次可匯入 1–500 位來賓，請選擇有效狀態。'});
 if(b.update_existing!==undefined&&typeof b.update_existing!=='boolean')return res.status(400).json({error:'更新既有來賓設定格式不正確。'});
 if(b.reinvite_expired!==undefined&&(typeof b.reinvite_expired!=='boolean'||b.reinvite_expired&&(status!=='invited'||b.send_invites!==true)))return res.status(400).json({error:'重新邀請只能搭配寄送邀請使用。'});
 if(b.send_invites!==undefined&&typeof b.send_invites!=='boolean'||b.language!==undefined&&!['zh','en','ja'].includes(b.language)||sendInvites&&status!=='invited'||inviteMessage.length>1000)return res.status(400).json({error:'邀請寄送設定格式不正確。'});
 const invitationProviders=deliveryChannels();if(sendInvites&&!Object.values(invitationProviders).some(Boolean))return res.status(503).json({error:'邀請通知服務尚未設定，未新增來賓或排入邀請。'});
 const seen=new Set(),guests=[];
 for(const g of b.guests){const email=String(g?.email||'').trim().toLowerCase(),name=String(g?.name||'').trim();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!name||name.length>120)return res.status(400).json({error:'每位來賓都需有效姓名與 Email。'});if(!seen.has(email)){seen.add(email);guests.push({email,name});}}
 const client=await pool.connect();try{await client.query('BEGIN');
 const event=(await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
 if(!event){await client.query('ROLLBACK');return res.status(404).json({error:'找不到活動。'});}
 if(event.status==='已取消'||status==='registered'&&event.status!=='報名中'){await client.query('ROLLBACK');return res.status(409).json({error:'活動未開放報名或已取消。'});}
 let ticket=null;try{if(event.tickets.length&&(status!=='invited'||sendInvites&&b.ticket_id))ticket=selectTicket(event.tickets,b.ticket_id,Date.now(),b.unlock_code);}catch(e){await client.query('ROLLBACK');return res.status(400).json({error:e.message});}
 // 邀請信可預選票種（含隱藏票解鎖碼），來賓點開即帶入。
 const inviteQuery=status==='invited'&&ticket?'?tt='+encodeURIComponent(ticket.id)+(ticket.hidden?'&unlock_code='+encodeURIComponent(ticket.unlock_code):''):'';
 const price=ticket?.price_twd??0;
 if(status==='registered'&&price>0){await client.query('ROLLBACK');return res.status(409).json({error:'付費票不能以匯入標記為已付款；請先邀請來賓自行付款。'});}
 let added=0,updated=0,skipped=0,queued=0,deliveries=0;
 for(const guest of guests.sort((a,b)=>a.email.localeCompare(b.email))){
  const user=await accountByEmail(client,guest.email,guest.name);
  const existing=(await client.query('SELECT * FROM event_regs WHERE event_id=$1 AND user_id=$2 FOR UPDATE',[event.id,user.id])).rows[0];
  if(existing&&b.reinvite_expired&&['expired','cancelled'].includes(existing.status)){
   // 付款未完成（逾期／取消）的來賓：保存舊紀錄後改回受邀，新版本重新寄出邀請。
   await client.query('INSERT INTO event_registration_history(event_id,registration_id,user_id,snapshot) VALUES($1,$2,$3,$4)',[event.id,existing.id,user.id,JSON.stringify(existing)]);
   const version=(await client.query("UPDATE event_regs SET status='invited',amount_due=0,amount_paid=0,ticket_version=ticket_version+1,stripe_session_id=NULL,stripe_payment_intent_id=NULL,checkout_expires_at=NULL,paid_at=NULL,language=$2 WHERE id=$1 RETURNING ticket_version",[existing.id,language])).rows[0].ticket_version;
   await recordEventActivity(client,event.id,existing.id,req.auth.sub||null,'guest_reinvited');updated++;
   const count=await require('./lib/event-mailer').queueEventInvitation((sql,args)=>client.query(sql,args),{event,registrationId:existing.id,ticketVersion:version,email:guest.email,name:guest.name,language,origin:APP_BASE,token:eventInviteToken(existing.id,event),message:inviteMessage,query:inviteQuery,emailEnabled:invitationProviders.email});
   if(!count){await client.query('ROLLBACK');return res.status(409).json({error:`${guest.email} 沒有目前可用的邀請通知通路，整批未匯入。`});}queued++;deliveries+=count;continue;
  }
  if(existing){if(b.update_existing&&ticket){const changed=await changeRegistrationTicket(client,event,existing,ticket);if(changed.error){await client.query('ROLLBACK');return res.status(409).json({error:changed.error});}if(changed.changed){await recordEventActivity(client,event.id,existing.id,req.auth.sub||null,'guest_ticket_updated');updated++;continue;}}skipped++;continue;}
  if(status==='registered'){
   const used=await reservedEventSeats(client,event.id);
   if(event.capacity>0&&used>=event.capacity){await client.query('ROLLBACK');return res.status(409).json({error:'名額不足，整批未匯入。'});}
   if(ticket?.capacity>0){const count=await reservedEventSeats(client,event.id,ticket.id);if(count>=ticket.capacity){await client.query('ROLLBACK');return res.status(409).json({error:'票種名額不足，整批未匯入。'});}}
  }
  const regId=uid('r_');await client.query("INSERT INTO event_regs(id,event_id,user_id,status,amount_due,amount_paid,ticket_snapshot,note,entry_source,language) VALUES($1,$2,$3,$4,$5,0,$6,$7,$8,$9)",[regId,event.id,user.id,status,status==='invited'?0:price,ticket?JSON.stringify(ticket):null,'主辦人手動匯入',status==='invited'?'invited':'imported',language]);
  await recordEventActivity(client,event.id,regId,req.auth.sub||null,'guest_imported:'+status);added++;
  if(sendInvites){const count=await require('./lib/event-mailer').queueEventInvitation((sql,args)=>client.query(sql,args),{event,registrationId:regId,email:guest.email,name:guest.name,language,origin:APP_BASE,token:eventInviteToken(regId,event),message:inviteMessage,query:inviteQuery,emailEnabled:invitationProviders.email});if(!count){await client.query('ROLLBACK');return res.status(409).json({error:`${guest.email} 沒有目前可用的邀請通知通路，整批未匯入。`});}queued++;deliveries+=count;}
 }
 await client.query('COMMIT');res.json({ok:true,added,updated,skipped,queued,deliveries,notice:sendInvites?`已排入 ${queued} 位來賓、${deliveries} 則通知；重複來賓不會重寄${b.reinvite_expired?'（逾期／取消的來賓已重新邀請）':''}。`:'已匯入，未寄送任何通知。'});
 }catch(e){await client.query('ROLLBACK');if(e.code==='AMBIGUOUS_EMAIL')return res.status(409).json({error:e.message});throw e;}finally{client.release();}
}));

app.patch('/api/admin/events/:id/regs/:registrationId/ticket',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const client=await pool.connect();try{await client.query('BEGIN');
 const event=(await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0],reg=(await client.query('SELECT * FROM event_regs WHERE id=$1 AND event_id=$2 FOR UPDATE',[req.params.registrationId,req.params.id])).rows[0];
 if(!event||!reg){await client.query('ROLLBACK');return res.status(404).json({error:'找不到報名。'});}
 const ticket=event.tickets.find(item=>item.id===req.body?.ticket_id&&item.active);if(!ticket){await client.query('ROLLBACK');return res.status(400).json({error:'請選擇有效票種。'});}
 const changed=await changeRegistrationTicket(client,event,reg,ticket);if(changed.error){await client.query('ROLLBACK');return res.status(409).json({error:changed.error});}
 if(changed.changed)await recordEventActivity(client,event.id,reg.id,req.auth.sub||null,'guest_ticket_updated');
 await client.query('COMMIT');res.json({ok:true,changed:changed.changed,ticket_id:ticket.id,notice:'票種已更新；原票款與退款紀錄不變。'});
 }finally{await client.query('ROLLBACK');client.release();}
}));

app.get('/api/admin/events/:id/regs/:registrationId/history',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const history=(await q('SELECT snapshot,created_at FROM event_registration_history WHERE event_id=$1 AND registration_id=$2 ORDER BY id DESC',[req.params.id,req.params.registrationId])).rows;
 res.json({history});
}));
app.get('/api/admin/events/:id/regs/:registrationId/timeline',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const reg=(await q('SELECT id,created_at,status,ticket_version FROM event_regs WHERE event_id=$1 AND id=$2',[req.params.id,req.params.registrationId])).rows[0];
 if(!reg)return res.status(404).json({error:'找不到報名。'});
 const activity=(await q(`SELECT a.id,a.action,a.created_at,u.name AS actor_name FROM event_activity a LEFT JOIN users u ON u.id=a.actor_id WHERE a.event_id=$1 AND a.registration_id=$2 ORDER BY a.id DESC LIMIT 200`,[req.params.id,reg.id])).rows;
 const mail=(await q(`SELECT d.id,d.subject,d.state,m.created_at,d.provider_id,COALESCE((SELECT jsonb_agg(jsonb_build_object('type',x.event_type,'created_at',x.occurred_at) ORDER BY x.occurred_at) FROM event_delivery_events x WHERE x.provider_id=d.provider_id),'[]') AS events FROM event_deliveries d JOIN event_messages m ON m.id=d.message_id WHERE m.event_id=$1 AND m.registration_id=$2 ORDER BY m.created_at DESC LIMIT 100`,[req.params.id,reg.id])).rows;
 res.json({registration:reg,activity,mail});
}));
app.post('/api/admin/events/:id/regs/:registrationId/tickets',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const quantity=Number(req.body?.quantity);if(!Number.isInteger(quantity)||quantity<1||quantity>10)return res.status(400).json({error:'每次可贈送 1–10 張票。'});
 const client=await pool.connect();try{await client.query('BEGIN');
 const event=(await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
 const reg=(await client.query('SELECT r.*,u.name,u.email FROM event_regs r JOIN users u ON u.id=r.user_id WHERE r.id=$1 AND r.event_id=$2 FOR UPDATE OF r',[req.params.registrationId,req.params.id])).rows[0];
 if(!event||!reg)return res.status(404).json({error:'找不到報名。'});
 if(event.status!=='報名中'||reg.status!=='registered')return res.status(409).json({error:'僅可調整開放中活動的有效報名；請先處理審核與款項。'});
 const ticket=event.tickets.length?event.tickets.find(t=>t.id===req.body?.ticket_id&&t.active):null;
 if(event.tickets.length&&!ticket)return res.status(400).json({error:'請選擇有效票種。'});
 if(event.capacity>0&&(await reservedEventSeats(client,event.id))+quantity>event.capacity||ticket?.capacity>0&&(await reservedEventSeats(client,event.id,ticket.id))+quantity>ticket.capacity)return res.status(409).json({error:'剩餘名額不足。'});
 const order={id:uid('order_'),quantity,attendees:Array.from({length:quantity},()=>({name:reg.name,email:reg.email}))};
 await client.query("INSERT INTO event_ticket_orders(id,registration_id,ticket_version,ticket_snapshot,quantity,attendees,amount_due,status) VALUES($1,$2,$3,$4,$5,$6,0,'registered')",[order.id,reg.id,reg.ticket_version,JSON.stringify({...ticket,administrative_grant:true}),quantity,JSON.stringify(order.attendees)]);
 await activateAdditionalOrder(client,order,reg);
 await recordEventActivity(client,event.id,reg.id,req.auth.sub||null,'tickets_granted');
 await client.query('COMMIT');res.json({ok:true,order_id:order.id});
 }finally{await client.query('ROLLBACK');client.release();}
}));
app.delete('/api/admin/events/:id/regs/:registrationId/tickets/:attendeeId',auth,requireDb,eventEditor,wrap(async(req,res)=>{
 const client=await pool.connect();try{await client.query('BEGIN');
 await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[req.params.id]);
 const reg=(await client.query('SELECT * FROM event_regs WHERE id=$1 AND event_id=$2 FOR UPDATE',[req.params.registrationId,req.params.id])).rows[0];
 if(!reg)return res.status(404).json({error:'找不到報名。'});
 if(reg.status!=='registered'||reg.quantity<=1)return res.status(409).json({error:'僅可調整有效報名，且至少需保留一張票。'});
 const attendee=(await client.query('SELECT * FROM event_attendees WHERE id=$1 AND registration_id=$2 FOR UPDATE',[req.params.attendeeId,reg.id])).rows[0];
 if(!attendee)return res.status(404).json({error:'找不到票券。'});
 if(attendee.checked_in_at)return res.status(409).json({error:'已簽到的票券須先撤銷簽到。'});
 if(attendee.order_id){const order=(await client.query('SELECT * FROM event_ticket_orders WHERE id=$1 FOR UPDATE',[attendee.order_id])).rows[0];if(order.status!=='registered')return res.status(409).json({error:'此票款仍在處理中。'});await client.query('UPDATE event_ticket_orders SET quantity=quantity-1 WHERE id=$1',[order.id]);}
 await client.query('DELETE FROM event_attendees WHERE id=$1',[attendee.id]);
 await client.query('UPDATE event_regs SET quantity=quantity-1 WHERE id=$1',[reg.id]);
 await recordEventActivity(client,req.params.id,reg.id,req.auth.sub||null,'ticket_removed_without_refund');
 await client.query('COMMIT');res.json({ok:true,refunded:false});
 }finally{await client.query('ROLLBACK');client.release();}
}));

app.get('/api/admin/events/:id/regs', auth, requireDb, eventEditor, wrap(async (req, res) => {
  const event=(await q('SELECT starts_at,ends_at FROM events WHERE id=$1',[req.params.id])).rows[0];
  if(!event)return res.status(404).json({error:'找不到活動。'});
  const rows = (await q(
    `SELECT r.id,r.ticket_version,COALESCE(primary_attendee.name,u.name) AS name,COALESCE(primary_attendee.email,u.email) AS email,u.phone,r.note,r.answers,r.capture_required,r.authorization_expires_at,r.ticket_snapshot,r.wallet_chain,r.wallet_address,r.solana_wallet_address,r.nft_contract,r.nft_token_id,(SELECT COALESCE(SUM(f.amount),0)/100.0 FROM event_refunds f WHERE f.payment_intent=r.stripe_payment_intent_id AND f.status NOT IN ('failed','canceled')) AS amount_refunded,r.quantity,COALESCE((SELECT jsonb_agg(to_jsonb(a)||jsonb_build_object('ticket_id',COALESCE(o.ticket_snapshot->>'id',r.ticket_snapshot->>'id'),'ticket_name',COALESCE(o.ticket_snapshot->>'name',r.ticket_snapshot->>'name'),'is_additional',a.order_id IS NOT NULL) ORDER BY a.ordinal,a.id) FROM event_attendees a LEFT JOIN event_ticket_orders o ON o.id=a.order_id WHERE a.registration_id=r.id),'[]') AS attendees,r.status,r.amount_due,r.amount_paid,
       to_char(r.created_at,'YYYY/MM/DD HH24:MI') AS created_at,
       to_char(r.paid_at,'YYYY/MM/DD HH24:MI') AS paid_at,
       to_char(r.checked_in_at,'YYYY/MM/DD HH24:MI') AS checked_in_at
     FROM event_regs r JOIN users u ON u.id=r.user_id
     LEFT JOIN LATERAL (SELECT name,email FROM event_attendees WHERE registration_id=r.id ORDER BY ordinal,id LIMIT 1) primary_attendee ON true
     WHERE r.event_id=$1 ORDER BY r.created_at`, [req.params.id])).rows;
  if(EVENT_QR_SECRET){const end=event.ends_at||event.starts_at,ttlSec=end?Math.max(3600,Math.floor((+new Date(end)-Date.now())/1000)+7*86400):366*86400;for(const row of rows){const sign=attendee=>signAccessToken({sub:'event-export',ent:row.id,plan:'event-ticket',event:req.params.id,version:row.ticket_version,...(attendee?{attendee}: {})},EVENT_QR_SECRET,{ttlSec});row.checkin_token=row.quantity===1?sign():null;row.attendees=(row.attendees||[]).map(attendee=>({...attendee,checkin_token:sign(attendee.id)}));}}
  res.json({ regs: rows });
}));

app.get(['/api/admin/events/:id/check-in','/api/integrations/events/:id/check-in'],eventSessionOrKey,requireDb,eventCheckinAccess,wrap(async(req,res)=>{
 const event=(await q('SELECT title,status,tickets,checkin_mode,checkin_mode_locked FROM events WHERE id=$1',[req.params.id])).rows[0];
 if(!event)return res.status(404).json({error:'找不到活動。'});
 const rows=(await q(`SELECT r.id AS registration_id,NULL::text AS attendee_id,COALESCE(primary_attendee.name,u.name) AS name,COALESCE(primary_attendee.email,u.email) AS email,u.phone,u.name AS buyer_name,u.email AS buyer_email,
   r.status,r.checked_in_at,r.created_at,r.amount_due,r.amount_paid,r.answers,r.coupon_snapshot->>'code' AS coupon_code,r.ticket_snapshot->>'id' AS ticket_id,r.ticket_snapshot->>'name' AS ticket_name
   FROM event_regs r JOIN users u ON u.id=r.user_id LEFT JOIN LATERAL (SELECT name,email FROM event_attendees WHERE registration_id=r.id ORDER BY ordinal,id LIMIT 1) primary_attendee ON true WHERE r.event_id=$1 AND r.quantity=1
   UNION ALL
   SELECT r.id,a.id,a.name,a.email,u.phone,u.name,u.email,r.status,a.checked_in_at,r.created_at,r.amount_due,r.amount_paid,r.answers,r.coupon_snapshot->>'code',
   COALESCE(o.ticket_snapshot->>'id',r.ticket_snapshot->>'id'),COALESCE(o.ticket_snapshot->>'name',r.ticket_snapshot->>'name')
   FROM event_regs r JOIN users u ON u.id=r.user_id JOIN event_attendees a ON a.registration_id=r.id LEFT JOIN event_ticket_orders o ON o.id=a.order_id
   WHERE r.event_id=$1 AND r.quantity>1 ORDER BY created_at DESC,name`,[req.params.id])).rows;
 const allowed=req.eventCheckin.ticket_ids;
 res.json({event:{title:event.title,status:event.status},mode:event.checkin_mode,locked:event.checkin_mode_locked,can_manage:req.eventCheckin.can_manage,
   management_url:req.eventCheckin.can_manage?(req.auth.role==='admin'?'/admin/events/':APP_BASE+'/host/')+encodeURIComponent(req.params.id):null,
   tickets:(event.tickets||[]).map(ticket=>({id:ticket.id,name:ticket.name})),allowed_ticket_ids:allowed,
   guests:rows.map(row=>({...row,can_checkin:allowed.length===0||allowed.includes(row.ticket_id)}))});
}));

app.get(['/api/admin/events/:id/check-in/lookup','/api/integrations/events/:id/check-in/lookup'],eventSessionOrKey,requireDb,eventCheckinAccess,wrap(async(req,res)=>{
 if(!EVENT_QR_SECRET)return res.status(503).json({error:'活動票券 QR 尚未開通。'});
 const ticket=verifyAccessToken(String(req.query.token||''),EVENT_QR_SECRET);
 if(!ticket||ticket.plan!=='event-ticket'||ticket.event!==req.params.id)return res.status(400).json({error:'活動票券無效或已過期。'});
 const row=(await q(`SELECT r.id AS registration_id,r.status,r.ticket_version,e.status AS event_status,a.id AS attendee_id,COALESCE(a.name,u.name) AS name,COALESCE(a.email,u.email) AS email,
   COALESCE(o.ticket_snapshot->>'id',r.ticket_snapshot->>'id') AS ticket_id,COALESCE(o.ticket_snapshot->>'name',r.ticket_snapshot->>'name') AS ticket_name,COALESCE(a.checked_in_at,r.checked_in_at) AS checked_in_at,o.status AS order_status
   FROM event_regs r JOIN users u ON u.id=r.user_id JOIN events e ON e.id=r.event_id LEFT JOIN event_attendees a ON a.registration_id=r.id LEFT JOIN event_ticket_orders o ON o.id=a.order_id
   WHERE r.id=$1 AND r.event_id=$2 AND ($3::text IS NULL OR a.id=$3) ORDER BY a.ordinal LIMIT 1`,[ticket.ent,req.params.id,ticket.attendee||null])).rows[0];
 if(!row)return res.status(404).json({error:'找不到這張活動票。'});
 if(row.ticket_version!==(ticket.version??1))return res.status(409).json({error:'這是已失效的舊票券，請使用最新票券。'});
 if(row.event_status==='已取消'||row.status!=='registered'||(row.order_status&&row.order_status!=='registered'))return res.status(409).json({error:'票券尚未成立、已取消或已退款。'});
 if(req.eventCheckin.ticket_ids.length&&!req.eventCheckin.ticket_ids.includes(row.ticket_id))return res.status(403).json({error:'此簽到入口不接受這個票種。'});
 res.set('Cache-Control','no-store');res.json({guest:{...row,can_checkin:true}});
}));

app.post(['/api/admin/events/:id/check-in','/api/integrations/events/:id/check-in'],eventSessionOrKey,requireDb,eventCheckinAccess,wrap(async (req, res) => {
  const client=await pool.connect();try{await client.query('BEGIN');const q=(sql,args)=>client.query(sql,args);await q('SELECT id FROM events WHERE id=$1 FOR UPDATE',[req.params.id]);
  const b = req.body || {};
  let registrationId = String(b.registration_id || ''),ticketVersion,attendeeId=b.attendee_id;
  if (b.token) {
    const ticket = verifyAccessToken(String(b.token), EVENT_QR_SECRET);
    if (!ticket || ticket.plan !== 'event-ticket' || ticket.event !== req.params.id)
      return res.status(400).json({ error: '活動票券無效或已過期。' });
    registrationId = ticket.ent;ticketVersion=ticket.version??1;attendeeId=ticket.attendee;
  }
  if (!registrationId) return res.status(400).json({ error: '請掃描票券或選擇報名者。' });
  const reg = (await q(
    `SELECT r.id,r.status,r.quantity,r.ticket_version,r.checked_in_at,r.ticket_snapshot->>'id' AS ticket_id,u.name,u.email,e.status AS event_status
     FROM event_regs r JOIN users u ON u.id=r.user_id JOIN events e ON e.id=r.event_id
     WHERE r.id=$1 AND r.event_id=$2 FOR UPDATE OF r`,
    [registrationId, req.params.id]
  )).rows[0];
  if (!reg) return res.status(404).json({ error: '找不到這張活動票。' });
  if(reg.event_status==='已取消')return res.status(409).json({error:'活動已取消，票券無法使用。'});
  if (reg.status !== 'registered') return res.status(409).json({ error: '票券尚未成立、已取消或已退款。' });
  if(ticketVersion!==undefined&&ticketVersion!==reg.ticket_version)return res.status(409).json({error:'這是已失效的舊票券，請使用最新票券。'});
  if(reg.quantity>1&&!attendeeId)return res.status(400).json({error:'請選擇一位參加者或掃描個人票券。'});
  const attendee=(await q(`SELECT a.*,COALESCE(o.ticket_snapshot->>'id',r.ticket_snapshot->>'id') AS ticket_id FROM event_attendees a JOIN event_regs r ON r.id=a.registration_id LEFT JOIN event_ticket_orders o ON o.id=a.order_id WHERE a.registration_id=$1 AND ($2::text IS NULL OR a.id=$2) ORDER BY a.ordinal LIMIT 1`,[reg.id,attendeeId||null])).rows[0];
  if(attendeeId&&!attendee)return res.status(404).json({error:'找不到此參加者的票券。'});
  if(req.eventCheckin.ticket_ids.length&&!req.eventCheckin.ticket_ids.includes(attendee?.ticket_id||reg.ticket_id))return res.status(403).json({error:'此簽到入口不接受這個票種。'});
  if(attendee?.order_id&&!(await q("SELECT 1 FROM event_ticket_orders WHERE id=$1 AND status='registered'",[attendee.order_id])).rowCount)return res.status(409).json({error:'此加購票尚未成立或已退款。'});
  let duplicate;
  if(attendee){
    const changed=await q('UPDATE event_attendees SET checked_in_at=now(),checked_in_by=$2 WHERE id=$1 AND checked_in_at IS NULL RETURNING id',[attendee.id,req.auth.sub||'agent']);duplicate=!changed.rowCount;
    await q(`UPDATE event_regs SET checked_in_at=CASE WHEN NOT EXISTS(SELECT 1 FROM event_attendees WHERE registration_id=$1 AND checked_in_at IS NULL) THEN now() ELSE NULL END,checked_in_by=$2 WHERE id=$1`,[reg.id,req.auth.sub||'agent']);
  }else{const changed=await q('UPDATE event_regs SET checked_in_at=now(),checked_in_by=$2 WHERE id=$1 AND checked_in_at IS NULL RETURNING id',[reg.id,req.auth.sub||'agent']);duplicate=!changed.rowCount;}
  await recordEventActivity(client,req.params.id,reg.id,req.auth.sub||null,duplicate?'checkin_repeated':'checked_in');await client.query('COMMIT');res.json({ok:true,duplicate,guest:{id:reg.id,attendee_id:attendee?.id,name:attendee?.name||reg.name,email:attendee?.email||reg.email}});
  }finally{await client.query('ROLLBACK');client.release();}
}));

app.delete(['/api/admin/events/:id/check-in/:registrationId','/api/integrations/events/:id/check-in/:registrationId'],eventSessionOrKey,requireDb,eventCheckinAccess,wrap(async (req, res) => {
  const client=await pool.connect();try{await client.query('BEGIN');const q=(sql,args)=>client.query(sql,args);await q('SELECT id FROM events WHERE id=$1 FOR UPDATE',[req.params.id]);
  const reg=(await q("SELECT id,quantity,ticket_snapshot->>'id' AS ticket_id FROM event_regs WHERE id=$1 AND event_id=$2",[req.params.registrationId,req.params.id])).rows[0];
  if(!reg)return res.status(404).json({error:'找不到這張活動票。'});
  const attendeeId=req.query.attendee_id;
  if(reg.quantity>1&&!attendeeId)return res.status(400).json({error:'請選擇一位參加者。'});
  const attendee=attendeeId?(await q(`SELECT COALESCE(o.ticket_snapshot->>'id',r.ticket_snapshot->>'id') AS ticket_id FROM event_attendees a JOIN event_regs r ON r.id=a.registration_id LEFT JOIN event_ticket_orders o ON o.id=a.order_id WHERE a.registration_id=$1 AND a.id=$2`,[reg.id,attendeeId])).rows[0]:null;
  if(attendeeId&&!attendee)return res.status(404).json({error:'找不到此參加者。'});
  if(req.eventCheckin.ticket_ids.length&&!req.eventCheckin.ticket_ids.includes(attendee?.ticket_id||reg.ticket_id))return res.status(403).json({error:'此簽到入口不接受這個票種。'});
  const result=await q('UPDATE event_attendees SET checked_in_at=NULL,checked_in_by=NULL WHERE registration_id=$1 AND ($2::text IS NULL OR id=$2) RETURNING id',[reg.id,attendeeId||null]);
  if(attendeeId&&!result.rowCount)return res.status(404).json({error:'找不到此參加者。'});
  await q('UPDATE event_regs SET checked_in_at=NULL,checked_in_by=NULL WHERE id=$1',[reg.id]);await recordEventActivity(client,req.params.id,reg.id,req.auth.sub||null,'checkin_undone');await client.query('COMMIT');res.json({ok:true});
  }finally{await client.query('ROLLBACK');client.release();}
}));

async function saveAdditionalRefund(client,order,refund,requestId=null){
 await client.query(`INSERT INTO event_refunds(id,registration_id,payment_intent,amount,status,request_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,request_id=COALESCE(event_refunds.request_id,EXCLUDED.request_id)`,[refund.id,order.registration_id,order.stripe_payment_intent_id,refund.amount,refund.status,requestId]);
 const totals=refundTotals(order.amount_paid*100,(await client.query('SELECT amount,status FROM event_refunds WHERE payment_intent=$1',[order.stripe_payment_intent_id])).rows);
 if(totals.status==='refunded'&&order.status!=='refunded'){
  await client.query('DELETE FROM event_attendees WHERE order_id=$1',[order.id]);
  await client.query('UPDATE event_regs SET quantity=quantity-$2 WHERE id=$1 AND ticket_version=$3',[order.registration_id,order.quantity,order.ticket_version]);
 }
 await client.query('UPDATE event_ticket_orders SET status=$2 WHERE id=$1',[order.id,totals.status]);return totals;
}
app.post('/api/admin/events/:id/orders/:orderId/refund',auth,adminOnly,requireDb,wrap(async(req,res)=>{
 if(!stripe)return res.status(503).json({error:'Stripe 尚未設定。'});
 const requestId=req.body?.request_id;if(typeof requestId!=='string'||!/^[a-zA-Z0-9_-]{16,80}$/.test(requestId))return res.status(400).json({error:'請提供有效退款識別碼。'});
 const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[req.params.id]);
 const reg=(await client.query('SELECT r.* FROM event_regs r JOIN event_ticket_orders o ON o.registration_id=r.id WHERE o.id=$1 AND r.event_id=$2 FOR UPDATE OF r',[req.params.orderId,req.params.id])).rows[0];
 if(!reg)return res.status(404).json({error:'找不到加購訂單。'});
 const order=(await client.query('SELECT * FROM event_ticket_orders WHERE id=$1 FOR UPDATE',[req.params.orderId])).rows[0];
 if(!order.stripe_payment_intent_id||order.amount_paid<=0)return res.status(409).json({error:'這筆加購沒有可退票款。'});
 const key=order.stripe_payment_intent_id+':'+requestId,previous=(await client.query('SELECT * FROM event_refunds WHERE payment_intent=$1',[order.stripe_payment_intent_id])).rows,existing=previous.find(r=>r.request_id===key),amount=Number(req.body.amount_twd);
 if(existing){if(amount*100!==existing.amount)return res.status(409).json({error:'同一退款請求不可變更金額。'});await client.query('COMMIT');return res.json({ok:existing.status==='succeeded',already:true,status:existing.status,amount_twd:amount});}
 const totals=refundTotals(order.amount_paid*100,previous);if(!Number.isSafeInteger(amount)||amount<=0||amount*100>totals.remaining)return res.status(409).json({error:'退款金額超過剩餘可退額度或格式不正確。'});
 const refund=await stripe.refunds.create({payment_intent:order.stripe_payment_intent_id,amount:amount*100,metadata:{kind:'event-additional-tickets',order_id:order.id}},{idempotencyKey:'event-refund-'+key});
 const out=await saveAdditionalRefund(client,order,refund,key);await recordEventActivity(client,req.params.id,reg.id,req.auth.sub||null,'additional_refund_'+refund.status);await client.query('COMMIT');res.json({ok:refund.status==='succeeded',status:refund.status,amount_twd:amount,remaining_twd:out.remaining/100});
 }finally{await client.query('ROLLBACK');client.release();}
}));

async function saveEventRefund(client,reg,refund,requestId=null){
 await client.query(`INSERT INTO event_refunds(id,registration_id,payment_intent,amount,status,request_id) VALUES($1,$2,$3,$4,$5,$6)
 ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,request_id=COALESCE(event_refunds.request_id,EXCLUDED.request_id)`,[refund.id,reg.id,reg.stripe_payment_intent_id,refund.amount,refund.status,requestId]);
 const rows=(await client.query('SELECT amount,status FROM event_refunds WHERE payment_intent=$1',[reg.stripe_payment_intent_id])).rows;
 // 參加者自行退票扣下的手續費（refund_fee_twd）不退：應退總額＝實收−手續費，退完即視為 refunded。
 const keptFee=Math.max(0,Number(reg.refund_fee_twd||0));
 const totals=refundTotals((reg.amount_paid-keptFee)*100,rows);
 if(totals.status==='registered'&&!['registered','refund_pending','refunded'].includes(reg.status))totals.status=reg.status;
 // 自行退票失敗（Stripe 回 failed／canceled 且沒有任何成功退款）時清掉手續費，回到一般已付款票券
 await client.query('UPDATE event_regs SET status=$2,refunded_at=now(),stripe_refund_id=$3,refund_status=$4,refund_fee_twd=CASE WHEN $6 THEN 0 ELSE refund_fee_twd END WHERE id=$1 AND stripe_payment_intent_id=$5',[reg.id,totals.status,refund.id,refund.status,reg.stripe_payment_intent_id,keptFee>0&&totals.status==='registered'&&totals.succeeded===0&&totals.pending===0]);
 return totals;
}
app.post('/api/admin/events/:id/regs/:registrationId/refund',auth,adminOnly,requireDb,wrap(async(req,res)=>{
 if(!stripe)return res.status(503).json({error:'Stripe 尚未設定。'});
 const requestId=req.body?.request_id;
 if(requestId!==undefined&&(typeof requestId!=='string'||!/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)))return res.status(400).json({error:'退款請求識別碼無效。'});
 const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[req.params.id]);
 const reg=(await client.query('SELECT * FROM event_regs WHERE id=$1 AND event_id=$2 FOR UPDATE',[req.params.registrationId,req.params.id])).rows[0];
 if(!reg)return res.status(404).json({error:'找不到報名紀錄。'});
 if(!reg.stripe_payment_intent_id||reg.amount_paid<=0||!['registered','refund_pending','refunded','pending_approval'].includes(reg.status))return res.status(409).json({error:'沒有可退款的已付款票券。'});
 if((await client.query("SELECT 1 FROM event_ticket_orders WHERE registration_id=$1 AND ticket_version=$2 AND status IN ('registered','pending_payment','refund_pending') AND amount_due>0 LIMIT 1",[reg.id,reg.ticket_version])).rowCount)return res.status(409).json({error:'請先處理加購票退款，再退回原始票款。'});
 const previous=(await client.query('SELECT * FROM event_refunds WHERE payment_intent=$1',[reg.stripe_payment_intent_id])).rows;
 const existing=requestId&&previous.find(r=>r.request_id===reg.stripe_payment_intent_id+':'+requestId);
 if(existing){if(req.body.amount_twd!==undefined&&Number(req.body.amount_twd)*100!==existing.amount)return res.status(409).json({error:'同一退款識別碼不可變更金額。'});await client.query('COMMIT');return res.json({ok:existing.status==='succeeded',already:true,refund_id:existing.id,status:existing.status,amount_twd:existing.amount/100});}
 const totals=refundTotals(reg.amount_paid*100,previous),amount=req.body?.amount_twd===undefined?totals.remaining:Number(req.body.amount_twd)*100;
 if(req.body.amount_twd!==undefined&&!Number.isSafeInteger(Number(req.body.amount_twd)))return res.status(400).json({error:'請輸入整數新台幣金額。'});
 if(!Number.isSafeInteger(amount)||amount<=0||amount>totals.remaining)return res.status(409).json({error:'退款金額須大於 0，且不可超過目前可退金額。',remaining_twd:totals.remaining/100});
 if(req.body.amount_twd!==undefined&&!requestId)return res.status(400).json({error:'部分退款需提供請求識別碼以防重複。'});
 const key=reg.stripe_payment_intent_id+':'+(requestId||`full-${previous.length}`);
 const refund=await stripe.refunds.create({payment_intent:reg.stripe_payment_intent_id,amount,metadata:{kind:'event-registration',registration_id:reg.id}},{idempotencyKey:'event-refund-'+key});
 const updated=await saveEventRefund(client,reg,refund,key);
 await recordEventActivity(client,req.params.id,reg.id,req.auth.sub||null,'refund_'+refund.status+':'+amount);
 await client.query('COMMIT');res.json({ok:refund.status==='succeeded',refund_id:refund.id,status:refund.status,amount_twd:amount/100,remaining_twd:updated.remaining/100,ticket_status:updated.status});
 }finally{await client.query('ROLLBACK');client.release();}
}));

/* ---- 前台管理：空間介紹圖片上傳（menu 頁四樓照片） ---- */
const UPLOAD_SPACE_DIR = path.join(__dirname, 'uploads', 'space');
fs.mkdirSync(UPLOAD_SPACE_DIR, { recursive: true });
const spaceUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_SPACE_DIR),
    filename: (req, file, cb) => cb(null, buildSafeSpaceFilename(file.originalname, file.mimetype)),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 2 },
  fileFilter: (_req, file, cb) => {
    const err = assertSpaceImageFile({ mimetype: file.mimetype, size: 0 });
    cb(err ? new Error(err) : null, !err);
  },
});
app.post('/api/admin/upload/space', auth, adminOnly, (req, res) => {
  spaceUpload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    if (!req.file) return res.status(400).json({ error: 'file required' });
    const sizeErr = assertSpaceImageFile({ mimetype: req.file.mimetype, size: req.file.size });
    if (sizeErr) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
      return res.status(400).json({ error: sizeErr });
    }
    const head = fs.readFileSync(req.file.path).subarray(0, 12);
    if (sniffImageType(head) !== req.file.mimetype) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: '檔案內容不是有效的圖片。' });
    }
    return res.json({ url: `/uploads/space/${req.file.filename}` });
  });
});

/* ---- 前台管理：網站內容（首頁公告等 key-value） ---- */
app.post('/api/admin/content', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const key = (req.body.key || '').trim();
  if (req.auth.brands && key !== 'menu') return res.status(403).json({ error: '此內容由言文字管理員管理。' });
  if (!PUBLIC_CONTENT_KEYS.includes(key)) return res.status(400).json({ error: '不允許的公開內容鍵值。' });
  if (req.auth.brands) {
    const others = v => JSON.stringify(tableOrders.MenuLib.parseMenuDoc(v).items.filter(it => !req.auth.brands.includes(it.venue)).sort((a, b) => a.id < b.id ? -1 : 1));
    const old = await menuJson();
    if (others(old) !== others(String(req.body.value ?? ''))) return res.status(403).json({ error: '只能修改自己店別的品項。' });
  }
  // 估清與剩餘份數由 POS 即時維護：整份菜單存檔一律沿用資料庫現值，不讓後台草稿把份數倒回（鎖住 menu 列，避免和送單扣份數互相覆蓋）
  // 菜單（KK 11/11 分品牌）：後台仍送整份，伺服器依品項歸屬拆回各品牌列，只寫有變動的品牌
  const client = key === 'menu' ? await pool.connect() : null;
  try {
    let value = String(req.body.value ?? '');
    if (client) {
      await client.query('BEGIN'); const Q = client.query.bind(client); await menuLock(Q);
      const cur = await menuRead(Q);
      value = tableOrders.keepLiveMenuFields(cur.json, value);
      await menuWrite(Q, cur.json, value, { brand: cur.brand });
    } else await q(`INSERT INTO site_content (key,value,updated_at) VALUES ($1,$2,now())
           ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,
      [key, value]);
    if (client) await client.query('COMMIT');
  } catch (e) { if (client) await client.query('ROLLBACK').catch(() => {}); throw e; } finally { if (client) client.release(); }
  res.json({ ok: true });
}));

/* ---- 系統設定：只有超管可管理；值以 APP_SECRET 衍生金鑰加密，機敏值永不讀回 ---- */
const systemSettings = require('./lib/system-settings');
app.get('/api/admin/system-settings', auth, adminOnly, superOnly, requireDb, wrap(async (_req,res)=>{
  res.set('Cache-Control','no-store');
  const rows=(await q('SELECT key,value FROM system_settings')).rows;
  res.json({settings:systemSettings.describe(rows),blocked:systemSettings.blocked,restart_required:true});
}));
// live 鍵（ezPay 發票、LINE Pay 對帳）存檔後：本服務立刻套用，另一個服務在下一個請求（距上次載入逾 60 秒）重載；程序內排程模式另有每分鐘計時器
async function refreshLiveSettings(){const rows=(await q('SELECT key,value FROM system_settings')).rows;systemSettings.refresh(rows,process.env,SECRET);liveSettings.markFresh();}
app.post('/api/admin/system-settings', auth, adminOnly, superOnly, requireDb, wrap(async (req,res)=>{
  const key=String(req.body?.key||'');
  if(!systemSettings.byKey.has(key))return res.status(400).json({error:'未知的系統設定。'});
  const live=systemSettings.isLive(key);
  if(req.body?.clear===true){await q('DELETE FROM system_settings WHERE key=$1',[key]);if(live)await refreshLiveSettings();return res.json({ok:true,restart_required:!live});}
  const value=systemSettings.validate(key,req.body?.value);
  if(!value)return res.status(400).json({error:'設定值不可空白；如要改回部署環境值，請使用清除覆寫。'});
  await q(`INSERT INTO system_settings(key,value,updated_by,updated_at) VALUES($1,$2,$3,now())
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_by=EXCLUDED.updated_by,updated_at=now()`,
    [key,systemSettings.encrypt(key,value,SECRET),req.auth.agent?'admin-api-key':actorOf(req.auth)]);
  if(live)await refreshLiveSettings();
  res.json({ok:true,restart_required:!live});
}));

/* ---- 前台管理：社群經營（IG/X 貼文規劃；不串接平台 API，僅供內容管理與排程） ---- */
const SOCIAL_PLATFORMS = ['ig', 'x', 'threads'];
const SOCIAL_STATUS = ['draft', 'ready', 'scheduled', 'publishing', 'published', 'error', 'archived'];
// 排程時間一律以台北時間讀寫（與部署環境時區脫鉤）
const SEL_POST = `id,brand,account,platform,post_type,status,title,caption,caption_en,caption_ja,hashtags,pages,images,
  to_char(scheduled_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD"T"HH24:MI') AS scheduled_at,
  to_char(published_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD"T"HH24:MI') AS published_at,
  external_url,series,phase,cta,audience,metrics,notes`;
// 'YYYY-MM-DDTHH:mm'（datetime-local）→ 以台北時間解讀為絕對時刻；空值回 null、無效回 NaN Date
function parseTaipei(s) {
  if (!s) return null;
  return new Date(String(s).trim().replace(' ', 'T').slice(0, 16) + ':00+08:00');
}

app.get('/api/admin/social/posts', auth, adminOnly, requireDb, wrap(async (_req, res) => {
  const rows = (await q(`SELECT ${SEL_POST} FROM social_posts ORDER BY scheduled_at NULLS LAST, id`)).rows;
  res.json({ posts: rows });
}));

app.post('/api/admin/social/posts', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  const title = (b.title || '').trim();
  if (!title) return res.status(400).json({ error: '請輸入貼文標題。' });
  const platform = SOCIAL_PLATFORMS.includes(b.platform) ? b.platform : 'ig';
  const status = SOCIAL_STATUS.includes(b.status) ? b.status : 'draft';
  // 類型依平台白名單校驗（IG↔X 切換時避免殘留不合法類型）
  const TYPE_BY_PLATFORM = { ig: ['carousel', 'image', 'reels'], x: ['text', 'image'], threads: ['text', 'image'] };
  const postType = TYPE_BY_PLATFORM[platform].includes(b.post_type) ? b.post_type : TYPE_BY_PLATFORM[platform][0];
  const scheduledAt = parseTaipei(b.scheduled_at);
  if (scheduledAt && isNaN(scheduledAt.getTime())) return res.status(400).json({ error: '排程時間格式不正確。' });
  const publishedAt = parseTaipei(b.published_at);
  if (publishedAt && isNaN(publishedAt.getTime())) return res.status(400).json({ error: '發布時間格式不正確。' });
  const externalUrl = (b.external_url || '').trim();
  if (externalUrl && !/^https?:\/\//i.test(externalUrl)) return res.status(400).json({ error: '連結僅接受 http(s) 網址。' });
  const pages = platform !== 'ig' ? [] : (Array.isArray(b.pages) ? b.pages : []);   // X／Threads 貼文不留頁面殘骸
  // 品牌與帳號（資料中樞 KK 11/19）：帳號決定由誰發——空白／emoji0701＝官網 ig-publish（版型渲染），門市帳號與 Threads＝Hermes 發佈器
  const account = String(b.account ?? '').trim().slice(0, 60);
  let brand; try { brand = hub.ACCOUNTS[account] || (hub.BRANDS[String(b.brand || '').toUpperCase()] ? String(b.brand).toUpperCase() : 'TTH'); } catch { brand = 'TTH'; }
  const images = Array.isArray(b.images) ? b.images : [];
  const metrics = (b.metrics && typeof b.metrics === 'object' && !Array.isArray(b.metrics)) ? b.metrics : {};
  const vals = [
    title, platform, postType, status, String(b.caption ?? ''), String(b.caption_en ?? ''), String(b.caption_ja ?? ''), (b.hashtags || '').trim(),
    JSON.stringify(pages), JSON.stringify(images), scheduledAt, publishedAt,
    externalUrl, (b.series || '').trim(), (b.phase || '').trim(),
    (b.cta || '').trim(), (b.audience || '').trim(), JSON.stringify(metrics), String(b.notes ?? ''),
  ];
  if (b.id) {
    const r = await q(
      `UPDATE social_posts SET title=$2,platform=$3,post_type=$4,status=$5,caption=$6,caption_en=$7,caption_ja=$8,hashtags=$9,pages=$10,images=$11,
         scheduled_at=$12,published_at=$13,external_url=$14,series=$15,phase=$16,cta=$17,audience=$18,metrics=$19,notes=$20,brand=$21,account=$22,updated_at=now()
       WHERE id=$1 RETURNING id`, [b.id, ...vals, brand, account]);
    if (!r.rows[0]) return res.status(404).json({ error: '找不到貼文。' });
    return res.json({ ok: true, id: b.id });
  }
  const id = uid('sp_');
  await q(
    `INSERT INTO social_posts (id,title,platform,post_type,status,caption,caption_en,caption_ja,hashtags,pages,images,scheduled_at,published_at,external_url,series,phase,cta,audience,metrics,notes,brand,account)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`, [id, ...vals, brand, account]);
  res.json({ ok: true, id });
}));

app.delete('/api/admin/social/posts/:id', auth, adminOnly, requireDb, wrap(async (req, res) => {
  await q(`DELETE FROM social_posts WHERE id=$1`, [req.params.id]);
  // 墓碑：刪除種子貼文要記下來，否則下次部署 seed 會復活
  if (/^sp_seed_/.test(req.params.id)) {
    const row = (await q(`SELECT value FROM site_content WHERE key='social_seed_deleted'`)).rows[0];
    let dead = [];
    try { dead = JSON.parse((row && row.value) || '[]'); } catch (_) { dead = []; }
    if (!Array.isArray(dead)) dead = [];
    if (!dead.includes(req.params.id)) dead.push(req.params.id);
    await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('social_seed_deleted',$1,now())
             ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [JSON.stringify(dead)]);
  }
  res.json({ ok: true });
}));

/* ---- 廣告總覽：投放紀錄（實際投放於 Meta 廣告管理員操作，此處記錄與追蹤） ---- */
const AD_LAYERS = ['awareness', 'retarget', 'action'];
const AD_STATUS = ['planned', 'running', 'done'];

app.get('/api/admin/ads/campaigns', auth, adminOnly, requireDb, wrap(async (_req, res) => {
  const rows = (await q(`SELECT id,post_id,layer,status,
      to_char(start_date,'YYYY-MM-DD') AS start_date, to_char(end_date,'YYYY-MM-DD') AS end_date,
      budget,spent,metrics,notes FROM ad_campaigns ORDER BY start_date NULLS LAST, created_at DESC`)).rows;
  res.json({ campaigns: rows });
}));

app.post('/api/admin/ads/campaigns', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const b = req.body || {};
  const layer = AD_LAYERS.includes(b.layer) ? b.layer : 'awareness';
  const status = AD_STATUS.includes(b.status) ? b.status : 'planned';
  const D = /^\d{4}-\d{2}-\d{2}$/;
  const start = String(b.start_date || '').trim() || null;
  const end = String(b.end_date || '').trim() || null;
  if ((start && !D.test(start)) || (end && !D.test(end))) return res.status(400).json({ error: '日期格式須為 YYYY-MM-DD。' });
  if (start && end && end < start) return res.status(400).json({ error: '結束日不可早於開始日。' });
  const budget = Math.max(0, Math.round(Number(b.budget) || 0));
  const spent = Math.max(0, Math.round(Number(b.spent) || 0));
  const postId = String(b.post_id || '').trim();
  if (postId && !(await q(`SELECT 1 FROM social_posts WHERE id=$1`, [postId])).rows[0]) return res.status(400).json({ error: '關聯貼文不存在。' });
  const metrics = (b.metrics && typeof b.metrics === 'object' && !Array.isArray(b.metrics)) ? b.metrics : {};
  const vals = [postId, layer, status, start, end, budget, spent, JSON.stringify(metrics), String(b.notes ?? '')];
  if (b.id) {
    const r = await q(`UPDATE ad_campaigns SET post_id=$2,layer=$3,status=$4,start_date=$5,end_date=$6,budget=$7,spent=$8,metrics=$9,notes=$10,updated_at=now()
       WHERE id=$1 RETURNING id`, [b.id, ...vals]);
    if (!r.rows[0]) return res.status(404).json({ error: '找不到投放紀錄。' });
    return res.json({ ok: true, id: b.id });
  }
  const id = uid('adc_');
  await q(`INSERT INTO ad_campaigns (id,post_id,layer,status,start_date,end_date,budget,spent,metrics,notes)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [id, ...vals]);
  res.json({ ok: true, id });
}));

app.delete('/api/admin/ads/campaigns/:id', auth, adminOnly, requireDb, wrap(async (req, res) => {
  await q(`DELETE FROM ad_campaigns WHERE id=$1`, [req.params.id]);
  res.json({ ok: true });
}));

/* ---- 前台管理：社群貼文圖片上傳 ---- */
const UPLOAD_SOCIAL_DIR = path.join(__dirname, 'uploads', 'social');
fs.mkdirSync(UPLOAD_SOCIAL_DIR, { recursive: true });
const socialUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_SOCIAL_DIR),
    filename: (req, file, cb) => cb(null, buildSafeSocialFilename(file.originalname, file.mimetype)),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 2 },
  fileFilter: (_req, file, cb) => {
    const err = assertSocialImageFile({ mimetype: file.mimetype, size: 0 });
    cb(err ? new Error(err) : null, !err);
  },
});
app.post('/api/admin/upload/social', auth, adminOnly, (req, res) => {
  socialUpload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    if (!req.file) return res.status(400).json({ error: 'file required' });
    const sizeErr = assertSocialImageFile({ mimetype: req.file.mimetype, size: req.file.size });
    if (sizeErr) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
      return res.status(400).json({ error: sizeErr });
    }
    // 用戶端 MIME 可偽造：讀檔頭驗 magic bytes，內容與宣告不符即拒收
    let sniffed = null;
    try {
      const fd = fs.openSync(req.file.path, 'r');
      const head = Buffer.alloc(12);
      fs.readSync(fd, head, 0, 12, 0);
      fs.closeSync(fd);
      sniffed = sniffImageType(head);
    } catch (_) {}
    if (sniffed !== req.file.mimetype) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
      return res.status(400).json({ error: '檔案內容不是有效的圖片。' });
    }
    return res.json({ url: `/uploads/social/${req.file.filename}` });
  });
});

/* ---- IG 自動發佈（spec：docs/superpowers/specs/2026-08-17-ig-autopublish-design.md） ---- */
const igPublisher = require('./lib/ig-publisher');
const igDeps = () => ({ q, port: PORT, siteBase: SITE_BASE, uploadDir: UPLOAD_SOCIAL_DIR });

// 手動即發單篇（測試／補發用）；不看 scheduled_at，但仍走禁用字＋render 守門
app.post('/api/admin/social/:id/publish-ig', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const post = (await q(`SELECT * FROM social_posts WHERE id=$1`, [req.params.id])).rows[0];
  if (!post) return res.status(404).json({ error: '找不到貼文。' });
  if (post.platform !== 'ig') return res.status(400).json({ error: '僅 IG 貼文可發佈。' });
  if (post.status === 'published') return res.status(400).json({ error: '此貼文已發佈過。' });
  try {
    const r = await igPublisher.publishPost(post, igDeps());
    await igPublisher.markPublished(igDeps(), post.id, r);
    res.json({ ok: true, url: r.externalUrl, images: r.images, duplicate: !!r.duplicate });
  } catch (e) {
    await q(`UPDATE social_posts SET status='error', notes=left(concat('[ig-publish] ', $2::text, E'\n', notes), 2000), updated_at=now() WHERE id=$1`,
      [post.id, e.message]);
    res.status(502).json({ error: e.message });
  }
}));

hub.register(app, { auth, adminOnly, requireDb, wrap, q, uid, igPublisher, multer });

const igComposer = require('./lib/ig-composer');

// X 貼文 AI 起草：主題 → 中日雙語推文草稿（沿用 IG 補產的品牌鐵律與禁用字守門；需 ANTHROPIC_API_KEY）
app.post('/api/admin/x/compose', auth, adminOnly, wrap(async (req, res) => {
  const topic = String((req.body || {}).topic || '').trim();
  if (!topic) return res.status(400).json({ error: '請輸入主題或想講的事。' });
  const t = new Date(Date.now() + 8 * 3600e3), p2 = n => String(n).padStart(2, '0');
  const today = `${t.getUTCFullYear()}-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())}`;
  const { BRAND, milestone } = igComposer;
  const system = `你是「${BRAND.name}」的 X(Twitter) 文案主筆。位置：${BRAND.address}（${BRAND.mrt}）。
營業：${BRAND.hours}。空間：${BRAND.floors}。時程：${BRAND.nodes}。
今天是 ${today}。目前階段：${milestone(today)}。

鐵律：
1. 內容必須對應目前階段的真實狀態，絕不超前或虛構進度。
2. 嚴禁任何住宿類表述（住宿、床位、過夜、hotel、宿泊…）；床位一律稱「席位」；二樓口徑＝「24 小時看書休憩」。
3. 品牌英文名一律「emoji」、帳號一律「@emoji0701」；嚴禁出現「yanwenzi」任何形式。
4. 不用 AI 味用語（賦能、沉浸式、一站式、無縫、極致、快來、別錯過、讓我們一起…）。表情符號最多 1 個，可以不用。
5. 語氣：內斂、誠實、短句、像人寫的。不油、不喊口號。不提任何價格數字。
6. 中文版與日文版各自道地改寫，不逐字翻譯；各不超過 X 字數上限（中日字元以 2 計，約 140 字）。

只輸出一個 JSON 物件，不要 code fence、不要任何其他文字。`;
  const user = `任務：依主題寫一則 X 推文。主題：${topic}
輸出 JSON 格式：
{"title":"後台管理用標題，15 字內，格式：X｜主題","caption":"中文推文","caption_ja":"日文版推文"}`;
  try {
    const out = await igComposer.askClaude(system, user);
    const draft = { title: String(out.title || '').trim(), caption: String(out.caption || '').trim(), caption_ja: String(out.caption_ja || '').trim() };
    if (!draft.caption) return res.status(502).json({ error: 'AI 回應缺 caption，請再試一次。' });
    const banned = igPublisher.checkBanned({ caption: [draft.title, draft.caption, draft.caption_ja].join('\n') });
    if (banned.length) return res.status(502).json({ error: `AI 產文含禁用字（${banned.join('、')}），請再試一次。` });
    res.json({ ok: true, draft });
  } catch (e) { res.status(502).json({ error: e.message }); }
}));

// 素材庫：KK 丟素材到專案資料夾 → 上傳（既有 /api/admin/upload/social）→ 在此登記；補產器優先取用
app.post('/api/admin/ig/assets', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const url = String((req.body || {}).url || '').trim();
  const note = String((req.body || {}).note || '').trim();
  // MinIO 物件儲存 URL 或站內上傳路徑皆可；https 禁引號空白（photo 會內插 style 屬性）
  if (!/^(\/uploads\/social\/|https:\/\/[^'"\s]+$)/.test(url)) return res.status(400).json({ error: '素材 url 須為 /uploads/social/ 路徑或 https URL。' });
  if (!note) return res.status(400).json({ error: '請附素材說明（AI 產文要呼應照片內容）。' });
  const id = uid('iga_');
  await q(`INSERT INTO ig_assets (id,url,note) VALUES ($1,$2,$3)`, [id, url, note]);
  res.json({ ok: true, id });
}));

// 素材檔案直傳：multipart file＋note → MinIO assets/（未設 S3 則落 uploads/social）→ 登記 ig_assets
const assetUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1, parts: 4 } });
app.post('/api/admin/ig/assets/upload', auth, adminOnly, requireDb, (req, res) => {
  assetUpload.single('file')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    try {
      const f = req.file;
      if (!f) return res.status(400).json({ error: 'file required' });
      const sizeErr = assertSocialImageFile({ mimetype: f.mimetype, size: f.size });
      if (sizeErr) return res.status(400).json({ error: sizeErr });
      if (sniffImageType(f.buffer.subarray(0, 12)) !== f.mimetype) return res.status(400).json({ error: '檔案內容不是有效的圖片。' });
      const note = String((req.body || {}).note || '').trim();
      if (!note) return res.status(400).json({ error: '請附素材說明（AI 產文要呼應照片內容）。' });
      const filename = buildSafeSocialFilename(f.originalname, f.mimetype);
      let url = await igPublisher.uploadAsset(f.buffer, filename, f.mimetype);
      if (!url) { fs.writeFileSync(path.join(UPLOAD_SOCIAL_DIR, filename), f.buffer); url = `/uploads/social/${filename}`; }
      const id = uid('iga_');
      await q(`INSERT INTO ig_assets (id,url,note) VALUES ($1,$2,$3)`, [id, url, note]);
      res.json({ ok: true, id, url });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
});

// 菜單品項圖片：MinIO assets/menu-*（未設 S3 則落 uploads/menu）。回 { url }
const UPLOAD_MENU_DIR = path.join(__dirname, 'uploads', 'menu');
fs.mkdirSync(UPLOAD_MENU_DIR, { recursive: true });
const menuUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 2 } });
app.post('/api/admin/upload/menu', auth, adminOnly, (req, res) => {
  menuUpload.single('file')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Upload failed' });
    try {
      const f = req.file;
      if (!f) return res.status(400).json({ error: 'file required' });
      const sizeErr = assertSocialImageFile({ mimetype: f.mimetype, size: f.size });
      if (sizeErr) return res.status(400).json({ error: sizeErr });
      if (sniffImageType(f.buffer.subarray(0, 12)) !== f.mimetype) return res.status(400).json({ error: '檔案內容不是有效的圖片。' });
      const filename = 'menu-' + buildSafeSocialFilename(f.originalname, f.mimetype);
      let url = await igPublisher.uploadAsset(f.buffer, filename, f.mimetype);
      if (!url) { fs.writeFileSync(path.join(UPLOAD_MENU_DIR, filename), f.buffer); url = `/uploads/menu/${filename}`; }
      res.json({ url });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
});

app.get('/api/admin/ig/assets', auth, adminOnly, requireDb, wrap(async (_req, res) => {
  res.json({ assets: (await q(`SELECT * FROM ig_assets ORDER BY created_at DESC LIMIT 100`)).rows });
}));

app.get('/api/admin/ig/status', auth, adminOnly, requireDb, wrap(async (_req, res) => {
  const token = await igPublisher.getToken(igDeps());
  const nextUp = (await q(`SELECT id,title,to_char(scheduled_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD HH24:MI') AS at
    FROM social_posts WHERE platform='ig' AND status='scheduled' AND scheduled_at IS NOT NULL ORDER BY scheduled_at LIMIT 5`)).rows;
  const errors = (await q(`SELECT id,title FROM social_posts WHERE platform='ig' AND status='error' ORDER BY updated_at DESC LIMIT 5`)).rows;
  // 過期逾 24h 的排程不會自動補發（見 ig-publisher.publishDue），列出供後台改期
  const stale = (await q(`SELECT id,title,to_char(scheduled_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD HH24:MI') AS at
    FROM social_posts WHERE platform='ig' AND status='scheduled' AND scheduled_at <= now() - interval '24 hours' ORDER BY scheduled_at`)).rows;
  const assetStats = (await q(`SELECT count(*)::int AS total, count(*) FILTER (WHERE used_by='')::int AS unused FROM ig_assets`)).rows[0];
  const recentPublished = (await q(`SELECT id,title,external_url,to_char(published_at AT TIME ZONE 'Asia/Taipei','MM-DD HH24:MI') AS at
    FROM social_posts WHERE platform='ig' AND status='published' ORDER BY published_at DESC NULLS LAST LIMIT 5`)).rows;
  const utm = (await q(`SELECT source,medium,sum(hits)::int AS hits FROM utm_hits
    WHERE day > (now() AT TIME ZONE 'Asia/Taipei')::date - 30 GROUP BY 1,2 ORDER BY 3 DESC LIMIT 10`)).rows;
  const today = new Date().toLocaleDateString('en-CA', {timeZone:'Asia/Taipei'});
  const since = new Date(Date.now() - 29 * 86400e3).toLocaleDateString('en-CA', {timeZone:'Asia/Taipei'});
  res.json({
    autopublish: process.env.IG_AUTOPUBLISH === '1',
    igUserId: process.env.IG_USER_ID || 'me',
    hasToken: !!token,
    hasAiKey: !!process.env.ANTHROPIC_API_KEY,
    s3: !!(process.env.S3_ENDPOINT && process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY),
    mediaDir: !!process.env.MEDIA_DIR,
    assets: assetStats,
    banned: igPublisher.bannedList(),
    next: nextUp, errors, stale, recentPublished, utm,
    aiReferrals: await ai.report(q, since, today, bookingAttr),
    aiCrawlers: await crawlers.report(q, since, today),
  });
}));

// 物件儲存清單（MinIO）：找出未登記進 ig_assets 的原始素材
app.get('/api/admin/ig/storage', auth, adminOnly, wrap(async (req, res) => {
  const prefix = /^[\w./-]{0,80}$/.test(req.query.prefix || '') ? (req.query.prefix || 'assets/') : 'assets/';
  res.json({ objects: await igPublisher.listAssets(prefix) });
}));

// IG 成效回填：以 permalink 對應 /me/media，逐篇拉 insights 寫回 social_posts.metrics（週報／排程調整依據）
app.get('/api/admin/ig/insights', auth, adminOnly, requireDb, wrap(async (_req, res) => {
  const token = await igPublisher.getToken(igDeps());
  if (!token) return res.status(502).json({ error: 'IG token 未設定。' });
  const G = 'https://graph.instagram.com/v23.0';
  const get = async (path, qs) => {
    const r = await fetch(`${G}/${path}?${new URLSearchParams(Object.assign({}, qs, { access_token: token }))}`);
    const j = await r.json(); if (!r.ok || j.error) throw new Error(JSON.stringify(j.error || j)); return j;
  };
  const account = await get('me', { fields: 'username,followers_count,follows_count,media_count' });
  const media = (await get('me/media', { fields: 'id,permalink,timestamp,media_type,like_count,comments_count', limit: 50 })).data || [];
  const posts = (await q(`SELECT id,title,external_url,metrics FROM social_posts WHERE platform='ig' AND status='published'
    AND (external_url<>'' OR coalesce(metrics->>'media_id','')<>'')`)).rows;
  const norm = u => String(u || '').replace(/\/+$/, '').replace(/\?.*$/, '');
  const out = [];
  for (const post of posts) {
    let m = post.external_url ? media.find(x => norm(x.permalink) === norm(post.external_url)) : null;
    // 有 media_id（發佈時即存）就直查，不受 /me/media 只回最新 50 則的限制
    if (!m && post.metrics?.media_id) m = await get(post.metrics.media_id, { fields: 'id,permalink,media_type,like_count,comments_count' }).catch(() => null);
    if (!m) { out.push({ id: post.id, title: post.title, matched: false }); continue; }
    const metrics = { media_id: m.id, media_type: m.media_type, likes: m.like_count || 0, comments: m.comments_count || 0 };
    try {
      const ins = (await get(`${m.id}/insights`, { metric: 'reach,saved,shares,views,total_interactions,follows,profile_visits' })).data || [];
      for (const it of ins) metrics[it.name] = (it.values && it.values[0] && it.values[0].value) || 0;
    } catch (e) { metrics.insights_error = e.message.slice(0, 200); }
    metrics.fetched_at = new Date().toISOString();
    await q(`UPDATE social_posts SET metrics=$2, updated_at=now() WHERE id=$1`, [post.id, JSON.stringify(metrics)]);
    out.push({ id: post.id, title: post.title, matched: true, url: post.external_url, ...metrics });
  }
  res.json({ account, posts: out });
}));

/* ---- 活動前台：公開列表、私人連結、報名付款與票券 ---- */
function publicEvent(event,lang){
 if(event.registration_mode==='closed')return {id:event.id,slug:event.slug,title:{en:'Buyout event',ja:'貸切イベント'}[lang]||'包場活動',visibility:'private',registration_mode:'closed',status:event.status,location:publicText(event.location),starts_at:event.starts_at,ends_at:event.ends_at,starts_at_iso:event.starts_at_iso,ends_at_iso:event.ends_at_iso};
 const out=publicEventCopy(localizeEvent(event,lang));out.can_contact_host=!!(event.owner_id||event.event_details?.contact_email);delete out.owner_id;if(out.event_details)delete out.event_details.contact_email;return out;
}
function eventReferralToken(registrationId,event){
 const end=event.ends_at||event.starts_at,ttlSec=end?Math.max(86400,Math.floor((+new Date(end)-Date.now())/1000)+30*86400):366*86400;
 return signAccessToken({sub:'event-referral',ent:registrationId,plan:'event-referral',event:event.id},SECRET,{ttlSec});
}
function eventInviteToken(registrationId,event){
 const end=event.ends_at||event.starts_at,ttlSec=end?Math.max(3600,Math.floor((+new Date(end)-Date.now())/1000)+7*86400):366*86400;
 return signAccessToken({sub:'event-invite',ent:registrationId,plan:'event-invite',event:event.id},SECRET,{ttlSec});
}
function eventInviteClaims(token,eventId){const value=verifyAccessToken(String(token||''),SECRET);return value?.plan==='event-invite'&&value.event===eventId?value:null;}
app.get('/api/events', optionalAuth, requireDb, wrap(async (req, res) => {
  await autoEndEvents.maybe();
  const member = req.auth?.sub ? (await memberAccessFor(req.auth.sub)).active : false;
  const events = (await q(
    `SELECT ${SEL_EVENT},
       (SELECT COALESCE(SUM(r.quantity),0)::int FROM event_regs r WHERE r.event_id=e.id AND r.status='registered') AS reg_count
     FROM events e WHERE status IN ('預告','報名中') AND (visibility='public' OR registration_mode='closed' OR (visibility='members' AND $1))
     ORDER BY starts_at ASC NULLS LAST`, [member]
  )).rows;
  // ?past=1：再附最近 90 天已結束的公開活動（最多 12 場、新到舊），官網列表放在最下方弱化顯示
  const past = req.query.past === '1' ? (await q(
    `SELECT ${SEL_EVENT}, 0 AS reg_count FROM events e WHERE status='已結束' AND visibility='public' AND COALESCE(registration_mode,'native')<>'closed'
       AND COALESCE(ends_at,starts_at)>now()-interval '90 days' ORDER BY starts_at DESC NULLS LAST LIMIT 12`)).rows : null;
  res.json({ events: events.map(e => publicEvent(e, req.query.lang)), ...(past ? { past: past.map(e => publicEvent(e, req.query.lang)) } : {}) });
}));

function ownsEventCheckout(session,auth){
  const metadata=session?.metadata||{};
  return ['event-registration','event-additional-tickets'].includes(metadata.kind)&&(auth?.sub?metadata.user_id===auth.sub:metadata.kind==='event-registration'&&metadata.guest_registration==='true');
}

app.post('/api/events/checkout/verify', optionalAuth, requireDb, wrap(async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Stripe 尚未設定。' });
  const id = String(req.body?.session_id || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return res.status(400).json({ error: '付款識別碼格式不正確。' });
  const session = await stripe.checkout.sessions.retrieve(id);
  if (!ownsEventCheckout(session,req.auth))
    return res.status(403).json({ error: '付款資料不屬於目前帳號。' });
  await fulfillEventCheckout(session);
  await fulfillAdditionalCheckout(session);
  const reg = (await q(`SELECT r.id,r.status,r.event_id,e.visibility,e.starts_at,e.ends_at FROM event_regs r JOIN events e ON e.id=r.event_id WHERE r.id=$1`, [session.metadata.registration_id])).rows[0];
  const additional=session.metadata.kind==='event-additional-tickets'?(await q('SELECT status FROM event_ticket_orders WHERE id=$1 AND registration_id=$2',[session.metadata.order_id,reg?.id])).rows[0]:null;
  res.json({ paid: session.payment_status==='paid'&&reg?.status === 'registered'&&(session.metadata.kind!=='event-additional-tickets'||additional?.status==='registered'), registration_id: reg?.id, event_id: reg?.event_id, status:reg?.status, order_status:additional?.status,referral_token:reg?.status==='registered'&&reg.visibility==='public'?eventReferralToken(reg.id,reg):undefined });
}));

app.get('/api/events/:id/orders',auth,requireDb,wrap(async(req,res)=>{
 const orders=(await q(`SELECT o.id,o.quantity,o.amount_due,o.amount_paid,o.status,o.ticket_snapshot-'unlock_code' AS ticket_snapshot,o.tax_snapshot FROM event_ticket_orders o JOIN event_regs r ON r.id=o.registration_id AND r.ticket_version=o.ticket_version WHERE r.event_id=$1 AND r.user_id=$2 ORDER BY o.created_at`,[req.params.id,req.auth.sub])).rows;res.json({orders});
}));
app.delete('/api/events/:id/orders/:orderId',auth,requireDb,wrap(async(req,res)=>{
 const client=await pool.connect();try{await client.query('BEGIN');
 await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[req.params.id]);
 const reg=(await client.query('SELECT * FROM event_regs WHERE event_id=$1 AND user_id=$2 FOR UPDATE',[req.params.id,req.auth.sub])).rows[0];
 const order=reg&&(await client.query('SELECT * FROM event_ticket_orders WHERE id=$1 AND registration_id=$2 AND ticket_version=$3 FOR UPDATE',[req.params.orderId,reg.id,reg.ticket_version])).rows[0];
 if(!order)return res.status(404).json({error:'找不到此加購訂單。'});
 if(order.status==='cancelled')return res.json({ok:true});
 if(reg.status!=='registered'||order.status!=='registered'||order.amount_due>0)return res.status(409).json({error:'僅可自行取消已成立的免費加購，付費票請聯絡言文字退款。'});
 if((await client.query('SELECT 1 FROM event_attendees WHERE order_id=$1 AND checked_in_at IS NOT NULL',[order.id])).rowCount)return res.status(409).json({error:'已使用的票券不可取消。'});
 await client.query('DELETE FROM event_attendees WHERE order_id=$1',[order.id]);
 await client.query('UPDATE event_regs SET quantity=quantity-$2 WHERE id=$1',[reg.id,order.quantity]);
 await client.query("UPDATE event_ticket_orders SET status='cancelled' WHERE id=$1",[order.id]);
 await recordEventActivity(client,req.params.id,reg.id,req.auth.sub,'additional_cancelled');
 await client.query('COMMIT');res.json({ok:true});
 }finally{await client.query('ROLLBACK');client.release();}
}));
app.post('/api/events/:id/additional-tickets',auth,requireDb,wrap(async(req,res)=>{
 const quantity=Number(req.body?.quantity||1);if(!Number.isInteger(quantity)||quantity<1||quantity>MAX_EVENT_TICKETS_PER_ORDER||req.body?.coupon_code)return res.status(400).json({error:`每次可加購 1–${MAX_EVENT_TICKETS_PER_ORDER} 組票，且不適用優惠碼。`});
 const client=await pool.connect();try{await client.query('BEGIN');const event=(await client.query('SELECT * FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
 const reg=(await client.query('SELECT r.*,u.name,u.email FROM event_regs r JOIN users u ON u.id=r.user_id WHERE event_id=$1 AND user_id=$2 FOR UPDATE OF r',[req.params.id,req.auth.sub])).rows[0];
 if(!event||event.status!=='報名中'||!reg||reg.status!=='registered')return res.status(409).json({error:'僅有效報名的購買者可加購開放中的活動。'});
 const settings=event.registration_settings||{};
 if(settings.group_registration===false||settings.requires_approval)return res.status(409).json({error:'目前不開放加購，審核制活動請聯絡主辦人。'});
 const pending=(await client.query("SELECT * FROM event_ticket_orders WHERE registration_id=$1 AND ticket_version=$2 AND status='pending_payment' ORDER BY created_at DESC LIMIT 1",[reg.id,reg.ticket_version])).rows[0];
 if(pending){if(!stripe)return res.status(503).json({error:'須先核對上一筆加購付款。'});const session=await stripe.checkout.sessions.retrieve(pending.stripe_session_id);
  if(session.payment_status==='paid'){await client.query('COMMIT');await fulfillAdditionalCheckout(session);return res.json({ok:true,already:true});}
  if(session.status==='open'&&session.expires_at>Date.now()/1000){await client.query('COMMIT');return res.json({url:session.url,pending:true,session_id:session.id,order_id:pending.id});}
  if(session.status!=='expired')return res.status(409).json({error:'上一筆付款仍在處理中。'});
  await client.query("UPDATE event_ticket_orders SET status='expired' WHERE id=$1",[pending.id]);
 }
 let ticket=null,price,taxSnapshot;try{if(!event.tickets?.some(t=>t.active))throw Error('這場活動尚未開賣。');ticket=selectTicket(event.tickets,req.body?.ticket_id,Date.now(),req.body?.unlock_code);if(ticket?.requires_approval)throw Error('需審核票種不可自行加購，請聯絡主辦人。');const priced=taxPrice(event.registration_settings?.tax,ticketPrice(ticket,req.body?.amount_twd)*quantity);price=priced.price;taxSnapshot=priced.tax;}catch(e){return res.status(400).json({error:e.message});}
 const seatCount=quantity*Number(ticket?.attendees_per_unit||1);
 // 會員公開活動：加購的每位入場者同樣加收場地茶飲費
 const venueFeeTwd=venueFees.attendeeVenueFeePerTicket(event)*seatCount,ticketTotalTwd=price;price+=venueFeeTwd;
 if(event.capacity>0&&(await reservedEventSeats(client,event.id))+seatCount>event.capacity)return res.status(409).json({error:'剩餘名額不足。'});
 if(ticket?.capacity>0&&(await reservedEventSeats(client,event.id,ticket.id))+seatCount>ticket.capacity)return res.status(409).json({error:'此票種剩餘名額不足。'});
 if(price>0&&(!stripe||!STRIPE_WEBHOOK_SECRET))return res.status(503).json({error:'付款服務尚未設定。'});
 const id=uid('order_'),attendees=Array.from({length:seatCount},()=>({name:reg.name,email:reg.email}));
 await client.query('INSERT INTO event_ticket_orders(id,registration_id,ticket_version,ticket_snapshot,quantity,attendees,amount_due,status,tax_snapshot,venue_fee_twd) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[id,reg.id,reg.ticket_version,ticket?JSON.stringify(ticket):null,quantity,JSON.stringify(attendees),price,price?'pending_payment':'registered',taxSnapshot?JSON.stringify(taxSnapshot):null,venueFeeTwd]);
 if(!price){await activateAdditionalOrder(client,{id,quantity,attendees},reg);await client.query('COMMIT');return res.json({ok:true});}
 const lang=['en','ja'].includes(req.body?.lang)?'/'+req.body.lang:'',url=SITE_BASE+lang+'/events/'+encodeURIComponent(event.slug);
 const session=await stripe.checkout.sessions.create({mode:'payment',payment_method_types:['card'],customer_email:reg.email,expires_at:Math.floor(Date.now()/1000)+1800,
 line_items:[...(ticketTotalTwd>0?[{price_data:{currency:'twd',unit_amount:ticketTotalTwd*100,product_data:{name:event.title+' · 加購 '+quantity+' 張票'}},quantity:1}]:[]),...(venueFeeTwd>0?[{price_data:{currency:'twd',unit_amount:venueFees.PUBLIC_PER_PERSON_TWD*100,product_data:{name:'場地茶飲費（每張票 NT$'+venueFees.PUBLIC_PER_PERSON_TWD+'，附茶飲一杯）'}},quantity}]:[])],success_url:appEventUrl(event.slug,req.body?.lang,'result=paid&s={CHECKOUT_SESSION_ID}'),cancel_url:appEventUrl(event.slug,req.body?.lang,'result=canceled'),metadata:{kind:'event-additional-tickets',order_id:id,registration_id:reg.id,event_id:event.id,user_id:req.auth.sub}});
 await client.query('UPDATE event_ticket_orders SET stripe_session_id=$2,expires_at=to_timestamp($3) WHERE id=$1',[id,session.id,session.expires_at]);await client.query('COMMIT');
 trackBooking(req, { kind: 'event', brand: 'EMOJI', refId: session.id, value: price });
 res.json({url:session.url,session_id:session.id,order_id:id});
 }finally{await client.query('ROLLBACK');client.release();}
}));

app.get('/api/events/:id/guests',requireDb,wrap(async(req,res)=>{
 const event=(await q("SELECT id FROM events WHERE id=$1 AND status<>'草稿' AND event_details->>'show_guest_list'='true'",[req.params.id])).rows[0];
 if(!event)return res.status(404).json({error:'此活動未公開來賓名單。'});
 const after=req.query.after;if(after!==undefined&&(typeof after!=='string'||after.length>500))return res.status(400).json({error:'名單分頁格式錯誤。'});
 const rows=(await q("SELECT DISTINCT a.name FROM event_attendees a JOIN event_regs r ON r.id=a.registration_id WHERE r.event_id=$1 AND r.status='registered' AND a.show_name=true AND ($2::text IS NULL OR a.name>$2) ORDER BY a.name LIMIT 101",[event.id,after??null])).rows;
 const guests=rows.slice(0,100);res.json({guests,next:rows.length>100?guests[99].name:null});
}));
app.patch('/api/events/:id/profile',auth,requireDb,wrap(async(req,res)=>{
 if(typeof req.body?.visible!=='boolean')return res.status(400).json({error:'公開設定格式錯誤。'});
 const result=await q(`UPDATE event_attendees a SET show_name=$3 FROM event_regs r WHERE a.registration_id=r.id AND r.event_id=$1 AND r.status='registered' AND a.email=lower($2) RETURNING a.id`,[req.params.id,req.auth.email||'',req.body.visible]);
 if(!result.rowCount)return res.status(404).json({error:'找不到自己的有效票券。'});res.json({ok:true});
}));

app.get('/api/events/:id/receipt',auth,requireDb,wrap(async(req,res)=>{
 const row=req.query.order?(await q(`SELECT o.id AS number,o.amount_due,o.amount_paid,o.paid_at,o.tax_snapshot,o.ticket_snapshot,o.quantity,o.stripe_payment_intent_id,u.name,u.email,e.title,e.starts_at,e.location,e.translations
   FROM event_ticket_orders o JOIN event_regs r ON r.id=o.registration_id JOIN users u ON u.id=r.user_id JOIN events e ON e.id=r.event_id
   WHERE r.event_id=$1 AND r.user_id=$2 AND o.id=$3 AND o.amount_paid>0`,[req.params.id,req.auth.sub,req.query.order])).rows[0]:(await q(`SELECT r.id AS number,r.amount_due,r.amount_paid,r.paid_at,r.tax_snapshot,r.ticket_snapshot,r.quantity,r.stripe_payment_intent_id,u.name,u.email,e.title,e.starts_at,e.location,e.translations
   FROM event_regs r JOIN users u ON u.id=r.user_id JOIN events e ON e.id=r.event_id WHERE r.event_id=$1 AND r.user_id=$2 AND r.amount_paid>0`,[req.params.id,req.auth.sub])).rows[0];
 if(!row)return res.status(404).json({error:'找不到付款收據。'});
 const localized=localizeEvent(row,req.query.lang);
 let url=null;if(stripe&&row.stripe_payment_intent_id){try{const intent=await stripe.paymentIntents.retrieve(row.stripe_payment_intent_id,{expand:['latest_charge']}),providerUrl=intent.latest_charge?.receipt_url;if(providerUrl?.startsWith('https://'))url=providerUrl;}catch(error){console.warn('[event-receipt] Stripe 收據讀取失敗：',error.message);}}
 res.set('Cache-Control','no-store');res.json({url,receipt:{number:row.number,issued_at:row.paid_at,event_title:localized.title,starts_at:row.starts_at,location:localized.location,buyer_name:row.name,buyer_email:row.email,ticket_name:row.ticket_snapshot?.name||localized.title,quantity:row.quantity,subtotal_twd:row.tax_snapshot?.taxable_twd??row.amount_due,tax:row.tax_snapshot||null,total_twd:row.amount_paid,currency:'TWD',collector:'言文字'}});
}));

app.get('/api/events/:id/ticket',auth,requireDb,wrap(async(req,res)=>{
 if(!EVENT_QR_SECRET)return res.status(503).json({error:'活動票券 QR 尚未開通。'});
 if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});
 const rows=(await q(`SELECT r.id,r.user_id,r.ticket_version,r.checked_in_at AS booking_checked_in,e.id AS event_id,e.starts_at,e.ends_at,e.event_details,
 a.id AS attendee_id,a.name,a.email,a.show_name,a.checked_in_at FROM event_regs r JOIN events e ON e.id=r.event_id LEFT JOIN event_attendees a ON a.registration_id=r.id LEFT JOIN event_ticket_orders o ON o.id=a.order_id
 WHERE (a.order_id IS NULL OR o.status='registered') AND e.id=$1 AND r.status='registered' AND e.status<>'已取消' AND (r.user_id=$2 OR a.email=lower($3)) ORDER BY r.created_at,a.ordinal`,[req.params.id,req.auth.sub,req.auth.email||''])).rows;
 if(!rows.length)return res.status(404).json({error:'找不到有效活動票券。'});
 const tickets=rows.map(a=>{const end=a.ends_at||a.starts_at,ttlSec=end?Math.max(3600,Math.floor((+new Date(end)-Date.now())/1000)+7*86400):366*86400;
 return {name:a.name,email:a.email,attendee_id:a.attendee_id,can_edit:a.user_id===req.auth.sub,can_share:a.email===String(req.auth.email||'').toLowerCase(),show_name:a.show_name,checked_in_at:a.checked_in_at||a.booking_checked_in,
 token:signAccessToken({sub:req.auth.sub,ent:a.id,plan:'event-ticket',event:a.event_id,version:a.ticket_version,...(a.attendee_id?{attendee:a.attendee_id}:{})},EVENT_QR_SECRET,{ttlSec})};});
 const wallet=rows[0].event_details?.mode==='online'?{google:false,apple:false}:{google:!!eventWallets.googleConfig(),apple:!!eventWallets.appleConfig()};res.json({token:tickets[0].token,tickets,wallet,registration_id:rows[0].id,checked_in_at:rows[0].booking_checked_in});
}));

async function eventWalletTicket(req){
 if(!EVENT_QR_SECRET)throw Object.assign(Error('活動票券 QR 尚未開通。'),{status:503});if(!req.auth.sub)throw Object.assign(Error('請以會員身分登入。'),{status:403});
 const attendee=String(req.query.attendee||''),row=(await q(`SELECT e.id,e.slug,e.title,e.location,e.starts_at,e.ends_at,e.translations,e.event_details,r.id AS registration_id,r.user_id,r.ticket_version,r.ticket_snapshot,
  a.id AS attendee_id,a.name,a.email,o.ticket_snapshot AS order_ticket FROM event_regs r JOIN events e ON e.id=r.event_id LEFT JOIN event_attendees a ON a.registration_id=r.id LEFT JOIN event_ticket_orders o ON o.id=a.order_id
  WHERE e.id=$1 AND r.status='registered' AND e.status<>'已取消' AND COALESCE(e.event_details->>'mode','offline')<>'online' AND (r.user_id=$2 OR a.email=lower($3)) AND ($4='' OR a.id=$4) AND (a.order_id IS NULL OR o.status='registered') ORDER BY r.created_at,a.ordinal LIMIT 1`,[req.params.id,req.auth.sub,req.auth.email||'',attendee])).rows[0];
 if(!row)throw Object.assign(Error('找不到可加入錢包的現場活動票券。'),{status:404});const end=row.ends_at||row.starts_at,ttlSec=end?Math.max(3600,Math.floor((+new Date(end)-Date.now())/1000)+7*86400):366*86400,localized=localizeEvent(row,req.query.lang),serial=row.attendee_id||row.registration_id;
 return {event:{...localized,id:row.id,slug:row.slug,starts_at:row.starts_at,ends_at:row.ends_at,accent:row.event_details?.accent},ticket:{serial,name:row.name,ticket_name:row.order_ticket?.name||row.ticket_snapshot?.name||localized.title,token:signAccessToken({sub:req.auth.sub,ent:row.registration_id,plan:'event-ticket',event:row.id,version:row.ticket_version,...(row.attendee_id?{attendee:row.attendee_id}:{})},EVENT_QR_SECRET,{ttlSec})}};
}
async function eventWalletTicketBySerial(serial,lang='zh'){
 const row=(await q(`SELECT e.id,e.slug,e.title,e.location,e.starts_at,e.ends_at,e.translations,e.event_details,r.id AS registration_id,r.user_id,r.ticket_version,r.ticket_snapshot,
  a.id AS attendee_id,a.name,a.email,o.ticket_snapshot AS order_ticket FROM event_regs r JOIN events e ON e.id=r.event_id LEFT JOIN event_attendees a ON a.registration_id=r.id LEFT JOIN event_ticket_orders o ON o.id=a.order_id
  WHERE (a.id=$1 OR (a.id IS NULL AND r.id=$1)) AND r.status='registered' AND e.status<>'已取消' AND COALESCE(e.event_details->>'mode','offline')<>'online' AND (a.order_id IS NULL OR o.status='registered') LIMIT 1`,[serial])).rows[0];
 if(!row)return null;const end=row.ends_at||row.starts_at,ttlSec=end?Math.max(3600,Math.floor((+new Date(end)-Date.now())/1000)+7*86400):366*86400,localized=localizeEvent(row,lang);
 return {event:{...localized,id:row.id,slug:row.slug,starts_at:row.starts_at,ends_at:row.ends_at,accent:row.event_details?.accent},ticket:{serial,name:row.name,ticket_name:row.order_ticket?.name||row.ticket_snapshot?.name||localized.title,token:signAccessToken({sub:row.user_id,ent:row.registration_id,plan:'event-ticket',event:row.id,version:row.ticket_version,...(row.attendee_id?{attendee:row.attendee_id}:{})},EVENT_QR_SECRET,{ttlSec})}};
}
async function rememberWalletIssue(provider,data,lang){await q(`INSERT INTO event_wallet_issues(provider,serial,event_id,language) VALUES($1,$2,$3,$4) ON CONFLICT(provider,serial) DO UPDATE SET event_id=$3,language=$4,updated_at=now(),last_error=NULL`,[provider,data.ticket.serial,data.event.id,['en','ja'].includes(lang)?lang:'zh']);}
app.get('/api/events/:id/wallet/google',auth,requireDb,wrap(async(req,res)=>{
 let data;try{data=await eventWalletTicket(req);}catch(error){return res.status(error.status||500).json({error:error.message});}const config=eventWallets.googleConfig();if(!config)return res.status(503).json({error:'Google Wallet 尚未設定。'});await rememberWalletIssue('google',data,req.query.lang);res.set('Cache-Control','no-store');res.json({url:eventWallets.googleWalletUrl(config,{...data,origin:SITE_BASE})});
}));
app.get('/api/events/:id/wallet/apple',auth,requireDb,wrap(async(req,res)=>{
 let data;try{data=await eventWalletTicket(req);}catch(error){return res.status(error.status||500).json({error:error.message});}const config=eventWallets.appleConfig();if(!config)return res.status(503).json({error:'Apple Wallet 尚未設定。'});let pass;try{await rememberWalletIssue('apple',data,req.query.lang);pass=await eventWallets.appleWalletPass(config,{...data,origin:SITE_BASE,secret:EVENT_QR_SECRET});}catch(error){console.warn('[event-wallet] Apple pass 建立失敗：',error.message);return res.status(502).json({error:'Apple Wallet 票券建立失敗，請稍後再試。'});}res.set({'Cache-Control':'no-store','Content-Type':'application/vnd.apple.pkpass','Content-Disposition':`attachment; filename="${data.ticket.serial}.pkpass"`}).send(pass);
}));

function appleWalletRequest(req,res){const config=eventWallets.appleConfig(),safe=value=>/^[A-Za-z0-9_-]{1,200}$/.test(String(value||''));if(!config||req.params.passTypeIdentifier!==config.passTypeIdentifier||req.params.deviceId&&!safe(req.params.deviceId)||req.params.serial&&!safe(req.params.serial)){res.sendStatus(404);return null;}return config;}
app.post('/api/wallet/apple/v1/devices/:deviceId/registrations/:passTypeIdentifier/:serial',requireDb,wrap(async(req,res)=>{const config=appleWalletRequest(req,res);if(!config)return;const serial=String(req.params.serial),issue=(await q("SELECT 1 FROM event_wallet_issues WHERE provider='apple' AND serial=$1",[serial])).rows[0];if(!issue||!eventWallets.verifyAppleToken(EVENT_QR_SECRET,serial,req.get('authorization')))return res.sendStatus(401);const token=String(req.body?.pushToken||'');if(!/^[A-Fa-f0-9]{32,256}$/.test(token)||String(req.params.deviceId).length>200)return res.sendStatus(400);const result=await q(`INSERT INTO event_apple_devices(device_id,serial,push_token) VALUES($1,$2,$3) ON CONFLICT(device_id,serial) DO UPDATE SET push_token=$3 RETURNING (xmax=0) AS inserted`,[req.params.deviceId,serial,token]);res.sendStatus(result.rows[0].inserted?201:200);}));
app.delete('/api/wallet/apple/v1/devices/:deviceId/registrations/:passTypeIdentifier/:serial',requireDb,wrap(async(req,res)=>{const config=appleWalletRequest(req,res);if(!config)return;const serial=String(req.params.serial);if(!eventWallets.verifyAppleToken(EVENT_QR_SECRET,serial,req.get('authorization')))return res.sendStatus(401);await q('DELETE FROM event_apple_devices WHERE device_id=$1 AND serial=$2',[req.params.deviceId,serial]);res.sendStatus(200);}));
app.get('/api/wallet/apple/v1/devices/:deviceId/registrations/:passTypeIdentifier',requireDb,wrap(async(req,res)=>{const config=appleWalletRequest(req,res);if(!config)return;const since=Number(req.query.passesUpdatedSince||0);if(!Number.isFinite(since)||since<0)return res.sendStatus(400);const rows=(await q(`SELECT i.serial,extract(epoch FROM i.updated_at)*1000 AS tag FROM event_apple_devices d JOIN event_wallet_issues i ON i.provider='apple' AND i.serial=d.serial WHERE d.device_id=$1 AND extract(epoch FROM i.updated_at)*1000>$2 ORDER BY i.updated_at`,[req.params.deviceId,since])).rows;if(!rows.length)return res.sendStatus(204);res.json({serialNumbers:rows.map(row=>row.serial),lastUpdated:String(Math.floor(Math.max(...rows.map(row=>Number(row.tag)))))});}));
app.get('/api/wallet/apple/v1/passes/:passTypeIdentifier/:serial',requireDb,wrap(async(req,res)=>{const config=appleWalletRequest(req,res);if(!config)return;const serial=String(req.params.serial),issue=(await q("SELECT language,updated_at FROM event_wallet_issues WHERE provider='apple' AND serial=$1",[serial])).rows[0];if(!issue||!eventWallets.verifyAppleToken(EVENT_QR_SECRET,serial,req.get('authorization')))return res.sendStatus(401);const data=await eventWalletTicketBySerial(serial,issue.language);if(!data)return res.sendStatus(410);const modified=new Date(issue.updated_at),since=new Date(req.get('if-modified-since')||0);if(Number.isFinite(+since)&&Math.floor(+since/1000)>=Math.floor(+modified/1000))return res.sendStatus(304);const pass=await eventWallets.appleWalletPass(config,{...data,origin:SITE_BASE,secret:EVENT_QR_SECRET});res.set({'Last-Modified':modified.toUTCString(),'Content-Type':'application/vnd.apple.pkpass'}).send(pass);}));
app.post('/api/wallet/apple/v1/log',rateLimit({max:30,windowMs:60000}),wrap(async(req,res)=>{for(const line of Array.isArray(req.body?.logs)?req.body.logs.slice(0,20):[])console.warn('[apple-wallet]',String(line).slice(0,500));res.sendStatus(200);}));

// Changing the attendee id revokes that person's old QR without invalidating the other tickets.
app.patch('/api/events/:id/attendees/:attendeeId',auth,requireDb,wrap(async(req,res)=>{
 const name=String(req.body?.name||'').trim(),email=String(req.body?.email||'').trim().toLowerCase();
 if(!name||name.length>120||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:'請提供有效姓名與 Email。'});
 const client=await pool.connect();try{await client.query('BEGIN');
 const event=(await client.query('SELECT status,ends_at FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
 if(!event||event.status!=='報名中'||event.ends_at&&+new Date(event.ends_at)<=Date.now())return res.status(409).json({error:'活動已關閉，無法修改參加者。'});
 const attendee=(await client.query(`SELECT a.*,r.status FROM event_attendees a JOIN event_regs r ON r.id=a.registration_id WHERE a.id=$1 AND r.event_id=$2 AND r.user_id=$3 FOR UPDATE OF r`,[req.params.attendeeId,req.params.id,req.auth.sub])).rows[0];
 if(!attendee)return res.status(404).json({error:'找不到可修改的票券。'});
 if(attendee.status!=='registered'||attendee.checked_in_at)return res.status(409).json({error:'僅可修改尚未簽到的有效票券。'});
 const id=uid('ea_');await client.query('UPDATE event_attendees SET id=$2,name=$3,email=$4,show_name=false WHERE id=$1',[attendee.id,id,name,email]);
 await recordEventActivity(client,req.params.id,attendee.registration_id,req.auth.sub,'attendee_updated');
 await client.query('COMMIT');res.json({ok:true,attendee_id:id});
 }finally{await client.query('ROLLBACK');client.release();}
}));

app.post('/api/events/:id/feedback',auth,requireDb,wrap(async(req,res)=>{
 const rating=req.body?.rating,comment=req.body?.comment||'';
 if(!Number.isInteger(rating)||rating<1||rating>5||typeof comment!=='string'||comment.length>5000)return res.status(400).json({error:'請提供 1–5 分評分，文字最多 5000 字。'});
 const result=await q(`INSERT INTO event_feedback(event_id,user_id,rating,comment)
 SELECT DISTINCT e.id,$2::text,$3::int,$4::text FROM events e JOIN event_regs r ON r.event_id=e.id AND (r.user_id=$2 OR EXISTS(SELECT 1 FROM event_attendees a WHERE a.registration_id=r.id AND a.email=lower($5)))
 WHERE e.id=$1 AND r.status='registered' AND e.status<>'已取消' AND COALESCE(e.ends_at,e.starts_at)<=now()
 ON CONFLICT(event_id,user_id) DO UPDATE SET rating=$3,comment=$4,updated_at=now() RETURNING event_id`,[req.params.id,req.auth.sub,rating,comment.trim(),req.auth.email||'']);
 if(!result.rowCount)return res.status(403).json({error:'活動結束後，有效報名者才可提交回饋。'});res.json({ok:true});
}));

app.post('/api/events/:id/quote',requireDb,wrap(async(req,res)=>{
 const event=(await q("SELECT * FROM events WHERE id=$1 AND status='報名中'",[req.params.id])).rows[0];if(!event)return res.status(404).json({error:'找不到開放報名的活動。'});
 try{const quantity=Number(req.body?.quantity??1);if(!Number.isInteger(quantity)||quantity<1||quantity>MAX_EVENT_TICKETS_PER_ORDER)throw new Error(`每筆可購買 1–${MAX_EVENT_TICKETS_PER_ORDER} 張票`);if(!event.tickets?.some(t=>t.active))throw new Error('這場活動尚未開賣。');const ticket=selectTicket(event.tickets,req.body?.ticket_id,Date.now(),req.body?.unlock_code),base=ticketPrice(ticket,req.body?.amount_twd)*quantity;
 const discounted=discountPrice(event.coupons,req.body?.coupon_code,base,Date.now(),quantity*(ticket.attendees_per_unit||1)),result=taxPrice(event.registration_settings?.tax,discounted.price);res.json({price_twd:result.price,base_twd:base,discount_twd:discounted.coupon?.discount_twd||0,tax_twd:result.tax?.tax_twd||0,tax_name:result.tax?.name||'',notice:'此報價不保留名額，實際報名仍會檢查優惠碼使用上限。'});}catch(e){res.status(400).json({error:e.message});}
}));

app.post('/api/events/:id/ticket-options',requireDb,wrap(async(req,res)=>{
 const event=(await q("SELECT tickets FROM events WHERE id=$1 AND status<>'草稿'",[req.params.id])).rows[0];
 if(!event)return res.status(404).json({error:'找不到活動。'});
 res.json({tickets:publicTickets(event.tickets,req.body?.unlock_code)});
}));

// 整站公開活動訂閱日曆（必須在 /api/events/:slug 之前註冊）。只含公開且非私人時段的預告／報名中活動。
app.get('/api/events/calendar.ics',requireDb,wrap(async(req,res)=>{
 const lang=['en','ja'].includes(req.query.lang)?req.query.lang:'zh';
 const rows=(await q(`SELECT e.* FROM events e WHERE e.status IN ('預告','報名中') AND e.visibility='public' AND e.registration_mode<>'closed' ORDER BY e.starts_at ASC NULLS LAST`)).rows;
 const name={zh:'言文字活動',en:'emoji events',ja:'言文字イベント'}[lang];
 res.set({'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'inline; filename="emoji-events.ics"','Cache-Control':'public, max-age=300'}).send(eventsCalendar(rows.map(row=>publicEvent(row,lang)),SITE_BASE,name));
}));
app.get(['/api/events/:slug/calendar.ics','/api/events/:slug/calendar/google'],requireDb,wrap(async(req,res)=>{
 const event=(await q(`SELECT e.* FROM events e WHERE (e.slug=$1 OR (e.id=(SELECT event_id FROM event_slug_redirects WHERE old_slug=$1) AND NOT EXISTS(SELECT 1 FROM events current WHERE current.slug=$1))) AND e.status<>'草稿' ORDER BY (e.slug=$1) DESC LIMIT 1`,[req.params.slug])).rows[0];
 if(!event)return res.status(404).json({error:'找不到活動。'});
 if(event.slug!==req.params.slug){const query=req.originalUrl.includes('?')?req.originalUrl.slice(req.originalUrl.indexOf('?')):'';return res.redirect(302,'/api/events/'+encodeURIComponent(event.slug)+(req.path.endsWith('/google')?'/calendar/google':'/calendar.ics')+query);}
 const localized=publicEvent(event,['en','ja'].includes(req.query.lang)?req.query.lang:'zh');
 if(req.path.endsWith('/google')){try{return res.redirect(googleCalendarUrl(localized,SITE_BASE));}catch(e){return res.status(409).json({error:e.message});}}
 let calendar;try{calendar=eventCalendar(localized,SITE_BASE);}catch(e){return res.status(409).json({error:e.message});}
 res.set({'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="event.ics"'}).send(calendar);
}));
app.post('/api/events/:id/view',requireDb,wrap(async(req,res)=>{
 const event=(await q("SELECT id FROM events WHERE id=$1 AND status IN ('預告','報名中')",[req.params.id])).rows[0];
 if(!event)return res.status(404).json({error:'找不到活動。'});
 const visitor=req.body?.visitor_id;if(visitor!==undefined&&(typeof visitor!=='string'||!/^[a-f0-9-]{36}$/.test(visitor)))return res.status(400).json({error:'瀏覽識別碼格式錯誤。'});
 const source=String(req.body?.source||'direct').slice(0,120),campaign=String(req.body?.campaign||'').slice(0,120);
 await q(`INSERT INTO event_views(event_id,day,source,campaign,views) VALUES($1,(now() AT TIME ZONE 'Asia/Taipei')::date,$2,$3,1)
 ON CONFLICT(event_id,day,source,campaign) DO UPDATE SET views=event_views.views+1`,[event.id,source,campaign]);
 if(visitor)await q(`INSERT INTO event_visitors(event_id,visitor_hash,day) VALUES($1,$2,(now() AT TIME ZONE 'Asia/Taipei')::date) ON CONFLICT(event_id,visitor_hash,day) DO UPDATE SET last_seen=now()`,[event.id,crypto.createHash('sha256').update(event.id+':'+visitor).digest('hex')]);
 res.json({ok:true});
}));

app.get('/api/events/:slug', optionalAuth, requireDb, wrap(async (req, res) => {
  await autoEndEvents.maybe();
  const userId = req.auth?.sub || null;
  const ev = (await q(
    `SELECT ${SEL_EVENT},
       (SELECT COALESCE(SUM(r.quantity),0)::int FROM event_regs r WHERE r.event_id=e.id AND r.status='registered') AS reg_count,
       mine.id AS registration_id,mine.status AS registration_status,mine.quantity,mine.amount_due,mine.amount_paid,mine.checkout_expires_at,mine.ticket_snapshot,mine.tax_snapshot,mine.checked_in_at,mine.capture_required,mine.authorization_expires_at,
       (mine.status='registered') AS registered
     FROM events e
     LEFT JOIN event_regs mine ON mine.event_id=e.id AND mine.user_id=$2
     WHERE (e.slug=$1 OR (e.id=(SELECT event_id FROM event_slug_redirects WHERE old_slug=$1) AND NOT EXISTS(SELECT 1 FROM events current WHERE current.slug=$1))) AND (e.status<>'草稿' OR $3='admin')
     ORDER BY (e.slug=$1) DESC LIMIT 1`,
    [req.params.slug, userId, req.auth?.role || null]
  )).rows[0];
  if (!ev) return res.status(404).json({ error: '找不到活動。' });
  if(!ev.registered&&req.auth?.email){const recipient=(await q(`SELECT 1 FROM event_attendees a JOIN event_regs r ON r.id=a.registration_id LEFT JOIN event_ticket_orders o ON o.id=a.order_id WHERE r.event_id=$1 AND r.status='registered' AND a.email=lower($2) AND (a.order_id IS NULL OR o.status='registered') LIMIT 1`,[ev.id,req.auth.email])).rowCount;
   if(recipient){ev.registered=true;ev.recipient_only=true;}}
  if(userId)ev.viewer=(await q('SELECT name,email FROM users WHERE id=$1',[userId])).rows[0]||null;
  if(ev.visibility==='public'&&ev.registration_id&&ev.registration_status==='registered')ev.referral_token=eventReferralToken(ev.registration_id,ev);
  const referral=ev.visibility==='public'?verifyAccessToken(String(req.query.ref||''),SECRET):null;
  if(referral?.plan==='event-referral'&&referral.event===ev.id){const inviter=(await q("SELECT u.name FROM event_regs r JOIN users u ON u.id=r.user_id WHERE r.id=$1 AND r.event_id=$2 AND r.status='registered'",[referral.ent,ev.id])).rows[0];if(inviter)ev.referred_by=inviter.name;}
  res.json({ event: publicEvent(ev, req.query.lang) });
}));

app.post('/api/events/:id/invitation',requireDb,rateLimit({max:60,windowMs:60000}),wrap(async(req,res)=>{
 const action=String(req.body?.action||'preview'),claims=eventInviteClaims(req.body?.token,req.params.id);if(!claims||!['preview','decline'].includes(action))return res.status(400).json({error:'邀請連結無效或已過期。'});
 const client=await pool.connect();try{await client.query('BEGIN');const row=(await client.query(`SELECT r.id,r.status,r.user_id,u.name,u.email,e.status AS event_status FROM event_regs r JOIN users u ON u.id=r.user_id JOIN events e ON e.id=r.event_id WHERE r.id=$1 AND r.event_id=$2 FOR UPDATE OF r`,[claims.ent,req.params.id])).rows[0];
  if(!row||row.event_status==='草稿'||row.event_status==='已取消'){await client.query('ROLLBACK');return res.status(404).json({error:'找不到可回覆的活動邀請。'});}
  if(action==='decline'){
   if(row.status==='invited'){await client.query("UPDATE event_regs SET status='declined' WHERE id=$1",[row.id]);await recordEventActivity(client,req.params.id,row.id,row.user_id,'invitation_declined');}
   else if(row.status!=='declined'){await client.query('ROLLBACK');return res.status(409).json({error:'此邀請已完成回覆。'});}
  }
  await client.query('COMMIT');res.json({ok:true,status:action==='decline'?'declined':row.status,viewer:{name:row.name,email:row.email}});
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));

app.post('/api/events/:id/crypto/challenge',requireDb,wrap(async(req,res)=>{
 const chain=req.body?.chain==='solana'?'solana':'ethereum',event=(await q("SELECT id FROM events WHERE id=$1 AND status='報名中' AND (registration_settings->'wallet_collection'->>$2='true' OR ($2='ethereum' AND EXISTS(SELECT 1 FROM jsonb_array_elements(tickets) ticket WHERE ticket->'token_gate'->>'enabled'='true')))",[req.params.id,chain])).rows[0];if(!event)return res.status(404).json({error:'找不到可使用錢包驗證的活動。'});let address;try{address=chain==='solana'?eventCrypto.solanaAddress(req.body?.address):eventCrypto.ethereumAddress(req.body?.address);}catch(error){return res.status(400).json({error:error.message});}const proof={p:'event-crypto',e:event.id,c:chain,a:address,n:crypto.randomBytes(24).toString('hex')},token=signToken(proof,{purpose:'oauth'});res.json({token,message:eventCrypto.challengeMessage({event:event.id,chain,address,nonce:proof.n})});
}));

app.post('/api/events/:id/register', optionalAuth, requireDb, wrap(async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // ponytail: 每場活動用單列鎖防超賣；流量真的需要時再拆 ticket inventory／reservation table。
    const ev = (await client.query(`SELECT * FROM events WHERE id=$1 FOR UPDATE`, [req.params.id])).rows[0];
    if (!ev) { await client.query('ROLLBACK'); return res.status(404).json({ error: '找不到活動。' }); }
    if (ev.registration_mode !== 'native') { await client.query('ROLLBACK'); return res.status(403).json({ error: '此活動不開放站內報名。' }); }
    if (ev.status !== '報名中') { await client.query('ROLLBACK'); return res.status(400).json({ error: '此活動目前不開放報名。' }); }
    const registrationSettings=ev.registration_settings || {},guest=!req.auth?.sub,requestLang=['en','ja'].includes(req.body?.lang)?req.body.lang:'zh';
    const first=String(req.body?.first_name||'').trim(),last=String(req.body?.last_name||'').trim();
    const submittedName=registrationSettings.split_name?(requestLang==='en'?first+' '+last:last+first).trim():String(req.body?.name||'').trim();
    let userId=req.auth?.sub||null,buyer,invitation=null;
    if(req.body?.invite_token){const claims=eventInviteClaims(req.body.invite_token,ev.id);if(claims)invitation=(await client.query("SELECT r.user_id,r.status,u.name,u.email FROM event_regs r JOIN users u ON u.id=r.user_id WHERE r.id=$1 AND r.event_id=$2 AND r.status IN ('invited','pending_payment')",[claims.ent,ev.id])).rows[0];if(!invitation){await client.query('ROLLBACK');return res.status(400).json({error:'邀請連結無效、已過期或已回覆。'});}if(userId&&userId!==invitation.user_id){await client.query('ROLLBACK');return res.status(409).json({error:'請先登出目前帳號，再使用受邀 Email 回覆。'});}userId=invitation.user_id;buyer={name:invitation.name,email:invitation.email};}
    else if(userId)buyer=(await client.query('SELECT name,email FROM users WHERE id=$1',[userId])).rows[0];
    else{
      const email=String(req.body?.email||'').trim().toLowerCase();
      if(!submittedName||submittedName.length>120||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254){await client.query('ROLLBACK');return res.status(400).json({error:'請填寫姓名與有效 Email。'});}
      const user=await accountByEmail(client,email,submittedName,true);userId=user.id;buyer={name:submittedName,email};
    }
    if(!buyer||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyer.email||'')){await client.query('ROLLBACK');return res.status(409).json({error:'帳號缺少有效 Email，請先更新帳號資料。'});}
    const mine = (await client.query(
      `SELECT * FROM event_regs WHERE event_id=$1 AND user_id=$2 FOR UPDATE`,
      [ev.id, userId]
    )).rows[0];
    if(mine?.status==='capture_pending'){await client.query('ROLLBACK');return res.status(409).json({error:'信用卡請款處理中，請稍後再試。'});}
    if(mine?.status==='refund_pending'){await client.query('ROLLBACK');return res.status(409).json({error:'退款處理中，請待退款結果確認後再報名。'});}
    if(['pending_approval','waitlisted','declined'].includes(mine?.status)){
      await client.query('COMMIT');return res.json({ok:true,already:true,status:mine.status,guest});
    }
    let waitlisted=false;
    if (mine?.status === 'registered') {
      await client.query('COMMIT');
      return res.json({ ok: true, already: true, status:'registered', guest,referral_token:ev.visibility==='public'?eventReferralToken(mine.id,ev):undefined });
    }
    if(mine?.status==='pending_payment'&&mine.stripe_session_id){
      if(!stripe){await client.query('ROLLBACK');return res.status(503).json({error:'付款服務暫時無法核對，請稍後再試。'});}
      const session=await stripe.checkout.sessions.retrieve(mine.stripe_session_id);
      if(session.payment_status==='paid'){await client.query('COMMIT');await fulfillEventCheckout(session);return res.json({ok:true,already:true,status:'registered',guest});}
      if(session.status==='open'&&session.expires_at>Date.now()/1000){await client.query('COMMIT');return res.json({ok:true,pending:true,url:session.url,session_id:session.id,guest});}
      if(session.status==='complete'&&session.metadata?.capture_required==='true'){await client.query('COMMIT');await fulfillEventCheckout(session);return res.json({ok:true,status:'pending_approval',guest});}
      if(session.status==='complete'){await client.query('ROLLBACK');return res.status(409).json({error:'付款仍在核對中，請稍後重新整理。'});}
    }

    const invited=mine?.status==='invited'||invitation?.status==='pending_payment',approved=mine?.status==='approved'&&mine.checkout_expires_at>new Date();
    if(mine?.status==='approved'&&!approved){await client.query("UPDATE event_regs SET status='pending_approval',checkout_expires_at=NULL WHERE id=$1",[mine.id]);await client.query('COMMIT');return res.status(409).json({error:'付款保留時間已到期，已轉回待審核，請聯絡主辦人。'});}
    const quantity=approved?mine.quantity:Number(req.body?.quantity??1);
    if(!Number.isInteger(quantity)||quantity<1||quantity>MAX_EVENT_TICKETS_PER_ORDER){await client.query('ROLLBACK');return res.status(400).json({error:`每筆報名可購買 1–${MAX_EVENT_TICKETS_PER_ORDER} 組票。`});}
    if(!approved&&quantity>1&&ev.registration_settings?.group_registration===false){await client.query('ROLLBACK');return res.status(400).json({error:'此活動僅開放單人報名。'});}
    let attendees;
    let selectedTicket=approved?mine.ticket_snapshot:null;
    if(!approved){try{if(!ev.tickets?.some(t=>t.active))throw new Error('這場活動尚未開賣。');selectedTicket=selectTicket(ev.tickets,req.body?.ticket_id,Date.now(),req.body?.unlock_code);}catch(e){await client.query('ROLLBACK');return res.status(400).json({error:e.message});}}
    const attendeesPerUnit=Number(selectedTicket?.attendees_per_unit||1),seatCount=quantity*attendeesPerUnit;
    if(!Number.isSafeInteger(seatCount)||seatCount<1){await client.query('ROLLBACK');return res.status(400).json({error:'票種入場人數設定不正確。'});}
    if(!approved){
      if(registrationSettings.split_name&&!invitation&&(!first||!last||first.length>60||last.length>60)){await client.query('ROLLBACK');return res.status(400).json({error:'請填寫姓與名，每欄最多 60 字。'});}
      const primary={name:submittedName||buyer.name,email:buyer.email};
      if(Array.isArray(req.body?.additional_attendees)&&req.body.additional_attendees.length<=seatCount-1)attendees=[primary,...req.body.additional_attendees,...Array.from({length:seatCount-1-req.body.additional_attendees.length},()=>primary)];
      else attendees=req.body?.attendees??Array.from({length:seatCount},()=>primary);
      if(!Array.isArray(attendees)||attendees.length!==seatCount||attendees.some(a=>!a||typeof a.name!=='string'||!a.name.trim()||a.name.length>120||typeof a.email!=='string'||a.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email))){await client.query('ROLLBACK');return res.status(400).json({error:'請填寫每位參加者的姓名與 Email，票組對應的入場人數必須一致。'});}
      attendees=attendees.map(a=>({name:a.name.trim(),email:a.email.trim().toLowerCase()}));
    }
    const walletCollection=registrationSettings.wallet_collection||{};let walletSnapshot=approved&&mine.wallet_address?{chain:'ethereum',address:mine.wallet_address}:null,solanaWallet=approved?mine.solana_wallet_address:null,nft=approved&&mine.nft_token_id?{contract:mine.nft_contract,token_id:mine.nft_token_id}:null;
    if(!approved&&(walletCollection.ethereum||selectedTicket?.token_gate?.enabled)){try{walletSnapshot=eventCrypto.verifyEthereum(req.body?.ethereum_wallet_proof||req.body?.wallet_proof||{},ev.id,verifyToken);if(selectedTicket?.token_gate?.enabled){const balance=await eventCrypto.tokenBalance(selectedTicket.token_gate,walletSnapshot.address,process.env.ETHEREUM_RPC_URL,String(req.body?.nft_token_id??''));if(!balance.eligible){await client.query('ROLLBACK');return res.status(403).json({error:'此錢包未持有票種要求的 Token。'});}if(selectedTicket.token_gate.type==='erc721'){nft={contract:selectedTicket.token_gate.contract,token_id:balance.token_id};if((await client.query('SELECT 1 FROM event_regs WHERE event_id=$1 AND nft_contract=$2 AND nft_token_id=$3 AND user_id<>$4',[ev.id,nft.contract,nft.token_id,userId])).rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'此 NFT 已用於本活動報名。'});}}}if((await client.query('SELECT 1 FROM event_regs WHERE event_id=$1 AND wallet_address=$2 AND user_id<>$3',[ev.id,walletSnapshot.address,userId])).rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'此 Ethereum 錢包已用於本活動報名。'});}}catch(error){await client.query('ROLLBACK');return res.status(error.status||400).json({error:error.message});}}
    if(!approved&&walletCollection.solana){try{solanaWallet=eventCrypto.verifySolana(req.body?.solana_wallet_proof||{},ev.id,verifyToken).address;if((await client.query('SELECT 1 FROM event_regs WHERE event_id=$1 AND solana_wallet_address=$2 AND user_id<>$3',[ev.id,solanaWallet,userId])).rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'此 Solana 錢包已用於本活動報名。'});}}catch(error){await client.query('ROLLBACK');return res.status(error.status||400).json({error:error.message});}}
    let price,taxSnapshot=approved?mine.tax_snapshot:null;try{price=approved?Number(mine.amount_due):ticketPrice(selectedTicket,req.body?.amount_twd)*quantity;}catch(e){await client.query('ROLLBACK');return res.status(400).json({error:e.message});}
    let couponSnapshot=approved?mine.coupon_snapshot:null;
    if(!approved){try{const discounted=discountPrice(ev.coupons||[],req.body?.coupon_code,price,Date.now(),quantity*(selectedTicket?.attendees_per_unit||1)),taxed=taxPrice(registrationSettings.tax,discounted.price);price=taxed.price;couponSnapshot=discounted.coupon;taxSnapshot=taxed.tax;}catch(e){await client.query('ROLLBACK');return res.status(400).json({error:e.message});}
      if(couponSnapshot?.max_uses>0){
        const usage=(await client.query(`SELECT ((SELECT COUNT(*) FROM event_regs WHERE event_id=$1 AND coupon_snapshot->>'code'=$2 AND (status IN ('registered','refunded','refund_pending','pending_approval','waitlisted') OR (status IN ('approved','pending_payment') AND checkout_expires_at>now())))+(SELECT COUNT(*) FROM event_registration_history WHERE event_id=$1 AND snapshot->'coupon_snapshot'->>'code'=$2 AND snapshot->>'status' IN ('registered','refunded','refund_pending')))::int AS n`,[ev.id,couponSnapshot.code])).rows[0].n;
        if(usage>=couponSnapshot.max_uses){await client.query('ROLLBACK');return res.status(409).json({error:'優惠碼使用次數已達上限。'});}
      }
    }
    // 會員活動（review_status 非 NULL）＋公開＋言文字售票：每張票加收場地茶飲費 NT$150（不打折、不課稅；免費票也要付，因此走 Stripe）。
    // 平台自建活動 review_status 為 NULL，venueFeeTwd＝0，金額與行為完全不變。核准後付款（approved）沿用報名當時的快照。
    const venueFeeTwd=approved?Number(mine.venue_fee_twd||0):venueFees.attendeeVenueFeePerTicket(ev)*seatCount;
    if(!approved)price+=venueFeeTwd;
    const ticketTotalTwd=price-venueFeeTwd;
    const settings=registrationSettings;
    const requiresApproval=Boolean(!invited&&(settings.requires_approval||selectedTicket?.requires_approval));
    // 一定要是 boolean：registration_settings 缺 requires_approval 時會得到 undefined，寫進 NOT NULL 欄位直接 500。
    let captureRequired=Boolean(!approved&&price>0&&requiresApproval&&settings.payment_approval==='authorize');

    if (Number(ev.capacity) > 0) {
      const n=await reservedEventSeats(client,ev.id,null,userId);
      if (n+seatCount > Number(ev.capacity) && (!settings.waitlist||approved)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: '此活動名額已滿。' });
      }
      waitlisted=n+seatCount>Number(ev.capacity);
    }

    let answerSnapshot;try{answerSnapshot=approved?mine.answers:eventQuestions.answers(settings.questions||[],req.body?.answers||{});}catch(e){await client.query('ROLLBACK');return res.status(400).json({error:e.message});}
    const currentTicket=selectedTicket?(ev.tickets||[]).find(t=>t.id===selectedTicket.id):null;
    if(approved&&selectedTicket&&!currentTicket?.active){await client.query('ROLLBACK');return res.status(409).json({error:'此票種已停售，請聯絡主辦人。'});}
    if(currentTicket?.capacity>0){
      const used=await reservedEventSeats(client,ev.id,selectedTicket.id,userId);
      if(used+seatCount>currentTicket.capacity){if(settings.waitlist&&!approved)waitlisted=true;else{await client.query('ROLLBACK');return res.status(409).json({error:'這個票種已售完。'});}}
    }
    if(mine&&['cancelled','refunded','expired','pending_payment'].includes(mine.status)){
      await client.query('INSERT INTO event_registration_history(event_id,registration_id,user_id,snapshot) VALUES($1,$2,$3,$4)',[ev.id,mine.id,userId,JSON.stringify({...mine,attendees:(await client.query('SELECT * FROM event_attendees WHERE registration_id=$1 ORDER BY ordinal',[mine.id])).rows})]);
      await client.query('UPDATE event_regs SET ticket_version=ticket_version+1,created_at=now(),stripe_session_id=NULL,stripe_payment_intent_id=NULL,stripe_refund_id=NULL,refund_status=NULL,paid_at=NULL,refunded_at=NULL,checkout_expires_at=NULL WHERE id=$1',[mine.id]);
    }
    const regId = mine?.id || uid('r_');
    const note = String(req.body?.note || '').trim();
    const savedAttribution=approved?mine.attribution:normalizeAttribution(req.body?.attribution);
    if(!approved&&ev.visibility==='public'){
      const referral=verifyAccessToken(savedAttribution.referral,SECRET);
      if(referral?.plan==='event-referral'&&referral.event===ev.id&&referral.ent!==regId&&(await client.query("SELECT 1 FROM event_regs WHERE id=$1 AND event_id=$2 AND status='registered'",[referral.ent,ev.id])).rowCount)savedAttribution.referral='guest:'+referral.ent;
    }
    async function saveDetails(){
      await client.query("UPDATE event_regs SET answers=$2,ticket_snapshot=$3,coupon_snapshot=$4,quantity=$5,confirmation_queued=false,language=$6,attribution=$7,capture_required=$8,authorization_expires_at=NULL,entry_source=$9,tax_snapshot=$10,wallet_chain=$11,wallet_address=$12,solana_wallet_address=$13,nft_contract=$14,nft_token_id=$15,venue_fee_twd=$16,refund_fee_twd=0 WHERE id=$1",[regId,JSON.stringify(answerSnapshot),selectedTicket?JSON.stringify(selectedTicket):null,couponSnapshot?JSON.stringify(couponSnapshot):null,quantity,['en','ja'].includes(req.body?.lang)?req.body.lang:'zh',JSON.stringify(savedAttribution),captureRequired,invited?'invited':'self_service',taxSnapshot?JSON.stringify(taxSnapshot):null,walletSnapshot?.chain||null,walletSnapshot?.address||null,solanaWallet||null,nft?.contract||null,nft?.token_id||null,venueFeeTwd]);
      if(!approved){await client.query('DELETE FROM event_attendees WHERE registration_id=$1',[regId]);for(const [i,a] of attendees.entries())await client.query('INSERT INTO event_attendees(id,registration_id,name,email,ordinal) VALUES($1,$2,$3,$4,$5)',[uid('att_'),regId,a.name,a.email,i]);}
    }

    if(waitlisted)captureRequired=false;
    if(!approved&&(waitlisted||requiresApproval&&!captureRequired||mine?.status==='approved')){
      const status=waitlisted?'waitlisted':'pending_approval';
      await client.query(`INSERT INTO event_regs(id,event_id,user_id,note,status,amount_due,amount_paid) VALUES($1,$2,$3,$4,$5,$6,0)
        ON CONFLICT(event_id,user_id) DO UPDATE SET note=EXCLUDED.note,status=EXCLUDED.status,amount_due=EXCLUDED.amount_due,amount_paid=0,checked_in_at=NULL,checked_in_by=NULL`,[regId,ev.id,userId,note,status,price]);
      await recordEventActivity(client,ev.id,regId,guest?null:userId,status);
      await saveDetails();
      await client.query('COMMIT');notifyRegistrationStatus(userId,ev.id,status);return res.json({ok:true,registration_id:regId,status,guest});
    }
    if (price === 0) {
      await client.query(
        `INSERT INTO event_regs (id,event_id,user_id,note,status,amount_due,amount_paid)
         VALUES ($1,$2,$3,$4,'registered',0,0)
         ON CONFLICT (event_id,user_id) DO UPDATE SET note=EXCLUDED.note,status='registered',
           amount_due=0,amount_paid=0,stripe_session_id=NULL,stripe_payment_intent_id=NULL,
           checkout_expires_at=NULL,paid_at=NULL,refunded_at=NULL,stripe_refund_id=NULL,refund_status=NULL,checked_in_at=NULL,checked_in_by=NULL`,
        [regId, ev.id, userId, note]
      );
      await saveDetails();
      await recordEventActivity(client,ev.id,regId,guest?null:userId,'registered');
      await client.query('COMMIT');
      notifyRegistration(userId, ev.id);
      return res.json({ ok: true, registration_id: regId, status:'registered', guest,referral_token:ev.visibility==='public'?eventReferralToken(regId,ev):undefined });
    }

    if (price > 0 && (!stripe || !STRIPE_WEBHOOK_SECRET)) {
      await client.query('ROLLBACK');
      return res.status(503).json({ error: '付費活動尚未完成 Stripe webhook 設定。' });
    }
    await client.query(
      `INSERT INTO event_regs (id,event_id,user_id,note,status,amount_due,amount_paid)
       VALUES ($1,$2,$3,$4,'pending_payment',$5,0)
       ON CONFLICT (event_id,user_id) DO UPDATE SET note=EXCLUDED.note,status='pending_payment',
         amount_due=EXCLUDED.amount_due,amount_paid=0,stripe_session_id=NULL,stripe_payment_intent_id=NULL,
         checkout_expires_at=NULL,paid_at=NULL,refunded_at=NULL,stripe_refund_id=NULL,refund_status=NULL,checked_in_at=NULL,checked_in_by=NULL`,
      [regId, ev.id, userId, note, price]
    );
    const langPrefix = ['en', 'ja'].includes(req.body?.lang) ? `/${req.body.lang}` : '';
    const detailUrl = `${SITE_BASE}${langPrefix}/events/${encodeURIComponent(ev.slug)}`;
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      customer_email: buyer.email,
      client_reference_id: regId,
      // 明細分兩行：票價（含優惠與稅金）＋場地茶飲費（NT$150 × 張數）；免費票只出茶飲費一行。平台活動維持單行。
      line_items: [
        ...(ticketTotalTwd>0?[{
          price_data: {
            currency: 'twd',
            product_data: { name: ev.title+(selectedTicket?' · '+selectedTicket.name:'')+(quantity>1?' · '+quantity+' 張票':''), description: ev.description || undefined },
            unit_amount: ticketTotalTwd * 100,
          },
          quantity: 1,
        }]:[]),
        ...(venueFeeTwd>0?[{
          price_data: { currency: 'twd', product_data: { name: '場地茶飲費（每張票 NT$'+venueFees.PUBLIC_PER_PERSON_TWD+'，附茶飲一杯）'+(ticketTotalTwd>0?'':'｜'+ev.title) }, unit_amount: venueFees.PUBLIC_PER_PERSON_TWD * 100 },
          quantity: venueFeeTwd / venueFees.PUBLIC_PER_PERSON_TWD,
        }]:[]),
      ],
      // 付款回傳：回到會員 App 的活動頁（/e/<slug>）顯示結果，不再回官網
      success_url: appEventUrl(ev.slug, req.body?.lang, 'result=paid&s={CHECKOUT_SESSION_ID}'),
      cancel_url: appEventUrl(ev.slug, req.body?.lang, 'result=canceled'),
      metadata: { kind: 'event-registration', registration_id: regId, event_id: ev.id, user_id:userId,guest_registration:String(guest),capture_required:String(captureRequired) },
      ...(captureRequired?{custom_text:{submit:{message:'信用卡先預授權，主辦人核准後才請款。Card authorization only; charged after approval.'}},payment_intent_data:{capture_method:'manual',metadata:{kind:'event-registration',registration_id:regId,event_id:ev.id,user_id:userId}}}:{}),
    });
    await client.query(
      `UPDATE event_regs SET stripe_session_id=$2,checkout_expires_at=to_timestamp($3) WHERE id=$1`,
      [regId, session.id, session.expires_at]
    );
    await saveDetails();
      await client.query('COMMIT');
    trackBooking(req, { kind: 'event', brand: 'EMOJI', refId: session.id, value: price });
    res.json({ ok: true, pending: true, registration_id: regId, url: session.url, session_id:session.id, guest });
  } catch (e) {
    await client.query('ROLLBACK');
    if(e.code==='AMBIGUOUS_EMAIL')return res.status(409).json({error:e.message});if(e.code==='23505'&&['event_regs_wallet_unique','event_regs_solana_wallet_unique','event_regs_nft_unique'].includes(e.constraint))return res.status(409).json({error:e.constraint==='event_regs_nft_unique'?'此 NFT 已用於本活動報名。':'此錢包已用於本活動報名。'});
    throw e;
  } finally {
    client.release();
  }
}));

app.delete('/api/events/:id/register', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const client=await pool.connect();try{await client.query('BEGIN');const q=(sql,args)=>client.query(sql,args);const ev=(await q('SELECT * FROM events WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
  const reg = (await q(`SELECT * FROM event_regs WHERE event_id=$1 AND user_id=$2 FOR UPDATE`, [req.params.id, req.auth.sub])).rows[0];
  if (!reg) return res.json({ ok: true, already: true });
  if (reg.status==='refund_pending') return res.json({ ok: true, already: true, status: 'refund_pending' });
  if((await q("SELECT 1 FROM event_ticket_orders WHERE registration_id=$1 AND ticket_version=$2 AND (status IN ('pending_payment','refund_pending') OR (status='registered' AND amount_paid>0)) LIMIT 1",[reg.id,reg.ticket_version])).rowCount)return res.status(409).json({error:'尚有加購付款或付費票，請先由言文字處理加購退款。'});
  if (reg.status==='declined') return res.status(409).json({error:'此報名未獲核准，請聯絡主辦人。'});
  if (reg.checked_in_at||(await q('SELECT 1 FROM event_attendees WHERE registration_id=$1 AND checked_in_at IS NOT NULL LIMIT 1',[reg.id])).rowCount) return res.status(409).json({ error: '已有參加者完成簽到，請聯絡主辦單位處理。' });
  // 會員活動付費票自行退票（規格 §4.8 B）：活動設定「接受退票」且活動開始前 8 日（含）以前，票價扣 10% 手續費、場地茶飲費全退，名額釋出。
  const selfRefund=ev&&ev.review_status!=null&&reg.status==='registered'&&Number(reg.amount_paid)>0&&reg.stripe_payment_intent_id&&ev.status!=='已取消'&&ev.starts_at
    ?venueFees.attendeeRefund({ticketPrice:Number(reg.amount_paid)-Number(reg.venue_fee_twd||0),venueFee:Number(reg.venue_fee_twd||0),daysBefore:venueFees.daysBefore(new Date(),ev.starts_at),policy:ev.registration_settings?.refund_policy==='none'?'none':'accept'}):null;
  if(selfRefund?.allowed){
    if(!stripe)return res.status(503).json({error:'退款服務暫時無法使用，請稍後再試。'});
    const previous=(await q('SELECT * FROM event_refunds WHERE payment_intent=$1',[reg.stripe_payment_intent_id])).rows;
    if(previous.some(r=>!['failed','canceled'].includes(r.status)))return res.status(409).json({error:'這張票已有退款紀錄，請聯絡言文字處理。'});
    const amount=Math.min(selfRefund.refund_twd*100,refundTotals(reg.amount_paid*100,previous).remaining);
    if(amount<=0)return res.status(409).json({error:'沒有可退的金額。'});
    // 冪等：同一筆付款、同一版票券只會送出一次自行退票
    const key=reg.stripe_payment_intent_id+':self-'+reg.ticket_version,refund=await stripe.refunds.create({payment_intent:reg.stripe_payment_intent_id,amount,metadata:{kind:'event-registration',registration_id:reg.id,self_service:'true'}},{idempotencyKey:'event-refund-'+key});
    // 扣下的 10% 手續費歸言文字，記在 refund_fee_twd：saveEventRefund 以「實收−手續費」判斷是否退完，退完即 refunded（名額隨之釋出）；撥款不計這張票。
    await q('UPDATE event_regs SET refund_fee_twd=$2 WHERE id=$1',[reg.id,selfRefund.fee_twd]);
    const totals=await saveEventRefund(client,{...reg,refund_fee_twd:selfRefund.fee_twd},refund,key);
    await recordEventActivity(client,ev.id,reg.id,req.auth.sub,'refund_'+refund.status+':'+amount);
    await client.query('COMMIT');
    if(totals.status==='registered')return res.status(502).json({error:'退款未成功，請稍後再試或聯絡言文字。'});
    return res.json({ok:true,status:totals.status,refund_twd:amount/100,fee_twd:selfRefund.fee_twd});
  }
  if (Number(reg.amount_paid) > 0 || (Number(reg.amount_due) > 0 && !['pending_approval','waitlisted','approved'].includes(reg.status)))
    return res.status(409).json({ error: '付費票請聯絡主辦單位辦理退款。' });
  if(reg.capture_required&&reg.stripe_payment_intent_id){
    if(!stripe)return res.status(503).json({error:'須連線 Stripe 解除預授權，請稍後再試。'});
    let intent=await stripe.paymentIntents.retrieve(reg.stripe_payment_intent_id);if(intent.status==='requires_capture')intent=await stripe.paymentIntents.cancel(intent.id);
    if(intent.status!=='canceled')return res.status(409).json({error:'款項已請款或處理中，請聯絡言文字辦理退款。'});
  }
  await q(`UPDATE event_regs SET status='cancelled' WHERE id=$1`, [reg.id]);
  await client.query('COMMIT');res.json({ ok: true });
  }finally{await client.query('ROLLBACK');client.release();}
}));

/* ---- 會員資料、一般會籍線上購買、場地檔期、後台操作紀錄 ---- */
async function yanRowsFor(clientOrPool, userId) {
  const run = clientOrPool.query ? clientOrPool : { query: (...a) => q(...a) };
  return (await run.query('SELECT id,user_id,kind,delta,brand,ref_type,ref_id,reason,operator_id,operator_name,actor,expires_at,created_at FROM yan_ledger WHERE user_id=$1 ORDER BY created_at',[userId])).rows;
}
async function insertYanRow(client, rec) {
  await client.query(`INSERT INTO yan_ledger(id,user_id,kind,delta,brand,ref_type,ref_id,expires_at,created_at,reason,operator_id,operator_name,actor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [rec.id, rec.user_id, rec.kind, rec.delta, rec.brand || '', rec.ref_type || 'order', rec.ref_id, rec.expires_at, rec.created_at, rec.reason || '', rec.operator_id || null, rec.operator_name || '', rec.actor || '']);
}
async function persistYanDiff(client, before, after) {
  const known = new Set(before.map(r => r.id));
  for (const rec of after) if (!known.has(rec.id)) await insertYanRow(client, rec);
}
async function findOrCreateMemberByPhone(client, phoneRaw, name) {
  const phone = yan.normalizeTwPhone(phoneRaw);
  if (!phone) throw Object.assign(Error('請輸入台灣手機（09 開頭 10 碼）。'), { status: 400 });
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1))',[phone]);
  let user = (await client.query('SELECT id,name,email,phone,phone_e164 FROM users WHERE phone_e164=$1 LIMIT 1',[phone])).rows[0];
  if (user) return user;
  const display = String(name || '').trim().slice(0, 80) || phone;
  user = { id: uid('u_'), name: display, email: null, phone, phone_e164: phone, created: true };
  await client.query(`INSERT INTO users(id,name,email,phone,phone_e164,status) VALUES($1,$2,$3,$4,$5,'已查看')`,[user.id, user.name, user.email, phone, phone]);
  return user;
}
async function applyYanForCheckout(client, { user, orderId, amount, brand, prepay, redeemPoints }) {
  if (!user || !orderId) return { earned: 0, redeemed: 0, balance: 0 };
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))',[user.id]);
  const before = await yanRowsFor(client, user.id);
  let rows = before, earned = 0, redeemed = 0;
  if (redeemPoints) {
    // 點數只換品項／服務，不折抵金額：redeemPoints 是伺服器依菜單算出的總點數，餘額不足會丟 400
    const r = yan.applyRedeem(rows, { orderId, points: redeemPoints, userId: user.id });
    rows = r.rows; redeemed = r.used;
  }
  const e = yan.applyEarn(rows, { userId: user.id, orderId, amount, brand, prepay });
  rows = e.rows; earned = e.delta;
  await persistYanDiff(client, before, rows);
  return { earned, redeemed, balance: yan.balance(rows) };
}
/* 整單作廢：沖回這張單的累點與兌換（含取消品項後重算的 <單號>#n 列）；回 { earn, redeem } 本次實際變動點數 */
async function reverseYanForOrder(client, orderId) {
  const existing = (await client.query("SELECT user_id FROM yan_ledger WHERE ref_id=$1 OR ref_id LIKE $2 LIMIT 1",[orderId, orderId + '#%'])).rows[0];
  if (!existing) return { earn: 0, redeem: 0 };
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))',[existing.user_id]);
  const before = await yanRowsFor(client, existing.user_id);
  const e = yan.applyVoidEarn(before, { orderId });
  const r = yan.applyVoidRedeem(e.rows, { orderId });
  await persistYanDiff(client, before, r.rows);
  return { earn: e.delta, redeem: r.delta };
}
/* 取消單一品項（KK 1/2）：累點依剩餘實收重算（沖掉原累點、以 <單號>#n 重新累點），櫃檯兌換的品項被取消就退回該品項點數（重扣剩餘兌換）。
   回 { earn（淨變動，通常 ≤0）, redeem（退回點數 ≥0） }；沒會員的單回 0 */
async function adjustYanForOrder(client, order, { amount, redeemPoints }) {
  const existing = (await client.query("SELECT user_id FROM yan_ledger WHERE ref_id=$1 OR ref_id LIKE $2 LIMIT 1",[order.id, order.id + '#%'])).rows[0];
  if (!existing) return { earn: 0, redeem: 0 };
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))',[existing.user_id]);
  const before = await yanRowsFor(client, existing.user_id);
  const brand = ((order.items || []).find(l => l.venue) || {}).venue || '';
  const e = yan.applyAdjustEarn(before, { orderId: order.id, amount, brand });
  const r = yan.applyAdjustRedeem(e.rows, { orderId: order.id, points: redeemPoints });
  await persistYanDiff(client, before, r.rows);
  return { earn: e.delta, redeem: r.delta };
}

/* 會員錢包（現金點數，KK 12/10，lib/wallet.js）：入金／調整只在 POST /api/admin/yan/wallet（店長識別碼）；結帳折抵在 checkout 同一交易扣（ref_id＝單號、冪等）；
   整單作廢退回剩餘實扣、取消品項退該品項金額（不超過實扣）。鎖會員用與點數不同的鍵（hashtextextended(id,3)），兩本帳互不影響 */
const wallet = require('./lib/wallet');
async function walletRowsFor(clientOrPool, userId) {
  const run = clientOrPool.query ? clientOrPool : { query: (...a) => q(...a) };
  return (await run.query('SELECT id,user_id,kind,delta,brand,ref_type,ref_id,reason,operator_id,operator_name,actor,created_at FROM wallet_ledger WHERE user_id=$1 ORDER BY created_at,id',[userId])).rows;
}
async function persistWalletDiff(client, before, after) {
  const known = new Set(before.map(r => r.id));
  for (const rec of after) if (!known.has(rec.id)) await client.query(`INSERT INTO wallet_ledger(id,user_id,kind,delta,brand,ref_type,ref_id,reason,operator_id,operator_name,actor,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [rec.id, rec.user_id, rec.kind, rec.delta, rec.brand || '', rec.ref_type || 'order', rec.ref_id, rec.reason || '', rec.operator_id || null, rec.operator_name || '', rec.actor || '', rec.created_at]);
}
async function applyWalletForCheckout(client, { user, orderId, amount, brand }) {
  if (!user || !orderId || !(amount > 0)) return null;
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,3))',[user.id]);
  const before = await walletRowsFor(client, user.id);
  const r = wallet.applySpend(before, { userId: user.id, orderId, amount, brand });   // 餘額不足丟 400，整筆結帳 ROLLBACK
  await persistWalletDiff(client, before, r.rows);
  return { debited: r.used, balance: wallet.balance(r.rows) };
}
async function reverseWalletForOrder(client, orderId) {
  const existing = (await client.query("SELECT user_id FROM wallet_ledger WHERE kind='spend' AND ref_id=$1 LIMIT 1",[orderId])).rows[0];
  if (!existing) return 0;
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,3))',[existing.user_id]);
  const before = await walletRowsFor(client, existing.user_id);
  const r = wallet.applyVoidSpend(before, { orderId });
  await persistWalletDiff(client, before, r.rows);
  return r.delta;
}
async function refundWalletForLine(client, order, line, amount) {
  if (!order || !(amount > 0) || !tableOrders.walletPaid(order.payer, order.amount)) return 0;
  const existing = (await client.query("SELECT user_id FROM wallet_ledger WHERE kind='spend' AND ref_id=$1 LIMIT 1",[order.id])).rows[0];
  if (!existing) return 0;
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,3))',[existing.user_id]);
  const before = await walletRowsFor(client, existing.user_id);
  const r = wallet.applyRefund(before, { orderId: order.id, line, amount });
  await persistWalletDiff(client, before, r.rows);
  return r.delta;
}
app.get('/api/me/wallet', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, ...wallet.publicView(await walletRowsFor({ query: (...a) => q(...a) }, req.auth.sub)) });
}));
/* App 掃桌碼兌換（KK 11/5）：加進購物車時只檢查餘額、不扣；送出點餐（或櫃檯先結後做）時才由 chargeAppRedeems 扣（ref_id='rl_'+行號，冪等）。
   送出後被作廢／清桌由 refundAppRedeems 退回；沒扣過的行退點是空操作。 */
async function chargeAppRedeems(client, lines) {
  for (const l of lines || []) {
    if (!l.app_redeem || !l.redeem_user || !(Number(l.redeem_points) > 0)) continue;
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))',[l.redeem_user]);
    const before = await yanRowsFor(client, l.redeem_user);
    let r; try { r = yan.applyRedeem(before, { orderId: 'rl_' + l.line, points: Number(l.redeem_points), userId: l.redeem_user, refType: 'line' }); }
    catch (e) { throw Object.assign(Error(`「${l.zh}」兌換點數不足（需要 ${l.redeem_points} 點，目前 ${yan.balance(before)} 點），請先移除再送出。`), { status: 400 }); }
    await persistYanDiff(client, before, r.rows);
  }
}
async function refundAppRedeems(client, lines) {
  let back = 0;   // 本次實際退回的點數（已退過的行是空操作）
  for (const l of lines || []) {
    if (!l.app_redeem || !l.redeem_user) continue;
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))',[l.redeem_user]);
    const before = await yanRowsFor(client, l.redeem_user);
    const r = yan.applyVoidRedeem(before, { orderId: 'rl_' + l.line });
    await persistYanDiff(client, before, r.rows);
    back += r.delta;
  }
  return back;
}
app.post('/api/me/redeem', auth, requireDb, rateLimit({ max: 30, windowMs: 3600000 }), wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const sid = tableOrders.verifySession(req.body?.s, req.body?.k, SECRET);
  if (!sid) return res.status(403).json({ error: req.body?.t ? '桌上舊 QR 已停用，請掃服務人員給的本桌點餐 QR。' : '這不是本桌點餐 QR，請對準服務人員給的 QR。' });
  try { await assertNotPaused(); } catch (e) { return res.status(e.status || 423).json({ error: e.message }); }
  const menu = await currentMenu();
  const it = menu.get(String(req.body?.item_id || ''));
  const per = Math.floor(Number(it && it.points)) || 0;
  if (!it || !(per > 0)) return res.status(400).json({ error: '這個品項目前不開放兌換，或已售完。' });
  const me = (await q('SELECT id,name FROM users WHERE id=$1', [req.auth.sub])).rows[0];
  if (!me) return res.status(401).json({ error: '帳號不存在，請重新登入。' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const s = (await client.query("SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE", [sid])).rows[0];
    if (!s || s.status !== 'open') { await client.query('ROLLBACK'); return res.status(409).json({ error: '這桌已結帳結束，請向服務人員索取新的點餐 QR。' }); }
    const table = s.table_no;
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))', [me.id]);
    const before = await yanRowsFor(client, me.id);
    const bal = yan.balance(before);
    // 還沒送出的兌換也算進去（還沒扣），避免加進購物車的總點數超過餘額
    const pending = s.items.filter(l => l.app_redeem && l.redeem_user === me.id && !l.order_id && !l.placed_at).reduce((a, l) => a + (Number(l.redeem_points) || 0), 0);
    if (bal - pending < per) { await client.query('ROLLBACK'); return res.status(400).json({ error: `點數不足（需要 ${per} 點，目前 ${bal} 點${pending ? `，購物車已有 ${pending} 點兌換` : ''}）。` }); }
    const added = tableOrders.addRedeemLine(s.items, menu, { item_id: it.id, by: me.name || '會員', guest: pickup.guestOf(me.id), userId: me.id, venue: tableOrders.MenuLib.orderWindow().venue });
    await client.query('UPDATE table_sessions SET items=$2,updated_at=now() WHERE id=$1', [s.id, JSON.stringify(added.items)]);
    await client.query('COMMIT');
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, table, item: { id: it.id, zh: it.zh, en: it.en, ja: it.ja }, points: per, pending: pending + per, balance: bal });
  } catch (e) { await client.query('ROLLBACK').catch(()=>{}); if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
  finally { client.release(); }
}));
/* 桌邊點餐整合會員：客人在 /order 用 Google／LINE 登入後打這支，把自己掛到這一場（本桌單次 QR 的 s/k）。
   POS 結帳畫面列出這桌已登入的會員，一點帶入（等同掃會員條碼：累點、有效會籍套會員價、可兌換） */
app.post('/api/orders/table/member', auth, requireDb, rateLimit({ max: 600, windowMs: 3600000 }), /* 冪等；店內 Wi-Fi 全店共用一個 IP，30 次／時會讓整店會員掃碼被當成登出（KK 11/4） */ wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const sid = tableOrders.verifySession(req.body?.s, req.body?.k, SECRET);
  if (!sid) return res.status(403).json({ error: 'QR 無效，請向服務人員索取本桌點餐 QR。' });
  const me = (await q('SELECT id,name FROM users WHERE id=$1', [req.auth.sub])).rows[0];
  if (!me) return res.status(401).json({ error: '帳號不存在，請重新登入。' });
  // 一條 SQL 原子更新：同一人重登只留最新一筆，同桌多人同時登入不互相覆蓋
  const r = await q(`UPDATE table_sessions SET members=(SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM jsonb_array_elements(members) x WHERE x->>'id'<>$2)||$3::jsonb
    WHERE id=$1 AND status='open' RETURNING table_no`, [sid, me.id, JSON.stringify([{ id: me.id, name: String(me.name || '').slice(0, 40), at: new Date().toISOString() }])]);
  if (!r.rowCount) return res.status(409).json({ error: '這桌已結帳結束，請向服務人員索取新的點餐 QR。' });
  const rows = await yanRowsFor({ query: (...a) => q(...a) }, me.id);
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, table: r.rows[0].table_no, member: { id: me.id, name: me.name || '' }, balance: yan.balance(rows), active: (await memberAccessFor(me.id)).active });
}));
app.get('/api/me/yan', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const rows = await yanRowsFor({ query: (...a) => q(...a) }, req.auth.sub);
  res.json({ ok: true, balance: yan.balance(rows), phone: (await q('SELECT phone_e164 FROM users WHERE id=$1',[req.auth.sub])).rows[0]?.phone_e164 || '' });
}));
/* 會員 App「歷史紀錄」：消費紀錄（結帳有帶會員的單）＋點數明細；整理在 lib/member-history.js */
const memberHistory = require('./lib/member-history');
app.get('/api/me/history', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const ledger = await yanRowsFor({ query: (...a) => q(...a) }, req.auth.sub);
  const orders = (await q(`SELECT id,items,amount,payer,status,paid_at FROM table_orders WHERE user_id=$1 ORDER BY paid_at DESC LIMIT 100`, [req.auth.sub])).rows;
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, balance: yan.balance(ledger), orders: orders.map(o => memberHistory.orderView(o, ledger)), points: memberHistory.ledgerView(ledger).slice(0, 200) });
}));
/* 會員 App「我的報名」：已成立報名（含待付款）的活動，過去 1 天內到未來；票券 QR 由 /api/events/:id/ticket 取 */
app.get('/api/me/registrations', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const rows = (await q(`SELECT e.id,e.slug,e.title,e.location,e.status AS event_status,to_char(e.starts_at AT TIME ZONE 'Asia/Taipei','YYYY/MM/DD HH24:MI') AS starts_at,
      r.id AS registration_id,r.status,r.quantity,r.amount_paid,r.checked_in_at
    FROM event_regs r JOIN events e ON e.id=r.event_id
    WHERE r.user_id=$1 AND r.status IN ('registered','pending_payment') AND e.status<>'已取消' AND (e.ends_at IS NULL OR e.ends_at>now()-interval '1 day') AND (e.starts_at IS NULL OR e.starts_at>now()-interval '7 day')
    ORDER BY e.starts_at ASC NULLS LAST`, [req.auth.sub])).rows;
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, registrations: rows.map(r => ({ ...r, ticket: r.status === 'registered' && !!EVENT_QR_SECRET })) });
}));

/* ---- 預約取餐（會員 App）：先選時間與品項 → 開一張外帶單（W01–W99，記會員與取餐時間）→ 取餐前 PREP_MIN 分鐘排程自動送單（出餐看板＋出餐單）→ 到店付款 ---- */
const pickup = require('./lib/pickup');
const pickupView = s => ({ id: s.id, table: s.table_no, venue: s.venue, pickup_at: s.pickup_at, pickup_time: pickup.clock(s.pickup_at), note: s.pickup_note || '', placed: !!s.pickup_placed_at, status: s.status,
  state: tableOrders.tableStatus(s, s.live || []), items: (s.items || []).map(({ guest, ...l }) => l), amount: tableOrders.sum(s.items || []), paid: tableOrders.unpaid(s.items || []).length === 0 && (s.items || []).length > 0 });
async function loadPickups(userId) {
  const rows = (await q(`SELECT * FROM table_sessions WHERE user_id=$1 AND pickup_at IS NOT NULL AND (status='open' OR updated_at>now()-interval '1 day') ORDER BY pickup_at DESC LIMIT 10`, [userId])).rows;
  const ids = rows.map(r => r.id);
  const live = ids.length ? (await q("SELECT id,session_id,status FROM table_orders WHERE session_id=ANY($1) AND status IN ('paid','ready')", [ids])).rows : [];
  return rows.map(s => ({ ...s, live: live.filter(o => o.session_id === s.id) }));
}
app.get('/api/me/pickups', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const now = new Date();
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, pickups: (await loadPickups(req.auth.sub)).map(pickupView), dates: pickup.dates(now), slots: Object.fromEntries(pickup.dates(now).map(d => [d, pickup.slotsFor(d, now)])), prep_min: pickup.PREP_MIN });
}));
app.post('/api/me/pickups', auth, requireDb, rateLimit({ max: 20, windowMs: 3600000 }), wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const me = (await q('SELECT id,name FROM users WHERE id=$1', [req.auth.sub])).rows[0];
  if (!me) return res.status(401).json({ error: '帳號不存在，請重新登入。' });
  let p; try { p = pickup.normalizePickup(req.body); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  const pauseMsg = tableOrders.pauseFor(await contentValue('ordering_pause'), p.venue);
  if (pauseMsg) return res.status(423).json({ error: pauseMsg });
  // 菜單依取餐時段的品牌（不是現在的營業品牌）；客人端看不到 pos_only
  const menu = tableOrders.menuIndex(await contentValue('menu'), p.venue, { now: p.pickupAt });
  let items = [];
  try { for (const x of p.items) items = tableOrders.addLine(items, menu, { item_id: x.item_id, qty: x.qty, by: me.name || '會員', guest: pickup.guestOf(me.id), note: x.note, combo: x.combo, venue: p.venue }); }
  catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  { const short = tableOrders.stockShortage(await contentValue('menu'), items, p.pickupAt); if (short.length) return res.status(409).json({ error: tableOrders.stockMessage(short) }); }
  const client = await pool.connect();
  try {
    await client.query('BEGIN'); await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, ['table:takeout']);
    const open = Number((await client.query("SELECT COUNT(*)::int AS n FROM table_sessions WHERE user_id=$1 AND status='open' AND pickup_at IS NOT NULL", [me.id])).rows[0].n);
    if (open >= pickup.MAX_OPEN_PER_USER) { await client.query('ROLLBACK'); return res.status(409).json({ error: `你已有 ${pickup.MAX_OPEN_PER_USER} 張未取的預約，請先取消或取餐。` }); }
    const used = new Set((await client.query("SELECT table_no FROM table_sessions WHERE status='open' AND table_no ~ '^W[0-9]{2}$'")).rows.map(r => r.table_no));
    const table = tableOrders.nextTakeoutTable(used);
    if (!table) { await client.query('ROLLBACK'); return res.status(409).json({ error: '目前預約已滿，請稍後再試或到店點餐。' }); }
    const s = (await client.query(`INSERT INTO table_sessions(id,table_no,items,user_id,pickup_at,pickup_note,opened_by_staff_name,venue) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [uid('ts_'), table, JSON.stringify(items), me.id, p.pickupAt, p.note, '會員 App', p.venue])).rows[0];
    await client.query('COMMIT');
    // 記下取餐品牌（venue）並在通知寫店名：跨店預約只會出現在取餐那家店的 POS（t_e489acc0）
    lineService.notifyStaff(pickup.staffNotice({ table, venue: p.venue, date: p.date, time: p.time, name: me.name, items, note: p.note }));
    res.status(201).json({ ok: true, pickup: pickupView({ ...s, live: [] }) });
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}));
app.delete('/api/me/pickups/:id', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!ORDER_ID_RE.test(req.params.id)) return res.status(404).json({ error: '找不到這張預約。' });
  // 已送進廚房（pickup_placed_at）就不能自己取消，請聯絡店家
  const r = (await q(`UPDATE table_sessions SET status='closed',updated_at=now() WHERE id=$1 AND user_id=$2 AND status='open' AND pickup_at IS NOT NULL AND pickup_placed_at IS NULL AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(items) l WHERE l->>'order_id' IS NOT NULL AND l->>'order_id'<>'') RETURNING table_no`, [req.params.id, req.auth.sub])).rows[0];
  if (!r) return res.status(409).json({ error: '這張預約已開始準備或已結帳，無法取消，請聯絡店家。' });
  lineService.notifyStaff(`❌ 預約取餐 ${r.table_no} 已由客人取消`);
  res.json({ ok: true });
}));
/* 排程：到了取餐前 PREP_MIN 分鐘就把預約單的品項送單（進出餐看板、出餐單列印）；過期（取餐後 EXPIRE_HOURS 小時仍未結帳）自動收掉 */
async function placeDuePickups(now = new Date()) {
  const rows = (await q(`SELECT * FROM table_sessions WHERE status='open' AND pickup_at IS NOT NULL AND pickup_placed_at IS NULL AND pickup_at<=$1 ORDER BY pickup_at LIMIT 50`, [new Date(now.getTime() + pickup.PREP_MIN * 60e3)])).rows;
  let n = 0;
  for (const s of rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cur = (await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE', [s.id])).rows[0];
      if (!cur || cur.status !== 'open' || cur.pickup_placed_at) { await client.query('ROLLBACK'); continue; }
      let placed; try { placed = tableOrders.placeLines(cur.items, now); } catch { await client.query("UPDATE table_sessions SET pickup_placed_at=now() WHERE id=$1", [cur.id]); await client.query('COMMIT'); continue; }
      await client.query('UPDATE table_sessions SET items=$2,pickup_placed_at=now(),updated_at=now() WHERE id=$1', [cur.id, JSON.stringify(placed.items)]);
      await kitchenPrint.enqueue(client.query.bind(client), [{ ...cur, items: placed.lines }]);
      await stockConsume(client.query.bind(client), placed.lines);
      await inventoryConsume(client.query.bind(client), placed.lines, { ref_id: cur.id });
      await client.query('COMMIT'); n++;
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); console.error('[pickup] 送單失敗', s.id, e.message); } finally { client.release(); }
  }
  const stale = await q(`UPDATE table_sessions SET status='closed',updated_at=now() WHERE status='open' AND pickup_at IS NOT NULL AND pickup_at<$1 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(items) l WHERE l->>'order_id' IS NOT NULL AND l->>'order_id'<>'')`, [new Date(now.getTime() - pickup.EXPIRE_HOURS * 3600e3)]);
  return { placed: n, expired: stale.rowCount };
}

/* ---- 會員 App 商店（lib/shop.js）：牙刷、毛巾、耳機等零售品。App 下單＝開一張外帶單（W 號，記會員），
   店員在 POS 看到、到櫃檯付款取貨；不進出餐看板、不收服務費、不套會員價。未付款的單 SHOP_EXPIRE_HOURS 後自動收掉 ---- */
const shop = require('./lib/shop');
const shopView = s => ({ id: s.id, table: s.table_no, status: s.status, created_at: s.shop_at || s.created_at, note: s.pickup_note || '',
  items: (s.items || []).filter(l => !l.cancelled).map(({ guest, ...l }) => l), amount: tableOrders.sum((s.items || []).filter(l => !l.cancelled)),
  paid: (s.items || []).length > 0 && tableOrders.unpaid(s.items || []).length === 0 });
/* Stripe 線上付款（同會籍：Emoji 言文字 Stripe 帳號）：付款完成由 webhook 或 App 回跳 /verify 入帳（冪等，以 Checkout Session id 去重）。
   入帳＝開一張 table_orders（付款方式 stripe、狀態 ready），POS 出餐看板顯示「可取餐」，交貨按「已取餐」外帶單就自動收掉。
   付款前店員已在櫃檯收過款（或單已取消／過期）→ 不重複入帳，LINE 通知員工到 Stripe 後台退款。 */
async function fulfillShopCheckout(session) {
  const meta = session && session.metadata;
  if (!meta || meta.kind !== 'shop' || session.payment_status !== 'paid' || !meta.session_id) return { ignored: true };
  const wanted = String(meta.lines || '').split(',').filter(Boolean), amountPaid = Math.round(Number(session.amount_total) / 100);
  const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null;
  const client = await pool.connect();
  let out;
  try {
    await client.query('BEGIN');
    const dup = (await client.query("SELECT id FROM table_orders WHERE payer->>'stripe_session'=$1", [session.id])).rows[0];
    if (dup) { await client.query('COMMIT'); return { already: true, order_id: dup.id }; }
    const s = (await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE', [meta.session_id])).rows[0];
    const lines = s ? tableOrders.unpaid(s.items).filter(l => wanted.includes(l.line)) : [];
    const ok = s && s.status === 'open' && s.user_id === meta.user_id && session.currency === 'twd' && lines.length === wanted.length && lines.length > 0 && tableOrders.sum(lines) === amountPaid;
    if (!ok) {
      await client.query('ROLLBACK');
      console.error(`[shop-stripe] 已收款但無法入帳：session=${session.id} pi=${intent} ts=${meta.session_id} amount=${amountPaid}`);
      lineService.notifyStaff(`⚠️ 商店訂單 ${s?.table_no || ''} Stripe 已收款 NT$${amountPaid}，但訂單已結帳／取消或金額不符，未入帳。請到 Stripe 後台退款（${intent || session.id}）`);
      return { mismatch: true };
    }
    const orderId = uid('to_'), now = new Date(), set = new Set(lines.map(l => l.line));
    const user = (await client.query('SELECT id,name,phone,phone_e164 FROM users WHERE id=$1', [s.user_id])).rows[0];
    const payer = { method: 'stripe', name: user?.name || '', stripe_session: session.id, payment_intent: intent, online: true, member_id: s.user_id, member_phone: user?.phone_e164 || user?.phone || '' };
    const orderLines = lines.map(l => ({ ...l, order_id: orderId }));
    let yanOut = { earned: 0 };
    if (user) { try { yanOut = await applyYanForCheckout(client, { user, orderId, amount: amountPaid, brand: lines[0].venue || '' }); payer.yan_earned = yanOut.earned; } catch (e) { console.warn('[shop-stripe] 累點失敗', e.message); } }
    await client.query(`INSERT INTO table_orders(id,session_id,table_no,items,amount,payer,status,ready_at,user_id) VALUES($1,$2,$3,$4,$5,$6,'ready',now(),$7)`, [orderId, s.id, s.table_no, JSON.stringify(orderLines), amountPaid, JSON.stringify(payer), s.user_id]);
    await client.query('UPDATE table_sessions SET items=$2,updated_at=now() WHERE id=$1', [s.id, JSON.stringify(s.items.map(l => set.has(l.line) ? { ...l, order_id: orderId } : l))]);
    await stockConsume(client.query.bind(client), orderLines);
    await inventoryConsume(client.query.bind(client), orderLines, { ref_id: orderId, actor: '會員 App' });
    await client.query('COMMIT');
    issueOnlineInvoiceLater(orderId);
    out = { ok: true, order_id: orderId, table: s.table_no };
    lineService.notifyStaff(`💳 商店訂單 ${s.table_no} 已線上付款 NT$${amountPaid}（Stripe）｜${user?.name || ''}\n${lines.map(l => `${l.zh} ×${l.qty}`).join('、')}\n請備貨，交貨後在出餐看板按「已取餐」`);
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); if (e.code === '23505') return { already: true }; throw e; } finally { client.release(); }
  return out;
}
app.post('/api/me/shop/:id/checkout', auth, requireDb, rateLimit({ max: 20, windowMs: 3600000 }), wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!stripe) return res.status(503).json({ error: '線上付款尚未開通，請到櫃檯付款取貨。' });
  if (!ORDER_ID_RE.test(req.params.id)) return res.status(404).json({ error: '找不到這張訂單。' });
  const s = (await q(`SELECT * FROM table_sessions WHERE id=$1 AND user_id=$2 AND shop_at IS NOT NULL`, [req.params.id, req.auth.sub])).rows[0];
  if (!s) return res.status(404).json({ error: '找不到這張訂單。' });
  const lines = tableOrders.unpaid(s.items || []);
  if (s.status !== 'open' || !lines.length) return res.status(409).json({ error: '這張訂單已付款或已結束。' });
  const user = (await q('SELECT email FROM users WHERE id=$1', [req.auth.sub])).rows[0];
  const lang = ['en', 'ja'].includes(req.body?.lang) ? req.body.lang : 'zh';
  const session = await stripe.checkout.sessions.create({
    mode: 'payment', payment_method_types: ['card'], customer_email: user?.email || undefined,
    line_items: lines.map(l => ({ price_data: { currency: 'twd', product_data: { name: (lang === 'en' ? 'emoji store｜' : lang === 'ja' ? '言文字ストア｜' : '言文字商店｜') + ((lang === 'en' && l.en) || (lang === 'ja' && l.ja) || l.zh) }, unit_amount: l.price * 100 }, quantity: l.qty })),
    expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    success_url: `${APP_BASE}/?shop_paid=1&s={CHECKOUT_SESSION_ID}`,
    cancel_url: `${APP_BASE}/?shop_canceled=1`,
    metadata: { kind: 'shop', session_id: s.id, user_id: req.auth.sub, table: s.table_no, lines: lines.map(l => l.line).join(',') },
  });
  res.json({ url: session.url });
}));
app.post('/api/me/shop/verify', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!stripe) return res.status(503).json({ error: 'Stripe 未設定。' });
  const sessionId = String(req.body?.session_id || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return res.status(400).json({ error: 'session 不正確。' });
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.metadata?.kind !== 'shop' || session.metadata.user_id !== req.auth.sub) return res.status(404).json({ error: '找不到這筆付款。' });
  if (session.payment_status !== 'paid') return res.status(402).json({ error: '尚未付款。' });
  const r = await fulfillShopCheckout(session);
  if (r.mismatch) return res.status(409).json({ error: '付款已收到，但訂單已在櫃檯結帳或已取消，店家會為你退款。' });
  res.json({ ok: true, already: r.already === true, table: session.metadata.table });
}));
app.get('/api/me/shop', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const rows = (await q(`SELECT * FROM table_sessions WHERE user_id=$1 AND shop_at IS NOT NULL AND (status='open' OR updated_at>now()-interval '3 day') ORDER BY shop_at DESC LIMIT 10`, [req.auth.sub])).rows;
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, orders: rows.map(shopView), stripe: !!stripe });
}));
app.post('/api/me/shop', auth, requireDb, rateLimit({ max: 20, windowMs: 3600000 }), wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const me = (await q('SELECT id,name FROM users WHERE id=$1', [req.auth.sub])).rows[0];
  if (!me) return res.status(401).json({ error: '帳號不存在，請重新登入。' });
  let p; try { p = shop.normalizeOrder(req.body); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  if (!stripe) return res.status(503).json({ error: '商店目前暫停線上購買。' });   // 商店品只能 App 線上付款（KK 11/11 D4），沒有 Stripe 就不收單
  const menuJson = await contentValue(menuBrands.SHOP_KEY), menu = shop.menuOf(menuJson), venue = shop.venueFor(null);
  let items = [];
  try { for (const x of p.items) { if (!menu.has(x.item_id)) throw Object.assign(Error('商品不存在、已售完或已下架。'), { status: 400 }); items = tableOrders.addLine(items, menu, { item_id: x.item_id, qty: x.qty, by: me.name || '會員', guest: pickup.guestOf(me.id), venue }); } }
  catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  { const short = tableOrders.stockShortage(menuJson, items); if (short.length) return res.status(409).json({ error: tableOrders.stockMessage(short) }); }
  const client = await pool.connect();
  try {
    await client.query('BEGIN'); await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, ['table:takeout']);
    const open = Number((await client.query("SELECT COUNT(*)::int AS n FROM table_sessions WHERE user_id=$1 AND status='open' AND shop_at IS NOT NULL", [me.id])).rows[0].n);
    if (open >= shop.MAX_OPEN_PER_USER) { await client.query('ROLLBACK'); return res.status(409).json({ error: `你已有 ${shop.MAX_OPEN_PER_USER} 張未取貨的商店訂單，請先到櫃檯取貨或取消。` }); }
    const used = new Set((await client.query("SELECT table_no FROM table_sessions WHERE status='open' AND table_no ~ '^W[0-9]{2}$'")).rows.map(r => r.table_no));
    const table = tableOrders.nextTakeoutTable(used);
    if (!table) { await client.query('ROLLBACK'); return res.status(409).json({ error: '目前訂單已滿，請稍後再試或直接到櫃檯購買。' }); }
    const s = (await client.query(`INSERT INTO table_sessions(id,table_no,items,user_id,shop_at,pickup_note,opened_by_staff_name) VALUES($1,$2,$3,$4,now(),$5,$6) RETURNING *`, [uid('ts_'), table, JSON.stringify(items), me.id, p.note, '會員 App 商店'])).rows[0];
    await client.query('COMMIT');
    lineService.notifyStaff(`🛍️ 商店訂單 ${table}（會員 App，線上付款）｜${me.name || ''}\n${items.map(l => `${l.zh} ×${l.qty}`).join('、')}｜NT$${tableOrders.sum(items)}${p.note ? '\n備註：' + p.note : ''}\n客人線上付款後到櫃檯取貨`);
    res.status(201).json({ ok: true, order: shopView(s) });
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}));
app.delete('/api/me/shop/:id', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!ORDER_ID_RE.test(req.params.id)) return res.status(404).json({ error: '找不到這張訂單。' });
  const r = (await q(`UPDATE table_sessions SET status='closed',updated_at=now() WHERE id=$1 AND user_id=$2 AND status='open' AND shop_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(items) l WHERE l->>'order_id' IS NOT NULL AND l->>'order_id'<>'') RETURNING table_no`, [req.params.id, req.auth.sub])).rows[0];
  if (!r) return res.status(409).json({ error: '這張訂單已結帳或已結束，無法取消。' });
  lineService.notifyStaff(`❌ 商店訂單 ${r.table_no} 已由客人取消`);
  res.json({ ok: true });
}));
async function expireShopOrders() {
  return (await q(`UPDATE table_sessions SET status='closed',updated_at=now() WHERE status='open' AND shop_at IS NOT NULL AND shop_at<now()-make_interval(hours=>$1) AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(items) l WHERE l->>'order_id' IS NOT NULL AND l->>'order_id'<>'')`, [shop.EXPIRE_HOURS])).rowCount;
}

/* 會員卡「可兌換」清單：菜單有設兌換點數的品項＋後台設定的空間時數；只讀、與兌換結帳邏輯無關（實際兌換仍在櫃檯掃碼） */
app.get('/api/me/rewards', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const doc = tableOrders.MenuLib.parseMenuDoc(await contentValue('menu'));
  const day = tableOrders.MenuLib.businessDay(new Date());
  const items = (doc.items || []).filter(it => it.published && !it.pos_only && !tableOrders.MenuLib.isShop(it) && it.points > 0 && !tableOrders.MenuLib.soldOutToday(it))
    .sort((a, b) => a.points - b.points || a.sort - b.sort)
    .map(it => ({ id: it.id, venue: it.venue, zh: it.zh, en: it.en, ja: it.ja, points: it.points, image: it.image }));
  const sp = yan.parseSpaceRewards(await contentValue('yan_rewards'));
  const space = ['day_4h', 'day_12h'].map(plan => ({ plan, zh: PLAN_LABEL[plan], points: sp[plan] })).filter(r => r.points > 0);
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, items, space });
}));
app.get('/api/me/card', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const secret = process.env.ACCESS_QR_SECRET || SECRET;
  const me = (await q('SELECT id,name,phone_e164 FROM users WHERE id=$1',[req.auth.sub])).rows[0];
  if (!me) return res.status(404).json({ error: '找不到帳號。' });
  const token = signAccessToken(yan.cardClaims(me), secret, { ttlSec: 120 });
  const payload = verifyAccessToken(token, secret);
  res.json({ token, exp: payload.exp, name: me.name || '', phone: me.phone_e164 || '' });
}));
app.get('/api/admin/yan/members', auth, adminOnly, requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const limit = Number(req.query.limit ?? 25), offset = Number(req.query.offset ?? 0), search = String(req.query.q || '').trim();
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 100000 || search.length > 80) return res.status(400).json({ error: '查詢條件不正確。' });
  const pattern = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
  const rows = (await q(`SELECT id,name,COALESCE(NULLIF(phone_e164,''),phone,'') AS phone,member_tag FROM users
    WHERE ($1='' OR name ILIKE $2 OR phone ILIKE $2 OR phone_e164 ILIKE $2 OR replace(phone_e164,'+886','0') ILIKE $2)
    ORDER BY created_at DESC,id DESC LIMIT $3 OFFSET $4`, [search, pattern, limit + 1, offset])).rows;
  res.json({ members: rows.slice(0, limit).map(u => ({ id: u.id, name: u.name || '', phone: u.phone || '', tag: memberTags.tagOf(u.member_tag) })), next_offset: rows.length > limit ? offset + limit : null });
}));
app.get('/api/admin/yan/members/:id', auth, adminOnly, requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const limit = Number(req.query.limit ?? 25), offset = Number(req.query.offset ?? 0), id = String(req.params.id);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(offset) || offset < 0 || offset > 100000 || id.length > 64) return res.status(400).json({ error: '查詢條件不正確。' });
  const user = (await q('SELECT id,name,phone,phone_e164,member_tag FROM users WHERE id=$1', [id])).rows[0];
  if (!user) return res.status(404).json({ error: '找不到這位會員。' });
  const rows = await yanRowsFor({ query: (...a) => q(...a) }, id);
  const history = [...rows].sort((a,b) => new Date(b.created_at) - new Date(a.created_at) || String(b.id).localeCompare(String(a.id)));
  const ledger = history.slice(offset, offset + limit).map(r => ({ id:r.id, kind:r.kind, delta:r.delta, brand:r.brand || '', reason:r.reason || '', operator_id:r.operator_id || '', operator_name:r.operator_name || '', created_at:r.created_at, expires_at:r.expires_at || null }));
  const manual_grants = (await q('SELECT entitlement_id,plan,reason,operator_id,operator_name,created_at,starts_at,ends_at FROM pos_membership_grants WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100', [id])).rows;
  res.json({ member:{ id:user.id, name:user.name || '', phone:user.phone_e164 || user.phone || '', tag:memberTags.tagOf(user.member_tag) }, tags:memberTags.KEYS.map(memberTags.tagOf), active:!!deriveMemberAccess(await loadEntitlements(id)).active, balance:yan.balance(rows), reviewed:rows.some(r => r.ref_type === 'review'), ledger, manual_grants, next_offset:history.length > offset + limit ? offset + limit : null });
}));
app.post('/api/admin/yan/lookup', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const secret = process.env.ACCESS_QR_SECRET || SECRET;
  let user = null;
  if (token) {
    const p = verifyAccessToken(token, secret);
    if (!p || p.plan !== 'yan-card') return res.status(400).json({ error: '會員卡無效或過期。' });
    user = (await q('SELECT id,name,email,phone,phone_e164,member_tag FROM users WHERE id=$1',[p.sub])).rows[0];
    if (!user) return res.status(404).json({ error: '找不到這位會員。' });
  } else if (req.body?.member_id) {
    // 桌邊點餐已登入的會員：只認這一桌（開著的場次）members 清單裡的人，等同掃過會員條碼
    const mid = String(req.body.member_id).slice(0, 64), sid = String(req.body.session_id || '');
    const ok = (await q(`SELECT 1 FROM table_sessions WHERE id=$1 AND status='open' AND members @> $2::jsonb`, [sid, JSON.stringify([{ id: mid }])])).rows[0];
    if (!ok) return res.status(404).json({ error: '這位會員不在這桌的登入名單。' });
    user = (await q('SELECT id,name,email,phone,phone_e164,member_tag FROM users WHERE id=$1',[mid])).rows[0];
    if (!user) return res.status(404).json({ error: '找不到這位會員。' });
  } else {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      user = await findOrCreateMemberByPhone(client, req.body?.phone, req.body?.name);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(()=>{}); return res.status(e.status||400).json({ error: e.message }); }
    finally { client.release(); }
  }
  const rows = await yanRowsFor({ query: (...a) => q(...a) }, user.id);
  const active = (await memberAccessFor(user.id)).active;
  const verified = !!(token || req.body?.member_id);
  // 載具自動帶入（KK 11/5）：只對驗證過身分的會員（掃會員卡／桌邊登入），帶出他上一次結帳用的手機載具或自然人憑證；只報手機不帶，避免把別人的載具帶出來
  const carrier = verified ? ezpayInvoice.lastCarrier((await q(`SELECT invoice FROM table_orders WHERE user_id=$1 AND invoice->>'mode' IN ('mobile','citizen') AND COALESCE(invoice->>'carrier_num','')<>'' ORDER BY paid_at DESC LIMIT 1`, [user.id])).rows[0]?.invoice) : null;
  // 身分標籤只在驗證過身分時回（只報手機不能拿到員工／股東折扣）
  // 錢包餘額只對驗證過身分的回（只報手機不能拿到別人的錢包）；null＝未驗證，POS 不顯示也不列「會員錢包」付款方式
  const member_ticket = token ? signToken({ sub: user.id, sid: String(req.body?.session_id || '').slice(0, 64) }, { purpose: 'pos-member' }) : undefined;
  res.json({ tag: verified ? memberTags.tagOf(user.member_tag) : null, member_ticket, ok: true, member: { id: user.id, name: user.name, phone: user.phone_e164 || user.phone || '' }, balance: yan.balance(rows), active, verified, created: !!user.created, carrier, wallet: verified ? wallet.balance(await walletRowsFor({ query: (...a) => q(...a) }, user.id)) : null });
}));
/* 會員錢包（KK 12/10）：POS 會員分頁看餘額與流水；入金／調整要店長識別碼（超管／ADMIN_API_KEY 免），每次掃該會員的卡確認身分、填原因 */
app.get('/api/admin/yan/members/:id/wallet', auth, adminOnly, requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const id = String(req.params.id || '').slice(0, 64), limit = Number(req.query.limit ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) return res.status(400).json({ error: '查詢條件不正確。' });
  const user = (await q('SELECT id,name FROM users WHERE id=$1', [id])).rows[0];
  if (!user) return res.status(404).json({ error: '找不到這位會員。' });
  const rows = await walletRowsFor({ query: (...a) => q(...a) }, id);
  const sorted = [...rows].sort((a, b) => new Date(b.created_at) - new Date(a.created_at) || String(b.id).localeCompare(String(a.id)));
  res.json({ ok: true, member: { id: user.id, name: user.name || '' }, balance: wallet.balance(rows), ledger: sorted.slice(0, limit).map(r => ({ id: r.id, kind: r.kind, delta: r.delta, brand: r.brand || '', ref_type: r.ref_type, ref_id: r.ref_type === 'manual' ? '' : r.ref_id, reason: r.reason || '', operator_name: r.operator_name || '', created_at: r.created_at })) });
}));
app.post('/api/admin/yan/wallet', rateLimit({ max: 30 }), auth, adminOnly, requireDb, superOrManagerPin, wrap(async (req, res) => {
  const userId = String(req.body?.user_id || '').trim().slice(0, 64), kind = req.body?.kind === 'adjust' ? 'adjust' : 'topup';
  const card = typeof req.body?.member_token === 'string' && req.body.member_token.length < 4096 ? verifyAccessToken(req.body.member_token, process.env.ACCESS_QR_SECRET || SECRET) : null;
  const validCard = card && card.plan === 'yan-card' && card.sub === userId;
  if (!validCard && !req.auth.agent && req.auth.super !== true) return res.status(400).json({ error: '請重新掃描這位會員的有效會員卡。' });
  if (!validCard && kind !== 'topup') return res.status(400).json({ error: '免會員卡僅可入金，不可調整。' });
  const requestKey = !validCard ? String(req.body?.request_key || '') : '';
  if (!validCard && !/^[A-Za-z0-9_-]{8,100}$/.test(requestKey)) return res.status(400).json({ error: '免會員卡入帳須提供 8–100 字的 request_key。' });
  const operator = req.managerPin ? { id: req.managerPin.id, name: req.managerPin.name } : await resolveOperator(req, req.body?.operator_id);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,3))',[userId]);
    const user = (await client.query('SELECT id,name FROM users WHERE id=$1',[userId])).rows[0];
    if (!user) { await client.query('ROLLBACK'); return res.status(404).json({ error: '找不到這位會員。' }); }
    const before = await walletRowsFor(client, userId);
    let r;
    try { r = (kind === 'adjust' ? wallet.applyAdjust : wallet.applyTopup)(before, { userId, amount: req.body?.amount, reason: req.body?.reason, operator, actor: actorOf(req.auth) || '' }); }
    catch (e) { await client.query('ROLLBACK'); return res.status(e.status || 400).json({ error: e.message }); }
    if (requestKey) {
      const ref = 'request_' + crypto.createHash('sha256').update(JSON.stringify([userId, requestKey])).digest('hex');
      const existing = before.find(row => row.ref_type === 'manual' && row.ref_id === ref);
      if (existing) {
        await client.query('ROLLBACK');
        if (existing.kind !== kind || Number(existing.delta) !== r.delta || existing.reason !== r.rec.reason || existing.operator_id !== r.rec.operator_id) return res.status(409).json({ error: 'request_key 已使用且內容不一致。' });
        return res.json({ ok: true, duplicate: true, kind, delta: existing.delta, balance: wallet.balance(before), operator });
      }
      r.rec.ref_id = ref;
    }
    await persistWalletDiff(client, before, r.rows);
    await client.query('COMMIT');
    req.posLogDetail = { member_id: userId, kind, amount: r.delta, reason: r.rec.reason, by: operator?.name || '' };
    res.json({ ok: true, kind, delta: r.delta, balance: wallet.balance(r.rows), operator });
  } catch (e) { await client.query('ROLLBACK').catch(()=>{}); throw e; }
  finally { client.release(); }
}));
/* 設定會員身分標籤（KK 11/19）：店長識別碼（超管免）；tag 空字串＝清除。改前改後記進 POS 操作紀錄 */
app.post('/api/admin/yan/members/:id/tag', rateLimit({ max: 30 }), auth, adminOnly, requireDb, superOrManagerPin, wrap(async (req, res) => {
  let tag; try { tag = memberTags.parseTag(req.body?.tag); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  const id = String(req.params.id || '').slice(0, 64);
  const before = (await q('SELECT member_tag FROM users WHERE id=$1', [id])).rows[0];
  if (!before) return res.status(404).json({ error: '找不到這位會員。' });
  await q('UPDATE users SET member_tag=$2 WHERE id=$1', [id, tag]);
  req.posLogDetail = { member_id: id, from: before.member_tag || '', to: tag || '', by: req.managerPin?.name || actorOf(req.auth) || '' };
  res.json({ ok: true, tag: memberTags.tagOf(tag) });
}));

/* POS 合併會員：同一位客人有兩個帳號（店內報手機自動建立＋App 用 Google／LINE／Email 登入）時合成一個。
   預覽只讀；執行要店長 4 位數識別碼（伺服器驗職稱含「店長」），點數、會籍、消費、訂位、活動全部搬到保留方，刪除方刪掉，快照留在 pos_member_merges */
const memberMerge = require('./lib/member-merge');
const MERGE_USER_SEL = 'id,name,email,phone,phone_e164,phone_verified_at,line_user_id,line_linked_at,is_admin,admin_brand,admin_password_hash,created_at';
async function mergeSummary(db, u) {
  const rows = await yanRowsFor(db, u.id);
  const c = (await db.query(`SELECT (SELECT count(*) FROM table_orders WHERE user_id=$1 AND status<>'void')::int AS orders,
    (SELECT count(*) FROM entitlements WHERE user_id=$1)::int AS entitlements,
    (SELECT count(*) FROM event_regs WHERE user_id=$1)::int AS events,
    (SELECT count(*) FROM dining_reservations WHERE user_id=$1)::int AS reservations`, [u.id])).rows[0] || {};
  return { id: u.id, name: u.name || '', phone: u.phone_e164 || u.phone || '', email: u.email || '', line: !!u.line_user_id,
    created_at: u.created_at, balance: yan.balance(rows), active: !!deriveMemberAccess(await loadEntitlements(u.id)).active,
    orders: c.orders || 0, entitlements: c.entitlements || 0, events: c.events || 0, reservations: c.reservations || 0 };
}
const mergeIds = b => [String(b?.keep_id || '').trim().slice(0, 64), String(b?.drop_id || '').trim().slice(0, 64)];
app.get('/api/admin/yan/merge-preview', auth, adminOnly, requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const [keepId, dropId] = mergeIds(req.query);
  if (!keepId || !dropId) return res.status(400).json({ error: '請選兩個會員帳號。' });
  const users = (await q(`SELECT ${MERGE_USER_SEL} FROM users WHERE id=ANY($1)`, [[keepId, dropId]])).rows;
  const keep = users.find(u => u.id === keepId), drop = users.find(u => u.id === dropId);
  if (!keep || !drop) return res.status(404).json({ error: '找不到這位會員。' });
  const db = { query: (...a) => q(...a) };
  const result = memberMerge.mergedProfile(keep, drop);
  res.json({ keep: await mergeSummary(db, keep), drop: await mergeSummary(db, drop), blocker: memberMerge.mergeBlocker(keep, drop),
    result: { name: result.name || '', phone: result.phone_e164 || result.phone || '', email: result.email || '', line: !!result.line_user_id } });
}));
app.post('/api/admin/yan/merge', rateLimit({ max: 12 }), auth, adminOnly, requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const [keepId, dropId] = mergeIds(req.body);
  if (!keepId || !dropId) return res.status(400).json({ error: '請選兩個會員帳號。' });
  let operator = null;
  if (!req.auth.agent) {
    const pin = typeof req.body?.operator_pin === 'string' && /^\d{4}$/.test(req.body.operator_pin) ? req.body.operator_pin : '';
    const mgr = req.auth.linked_staff || (pin ? await staffByPin(pin, pinVenue(req, req.body?.venue)) : null);
    if (!mgr || !isManagerRole(mgr.role) || (!req.auth.linked_staff && String(mgr.id) !== String(req.body?.operator_id || ''))) return res.status(403).json({ error: '合併會員要店長的 4 位數識別碼。', need_manager_pin: true });
    operator = { id: mgr.id, name: mgr.name };
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const id of [keepId, dropId].sort()) await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))', [id]);
    const users = (await client.query(`SELECT ${MERGE_USER_SEL} FROM users WHERE id=ANY($1) FOR UPDATE`, [[keepId, dropId]])).rows;
    const keep = users.find(u => u.id === keepId), drop = users.find(u => u.id === dropId);
    const blocker = memberMerge.mergeBlocker(keep, drop);
    if (blocker) { await client.query('ROLLBACK'); return res.status(keep && drop ? 409 : 404).json({ error: blocker }); }
    const snap = u => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, phone_e164: u.phone_e164, line_user_id: u.line_user_id, created_at: u.created_at });
    let out;
    try { out = await memberMerge.mergeMembers(client, keep, drop); }
    catch (e) { await client.query('ROLLBACK'); if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
    const mergeId = uid('mm_');
    await client.query(`INSERT INTO pos_member_merges(id,keep_id,drop_id,drop_snapshot,keep_before,moved,operator_id,operator_name,actor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [mergeId, keepId, dropId, JSON.stringify(snap(drop)), JSON.stringify(snap(keep)), JSON.stringify(out.moved), operator?.id || null, operator?.name || '', actorOf(req.auth) || '']);
    const rows = await yanRowsFor(client, keepId);
    await client.query('COMMIT');
    res.json({ ok: true, id: mergeId, keep_id: keepId, balance: yan.balance(rows), moved: out.moved, operator });
  } catch (e) { await client.query('ROLLBACK').catch(()=>{}); throw e; }
  finally { client.release(); }
}));
app.get('/api/admin/yan/membership-plans', auth, adminOnly, requireDb, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ plans: require('./lib/pos-manual-membership').manualPlans, activation: 'immediate' });
});
app.post('/api/admin/yan/activate-membership', rateLimit({max:12}), auth, adminOnly, requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { prepareManualMembership } = require('./lib/pos-manual-membership');
  const b = req.body || {}, userId = b.user_id, requestId = b.request_id;
  if (typeof userId !== 'string' || !userId || userId.length > 64 || /[\x00-\x20]/.test(userId) || typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) return res.status(400).json({ error: '會員或操作識別碼不正確。' });
  const card = typeof b.member_token === 'string' && b.member_token.length < 4096 ? verifyAccessToken(b.member_token, process.env.ACCESS_QR_SECRET || SECRET) : null;
  if (!card || card.plan !== 'yan-card' || card.sub !== userId) return res.status(400).json({ error: '請重新掃描這位會員的有效會員卡。' });
  const operator = await resolveOperator(req, b.operator_id);
  const pin = typeof b.operator_pin === 'string' && /^\d{4}$/.test(b.operator_pin) ? b.operator_pin : null;
  const paired = req.auth.mcp && req.auth.linked_staff && req.auth.linked_staff.id === operator?.id;
  if (!operator || (!paired && (!pin || !(await q('SELECT id FROM pos_staff WHERE id=$1 AND pin=$2 AND active', [operator.id,pin])).rows[0]))) return res.status(400).json({ error: '請輸入經手人 4 位數識別碼。' });
  // Validate even on retries. Client dates, names and payment fields are never consumed.
  prepareManualMembership(b, []);
  const actor = actorOf(req.auth) || '';
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))', [userId]);
    const user = (await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
    if (!user) throw Object.assign(new Error('找不到這位會員。'), { status: 404 });
    const previous = (await client.query('SELECT * FROM pos_membership_grants WHERE request_id=$1', [requestId])).rows[0];
    if (previous) {
      if (previous.user_id !== userId || previous.plan !== b.plan || previous.reason !== b.reason.trim() || previous.actor !== actor || previous.operator_id !== operator.id) throw Object.assign(new Error('操作識別碼已用於不同的開通內容。'), { status: 409 });
      await client.query('COMMIT');
      return res.json({ ok: true, duplicate: true, grant: previous });
    }
    const ents = (await client.query(`SELECT ${SEL_ENT} FROM entitlements WHERE user_id=$1`, [userId])).rows;
    const grant = prepareManualMembership(b, ents), entId = uid('en_');
    await client.query(`INSERT INTO entitlements (id,user_id,plan,source,source_id,purchased_at,activated_at,starts_at,ends_at) VALUES ($1,$2,$3,'pos-manual',$4,$5,$5,$5,$6)`, [entId,userId,grant.plan,requestId,grant.starts_at,grant.ends_at]);
    const record = (await client.query(`INSERT INTO pos_membership_grants (request_id,entitlement_id,user_id,plan,reason,operator_id,operator_name,actor,created_at,starts_at,ends_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10) RETURNING *`, [requestId,entId,userId,grant.plan,grant.reason,operator.id,operator.name,actor,grant.starts_at,grant.ends_at])).rows[0];
    await client.query('COMMIT');
    res.json({ ok: true, duplicate: false, grant: record });
  } catch (e) { await client.query('ROLLBACK').catch(()=>{}); throw e; }
  finally { client.release(); }
}));

// POS 兌換空間時數：掃會員條碼確認身分後，扣點並發一張單日會籍（entitlements.source='yan'），與購買的同樣計算啟用
// POS 手動給點：須掃碼／查到會員、填原因、輸入經手人識別碼；帳本記 reason／operator／actor
app.post('/api/admin/yan/grant', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const userId = String(req.body?.user_id || '').trim().slice(0, 64);
  const operator = await resolveOperator(req, req.body?.operator_id);
  if (!operator) return res.status(400).json({ error: '請先輸入 4 位數識別碼，給點要記是誰操作的。' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))',[userId]);
    const user = (await client.query('SELECT id,name FROM users WHERE id=$1',[userId])).rows[0];
    if (!user) { await client.query('ROLLBACK'); return res.status(404).json({ error: '找不到這位會員。' }); }
    const before = await yanRowsFor(client, userId);
    let r;
    // Google 地圖評論獎勵：固定 5 點、每位會員限一次（帳本 ref_type='review'），點數與原因不吃前端
    const review = req.body?.kind === 'google_review';
    if (review && before.some(x => x.ref_type === 'review')) { await client.query('ROLLBACK'); return res.status(409).json({ error: '這位會員已經領過 Google 評論點數（每人限一次）。' }); }
    try { r = yan.applyGrant(before, review ? { userId, points: yan.REVIEW_POINTS, reason: 'Google 地圖評論', operator } : { userId, points: req.body?.points, reason: req.body?.reason, operator }); }
    catch (e) { await client.query('ROLLBACK'); return res.status(e.status || 400).json({ error: e.message }); }
    if (review) r.rec.ref_type = 'review';
    r.rec.actor = actorOf(req.auth) || '';
    await persistYanDiff(client, before, r.rows);
    await client.query('COMMIT');
    res.json({ ok: true, granted: r.delta, balance: yan.balance(r.rows), operator });
  } catch (e) { await client.query('ROLLBACK').catch(()=>{}); throw e; }
  finally { client.release(); }
}));

app.post('/api/admin/yan/redeem-space', auth, adminOnly, requireDb, wrap(async (req, res) => {
  const operator = await resolveOperator(req, req.body?.operator_id);
  if (!operator) return res.status(400).json({ error: '請先輸入 4 位數識別碼，兌換要記是誰操作的。' });
  const plan = String(req.body?.plan || ''), cost = yan.parseSpaceRewards(await contentValue('yan_rewards'))[plan];
  if (!cost) return res.status(400).json({ error: '這個空間方案沒有開放點數兌換（後台菜單頁可設定）。' });
  const userId = String(req.body?.user_id || '').trim().slice(0, 64);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))',[userId]);
    const user = (await client.query('SELECT id,name FROM users WHERE id=$1',[userId])).rows[0];
    if (!user) { await client.query('ROLLBACK'); return res.status(404).json({ error: '找不到這位會員。' }); }
    const entId = uid('en_');
    const before = await yanRowsFor(client, userId);
    let r;
    try { r = yan.applyRedeem(before, { orderId: entId, points: cost, amount: cost, userId, refType: 'space' }); }
    catch (e) { await client.query('ROLLBACK'); return res.status(e.status || 400).json({ error: e.message }); }
    await persistYanDiff(client, before, r.rows);
    await client.query(`INSERT INTO entitlements (id,user_id,plan,source,source_id,purchased_at) VALUES ($1,$2,$3,'yan',$1,now())`, [entId, userId, plan]);
    await client.query('COMMIT');
    res.json({ ok: true, plan, cost, entitlement_id: entId, balance: yan.balance(r.rows) });
  } catch (e) { await client.query('ROLLBACK').catch(()=>{}); throw e; }
  finally { client.release(); }
}));

app.post('/api/me/profile', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const name = String(req.body?.name ?? '').trim();
  const phone = String(req.body?.phone ?? '').trim();
  if (!name || name.length > 80 || name.includes('\0')) return res.status(400).json({ error: '請填寫姓名（80 字以內）。' });
  if (phone.length > 40 || phone.includes('\0')) return res.status(400).json({ error: '電話格式不正確（40 字以內）。' });
  const e164 = yan.normalizeTwPhone(phone);
  if (phone && !e164) return res.status(400).json({ error: '請輸入台灣手機（09 開頭 10 碼），現場才能累積言點。' });
  let row;
  try { row = (await q(`UPDATE users SET name=$2,phone=$3,phone_e164=$4,phone_verified_at=CASE WHEN phone=$3 THEN phone_verified_at ELSE NULL END WHERE id=$1 RETURNING id,name,email,phone,phone_e164`, [req.auth.sub, name, phone, e164])).rows[0]; }
  // 這支手機已被另一個帳號使用（常見：在店裡結帳報手機時 POS 自動建立的會員）；唯一索引擋下，回清楚訊息而不是 500
  catch (e) { if (e.code === '23505') return res.status(409).json({ error: '這支手機已登記為另一個會員帳號（可能是在店內結帳時建立的），請洽櫃檯處理。' }); throw e; }
  if (!row) return res.status(404).json({ error: '找不到帳號。' });
  res.json({ ok: true, me: row });
}));

/** 付款成功一律跳到言文字 App（官網／子品牌站結帳皆同，KK 11/17）；App 依查詢參數驗證付款並顯示結果。取消付款仍回原站（brandReturnBase）。 */
function appPaidUrl(body, query) {
  return `${APP_BASE}/?${query}${['en', 'ja'].includes(body?.lang) ? '&lang=' + body.lang : ''}`;
}
/** 結帳完成要回到的子品牌站（body.return_host 須為已知子品牌網域、在 WEB_ORIGINS 內）；否則回 null 走原本的 App／官網。 */
function brandReturnBase(body) {
  const host = String(body?.return_host || '').toLowerCase();
  if (!BRAND_HOSTS[host] || !WEB_ORIGINS.includes('https://' + host)) return null;
  const pre = ['en', 'ja'].includes(body?.lang) ? '/' + body.lang : '';
  if (body?.return_path === 'venue' && BRAND_HOSTS[host] === 'stay-square') return 'https://' + host + pre + '/venue';  // 包場頁取消付款回 /venue
  return 'https://' + host + (pre || '/');
}
// 會員摘要（子品牌站登入後顯示姓名與會籍狀態用；不含點數與活動）
/* 二樓專屬區預約（KK 12/26）：選首次入場時段、查剩餘席位；預約全額付款，可轉讓、不可退費。 */
function requestedStayEntry(plan, raw, lang, res) {
  try {
    const at = plan === 'assigned_month' ? new Date() : parseEntryAt(raw);
    assertAssignedEntry(plan, at, new Date(), lang);
    return at;
  } catch (error) {
    if (error.status !== 400) throw error;
    res.status(400).json({ error: error.message });
    return null;
  }
}
app.get('/api/stay/assigned', requireDb, wrap(async (req, res) => {
  const plan = String(req.query.plan || 'assigned_6h');
  if (!ASSIGNED_PLANS.includes(plan)) return res.status(400).json({ error: '未知方案。' });
  if (!SALE_PLANS.includes(plan)) return res.status(410).json({ error: '這個方案已停售。' });
  const all = req.query.all === '1';
  const entryAt = requestedStayEntry(plan, req.query.entry_at, req.query.lang, res);
  if (!entryAt) return;
  res.set('Cache-Control', 'no-store');
  res.json(await stayOnline.quote(pool, plan, entryAt, MATTRESS_TWD, all));
}));

const stayMessage = (req, zh, en, ja) => req.body?.lang === 'ja' ? ja : req.body?.lang === 'en' ? en : zh;
app.post('/api/me/entitlements/:id/transfer', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const raw = String(req.body?.to || '').trim();
  if (!raw) return res.status(400).json({ error: '請輸入受讓人的會員 Email 或手機。' });
  const phone = raw.includes('@') ? null : yan.normalizeTwPhone(raw);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ent = (await client.query(`SELECT ${SEL_ENT} FROM entitlements WHERE id=$1 FOR UPDATE`, [req.params.id])).rows[0];
    if (!ent || ent.user_id !== req.auth.sub) { await client.query('ROLLBACK'); return res.status(404).json({ error: stayMessage(req, '找不到這張二樓專屬區票券。', 'Private Area pass not found.', '2階専用エリアのチケットが見つかりません。') }); }
    if (!ASSIGNED_PLANS.includes(ent.plan)) { await client.query('ROLLBACK'); return res.status(400).json({ error: stayMessage(req, '只有二樓專屬區票券可以轉讓。', 'Only Private Area passes are transferable.', '譲渡できるのは2階専用エリアのチケットのみです。') }); }
    if (ent.ends_at && +new Date(ent.ends_at) <= Date.now()) { await client.query('ROLLBACK'); return res.status(409).json({ error: stayMessage(req, '這張二樓專屬區票券已過期，不能轉讓。', 'This Private Area pass has expired and cannot be transferred.', 'この2階専用エリアのチケットは期限切れのため譲渡できません。') }); }
    const used = (await client.query('SELECT 1 FROM access_scans WHERE entitlement_id=$1 LIMIT 1', [ent.id])).rows[0]
      || (await client.query(`SELECT 1 FROM table_sessions WHERE space->>'entitlement'=$1 LIMIT 1`, [ent.id])).rows[0]
      || (await client.query(`SELECT 1 FROM table_orders o JOIN table_sessions s ON s.id=o.session_id
           WHERE o.payer->>'stripe_session'=$1 AND COALESCE(s.space->>'in_at','')<>'' LIMIT 1`, [ent.source_id || '-'])).rows[0];
    if (used || (ent.activated_at && ent.plan !== 'assigned_month')) { await client.query('ROLLBACK'); return res.status(409).json({ error: stayMessage(req, '已入場使用的二樓專屬區票券不能轉讓。', 'A Private Area pass cannot be transferred after check-in.', '使用済みの2階専用エリアのチケットは譲渡できません。') }); }
    const to = (await client.query(raw.includes('@') ? 'SELECT id,name,email FROM users WHERE lower(email)=lower($1) LIMIT 1' : 'SELECT id,name,email FROM users WHERE phone_e164=$1 LIMIT 1', [raw.includes('@') ? raw : phone || '-'])).rows[0];
    if (!to) { await client.query('ROLLBACK'); return res.status(404).json({ error: '找不到這位會員。請對方先登入會員 App 建立帳號，再用他的 Email 或手機轉讓。' }); }
    if (to.id === req.auth.sub) { await client.query('ROLLBACK'); return res.status(400).json({ error: '不能轉讓給自己。' }); }
    await client.query('UPDATE entitlements SET user_id=$2, transferred_from=$3, transferred_at=now() WHERE id=$1', [ent.id, to.id, req.auth.sub]);
    // 線上已付、尚未入場的 POS 入場單一併改到受讓人名下（發票仍屬原購買人）
    const sess = (await client.query(`SELECT session_id FROM table_orders WHERE payer->>'stripe_session'=$1 LIMIT 1`, [ent.source_id || '-'])).rows[0];
    if (sess) await client.query(`UPDATE table_sessions SET user_id=$2, space=space || jsonb_build_object('member_id',$2::text,'member_name',$3::text,'transferred_from',$4::text), updated_at=now()
      WHERE id=$1 AND status='open' AND space IS NOT NULL AND COALESCE(space->>'in_at','')=''`, [sess.session_id, to.id, to.name || '', req.auth.sub]);
    await client.query('COMMIT');
    const from = await userContact(req.auth.sub);
    const when = ent.starts_at ? fmtTaipei(ent.starts_at) + ' – ' + fmtTaipei(ent.ends_at) : '';
    const label = PLAN_LABEL[ent.plan] || ent.plan;
    if (to.email) sendMailQuietly({ to: to.email, subject: `等等空間：${from?.name || '會員'} 轉讓了一張${label}給你`, text: `${label}${when ? '\n時段：' + when : ''}\n到櫃檯出示會員 App 的會員卡即可入場。\n\n等等空間 Stay Square` });
    if (from?.email) sendMailQuietly({ to: from.email, subject: `等等空間：${label}已轉讓`, text: `你的${label}${when ? '（' + when + '）' : ''}已轉讓給 ${to.name || to.email}。二樓專屬區不可退費，轉讓後無法取回。\n\n等等空間 Stay Square` });
    lineService.notifyStaff(`🔁 等等空間｜二樓專屬區轉讓：${from?.name || '會員'} → ${to.name || '會員'}｜${label}${when ? '｜' + when : ''}`).catch(() => {});
    res.json({ ok: true, to: to.name || '' });
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
  finally { client.release(); }
}));

app.get('/api/me/summary', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  res.set('Cache-Control', 'no-store');
  const me = (await q('SELECT name,email FROM users WHERE id=$1', [req.auth.sub])).rows[0];
  if (!me) return res.status(401).json({ error: '帳號不存在，請重新登入。' });
  const access = await memberAccessFor(req.auth.sub);
  const plan = e => ({ plan: e.plan, ends_at: e.ends_at || null });
  res.json({ name: me.name || '', email: me.email || '', active: !!access.active,
    plans: (access.activeEntitlements || []).map(plan), pending: (access.pending || []).map(plan), promo_open: false });
}));

app.post('/api/me/plans/checkout', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!stripe) return res.status(503).json({ error: '購買功能尚未開通（未設定 Stripe）。' });
  const plan = String(req.body?.plan || '');
  const lang = ['en','ja'].includes(req.body?.lang) ? req.body.lang : 'zh';
  if (!SALE_PLANS.includes(plan)) return res.status(FLOOR_PLANS.includes(plan) ? 410 : 400).json({ error: FLOOR_PLANS.includes(plan) ? '這個方案已停售，請改選目前可購買方案。' : '未知方案。' });
  if (!planIsForSale(plan)) return res.status(410).json({ error: '此特別方案的申購期間已結束。' });
  const user = (await q(`SELECT email FROM users WHERE id=$1`, [req.auth.sub])).rows[0];
  const meta = { kind: 'plan', plan, user_id: req.auth.sub, src: paymentSrc(req) };
  if (plan === 'resident') {
    // 已有進行中的進駐訂閱就不再開第二張
    const live = (await q(`SELECT 1 FROM entitlements WHERE user_id=$1 AND plan='resident' AND ends_at>now() LIMIT 1`, [req.auth.sub])).rows[0];
    if (live) return res.status(409).json({ error: '你已有進行中的進駐方案，每月會自動扣款。' });
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription', locale: lang === 'zh' ? 'zh-TW' : lang,
      payment_method_types: ['card'],
      customer_email: user?.email || undefined,
      line_items: [{
        price_data: {
          currency: 'twd',
          product_data: checkoutProduct(plan, lang, { name: '等等空間 Stay Square 進駐方案｜三樓開放區包月（年約 12 期）', description: '每月自動扣款 NT$5,000，共 12 期；付款後立即生效，可使用共享工作區、閣樓、貓咪房、電話亭與自助吧（會議室另外租借）' }),
          unit_amount: PLAN_PRICE_TWD.resident * 100,
          recurring: { interval: 'month' },
        },
        quantity: 1,
      }],
      subscription_data: { metadata: meta, description: stayMessage(req, '三樓開放區包月，年約 12 期，每月 NT$5,000', '3F Public Area · NT$5,000 per month for 12 months', '3階開放エリア・12か月契約、月額NT$5,000') },
      success_url: appPaidUrl(req.body, 'plan_paid=1&s={CHECKOUT_SESSION_ID}'),
      cancel_url: `${brandReturnBase(req.body) || APP_BASE + '/'}?plan_canceled=1`,
      metadata: meta,
    });
    trackBooking(req, { kind: 'plan', brand: 'STAY', refId: session.id, value: PLAN_PRICE_TWD.resident });
    return res.json({ url: session.url });
  }
  const oneTimeDescription = plan === 'opening_unlimited'
    ? '開幕季特別活動：2026/12/31 前單日不限時使用；首次入場時啟用，活動結束即失效。'
    : plan === 'founding_resident_month'
      ? '創始進駐方案：一次付清 NT$3,000，付款後立即生效，效期 1 個月。'
      : plan === 'founding_resident_year'
        ? '創始進駐方案：一次付清 NT$30,000，付款後立即生效，效期 12 個月。'
        : plan === 'assigned_month'
          ? '二樓專屬區月票：一次付清 NT$20,000，付款後立即生效，效期 1 個月。含淋浴間、交誼廳（備有電視、音響等）及三樓開放區設施，整月保留 10 席中的 1 席。可轉讓，不可退費。'
          : plan.startsWith('assigned_') ? '二樓專屬區預約，含個人席、淋浴間、交誼廳及同時段的三樓開放區設施。週五、週六各自 18:00 至隔日 06:00 前首次入場適用尖峰價。全額付款，可轉讓，不可退費。'
          : plan.startsWith('day_') ? '三樓開放區單次票，首次進場啟用。可使用閣樓、貓咪房、電話亭與自助吧。' : '會員可使用等等空間公共區、電話亭與自助吧（會議室另外租借）';
  let unitAmount = PLAN_PRICE_TWD[plan] * 100;
  const metaOne = { kind: 'plan', plan, user_id: req.auth.sub, src: paymentSrc(req) };
  let reservation;
  if (ASSIGNED_PLANS.includes(plan)) {
    const entryAt = requestedStayEntry(plan, req.body?.entry_at, lang, res);
    if (!entryAt) return;
    unitAmount = assignedPrice(plan, entryAt) * 100;
    metaOne.entry_at = entryAt.toISOString();
    metaOne.peak = isPeakEntry(entryAt) ? '1' : '0';
    metaOne.fare_v = '3';
    if (plan !== 'assigned_month' && (req.body?.mattress === true || req.body?.mattress === '1')) { unitAmount += MATTRESS_TWD * 100; metaOne.mattress = '1'; metaOne.mattress_twd = String(MATTRESS_TWD); }
    if (req.body.amount != null && req.body.amount !== unitAmount / 100) return res.status(409).json({ error: stayMessage(req, '票價已更新，請重新確認。', 'The price changed. Please confirm again.', '料金が変わりました。再度ご確認ください。') });
    if (plan !== 'assigned_month') {
      const built = await stayPlanLines(plan, unitAmount / 100, { entryAt, mattress: metaOne.mattress === '1' });
      if (!built.prepaid || built.lines.reduce((sum, l) => sum + l.qty * l.price, 0) !== unitAmount / 100) {
        return res.status(503).json({ error: stayMessage(req, '票價同步中，請稍後再試。', 'Prices are updating. Please try again shortly.', '料金を更新中です。しばらくしてからお試しください。') });
      }
    }
    reservation = await stayOnline.reserve(pool, plan, entryAt);
    if (reservation.error === 'CLEANING_LIMIT') return res.status(409).json({ code: reservation.error, error: stayMessage(req, '配合二樓座位清潔，請改選其他時數或入場時間。', 'Please choose a different duration or entry time due to seat cleaning.', '清掃のため、別の利用時間または入場時刻をお選びください。') });
    if (reservation.error) return res.status(409).json({ code: reservation.error, error: stayMessage(req, '此時段的票種已售完，請改選其他時段或三樓開放區。', 'This pass is sold out for this time. Choose another time or the Public Area.', 'この時間帯のチケットは完売しました。別の時間帯か3階開放エリアをお選びください。') });
  }
  const session = await stayOnline.createCheckout(pool, stripe, {
    mode: 'payment', locale: lang === 'zh' ? 'zh-TW' : lang,
    payment_method_types: ['card'],
    customer_email: user?.email || undefined,
    line_items: [{
      price_data: {
        currency: 'twd',
        product_data: checkoutProduct(plan, lang, { name: `等等空間 Stay Square 方案｜${PLAN_LABEL[plan]}`, description: oneTimeDescription }),
        unit_amount: unitAmount,
      },
      quantity: 1,
    }],
    // 付款完成／取消都回會員 App（App 讀 ?plan_paid=1&s= 後向 /api/me/plans/verify 確認）
    success_url: appPaidUrl(req.body, 'plan_paid=1&s={CHECKOUT_SESSION_ID}'),
    cancel_url: `${brandReturnBase(req.body) || APP_BASE + '/'}?plan_canceled=1`,
    metadata: metaOne,
  }, reservation);
  trackBooking(req, { kind: 'plan', brand: 'STAY', refId: session.id, value: unitAmount / 100 });
  await openAiAdsCapi.rememberPass(q, req, session).catch(() => console.warn('[openai-ads] day pass consent unavailable'));
  res.json({ url: session.url });
}));

app.post('/api/me/plans/cancel', auth, requireDb, wrap(async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'Stripe 未設定。' });
  const canceled = await stayOnline.cancel(pool, stripe, req.auth.sub, req.body?.cancel_ref);
  if (!canceled) return res.status(409).json({ error: stayMessage(req, '無法取消，請確認付款狀態。', 'Cannot cancel. Check the payment status.', 'キャンセルできません。お支払い状況をご確認ください。') });
  res.json({ ok: true });
}));

app.post('/api/me/plans/verify', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!stripe) return res.status(503).json({ error: 'Stripe 未設定。' });
  const sessionId = String(req.body?.session_id || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return res.status(400).json({ error: 'session 不正確。' });
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.metadata?.kind !== 'plan' || session.metadata.user_id !== req.auth.sub) return res.status(404).json({ error: '找不到這筆方案付款。' });
  if (session.payment_status !== 'paid') return res.status(402).json({ error: '尚未付款。' });
  const result = await fulfillPlanCheckout(session);
  if (result.soldOut) return res.status(409).json({ error: stayMessage(req, '此時段已無法預約，已申請退款。', 'This time is no longer available. We requested a refund.', 'この時間帯は予約できなくなったため、返金を申請しました。') });
  res.json({ ok: true, already: result.already === true, plan: session.metadata.plan });
}));

/* ---- 會員 App「貴賓室」（KK 11/17）：線上購買約書旅計時方案（Stripe，同會籍帳號），付款完成即在約書旅 POS 開一張「已付款・未到」入場單；
   客人到櫃檯出示 App 會員卡，POS 掃碼入場才開始計時（POST /api/admin/orders/space/scan → /space/checkin）。不開新表：入場單＝table_sessions（space.prepaid／online／member_id）。 */
const LOUNGE_VENUE = 'REST', LOUNGE_OPEN_MAX = 3;
const loungeName = it => String(it?.zh || '').replace(/^空間使用費｜/, '');
function loungePassView(s) {
  const v = posSpace.view(s, posSpace.normalizeSettings({}, LOUNGE_VENUE)) || {};
  const plans = v.plans || [];
  return { id: s.id, table: s.table_no, status: s.status, created_at: s.created_at, item_id: plans[0]?.item_id || '', name: plans.map(p => p.zh).join('、'), minutes: v.plan_minutes || 0,
    state: s.status !== 'open' ? 'done' : v.out_at ? 'left' : v.in_at ? 'inside' : 'ready', in_at: v.in_at, due_at: v.due_at, out_at: v.out_at, seat: s.space?.seat || '', paid: v.paid_total || 0 };
}
app.get('/api/lounge/plans', requireDb, wrap(async (_req, res) => {   // 訪客也能先看貴賓室方案與價格
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ plans: posSpace.onlinePlans(tableOrders.MenuLib.parseMenuDoc(await contentValue('menu')).items, LOUNGE_VENUE).map(it => ({ id: it.id, cat: it.cat, zh: it.zh, en: it.en || '', ja: it.ja || '', price: it.price, minutes: it.space_minutes })) });
}));
app.get('/api/me/lounge', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  const rows = (await q(`SELECT id,table_no,status,items,space,created_at FROM table_sessions WHERE venue=$1 AND space->>'member_id'=$2 AND (status='open' OR updated_at>now()-interval '3 day') ORDER BY created_at DESC LIMIT 10`, [LOUNGE_VENUE, req.auth.sub])).rows;
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, passes: rows.map(loungePassView), plans: posSpace.onlinePlans(tableOrders.MenuLib.parseMenuDoc(await contentValue('menu')).items, LOUNGE_VENUE).map(it => ({ id: it.id, cat: it.cat, zh: it.zh, en: it.en || '', ja: it.ja || '', price: it.price, minutes: it.space_minutes })), stripe: !!stripe });
}));
app.post('/api/me/lounge/checkout', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!stripe) return res.status(503).json({ error: '線上購買尚未開通，請到約書旅櫃檯購買。' });
  const it = posSpace.onlinePlans(tableOrders.MenuLib.parseMenuDoc(await contentValue('menu')).items, LOUNGE_VENUE).find(x => x.id === String(req.body?.item_id || ''));
  if (!it || tableOrders.MenuLib.soldOutToday(it)) return res.status(400).json({ error: '這個方案目前無法線上購買。' });
  const open = Number((await q(`SELECT COUNT(*)::int AS n FROM table_sessions WHERE status='open' AND venue=$1 AND space->>'member_id'=$2 AND space->>'in_at' IS NULL`, [LOUNGE_VENUE, req.auth.sub])).rows[0].n);
  if (open >= LOUNGE_OPEN_MAX) return res.status(409).json({ error: `已有 ${open} 張還沒使用的貴賓室方案，請先使用後再購買。` });
  const user = (await q(`SELECT email FROM users WHERE id=$1`, [req.auth.sub])).rows[0];
  const session = await stripe.checkout.sessions.create({
    mode: 'payment', payment_method_types: ['card'], customer_email: user?.email || undefined,
    line_items: [{ price_data: { currency: 'twd', product_data: { name: `約書旅 Rest Book｜${loungeName(it)}`, description: '到約書旅櫃檯出示會員 App 會員卡，掃碼入場後開始計時；超時費用離場時現場結算。' }, unit_amount: it.price * 100 }, quantity: 1 }],
    success_url: appPaidUrl(req.body, 'lounge_paid=1&s={CHECKOUT_SESSION_ID}'),
    cancel_url: `${brandReturnBase(req.body) || APP_BASE + '/'}?lounge_canceled=1`,
    expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    metadata: { kind: 'lounge', item_id: it.id, price: String(it.price), user_id: req.auth.sub },
  });
  trackBooking(req, { kind: 'lounge', brand: 'REST', refId: session.id, value: it.price });
  res.json({ url: session.url });
}));
app.post('/api/me/lounge/verify', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!stripe) return res.status(503).json({ error: 'Stripe 未設定。' });
  const sessionId = String(req.body?.session_id || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return res.status(400).json({ error: 'session 不正確。' });
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.metadata?.kind !== 'lounge' || session.metadata.user_id !== req.auth.sub) return res.status(404).json({ error: '找不到這筆付款。' });
  if (session.payment_status !== 'paid') return res.status(402).json({ error: '尚未付款。' });
  const out = await fulfillLoungeCheckout(session);
  if (out.mismatch) return res.status(409).json({ error: '已收款但方案已變動，店員會協助退款。' });
  res.json({ ok: true, already: out.already === true, table: out.table || '' });
}));
/* webhook 與 App 回跳共用、冪等（payer->>'stripe_session' 唯一索引）：開「已付款・未到」入場單＋已付訂單（Stripe）＋會員累點，LINE 通知員工 */
async function fulfillLoungeCheckout(session) {
  const meta = session && session.metadata;
  if (!meta || meta.kind !== 'lounge' || session.payment_status !== 'paid' || !meta.user_id) return { ignored: true };
  trackPaid('lounge', session.id, Math.round(Number(session.amount_total) / 100), session.customer_details?.email || session.customer_email);
  const amountPaid = Math.round(Number(session.amount_total) / 100), intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null;
  const client = await pool.connect();
  let out;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['space:' + LOUNGE_VENUE]);
    const dup = (await client.query("SELECT id,table_no FROM table_orders WHERE payer->>'stripe_session'=$1", [session.id])).rows[0];
    if (dup) { await client.query('COMMIT'); return { already: true, order_id: dup.id, table: dup.table_no }; }
    const menuAll = tableOrders.menuIndex(await contentValue('menu'), LOUNGE_VENUE, { posOnly: true });
    let items = [];
    try { items = tableOrders.posAddLine([], menuAll, { item_id: meta.item_id, qty: 1, device_name: '會員 App' }); } catch (e) { items = []; }
    const line = items[0], open = (await client.query("SELECT table_no FROM table_sessions WHERE status='open'")).rows;
    const table = posSpace.nextEntryNo(new Set(open.map(r => r.table_no)));
    if (!line || line.space_role !== 'plan' || session.currency !== 'twd' || line.price !== amountPaid || String(amountPaid) !== String(meta.price) || !table) {
      await client.query('ROLLBACK');
      console.error(`[lounge-stripe] 已收款但無法入帳：session=${session.id} pi=${intent} item=${meta.item_id} amount=${amountPaid}`);
      lineService.notifyStaff(`⚠️ 貴賓室線上購買 Stripe 已收款 NT$${amountPaid}，但方案已下架／改價或入場單號已滿，未開入場單。請到 Stripe 後台退款（${intent || session.id}）`);
      return { mismatch: true };
    }
    const user = (await client.query('SELECT id,name,phone,phone_e164 FROM users WHERE id=$1', [meta.user_id])).rows[0];
    const orderId = uid('to_'), sid = uid('ts_');
    const payer = { method: 'stripe', name: user?.name || '', stripe_session: session.id, payment_intent: intent, online: true, member_id: meta.user_id, member_phone: user?.phone_e164 || user?.phone || '' };
    const orderLines = items.map(l => ({ ...l, order_id: orderId }));
    let yanOut = { earned: 0 };
    if (user) { try { yanOut = await applyYanForCheckout(client, { user, orderId, amount: amountPaid, brand: LOUNGE_VENUE }); payer.yan_earned = yanOut.earned; } catch (e) { console.warn('[lounge-stripe] 累點失敗', e.message); } }
    const space = { seat: '', headcount: 1, in_at: null, out_at: null, prepaid: true, online: true, member_id: meta.user_id, member_name: user?.name || '' };
    await client.query('INSERT INTO table_sessions(id,table_no,party_votes,venue,items,space,user_id) VALUES($1,$2,$3,$4,$5,$6,$7)', [sid, table, JSON.stringify(tableOrders.partySetByPos({}, 1)), LOUNGE_VENUE, JSON.stringify(orderLines), JSON.stringify(space), meta.user_id]);
    await client.query(`INSERT INTO table_orders(id,session_id,table_no,items,amount,payer,status,done_at,user_id) VALUES($1,$2,$3,$4,$5,$6,'done',now(),$7)`, [orderId, sid, table, JSON.stringify(orderLines), amountPaid, JSON.stringify(payer), meta.user_id]);
    await client.query('COMMIT');
    issueOnlineInvoiceLater(orderId);
    out = { ok: true, order_id: orderId, table, id: sid };
    lineService.notifyStaff(`💳 貴賓室線上購買 ${table}：${user?.name || '會員'}｜${loungeName(line)} NT$${amountPaid}（Stripe）\n約書旅 POS 入場管理看得到「線上已付」，客人到場掃 App 會員卡入場就開始計時`);
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); if (e.code === '23505') return { already: true }; throw e; } finally { client.release(); }
  return out;
}

/* 等等空間包場佔用（KK 11/29）：已通過、已付款、免費待審，或 30 分鐘內剛送出待付款的分區申請，
 * 以及管理員直接建立、地點在 3F 的未取消活動（視為整層）。回傳 [{starts_at, ends_at, parts}]，不含申請人資料。 */
async function stayBusy(db, from, to) {
  const apps = (await db.query(
    `SELECT id,user_id,status,deposit_paid_at,title,community_name,contact_name,zone,starts_at,ends_at FROM event_applications
     WHERE zone = ANY($3) AND status<>'rejected' AND starts_at < $2 AND ends_at > $1
       AND (status='approved' OR deposit_paid_at IS NOT NULL OR deposit_twd=0 OR created_at > now() - interval '30 minutes')
       AND NOT EXISTS (SELECT 1 FROM events e WHERE e.id=event_id AND e.status='已取消')`,
    [from, to, Object.keys(venueFees.STAY_ZONES)])).rows;
  const evs = (await db.query(
    `SELECT title,location,starts_at,ends_at FROM events e WHERE e.status NOT IN ('已取消','草稿') AND e.starts_at < $2 AND COALESCE(e.ends_at, e.starts_at + interval '2 hours') > $1
       AND NOT EXISTS (SELECT 1 FROM event_applications a WHERE a.event_id=e.id)`, [from, to])).rows;
  return apps.map(a => ({ starts_at: a.starts_at, ends_at: a.ends_at, parts: venueFees.STAY_PARTS[a.zone], zone: a.zone, app: a }))
    .concat(evs.filter(e => venuesOfLocation(e.location).includes('3F')).map(e => ({ starts_at: e.starts_at, ends_at: e.ends_at || new Date(+new Date(e.starts_at) + 7200e3), parts: venueFees.STAY_PARTS.ALL, zone: 'ALL', ev: e })));
}
// 公開：等等空間某日（08:00 起至隔日 08:00）各區已佔用時段，前台查空檔用；business_day＝台灣上班日（平日白天只開單區與 A+B）
/* 行事曆顯示誰預約（KK 11/29）：公開只給「已預約／保留中」；本人看到自己的活動名稱；管理員看到團體、聯絡人、狀態。 */
app.get('/api/stay/availability', optionalAuth, requireDb, wrap(async (req, res) => {
  const date = String(req.query.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00+08:00'))) return res.status(400).json({ error: '請選擇日期。' });
  const days = Math.min(14, Math.max(1, Number.parseInt(req.query.days, 10) || 1));  // 行事曆一次取一週（最多 14 天）
  const from = new Date(Date.parse(date + 'T08:00:00+08:00')), to = new Date(+from + days * 24 * 3600e3);
  const business_days = {};
  for (let i = 0; i < days; i++) { const d = new Date(Date.parse(date + 'T00:00:00Z') + i * 864e5).toISOString().slice(0, 10); business_days[d] = venueFees.isTaiwanBusinessDay(d); }
  res.set('Cache-Control', 'no-store');
  const admin = req.auth?.role === 'admin', me = req.auth?.sub || null;
  const busy = (await stayBusy(pool, from, to)).map(b => {
    const a = b.app, out = { starts_at: new Date(b.starts_at).toISOString(), ends_at: new Date(b.ends_at).toISOString(), parts: b.parts, zone: b.zone,
      state: a ? (a.status === 'approved' ? 'confirmed' : a.deposit_paid_at ? 'paid' : 'held') : 'event' };
    if (a && me && a.user_id === me) { out.mine = true; out.label = a.title; }
    if (admin) { out.label = a ? a.title : b.ev.title; if (a) { out.who = a.community_name || a.contact_name; out.id = a.id; } }
    return out;
  });
  res.json({ date, days, business_day: venueFees.isTaiwanBusinessDay(date), business_days, busy });
}));

// 公開：未來 90 天已排定的場地時段（僅時段與樓層，不含申請人資料）與公開活動
/* 館內公告（KK 12/19）：包場／活動占用 → App 首頁公告與推播。來源同 POS 訂位分頁的包場列表，不含聯絡資料。 */
const venueNotices = require('./lib/venue-notices');
const venuePushMembers = venueNotices.testMemberIds(process.env.VENUE_NOTICE_TEST_USER_IDS);
async function venueNoticeRows(days = 8) {
  const apps = (await q(`SELECT a.id,a.venue,a.zone,a.visibility,a.status,a.title,a.starts_at,a.ends_at,a.deposit_twd,a.deposit_paid_at,a.event_id,e.slug AS event_slug
    FROM event_applications a LEFT JOIN events e ON e.id=a.event_id AND e.status NOT IN ('草稿','已取消')
    WHERE a.status<>'rejected' AND a.ends_at>now() AND a.starts_at<now()+($1::int*interval '1 day')`, [days])).rows;
  const events = (await q(`SELECT id,slug,title,location,starts_at,ends_at,capacity,status,visibility,registration_mode FROM events
    WHERE status NOT IN ('草稿','已取消') AND starts_at IS NOT NULL AND COALESCE(ends_at,starts_at+interval '6 hours')>now() AND starts_at<now()+($1::int*interval '1 day')`, [days])).rows;
  return { apps, events };
}
app.get('/api/venue/notices', requireDb, wrap(async (req, res) => {
  const { apps, events } = await venueNoticeRows();
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ notices: venueNotices.buildNotices(apps, events, { lang: String(req.query.lang || 'zh') }) });
}));
app.get('/api/me/venue-notices', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (!venuePushMembers.includes(req.auth.sub)) return res.json({ eligible: false, enabled: false, push_subscribed: false });
  const pref = (await q('SELECT enabled FROM venue_notice_prefs WHERE user_id=$1', [req.auth.sub])).rows[0];
  const subs = Number((await q('SELECT count(*)::int AS n FROM event_push_subscriptions WHERE user_id=$1', [req.auth.sub])).rows[0].n);
  const push = eventChannels.pushConfig();
  res.json({ eligible: true, enabled: !!pref?.enabled, push_subscribed: subs > 0, vapid_public_key: push?.publicKey || null });
}));
app.post('/api/me/venue-notices', auth, requireDb, wrap(async (req, res) => {
  if (!req.auth.sub) return res.status(403).json({ error: '請以會員身分登入。' });
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: '請指定是否接收館內公告。' });
  if (req.body.enabled && !venuePushMembers.includes(req.auth.sub)) return res.status(403).json({ error: '館內推播目前僅供測試會員。' });
  const lang = venueNotices.LANGS.includes(req.body.lang) ? req.body.lang : 'zh';
  await q(`INSERT INTO venue_notice_prefs(user_id,enabled,lang) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET enabled=$2,lang=$3,updated_at=now()`, [req.auth.sub, req.body.enabled, lang]);
  res.json({ ok: true, enabled: req.body.enabled });
}));
/* 排程 venue-notice-push（每 10 分鐘）：當天 08–22 時推今天、20–22 時預告明天；每則公告每階段只推一次。
   只推給在 App 明確開啟館內公告的會員（venue_notice_prefs.enabled）；官網活動頁的推播訂閱只同意收自己報名的活動通知，不併入。 */
async function pushVenueNotices(now = new Date()) {
  if (!venuePushMembers.length) return { skipped: 'no-test-members' };
  const push = eventChannels.pushConfig();
  if (!push) return { skipped: 'no-vapid' };
  const { apps, events } = await venueNoticeRows(3);
  const stages = venueNotices.pushStages(venueNotices.buildNotices(apps, events, { now, days: 3 }), now);
  let sent = 0, failed = 0, notices = 0;
  for (const st of stages) {
    const fresh = [];
    for (const n of st.items) {
      const r = await q('INSERT INTO venue_notice_pushes(notice_id,stage,date) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING notice_id', [n.id, st.stage, st.date]);
      if (r.rows.length) fresh.push(n.id);
    }
    if (!fresh.length) continue;
    notices += fresh.length;
    const subs = (await q(`SELECT s.endpoint,s.subscription,COALESCE(p.lang,'zh') AS lang FROM event_push_subscriptions s JOIN venue_notice_prefs p ON p.user_id=s.user_id AND p.enabled WHERE s.user_id = ANY($1::text[])`, [venuePushMembers])).rows;
    const byLang = {};
    for (const l of venueNotices.LANGS) {
      const items = venueNotices.buildNotices(apps, events, { now, days: 3, lang: l }).filter(n => fresh.includes(n.id) && n.date === st.date);
      byLang[l] = venueNotices.pushMessage(st.stage, st.date, items, l);
    }
    let count = 0;
    for (const s of subs) {
      try { await eventChannels.sendPush(push, s.subscription, byLang[s.lang] || byLang.zh); sent++; count++; }
      catch (e) { failed++; if ([404, 410].includes(e.statusCode)) await q('DELETE FROM event_push_subscriptions WHERE endpoint=$1', [s.endpoint]).catch(() => {}); }
    }
    await q('UPDATE venue_notice_pushes SET sent=$4 WHERE notice_id=ANY($1::text[]) AND stage=$2 AND date=$3', [fresh, st.stage, st.date, count]);
  }
  return { notices, sent, failed };
}
app.get('/api/venue/schedule', requireDb, wrap(async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  const bookings = (await q(
    `SELECT venue,kind,starts_at,ends_at FROM event_applications
     WHERE status='approved' AND NOT EXISTS(SELECT 1 FROM events e WHERE e.id=event_id AND e.status IN ('預告','報名中')) AND ends_at > now() - interval '1 day' AND starts_at < now() + interval '90 days'
     ORDER BY starts_at`)).rows;
  const events = (await q(
    `SELECT CASE WHEN registration_mode='closed' THEN '包場活動' ELSE title END AS title,slug,location,starts_at,ends_at,
       (SELECT a.venue FROM event_applications a WHERE a.event_id=events.id LIMIT 1) AS venue FROM events
     WHERE status IN ('預告','報名中') AND (visibility='public' OR registration_mode='closed') AND starts_at IS NOT NULL
       AND starts_at > now() - interval '1 day' AND starts_at < now() + interval '90 days'
     ORDER BY starts_at`)).rows;
  // 每場活動佔用的空間：場地申請轉成的活動用申請的空間，其餘由地點文字推斷
  for (const e of events) { e.venues = e.venue ? [e.venue] : venuesOfLocation(e.location); delete e.venue; }
  res.json({ bookings, events });
}));

/* POS 紀錄分頁：依營業日（預設今天）列出現場操作；子帳號／現場人員只看自己品牌。q 搜尋人員、動作、細節
   只有店長能看：每次查詢都要帶店長的 4 位數識別碼（header X-Manager-Pin，不放網址免得進存取紀錄）；
   職稱含「店長」且在職即可（不限店別：任一店的店長在哪台平板都能看；顯示範圍仍依平板目前店別）。錯碼一律 403（不洩漏是否有這組碼），防猜碼限流 */
const isManagerRole = role => String(role || '').includes('店長');
app.get('/api/admin/pos-logs', rateLimit({ max: 30 }), auth, adminOnly, requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.auth.agent) {
    const pin = String(req.get('x-manager-pin') || '').trim();
    if (!req.auth.linked_staff && !/^\d{4}$/.test(pin)) return res.status(403).json({ error: '請輸入店長識別碼。', need_manager_pin: true });
    const mgr = req.auth.linked_staff || await staffByPin(pin, pinVenue(req, req.query.venue));
    if (!mgr || !isManagerRole(mgr.role))
      return res.status(403).json({ error: '識別碼不正確或不是店長。', need_manager_pin: true });
  }
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day || '')) ? String(req.query.day) : tableOrders.MenuLib.businessDay();
  const venues = tableOrders.visibleVenues(req.auth.brands, String(req.query.venue || ''));
  const kw = String(req.query.q || '').trim().slice(0, 60);
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 500));
  // 營業日 = 台北時間 03:00 起算 24 小時（凌晨 3 點前算前一天）
  const rows = (await q(`SELECT id,created_at,venue,actor,operator_id,operator_name,action,detail FROM pos_logs
    WHERE created_at >= ($1::date + time '03:00') AT TIME ZONE 'Asia/Taipei' AND created_at < ($1::date + interval '1 day' + time '03:00') AT TIME ZONE 'Asia/Taipei'
    AND ($2::text[] IS NULL OR venue = ANY($2) OR venue = '')
    AND ($3 = '' OR operator_name ILIKE '%'||$3||'%' OR actor ILIKE '%'||$3||'%' OR action ILIKE '%'||$3||'%' OR detail ILIKE '%'||$3||'%')
    ORDER BY created_at DESC LIMIT $4`, [day, venues, kw, limit])).rows;
  res.json({ day, logs: req.auth.linked_staff ? rows.filter(row => row.venue === req.auth.mcp) : rows });
}));

app.get('/api/admin/logs', auth, adminOnly, requireDb, wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
  const logs = (await q(`SELECT id,actor,method,path,summary,status,created_at FROM admin_logs ORDER BY created_at DESC LIMIT $1`, [limit])).rows;
  res.json({ logs });
}));

/* ---- 前端靜態檔（官網掛 /、fellow 一頁式掛 /fellow；伺服器源碼不外露） ---- */
const PUB = path.join(__dirname, 'public');
// 各計畫一頁式：fellow／startup × 中/en/ja。
// 精確路由先於 static，讓無斜線路徑（/partner、/en/startup…）直接回 200 不轉址；
// 資產（styles/app/kk）皆共用 /fellow/*，各語系計畫頁以絕對路徑引用。
// HTML 經 layout 組裝 header／footer（SEO／GEO：回應已含完整 markup）。
// 活動場地已併入活動頁：舊 /partner 三語 301 至 /events#venue
for (const pre of ['', '/en', '/ja']) app.get(pre + '/partner', (req, res) => res.redirect(301, pre + '/events#venue'));
// 創始會員頁已下架：舊網址轉回對應語系首頁（促銷改在會員 App）
for (const pre of ['', '/en', '/ja']) app.get(pre + '/fellow', (req, res) => res.redirect(301, pre + '/'));
// 開發者文件（KK 12/30）：public/developers/index.html（中）＋ en/developers/index.html，由 tools/build-dev-docs.mjs 產生
for (const pre of ['', 'en']) {
  const parts = pre ? [pre, 'developers'] : ['developers'];
  app.get('/' + parts.join('/'), (req, res) => sendPage(res, path.join(PUB, ...parts, 'index.html'), req.path));
}
app.get('/ja/developers', (req, res) => res.redirect(302, '/en/developers'));
const PROGRAMS = ['startup'];
for (const prog of PROGRAMS) {
  for (const pre of ['', 'en', 'ja']) {
    const parts = pre ? [pre, prog] : [prog];
    const route = '/' + parts.join('/');
    const file = path.join(PUB, ...parts, 'index.html');
    app.get(route, (req, res) => sendPage(res, file, req.path));
  }
}
// CIS 品牌識別頁（中/en/ja）；無斜線路徑直接 200
// 有獨立網站的子品牌，CIS 在 <子品牌網站>/cis；官網上的同一頁永久轉過去（約書旅沒有子網域，留在 /cis/brands/rest-book/）
for (const [host, slug] of Object.entries(BRAND_HOSTS)) {
  for (const pre of ['', '/en', '/ja']) {
    const base = `${pre}/cis/brands/${slug}`;
    app.get([base, base + '/', base + '/index.html'], (req, res) => res.redirect(301, `https://${host}${pre}/cis`));
  }
}
for (const pre of ['', 'en', 'ja']) {
  const parts = pre ? [pre, 'cis'] : ['cis'];
  const route = '/' + parts.join('/');
  const file = path.join(PUB, ...parts, 'index.html');
  app.get(route, (req, res) => sendPage(res, file, req.path));
}
// 活動列表與詳情共用單一前端；詳情由 API 依 slug 讀取。私人連結不會出現在列表。
const EVENTS_PAGE = path.join(PUB, 'events.html');
// 場地申請表已併入活動頁；舊網址（含通知信裡的連結）永久轉址
app.get(['/event-application', '/en/event-application', '/ja/event-application'], (req, res) =>
  res.redirect(301, req.path.replace(/\/event-application$/, '/events') + '?apply=1' + (req.query.kind === 'business' ? '&kind=business' : '') + '#ev-apply'));
async function featuredRow() {
  if (!dbReady) return null;
  return (await q(`SELECT ${SEL_EVENT} FROM events e WHERE e.id=$1`, [FEATURED_ID])).rows[0] || null;
}
app.get(['/halloween-2026','/en/halloween-2026','/ja/halloween-2026'], wrap(async (req,res) => {
  res.set('Cache-Control','no-store');
  if (!dbReady) return res.status(503).send('活動暫時無法載入 / Event temporarily unavailable / ただいま準備中');
  const event = await featuredRow();
  if (!event || event.status === '草稿') return res.status(404).send('活動尚未公開 / Event not published / 公開前のイベントです');
  if(event.visibility !== 'public') res.set('X-Robots-Tag','noindex');
  const pre = /^\/(en|ja)(?:\/|$)/.exec(req.path)?.[1];
  sendPage(res,path.join(PUB,pre || '', 'halloween-2026.html'),req.path,html => eventPage(html,event,req.path));
}));
app.get(['/halloween-2026.html','/en/halloween-2026.html','/ja/halloween-2026.html'], (req,res) => res.redirect(301,req.path.replace(/\.html$/,'')));
// 跨年活動短網址：保留 canonical URL，避免 /rewind 與正式頁產生重複索引。
app.get(['/rewind','/rewind/'], (_req,res) => res.redirect(301,'/rewind-nye-2026/'));
// 公開內容快照（首頁公告／活動／消息、空間文案、菜單）：與 /api/public 同查詢，記憶體快取 60 秒，
// 讓首頁與空間頁在伺服器端渲染完成（SEO／GEO 可讀、不再每次到訪抓 ~100 KB JSON）。DB 未就緒回 null → 頁面維持靜態版（區塊隱藏、菜單顯示準備中）。
const SNAPSHOT_TTL_MS = 60_000;
let snapshotCache = { at: 0, value: null, pending: null };
async function loadPublicSnapshot() {
  await autoEndEvents.maybe();
  const updates = numify((await q(`SELECT ${SEL_UPD} FROM updates ORDER BY published_at DESC`)).rows);
  const events = (await q(`SELECT ${SEL_EVENT},e.created_at FROM events e WHERE status IN ('預告','報名中') AND visibility='public' ORDER BY starts_at ASC NULLS LAST`)).rows;
  const content = await readContent();
  const partners = (await loadPartners(true)).map(partnersLib.publicPartner);
  return { updates, events, content, partners };
}
async function publicSnapshot() {
  if (!pool || !dbReady) return null;
  const now = Date.now();
  if (snapshotCache.value && now - snapshotCache.at < SNAPSHOT_TTL_MS) return snapshotCache.value;
  if (!snapshotCache.pending) snapshotCache.pending = loadPublicSnapshot()
    .then(value => { snapshotCache = { at: Date.now(), value, pending: null }; return value; })
    .catch(e => { console.error('[public-snapshot]', e.message); snapshotCache.pending = null; return snapshotCache.value; });
  return snapshotCache.pending;
}
// 匿名公開頁可被瀏覽器／代理短暫快取；帶 utm_source 的請求會種 cookie，維持 no-store
function publicPageCache(req, res) {
  res.set('Cache-Control', (req.query.utm_source || res.locals.aiEntry) ? 'no-store' : 'public, max-age=60, stale-while-revalidate=600');
}
const langOfPath = p => /^\/(en|ja)(?:\/|$)/.exec(p)?.[1] || 'zh';
app.get(['/', '/en', '/ja', '/en/', '/ja/', '/events', '/en/events', '/ja/events'], wrap(async (req,res) => {
  const [event, snapshot] = await Promise.all([featuredRow(), publicSnapshot()]);
  const pre = /^\/(en|ja)(?:\/|$)/.exec(req.path)?.[1];
  const isEvents = /\/events\/?$/.test(req.path); // /events/（結尾斜線）也是活動頁，不可落到首頁
  const file = isEvents ? EVENTS_PAGE : path.join(PUB,pre || '', 'index.html');
  publicPageCache(req, res);
  sendPage(res,file,req.path,html => {
    html = featuredEvent(html,event,req.path);
    return isEvents ? html : publicRender.renderHome(html, snapshot, langOfPath(req.path))
      .replace('</body>', () => '<script>' + bookingAttr.MAP_CLICK_JS + '</script></body>');
  });
}));
// 空間與子品牌頁：空間文案、CMS 圖片、菜單皆伺服器端渲染（at-cafe／3am 另附餐廳菜單 JSON-LD）
for (const page of ['space', 'at-cafe', '3am', 'stay-square']) {
  app.get(['/' + page, '/en/' + page, '/ja/' + page], wrap(async (req, res) => {
    const snapshot = await publicSnapshot();
    const pre = /^\/(en|ja)(?:\/|$)/.exec(req.path)?.[1];
    publicPageCache(req, res);
    sendPage(res, path.join(PUB, pre || '', page + '.html'), req.path, html => publicRender.renderSpace(html, snapshot, langOfPath(req.path), page));
  }));
}
// 動態 sitemap：靜態清單 + 公開活動頁（三語）；DB 未就緒時只回靜態內容
app.get('/sitemap.xml', wrap(async (req, res) => {
  const snapshot = await publicSnapshot();
  res.set({ 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
  res.send(publicRender.buildSitemap(fs.readFileSync(path.join(PUB, 'sitemap.xml'), 'utf8'), snapshot ? snapshot.events : []));
}));
app.get(['/embed/events/:slug','/en/embed/events/:slug','/ja/embed/events/:slug'],requireDb,wrap(async(req,res)=>{
 const event=(await q(`SELECT e.slug,e.embed_origins FROM events e WHERE (e.slug=$1 OR (e.id=(SELECT event_id FROM event_slug_redirects WHERE old_slug=$1) AND NOT EXISTS(SELECT 1 FROM events current WHERE current.slug=$1))) AND e.status<>'草稿' ORDER BY (e.slug=$1) DESC LIMIT 1`,[req.params.slug])).rows[0];
 if(event&&event.slug!==req.params.slug){const lang=/^\/(en|ja)\//.exec(req.path)?.[1],query=req.originalUrl.includes('?')?req.originalUrl.slice(req.originalUrl.indexOf('?')):'';return res.redirect(302,(lang?'/'+lang:'')+'/embed/events/'+encodeURIComponent(event.slug)+query);}
 if(!event||!event.embed_origins?.length)return res.status(404).send('此活動尚未開放嵌入 / Event embedding is not enabled / 埋め込みは無効です');
 const origins=embedOrigins(event.embed_origins,/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(SITE_BASE));
 res.removeHeader('X-Frame-Options');res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex','Content-Security-Policy':"object-src 'none'; base-uri 'self'; frame-ancestors 'self' "+origins.join(' ')+"; form-action 'self' https://checkout.stripe.com"});
 sendPage(res,EVENTS_PAGE,req.path,html=>html.replace('<body','<body data-event-embed="true"').replace('</head>','<style>body[data-event-embed] #nav,body[data-event-embed] footer,body[data-event-embed] .ev-back{display:none!important}body[data-event-embed] main{padding-top:24px!important}body[data-event-embed] .ev-detail{gap:24px}</style></head>'));
}));
// 報名結果頁：每種結果一個獨立網址（registered／pending_approval／waitlisted／failed／paid／canceled），方便用頁面路徑追蹤轉換
const EVENT_RESULT_PAGE = path.join(PUB, 'event-result.html'), EVENT_RESULT_STATUSES = ['registered', 'pending_approval', 'waitlisted', 'failed', 'paid', 'canceled'];
// 舊結果頁（官網 /events/result/:status）：報名已搬到 App，302 到 App 活動頁並保留查詢字串（event= 轉成 /e/<slug>、其餘原樣），未帶活動則到 App 首頁
app.get(['/events/result/:status', '/en/events/result/:status', '/ja/events/result/:status'], (req, res, next) => {
  if (!EVENT_RESULT_STATUSES.includes(req.params.status)) return next();
  res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' });
  res.redirect(302, legacyEventResultUrl(req.params.status, req.query, /^\/(en|ja)\//.exec(req.path)?.[1]));
});
function legacyEventResultUrl(status, query, lang) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query || {})) if (k !== 'event' && k !== 'result' && typeof v === 'string') params.set(k, v);
  if (lang && !params.has('lang')) params.set('lang', lang);
  const slug = typeof query?.event === 'string' ? query.event : '';
  if (!slug) return APP_BASE + '/' + (params.toString() ? '?' + params : '');
  const qs = 'result=' + encodeURIComponent(status) + (params.toString() ? '&' + params : '');
  return APP_BASE + '/e/' + encodeURIComponent(slug) + '?' + qs;
}
// 會員 App 活動報名頁 /e/<slug>：回 m.html 由前端（m-event.js）渲染；?embed=1 時依活動嵌入來源放行 iframe（與 /embed/events/:slug 共用 embed_origins 清單）
// 官網正式網域上的 /e/ 一律轉到 App；本機開發（http）同源提供，方便測試
// 主辦後台 /host、/host/<eventId>：官網正式網域轉到 App；本機開發（http）同源提供 m.html（App 網域已由上方 middleware 處理）
app.get(['/host', '/host/:eventId'], (req, res) => {
  if (SITE_BASE.startsWith('https://') && String(req.hostname || '').toLowerCase() === SITE_HOST) return res.redirect(302, APP_BASE + req.originalUrl);
  res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-cache' });
  res.sendFile(path.join(PUB, 'm.html'));
});
app.get('/e/:slug', wrap(async (req, res) => {
  if (!isAppHost(req) && SITE_BASE.startsWith('https://') && String(req.hostname || '').toLowerCase() === SITE_HOST) return res.redirect(302, APP_BASE + req.originalUrl);
  res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-cache' });
  if (req.query.embed === '1') {
    let origins = [];
    if (dbReady) {
      const ev = (await q(`SELECT e.embed_origins FROM events e WHERE (e.slug=$1 OR e.id=(SELECT event_id FROM event_slug_redirects WHERE old_slug=$1)) AND e.status<>'草稿' ORDER BY (e.slug=$1) DESC LIMIT 1`, [req.params.slug]).catch(() => ({ rows: [] }))).rows[0];
      try { origins = ev?.embed_origins?.length ? embedOrigins(ev.embed_origins, /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(SITE_BASE)) : []; } catch { origins = []; }
    }
    if (origins.length) {
      res.removeHeader('X-Frame-Options');
      res.set('Content-Security-Policy', "object-src 'none'; base-uri 'self'; frame-ancestors 'self' " + origins.join(' ') + "; form-action 'self' https://checkout.stripe.com");
    }
  }
  res.sendFile(path.join(PUB, 'm.html'));
}));
// 官網只當入口：活動詳情頁（正式網域）對真人直接 302 到 App 活動頁 /e/<slug>，免得要在官網再點一次「前往報名」。
// 例外：爬蟲與社群連結預覽（保留官網 SEO 與 og 預覽）、需要錢包簽章的活動（App 尚未支援，報名表留官網）、本機開發（http）。
const PREVIEW_BOT_RE = /bot|crawl|spider|slurp|facebookexternalhit|facebookcatalog|embedly|preview|whatsapp|telegram|skype|discord|pinterest|vkshare|quora|outbrain|lighthouse|inspectiontool|headless/i;
const eventNeedsWallet = e => { const w = e?.registration_settings?.wallet_collection || {}; return !!(w.ethereum || w.solana || (e?.tickets || []).some(t => t && t.active && t.token_gate?.enabled)); };
function shouldSendToApp(req, event) {
  if (!SITE_BASE.startsWith('https://') || String(req.hostname || '').toLowerCase() !== SITE_HOST) return false;
  if (PREVIEW_BOT_RE.test(String(req.get('user-agent') || ''))) return false;
  return !eventNeedsWallet(event);
}
app.get(['/events/:slug', '/en/events/:slug', '/ja/events/:slug'], async (req, res) => {
  let event = null;
  if (dbReady) {
    await autoEndEvents.maybe();
    try {
      event = (await q(
        `SELECT ${SEL_EVENT},e.created_at FROM events e WHERE (e.slug=$1 OR (e.id=(SELECT event_id FROM event_slug_redirects WHERE old_slug=$1) AND NOT EXISTS(SELECT 1 FROM events current WHERE current.slug=$1))) AND e.status<>'草稿' ORDER BY (e.slug=$1) DESC LIMIT 1`,
        [req.params.slug]
      )).rows[0] || null;
    } catch (error) {
      console.warn('[event-meta] 無法讀取活動公開狀態：', error?.message || 'unknown error');
    }
  }
  if(event&&event.slug!==req.params.slug){const lang=/^\/(en|ja)\//.exec(req.path)?.[1],query=req.originalUrl.includes('?')?req.originalUrl.slice(req.originalUrl.indexOf('?')):'';return res.redirect(302,(lang?'/'+lang:'')+'/events/'+encodeURIComponent(event.slug)+query);}
  if (event && shouldSendToApp(req, event)) {
    const lang = /^\/(en|ja)\//.exec(req.path)?.[1], extra = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query || {})) if (typeof v === 'string' && k !== 'lang') extra.set(k, v.slice(0, 256));
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    return res.redirect(302, appEventUrl(event.slug, lang, extra.toString()));
  }
  if (!event || event.visibility !== 'public') res.set('X-Robots-Tag', 'noindex');
  sendPage(res, EVENTS_PAGE, req.path, event ? html => composeEventMeta(html, publicEvent(event, req.path.split('/')[1]), req.path) : null);
});
app.get('/', (req, res) => sendPage(res, path.join(PUB, 'index.html'), '/'));

/* ---- 桌邊 QR 點餐（不登入）：t=桌號&k=簽章 → 共桌購物車 → TapPay 結帳 → 出餐推播 ---- */
const ORDER_ID_RE=/^[a-z0-9_]{6,32}$/;
async function loadSession(id){
  if(!ORDER_ID_RE.test(String(id||'')))return null;
  const s=(await q('SELECT * FROM table_sessions WHERE id=$1',[id])).rows[0];if(!s)return null;
  s.orders=(await q('SELECT id,items,amount,status,paid_at,ready_at,done_at FROM table_orders WHERE session_id=$1 ORDER BY paid_at',[id])).rows;return s;
}
// 不外露各行的 guest 識別碼（否則同桌可互刪）；帶 ?g= 或 body.guest 時只標記 mine
const publicSession=(s,guest)=>{const mine=guest?tableOrders.prunePayRequests(s.pay_requests,s.items).find(r=>r.guest===guest):null;return {id:s.id,table:s.table_no,venue:s.venue||null,status:s.status,items:s.items.map(({guest:g,...l})=>({...l,mine:!!guest&&g===guest})),orders:s.orders.map(o=>({id:o.id,amount:o.amount,status:o.status,paid_at:o.paid_at,ready_at:o.ready_at,lines:o.items.map(l=>l.line)})),total_unpaid:tableOrders.sum(tableOrders.unpaid(s.items)),need_party:s.status==='open'&&!s.opened_by_staff_name&&!tableOrders.partySize(s.party_votes)&&!s.batch_hold,batch:s.batch_hold?{label:s.batch_label||''}:null,pay_request:mine?{scope:mine.scope,lines:mine.lines,people:mine.people||undefined,at:mine.at}:null,notices:guestNotices.publicView(s.notices)};};
const contentValue=async key=>key===menuBrands.LEGACY_KEY?await menuJson():(await q('SELECT value FROM site_content WHERE key=$1',[key])).rows[0]?.value||'';   // 'menu'＝各品牌菜單合併
/* 客人掃碼點餐的菜單：依點餐時段（MenuLib.orderWindow）——在咖啡 16:45 停餐點、17:00 停飲品；18:00 換三點水；三點水 02:00 停餐點、02:30 停酒水 */
async function currentMenu(opt){const w=tableOrders.MenuLib.orderWindow(),m=tableOrders.menuIndex(await contentValue('menu'),w.venue,opt);for(const [k,it] of m)if(!tableOrders.MenuLib.orderableInWindow(it,w))m.delete(k);return m;}
/* 最後點餐：送單時還沒送出的品項若已過該類最後點餐時間，整筆擋下（客人先移除再送） */
function assertLinesInWindow(items){const w=tableOrders.MenuLib.orderWindow(),late=items.filter(l=>!l.order_id&&!l.placed_at&&!tableOrders.MenuLib.orderableInWindow(l,w));if(late.length)throw Object.assign(Error('已過最後點餐時間：'+late.map(l=>l.zh).join('、')+'，請從已點清單移除後再送出。'),{status:409});}
/* 每日供應時段（KK 11/22）：品項設 hours_from／hours_to（台北時間），時段外客人與櫃檯都加不進來，未送出的也不能送單；隔天自動恢復 */
function hoursOffMsg(it){return `「${it.zh}」供應時間 ${tableOrders.MenuLib.serviceHoursText(it)}，目前不供應。`;}
async function menuHoursMap(){const doc=tableOrders.MenuLib.parseMenuDoc(await contentValue('menu'));return new Map(doc.items.filter(it=>it.published&&tableOrders.MenuLib.hasServiceHours(it)).map(it=>[it.id,it]));}
function hoursOffItem(hours,id,now){const it=hours.get(String(id||''));return it&&!tableOrders.MenuLib.inServiceHours(it,now)?it:null;}
function assertLinesInHours(items,hours,now){const late=items.filter(l=>!l.order_id&&!l.placed_at&&hoursOffItem(hours,l.item_id,now));if(late.length)throw Object.assign(Error('已過供應時間：'+late.map(l=>l.zh+'（'+tableOrders.MenuLib.serviceHoursText(hours.get(String(l.item_id)))+'）').join('、')+'，請從已點清單移除後再送出。'),{status:423});}
// 暫停點餐（公休、最後點餐、包場）：客人加菜前擋下，回店家設定的文案
async function assertNotPaused(){const msg=tableOrders.pauseFor(await contentValue('ordering_pause'),tableOrders.MenuLib.guestVenue());if(msg)throw Object.assign(Error(msg),{status:423});}

app.get('/api/orders/config',(req,res)=>{const tp=tableOrders.tappayConfig(),push=eventChannels.pushConfig();res.json({tappay:tp?{app_id:tp.appId,app_key:tp.appKey,env:tp.mode}:null,vapid_public_key:push?.publicKey||null,review_urls:require('./lib/review-links').reviewUrls()});});
// 客人端輪詢用：目前營業品牌是否暫停點餐（文案由店家設定）
app.get('/api/orders/pause',requireDb,wrap(async(req,res)=>{res.set('Cache-Control','no-store');const venue=tableOrders.MenuLib.guestVenue();res.json({venue,paused:tableOrders.pauseFor(await contentValue('ordering_pause'),venue)});}));

// 掃帳本夾上的單次 QR（2026-10-26 起）：外場在 POS 開桌時印出，QR 綁這一場（s=場次 id、k=簽章），結帳清桌後即失效。
// 桌上固定 QR（t/k）一律 403，客人不能自己開桌——避免離店後或店外拿舊 QR 惡意點餐。回這一場（已結束也回，前端顯示感謝頁）
const QR_RETIRED='這個 QR 已停用，請向服務人員索取本桌點餐 QR。 / This QR is no longer valid. Please ask our staff for your table QR.';
// 所有品牌一律動態 QR（KK 11/5）：在咖啡桌上固定 QR（t/k，11/3 起）停用，與三點水同樣由外場開桌印單次 QR
app.get('/api/orders/table',requireDb,wrap(async(req,res)=>{
  const id=tableOrders.verifySession(req.query.s,req.query.k,SECRET);if(!id)return res.status(403).json({error:req.query.t?QR_RETIRED:'QR 無效，請向服務人員索取本桌點餐 QR。'});
  const s=await loadSession(id);if(!s)return res.status(404).json({error:'找不到這桌的點餐，請洽服務人員。'});
  res.set('Cache-Control','no-store');res.json(publicSession(s,String(req.query.g||'')));
}));
// 客人掃在咖啡固定 QR 自己開的桌（沒有開桌人員）：第一位進來的客人填人數（大人＋小孩），只能填一次；之後要改由 POS「人數」
app.post('/api/orders/party',rateLimit({max:20}),requireDb,wrap(async(req,res)=>{
  const id=tableOrders.verifySession(req.body?.s,req.body?.k,SECRET);if(!id)return res.status(403).json({error:'QR 無效，請洽服務人員。'});
  const s=(await q("SELECT id,status,opened_by_staff_name,party_votes FROM table_sessions WHERE id=$1",[id])).rows[0];
  if(!s||s.status!=='open')return res.status(409).json({error:'這桌已結束，請洽服務人員。'});
  if(s.opened_by_staff_name||tableOrders.partySize(s.party_votes))return res.json({ok:true,already:true});
  const adults=Math.floor(Number(req.body?.adults)),kids=Math.floor(Number(req.body?.kids)||0);
  if(!(adults>=1))return res.status(400).json({error:'至少要 1 位大人。'});
  let votes;try{votes=tableOrders.partySetByPos(s.party_votes,adults+kids,kids);}catch(e){return res.status(e.status||400).json({error:e.message});}
  await q("UPDATE table_sessions SET party_votes=$2,updated_at=now() WHERE id=$1 AND status='open' AND (party_votes->>'__pos') IS NULL",[s.id,JSON.stringify(votes)]);
  res.json({ok:true});
}));
app.get('/api/orders/:id',requireDb,wrap(async(req,res)=>{const s=await loadSession(req.params.id);if(!s)return res.status(404).json({error:'找不到這桌的點餐。'});res.json(publicSession(s,String(req.query.g||'')));}));
// 即時同步（SSE）：連上先推一份目前狀態，之後同桌任何異動（別人加點、送單、出餐、櫃檯收款）即刻推新狀態；斷線瀏覽器自動重連
const liveHub=tableLive.createHub({load:async id=>{const s=await loadSession(id);return s?guest=>publicSession(s,guest):null;},log:console.warn});
app.get('/api/orders/:id/live',requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌的點餐。'});
  const s=await loadSession(req.params.id);if(!s)return res.status(404).json({error:'找不到這桌的點餐。'});
  const guest=String(req.query.g||'');
  const sub=liveHub.subscribe(s.id,guest,req,res);
  liveHub.write(sub,'session',publicSession(s,guest));
}));

// 共桌加菜／退菜：所有掃同一桌 QR 的人看同一份購物車，只能移除自己加的
async function mutateItems(req,res,fn,resolve){
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const s=resolve?await resolve(client):(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!s||s.status!=='open'){await client.query('ROLLBACK');return res.status(s?409:404).json({error:s?'這桌已結束，請重新掃描 QR。':'找不到這桌的點餐。'});}
    if(s.venue==='STAY'&&s.space?.kiosk_hold)throw Object.assign(Error('自助機有付款進行中，請先完成或取消。'),{status:409});
    const items=s.__hold?tableOrders.holdLines(s.items,s.__hold).items:await fn(s.items,s,client);
    await refundAppRedeems(client,s.items.filter(l=>l.app_redeem&&!l.order_id&&!items.some(x=>x.line===l.line)));
    await client.query('UPDATE table_sessions SET items=$2,updated_at=now() WHERE id=$1',[s.id,JSON.stringify(items)]);
    const previousTickets=new Set(s.items.map(l=>l.ticket).filter(Boolean));
    const newlyPlaced=items.filter(l=>l.ticket&&!previousTickets.has(l.ticket));
    // 剩餘份數：客人加進購物車就先比對（購物車＋這次送出的不得超過剩餘份數），送單才真正扣；櫃檯不擋
    if(!req.auth&&req.method==='POST'){const short=tableOrders.stockShortage(await contentValue('menu'),items.filter(l=>!l.order_id&&(!l.placed_at||newlyPlaced.includes(l))));if(short.length)throw Object.assign(Error(tableOrders.stockMessage(short)),{status:409});}
    await chargeAppRedeems(client,newlyPlaced);   // 點數兌換：送出才扣（KK 11/5）
    await stockConsume(client.query.bind(client),newlyPlaced,{strict:!req.auth});
    await stockRestore(client.query.bind(client),posInventory.restorableRemoved(s.items,items));
    await kitchenPrint.enqueue(client.query.bind(client),[{...s,items:newlyPlaced}]);
    // 庫存：新送出的品項依配方扣；送單後、出餐前被作廢的品項回補
    await inventoryConsume(client.query.bind(client),newlyPlaced,{ref_id:s.id});
    await inventoryRestore(client.query.bind(client),posInventory.restorableRemoved(s.items,items),{actor:req.auth?actorOf(req.auth)||'':''});
    await client.query('COMMIT');const out=await loadSession(s.id);res.json(publicSession(out,String(req.body?.guest||'')));
  }catch(e){await client.query('ROLLBACK');if(e.status)return res.status(e.status).json({error:e.message});throw e;}finally{client.release();}
}
app.post('/api/orders/:id/items',rateLimit({max:60}),requireDb,wrap(async(req,res)=>{if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌的點餐。'});try{await assertNotPaused();}catch(e){return res.status(e.status||423).json({error:e.message});}const menu=await currentMenu();const iid=String(req.body?.item_id||'');{const hx=hoursOffItem(await menuHoursMap(),iid);if(hx&&!menu.has(iid))return res.status(409).json({error:hoursOffMsg(hx)});}if(!menu.has(iid)&&tableOrders.menuIndex(await contentValue('menu'),undefined).has(iid))return res.status(423).json({error:'這個品項目前已過最後點餐時間。'});const offNames=await materialOffNames();return mutateItems(req,res,items=>tableOrders.addLine(items,menu,{...(req.body||{}),venue:tableOrders.MenuLib.orderWindow().venue,offNames}));}));
app.post('/api/orders/:id/items/:line/edit',rateLimit({max:60}),requireDb,wrap(async(req,res)=>{if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌的點餐。'});try{await assertNotPaused();}catch(e){return res.status(e.status||423).json({error:e.message});}const menu=await currentMenu();return mutateItems(req,res,items=>{const t=items.find(l=>l.line===String(req.params.line));if(t&&!t.placed_at&&!menu.has(String(t.item_id)))throw Object.assign(Error('這個品項目前無法供應，請移除後改點其他品項。'),{status:409});return tableOrders.guestEditLine(items,menu,String(req.params.line),{...(req.body||{}),venue:tableOrders.MenuLib.orderWindow().venue});});}));   /* 客人修改自己未送出的品項（KK 11/9） */
app.delete('/api/orders/:id/items/:line',requireDb,wrap(async(req,res)=>{if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌的點餐。'});return mutateItems(req,res,items=>tableOrders.removeLine(items,String(req.params.line),String(req.body?.guest||'')));}));
// 送出點餐：購物車裡還沒送的品項一起進出餐看板（未結帳，用餐完再到櫃檯結）；暫停點餐（最後點餐）時一樣擋
app.post('/api/orders/:id/place',rateLimit({max:60}),requireDb,wrap(async(req,res)=>{if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌的點餐。'});try{await assertNotPaused();}catch(e){return res.status(e.status||423).json({error:e.message});}const guest=String(req.body?.guest||'');if(!/^[a-z0-9]{8,32}$/.test(guest))return res.status(400).json({error:'缺少來賓識別。'});const hours=await menuHoursMap();return mutateItems(req,res,items=>{assertLinesInHours(items,hours);assertLinesInWindow(items);return tableOrders.placeLines(items,new Date(),null,guest).items;},async client=>{const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];if(s&&s.batch_hold)s.__hold=guest;return s;});}));   /* 只送自己點的（KK 11/9）；統一點餐桌只標已確認 */

// 結帳需求：客人在手機上選好「全部付款／各付各的／平均分攤」按「通知櫃檯」，POS 桌號畫面列成一顆按鈕，一點就把那幾項勾好再收款（不經過付款碼／掃描）
app.post('/api/orders/:id/pay-request',rateLimit({max:20}),requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌的點餐。'});
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!s||s.status!=='open'){await client.query('ROLLBACK');return res.status(s?409:404).json({error:s?'這桌已結束，請重新掃描 QR。':'找不到這桌的點餐。'});}
    let next;try{next=tableOrders.addPayRequest(s.pay_requests,s.items,req.body||{});}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}
    await client.query('UPDATE table_sessions SET pay_requests=$2 WHERE id=$1',[s.id,JSON.stringify(next)]);
    await client.query('COMMIT');res.json(publicSession(await loadSession(s.id),String(req.body?.guest||'')));
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}));
app.delete('/api/orders/:id/pay-request',requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌的點餐。'});
  const guest=tableOrders.cleanText(req.body?.guest,40);if(!guest)return res.status(400).json({error:'缺少識別碼，請重新整理頁面。'});
  const s=(await q('SELECT id,items,pay_requests FROM table_sessions WHERE id=$1',[req.params.id])).rows[0];if(!s)return res.status(404).json({error:'找不到這桌的點餐。'});
  await q('UPDATE table_sessions SET pay_requests=$2 WHERE id=$1',[s.id,JSON.stringify(tableOrders.prunePayRequests(s.pay_requests,s.items).filter(r=>r.guest!==guest))]);
  res.json(publicSession(await loadSession(s.id),guest));
}));
// 結帳：TapPay pay-by-prime；金額由伺服器重算；可付全桌或只付自己的（lines）
app.post('/api/orders/:id/pay',rateLimit({max:10}),requireDb,wrap(async(req,res)=>{
  const tp=tableOrders.tappayConfig();if(!tp)return res.status(503).json({error:'線上付款尚未開通，請至櫃檯結帳。'});
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌的點餐。'});
  let who;try{who=tableOrders.payer(req.body);}catch(e){return res.status(e.status||400).json({error:e.message});}
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!s||s.status!=='open'){await client.query('ROLLBACK');return res.status(s?409:404).json({error:s?'這桌已結束，請重新掃描 QR。':'找不到這桌的點餐。'});}
    if((await client.query("SELECT id FROM linepay_payments WHERE session_id=$1 AND state NOT IN ('failed','cancelled','settled')",[s.id])).rows.length){await client.query('ROLLBACK');return res.status(423).json({error:'LINE Pay 原交易待確認，請查詢原交易，勿改用其他方式收款。'});}
    let lines;try{lines=tableOrders.selectLines(s.items,req.body?.lines);}catch(e){await client.query('ROLLBACK');return res.status(e.status).json({error:e.message});}
    try{assertLinesInHours(lines,await menuHoursMap());}catch(e){await client.query('ROLLBACK');return res.status(e.status||409).json({error:e.message});}   // 每日供應時段：未送出的時段外品項不能線上付款送單
    const amount=tableOrders.sum(lines);if(!lines.length||amount<=0){await client.query('ROLLBACK');return res.status(400).json({error:'沒有可結帳的品項。'});}
    const orderId=uid('to_');
    let paid;try{paid=await tableOrders.payByPrime(tp,{prime:req.body?.prime,amount,orderNumber:orderId,details:`言文字 桌號 ${s.table_no} 點餐`,cardholder:who});}
    catch(e){await client.query('ROLLBACK');console.warn('[table-pay]',e.message);return res.status(e.status||502).json({error:e.status?e.message:'付款服務暫時無法使用，請稍後再試。'});}
    const set=new Set(lines.map(l=>l.line)),items=s.items.map(l=>set.has(l.line)?{...l,order_id:orderId}:l);
    try{
    await client.query('INSERT INTO table_orders(id,session_id,table_no,items,amount,payer,tappay) VALUES($1,$2,$3,$4,$5,$6,$7)',[orderId,s.id,s.table_no,JSON.stringify(lines.map(l=>({...l,order_id:orderId}))),amount,JSON.stringify(who),JSON.stringify({rec_trade_id:paid.rec_trade_id,bank_transaction_id:paid.bank_transaction_id,auth_code:paid.auth_code,last_four:paid.card_info?.last_four})]);
    await client.query('UPDATE table_sessions SET items=$2,updated_at=now() WHERE id=$1',[s.id,JSON.stringify(items)]);
    await kitchenPrint.enqueue(client.query.bind(client),[{id:orderId,session_id:s.id,table_no:s.table_no,items:lines.filter(l=>!l.ticket),status:'paid'}]);
    await chargeAppRedeems(client,lines.filter(l=>!l.placed_at));
    await stockConsume(client.query.bind(client),lines.filter(l=>!l.placed_at));
    await inventoryConsume(client.query.bind(client),lines.filter(l=>!l.placed_at),{ref_id:orderId});
    await client.query('COMMIT');
    }catch(e){console.error(`[table-pay] 已扣款但未入帳：rec_trade_id=${paid.rec_trade_id} order=${orderId} table=${s.table_no} amount=${amount}`,e.message);throw e;}
    res.json({ok:true,order_id:orderId,amount,session:publicSession(await loadSession(s.id),String(req.body?.guest||''))});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}));

// 取餐通知：付款者訂閱瀏覽器推播，掛在出餐單上（不登入、不留帳號）
app.post('/api/orders/:id/push',requireDb,wrap(async(req,res)=>{
  if(!eventChannels.pushConfig())return res.status(503).json({error:'瀏覽器推播尚未設定。'});
  const orderId=String(req.body?.order_id||''),sub=req.body?.subscription,endpoint=String(sub?.endpoint||'');
  let url;try{url=new URL(endpoint);}catch{}
  if(!ORDER_ID_RE.test(req.params.id)||!ORDER_ID_RE.test(orderId)||!url||url.protocol!=='https:'||endpoint.length>2048||typeof sub?.keys?.auth!=='string'||typeof sub?.keys?.p256dh!=='string'||sub.keys.auth.length>1024||sub.keys.p256dh.length>1024)return res.status(400).json({error:'推播訂閱格式不正確。'});
  const clean={endpoint,keys:{auth:sub.keys.auth,p256dh:sub.keys.p256dh}};
  const r=await q(`UPDATE table_orders SET push=(SELECT COALESCE(jsonb_agg(x),'[]') FROM jsonb_array_elements(push) x WHERE x->>'endpoint'<>$3)||$4::jsonb WHERE id=$1 AND session_id=$2 AND status IN ('paid','ready') AND jsonb_array_length(push)<5`,[orderId,req.params.id,endpoint,JSON.stringify([clean])]);
  if(!r.rowCount)return res.status(404).json({error:'找不到這筆出餐單。'});res.json({ok:true});
}));

/* 後台：出餐看板、清桌、桌號 QR */
app.get('/api/admin/orders/kitchen-print-jobs',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  // New submissions enqueue transactionally. Polling must not replay pre-release orders.
  const rows=(await q("SELECT job FROM pos_kitchen_print_jobs WHERE claimed_at IS NULL AND id NOT LIKE 'rp\\_%' ORDER BY created_at,id")).rows;   /* rp_＝遠端列印，另走 /remote-print */
  res.json({jobs:rows.map(r=>r.job).filter(j=>tableOrders.orderOwnedByVenues(j,venues))});
}));
app.post('/api/admin/orders/kitchen-print-jobs/:id/claim',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!/^(tk_|to_)[A-Za-z0-9_-]{1,128}$/.test(req.params.id))return res.status(404).json({error:'找不到列印工作。'});
  const operator=await resolveOperator(req,req.body?.operator_id);
  if(req.body?.operator_id&&!operator)return res.status(400).json({error:'操作人員無效。'});
  const out=await kitchenPrint.claim(q,req.params.id,tableOrders.visibleVenues(req.auth.brands),actorOf(req.auth)||'',operator?.id);
  if(!out)return res.status(404).json({error:'找不到列印工作。'});
  res.json({ok:true,...out});
}));
/* 遠端列印（KK 11/5，lib/pos-remote-print.js）：沒接 mPOP 的裝置排工作，接 mPOP 的 Star webPRNT Browser（列印站）領取列印 */
const remoteVenue=req=>{const v=posScope(req);return v&&v.length===1?v[0]:null;};
app.post('/api/admin/orders/remote-print',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venue=remoteVenue(req);if(!venue)return res.status(400).json({error:'請在品牌 POS 操作（需指定品牌）。'});
  /* 開錢櫃的稽核在 drawer-events（誰、原因、去重）；這裡只負責把指令帶到列印站 */
  const out=remotePrint.clean(req.body,venue,actorOf(req.auth)||'');if(out.error)return res.status(400).json({error:out.error});
  const id=uid('rp_');await remotePrint.enqueue(q,id,out.job);
  res.json({ok:true,id,state:'queued'});
}));
app.get('/api/admin/orders/remote-print',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venue=remoteVenue(req);if(!venue)return res.json({jobs:[]});
  res.json({jobs:(await remotePrint.pending(q,venue)).map(j=>({id:j.id,label:j.label,drawer:j.drawer,from:j.from}))});
}));
app.get('/api/admin/orders/remote-print/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venue=remoteVenue(req);if(!venue||!remotePrint.ID_RE.test(req.params.id))return res.status(404).json({error:'找不到列印工作。'});
  const st=await remotePrint.status(q,req.params.id,venue);if(!st)return res.status(404).json({error:'找不到列印工作。'});res.json(st);
}));
app.get('/api/admin/orders/print-station',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venue=remoteVenue(req);if(!venue)return res.json({station:null});
  res.json({station:await remotePrint.getStation(q,venue)});
}));
app.post('/api/admin/orders/print-station',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venue=remoteVenue(req);if(!venue)return res.status(400).json({error:'請在品牌 POS 操作（需指定品牌）。'});
  const b=req.body||{};
  const out=await remotePrint.beat(q,venue,{device:b.device_id,name:b.name,link:b.link===true,reason:b.reason,force:b.force===true,actor:actorOf(req.auth)||''});
  if(out.error)return res.status(400).json({error:out.error});
  res.json({ok:true,...out});
}));
app.post('/api/admin/orders/remote-print/:id/claim',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venue=remoteVenue(req);if(!venue||!remotePrint.ID_RE.test(req.params.id))return res.status(404).json({error:'找不到列印工作。'});
  const st=await remotePrint.getStation(q,venue);if(!st||st.device!==String(req.body?.device_id||''))return res.status(409).json({error:'這台不是目前的列印站。'});
  res.json({ok:true,...await remotePrint.claim(q,req.params.id,venue,actorOf(req.auth)||'')});
}));
app.post('/api/admin/orders/remote-print/:id/result',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venue=remoteVenue(req);if(!venue||!remotePrint.ID_RE.test(req.params.id))return res.status(404).json({error:'找不到列印工作。'});
  res.json({ok:await remotePrint.report(q,req.params.id,venue,req.body?.ok===true,req.body?.error)});
}));
app.post('/api/admin/orders/remote-print/:id/cancel',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venue=remoteVenue(req);if(!venue||!remotePrint.ID_RE.test(req.params.id))return res.status(404).json({error:'找不到列印工作。'});
  res.json({ok:true,cancelled:await remotePrint.cancel(q,req.params.id,venue)});
}));
// POS／KDS 即時同步（SSE）：任何一桌異動（客人掃碼加點、送單、出餐、收款、清桌）推 event: changed {id}；
// 前端用 fetch 讀串流（EventSource 帶不了 Authorization），收到就重拉 /api/admin/orders，原輪詢保留當備援
app.get('/api/admin/orders/live',auth,adminOnly,requireDb,(req,res)=>{liveHub.subscribeStaff(req,res);});
app.get('/api/admin/orders',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const all=req.query.all==='1';
  // 品牌後台用 ?venue= 只看單一店別；子帳號不得超出自己的品牌（判斷集中在 lib/table-orders.js，可單測）
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  const orders=(await q(all?"SELECT * FROM table_orders WHERE paid_at>now()-interval '1 day' ORDER BY paid_at DESC":"SELECT * FROM table_orders WHERE status IN ('paid','ready') ORDER BY paid_at")).rows.filter(o=>tableOrders.orderOwnedByVenues(o,venues)).map(o=>({...o,push:undefined,push_count:o.push.length,stations:tableOrders.splitByStation(o)}));
  const ledgerRows=orders.length?(await q('SELECT venue,opened_at,closed_at FROM pos_registers WHERE opened_at <= $1',[new Date(Math.max(...orders.map(o=>+new Date(o.paid_at))))])).rows:[];
  for(const o of orders)o.can_void=tableOrders.voidLedgerEligible(o,ledgerRows,{display:true});
  // 桌況：每桌未付品項明細（櫃檯結帳用）＋ 狀態（空桌／點餐中／準備中／可取餐）
  const live=(await q("SELECT id,session_id,status FROM table_orders WHERE status IN ('paid','ready')")).rows;
  let rows=(await q("SELECT id,table_no,venue,space,items,batch_hold,batch_label,created_at,updated_at,opened_by_staff_name,handling_staff_id,handling_staff_name,pay_requests,pickup_at,pickup_note,pickup_placed_at,party_votes,members,notices FROM table_sessions WHERE status='open' ORDER BY table_no")).rows;
  const spaceCfg=venues&&venues.length===1?await spaceSettingsOf(venues[0]):null;   // 單一品牌 POS 才有營業情境
  // 外帶單（W01–W99）結完帳且取餐完成就自動收掉，號碼釋出給下一位；內用桌留「待清桌」給人員確認客人離開
  const doneTakeout=rows.filter(s=>tableOrders.isTakeout(s.table_no)&&tableOrders.takeoutFinished(s,live)).map(s=>s.id);
  // 客人掃在咖啡固定 QR 開的場（沒有開桌人員）30 分鐘都沒點東西就收掉，不在桌況留空桌
  const ghost=rows.filter(s=>!s.opened_by_staff_name&&!s.pickup_at&&!tableOrders.isTakeout(s.table_no)&&!(s.items||[]).length&&Date.now()-new Date(s.updated_at).getTime()>30*60e3).map(s=>s.id);
  if(ghost.length){await q("UPDATE table_sessions SET status='closed',updated_at=now() WHERE id=ANY($1) AND status='open' AND items='[]'::jsonb",[ghost]);rows=rows.filter(s=>!ghost.includes(s.id));}
  if(doneTakeout.length){await q("UPDATE table_sessions SET status='closed',updated_at=now() WHERE id=ANY($1) AND status='open'",[doneTakeout]);rows=rows.filter(s=>!doneTakeout.includes(s.id));}
  const own=venues?new Set(rows.filter(s=>s.venue&&venues.includes(s.venue)).map(s=>s.table_no)):null;   // 同桌號兩店都開著：品牌頁只列自己那場
  const sessions=rows.filter(s=>sessionInVenues(s,venues)&&!(own&&s.venue&&!venues.includes(s.venue)&&own.has(s.table_no))).map(s=>{const lines=tableOrders.unpaid(s.items).filter(line=>tableOrders.itemInVenues(line,venues)).map(({guest,...l})=>l);/* 已結帳的品項（只結這組後的下一組）也算低消，POS 結帳把關用（KK 11/7） */const paid_lines=s.items.filter(l=>l.order_id&&!l.cancelled&&!l.credit_of&&!l.prepay&&tableOrders.itemInVenues(l,venues)).map(l=>({line:l.line,venue:l.venue,cat:l.cat,price:l.price,qty:l.qty,comp_reason:l.comp_reason||undefined,tip:l.tip?true:undefined}));return{id:s.id,paid_lines,batch:s.batch_hold?{label:s.batch_label||'',held:s.items.filter(l=>l.held_at&&!l.placed_at&&!l.order_id&&!l.cancelled).length,guests:new Set(s.items.filter(l=>l.held_at&&!l.placed_at).map(l=>l.guest)).size}:null,table:s.table_no,takeout:tableOrders.isTakeout(s.table_no),handling:s.handling_staff_id?{id:s.handling_staff_id,name:s.handling_staff_name||''}:null,pickup_at:s.pickup_at||null,pickup_note:s.pickup_note||'',pickup_placed:!!s.pickup_placed_at,unpaid:lines.length,unpaid_amount:tableOrders.sum(lines),lines,other_lines:tableOrders.otherVenueLines(s.items,venues),mixed:!tableOrders.sessionClosableByVenues(s,venues),state:tableOrders.tableStatus(s,live),updated_at:s.updated_at,created_at:s.created_at,operator:s.opened_by_staff_name||null,party_size:tableOrders.partySize(s.party_votes),kids:tableOrders.partyKids(s.party_votes),foreign:tableOrders.partyForeign(s.party_votes),members:tableOrders.joinMember(s.members),last_notice:(()=>{const n=guestNotices.normalize(s.notices).slice(-1)[0];return n?{kind:n.kind,at:n.at,text:guestNotices.textOf(n),by:n.by}:null;})(),pay_requests:tableOrders.payRequestsView(s.pay_requests,s.items).map(r=>({...r,lines:r.lines.filter(l=>lines.some(x=>x.line===l))})).filter(r=>r.lines.length),space:s.space?posSpace.view(s,spaceCfg||posSpace.normalizeSettings({},sessionVenueOf(s))):undefined};});
  // 共用座位（KK 11/16）：別的品牌開著的內用桌，品牌 POS 桌位圖標「使用中」、不能開桌／帶位
  const occupied=tableOrders.occupiedByOthers(rows,venues,sessionVenueOf);
  // 其他店的預約取餐（未送單）：只回摘要給外帶欄提醒，不能操作、不放寬桌況隔離（t_e489acc0）
  const pickups_other=pickup.otherVenuePickups(rows,venues,sessionInVenues);
  // 桌邊送單（未結帳、未出餐）：與已結帳的出餐單一起上看板；子帳號只看整張都是自己品牌的
  const tickets=rows.flatMap(s=>tableOrders.ticketsOf(s)).filter(t=>tableOrders.orderOwnedByVenues(t,venues)).map(t=>({...t,items:t.items.map(({guest,...l})=>l)}));
  const pause=tableOrders.parsePause(await contentValue('ordering_pause'));
  // 今天已排桌號、還沒到的訂位：桌況格上標「預約」提示（不自動開桌）；子帳號只看自己時段的
  const resvRows=(await q(`SELECT id,to_char(reserve_date,'YYYY-MM-DD') AS reserve_date,reserve_time,party_size,name,status,table_no,internal_note FROM dining_reservations WHERE reserve_date BETWEEN CURRENT_DATE-1 AND CURRENT_DATE+1 AND status IN ('new','confirmed') AND table_no<>'' AND deleted_at IS NULL`)).rows.filter(r=>!venues||venues.includes(tableOrders.reservationVenue(r.reserve_time)));
  const reservations=tableOrders.reservationsByTable(resvRows);
  // 候位只提供在咖啡桌況：不建立桌單，依登記先後顯示；電話僅在登入的 POS 顯示。
  const waitlist=venues?.includes('CAFE')?(await q("SELECT id,name,party_size,phone,note,created_by_staff_name,created_at FROM pos_waitlist WHERE venue='CAFE' AND status='waiting' ORDER BY created_at,id")).rows:[];
  // payment_methods 一起回傳：已開著的 POS 畫面每 15 秒輪詢這支 API，新增的自訂收款帳戶才會即時出現在結帳選項，不用重新整理
  const pendingLinepay=(await q("SELECT id,session_id,state,amount,mode FROM linepay_payments WHERE state NOT IN ('failed','cancelled','settled')")).rows;
  for(const s of sessions){if(!s.mixed)s.linepay=pendingLinepay.find(a=>a.session_id===s.id)||null;}
  /* 線上刷卡 QR 等付款中（KK 11/17）：重整／換平板仍看得到、可查詢或取消 */
  if(sessions.length){const cq=(await q("SELECT key,value FROM site_content WHERE key=ANY($1)",[sessions.map(s=>'card_qr:'+s.id)])).rows;for(const r of cq){const s=sessions.find(x=>'card_qr:'+x.id===r.key);try{const v=JSON.parse(r.value);if(s)s.card_qr={id:v.cs,url:v.url,amount:v.amount,expires_at:v.expires_at,state:v.state||'open'};}catch{}}}
  /* 入場單付款時間（KK 11/17）：方案款所在訂單的付款時間，入場單與補印都印 */
  {const sp=sessions.filter(s=>s.space);if(sp.length){const pr=(await q("SELECT session_id,items,paid_at FROM table_orders WHERE session_id=ANY($1) AND status<>'void'",[sp.map(s=>s.id)])).rows;for(const s of sp)s.space.paid_at=posSpace.planPaidAt(pr.filter(o=>o.session_id===s.id));}}
  const space_summary=spaceCfg&&spaceCfg.mode==='space'?posSpace.summary((await q("SELECT table_no,status,items,space FROM table_sessions WHERE space IS NOT NULL AND venue=$1 AND created_at>now()-interval '2 days'",[venues[0]])).rows,at=>tableOrders.MenuLib.businessDay(at)===tableOrders.MenuLib.businessDay()):undefined;
  if(venues?.[0]==='STAY'&&spaceCfg?.mode==='space')
    spaceCfg.stay_passes=posSpace.stayCatalog(await posCapacity.snapshot(pool));
  res.json({orders,tickets,sessions,occupied,reservations,pause:venues?Object.fromEntries(Object.entries(pause).filter(([v])=>venues.includes(v))):pause,active_venue:tableOrders.MenuLib.activeVenue(),table_layout:await tableLayoutOf(venues&&venues.length===1?venues[0]:''),space_settings:spaceCfg||undefined,space_summary,payment_methods:await paymentMethodsList(posPaymentMethods.groupsOf(venues)),linepay:linepayOfflineStatus(),stock:tableOrders.MenuLib.parseMenuDoc(await contentValue('menu')).items.filter(it=>tableOrders.MenuLib.stockLeft(it)!==null||tableOrders.MenuLib.soldOutToday(it)).map(it=>({id:it.id,sold_out:it.sold_out,sold_out_by:it.sold_out_by,stock_day:it.stock_day,stock_left:it.stock_left})),material_off:await materialOffNames(),pickups_other,waitlist});
}));
// 在咖啡 POS 現場候位：候位與桌單分開，登記／取消後即時通知所有已開啟的 POS。
app.post('/api/admin/orders/waitlist',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!posScope(req)?.includes('CAFE'))return res.status(403).json({error:'只有在咖啡可登記候位。'});
  const name=tableOrders.cleanText(req.body?.name,40),phone=tableOrders.cleanText(req.body?.phone,30),note=tableOrders.cleanText(req.body?.note,100);
  const partySize=Number(req.body?.party_size);
  if(!name)return res.status(400).json({error:'請填候位姓名。'});
  if(!Number.isInteger(partySize)||partySize<1||partySize>20)return res.status(400).json({error:'人數請填 1–20 位。'});
  const operator=await resolveOperator(req,req.body?.operator_id);
  if(!operator)return res.status(400).json({error:'請先輸入 4 位數識別碼，才可登記候位。'});
  const row=(await q("INSERT INTO pos_waitlist(id,venue,name,party_size,phone,note,created_by_staff_id,created_by_staff_name) VALUES($1,'CAFE',$2,$3,$4,$5,$6,$7) RETURNING id,name,party_size,phone,note,created_at",[uid('wl_'),name,partySize,phone,note,operator.id,operator.name])).rows[0];
  tableLive.notifyStaff('waitlist');
  res.status(201).json({ok:true,waiter:row});
}));
app.delete('/api/admin/orders/waitlist/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!posScope(req)?.includes('CAFE'))return res.status(403).json({error:'只有在咖啡可管理候位。'});
  if(!/^wl_[A-Za-z0-9]+$/.test(String(req.params.id||'')))return res.status(404).json({error:'找不到候位登記。'});
  const operator=await resolveOperator(req,req.body?.operator_id);
  if(!operator)return res.status(400).json({error:'請先輸入 4 位數識別碼，才可移除候位。'});
  const row=(await q("UPDATE pos_waitlist SET status='cancelled',updated_at=now() WHERE id=$1 AND venue='CAFE' AND status='waiting' RETURNING name",[req.params.id])).rows[0];
  if(!row)return res.status(404).json({error:'找不到候位登記。'});
  tableLive.notifyStaff('waitlist');
  res.json({ok:true,name:row.name});
}));
/* 櫃檯開桌／外帶：客人沒掃 QR（走進來直接在櫃檯點）也能開一桌；外帶自動取 W01–W99 最小空號。已開著的桌直接回那一桌 */
app.post('/api/admin/orders/sessions',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const takeout=req.body?.takeout===true;
  let table=takeout?'':tableOrders.cleanText(req.body?.table_no,8).toUpperCase();
  if(!takeout&&!tableOrders.TABLE_RE.test(table))return res.status(400).json({error:'桌號只能用英數字與 -，最長 8 字。'});
  if(!takeout&&tableOrders.isTakeout(table))return res.status(400).json({error:'W01–W99 保留給外帶單，請按「外帶」開單。'});
  const autoBase=takeout?'':tableOrders.autoTableBase(table);   // 未指定桌號／聚落桌：只收系列名，由伺服器配號
  if(autoBase&&table!==autoBase)return res.status(400).json({error:`請選「${autoBase}」，系統會自動編號。`});
  const operator=await resolveOperator(req,req.body?.operator_id);
  if(!operator)return res.status(400).json({error:'請先輸入 4 位數識別碼，開桌要記是誰開的。'});
  const client=await pool.connect();
  const venue=pinVenue(req,req.body?.venue)||null;
  const unassigned=!!autoBase;
  try{await client.query('BEGIN');await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`,[takeout?'table:takeout':tableLock(table,venue)]);
    if(takeout){const used=new Set((await client.query("SELECT table_no FROM table_sessions WHERE status='open' AND table_no ~ '^W[0-9]{2}$'")).rows.map(r=>r.table_no));table=tableOrders.nextTakeoutTable(used);if(!table){await client.query('ROLLBACK');return res.status(409).json({error:'外帶單號已用完（W01–W99），請先清掉已完成的外帶單。'});}}
    else if(unassigned){const used=new Set((await client.query("SELECT table_no FROM table_sessions WHERE status='open' AND (table_no=$1 OR table_no LIKE $2) AND venue IS NOT DISTINCT FROM $3",[autoBase,autoBase+'-%',venue])).rows.map(r=>r.table_no));table=tableOrders.nextAutoTable(autoBase,used);if(!table){await client.query('ROLLBACK');return res.status(409).json({error:`${autoBase}已用完（最多 99 組），請先清掉已完成的桌。`});}}
    let s=(takeout||unassigned)?null:pickVenueSession((await client.query("SELECT id,table_no,venue,items,created_at,party_votes FROM table_sessions WHERE table_no=$1 AND status='open' ORDER BY created_at DESC",[table])).rows,venue),created=false;
    // 內用開桌時一併帶來客人數（大人＋小孩，POS 開桌就選）；外帶不記
    let votes={};if(!takeout&&req.body?.party_size!=null){try{votes=tableOrders.partySetByPos({},req.body.party_size,req.body.kids,req.body.foreign);}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}}
    if(!s){s=(await client.query('INSERT INTO table_sessions(id,table_no,opened_by_staff_id,opened_by_staff_name,party_votes,venue) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,table_no,created_at,party_votes',[uid('ts_'),table,operator?.id||null,operator?.name||null,JSON.stringify(votes),venue])).rows[0];created=true;}
    await client.query('COMMIT');res.status(created?201:200).json({ok:true,id:s.id,table:s.table_no,created,takeout,operator:operator||undefined,qr_url:takeout?undefined:tableOrders.sessionUrl(tableOrders.orderBase(req.body?.venue||req.auth?.pos_venue,s.created_at),s.id,SECRET),no:tableOrders.sessionNo(s.id),opened_at:s.created_at||null,party_size:tableOrders.partySize(s.party_votes),kids:tableOrders.partyKids(s.party_votes),foreign:tableOrders.partyForeign(s.party_votes)});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}));
/* 發票賣方＝訂單品牌的法人（KK 11/11 D2）：在咖啡／三點水開言文字、等等空間／約書旅開遊遊；遊遊沒填 ezPay 就不開（不借言文字的商店） */
const orderEntity=o=>{const v=(o?.items||[]).find(l=>l&&l.venue)?.venue;try{return v?entities.entityOf(v):'TTH';}catch{return 'TTH';}};
/* 暫時由言文字代開空間品牌發票（KK 11/18）：系統設定 EZPAY_SPACE_INVOICE_ENTITY=TTH 時，等等空間／約書旅改用言文字的 ezPay；清掉即恢復遊遊。
   已開立／已作廢的發票記住當時的法人（invoice.entity），之後作廢／改開／查詢都用原法人，切換設定不會作廢錯商店。 */
const invoiceEntity=o=>{const iv=o?.invoice;if(iv&&entities.ENTITY_LABEL[iv.entity]&&(iv.number||['issued','void'].includes(iv.status)))return iv.entity;
  const e=orderEntity(o);return e==='TWOURING'&&String(process.env.EZPAY_SPACE_INVOICE_ENTITY||'').trim().toUpperCase()==='TTH'?'TTH':e;};
const invoiceCfg=o=>ezpayInvoice.config(process.env,invoiceEntity(o));
const noInvoiceCfg=o=>`尚未設定${entities.ENTITY_LABEL[invoiceEntity(o)]}的 ezPay 電子發票憑證（後台「系統設定」）。`;
async function issueEzpayForOrder(order, invoice) {
  const cfg=invoiceCfg(order);
  if(!cfg)throw Object.assign(Error(noInvoiceCfg(order)),{status:503});
  return {...(await ezpayInvoice.issueInvoice(cfg,order,invoice)),entity:invoiceEntity(order)};
}
/* 線上付款自動開發票（KK 11/18）：官網／App 預付（等等空間會籍、約書旅貴賓室）與 App 商店付款完成就開，不等客人到店。
   載具＝會員上次用的手機條碼／自然人憑證，否則 ezPay 會員載具（會員編號＋Email），都沒有才紙本（存 ezPay 平台）。
   該法人 ezPay 沒設定就不寫失敗、留著待開，由 sweepOnlineInvoices 在設定後補開。櫃檯刷卡 QR（payer.card_qr）走結帳時的發票設定，不在這裡。 */
const ONLINE_INVOICE_FROM='2026-11-01';   // 只補開本期（115 年 11–12 月）起的單；更早的跨期，由會計人工處理
async function issueOnlineInvoice(orderId){
  const o=(await q('SELECT id,session_id,table_no,items,amount,payer,invoice,status,paid_at,user_id FROM table_orders WHERE id=$1',[orderId])).rows[0];
  if(!o||o.status==='void'||!o.payer?.online||o.payer?.card_qr||o.payer?.method!=='stripe')return {skipped:'not_online'};
  if(['issued','void'].includes(o.invoice?.status)||o.invoice?.skipped)return {skipped:'done'};
  if(!invoiceCfg(o))return {skipped:'no_cfg'};
  const uid=o.payer.member_id||o.user_id;
  const user=uid?(await q('SELECT id,name,email FROM users WHERE id=$1',[uid])).rows[0]:null;
  const last=uid?(await q(`SELECT invoice FROM table_orders WHERE user_id=$1 AND id<>$2 AND invoice->>'mode' IN ('mobile','citizen') AND COALESCE(invoice->>'carrier_num','')<>'' ORDER BY paid_at DESC LIMIT 1`,[uid,o.id])).rows[0]?.invoice:null;
  const invoice={...ezpayInvoice.onlineInvoice(user,last),merchant_order_no:o.invoice?.merchant_order_no||undefined};
  return storeInvoiceResult(o,invoice);
}
const issueOnlineInvoiceLater=id=>{if(id)setImmediate(()=>issueOnlineInvoice(id).catch(e=>console.warn('[online-invoice]',id,e.message)));};
let onlineInvoiceSweptAt=0;
async function sweepOnlineInvoices({force=false}={}){
  if(!force&&Date.now()-onlineInvoiceSweptAt<10*60000)return {skipped:'throttle'};
  onlineInvoiceSweptAt=Date.now();
  const rows=(await q(`SELECT id FROM table_orders WHERE status<>'void' AND payer->>'method'='stripe' AND payer->>'online'='true' AND COALESCE(payer->>'card_qr','')<>'true'
    AND paid_at>=$1 AND COALESCE(invoice->>'status','') NOT IN ('issued','void') AND invoice->>'skipped' IS NULL
    AND (invoice->>'failed_at' IS NULL OR (invoice->>'failed_at')::timestamptz<now()-interval '1 hour') ORDER BY paid_at LIMIT 20`,[ONLINE_INVOICE_FROM+'T00:00:00+08:00'])).rows;
  let issued=0,waiting=0;
  for(const r of rows){try{const out=await issueOnlineInvoice(r.id);if(out?.status==='issued')issued++;else if(out?.skipped==='no_cfg')waiting++;}catch(e){console.warn('[online-invoice]',r.id,e.message);}}
  return {checked:rows.length,issued,waiting};
}
async function storeInvoiceResult(order, invoice, { throwOnError=false } = {}) {
  if(!invoice?.requested)return invoice||{};
  // 0 元單（全額招待／折抵；或整張只有打賞＝代收轉付）不送 ezPay：不開票、不標失敗，查單顯示「未開發票」
  if(!(Math.round(Number(ezpayInvoice.invoiceOrder(order).amount)||0)>0)){
    if(throwOnError)throw Object.assign(Error('0 元訂單不開立發票。'),{status:400});
    const skipped={...invoice,requested:false,skipped:'zero_amount',skipped_at:new Date().toISOString()};
    await q('UPDATE table_orders SET invoice=$2 WHERE id=$1',[order.id,JSON.stringify(skipped)]).catch(()=>{});
    return skipped;
  }
  try{
    let issued=await issueEzpayForOrder(order,invoice);
    if(invoice.replaced?.length)issued={...issued,replaced:invoice.replaced};
    await q('UPDATE table_orders SET invoice=$2 WHERE id=$1',[order.id,JSON.stringify(issued)]);
    return issued;
  }catch(e){
    const failed={...invoice,provider:'ezpay',status:'failed',error:e.message,failed_at:new Date().toISOString()};
    await q('UPDATE table_orders SET invoice=$2 WHERE id=$1',[order.id,JSON.stringify(failed)]).catch(()=>{});
    if(throwOnError)throw e;
    return failed;
  }
}
/* 櫃檯結帳（POS）：替這桌加菜、作廢未付品項、收款（現金／刷卡／LINE Pay／轉帳，可分帳、可套會員價）、作廢已結帳的單 */
async function counterDevice(req) {
  const deviceId=String(req.auth?.pos_device||'').replace(/[\x00-\x1f]/g,'').trim().slice(0,80);
  if(!deviceId)return null;
  const row=(await q('SELECT label FROM pos_devices WHERE device_id=$1 AND lower(bound_by_email)=$2',[deviceId,POS_ACCOUNT_EMAIL])).rows[0];
  const label=String(row?.label||'').replace(/[\x00-\x1f]/g,'').trim().slice(0,40);
  return label?{id:deviceId,label}:null;
}
app.post('/api/admin/orders/sessions/:id/items',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  const device=await counterDevice(req);
  if(!device)return res.status(403).json({error:'這台 POS 尚未綁定或未設定裝置名稱，不能加點。'});
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));   // 言文字管理員依 POS 目前選定品牌（?venue=）
  const menuAll=tableOrders.menuIndex(await contentValue('menu'),undefined,{posOnly:true});   // 櫃檯可替客人加任何已發布品項（含估清、非營業時段、POS 限定如「其他」），但不得跨品牌
  const it=menuAll.get(String(req.body?.item_id||''));if(it&&!tableOrders.itemInVenues(it,venues))return res.status(403).json({error:'只能加自己店別的品項。'});
  {const hx=hoursOffItem(await menuHoursMap(),req.body?.item_id);if(hx&&!it){if(!tableOrders.itemInVenues(hx,venues))return res.status(403).json({error:'只能加自己店別的品項。'});return res.status(409).json({error:hoursOffMsg(hx)});}}   // 每日供應時段（KK 11/22）
  // 菜單依品牌分開（KK 11/11）：沒有共用品項，品項一律記自己的品牌；商店品不在 POS 菜單（只給 App 線上購買）
  if(posSpace.isAssignedItemId(it?.id))return res.status(400).json({error:'二樓票券請由入場單選擇席位及時數。'});
  if(posSpace.isStayUpgrade(it?.id)||posSpace.isStayHour(it?.id))return res.status(400).json({error:'加時補差額請從原入場單選「延長」。'});
  return mutateItems(req,res,(items,s)=>{
    if(it?.space_role==='plan'&&s.venue==='STAY'&&posSpace.isAssignedSession(s))
      throw Object.assign(Error('二樓請從原入場單選「延長」，不能直接加購計時方案。'),{status:409});
    if(posSpace.isPersonalFee(it?.id)){
      if(!posSpace.stayChoices(s).personal_ids.includes(it.id))throw Object.assign(Error('請核對原票、首次入場時段與已加購的個人席。'),{status:409});
      if(Number(req.body.qty??1)!==1)throw Object.assign(Error('個人席請逐席確認後加購。'),{status:400});
    }
    return tableOrders.posAddLine(items,menuAll,{...(req.body||{}),venue:undefined,device_name:device.label});
  });
}));
app.post('/api/admin/orders/sessions/:id/place',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const hours=await menuHoursMap();
  let batch=false;
  return mutateItems(req,res,items=>{const pick=batch?items.filter(l=>!tableOrders.isDraft(l)):items;assertLinesInHours(pick.filter(l=>tableOrders.itemInVenues(l,venues)),hours);return tableOrders.placeLines(items,new Date(),venues,null,{skipDrafts:batch}).items;},async client=>{const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];batch=!!s?.batch_hold;return s;});   // 混桌只送自己品牌的品項；時段外的未送出品項擋下（每日供應時段）；統一點餐桌只送客人已確認的
}));
app.delete('/api/admin/orders/sessions/:id/items/:line',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  return mutateItems(req,res,items=>{
    const t=items.find(l=>l.line===String(req.params.line));
    if(t&&!tableOrders.itemInVenues(t,venues))throw Object.assign(Error('只能作廢自己店別的品項。'),{status:403});
    if(t&&(t.stay_hour||t.stay_credit!=null)&&items.some(l=>l.part_of===t.line&&l.order_id&&!l.cancelled))
      throw Object.assign(Error('已有部分人數結帳，請先作廢該筆分帳。'),{status:409});
    return tableOrders.voidLine(items,String(req.params.line),req.body?.reason);
  });
}));
/* 櫃檯改未結帳品項：改數量、贈送（單價 0，記原因）／取消贈送 */
app.patch('/api/admin/orders/sessions/:id/items/:line',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  const MENU_JSON_FOR_EDIT=req.body?.note!==undefined?await contentValue('menu'):'';
  const venues=tableOrders.visibleVenues(req.auth.brands);
  return mutateItems(req,res,items=>{
    const t=items.find(l=>l.line===String(req.params.line));
    if(t&&!tableOrders.itemInVenues(t,venues))throw Object.assign(Error('只能修改自己店別的品項。'),{status:403});
    if(t&&req.body?.qty!==undefined&&Number(req.body.qty)!==t.qty&&(posSpace.isAssignedItemId(t.item_id)||posSpace.isStayUpgrade(t.item_id)||posSpace.isStayHour(t.item_id)||posSpace.isPersonalFee(t.item_id)))
      throw Object.assign(Error('超時與補差額數量跟隨原票或逐席加購，請作廢後重選。'),{status:409});
    const item=t&&req.body?.note!==undefined?tableOrders.MenuLib.parseMenuDoc(MENU_JSON_FOR_EDIT).items.find(x=>x.id===t.item_id):null;
    return tableOrders.editLine(items,String(req.params.line),{qty:req.body?.qty,free:req.body?.free,reason:req.body?.reason,note:req.body?.note,item});
  });
}));
/* 換桌／併桌：把這桌（未結帳品項＋已結帳的單）搬到另一桌；目標桌已開著就併桌。
   移到外帶：body {takeout:true}，自動取 W01–W99 最小空號（不併單）。不能直接指定 W 號 */
app.post('/api/admin/orders/sessions/:id/move',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  const toTakeout=req.body?.takeout===true;
  let table=toTakeout?'':tableOrders.cleanText(req.body?.table_no,8).toUpperCase();
  if(!toTakeout&&!tableOrders.TABLE_RE.test(table))return res.status(400).json({error:'桌號只能用英數字與 -，最長 8 字。'});
  if(!toTakeout&&tableOrders.isTakeout(table))return res.status(400).json({error:'W01–W99 是外帶單號，請改用「移到外帶」。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const src=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!src||src.status!=='open'){await client.query('ROLLBACK');return res.status(404).json({error:'找不到這桌。'});}
    if(toTakeout&&tableOrders.isTakeout(src.table_no)){await client.query('ROLLBACK');return res.status(400).json({error:'已經是外帶單了。'});}
    if(src.table_no===table){await client.query('ROLLBACK');return res.status(400).json({error:'已經在這桌了。'});}
    if(!tableOrders.sessionClosableByVenues(src,venues)){await client.query('ROLLBACK');return res.status(403).json({error:'這桌含有其他品牌品項，請由言文字管理員換桌。'});}
    if(toTakeout){
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`,['table:takeout']);   // 與「＋ 外帶」開單同一把鎖，避免搶到同一個 W 號
      const used=new Set((await client.query("SELECT table_no FROM table_sessions WHERE status='open' AND table_no ~ '^W[0-9]{2}$'")).rows.map(r=>r.table_no));
      table=tableOrders.nextTakeoutTable(used);
      if(!table){await client.query('ROLLBACK');return res.status(409).json({error:'外帶單號已用完（W01–W99），請先清掉已完成的外帶單。'});}
    }
    const srcVenue=sessionVenueOf(src);   // 換桌／併桌只在同一品牌的桌之間（KK 11/10）
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`,[toTakeout?'table:'+table:tableLock(table,srcVenue)]);
    const dst=pickVenueSession((await client.query("SELECT * FROM table_sessions WHERE table_no=$1 AND status='open' ORDER BY created_at DESC FOR UPDATE",[table])).rows,srcVenue);
    if(dst&&!tableOrders.sessionClosableByVenues(dst,venues)){await client.query('ROLLBACK');return res.status(403).json({error:'目標桌含有其他品牌品項，請由言文字管理員併桌。'});}
    if(posSpace.isSpaceSession(src)){   /* 空間入場單換位只能換到桌況上的空席位（KK 12/28） */
      const why=posSpace.moveCheck(src,table,{cfg:await spaceSettingsOf(srcVenue),venue:srcVenue,dst,toTakeout});
      if(why){await client.query('ROLLBACK');return res.status(409).json({error:why});}
      if(srcVenue==='STAY'&&posSpace.isAssignedSession(src))await posStay.move(client,src,table,uid('ts_'));
      await client.query('UPDATE table_sessions SET space=$2 WHERE id=$1',[src.id,JSON.stringify({...src.space,seat:table})]);
    }
    if(dst){
      await client.query('UPDATE table_sessions SET items=$2,pay_requests=$3,updated_at=now() WHERE id=$1',[dst.id,JSON.stringify(tableOrders.mergeItems(dst.items,src.items)),JSON.stringify([...(Array.isArray(dst.pay_requests)?dst.pay_requests:[]),...(Array.isArray(src.pay_requests)?src.pay_requests:[])].slice(-tableOrders.PAY_REQUEST_MAX))]);
      await client.query('UPDATE table_orders SET session_id=$2,table_no=$3 WHERE session_id=$1',[src.id,dst.id,table]);
      await client.query("UPDATE table_sessions SET status='closed',items='[]',updated_at=now() WHERE id=$1",[src.id]);
    }else{
      await client.query('UPDATE table_sessions SET table_no=$2,updated_at=now() WHERE id=$1',[src.id,table]);
      await client.query('UPDATE table_orders SET table_no=$2 WHERE session_id=$1',[src.id,table]);
    }
    await client.query('COMMIT');
    res.json({ok:true,from:src.table_no,table,merged:!!dst,takeout:toTakeout,id:dst?dst.id:src.id});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});if(e.status&&e.status<500)return spaceErr(res,e.status,e.message);throw e;}finally{client.release();}
}));
// POS 桌況「處理中」：在咖啡長按桌號標紅，長按已標紅桌號則清除；操作人員與所有 POS 同步。
app.post('/api/admin/orders/sessions/:id/handling',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  const s=(await q("SELECT id,table_no,venue,items,handling_staff_id FROM table_sessions WHERE id=$1 AND status='open'",[req.params.id])).rows[0];
  if(!s||!tableOrders.orderVisibleToVenues(s,posScope(req)))return res.status(404).json({error:'找不到這桌。'});
  if(s.venue!=='CAFE')return res.status(403).json({error:'只有在咖啡桌況可標示處理中。'});
  const operator=await resolveOperator(req,req.body?.operator_id);
  if(!operator)return res.status(400).json({error:'請先輸入 4 位數識別碼，才可標示處理中。'});
  const handling=!s.handling_staff_id;
  await q('UPDATE table_sessions SET handling_staff_id=$2,handling_staff_name=$3,updated_at=now() WHERE id=$1',[s.id,handling?operator.id:null,handling?operator.name:null]);
  res.json({ok:true,table:s.table_no,handling:handling?{id:operator.id,name:operator.name}:null});
}));
// POS 設定來客人數（客人端不填，統一由現場人員在 POS 點選）
app.post('/api/admin/orders/sessions/:id/party',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  const s=(await q("SELECT id,party_votes,items FROM table_sessions WHERE id=$1 AND status='open'",[req.params.id])).rows[0];if(!s||!tableOrders.orderVisibleToVenues(s,posScope(req)))return res.status(404).json({error:'找不到這桌。'});
  let votes;try{votes=tableOrders.partySetByPos(s.party_votes,req.body?.party_size,req.body?.kids,req.body?.foreign);}catch(e){return res.status(e.status||400).json({error:e.message});}
  await q('UPDATE table_sessions SET party_votes=$2,updated_at=now() WHERE id=$1',[s.id,JSON.stringify(votes)]);
  res.json({ok:true,party_size:tableOrders.partySize(votes),kids:tableOrders.partyKids(votes),foreign:tableOrders.partyForeign(votes)});
}));
// POS 通知客人（KK 11/7）：餐點要等、售完、請來取餐…或自訂文字；存 table_sessions.notices，觸發器推到客人點餐頁（SSE）
app.post('/api/admin/orders/sessions/:id/notice',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  const s=(await q("SELECT id,table_no,notices,items FROM table_sessions WHERE id=$1 AND status='open'",[req.params.id])).rows[0];if(!s||!tableOrders.orderVisibleToVenues(s,posScope(req)))return res.status(404).json({error:'找不到這桌。'});
  let r;try{r=guestNotices.add(s.notices,{id:uid('gn_'),kind:req.body?.kind,minutes:req.body?.minutes,text:req.body?.text,by:req.auth.operator_staff_name||actorOf(req.auth)||''});}catch(e){return res.status(e.status||400).json({error:e.message});}
  await q('UPDATE table_sessions SET notices=$2,updated_at=now() WHERE id=$1',[s.id,JSON.stringify(r.list)]);
  res.json({ok:true,table:s.table_no,notice:r.notice,text:guestNotices.textOf(r.notice)});
}));
// POS 關掉某筆結帳需求（客人改口、或已用別的方式處理）：只拿掉那一筆，品項不動
app.delete('/api/admin/orders/sessions/:id/pay-requests/:rid',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id)||!/^pr_[a-f0-9]{12}$/.test(req.params.rid))return res.status(404).json({error:'找不到這筆結帳需求。'});
  const s=(await q("SELECT id,items,pay_requests FROM table_sessions WHERE id=$1 AND status='open'",[req.params.id])).rows[0];if(!s||!tableOrders.orderVisibleToVenues(s,posScope(req)))return res.status(404).json({error:'找不到這桌。'});
  const next=tableOrders.prunePayRequests(s.pay_requests,s.items).filter(r=>r.id!==req.params.rid);
  await q('UPDATE table_sessions SET pay_requests=$2 WHERE id=$1',[s.id,JSON.stringify(next)]);
  res.json({ok:true,pay_requests:tableOrders.payRequestsView(next,s.items)});
}));
function linepayOfflineStatus(){
  const c=linepayOffline.configuration(process.env),blockers=[...c.blockers];
  // Sandbox must never turn real restaurant bills into fake revenue.
  if(c.mode==='sandbox')blockers.push('sandbox 僅供隔離測試；正式 POS 不可用測試付款沖銷帳單');
  return {enabled:!blockers.length,mode:c.mode||null,blockers};
}
const linepayPosService=linepayOffline.createService({pool,uid,env:process.env,api:linepayOffline.createClient({env:process.env,fetcher:(...args)=>fetch(...args)}),...require('./lib/linepay-pos').createHooks({tableOrders,contentValue,resolveOperator,activePaymentCodes,registersOpenMap,posRegister,ezpayInvoice,actorOf,uid})});
async function linepayPosAction(action,req,res){
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  if(['prepare','pay'].includes(action)&&!linepayOfflineStatus().enabled)return res.status(503).json({error:linepayOfflineStatus().blockers.join('；')});
  try{
    const out=await linepayPosService[action](req.params.id,req.auth,req.body||{});
    if(out.state==='settled'&&out.result?.order_id){
      const o=(await q('SELECT * FROM table_orders WHERE id=$1',[out.result.order_id])).rows[0];
      if(o){
        // Only the transaction winner can issue. Replays/read recovery never reissue an invoice.
        if(out.settled_now){o.service_charge=o.payer?.service_charge||null;o.invoice=await storeInvoiceResult(o,o.invoice);}
        out.order=o;out.result={...out.result,invoice:o.invoice};
      }
    }
    delete out.settled_now;res.set('Cache-Control','no-store');res.json(out);
  }catch(e){if(e.status)return res.status(e.status).json({error:e.message});throw e;}
}
app.post('/api/admin/orders/sessions/:id/linepay/prepare',auth,adminOnly,requireDb,wrap((req,res)=>linepayPosAction('prepare',req,res)));
app.post('/api/admin/orders/sessions/:id/linepay/pay',rateLimit({max:10}),auth,adminOnly,requireDb,wrap((req,res)=>linepayPosAction('pay',req,res)));
app.post('/api/admin/orders/sessions/:id/linepay/check',rateLimit({max:30}),auth,adminOnly,requireDb,wrap((req,res)=>linepayPosAction('check',req,res)));
app.post('/api/admin/orders/sessions/:id/linepay/cancel',auth,adminOnly,requireDb,wrap((req,res)=>linepayPosAction('cancel',req,res)));
/* ---- POS 線上刷卡 QR（lib/pos-card-qr.js，KK 11/17）：等等空間／約書旅櫃檯建 Stripe Checkout、mPOP 印 QR 給客人掃碼刷卡。
   金額由伺服器以未付品項原價重算；入帳（webhook 或 POS 輪詢 /check）以 Stripe session id 冪等，桌次已變動就不入帳並 LINE 通知員工退款 ---- */
const posCardQr=require('./lib/pos-card-qr');
const onlineRefund=require('./lib/online-refund');
const spaceRefund=require('./lib/space-refund');
const cardQrGet=async(sid,client)=>{const v=(await (client||{query:q}).query('SELECT value FROM site_content WHERE key=$1',[posCardQr.key(sid)])).rows[0]?.value;try{return v?JSON.parse(v):null;}catch{return null;}};
const cardQrDel=(sid,client)=>(client||{query:q}).query('DELETE FROM site_content WHERE key=$1',[posCardQr.key(sid)]);
/* Stripe webhook only confirms the payment.  The cashier still completes the sale from the POS,
   so the displayed receivable stays unchanged until they press 收款. */
async function markPosCardQrPaid(session){
  const meta=session&&session.metadata;
  if(!meta||meta.kind!==posCardQr.KIND||session.payment_status!=='paid'||!meta.session_id)return {ignored:true};
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[meta.session_id])).rows[0];
    const pend=s?await cardQrGet(s.id,client):null;
    const m=posCardQr.matches(s,{...meta,lines:pend&&pend.cs===session.id?pend.lines.join(','):''},s?tableOrders.billable(s.items||[]):[],session);
    if(!m.ok){await client.query('ROLLBACK');lineService.notifyStaff(`⚠️ ${meta.table||''} 線上刷卡 QR 已收款 NT$${m.amountPaid}，但這桌已結帳／品項已變動，請到 Stripe 後台退款。`);return {mismatch:true};}
    const intent=typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id||null;
    pend.state='paid';pend.payment_intent=intent||'';pend.paid_at=new Date().toISOString();
    await client.query('UPDATE site_content SET value=$2,updated_at=now() WHERE key=$1',[posCardQr.key(s.id),JSON.stringify(pend)]);
    await client.query('COMMIT');return {paid:true,pending:pend};
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
async function fulfillPosCardCheckout(session){
  const meta=session&&session.metadata;
  if(!meta||meta.kind!==posCardQr.KIND||session.payment_status!=='paid'||!meta.session_id)return {ignored:true};
  const intent=typeof session.payment_intent==='string'?session.payment_intent:session.payment_intent?.id||null;
  const client=await pool.connect();let out;
  try{await client.query('BEGIN');
    const dup=(await client.query("SELECT * FROM table_orders WHERE payer->>'stripe_session'=$1",[session.id])).rows[0];
    if(dup){await client.query('COMMIT');return {already:true,order_id:dup.id,order:dup,table:dup.table_no};}
    const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[meta.session_id])).rows[0];
    const pend=s?await cardQrGet(s.id,client):null;
    const m=posCardQr.matches(s,{...meta,lines:pend&&pend.cs===session.id?pend.lines.join(','):''},s?tableOrders.billable(s.items||[]):[],session);
    if(!m.ok){await client.query('ROLLBACK');
      console.error(`[pos-card-qr] 已收款但無法入帳：session=${session.id} pi=${intent} ts=${meta.session_id} amount=${m.amountPaid}`);
      lineService.notifyStaff(`⚠️ ${meta.table||''} 線上刷卡 QR 已收款 NT$${m.amountPaid}，但這桌已結帳／品項已變動，未入帳。請到 Stripe 後台退款（${intent||session.id}）`);
      return {mismatch:true};}
    const orderId=uid('to_'),now=new Date().toISOString();
    const payer={method:'stripe',name:'現場',online:true,card_qr:true,stripe_session:session.id,payment_intent:intent,operator_id:pend.operator_id||undefined,operator_name:pend.operator_name||undefined,staff:pend.staff||undefined,source:pend.source||undefined};
    const fresh=new Set(m.lines.filter(l=>!l.placed_at).map(l=>l.line));
    const lines=m.lines.map(l=>({...l,order_id:orderId})),items=tableOrders.settleItems(s.items,m.lines,orderId);
    const sp=s.space&&typeof s.space==='object'?s.space:null,spaceStart=!!(sp&&!sp.in_at&&m.lines.some(l=>l.space_role==='plan'));
    if(s.venue==='STAY'&&s.space)await posStay.checkSale(client,s,m.lines,Date.parse(now));
    const spaceNow=spaceStart?{...sp,in_at:now}:sp,held=!!(spaceNow&&!spaceNow.out_at);
    const closed=tableOrders.unpaid(items).length===0;
    await client.query('INSERT INTO table_orders(id,session_id,table_no,items,amount,payer,invoice,status,done_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[orderId,s.id,s.table_no,JSON.stringify(lines),m.amountPaid,JSON.stringify(payer),JSON.stringify(pend.invoice||{}),closed?'done':'paid',closed?new Date():null]);
    if(closed)await client.query("UPDATE table_orders SET status='done',done_at=now() WHERE session_id=$1 AND status IN ('paid','ready')",[s.id]);
    await client.query('UPDATE table_sessions SET items=$2,status=$3,space=$4,updated_at=now() WHERE id=$1',[s.id,JSON.stringify(items),closed&&!held?'closed':'open',spaceNow?JSON.stringify(spaceNow):null]);
    await chargeAppRedeems(client,lines.filter(l=>fresh.has(l.line)));
    await stockConsume(client.query.bind(client),lines.filter(l=>fresh.has(l.line)));
    await inventoryConsume(client.query.bind(client),lines.filter(l=>fresh.has(l.line)),{ref_id:orderId,actor:pend.operator_name||'線上刷卡 QR'});
    await cardQrDel(s.id,client);
    await client.query('COMMIT');
    const order={id:orderId,session_id:s.id,table_no:s.table_no,items:lines,amount:m.amountPaid,payer,status:closed?'done':'paid',paid_at:now};
    order.invoice=await storeInvoiceResult(order,pend.invoice||{});
    const planMin=items.filter(l=>l.space_role==='plan'&&!l.cancelled&&!l.credit_of).reduce((a,l)=>a+(Number(l.space_minutes)||0),0);
    out={ok:true,settled_now:true,order_id:orderId,order,table:s.table_no,closed:closed&&!held,
      space_started:spaceStart?{paid_at:now,in_at:now,due_at:planMin>0?new Date(Date.parse(now)+planMin*60000).toISOString():null,seat:spaceNow.seat||s.table_no,headcount:spaceNow.headcount||1,hourly_id:posSpace.stayHourId(items),plan:m.lines.filter(l=>l.space_role==='plan').map(l=>l.zh).join('、')}:undefined};
    lineService.notifyStaff(`💳 ${s.table_no} 線上刷卡 QR 已付款 NT$${m.amountPaid}（Stripe）`);
  }catch(e){await client.query('ROLLBACK').catch(()=>{});if(e.code==='23505')return {already:true};throw e;}finally{client.release();}
  return out;
}
const cardQrView=p=>p?{id:p.cs,url:p.url,amount:p.amount,venue:p.venue,table:p.table,expires_at:p.expires_at,created_at:p.created_at,state:p.state||'open'}:null;
/* 建立（或沿用同金額、未過期的）付款 QR */
app.post('/api/admin/orders/sessions/:id/card-qr',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  if(!stripe)return res.status(503).json({error:'線上刷卡尚未開通（Stripe 未設定）。'});
  const venues=posScope(req);
  if(!posCardQr.enabledFor(venues))return res.status(403).json({error:'線上刷卡 QR 只開放等等空間、約書旅 POS。'});
  const s=(await q("SELECT * FROM table_sessions WHERE id=$1 AND status='open'",[req.params.id])).rows[0];
  if(!s)return res.status(404).json({error:'找不到這桌或已結束。'});
  let qt;try{qt=posCardQr.quote(tableOrders.billable(s.items||[]),venues);posRegister.checkoutAllowed(qt.lines,await registersOpenMap(null,tableOrders.MenuLib.businessDay()),{strict:true});}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(s.venue==='STAY'&&s.space&&!s.space.in_at&&posSpace.isAssignedSession(s)){
    const ticket=posSpace.planLines(s.items)[0];
    if(s.space.kiosk_hold)return spaceErr(res,409,'自助機有付款進行中，請先完成或取消。');
    try {
      if(ticket?.item_id!==posSpace.STAY_PLAN_ITEMS.assigned_month)posStay.validateTicket(ticket,Date.now());
    }catch(e){if(e.status)return spaceErr(res,e.status,e.message);throw e;}
  }
  const lineIds=qt.lines.map(l=>l.line);
  const prev=await cardQrGet(s.id);
  if(prev&&Date.parse(prev.expires_at)>Date.now()+60000){
    const cs=await stripe.checkout.sessions.retrieve(prev.cs).catch(()=>null);
    if(cs?.payment_status==='paid'){const r=await markPosCardQrPaid(cs);return res.status(409).json({error:r.mismatch?'客人已付款，但品項已變動，請到 Stripe 退款。':'這桌已線上付款完成，請重新整理。'});}
    if(cs?.status==='open'&&prev.amount===qt.amount&&prev.lines.join(',')===lineIds.join(','))return res.json({...cardQrView(prev),reused:true});
    if(cs?.status==='open')await stripe.checkout.sessions.expire(prev.cs).catch(()=>{});
  }
  let invoice;try{invoice=ezpayInvoice.invoiceForm(req.body?.invoice||{});}catch(e){return res.status(e.status||400).json({error:e.message});}
  const operator=await resolveOperator(req,req.body?.operator_id);
  const expires=Math.floor(Date.now()/1000)+posCardQr.EXPIRE_MIN*60,home=qt.venue==='REST'?'https://restbook.emoji.tw/':'https://staysquare.emoji.tw/';
  const cs=await stripe.checkout.sessions.create({
    mode:'payment',payment_method_types:['card'],
    line_items:[{price_data:{currency:'twd',product_data:{name:posCardQr.productName(qt.venue,s.table_no),description:qt.lines.map(l=>`${l.zh} ×${l.qty}`).join('、').slice(0,480)},unit_amount:qt.amount*100},quantity:1}],
    expires_at:expires,success_url:home+'?card_paid=1',cancel_url:home,
    metadata:{kind:posCardQr.KIND,session_id:s.id,table:s.table_no,venue:qt.venue,amount:String(qt.amount)},
  });
  const pend={cs:cs.id,url:cs.url,amount:qt.amount,venue:qt.venue,table:s.table_no,lines:lineIds,invoice,source:tableOrders.cleanText(req.body?.source,20)||'',operator_id:operator?.id||'',operator_name:operator?.name||'',staff:actorOf(req.auth)||'',created_at:new Date().toISOString(),expires_at:new Date(expires*1000).toISOString()};
  await q('INSERT INTO site_content(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()',[posCardQr.key(s.id),JSON.stringify(pend)]);
  res.json(cardQrView(pend));
}));
/* 查付款結果：已付→入帳回 settled＋order；過期→清掉；其他→open */
app.post('/api/admin/orders/sessions/:id/card-qr/check',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  if(!stripe)return res.status(503).json({error:'Stripe 未設定。'});
  res.set('Cache-Control','no-store');
  const pend=await cardQrGet(req.params.id);
  const done=(await q("SELECT * FROM table_orders WHERE session_id=$1 AND payer->>'card_qr'='true' ORDER BY paid_at DESC LIMIT 1",[req.params.id])).rows[0];
  if(!pend){if(done&&req.body?.id&&done.payer?.stripe_session===req.body.id)return res.json({state:'settled',order:done,already:true});return res.json({state:'none'});}
  const cs=await stripe.checkout.sessions.retrieve(pend.cs);
  if(cs.payment_status==='paid'){const r=await markPosCardQrPaid(cs);if(r.mismatch)return res.json({state:'review',error:'客人已付款，但品項已變動，未入帳；已通知員工到 Stripe 退款。'});return res.json({state:'paid'});}
  if(cs.status==='expired'){await cardQrDel(req.params.id);return res.json({state:'expired'});}
  res.json(cardQrView(pend));
}));
/* POS cashier confirmation after a Stripe payment: this is the only point that creates the order. */
app.post('/api/admin/orders/sessions/:id/card-qr/complete',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  if(!stripe)return res.status(503).json({error:'Stripe 未設定。'});
  const venues=posScope(req);if(!posCardQr.enabledFor(venues))return res.status(403).json({error:'線上刷卡 QR 只開放等等空間、約書旅 POS。'});
  const pend=await cardQrGet(req.params.id);if(!pend)return res.status(409).json({error:'找不到已付款的線上刷卡。'});
  const cs=await stripe.checkout.sessions.retrieve(pend.cs);
  if(cs.payment_status!=='paid')return res.status(409).json({error:'尚未確認刷卡完成。'});
  let r;
  try { r=await fulfillPosCardCheckout(cs); }
  catch(e){
    if(e.status&&e.status<500)return spaceErr(res,e.status,'客人已付款，請勿重複收款。'+e.message+'請先至 Stripe 處理退款。');
    throw e;
  }
  if(r.mismatch)return res.status(409).json({error:'客人已付款，但品項已變動，請到 Stripe 退款。'});
  if(!r.order)return res.status(409).json({error:'這筆線上刷卡已完成入帳。'});
  res.json({ok:true,order_id:r.order_id,amount:r.order.amount,method:'stripe',closed:r.closed,remaining:0,invoice:r.order.invoice,space_started:r.space_started});
}));
/* 取消：讓 Stripe 付款頁失效（客人掃了也付不了）；已付款只能回結帳完成入帳 */
app.post('/api/admin/orders/sessions/:id/card-qr/cancel',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  if(!stripe)return res.status(503).json({error:'Stripe 未設定。'});
  const pend=await cardQrGet(req.params.id);if(!pend)return res.json({state:'none'});
  const cs=await stripe.checkout.sessions.retrieve(pend.cs);
  if(cs.payment_status==='paid'){const r=await markPosCardQrPaid(cs);return res.status(409).json({state:'paid',error:r.mismatch?'客人已付款，但品項已變動，請到 Stripe 退款。':'客人已付款，請回結帳頁按收款完成入帳。'});}
  if(cs.status==='open')await stripe.checkout.sessions.expire(pend.cs);
  await cardQrDel(req.params.id);res.json({state:'cancelled'});
}));
app.post('/api/admin/orders/sessions/:id/checkout',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const menuAll=tableOrders.menuIndex(await contentValue('menu'),undefined,{all:true});
  const operator=await resolveOperator(req,req.body?.operator_id);
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!s||s.status!=='open'){await client.query('ROLLBACK');return res.status(s?409:404).json({error:s?'這桌已結束。':'找不到這桌。'});}
    if((await client.query("SELECT id FROM linepay_payments WHERE session_id=$1 AND state NOT IN ('failed','cancelled','settled')",[s.id])).rows.length){await client.query('ROLLBACK');return res.status(423).json({error:'LINE Pay 原交易待確認，請查詢原交易，勿改用其他方式收款。'});}
    if((await client.query('SELECT value FROM site_content WHERE key=$1',['card_qr:'+s.id])).rows.length){await client.query('ROLLBACK');return res.status(423).json({error:'這桌有線上刷卡 QR 等客人付款中，請先在「線上刷卡」取消 QR，再改用其他方式收款。'});}
    let memberUser=null;
    const memberTicket=String(req.body?.member_ticket||'').trim(),cardTok=memberTicket?'':String(req.body?.member_token||'').trim(),phoneRaw=String(req.body?.member_phone||'').trim(),memberIdRaw=String(req.body?.member_id||'').trim().slice(0,64);
    if(memberTicket){const t=verifyToken(memberTicket,{purpose:'pos-member'});if(!t||typeof t.sub!=='string'||(t.sid&&t.sid!==s.id)){await client.query('ROLLBACK');return res.status(400).json({error:'會員驗證無效，請重新掃會員卡。'});}memberUser=(await client.query('SELECT id,name,phone,phone_e164,member_tag FROM users WHERE id=$1',[t.sub])).rows[0];if(!memberUser){await client.query('ROLLBACK');return res.status(404).json({error:'找不到這位會員。'});}}
    else if(cardTok){const p=verifyAccessToken(cardTok,process.env.ACCESS_QR_SECRET||SECRET);if(!p||p.plan!=='yan-card'){await client.query('ROLLBACK');return res.status(400).json({error:'會員卡無效或過期。'});}memberUser=(await client.query('SELECT id,name,phone,phone_e164,member_tag FROM users WHERE id=$1',[p.sub])).rows[0];if(!memberUser){await client.query('ROLLBACK');return res.status(404).json({error:'找不到這位會員。'});}}
    else if(memberIdRaw){memberUser=(await client.query('SELECT id,name,phone,phone_e164,member_tag FROM users WHERE id=$1',[memberIdRaw])).rows[0];if(!memberUser){await client.query('ROLLBACK');return res.status(404).json({error:'找不到這位會員。'});}}
    else if(phoneRaw){try{memberUser=await findOrCreateMemberByPhone(client,phoneRaw,req.body?.name);}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}}
    // 掃會員條碼（或 member_id，來自掃碼那一步）才算驗證過身分：只有驗證過、且會籍有效的會員才套會籍價、才能用點數折抵；只報手機只累點
    let verified=!!(cardTok||memberIdRaw)||!!memberTicket,memberActive=verified&&memberUser?(await memberAccessFor(memberUser.id)).active:false;
    /* 身分折扣（KK 11/19）：前端只送 discount:{tag}，折數由伺服器依會員標籤決定；身分折扣不疊會籍價 */
    let tagDisc=null;if(req.body?.discount&&req.body.discount.tag){try{tagDisc=memberTags.tagDiscount(req.body.discount.tag,memberUser,verified);}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}}
    if(tagDisc){req.body.discount=tagDisc;memberActive=false;}
    if(!tableOrders.MenuLib.HUB_PRICE_ON)memberActive=false;/* 聚落價暫停（KK 11/23）：不套價、payer.member 記 false */
    if(req.body?.redeem_lines?.length&&!verified){await client.query('ROLLBACK');return res.status(400).json({error:'點數兌換請先掃會員條碼確認身分。'});}
    let out,invoice,regWarn='',yanOut={earned:0,redeemed:0,balance:0},walletOut=null;try{out=tableOrders.posCheckout(s.items,{...req.body,member:memberActive,staff:actorOf(req.auth)||'',operator},menuAll,await activePaymentCodes(posPaymentMethods.groupsOf(venues||posRegister.sessionVenues(s))),{table:s.table_no,sentOnly:true});invoice=ezpayInvoice.invoiceForm(req.body?.invoice||{});
      // 開關帳：品項所屬品牌今天的帳要開著（關帳後不能再結；沒開帳時超管放行但回警告，子帳號擋）
      regWarn=posRegister.checkoutAllowed(out.lines,await registersOpenMap(client,tableOrders.MenuLib.businessDay()),{strict:!!venues}).warning;
    }catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}
    if(!out.lines.every(l=>tableOrders.itemInVenues(l,venues))){await client.query('ROLLBACK');return res.status(403).json({error:'這桌含有其他品牌品項，請只勾選自己店別的品項結帳，或由言文字管理員處理。'});}
    if(memberUser){out.payer={...out.payer,member:memberActive,member_id:memberUser.id,member_phone:memberUser.phone_e164||memberUser.phone||''};}
    // 會員錢包折抵（KK 12/10）：只有掃卡／桌邊登入驗證過的會員才能用；折抵額須由伺服器核對應付與餘額
    const walletAmt=tableOrders.walletPaid(out.payer,out.amount);
    const walletVerified=!!(memberTicket||cardTok)&&memberUser?.id===out.payer?.member_id || !!memberIdRaw&&Array.isArray(s.members)&&s.members.some(m=>m.id===memberIdRaw);
    if(walletAmt>0&&!(memberUser&&walletVerified)){await client.query('ROLLBACK');return res.status(400).json({error:'錢包折抵請先掃會員條碼確認身分。'});}
    const orderId=uid('to_');
    // 櫃檯點的視同已送單（KK 11/7）：結帳時還沒送單的餐點補上送單（ticket＋placed_at），進出單佇列印出餐單＋帳本夾點餐明細；平均分攤預收不送
    const fresh=new Set(out.lines.filter(l=>!l.placed_at).map(l=>l.line));
    if(!out.credit){const tk=uid('tk_'),at=new Date().toISOString();out.lines=out.lines.map(l=>!l.placed_at&&!l.song&&!l.tip&&l.cat!=='SHOP'&&l.cat!=='BOOK'?{...l,ticket:tk,placed_at:at}:l);}
    const set=new Set(out.lines.map(l=>l.line)),orderLines=out.lines.map(l=>({...l,order_id:orderId})),items=tableOrders.settleItems(s.items,out.lines,orderId,out.credit);
    if(memberUser){try{yanOut=await applyYanForCheckout(client,{user:memberUser,orderId,amount:out.revenue,brand:(out.lines.find(l=>l.venue)||{}).venue||'',prepay:!!out.payer.prepay,redeemPoints:out.payer.yan_redeem_points});}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}if(yanOut.redeemed)out.payer={...out.payer,yan_redeemed:yanOut.redeemed,yan_earned:yanOut.earned};else out.payer={...out.payer,yan_earned:yanOut.earned};}
    if(walletAmt>0){try{walletOut=await applyWalletForCheckout(client,{user:memberUser,orderId,amount:walletAmt,brand:(out.lines.find(l=>l.venue)||{}).venue||''});}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}out.payer={...out.payer,wallet_paid:walletAmt};}
    // 桌邊送單且全部已出餐的品項，結帳時直接記為已取餐（不再回到出餐看板）；有還沒出的照舊進看板
    const served=out.lines.every(l=>l.served_at);
    await client.query('INSERT INTO table_orders(id,session_id,table_no,items,amount,payer,invoice,status,done_at,user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[orderId,s.id,s.table_no,JSON.stringify(orderLines),out.amount,JSON.stringify(out.payer),JSON.stringify(invoice||{}),served?'done':'paid',served?new Date():null,memberUser?.id||null]);
    // 整桌結清即清桌（內用離場結帳；外帶 KK 11/2：收款完就收掉單，W 號釋出）；分帳未結清、跨品牌權限照舊。
    // 空間入場單（KK 11/15）：收到方案款的當下開始計時；客人按離場前不清桌（先付費後計時）
    const sp=s.space&&typeof s.space==='object'?s.space:null,spaceStart=!!(sp&&!sp.in_at&&out.lines.some(l=>l.space_role==='plan'));
    const confirmedAt=Date.now();
    if(s.venue==='STAY'&&sp)await posStay.checkSale(client,s,out.lines,confirmedAt);
    const spaceNow=spaceStart?{...sp,in_at:new Date(confirmedAt).toISOString()}:sp;
    const closed=tableOrders.unpaid(items).length===0&&tableOrders.sessionClearableByVenues({items},venues);   /* 自動清桌要整桌沒草稿（KK 11/22）；草稿不收、只擋自動清桌，手動清桌照樣可清 */
    const held=!!(spaceNow&&!spaceNow.out_at);   // 空間入場單：客人在場內不清單（下面另外改回 open）
    if(closed)await client.query("UPDATE table_orders SET status='done',done_at=now() WHERE session_id=$1 AND status IN ('paid','ready')",[s.id]);
    await client.query('UPDATE table_sessions SET items=$2,status=$3,pay_requests=$4,updated_at=now() WHERE id=$1',[s.id,JSON.stringify(items),closed?'closed':'open',JSON.stringify(tableOrders.prunePayRequests(s.pay_requests,items))]);
    if(spaceStart||held)await client.query("UPDATE table_sessions SET space=$2,status='open' WHERE id=$1",[s.id,JSON.stringify(spaceNow)]);
    // 庫存：櫃檯直接結帳、沒先送單的品項（先結後做）在這裡依配方扣；已送單的品項送單時就扣過了
    try{await chargeAppRedeems(client,orderLines.filter(l=>fresh.has(l.line)));}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}
    await stockConsume(client.query.bind(client),orderLines.filter(l=>fresh.has(l.line)));
    await inventoryConsume(client.query.bind(client),orderLines.filter(l=>fresh.has(l.line)),{ref_id:orderId,actor:actorOf(req.auth)||''});
    await kitchenPrint.enqueue(client.query.bind(client),[{id:orderId,session_id:s.id,table_no:s.table_no,items:orderLines.filter(l=>fresh.has(l.line)&&l.ticket),status:'paid'}]);
    await client.query('COMMIT');
    const invoiceOut=await storeInvoiceResult({id:orderId,table_no:s.table_no,items:orderLines,amount:out.amount,payer:out.payer,discount:out.discount,service_charge:out.service},invoice);
    res.json({ok:true,order_id:orderId,amount:out.amount,subtotal:out.subtotal,discount:out.discount,service_charge:out.service||undefined,received:out.payer.received,change:out.payer.change,method:out.payer.method,payments:out.payer.payments,prepay:!!out.payer.prepay,member:out.payer.member,yan:memberUser?yanOut:undefined,wallet:walletOut||undefined,wallet_paid:walletAmt,payment_due:out.amount-walletAmt,member_created:!!memberUser?.created,closed:closed&&!held,remaining:tableOrders.sum(tableOrders.billable(items)),invoice:invoiceOut,warning:regWarn||undefined,space_started:spaceStart?{paid_at:new Date().toISOString(),in_at:spaceNow.in_at,due_at:(()=>{const m=items.filter(l=>l.space_role==='plan'&&!l.cancelled&&!l.credit_of).reduce((a,l)=>a+(Number(l.space_minutes)||0),0);return m>0?new Date(Date.parse(spaceNow.in_at)+m*60000).toISOString():null;})(),seat:spaceNow.seat||s.table_no,headcount:spaceNow.headcount||1,hourly_id:posSpace.stayHourId(items),plan:out.lines.filter(l=>l.space_role==='plan').map(l=>l.zh).join('、')}:undefined});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});if(e.status&&e.status<500)return spaceErr(res,e.status,e.message);throw e;}finally{client.release();}
}));
app.post('/api/admin/orders/:id/invoice/issue',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這筆出餐單。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const o=(await q('SELECT id,session_id,table_no,items,amount,status,invoice,payer FROM table_orders WHERE id=$1',[req.params.id])).rows[0];
  if(!o||!tableOrders.orderOwnedByVenues(o,venues))return res.status(404).json({error:'找不到這筆出餐單。'});
  if(o.status==='void')return res.status(409).json({error:'作廢的單不能補開發票。'});
  o.discount=o.payer?.discount||null;o.service_charge=o.payer?.service_charge||null;
  if(o.invoice?.status==='issued'){
    if(o.invoice.number)return res.json({ok:true,invoice:o.invoice});
    // ezPay 已開立但當時沒解析到號碼：用自訂編號＋金額查回來，不能重開（會重複開票）
    const cfg=invoiceCfg(o);
    if(!cfg)return res.status(503).json({error:noInvoiceCfg(o)});
    try{const synced=await ezpayInvoice.searchInvoice(cfg,o,o.invoice);await q('UPDATE table_orders SET invoice=$2 WHERE id=$1',[o.id,JSON.stringify(synced)]);return res.json({ok:true,invoice:synced,synced:true});}
    catch(e){return res.status(e.status||502).json({error:e.message});}
  }
  let invoice;try{invoice=ezpayInvoice.invoiceForm(req.body?.invoice&&Object.keys(req.body.invoice).length?req.body.invoice:o.invoice);}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(!invoice.requested)return res.status(400).json({error:'請先選擇發票類型。'});
  // 改開發票時新票開失敗：沿用那次的新自訂編號與被取代的舊票紀錄（原編號在 ezPay 已用過，不能再開）
  if(o.invoice?.merchant_order_no&&o.invoice?.replaced?.length)invoice={...invoice,merchant_order_no:o.invoice.merchant_order_no,replaced:o.invoice.replaced};
  try{const out=await storeInvoiceResult(o,invoice,{throwOnError:true});res.json({ok:true,invoice:out});}
  catch(e){res.status(e.status||502).json({error:e.message});}
}));
/* 改開發票（BOWEN 11/6：客人結完帳才說要統編）：同一張單作廢原 ezPay 發票，再以同金額開新發票（類型可換：紙本→統編等）。
 * 不動付款、品項、會員點數；新票用「原自訂編號＋R序號」避免與作廢的舊票撞號。舊票作廢後若新票開失敗，標 failed，查單會出現「補開發票」沿用同一新編號重試。
 * 整筆在訂單列鎖內做，連按兩次不會作廢兩次。跨發票期別（單月 1–2、3–4…）不能作廢，請改開折讓。 */
const invPeriod=t=>{const d=new Date(+new Date(t)+8*3600e3);return d.getUTCFullYear()*6+Math.floor(d.getUTCMonth()/2);};
app.post('/api/admin/orders/:id/invoice/reissue',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這筆出餐單。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const operator=await resolveOperator(req,req.body?.operator_id);
  let form;try{form=ezpayInvoice.invoiceForm(req.body?.invoice||{});}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(!form.requested)return res.status(400).json({error:'請選擇新發票的類型。'});
  let cfg;
  const client=await pool.connect();let committed=false;
  try{
    await client.query('BEGIN');
    const o=(await client.query('SELECT id,session_id,table_no,items,amount,status,invoice,payer,paid_at FROM table_orders WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!o||!tableOrders.orderOwnedByVenues(o,venues))return res.status(404).json({error:'找不到這筆出餐單。'});
    if(o.status==='void')return res.status(409).json({error:'作廢的單不能改開發票。'});
    if(o.invoice?.status!=='issued')return res.status(409).json({error:'這張單還沒有開立發票，請按「補開發票」。'});
    cfg=invoiceCfg(o);if(!cfg)return res.status(503).json({error:noInvoiceCfg(o)});
    if(!(Math.round(Number(ezpayInvoice.invoiceOrder(o).amount)||0)>0))return res.status(400).json({error:'0 元訂單不開立發票。'});
    if(invPeriod(o.invoice.issued_at||o.paid_at)!==invPeriod(Date.now()))return res.status(409).json({error:'原發票已跨期別（每兩個月一期），不能作廢改開，請到 ezPay 後台開折讓。'});
    o.discount=o.payer?.discount||null;o.service_charge=o.payer?.service_charge||null;
    let old=o.invoice;
    if(!old.number){try{old=await ezpayInvoice.searchInvoice(cfg,o,old);}catch(e){return res.status(e.status||502).json({error:e.message});}}
    const reason=tableOrders.cleanText(req.body?.reason,20)||'改開發票';
    // 先作廢舊票（ezPay 端已是作廢就直接往下開）；這步失敗就整筆不動
    if(old.status==='issued'){try{old=await ezpayInvoice.invalidInvoice(cfg,o,old,reason);}catch(e){return res.status(e.status||502).json({error:'原發票作廢失敗，沒有改開：'+e.message});}}
    const {result,invalid_result,replaced:prev,...oldKeep}=old;
    const replaced=[...(o.invoice.replaced||[]),{...oldKeep,voided_at:old.voided_at||new Date().toISOString(),void_reason:reason,by:actorOf(req.auth)||'',operator:operator?.name||''}].slice(-10);
    const base=String(old.merchant_order_no||o.id).replace(/[^A-Za-z0-9]/g,'').replace(/R\d+$/,'').slice(0,20);
    const invoice={...form,merchant_order_no:base+'R'+replaced.length,replaced};
    let next,ok=true;
    try{next={...(await ezpayInvoice.issueInvoice(cfg,o,invoice)),entity:invoiceEntity(o),replaced};}
    catch(e){ok=false;next={...invoice,provider:'ezpay',status:'failed',error:e.message,failed_at:new Date().toISOString()};}
    await client.query('UPDATE table_orders SET invoice=$2 WHERE id=$1',[o.id,JSON.stringify(next)]);
    await client.query('COMMIT');committed=true;
    if(!ok)return res.status(502).json({error:`原發票 ${old.number||''} 已作廢，但新發票開立失敗：${next.error}。請在查單按「補開發票」重試。`,invoice:next,voided:old.number||''});
    res.json({ok:true,invoice:next,voided:old.number||''});
  }finally{if(!committed)await client.query('ROLLBACK').catch(()=>{});client.release();}
}));
// 統編查抬頭（經濟部商工公開資料，公司→商業登記兩個資料集）；查不到或服務異常回 found:false，不擋開立
const UBN_CACHE=new Map();
async function lookupUbn(ubn){
  const hit=UBN_CACHE.get(ubn);if(hit&&Date.now()-hit.t<6*3600e3)return hit.v;
  const sets=['5F64D864-61CB-4D0D-8AD9-492047CC1EA6','426D5542-5F05-43EB-83F9-F1300F14E1F1'];
  const fields=['Company_Name','Business_Name'];let v={found:false},failed=false;
  for(let i=0;i<sets.length&&!v.found;i++){
    try{
      const r=await fetch(`https://data.gcis.nat.gov.tw/od/data/api/${sets[i]}?$format=json&$filter=${i?'President_No':'Business_Accounting_NO'}%20eq%20${ubn}&$skip=0&$top=1`,{signal:AbortSignal.timeout(6000)});
      const rows=await r.json().catch(()=>[]);const row=Array.isArray(rows)?rows[0]:null;
      if(row&&row[fields[i]])v={found:true,name:String(row[fields[i]]),status:row.Company_Status_Desc||row.Business_Current_Status_Desc||''};
    }catch{failed=true;}
  }
  if(!v.found&&failed)return {found:false,error:true};
  UBN_CACHE.set(ubn,{t:Date.now(),v});return v;
}
app.get('/api/admin/orders/company-lookup/:ubn',auth,adminOnly,wrap(async(req,res)=>{
  const ubn=String(req.params.ubn||'');if(!/^\d{8}$/.test(ubn))return res.status(400).json({error:'統編需為 8 碼數字。'});
  res.set('Cache-Control','no-store');res.json(await lookupUbn(ubn));
}));
app.post('/api/admin/pos/drawer-events',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const body=req.body||{},key=body.event_key,kind=body.kind;
  const reason=tableOrders.cleanText(body.reason,200);
  if(typeof key!=='string'||!key.trim()||key.length>200||!['checkout','refund','manual','register'].includes(kind)||!reason)return res.status(400).json({error:'請提供有效的開錢櫃事件與原因。'});
  const operator=await resolveOperator(req,body.operator_id);
  if((kind==='manual'||body.operator_id)&&!operator)return res.status(400).json({error:'請先選擇有效的操作人員。'});
  let order=null;
  if(kind==='register'){
    // 開帳放零用金：帳本須存在、看得到、尚未關帳；事件代碼固定 register:<帳本 id>
    const rid=String(body.register_id||'');
    if(!/^rg_[a-z0-9]{16}$/.test(rid)||key!==`register:${rid}`||body.order_id!=null||body.line!=null)return res.status(400).json({error:'開帳開錢櫃須指定帳本。'});
    const reg=(await q('SELECT id,venue,closed_at FROM pos_registers WHERE id=$1',[rid])).rows[0];
    const venues=tableOrders.visibleVenues(req.auth.brands);
    if(!reg||(venues&&!venues.includes(reg.venue)))return res.status(404).json({error:'找不到這本帳。'});
    if(reg.closed_at)return res.status(409).json({error:'這本帳已關帳。'});
  }else if(kind!=='manual'){
    if(!ORDER_ID_RE.test(String(body.order_id||'')))return res.status(404).json({error:'找不到這筆出餐單。'});
    order=(await q('SELECT id,items,amount,status,payer FROM table_orders WHERE id=$1',[body.order_id])).rows[0];
    if(!order||!tableOrders.orderOwnedByVenues(order,tableOrders.visibleVenues(req.auth.brands)))return res.status(404).json({error:'找不到這筆出餐單。'});
    const payer=order.payer||{};
    if(kind==='checkout'){
      const cash=tableOrders.cashPaid(payer,order.amount);
      if(key!==`checkout:${order.id}`||body.line!=null||order.status==='void'||!(Number(order.amount)>0&&cash>0))return res.status(409).json({error:'這筆訂單沒有可開錢櫃的現金收款。'});
    }else{
      const line=body.line==null?null:String(body.line),expected=line===null?`refund:${order.id}`:`refund:${order.id}:${line}`;
      const cancelled=line===null?order.status==='void':order.items.some(l=>l.line===line&&l.cancelled);
      if(key!==expected||!cancelled||!(payer.drawer_refunds?.[key]>0))return res.status(409).json({error:'這筆訂單沒有已確認的現金退還請求。'});
    }
  }else if(!/^manual:[A-Za-z0-9_-]{8,128}$/.test(key)||body.order_id!=null||body.line!=null)return res.status(400).json({error:'手動開錢櫃須使用獨立事件代碼，且不可指定訂單或品項。'});
  const id=uid('de_');
  const inserted=(await q(`INSERT INTO pos_drawer_events(id,event_key,kind,order_id,line,reason,actor,operator_id,operator_name)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (event_key) DO NOTHING RETURNING id`,[id,key,kind,order?.id||null,body.line==null?null:String(body.line),reason,actorOf(req.auth)||'',operator?.id||null,operator?.name||null])).rows[0];
  const event=inserted||(await q('SELECT id FROM pos_drawer_events WHERE event_key=$1',[key])).rows[0];
  if(!event)throw Error('無法確認開錢櫃稽核紀錄。');
  res.json({ok:true,claimed:!!inserted,event_id:event.id});
}));
app.post('/api/admin/orders/:id/void',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這筆出餐單。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const client=await pool.connect();let committed=false;
  try{
  await client.query('BEGIN');
  // Match checkout/LINE Pay settlement lock order: session before order. The unlocked
  // lookup only locates the session; revalidate after both locks in case it moved.
  const ref=(await client.query('SELECT session_id FROM table_orders WHERE id=$1',[req.params.id])).rows[0];
  if(!ref)return res.status(404).json({error:'找不到這筆出餐單。'});
  const s=(await client.query('SELECT id,items,status FROM table_sessions WHERE id=$1 FOR UPDATE',[ref.session_id])).rows[0];
  const o=(await client.query('SELECT id,session_id,table_no,items,amount,status,payer,paid_at,tappay,invoice FROM table_orders WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
  if(!o||!tableOrders.orderOwnedByVenues(o,venues))return res.status(404).json({error:'找不到這筆出餐單。'});
  if(o.session_id!==ref.session_id)return res.status(409).json({error:'這筆訂單已換桌，請重新整理後再作廢。'});
  const ledgerVenue=tableOrders.voidLedgerVenue(o);
  if(!ledgerVenue||!o.paid_at)return res.status(409).json({error:'無法判定原帳本，不能作廢。'});
  const ledgerRows=(await client.query('SELECT id,venue,opened_at,closed_at FROM pos_registers WHERE venue=$1 AND opened_at<=$2 AND (closed_at IS NULL OR closed_at>$2) ORDER BY opened_at FOR UPDATE',[ledgerVenue,o.paid_at])).rows;
  if(!tableOrders.voidLedgerEligible(o,ledgerRows))return res.status(409).json({error:'原帳本已關帳或無法判定，不能作廢。'});
  // KK 12/19：原帳本沒關就能作廢，不分營業日與付款方式；線上付款一樣先退款、成功才作廢（下方 onlineRefund.refundOrder）
  let recoveredRefund=null;
  if(o.payer?.online_refund&&o.payer.online_refund.status!=='succeeded'&&!(o.payer.online_refund.provider==='tappay'&&(!o.payer.online_refund.status||o.payer.online_refund.status==='submitted'))){
    const prior=o.payer.online_refund;
    if(prior.provider==='stripe'&&prior.refund_id&&stripe&&o.payer.payment_intent){
      try{const found=await stripe.refunds.retrieve(prior.refund_id);const intent=typeof found?.payment_intent==='string'?found.payment_intent:found?.payment_intent?.id;
        if(found?.id===prior.refund_id&&found.status==='succeeded'&&found.currency==='twd'&&intent===o.payer.payment_intent&&Number.isInteger(found.amount)&&found.amount===Number(prior.amount)*100&&Number(prior.amount)===Number(o.amount)){
          recoveredRefund={...prior,status:'succeeded'};o.payer={...o.payer,online_refund:recoveredRefund};
        }
      }catch(_e){} /* 查詢失敗或結果不一致皆保守阻擋，絕不重送退款 */
    }
    if(!recoveredRefund)return res.status(409).json({error:'退款狀態尚未確認成功，請聯絡言文字管理員查核，勿重複退款。'});
  }
  // Keep the session lock until COMMIT/ROLLBACK so prepare cannot freeze the bill
  // after this check but before irreversible invoice search/invalidation calls.
  if((await client.query("SELECT id FROM linepay_payments WHERE session_id=$1 AND state NOT IN ('failed','cancelled','settled')",[o.session_id])).rows.length)return res.status(423).json({error:'LINE Pay 原交易待確認，請查詢原交易，勿變更帳單或作廢。'});
  let reason;try{reason=tableOrders.voidOrder(o,req.body?.reason);}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(s?.status==='open'&&s.items.some(l=>l.order_id===o.id&&l.stay_hour)&&s.items.some(l=>l.stay_credit!=null&&!l.cancelled))
    return res.status(409).json({error:'這筆超時費已折抵升級，請先取消升級品項。'});
  // 部分付款（預收）單：抵扣已經用在後面那張結帳單上就不能單獨作廢，要先作廢那張
  if(o.payer?.prepay){const sess=(await client.query('SELECT items FROM table_sessions WHERE id=$1',[o.session_id])).rows[0];if(sess&&(sess.items||[]).some(l=>l.credit_of===o.id&&l.order_id))return res.status(409).json({error:'這筆預收已抵扣在後面的結帳單，請先作廢那張單。'});}
  // 回到桌上：要在 ezPay 作廢「之前」確認同桌號沒有新開的一桌，否則回 409 時發票已作廢、本地卻沒作廢
  const wantReopen=!!(s&&s.status!=='open'&&req.body?.reopen===true&&!o.payer?.prepay);
  if(wantReopen){const busy=(await client.query("SELECT id FROM table_sessions WHERE table_no=$1 AND status='open' AND id<>$2 LIMIT 1",[s.table_no||o.table_no,s.id])).rows[0];
    if(busy)return res.status(409).json({error:`${o.table_no} 已經開了新的一桌，品項無法回到桌上；請改選「只作廢」，再到那桌加點。`});}
  // 線上刷卡自動退款（KK 11/17）：TapPay／Stripe 先全額退，成功才繼續作廢；之後任何一步失敗都先把退款紀錄存下來，重試不會重複退
  let onlineRefundRec=recoveredRefund;
  try{if(!onlineRefundRec)onlineRefundRec=await onlineRefund.refundOrder(o,{tappay:tableOrders.tappayConfig(),stripe,by:actorOf(req.auth)||''});}catch(e){return res.status(e.status||502).json({error:e.message});}
  const keepRefund=async(code,error,confirmed=true)=>{if(onlineRefundRec){await client.query("UPDATE table_orders SET payer=COALESCE(payer,'{}'::jsonb)||$2::jsonb WHERE id=$1",[o.id,JSON.stringify({online_refund:onlineRefundRec})]);await client.query('COMMIT');committed=true;error+=confirmed?'（已退款，請重新按作廢完成帳務）':'（請查核退款狀態，勿重複退款）';}return res.status(code).json({error,online_refund:onlineRefundRec||undefined});};
  if(onlineRefundRec&&onlineRefundRec.provider==='stripe'&&onlineRefundRec.status!=='succeeded')return await keepRefund(409,'退款尚未確認成功，訂單未作廢。',false);
  let nextInvoice=o.invoice||{};
  if(nextInvoice.status==='issued'){
    const cfg=invoiceCfg(o);
    if(!cfg)return await keepRefund(503,noInvoiceCfg(o).replace('。','，無法同步作廢已開立發票的訂單。'));
    // 已開立但沒記到號碼：先向 ezPay 查回號碼，再作廢
    if(!nextInvoice.number){try{nextInvoice=await ezpayInvoice.searchInvoice(cfg,o,nextInvoice);}catch(e){return await keepRefund(e.status||502,e.message);}}
    if(nextInvoice.status==='issued'){try{nextInvoice=await ezpayInvoice.invalidInvoice(cfg,o,nextInvoice,reason);}catch(e){return await keepRefund(e.status||502,e.message);}}
  }
  // 作廢＝這張單不計營收；品項退回未結帳（可重新結或清桌作廢），避免「作廢後想改付款方式」要重點一次
  const method=o.payer?.method||null;
  // 已取消品項退過的現金不能在整單作廢時重退；混合付款以原始實收扣累計退款核對。
  const cashOriginal=Array.isArray(o.payer?.payments)?o.payer.payments.filter(p=>p.method==='cash').reduce((n,p)=>n+(Number(p.amount)||0),0):tableOrders.cashPaid(o.payer,o.amount);
  const cashRefunded=Object.values(o.payer?.drawer_refunds||{}).reduce((n,v)=>n+(Number(v)||0),0);
  const cash_refund=req.body?.refund_cash===true?Math.max(0,cashOriginal-cashRefunded):0;
  const event_key=cash_refund>0?`refund:${o.id}`:undefined;
  const payer={...o.payer,...(event_key?{drawer_refunds:{...o.payer?.drawer_refunds,[event_key]:cash_refund}}:{}),...(onlineRefundRec?{online_refund:onlineRefundRec}:{})};
    const yan_refund={earn:0,redeem:0,...(await reverseYanForOrder(client,o.id)||{})};
    const wallet_refund=await reverseWalletForOrder(client,o.id);   // 僅回報本次實際退回的金額，已退品項不重複計算
    // App 掃碼兌換的品項（點數在送單時已扣）：品項不回桌就退點；回到桌上則維持扣點，之後清桌或重結由既有流程處理（KK 1/2）
    const backToTable=!!(s&&!o.payer?.prepay&&(wantReopen||s.status==='open'));
    if(!backToTable)yan_refund.redeem+=await refundAppRedeems(client,(o.items||[]).filter(l=>l.app_redeem));
    await client.query("UPDATE table_orders SET status='void',void_reason=$2,voided_by=$3,voided_at=now(),invoice=$4,payer=$5 WHERE id=$1",[o.id,reason,actorOf(req.auth)||'',JSON.stringify(nextInvoice),JSON.stringify(payer)]);
    // 退回未結帳：會員價還原為原價；贈送（comp_reason）維持贈送
    // 部分付款（預收）單作廢：這張單的「部分付款」行與桌上的「已預收」抵扣行一起拿掉，不退回未結帳
    // 已清桌的單：reopen=true 時把那一場重新打開、品項回到桌上重結（BOWEN 11/6）；同桌號已有新客人就不動，回 409
    let reopened=false;const backItems=s?JSON.stringify(o.payer?.prepay?s.items.filter(l=>l.order_id!==o.id&&l.credit_of!==o.id):s.items.map(l=>l.order_id!==o.id?l:l.comp_reason||l.app_redeem?{...l,order_id:null}:{...l,order_id:null,price:l.regular_price||l.price,regular_price:undefined,redeem_points:undefined})):null;
    if(wantReopen){
      await client.query("UPDATE table_sessions SET status='open',items=$2,updated_at=now() WHERE id=$1",[s.id,backItems]);reopened=true;
    }
    else if(s&&s.status==='open')await client.query('UPDATE table_sessions SET items=$2,updated_at=now() WHERE id=$1',[s.id,backItems]);
    await client.query('COMMIT');committed=true;
  res.json({ok:true,reason,method,cash_refund,wallet_refund:wallet_refund||undefined,yan_refund:yan_refund&&(yan_refund.earn||yan_refund.redeem)?yan_refund:undefined,event_key,online_refund:onlineRefundRec||o.payer?.online_refund||null,reopened,returned:!!(s&&!o.payer?.prepay&&(reopened||s.status==='open')),table_no:o.table_no});
  }finally{if(!committed)await client.query('ROLLBACK').catch(()=>{});client.release();}
}));
/* 取消已結帳單裡的單一品項（做不出來／客人退菜），不必作廢整張單：單價歸零、從單上金額扣除這項小計 */
/* 查單補入會員（KK 11/5）：body { member_id（會員列表點選） | phone | token, operator_id }；把會員綁到已結帳單、補累點（依實收扣掉打賞），不改金額／發票／會員價 */
app.post('/api/admin/orders/:id/member',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這筆出餐單。'});
  const venues=posScope(req);
  const operator=await resolveOperator(req,req.body?.operator_id);
  const token=String(req.body?.token||'').trim(),phoneRaw=String(req.body?.phone||'').trim();
  const memberId=String(req.body?.member_id||'').trim().slice(0,64);
  if(!token&&!phoneRaw&&!memberId)return res.status(400).json({error:'請選會員、輸入會員手機或掃會員條碼。'});
  const client=await pool.connect();let committed=false;
  try{
    await client.query('BEGIN');
    const o=(await client.query('SELECT id,session_id,items,amount,status,payer,paid_at,user_id FROM table_orders WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!o||!tableOrders.orderOwnedByVenues(o,venues))return res.status(404).json({error:'找不到這筆出餐單。'});
    try{tableOrders.attachMemberCheck(o);}catch(e){return res.status(e.status||400).json({error:e.message});}
    let user;
    if(memberId){/* 店員從會員列表搜尋點選（KK 11/5）；只累點、不套會員價，所以不需驗證身分 */user=(await client.query('SELECT id,name,phone,phone_e164 FROM users WHERE id=$1',[memberId])).rows[0];if(!user)return res.status(404).json({error:'找不到這位會員。'});}
    else if(token){const p=verifyAccessToken(token,process.env.ACCESS_QR_SECRET||SECRET);if(!p||p.plan!=='yan-card')return res.status(400).json({error:'會員卡無效或過期。'});user=(await client.query('SELECT id,name,phone,phone_e164 FROM users WHERE id=$1',[p.sub])).rows[0];if(!user)return res.status(404).json({error:'找不到這位會員。'});}
    else{try{user=await findOrCreateMemberByPhone(client,phoneRaw,req.body?.name);}catch(e){return res.status(e.status||400).json({error:e.message});}}
    const amount=(Number(o.amount)||0)-tableOrders.orderTip(o);
    const yanOut=await applyYanForCheckout(client,{user,orderId:o.id,amount,brand:(o.items||[]).find(l=>l.venue)?.venue||'',prepay:false});
    const payer={...(o.payer||{}),member_id:user.id,member_phone:user.phone_e164||user.phone||'',yan_earned:yanOut.earned,member_added:{at:new Date().toISOString(),by:actorOf(req.auth)||'',operator:operator?(operator.name||operator.id):''}};
    await client.query('UPDATE table_orders SET user_id=$2,payer=$3 WHERE id=$1',[o.id,user.id,JSON.stringify(payer)]);
    await client.query('COMMIT');committed=true;
    res.json({ok:true,member:{id:user.id,name:user.name,phone:payer.member_phone},earned:yanOut.earned,balance:yanOut.balance,created:!!user.created});
  }finally{if(!committed)await client.query('ROLLBACK').catch(()=>{});client.release();}
}));
/* 作廢單登記「已完成退款」（KK 11/17）：現場用刷卡機／LINE Pay／匯款等手動退完後按這裡，body { method, amount?, note?, operator_id }；只寫 payer.manual_refund，不動金額／帳本 */
app.post('/api/admin/orders/:id/refund-done',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這筆出餐單。'});
  const venues=posScope(req);
  const operator=await resolveOperator(req,req.body?.operator_id);
  const client=await pool.connect();let committed=false;
  try{
    await client.query('BEGIN');
    const o=(await client.query('SELECT id,items,amount,status,payer,paid_at FROM table_orders WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!o||!tableOrders.orderOwnedByVenues(o,venues))return res.status(404).json({error:'找不到這筆出餐單。'});
    let rec;try{rec=onlineRefund.manualRefund(o,req.body,{by:actorOf(req.auth)||'',operator});}catch(e){return res.status(e.status||400).json({error:e.message});}
    const payer={...(o.payer||{}),manual_refund:rec};
    await client.query('UPDATE table_orders SET payer=$2 WHERE id=$1',[o.id,JSON.stringify(payer)]);
    await client.query('COMMIT');committed=true;
    res.json({ok:true,manual_refund:rec});
  }finally{if(!committed)await client.query('ROLLBACK').catch(()=>{});client.release();}
}));
/* 更正已結帳單的付款方式（現場點錯）：body { method, operator_id }；只動 payer，不動金額／發票／品項 */
app.post('/api/admin/orders/:id/pay-method',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這筆出餐單。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const operator=await resolveOperator(req,req.body?.operator_id);
  const client=await pool.connect();let committed=false;
  try{
    await client.query('BEGIN');
    const o=(await client.query('SELECT id,items,amount,status,payer,paid_at,tappay FROM table_orders WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!o||!tableOrders.orderOwnedByVenues(o,venues))return res.status(404).json({error:'找不到這筆出餐單。'});
    const pregs=(await client.query('SELECT venue,day,opened_at,closed_at FROM pos_registers WHERE opened_at<=$1 AND (closed_at IS NULL OR closed_at>$1)',[o.paid_at])).rows.map(regDay);
    let payer;try{payer=tableOrders.changePayMethod(o,req.body?.method,{editable:posRegister.orderEditable(o,pregs),extraCodes:await activePaymentCodes(posPaymentMethods.groupsOf(venues||posRegister.sessionVenues({items:o.items,created_at:o.paid_at}))),by:actorOf(req.auth)||'',operator});}catch(e){return res.status(e.status||400).json({error:e.message});}
    await client.query('UPDATE table_orders SET payer=$2 WHERE id=$1',[o.id,JSON.stringify(payer)]);
    await client.query('COMMIT');committed=true;
    res.json({ok:true,payer});
  }finally{if(!committed)await client.query('ROLLBACK').catch(()=>{});client.release();}
}));
app.post('/api/admin/orders/:id/items/:line/void',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這筆出餐單。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const client=await pool.connect();let committed=false;
  try{
  await client.query('BEGIN');
  const o=(await client.query('SELECT id,items,amount,status,payer,paid_at,tappay,invoice FROM table_orders WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
  if(!o||!tableOrders.orderOwnedByVenues(o,venues))return res.status(404).json({error:'找不到這筆出餐單。'});
  const lregs=(await client.query('SELECT venue,day,opened_at,closed_at FROM pos_registers WHERE opened_at<=$1 AND (closed_at IS NULL OR closed_at>$1)',[o.paid_at])).rows.map(regDay);
  if(o.items.some(l=>l.line===String(req.params.line)&&(l.stay_hour||l.stay_credit!=null)))
    return res.status(409).json({error:'加時與折抵會影響入場時間，請改為作廢整張單。'});
  let out;try{out=tableOrders.voidOrderLine(o,String(req.params.line),req.body?.reason,Date.now(),{editable:posRegister.orderEditable(o,lregs)});}catch(e){return res.status(e.status||400).json({error:e.message});}
  const refund=Math.max(0,Number(o.amount)-out.amount),method=o.payer?.method||null;
  const walletMix=tableOrders.walletPaid(o.payer,o.amount)>0;
  let allocation=null;try{if(walletMix)allocation=tableOrders.allocateWalletRefund(o.payer,refund);}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(allocation&&(allocation.by_method.cash||0)>(Number(o.payer?.payment_refunds?.cash)||0)&&req.body?.refund_cash!==true)return res.status(400).json({error:'錢包餘額不足以退滿本品項；剩餘金額須退現金，請勾選退現金並開錢櫃。'});
  // 線上刷卡（TapPay／Stripe）取消品項＝自動部分退款，成功才改帳（KK 11/17）
  const refundKey=`line-${o.id}-${req.params.line}`;let onlineRefundRec=null;
  try{onlineRefundRec=await onlineRefund.refundPart(o,refund,refundKey,{tappay:tableOrders.tappayConfig(),stripe,by:actorOf(req.auth)||''});}catch(e){return res.status(e.status||502).json({error:e.message});}
  if(onlineRefundRec)o.payer={...o.payer,online_refunds:{...o.payer?.online_refunds,[refundKey]:onlineRefundRec}};
  if(out.service)o.payer={...o.payer,service_charge:out.service};
  const cash_refund=req.body?.refund_cash===true?(allocation?Math.max(0,(allocation.by_method.cash||0)-(Number(o.payer?.payment_refunds?.cash)||0)):Math.min(refund,tableOrders.cashPaid(o.payer,o.amount))):0,event_key=cash_refund>0?`refund:${o.id}:${req.params.line}`:undefined;
  // 錢包優先退、其餘來源依原付款分攤；同一交易更新流水及付款方式淨額，不能同時退超過品項應退額
  const wallet_refund=await refundWalletForLine(client,o,String(req.params.line),allocation?allocation.wallet:refund);
  // 會員點數（KK 1/2）：累點依剩餘實收重算；App 兌換的品項退回該品項點數；櫃檯兌換的品項退回其點數（重扣其餘仍兌換的）
  const target=(o.items||[]).find(l=>l.line===String(req.params.line));
  const appBack=target&&target.app_redeem?await refundAppRedeems(client,[target]):0;
  const yan_adjust={earn:0,redeem:0,...(await adjustYanForOrder(client,o,{amount:out.amount-tableOrders.orderTip({...o,items:out.items}),redeemPoints:out.items.filter(l=>!l.cancelled&&!l.app_redeem&&Number(l.redeem_points)>0).reduce((n,l)=>n+Number(l.redeem_points),0)})||{})};
  yan_adjust.redeem+=appBack;
  if(allocation&&wallet_refund!==allocation.wallet)throw Object.assign(Error('錢包退款與付款來源分攤不一致，已取消本次交易。'),{status:409});
  const payer={...o.payer,...(allocation?{payment_refunds:allocation.by_method}:{}),...(event_key?{drawer_refunds:{...o.payer?.drawer_refunds,[event_key]:cash_refund}}:{}),...(wallet_refund?{wallet_refunds:{...o.payer?.wallet_refunds,[`line:${req.params.line}`]:wallet_refund}}:{})};
  await client.query('UPDATE table_orders SET items=$2,amount=$3,payer=$4 WHERE id=$1',[o.id,JSON.stringify(out.items),out.amount,JSON.stringify(payer)]);
  await client.query('COMMIT');committed=true;
  res.json({ok:true,reason:out.reason,refund,amount:out.amount,method,cash_refund,wallet_refund:wallet_refund||undefined,yan_adjust:yan_adjust.earn||yan_adjust.redeem?yan_adjust:undefined,event_key,online_refund:onlineRefundRec});
  }finally{if(!committed)await client.query('ROLLBACK').catch(()=>{});client.release();}
}));
/* 估清（今日售完）與暫停點餐：只改單一欄位，不會蓋掉另一台平板正在編輯的菜單 */
// 菜單單欄位快速鍵共用：鎖住 menu 列再改，避免和送單扣份數互相覆蓋
async function patchMenu(res,fn){
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const Q=client.query.bind(client);await menuLock(Q);const m=await menuRead(Q),cur=m.json;
    let next;try{next=fn(cur);}catch(e){await client.query('ROLLBACK');res.status(e.status||400).json({error:e.message});return null;}
    await menuWrite(Q,cur,next,{brand:m.brand});
    await client.query('COMMIT');return next;
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
/* ---- 內容管理員（KK 11/15）：POS 員工職稱含「內容管理員」或「店長」可改自己品牌菜單品項與照片；
   POS 用 PIN 登入的員工看自己的職稱，品牌 Email 帳號／超管直接可改，MCP 金鑰看 staff_pin 那位員工的職稱 ---- */
async function contentEditor(req,res,next){
  try{
    const id=req.auth.pin_operator&&req.auth.pin_operator.id;
    if(!id)return next();   // Email 管理員、超管、admin key（非 POS 認人）
    const role=(await q('SELECT role FROM pos_staff WHERE id=$1 AND active',[id])).rows[0]?.role;
    if(!menuContent.canEditContent(role))return res.status(403).json({error:'改菜單內容要「內容管理員」或「店長」職稱，請到後台員工管理設定職稱。',need_content_role:true});
    next();
  }catch(e){next(e);}
}
app.get('/api/admin/menu/items',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=posScope(req),doc=tableOrders.MenuLib.parseMenuDoc(await menuJson());
  let can=!req.auth.operator_staff_id;
  if(!can)can=menuContent.canEditContent((await q('SELECT role FROM pos_staff WHERE id=$1',[req.auth.operator_staff_id])).rows[0]?.role);
  const items=(venues?doc.items.filter(it=>venues.includes(it.venue)||venues.some(v=>tableOrders.MenuLib.inVenue(it,v))):doc.items).filter(it=>!tableOrders.MenuLib.isBook(it)||req.query.books==='1');
  res.set('Cache-Control','no-store');
  res.json({can_edit:can,cats:tableOrders.MenuLib.CATS.filter(c=>c!=='BOOK'),venues:venues||tableOrders.MenuLib.ITEM_VENUES,items:tableOrders.MenuLib.sortItems(items).map(menuContent.view)});
}));
app.post('/api/admin/menu/items/translations',auth,adminOnly,requireDb,contentEditor,wrap(async(req,res)=>{
  const body=req.body||{},venues=posScope(req);
  if(Object.keys(body).some(k=>!['translations','venue','operator_id'].includes(k)) ||
     !Array.isArray(body.translations)||body.translations.length<1||body.translations.length>20)
    return res.status(400).json({error:'批次翻譯限 1 至 20 項，不可混用單筆欄位。'});
  const venue=String(body.venue||req.query?.venue||'').toUpperCase();
  let out;
  if(!await patchMenu(res,cur=>{
    out=menuContent.translateItems(cur,body.translations,{venue,venues});
    return out.json;
  }))return;
  snapshotCache.at=0;
  req.posLogDetail=('更新外文 '+out.items.length+' 項：'+out.items.map(it=>it.zh).join('、')).slice(0,400);
  res.json({ok:true,count:out.items.length,items:out.items.map(menuContent.view)});
}));
async function saveMenuItem(req,res,input){
  if(Object.hasOwn(input,'translations'))return res.status(400).json({error:'批次翻譯請使用 /api/admin/menu/items/translations。'});
  const venues=posScope(req);let out;
  const ok=await patchMenu(res,cur=>{
    out=menuContent.editItem(cur,input,{venue:String(req.body?.venue||req.query?.venue||'').toUpperCase(),venues});return out.json;});
  if(!ok)return;
  snapshotCache.at=0;
  req.posLogDetail=`${out.created?'新增':'修改'}品項 ${out.item.zh}`+(input.image!==undefined?'（照片）':'');
  res.json({ok:true,created:out.created,item:menuContent.view(out.item)});
}
app.post('/api/admin/menu/items',auth,adminOnly,requireDb,contentEditor,wrap(async(req,res)=>{
  const b={...(req.body||{})};delete b.venue;delete b.id;delete b.operator_id;
  await saveMenuItem(req,res,b);
}));
app.patch('/api/admin/menu/items/:id',auth,adminOnly,requireDb,contentEditor,wrap(async(req,res)=>{
  const b={...(req.body||{})};delete b.venue;delete b.operator_id;b.id=String(req.params.id||'');
  await saveMenuItem(req,res,b);
}));
/* 照片：multipart file、或 JSON {image_base64}／{image_url}（MCP 用；網址走 SSRF 檢查）。存到物件儲存後寫回品項 image */
const menuPhotoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2, parts: 3 } });
app.post('/api/admin/menu/items/:id/photo',auth,adminOnly,requireDb,contentEditor,(req,res,next)=>req.is('multipart/form-data')?menuPhotoUpload.single('file')(req,res,e=>e?res.status(400).json({error:e.message}):next()):next(),wrap(async(req,res)=>{
  let img;
  try{
    if(req.file)img=menuContent.decodeImage(req.file.buffer.toString('base64'));   // 檔頭判斷格式，不信任用戶端 MIME
    else if(req.body?.image_base64)img=menuContent.decodeImage(req.body.image_base64);
    else if(req.body?.image_url)img=await menuContent.fetchImage(String(req.body.image_url));
    else return res.status(400).json({error:'請附照片（file、image_base64 或 image_url）。'});
  }catch(e){return res.status(e.status||400).json({error:e.message});}
  const ext={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}[img.mimetype];
  const filename='menu-'+buildSafeSocialFilename('photo'+ext,img.mimetype);
  let url=await igPublisher.uploadAsset(img.buffer,filename,img.mimetype);
  if(!url){fs.writeFileSync(path.join(UPLOAD_MENU_DIR,filename),img.buffer);url=`/uploads/menu/${filename}`;}
  await saveMenuItem(req,res,{id:String(req.params.id||''),image:url});
}));
app.post('/api/admin/menu/sold-out',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands);
  if(!await patchMenu(res,cur=>tableOrders.setSoldOut(cur,String(req.body?.item_id||''),req.body?.sold_out===true,venues)))return;
  res.json({ok:true,sold_out:req.body?.sold_out===true});
}));
/* 原物料估清（KK 11/15）：黑糖、紅烏龍這類原物料／備料缺貨 → 配方（含備料 bom）用到它的品項一起今日估清，套餐內的這些選項也跟著不能選。
   狀態存 site_content.material_sold_out＝{inv_id:營業日}，翌日 03:00 失效；品項記 sold_out_by，恢復時只恢復因它而估清的品項 */
async function materialUsage(venues){
  const items=(await q(`SELECT ${INV_SEL} FROM pos_inventory_items WHERE active`)).rows.filter(i=>posInventory.visible(i,venues));
  const byId=new Map((await q(`SELECT ${INV_SEL} FROM pos_inventory_items`)).rows.map(i=>[i.id,i]));
  const recipes={};for(const r of (await q('SELECT item_id,lines FROM pos_menu_recipes')).rows)recipes[r.item_id]=Array.isArray(r.lines)?r.lines:[];
  return {items,byId,recipes};
}
async function materialOffNames(){
  const off=tableOrders.materialSoldOutToday(await contentValue('material_sold_out'));
  const ids=Object.keys(off);
  if(!ids.length)return [];
  return (await q('SELECT name FROM pos_inventory_items WHERE id=ANY($1::text[])',[ids])).rows.map(r=>r.name);
}

app.get('/api/admin/menu/materials',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  const {items,byId,recipes}=await materialUsage(venues);
  const menu=tableOrders.MenuLib.parseMenuDoc(await contentValue('menu')).items.filter(it=>it.published&&tableOrders.itemInVenues(it,venues));
  const menuById=new Map(menu.map(it=>[it.id,it])),off=tableOrders.materialSoldOutToday(await contentValue('material_sold_out'));
  const materials=posInventory.sortItems(items).map(i=>{const used=posInventory.menuIdsUsing(i.id,recipes,byId).filter(id=>menuById.has(id)).map(id=>({id,zh:menuById.get(id).zh}));const addons=tableOrders.MenuLib.optionAddonUsages(menu,i.name);return {id:i.id,name:i.name,kind:i.kind,venue:i.venue,category:i.category||'',sold_out:!!off[i.id],menu:used,addons};}).filter(m=>m.menu.length||(m.addons&&m.addons.length));
  res.set('Cache-Control','no-store');res.json({business_day:tableOrders.MenuLib.businessDay(),materials});
}));
app.post('/api/admin/menu/material-sold-out',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands),invId=String(req.body?.inv_id||''),on=req.body?.sold_out===true;
  const {byId,recipes}=await materialUsage(venues),inv=byId.get(invId);
  if(!inv||!posInventory.visible(inv,venues))return res.status(404).json({error:'找不到這個原物料。'});
  const ids=posInventory.menuIdsUsing(invId,recipes,byId);let changed=[];
  if(!await patchMenu(res,cur=>{const r=tableOrders.setMaterialSoldOut(cur,invId,ids,on,venues);changed=r.changed;return r.json;}))return;
  const day=tableOrders.MenuLib.businessDay(),map=tableOrders.materialSoldOutToday(await contentValue('material_sold_out'));
  if(on)map[invId]=day;else delete map[invId];
  await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('material_sold_out',$1,now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,[JSON.stringify(map)]);
  res.json({ok:true,inv_id:invId,name:inv.name,sold_out:on,changed});
}));
/* 剩餘份數：今天還能賣幾份（送單自動扣，扣到 0＝售完；隔天 03:00 自動失效回到不限量）；left=null 取消限量 */
app.post('/api/admin/menu/stock',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands),id=String(req.body?.item_id||''),left=req.body?.left;
  const next=await patchMenu(res,cur=>tableOrders.setStock(cur,id,left,venues));if(!next)return;
  const it=tableOrders.MenuLib.parseMenuDoc(next).items.find(x=>x.id===id);
  res.json({ok:true,item_id:id,stock_day:it?.stock_day||'',stock_left:tableOrders.MenuLib.stockLeft(it)});
}));
/* ===== 約書旅書籍造冊（KK 11/11，lib/book-catalog.js）：restbook.emoji.tw/admin 掃 ISBN → 國圖書號中心查書目與定價 → 寫成約書旅 POS 品項（REST／BOOK）。
   存在同一份菜單（site_content.menu），所以 POS 不用另外同步，存檔當下就能結帳；庫存（本數）賣出自動扣、作廢回補 ===== */
const bookCatalog=require('./lib/book-catalog');
function restBookScope(req,res){const v=tableOrders.visibleVenues(req.auth.brands,'REST');if(v&&!v.includes('REST')){res.status(403).json({error:'只有約書旅帳號可以管理書冊。'});return false;}return true;}
app.get('/api/admin/menu/books',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!restBookScope(req,res))return;
  const books=bookCatalog.listBooks(await contentValue('menu'));
  res.json({books,count:books.length,copies:books.reduce((a,b)=>a+(b.stock_left||0),0),csv:bookCatalog.booksCsv(books)});
}));
app.get('/api/admin/menu/books/lookup',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!restBookScope(req,res))return;
  // t_96b973b8：barcode（可帶 format＝相機回報的符號）或舊參數 isbn。ISBN 走書目＋比價；非 ISBN 只查已在冊，沒有就交給後台手動補書名與價格
  let bc;try{bc=bookCatalog.parseBarcode({barcode:req.query.barcode,isbn:req.query.isbn,format:req.query.format});}catch(e){return res.status(400).json({error:e.message});}
  const existing=bookCatalog.findBook(await contentValue('menu'),bc);
  const barcode={format:bc.format,raw:bc.raw,code:bc.code,isbn:bc.isbn,addon:bc.addon,price:bc.price,price_currency:bc.price_currency,reference_price:bc.reference_price};
  if(!bc.isbn)return res.set('Cache-Control','no-store').json({isbn:'',barcode,existing,book:existing?null:{found:false,manual:true},retail:null});
  const isbn=bc.isbn;
  res.set('Cache-Control','no-store').json({...await bookStores.lookupBookWithStores(isbn,{existing,lookupBook:bookCatalog.lookupIsbn}),barcode});
}));
/* 書店比價（KK 11/12，lib/book-stores.js）：同一個 ISBN 到博客來、金石堂、誠品、讀冊、三民、讀墨、Kobo、Yahoo 查售價與庫存，統一格式回給後台；只讀公開搜尋結果、10 分鐘快取 */
const bookStores=require('./lib/book-stores');
app.get('/api/admin/menu/books/stores',auth,adminOnly,wrap(async(req,res)=>{
  if(!restBookScope(req,res))return;
  const isbn=tableOrders.MenuLib.normalizeIsbn(req.query.isbn);
  if(!isbn)return res.status(400).json({error:'ISBN 格式不正確（要 13 碼 978／979 開頭，或 10 碼）。'});
  res.set('Cache-Control','no-store').json(await bookStores.lookupStores(isbn,{title:String(req.query.title||'').slice(0,160)}));
}));
app.post('/api/admin/menu/books',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!restBookScope(req,res))return;
  let out;const next=await patchMenu(res,cur=>{out=bookCatalog.upsertBook(cur,req.body||{});return out.json;});if(!next)return;
  res.json({ok:true,created:out.created,book:out.item});
}));
app.delete('/api/admin/menu/books/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!restBookScope(req,res))return;
  if(!await patchMenu(res,cur=>bookCatalog.removeBook(cur,String(req.params.id))))return;
  res.json({ok:true});
}));
/* ===== POS 庫存（lib/pos-inventory.js）：原物料＋備料（醬料等）、菜單配方、進貨／耗用／報廢／盤點／製作備料、出餐自動扣 ===== */
const INV_SEL='id,name,kind,unit,venue,category,safety_qty::float AS safety_qty,batch_yield::float AS batch_yield,bom,qty::float AS qty,avg_cost::float AS avg_cost,pack_unit,pack_size::float AS pack_size,yield_rate::float AS yield_rate,supplier,storage,shelf_life,ref_cost::float AS ref_cost,note,active,updated_at';
// 單筆異動：ref_key 有給就用唯一索引去重（出餐自動扣同一行只扣一次）；回傳 null＝已處理過
async function inventoryMove(query,{inv_id,type,delta,set_qty=null,unit_cost=null,amount=null,note='',ref_key=null,ref_id=null,actor='',operator=null}){
  const id=uid('im_');
  const ins=(await query(`INSERT INTO pos_inventory_moves(id,inv_id,type,delta,unit_cost,amount,note,ref_key,ref_id,actor,operator_id,operator_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT (ref_key,inv_id) WHERE ref_key IS NOT NULL DO NOTHING RETURNING id`,[id,inv_id,type,posInventory.round3(delta),unit_cost,amount,String(note||'').slice(0,160),ref_key,ref_id,String(actor||'').slice(0,120),operator?.id||null,operator?.name||''])).rows[0];
  if(!ins)return null;
  const cur=(await query('SELECT qty::float AS qty,avg_cost::float AS avg_cost FROM pos_inventory_items WHERE id=$1 FOR UPDATE',[inv_id])).rows[0];
  const avg=posInventory.nextAvgCost(cur||{},delta,unit_cost);
  const after=(await query(`UPDATE pos_inventory_items SET qty=${set_qty==null?'qty+$2':'$2'},avg_cost=$3,updated_at=now() WHERE id=$1 RETURNING qty::float AS qty`,[inv_id,set_qty==null?posInventory.round3(delta):set_qty,avg])).rows[0];
  await query('UPDATE pos_inventory_moves SET qty_after=$2 WHERE id=$1',[id,after?.qty??null]);
  return {id,qty_after:after?.qty??null};
}
// 出餐自動扣：送單／先結後做的品項依菜單配方扣（套餐依組成品項）。在呼叫端的交易裡用 SAVEPOINT 包起來：庫存出錯只記 log，絕不擋點餐或收款
/* 剩餘份數：送單（或先結後做的結帳）時扣，送出後、出餐前被作廢時回補。只在有品項今天設了份數時才鎖 site_content.menu 這一列。
   strict（客人端）份數不夠整筆擋下；櫃檯／排程不擋，最少扣到 0（現場已經答應客人了） */
async function stockConsume(query,lines,{strict=false}={}){
  if(!(lines||[]).length||!tableOrders.stockTouches(await contentValue('menu'),lines))return;
  await menuLock(query);const m=await menuRead(query),cur=m.json;
  if(strict){const short=tableOrders.stockShortage(cur,lines);if(short.length)throw Object.assign(Error(tableOrders.stockMessage(short)),{status:409});}
  const next=tableOrders.applyStock(cur,lines,-1);
  if(next)await menuWrite(query,cur,next,{brand:m.brand});
}
async function stockRestore(query,lines){
  if(!(lines||[]).length||!tableOrders.stockTouches(await contentValue('menu'),lines))return;
  await menuLock(query);const m=await menuRead(query),cur=m.json;
  const next=tableOrders.applyStock(cur,lines,1);
  if(next)await menuWrite(query,cur,next,{brand:m.brand});
}
async function inventoryConsume(query,lines,{ref_id=null,actor='系統'}={}){
  const use=(lines||[]).filter(l=>l&&!l.cancelled);if(!use.length)return 0;
  await query('SAVEPOINT inv_consume');
  try{
    const ids=posInventory.recipeIdsOf(use);
    const rec=ids.length?(await query('SELECT item_id,lines FROM pos_menu_recipes WHERE item_id=ANY($1)',[ids])).rows:[];
    let n=0;
    const invIds=[...new Set(rec.flatMap(r=>(Array.isArray(r.lines)?r.lines:[]).map(l=>l.inv_id)))];
    const invById=new Map(invIds.length?(await query('SELECT id,yield_rate::float AS yield_rate FROM pos_inventory_items WHERE id=ANY($1)',[invIds])).rows.map(r=>[r.id,r]):[]);
    if(rec.length)for(const p of posInventory.consumptionFor(use,new Map(rec.map(r=>[r.item_id,Array.isArray(r.lines)?r.lines:[]])),invById)){
      const l=use.find(x=>x.line===p.line);
      if(await inventoryMove(query,{inv_id:p.inv_id,type:'sale',delta:-p.qty,ref_key:p.ref_key,ref_id,actor,note:`${l?.zh||''}×${l?.qty||''}`}))n++;
    }
    await query('RELEASE SAVEPOINT inv_consume');return n;
  }catch(e){await query('ROLLBACK TO SAVEPOINT inv_consume').catch(()=>{});console.error('[inventory] 出餐扣庫存失敗',e.message);return 0;}
}
// 送單後、出餐前作廢的品項：照當初扣的量原數回補（配方之後改過也不影響）
async function inventoryRestore(query,removed,{actor=''}={}){
  if(!removed?.length)return 0;
  await query('SAVEPOINT inv_restore');
  try{
    let n=0;
    for(const l of removed){
      const used=(await query("SELECT inv_id,delta::float AS delta FROM pos_inventory_moves WHERE ref_key=$1 AND type='sale'",['line:'+l.line])).rows;
      for(const u of used)if(await inventoryMove(query,{inv_id:u.inv_id,type:'void_back',delta:-u.delta,ref_key:'void:'+l.line,actor,note:`作廢 ${l.zh||''}×${l.qty||''}`}))n++;
    }
    await query('RELEASE SAVEPOINT inv_restore');return n;
  }catch(e){await query('ROLLBACK TO SAVEPOINT inv_restore').catch(()=>{});console.error('[inventory] 作廢回補失敗',e.message);return 0;}
}
async function inventoryOperator(req,res){
  const op=await resolveOperator(req,req.body?.operator_id);
  if(!op){res.status(400).json({error:'請先輸入 4 位數識別碼，庫存異動要記是誰做的。'});return null;}
  return op;
}
app.get('/api/admin/inventory',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  const items=posInventory.sortItems((await q(`SELECT ${INV_SEL} FROM pos_inventory_items`)).rows.filter(i=>posInventory.visible(i,venues)));
  const ids=new Set(items.map(i=>i.id));
  const recipes={};for(const r of (await q('SELECT item_id,lines FROM pos_menu_recipes')).rows)recipes[r.item_id]=(Array.isArray(r.lines)?r.lines:[]).filter(l=>ids.has(l.inv_id));
  // 每份食材成本與成本率（依目前均價；備料用每批配方換算），給「菜單配方」看哪道成本偏高
  const byId=new Map(items.map(i=>[i.id,i])),menuAll=tableOrders.menuIndex(await contentValue('menu'),undefined,{all:true});
  const costs={};for(const [id,lines] of Object.entries(recipes)){if(!lines.length)continue;costs[id]=posInventory.menuCost(lines,byId,Number(menuAll.get(id)?.price)||0);}
  for(const i of items)i.unit_cost=posInventory.unitCostOf(i.id,byId);
  res.set('Cache-Control','no-store');
  res.json({items,recipes,costs,low:items.filter(posInventory.isLow).length});
}));
app.post('/api/admin/inventory/items',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const op=await inventoryOperator(req,res);if(!op)return;
  const venues=tableOrders.visibleVenues(req.auth.brands);
  let v;try{v=posInventory.itemInput(req.body||{});}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(!posInventory.visible(v,venues))return res.status(403).json({error:'只能新增共用或自己店別的庫存品項。'});
  const all=(await q(`SELECT ${INV_SEL} FROM pos_inventory_items WHERE active`)).rows.filter(i=>posInventory.visible(i,venues));
  if(all.some(i=>i.name===v.name&&i.venue===v.venue))return res.status(409).json({error:`已經有「${v.name}」了。`});
  const id=uid('inv_');
  let bom=[];if(v.kind==='prep'&&req.body?.bom){try{bom=posInventory.recipeInput(req.body.bom,all,{selfId:id});}catch(e){return res.status(e.status||400).json({error:e.message});}}
  const row=(await q(`INSERT INTO pos_inventory_items(id,name,kind,unit,venue,category,safety_qty,batch_yield,bom,note,pack_unit,pack_size,yield_rate,supplier,storage,shelf_life,ref_cost) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING ${INV_SEL}`,[id,v.name,v.kind,v.unit,v.venue,v.category,v.safety_qty,v.batch_yield,JSON.stringify(bom),v.note,v.pack_unit,v.pack_size,v.yield_rate,v.supplier,v.storage,v.shelf_life,v.ref_cost])).rows[0];
  res.status(201).json({ok:true,item:row});
}));
app.patch('/api/admin/inventory/items/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const op=await inventoryOperator(req,res);if(!op)return;
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const cur=(await q(`SELECT ${INV_SEL} FROM pos_inventory_items WHERE id=$1`,[String(req.params.id)])).rows[0];
  if(!cur||!posInventory.visible(cur,venues))return res.status(404).json({error:'找不到這個庫存品項。'});
  let v;try{v=posInventory.itemInput(req.body||{},cur);}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(!posInventory.visible(v,venues))return res.status(403).json({error:'只能改成共用或自己店別。'});
  let bom=v.kind==='prep'?cur.bom:[];
  if(v.kind==='prep'&&req.body?.bom!==undefined){const all=(await q(`SELECT ${INV_SEL} FROM pos_inventory_items`)).rows.filter(i=>posInventory.visible(i,venues));try{bom=posInventory.recipeInput(req.body.bom,all,{selfId:cur.id});}catch(e){return res.status(e.status||400).json({error:e.message});}}
  if(v.unit!==cur.unit&&Number(cur.qty)!==0)return res.status(409).json({error:`「${cur.name}」已有庫存，改單位請用「換算單位」（會一併換算庫存量、均價與配方用量）。`});
  const row=(await q(`UPDATE pos_inventory_items SET name=$2,kind=$3,unit=$4,venue=$5,category=$6,safety_qty=$7,batch_yield=$8,bom=$9,note=$10,active=$11,pack_unit=$12,pack_size=$13,yield_rate=$14,supplier=$15,storage=$16,shelf_life=$17,ref_cost=$18,updated_at=now() WHERE id=$1 RETURNING ${INV_SEL}`,[cur.id,v.name,v.kind,v.unit,v.venue,v.category,v.safety_qty,v.batch_yield,JSON.stringify(bom),v.note,v.active,v.pack_unit,v.pack_size,v.yield_rate,v.supplier,v.storage,v.shelf_life,v.ref_cost])).rows[0];
  res.json({ok:true,item:row});
}));
/* 換算單位：例如斤→g（factor 600）。庫存量、安全量、均價、每批產出量、進貨包裝，以及所有引用它的菜單配方與備料配方用量一起換算 */
app.post('/api/admin/inventory/items/:id/convert',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const op=await inventoryOperator(req,res);if(!op)return;
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const client=await pool.connect();
  try{await client.query('BEGIN');const query=client.query.bind(client);
    const item=(await query(`SELECT ${INV_SEL} FROM pos_inventory_items WHERE id=$1 FOR UPDATE`,[String(req.params.id)])).rows[0];
    if(!item||!posInventory.visible(item,venues)){await client.query('ROLLBACK');return res.status(404).json({error:'找不到這個庫存品項。'});}
    let c;try{c=posInventory.convertInput(req.body||{},item);}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}
    await query('UPDATE pos_inventory_items SET unit=$2,qty=$3,safety_qty=$4,avg_cost=$5,batch_yield=$6,pack_size=$7,ref_cost=$8,updated_at=now() WHERE id=$1',[item.id,c.unit,c.qty,c.safety_qty,c.avg_cost,c.batch_yield,c.pack_size,c.ref_cost]);
    for(const r of (await query(`SELECT item_id,lines FROM pos_menu_recipes WHERE lines @> $1::jsonb`,[JSON.stringify([{inv_id:item.id}])])).rows)await query('UPDATE pos_menu_recipes SET lines=$2,updated_at=now() WHERE item_id=$1',[r.item_id,JSON.stringify(posInventory.scaleLines(r.lines,item.id,c.factor))]);
    for(const r of (await query(`SELECT id,bom FROM pos_inventory_items WHERE bom @> $1::jsonb`,[JSON.stringify([{inv_id:item.id}])])).rows)await query('UPDATE pos_inventory_items SET bom=$2,updated_at=now() WHERE id=$1',[r.id,JSON.stringify(posInventory.scaleLines(r.bom,item.id,c.factor))]);
    await query(`INSERT INTO pos_inventory_moves(id,inv_id,type,delta,qty_after,note,actor,operator_id,operator_name) VALUES($1,$2,'convert',0,$3,$4,$5,$6,$7)`,[uid('im_'),item.id,c.qty,`單位 ${item.unit}→${c.unit}（×${c.factor}）`,actorOf(req.auth)||'',op.id,op.name]);
    await client.query('COMMIT');
    res.json({ok:true,unit:c.unit,factor:c.factor,qty:c.qty});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}));
/* 手動庫存操作：進貨（可帶金額／單價算平均成本）、耗用、報廢（要原因）、盤點（填實點數量）、製作備料（依每批配方扣原物料） */
app.post('/api/admin/inventory/items/:id/moves',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const op=await inventoryOperator(req,res);if(!op)return;
  const venues=tableOrders.visibleVenues(req.auth.brands),actor=actorOf(req.auth)||'';
  const client=await pool.connect();
  try{await client.query('BEGIN');const query=client.query.bind(client);
    const item=(await query(`SELECT ${INV_SEL} FROM pos_inventory_items WHERE id=$1 FOR UPDATE`,[String(req.params.id)])).rows[0];
    if(!item||!posInventory.visible(item,venues)){await client.query('ROLLBACK');return res.status(404).json({error:'找不到這個庫存品項。'});}
    let m;try{m=posInventory.moveInput(req.body||{},item);}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}
    let unitCost=m.unit_cost,used=[];
    if(m.type==='make'){
      const bomIds=(item.bom||[]).map(b=>b.inv_id);
      const src=new Map(bomIds.length?(await query(`SELECT ${INV_SEL} FROM pos_inventory_items WHERE id=ANY($1)`,[bomIds])).rows.map(r=>[r.id,r]):[]);
      const plan=posInventory.makePlan(item,m.produced,item.bom,src);
      if(!plan.length){await client.query('ROLLBACK');return res.status(400).json({error:`「${item.name}」還沒設定每批配方，請先按「編輯」填寫用了哪些原物料。`});}
      let cost=0,known=true;
      for(const p of plan){const s=src.get(p.inv_id);if(!s)continue;if(s.avg_cost==null)known=false;else cost+=s.avg_cost*p.qty;
        const out=await inventoryMove(query,{inv_id:p.inv_id,type:'prep_use',delta:-p.qty,actor,operator:op,note:`製作 ${item.name} ${m.produced}${item.unit}`});used.push({inv_id:p.inv_id,name:s.name,unit:s.unit,qty:p.qty,qty_after:out?.qty_after});}
      if(known&&m.produced>0)unitCost=Math.round(cost/m.produced*1e4)/1e4;
    }
    const note=m.packs!=null?[`${m.packs}${item.pack_unit}`,m.note].filter(Boolean).join(' · '):m.note;
    const out=await inventoryMove(query,{inv_id:item.id,type:m.type,delta:m.delta,set_qty:m.type==='count'?m.counted:null,unit_cost:unitCost,amount:m.amount==null?null:Math.round(m.amount),note,actor,operator:op});
    await client.query('COMMIT');
    res.json({ok:true,type:m.type,delta:m.delta,qty:out?.qty_after,used});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}));
app.get('/api/admin/inventory/moves',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  const day=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s||''))?String(s):null;
  const to=day(req.query.to)||tableOrders.MenuLib.businessDay(),from=day(req.query.from)||to;
  const inv=String(req.query.inv_id||'').slice(0,40);
  const items=(await q(`SELECT ${INV_SEL} FROM pos_inventory_items`)).rows.filter(i=>posInventory.visible(i,venues));
  const byId=new Map(items.map(i=>[i.id,i]));
  // 營業日＝台北 03:00 起算，同日結
  const moves=(await q(`SELECT id,inv_id,type,delta::float AS delta,qty_after::float AS qty_after,unit_cost::float AS unit_cost,amount,note,ref_key,ref_id,actor,operator_name,created_at FROM pos_inventory_moves
    WHERE created_at >= ($1::date + time '03:00') AT TIME ZONE 'Asia/Taipei' AND created_at < ($2::date + interval '1 day' + time '03:00') AT TIME ZONE 'Asia/Taipei' AND ($3='' OR inv_id=$3)
    ORDER BY created_at DESC LIMIT 2000`,[from,to,inv])).rows.filter(m=>byId.has(m.inv_id));
  res.set('Cache-Control','no-store');
  res.json({from,to,moves,csv:posInventory.movesCsv(moves,byId)});
}));
/* 菜單配方：每份用量（可用原物料或備料）；套餐不必設，會依組成品項各自的配方扣 */
app.put('/api/admin/inventory/recipes/:item_id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const op=await inventoryOperator(req,res);if(!op)return;
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const menuAll=tableOrders.menuIndex(await contentValue('menu'),undefined,{all:true});
  const it=menuAll.get(String(req.params.item_id));
  if(!it||!tableOrders.itemInVenues(it,venues))return res.status(404).json({error:'找不到這個菜單品項。'});
  const items=(await q(`SELECT ${INV_SEL} FROM pos_inventory_items`)).rows.filter(i=>posInventory.visible(i,venues));
  let lines;try{lines=posInventory.recipeInput(req.body?.lines||[],items);}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(lines.length)await q(`INSERT INTO pos_menu_recipes(item_id,lines,updated_at) VALUES($1,$2,now()) ON CONFLICT (item_id) DO UPDATE SET lines=EXCLUDED.lines,updated_at=now()`,[it.id,JSON.stringify(lines)]);
  else await q('DELETE FROM pos_menu_recipes WHERE item_id=$1',[it.id]);
  res.json({ok:true,item_id:it.id,lines});
}));
function tableLayoutParse(v){
  try{
    const o=JSON.parse(v||'{}'),order=Array.isArray(o)?o:(Array.isArray(o?.order)?o.order:[]),pos={};
    for(const [k,xy] of Object.entries(o?.pos||{}).slice(0,200)){
      if(!/^[A-Za-z0-9-]{1,8}$/.test(k)||!Array.isArray(xy)||(xy.length!==2&&xy.length!==4))continue;
      const ok=(n,lo,hi)=>typeof n==='number'&&Number.isFinite(n)&&n>=lo&&n<=hi;
      // [x,y] 位置；[x,y,w,h] 另含桌牌寬高（皆為畫布百分比，供平板拖角調整大小）
      if(ok(xy[0],0,100)&&ok(xy[1],0,100)&&(xy.length===2||(ok(xy[2],8,60)&&ok(xy[3],6,60))))pos[k]=xy.slice();
    }
    // tables：桌號清單（編輯桌位可加減桌，KK 11/7）；沒存過＝不回這個欄位，前端用預設 16 桌
    const tables=Array.isArray(o?.tables)?[...new Set(o.tables.filter(k=>typeof k==='string'&&/^[A-Za-z0-9-]{1,8}$/.test(k)))].slice(0,200):null;
    return {order:[...new Set(order.filter(k=>typeof k==='string'&&/^[A-Za-z0-9-]{1,8}$/.test(k)))].slice(0,200),pos,...(tables&&tables.length?{tables}:{})};
  }catch(e){return {order:[],pos:{}};}
}
/* 桌位擺放＋桌號清單各品牌一份（KK 11/10）：pos_table_layout:<VENUE>；該品牌沒存過沿用舊的共用 pos_table_layout */
const tableLayoutKey=v=>v?'pos_table_layout:'+v:'pos_table_layout';
async function tableLayoutOf(v){return tableLayoutParse((v&&await contentValue(tableLayoutKey(v)))||await contentValue('pos_table_layout'));}
/* 開桌品牌：開桌時記的 venue；舊資料沒記的，看品項／開桌時間（posRegister.sessionVenues） */
function sessionVenueOf(s){return (s&&s.venue)||posRegister.sessionVenues(s||{})[0]||null;}
/* 這桌是不是這幾個品牌的：開桌品牌相符，或桌上有這幾個品牌的品項（跨時段混桌仍看得到自己的品項） */
function sessionInVenues(s,venues){
  if(!venues)return true;
  if(s.venue)return venues.includes(s.venue)||(s.items||[]).some(l=>l&&l.venue&&venues.includes(l.venue));
  return tableOrders.orderVisibleToVenues(s,venues);
}
/* 同桌號可能兩店各開一場：挑這個品牌的那一場（沒指定品牌＝最新一場） */
function pickVenueSession(rows,venue){return (rows||[]).find(r=>!venue||sessionVenueOf(r)===venue)||null;}
const tableLock=(table,venue)=>'table:'+(venue?venue+':':'')+table;
// 桌況平面圖：每桌在畫布上的位置（百分比），各品牌一份（同品牌每台 iPad 看到同一個擺法）；pos 空物件＝還原成格子
app.post('/api/admin/orders/table-layout',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const lv=pinVenue(req,req.body?.venue||req.query.venue),key=tableLayoutKey(lv);
  const src=req.body?.pos;
  if(src===undefined&&Array.isArray(req.body?.order)){
    if(req.body.order.length>200)return res.status(400).json({error:'桌位順序格式不正確。'});
    const layout=tableLayoutParse(JSON.stringify(req.body.order));
    await q(`INSERT INTO site_content (key,value,updated_at) VALUES ($2,$1,now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,[JSON.stringify(layout),key]);
    return res.json({ok:true,...layout});
  }
  if(!src||typeof src!=='object'||Array.isArray(src)||Object.keys(src).length>200)return res.status(400).json({error:'桌位擺放格式不正確。'});
  const clean=tableLayoutParse(JSON.stringify({pos:src}));
  if(Object.keys(clean.pos).length!==Object.keys(src).length)return res.status(400).json({error:'桌位擺放格式不正確。'});
  const pos=clean.pos;
  // 桌號清單：有帶就整份取代（1–200 桌、1–8 碼英數／連字號、不可重複）；沒帶沿用目前存的
  let tables=(await tableLayoutOf(lv)).tables;
  if(req.body?.tables!==undefined){
    const t=req.body.tables;
    if(!Array.isArray(t)||!t.length||t.length>200||t.some(k=>typeof k!=='string'||!/^[A-Za-z0-9-]{1,8}$/.test(k))||new Set(t).size!==t.length)return res.status(400).json({error:'桌號清單格式不正確（1–200 桌，1–8 碼英數，不可重複）。'});
    tables=t.slice();
  }
  const value=tables?{pos,tables}:{pos};
  await q(`INSERT INTO site_content (key,value,updated_at) VALUES ($2,$1,now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,[JSON.stringify(value),key]);
  res.json({ok:true,...value});
}));
app.get('/api/admin/orders/pause',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||'')),pause=tableOrders.parsePause(await contentValue('ordering_pause'));
  res.json({pause:venues?Object.fromEntries(Object.entries(pause).filter(([v])=>venues.includes(v))):pause});
}));
app.post('/api/admin/orders/pause',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venue=String(req.body?.venue||''),venues=tableOrders.visibleVenues(req.auth.brands);
  if(!tableOrders.itemInVenues({venue},venues))return res.status(403).json({error:'只能設定自己店別。'});
  let next;try{next=tableOrders.setPause(await contentValue('ordering_pause'),venue,{paused:req.body?.paused===true,message:req.body?.message});}catch(e){return res.status(e.status||400).json({error:e.message});}
  await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('ordering_pause',$1,now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,[next]);
  res.json({ok:true,pause:tableOrders.parsePause(next)});
}));
/* ---- 高管總覽（lib/exec-board.js）：admin 首頁一次看所有品牌狀態並挑出問題；只給言文字管理員（品牌子帳號由 brandDenied 擋） ---- */
app.get('/api/admin/exec',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const now=Date.now(),day=tableOrders.MenuLib.businessDay(now);
  const yday=new Date(Date.parse(day+'T00:00:00Z')-864e5).toISOString().slice(0,10);
  const from=new Date(Date.parse(day+'T03:00:00+08:00')-8*864e5);
  const failed={},src={failed};
  // 每個來源各自 try：一個壞掉不拖垮整頁，壞掉的照實列在問題清單
  const grab=async(label,fn)=>{try{return await fn();}catch(e){failed[label]=e.message;return null;}};
  const reconDays=async(table,stateTable,lib,methods)=>{
    const st=(await q(`SELECT error,ok_at FROM ${stateTable} WHERE id=1`).catch(()=>({rows:[]}))).rows[0]||{};
    const last=(await q(`SELECT max(synced_at) AS at FROM ${table}`)).rows[0].at;
    const days={};
    for(const d of [yday,day]){   /* 訂單與實收都依開帳日（KK 12/19） */
      const orders=await ordersOfDay(d,'id,items,amount,payer,tappay,status,paid_at');
      const regs=(await q('SELECT venue,opened_at,closed_at FROM pos_registers WHERE day=$1 ORDER BY opened_at',[d])).rows;
      const txs=await txsOfDays(table,'*',d,d);
      const r=lib.reconcile(orders,txs,{venues:null,registers:regs});days[d]={diff:r.diff,by_venue:r.by_venue};
    }
    return {configured:entities.ENTITIES.some(en=>lib.configured(process.env,en)),sync_error:st.error||null,synced_at:st.ok_at||last||null,days};
  };
  await Promise.all([
    grab('營收',async()=>{const regs=await ledgerRegisters(new Date(+from-LEDGER_PAD),new Date(now+60e3));src.ledger_registers=regs;src.orders=(await q('SELECT id,items,amount,payer,tappay,status,paid_at FROM table_orders WHERE paid_at>=$1',[new Date(+from-LEDGER_PAD)])).rows.map(o=>({...o,ledger_day:posRegister.orderLedgerDay(o,regs)}));}),   /* 營收依開帳日（KK 12/19） */
    grab('帳本',async()=>{src.registers=(await q('SELECT id,day,venue,opened_at,closed_at,expected_cash,counted_cash,diff,close_note FROM pos_registers WHERE day>=$1 OR closed_at IS NULL ORDER BY opened_at',[yday])).rows;}),
    grab('LINE Pay 對帳',async()=>{(src.recon||={}).linepay=await reconDays('linepay_transactions','linepay_sync_state',linepay);}),
    grab('中信對帳',async()=>{(src.recon||={}).ctbc=await reconDays('ctbc_transactions','ctbc_sync_state',ctbc);}),
    grab('線上預付',async()=>{const rows=(await q(`SELECT s.venue,s.table_no,s.space,s.items,(SELECT max(o.paid_at) FROM table_orders o WHERE o.session_id=s.id AND o.status<>'void') AS paid_at FROM table_sessions s WHERE s.status='open' AND s.space->>'prepaid'='true' AND s.space->>'in_at' IS NULL`)).rows;
      const waiting={};for(const v of ['STAY','REST']){const w=posRegister.prepaidWaiting(rows.filter(r=>r.venue===v),now);if(w.count)waiting[v]=w;}
      const miss=(await q(`SELECT items FROM table_orders WHERE status<>'void' AND payer->>'method'='stripe' AND payer->>'online'='true' AND COALESCE(payer->>'card_qr','')<>'true' AND paid_at>=$1 AND paid_at<now()-interval '1 hour' AND COALESCE(invoice->>'status','') NOT IN ('issued','void') AND invoice->>'skipped' IS NULL`,[ONLINE_INVOICE_FROM+'T00:00:00+08:00'])).rows;
      const noCfg=[...new Set(miss.map(o=>invoiceEntity(o)).filter(e=>!ezpayInvoice.configured(process.env,e)))].map(e=>entities.ENTITY_LABEL[e]).join('、');
      src.prepaid={waiting,invoice_missing:miss.length,invoice_cfg_missing:noCfg};}),
    grab('桌況',async()=>{src.sessions=(await q("SELECT id,table_no,items,created_at FROM table_sessions WHERE status='open'")).rows;}),
    grab('出餐單佇列',async()=>{src.print_jobs=(await q("SELECT count(*)::int AS count,min(created_at) AS oldest FROM pos_kitchen_print_jobs WHERE claimed_at IS NULL AND id NOT LIKE 'rp\\_%'")).rows[0];}),
    grab('呼叫服務',async()=>{src.service_calls=serviceCalls.pending(serviceCalls.normalize(await contentValue('service_calls'))).map(c=>({...c,kind_label:serviceCalls.KINDS[c.kind]?.zh}));}),
    grab('點餐暫停',async()=>{src.pause=tableOrders.parsePause(await contentValue('ordering_pause'));}),
    grab('菜單',async()=>{src.menu_items=tableOrders.MenuLib.parseMenuDoc(await contentValue('menu')).items||[];}),
    grab('出勤',async()=>{
      src.working=(await q('SELECT a.staff_id,p.name,a.venue,a.clock_in FROM pos_attendance a JOIN pos_staff p ON p.id=a.staff_id WHERE a.clock_out IS NULL ORDER BY a.clock_in')).rows;
      src.attendance_today=(await q('SELECT staff_id FROM pos_attendance WHERE day=$1',[day])).rows;
      src.shifts=(await q('SELECT s.staff_id,p.name,s.day,s.venue,s.start_time,s.end_time FROM pos_shifts s JOIN pos_staff p ON p.id=s.staff_id WHERE s.day=$1 AND p.active',[day])).rows;}),
    grab('庫存',async()=>{src.inventory=(await q('SELECT name,unit,qty::float AS qty,safety_qty::float AS safety_qty,active FROM pos_inventory_items WHERE active')).rows;}),
    grab('訂位',async()=>{src.reservations=(await q(`SELECT to_char(reserve_date,'YYYY-MM-DD') AS reserve_date,reserve_time,party_size,status FROM dining_reservations WHERE deleted_at IS NULL AND reserve_date>=CURRENT_DATE AND reserve_date<CURRENT_DATE+14`)).rows.map(r=>({...r,venue:tableOrders.reservationVenue(r.reserve_time)}));}),
    grab('場地申請',async()=>{src.applications_pending=(await q("SELECT id,title,starts_at FROM event_applications WHERE status='pending' ORDER BY starts_at")).rows;}),
    grab('活動',async()=>{src.events=(await q(`SELECT e.id,e.title,e.starts_at,e.status,e.capacity,(SELECT COALESCE(SUM(r.quantity),0)::int FROM event_regs r WHERE r.event_id=e.id AND r.status='registered') AS reg_count FROM events e WHERE e.starts_at>=now()-interval '3 hours' AND e.starts_at<=now()+interval '7 days' AND COALESCE(e.status,'')<>'已取消'`)).rows;}),
    grab('IG 排程',async()=>{src.ig={errors:(await q("SELECT id,title FROM social_posts WHERE platform='ig' AND status='error' ORDER BY updated_at DESC LIMIT 5")).rows,
      stale:(await q(`SELECT id,title,to_char(scheduled_at AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD HH24:MI') AS at FROM social_posts WHERE platform='ig' AND status='scheduled' AND scheduled_at<=now()-interval '24 hours' ORDER BY scheduled_at`)).rows};}),
    grab('客人回饋',async()=>{src.feedback=(await q("SELECT table_no,rating,text,created_at FROM order_feedback WHERE created_at>now()-interval '3 days' ORDER BY created_at DESC")).rows;}),
    grab('找碴回報',async()=>{src.bugs_pending=(await q("SELECT count(*)::int AS n FROM bug_reports WHERE status='pending'")).rows[0].n;}),
  ]);
  res.set('Cache-Control','no-store');
  res.json(execBoard.build(src,{now,salesSummary:tableOrders.salesSummary}));
}));
/* ---- 高管總覽 end ---- */
/* 日結報表：依營業日（凌晨 03:00 前算前一天）彙總營收、付款方式、品項銷量、時段；CSV 由前端組 */
app.get('/api/admin/sales',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  const day=/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day||''))?String(req.query.day):await currentLedgerDay(venues);   /* 預設＝該品牌開著的帳本日（KK 12/19） */
  const orders=await ordersOfDay(day,'id,session_id,table_no,items,amount,payer,tappay,invoice,status,paid_at,void_reason,voided_by,(SELECT s.created_at FROM table_sessions s WHERE s.id=table_orders.session_id) AS opened_at');   /* opened_at：時段看開桌時間（後結帳，KK 11/15） */   /* 依開帳日認列（KK 11/5） */
  // LINE Pay 對帳：同一營業日 LINE Pay 後台實收 vs POS 登記為 LINE Pay 的單；LINE Pay 後台不分店別，依當天開關帳時間把每筆實收歸到在咖啡／三點水
  const registers=(await q('SELECT venue,opened_at,closed_at FROM pos_registers WHERE day=$1 ORDER BY opened_at',[day])).rows;
  const txs=await txsOfDays('linepay_transactions','id,type,amount,paid_at,method,provider,origin_id,order_no,card_last4,confirm_no,claim_venue,claim_reason,entity',day,day);   /* 實收也依開帳日，與訂單同口徑（KK 12/19） */
  const last=(await q('SELECT max(synced_at) AS at FROM linepay_transactions')).rows[0].at;
  const syncState=(await q('SELECT error,failed_at FROM linepay_sync_state WHERE id=1').catch(()=>({rows:[]}))).rows[0]||{};
  const lp=linepay.reconcile(orders,txs,{venues,registers});
  // 中信行動刷卡對帳：中信商店管理平台實收（每 15 分鐘＋每日 04:40 同步）vs POS 登記為信用卡（ctbc，含歷史 taishin／card）的單
  const ctTxs=await txsOfDays('ctbc_transactions','id,type,amount,paid_at,card_no,card_last4,auth_code,biz,progress,settle,settle_date,pay_date,terminal_id,device_user,note,claim_venue,claim_reason,entity',day,day);
  const ctLast=(await q('SELECT max(synced_at) AS at FROM ctbc_transactions')).rows[0].at;
  const ctState=(await q('SELECT error,failed_at,ok_at FROM ctbc_sync_state WHERE id=1').catch(()=>({rows:[]}))).rows[0]||{};
  const ct=ctbc.reconcile(orders,ctTxs,{venues,registers});
  const methodLabels=Object.fromEntries((await paymentMethodsList()).map(m=>[m.code,m.label]));
  let names={};try{const menuAll=tableOrders.menuIndex(await contentValue('menu'),undefined,{all:true});names=Object.fromEntries([...menuAll.values()].filter(i=>i.id&&i.zh).map(i=>[i.id,i.zh]));}catch(e){}
  const from=new Date(day+'T03:00:00+08:00');
  res.json({...tableOrders.salesSummary(orders,{venues,now:from,names}),day,csv:tableOrders.salesCsvRows(orders,{venues,methodLabels,names}),linepay:{...lp,configured:linepay.configured(),synced_at:last,sync_error:syncState.error||null,sync_failed_at:syncState.failed_at||null,csv:linepay.csvRows(lp.rows)},ctbc:{...ct,configured:ctbc.configured(),synced_at:ctState.ok_at||ctLast||null,sync_error:ctState.error||null,sync_failed_at:ctState.failed_at||null,csv:ctbc.csvRows(ct.rows)}});
}));
/* 銷量／客群分析（POS「銷量」「客群」分頁）：跨營業日區間，最多 93 天；作廢不計。新客＝該會員第一張成立單落在這個區間 */
app.get('/api/admin/analytics',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  let range;try{range=tableOrders.analyticsRange(req.query,Date.now(),req.query.to===undefined?await currentLedgerDay(venues):null);}catch(e){if(e.status===400)return res.status(400).json({error:e.message});throw e;}
  const {from,to}=range,w=ledgerWindow(from,to),start=w.padFrom,end=w.padTo,aregs=await ledgerRegisters(start,end);   /* 營業日依開帳日（KK 12/19） */
  const orders=(await q(`SELECT id,session_id,table_no,items,amount,payer,tappay,status,paid_at,(SELECT s.created_at FROM table_sessions s WHERE s.id=table_orders.session_id) AS opened_at FROM table_orders WHERE status<>'void' AND paid_at>=$1 AND paid_at<$2 ORDER BY paid_at`,[start,end])).rows.map(o=>({...o,ledger_day:posRegister.orderLedgerDay(o,aregs)}));
  const first=(await q(`SELECT payer->>'member_id' AS mid,min(paid_at) AS at FROM table_orders WHERE status<>'void' AND payer->>'member_id' IS NOT NULL GROUP BY 1`)).rows;
  const firstPaid=Object.fromEntries(first.map(r=>[r.mid,new Date(r.at).toISOString()]));
  // 來客受眾：開桌場次的人數／小孩／外國人（POS 開桌時選）
  const sess=(await q(`SELECT id,table_no,party_votes,created_at FROM table_sessions WHERE created_at>=$1 AND created_at<$2 AND party_votes ? '__pos'`,[start,end])).rows;
  let names={};try{const menuAll=tableOrders.menuIndex(await contentValue('menu'),undefined,{all:true});names=Object.fromEntries([...menuAll.values()].filter(i=>i.id&&i.zh).map(i=>[i.id,i.zh]));}catch(e){}
  const sessDay=s=>posRegister.ledgerDay(s.created_at,aregs);   /* 開桌依開帳日 */
  res.json({...tableOrders.analyticsSummary(orders,{venues,from,to,firstPaid,names}),visitors:tableOrders.visitorSummary(sess,{venues,from,to,dayOf:sessDay}),foreign:tableOrders.foreignSummary(sess,orders,{venues,from,to,dayOf:sessDay})});
}));
/* 查單：某營業日的全部單（含作廢），可用桌號／金額／發票號碼搜尋；給櫃檯重印收據明細、補開發票、作廢 */
app.get('/api/admin/orders/history',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  const day=/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day||''))?String(req.query.day):await currentLedgerDay(venues);
  const needle=tableOrders.cleanText(req.query.q,40).toUpperCase();
  const cols='id,session_id,table_no,items,amount,payer,tappay,invoice,status,paid_at,ready_at,done_at,void_reason,voided_by,user_id';
  /* 查單依開帳日認列，與日結同口徑（KK 12/19 取代 11/17 的 03:00 換日） */
  const w=ledgerWindow(day),hregs=await ledgerRegisters(w.padFrom,w.padTo);
  const orders=(await q(`SELECT ${cols} FROM table_orders WHERE paid_at>=$1 AND paid_at<$2 ORDER BY paid_at DESC`,[w.padFrom,w.padTo])).rows
    .filter(o=>posRegister.orderLedgerDay(o,hregs)===day)
    .filter(o=>tableOrders.orderOwnedByVenues(o,venues))
    .filter(o=>!needle||posSpace.matchesTable(o.table_no,o.items?.[0]?.venue,needle)||String(o.amount)===needle||String(o.invoice?.number||'').toUpperCase().includes(needle)||o.id.toUpperCase().endsWith(needle))
    .map(o=>({...o,paid_at:new Date(o.paid_at).toISOString(),stations:tableOrders.splitByStation(o)}));
  const ledgerRows=orders.length?(await q('SELECT venue,day,opened_at,closed_at FROM pos_registers WHERE opened_at <= $1',[w.padTo])).rows.map(regDay):[];
  for(const o of orders){o.can_void=tableOrders.voidLedgerEligible(o,ledgerRows,{display:true});o.can_edit=posRegister.orderEditable(o,ledgerRows);}   /* 改付款方式：原帳本還開著（KK 12/19） */
  /* 查單補入會員用（KK 11/5）：附上這桌登入過的會員，店員直接點選 */
  const sids=[...new Set(orders.map(o=>o.session_id).filter(Boolean))];
  const srows=sids.length?(await q('SELECT id,members,status FROM table_sessions WHERE id=ANY($1)',[sids])).rows:[];
  const mem=new Map(srows.map(r=>[r.id,(r.members||[]).map(m=>({id:m.id,name:m.name||''}))])),sopen=new Map(srows.map(r=>[r.id,r.status==='open']));
  for(const o of orders){o.table_members=mem.get(o.session_id)||[];o.session_open=sopen.get(o.session_id)??false;}
  res.json({day,orders,count:orders.length});
}));
/* ===== 開關帳（帳本）：在咖啡／三點水各自一本（品牌 × 營業日）。開帳放零用金 → 臨時收支 → 小結（只看）→ 關帳（點鈔、短溢）；關帳後該品牌不可再結帳，超管可重開 ===== */
/* 沒關的舊帳只延到隔一個營業日（BOWEN 11/5：10/12 測試帳沒關，在咖啡 11/3 起的單全被認到 10/12，查單／日結撈不到）；再更早的開著的帳視為作廢，不吃單、不擋開帳 */
const dayMinus1=d=>new Date(Date.parse(String(d).slice(0,10)+'T12:00:00Z')-86400e3).toISOString().slice(0,10);
const liveFloor=()=>dayMinus1(tableOrders.MenuLib.businessDay());
async function registersOpenMap(client,day){
  const rows=(await (client||{query:q}).query('SELECT id,venue,opened_by,closed_at FROM pos_registers WHERE closed_at IS NULL ORDER BY opened_at')).rows;   /* 目前帳只看未關帳，不以營業日判斷 */
  // 已關帳且當日沒有再開一本的品牌也要擋結帳：取當日最後一本
  const last=(await (client||{query:q}).query('SELECT DISTINCT ON (venue) id,venue,opened_by,closed_at FROM pos_registers WHERE day=$1 ORDER BY venue,opened_at DESC',[day])).rows;
  const map={};for(const r of last)map[r.venue]=r;for(const r of rows)map[r.venue]=r;return map;
}
const dayParam=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):tableOrders.MenuLib.businessDay();
const dayRange=day=>{const from=new Date(day+'T03:00:00+08:00');return [from,new Date(+from+86400e3)];};
async function registerSummary(reg,client){
  const query=client?client.query.bind(client):q;
  const regDayStr=reg.day instanceof Date?reg.day.toISOString().slice(0,10):String(reg.day).slice(0,10),[from]=dayRange(regDayStr);
  const orders=await ordersOfRegister(reg,'id,table_no,items,amount,payer,tappay,invoice,status,paid_at',client);   /* 每一本帳只算自己的開帳～關帳期間 */
  const sales=tableOrders.salesSummary(orders,{venues:[reg.venue],now:from});
  const tipMoves=await tipPayoutCashMoves(client);
  const moves=(await query('SELECT id,type,amount,reason,staff,receipt_photo,drawer,created_at FROM pos_cash_moves WHERE register_id=$1 ORDER BY created_at',[reg.id])).rows.map(m=>tipMoves.has(m.id)?{...m,locked:'tip'}:m);   /* 打賞支付產生的支出不可在日結改／刪（要對得上打賞帳） */
  const counts=(await query('SELECT id,counted_cash,expected_cash,diff,denominations,note,counted_by,created_at FROM pos_register_counts WHERE register_id=$1 ORDER BY created_at DESC',[reg.id])).rows;
  const summary=posRegister.expectedCash({opening_cash:reg.opening_cash,cash_sales:sales.by_method.cash||0,moves,split:posRegister.pettySplit(regDayStr)});   /* KK 11/17：臨時收支走零用金袋，不算錢櫃 */
  const methods=await paymentMethodsList(posPaymentMethods.groupsOf([reg.venue]),[reg.venue],client),accounts=posRegister.accountsOf(sales.by_method),labels={};
  for(const m of methods){labels[m.code]=m.label;if(m.active&&m.code!=='cash'&&!posRegister.LEGACY_CARD.includes(m.code))accounts[m.code]??=0;}
  labels.stripe='Stripe 線上刷卡';   // 會員 App 商店線上付款，對 Stripe 後台實收
  /* 線上預付（KK 11/18）：官網／App 付款（payer.online、非櫃檯刷卡 QR）不是店員經手的錢，從店員核對帳戶拿掉，由總部對 Stripe 後台；
     營收照收款日認列不變。另列這本帳期間到店核銷的預付（只顯示、不計營收）與還沒到場的預付。 */
  const onlineOrders=orders.filter(o=>o.status!=='void'&&posRegister.isOnlinePrepaid(o)&&tableOrders.orderOwnedByVenues(o,[reg.venue]));
  const onlineAmt=onlineOrders.reduce((a,o)=>a+(Number(o.amount)||0),0);
  if(onlineAmt){accounts.stripe=(accounts.stripe||0)-onlineAmt;if(accounts.stripe<=0)delete accounts.stripe;labels.stripe='Stripe 櫃檯刷卡';}
  summary.online_prepaid={amount:onlineAmt,count:onlineOrders.length,list:onlineOrders.map(o=>({table_no:o.table_no,amount:Number(o.amount)||0,paid_at:o.paid_at,name:o.payer?.name||'',invoice:o.invoice?.number||''}))};
  const dFrom=new Date(reg.opened_at),dTo=reg.closed_at?new Date(reg.closed_at):new Date();   /* 依帳本開帳～關帳（跨日沒關的帳也不漏） */
  summary.prepaid_checkins=(await query(`SELECT s.table_no,s.space,s.items,(SELECT max(o.paid_at) FROM table_orders o WHERE o.session_id=s.id AND o.status<>'void') AS paid_at FROM table_sessions s
    WHERE s.venue=$1 AND s.space->>'online'='true' AND s.space->>'in_at' IS NOT NULL AND (s.space->>'in_at')::timestamptz>=$2 AND (s.space->>'in_at')::timestamptz<$3 ORDER BY s.space->>'in_at'`,[reg.venue,dFrom,dTo])).rows
    .map(r=>({table_no:r.table_no,member:r.space?.member_name||'',in_at:r.space?.in_at,paid_at:r.paid_at,plan:posSpace.planLines(r.items).map(l=>l.zh).join('、'),amount:posSpace.planLines(r.items).reduce((a,l)=>a+(Number(l.price)||0)*(Number(l.qty)||0),0),earlier:!!r.paid_at&&tableOrders.MenuLib.businessDay(r.paid_at)<regDayStr}));
  summary.prepaid_waiting=posRegister.prepaidWaiting((await query(`SELECT s.table_no,s.space,s.items,(SELECT max(o.paid_at) FROM table_orders o WHERE o.session_id=s.id AND o.status<>'void') AS paid_at FROM table_sessions s
    WHERE s.status='open' AND s.venue=$1 AND s.space->>'prepaid'='true' AND s.space->>'in_at' IS NULL`,[reg.venue])).rows);
  summary.wallet_paid=sales.by_method.wallet||0;   /* 會員錢包折抵（KK 12/10）：營收照算、另列給店員看；不是店員經手的錢，不進帳戶核對、不算收款總額 */
  summary.reconciliation_accounts=accounts;summary.account_labels=labels;
  return {sales,moves,counts,summary,report:posRegister.registerReport({...reg,day:String(reg.day instanceof Date?reg.day.toISOString().slice(0,10):reg.day).slice(0,10),note:reg.close_note||reg.note},summary,sales,moves,counts[0]||null)};
}
const regDay=r=>({...r,day:r.day instanceof Date?r.day.toISOString().slice(0,10):String(r.day).slice(0,10)});
/* 日期認列依開帳日（KK 11/5）：結帳時間落在同品牌某本帳的開帳～關帳（還沒關＝到現在）之間，就算那本帳的營業日；不在任何帳內才照 03:00 換日 */
function orderLedgerVenue(o){const it=(Array.isArray(o.items)?o.items:[]).find(l=>l&&l.venue);return it?it.venue:'';}
/* 帳本小結與關帳必須按個別帳本切分，而不是只按營業日；同日交班後的新帳不可重算前一班。 */
async function ordersOfRegister(reg,cols,client){
  const from=new Date(reg.opened_at),to=reg.closed_at?new Date(reg.closed_at):new Date();
  const rows=(await (client||{query:q}).query(`SELECT ${cols} FROM table_orders WHERE paid_at>=$1 AND paid_at<$2 ORDER BY paid_at`,[from,to])).rows;
  const venue=reg.venue;return rows.filter(o=>orderLedgerVenue(o)===venue);
}
/* 營業日一律依開帳日（KK 12/19）：規則只在 posRegister.ledgerDay，這裡只負責撈資料。撈的時間窗前後各多 2 天，再依開帳日過濾 */
const LEDGER_PAD=2*86400e3;
const ledgerWindow=(fromDay,toDay=fromDay)=>{const from=new Date(fromDay+'T03:00:00+08:00'),to=new Date(Date.parse(toDay+'T03:00:00+08:00')+86400e3);return {from,to,padFrom:new Date(+from-LEDGER_PAD),padTo:new Date(+to+LEDGER_PAD)};};
async function ledgerRegisters(padFrom,padTo,client){
  return (await (client||{query:q}).query('SELECT id,venue,day,opened_at,closed_at FROM pos_registers WHERE opened_at<$2 AND (closed_at IS NULL OR closed_at>$1)',[padFrom,padTo])).rows.map(regDay);
}
/* 品牌目前的營業日（品牌 POS 預設日期）：該品牌還開著的帳本日；全品牌頁或沒開帳才用 03:00 */
async function currentLedgerDay(venues){
  const now=Date.now(),regs=await ledgerRegisters(new Date(now-LEDGER_PAD),new Date(now+60e3));
  return posRegister.currentLedgerDay(regs,venues,now);
}
async function ordersOfDay(day,cols){
  const w=ledgerWindow(day),regs=await ledgerRegisters(w.padFrom,w.padTo);
  const rows=(await q(`SELECT ${cols} FROM table_orders WHERE paid_at>=$1 AND paid_at<$2 ORDER BY paid_at`,[w.padFrom,w.padTo])).rows;
  return rows.map(o=>({...o,ledger_day:posRegister.orderLedgerDay(o,regs)})).filter(o=>o.ledger_day===day);   /* 帶 ledger_day：CSV 營業日欄與報表同口徑 */
}
/* 收單交易（LINE Pay／中信）依開帳日：交易歸屬法人的帳本 */
async function txsOfDays(table,cols,fromDay,toDay){
  const w=ledgerWindow(fromDay,toDay),regs=await ledgerRegisters(w.padFrom,w.padTo);
  const rows=(await q(`SELECT ${cols} FROM ${table} WHERE paid_at>=$1 AND paid_at<$2 ORDER BY paid_at`,[w.padFrom,w.padTo])).rows;
  return rows.map(t=>({...t,ledger_day:linepay.txDay(t,regs)})).filter(t=>t.ledger_day>=fromDay&&t.ledger_day<=toDay);
}
/* 跨區間版 ordersOfDay：每張單算出開帳日認列的 ledger_day（規則同 ordersOfDay），只留落在 fromDay～toDay 的單 */
async function ordersOfLedgerRange(fromDay,toDay,cols){
  const w=ledgerWindow(fromDay,toDay),regs=await ledgerRegisters(w.padFrom,w.padTo);
  const rows=(await q(`SELECT ${cols} FROM table_orders WHERE paid_at>=$1 AND paid_at<$2 ORDER BY paid_at`,[w.padFrom,w.padTo])).rows;
  const out=[];for(const o of rows){const ld=posRegister.orderLedgerDay(o,regs);if(ld>=fromDay&&ld<=toDay)out.push({...o,ledger_day:ld});}
  return out;
}
/* 會計對帳報表（admin「會計對帳」，KK 11/15）：區間（最多 93 天）依法人→品牌→營業日彙總營收、稅額、收款方式、發票、現金短溢、LINE Pay／中信差額；只給言文字管理員（不在 FOOD_API，品牌子帳號由 brandDenied 擋） */
app.get('/api/admin/accounting',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  let r;try{r=accountingReport.range(req.query);}catch(e){if(e.status===400)return res.status(400).json({error:e.message});throw e;}
  const orders=await ordersOfLedgerRange(r.from,r.to,'id,session_id,table_no,items,amount,payer,tappay,invoice,status,paid_at,void_reason');
  const registers=(await q('SELECT id,day,venue,opened_at,closed_at,diff,counted_cash,expected_cash FROM pos_registers WHERE day>=$1 AND day<=$2 ORDER BY opened_at',[r.from,r.to])).rows;
  const linepayTxs=await txsOfDays('linepay_transactions','id,type,amount,paid_at,method,provider,origin_id,order_no,card_last4,confirm_no,claim_venue,entity',r.from,r.to);   /* 實收依開帳日（KK 12/19） */
  const ctbcTxs=await txsOfDays('ctbc_transactions','id,type,amount,paid_at,card_no,card_last4,auth_code,biz,progress,settle,settle_date,pay_date,terminal_id,device_user,note,claim_venue,entity',r.from,r.to);
  const methodLabels=Object.fromEntries((await paymentMethodsList()).map(m=>[m.code,m.label]));
  res.set('Cache-Control','no-store');
  res.json(accountingReport.build({...r,orders,registers,linepayTxs,ctbcTxs,methodLabels}));
}));
/* 列出某營業日兩品牌的帳本狀態（沒開＝null）＋每本的即時小結 */
app.get('/api/admin/registers',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  const day=/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.day||''))?String(req.query.day):await currentLedgerDay(venues);   /* 預設＝開著的帳本日（KK 12/19） */
  const today=day===tableOrders.MenuLib.businessDay()||day===await currentLedgerDay(venues);   /* 看帳不看時間（KK 11/5）：看今天時，前一個營業日還沒關的帳也列進來，當成目前的帳 */
  const rows=(await q('SELECT * FROM pos_registers WHERE day=$1 OR ($2 AND closed_at IS NULL) ORDER BY opened_at',[day,today])).rows.map(regDay).filter(r=>!venues||venues.includes(r.venue));
  const openSess=rows.some(r=>!r.closed_at)?(await q("SELECT id,table_no,venue,items,pickup_at,pickup_placed_at,shop_at,created_at FROM table_sessions WHERE status='open'")).rows:[];   /* 當班未結帳（KK 11/7） */
  const out=[];for(const r of rows){const s=await registerSummary(r);const pending=r.closed_at?null:posRegister.pendingRevenue(openSess,r.venue,{serviceCharge:tableOrders.MenuLib.serviceCharge});out.push({...r,pending,...s.summary,cash_sales:s.summary.cash_sales,moves:s.moves,counts:s.counts,last_count:s.counts[0]||null,sales:{orders:s.sales.orders,amount:s.sales.amount,collected:s.sales.collected,tip_amount:s.sales.tip_amount,by_method:s.sales.by_method,voided:s.sales.voided,void_amount:s.sales.void_amount},report:r.closed_at?r.report:s.report});}
  /* 零用金袋餘額（KK 11/17）：11/17 起該品牌所有帳本的零用金收支累計（打賞支付算錢櫃不算） */
  const tipSet=await tipPayoutCashMoves();
  const pmoves=(await q('SELECT m.id,m.type,m.amount,m.drawer,r.venue FROM pos_cash_moves m JOIN pos_registers r ON r.id=m.register_id WHERE r.day>=$1',[posRegister.PETTY_SPLIT_FROM])).rows.map(m=>tipSet.has(m.id)?{...m,locked:'tip'}:m);
  for(const r of out)r.petty_balance=r.petty_split?posRegister.pettyBalance(r.venue,pmoves.filter(m=>m.venue===r.venue)):null;
  const pettyBy={};for(const v of Object.keys(posRegister.PETTY_FUND))if(!venues||venues.includes(v))pettyBy[v]=posRegister.pettyBalance(v,pmoves.filter(m=>m.venue===v));
  const byVenue={};for(const v of posRegister.VENUES){if(venues&&!venues.includes(v))continue;byVenue[v]=out.filter(r=>r.venue===v).slice(-1)[0]||null;}
  // 品牌各自獨立（KK 11/4）：總覽只看看得到的品牌，開關帳不受另一店影響
  const all=(await q('SELECT id,venue,opened_at,closed_at,keep_cash FROM pos_registers WHERE day=$1 OR ($2 AND closed_at IS NULL)',[day,today])).rows.filter(r=>!venues||venues.includes(r.venue));
  const tablesBy={};for(const v of posRegister.VENUES){if(!venues||venues.includes(v))tablesBy[v]=await openTablesBlockingClose(v);}
  res.json({day,registers:out,current:byVenue,petty_balance:pettyBy,petty_fund:posRegister.PETTY_FUND,drawer_float:posRegister.DRAWER_FLOATS,active_venue:tableOrders.MenuLib.activeVenue(),open_tables_by:tablesBy,open_tables:[...new Set(Object.values(tablesBy).flat())],...posRegister.registerOverview(all)});
}));
/* 開帳：body { venue, opening_cash?, note?, day? }；同品牌當日還有開著的帳回 409（另一品牌開著不影響，KK 11/4）；沒填零用金就承接同品牌上一本的留存金 */
app.post('/api/admin/registers/open',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  let venue;try{venue=posRegister.registerVenue(req.body?.venue,req.auth.brands);}catch(e){return res.status(e.status||400).json({error:e.message});}
  const day=dayParam(req.body?.day);
  const client=await pool.connect();
  try{await client.query('BEGIN');await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`,['register:'+day+':'+venue]);
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`,['register-open:'+venue]);
    const open=(await client.query('SELECT id,venue,opened_by FROM pos_registers WHERE venue=$1 AND closed_at IS NULL ORDER BY opened_at LIMIT 1',[venue])).rows[0];   /* 還有沒關的帳（不論哪天開的）就不能再開一本 */
    const handover=(await client.query('SELECT id,venue,keep_cash FROM pos_registers WHERE venue=$1 AND closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 1',[venue])).rows[0]||null;   /* 承接同品牌上一本關帳，不限營業日（KK 12/19） */
    let row;try{row=posRegister.openRegister(req.body,{venue,open,handover});}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}
    const id=uid('rg_');
    await client.query('INSERT INTO pos_registers(id,day,venue,opening_cash,opening_denominations,note,opened_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,day,venue,row.opening_cash,row.denominations?JSON.stringify(row.denominations):null,row.note,actorOf(req.auth)||'']);
    await client.query('COMMIT');res.status(201).json({ok:true,id,day,venue,opening_cash:row.opening_cash,denominations:row.denominations});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}));
/* 關帳前要清桌（KK 11/4）：回這個品牌還沒清的桌號（規則在 posRegister.blockingTables；另一品牌的桌不擋） */
async function openTablesBlockingClose(venue,client){
  return posRegister.blockingTables((await (client||{query:q}).query("SELECT table_no,venue,items,pickup_at,pickup_placed_at,shop_at,created_at,space FROM table_sessions WHERE status='open'")).rows,venue);
}
async function loadOpenRegister(req,res){
  if(!ORDER_ID_RE.test(String(req.params.id||'')))return res.status(404).json({error:'找不到這本帳。'})&&null;
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const r=(await q('SELECT * FROM pos_registers WHERE id=$1',[req.params.id])).rows[0];
  if(!r||(venues&&!venues.includes(r.venue))){res.status(404).json({error:'找不到這本帳。'});return null;}
  return regDay(r);
}
/* 收支附一張實拍發票／憑證；存入正式媒體儲存，禁止不附照片記帳。 */
const cashReceiptUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1,fields:4,parts:6}});
function cashReceiptMiddleware(req,res,next){
  cashReceiptUpload.single('receipt')(req,res,err=>err?res.status(400).json({error:err.code==='LIMIT_FILE_SIZE'?'憑證照片不得超過 8 MB。':'憑證上傳失敗，請重試。'}):next());
}
async function saveCashReceipt(file){
  if(!file)throw Object.assign(new Error('請拍攝或上傳發票／憑證照片。'),{status:400});
  const type=sniffImageType(file.buffer);
  if(!['image/jpeg','image/png','image/webp'].includes(type))throw Object.assign(new Error('憑證只接受 JPEG、PNG 或 WebP 照片。'),{status:400});
  const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[type];
  const url=await igPublisher.uploadAsset(file.buffer,`cash-receipt-${crypto.randomUUID()}.${ext}`,type);
  if(!url)throw Object.assign(new Error('憑證儲存失敗，臨時收支未記錄；請稍後重試。'),{status:503});
  return url;
}
/* 現金臨時收支：multipart { type, amount, reason, receipt }；關帳後不能再記 */
app.post('/api/admin/registers/:id/cash',auth,adminOnly,requireDb,cashReceiptMiddleware,wrap(async(req,res)=>{
  const r=await loadOpenRegister(req,res);if(!r)return;
  if(r.closed_at)return res.status(409).json({error:'這本帳已關帳，不能再記臨時收支。'});
  let m;try{m=posRegister.cashMove(req.body);}catch(e){return res.status(e.status||400).json({error:e.message});}
  const receipt_photo=await saveCashReceipt(req.file);
  const id=uid('cm_'),staff=actorOf(req.auth)||'';
  const created=(await q('INSERT INTO pos_cash_moves(id,register_id,type,amount,reason,staff,receipt_photo,drawer) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING created_at',[id,r.id,m.type,m.amount,m.reason,staff,receipt_photo,m.drawer])).rows[0];
  const s=await registerSummary(r);
  res.status(201).json({ok:true,id,...m,receipt_photo,staff,created_at:created.created_at,venue:r.venue,day:r.day,expected_cash:s.summary.expected,petty_split:s.summary.petty_split});
}));
/* 打賞支付（現金）寫進 pos_cash_moves 的 id；這些支出不開放在日結修改／刪除 */
async function tipPayoutCashMoves(client){
  const raw=(await (client||{query:q}).query("SELECT value FROM site_content WHERE key='tip_payouts'")).rows[0]?.value;
  let list=[];try{list=JSON.parse(raw||'{}').payouts||[];}catch{}
  return new Set(list.map(p=>p&&p.cash_move).filter(Boolean));
}
/* 編輯／刪除臨時收支（KK 11/7）：只限開帳中的帳本；打賞支付產生的支出擋下；改前改後寫進 POS 操作紀錄 */
async function loadCashMove(req,res,client){
  const r=await loadOpenRegister(req,res);if(!r)return null;
  if(r.closed_at){res.status(409).json({error:'這本帳已關帳，不能再改臨時收支。'});return null;}
  if(!/^cm_[\w-]{1,60}$/.test(String(req.params.moveId||''))){res.status(404).json({error:'找不到這筆臨時收支。'});return null;}
  const m=(await client.query('SELECT id,type,amount,reason,staff,receipt_photo,drawer,created_at FROM pos_cash_moves WHERE id=$1 AND register_id=$2 FOR UPDATE',[req.params.moveId,r.id])).rows[0];
  if(!m){res.status(404).json({error:'找不到這筆臨時收支。'});return null;}
  if((await tipPayoutCashMoves(client)).has(m.id)){res.status(409).json({error:'這筆是支付打賞，請到「打賞」處理，不能在日結修改。'});return null;}
  return {r,m};
}
const cashMoveText=m=>`${m.type==='in'?'收入':'支出'} ${m.amount} ${m.reason}`;
app.patch('/api/admin/registers/:id/cash/:moveId',auth,adminOnly,requireDb,cashReceiptMiddleware,wrap(async(req,res)=>{
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const got=await loadCashMove(req,res,client);if(!got){await client.query('ROLLBACK');return;}
    let m;try{m=posRegister.cashMove({type:got.m.type,amount:got.m.amount,reason:got.m.reason,...req.body});}catch(e){await client.query('ROLLBACK');return res.status(e.status||400).json({error:e.message});}
    if(!req.file&&!got.m.receipt_photo){await client.query('ROLLBACK');return res.status(400).json({error:'舊紀錄沒有憑證，修改前請補拍發票／憑證。'});}
    const receipt_photo=req.file?await saveCashReceipt(req.file):got.m.receipt_photo;
    await client.query('UPDATE pos_cash_moves SET type=$2,amount=$3,reason=$4,receipt_photo=$5,drawer=$6 WHERE id=$1',[got.m.id,m.type,m.amount,m.reason,receipt_photo,m.drawer]);
    await client.query('COMMIT');
    req.posLogDetail=`${cashMoveText(got.m)} → ${cashMoveText(m)}`.slice(0,500);
    const s=await registerSummary(got.r);
    res.json({ok:true,id:got.m.id,...m,receipt_photo,before:{type:got.m.type,amount:got.m.amount,reason:got.m.reason,receipt_photo:got.m.receipt_photo},staff:got.m.staff,created_at:got.m.created_at,venue:got.r.venue,day:got.r.day,expected_cash:s.summary.expected});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}));
app.delete('/api/admin/registers/:id/cash/:moveId',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const got=await loadCashMove(req,res,client);if(!got){await client.query('ROLLBACK');return;}
    await client.query('DELETE FROM pos_cash_moves WHERE id=$1',[got.m.id]);
    await client.query('COMMIT');
    req.posLogDetail=`刪除 ${cashMoveText(got.m)}（${got.m.staff||'—'} 記錄）`.slice(0,500);
    const s=await registerSummary(got.r);
    res.json({ok:true,id:got.m.id,deleted:{type:got.m.type,amount:got.m.amount,reason:got.m.reason},expected_cash:s.summary.expected});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}));
/* 小結：不關帳，只回目前應有現金、營收摘要與臨時收支（可列印小結單） */
app.get('/api/admin/registers/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const r=await loadOpenRegister(req,res);if(!r)return;
  const s=await registerSummary(r);
  res.json({...r,...s.summary,moves:s.moves,counts:s.counts,last_count:s.counts[0]||null,sales:s.sales,report:r.closed_at?r.report:s.report});
}));
/* 小結點驗：body { counted_cash? | denominations?{面額:張數}, note? }；不關帳、差額不卡、可多次記錄；回這次點驗與更新後的小結單 */
app.post('/api/admin/registers/:id/count',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const r=await loadOpenRegister(req,res);if(!r)return;
  if(r.closed_at)return res.status(409).json({error:'這本帳已關帳，不能再點驗；要看關帳點鈔請印關帳單。'});
  const s=await registerSummary(r);
  let c;try{c=posRegister.countRegister(req.body,s.summary);}catch(e){return res.status(e.status||400).json({error:e.message});}
  const id=uid('rc_'),by=actorOf(req.auth)||'';
  await q('INSERT INTO pos_register_counts(id,register_id,counted_cash,expected_cash,diff,denominations,note,counted_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,r.id,c.counted_cash,c.expected_cash,c.diff,c.denominations?JSON.stringify(c.denominations):null,c.note,by]);
  const s2=await registerSummary(r);
  res.status(201).json({ok:true,id,...c,counted_by:by,report:s2.report});
}));
/* 關帳：body { counted_cash? | denominations?{面額:張數}, keep_cash?, note? }；差額非 0 要 note；回關帳單 report */
app.post('/api/admin/registers/:id/close',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const initial=await loadOpenRegister(req,res);if(!initial)return;
  const client=await pool.connect();let committed=false;
  try{
  await client.query('BEGIN');
  const r=regDay((await client.query('SELECT * FROM pos_registers WHERE id=$1 FOR UPDATE',[initial.id])).rows[0]);
  if(r.closed_at)return res.status(409).json({error:'這本帳已經關過了。'});
  // 退款已成功但發票等後續步驟失敗時，保留開帳以便重試作廢；與作廢共用帳本列鎖。
  const pendingRefunds=(await client.query("SELECT id,items FROM table_orders WHERE status<>'void' AND payer->'online_refund' IS NOT NULL AND paid_at >= $1",[r.opened_at])).rows;
  if(pendingRefunds.some(o=>{const venue=tableOrders.voidLedgerVenue(o);return !venue||venue===r.venue;}))return res.status(409).json({error:'有訂單已退款但尚未完成作廢，請先完成作廢再關帳。'});
  const openTables=await openTablesBlockingClose(r.venue,client);
  if(openTables.length)return res.status(409).json({error:`還有 ${openTables.length} 桌沒清（${openTables.join('、')}），請先結帳清桌再關帳。`,open_tables:openTables});
  const s=await registerSummary(r,client);
  const version=JSON.stringify([s.summary.expected,s.summary.opening_cash,s.summary.cash_in,s.summary.cash_out,s.sales.amount,s.summary.reconciliation_accounts]);
  if(req.body?.reconciliation_version!==version)return res.status(409).json({error:'營收或帳戶已變更，請重新載入日結並逐項確認。'});
  let c;try{c=posRegister.closeRegister(req.body,s.summary,{accounts:s.summary.reconciliation_accounts,labels:s.summary.account_labels,order_total:s.sales.collected==null?undefined:s.sales.collected-(s.summary.online_prepaid?.amount||0)-(s.summary.wallet_paid||0)});/* 收款總額（營收＋打賞代收）扣掉線上預付與錢包折抵，帳戶實收才對得起來 */}catch(e){return res.status(e.status||400).json({error:e.message});}
  const operator=await resolveOperator(req,req.body?.operator_id,client);
  if(!operator)return res.status(400).json({error:'關帳須輸入員工 PIN，請先選擇有效的操作人員。'});
  const closedBy=operator.name,closedAt=new Date().toISOString();
  const report=posRegister.registerReport({...r,closed_at:closedAt,closed_by:closedBy,...c,note:c.note},s.summary,s.sales,s.moves);
  const u=await client.query('UPDATE pos_registers SET closed_by=$2,closed_at=$3,counted_cash=$4,expected_cash=$5,diff=$6,keep_cash=$7,take_cash=$8,denominations=$9,close_note=$10,report=$11 WHERE id=$1 AND closed_at IS NULL',[r.id,closedBy,closedAt,c.counted_cash,c.expected_cash,c.diff,c.keep_cash,c.take_cash,c.denominations?JSON.stringify(c.denominations):null,c.note,JSON.stringify(report)]);
  if(!u.rowCount)return res.status(409).json({error:'這本帳已經關過了。'});
  await client.query('COMMIT');committed=true;
  res.json({ok:true,id:r.id,...c,report});
  }finally{if(!committed)await client.query('ROLLBACK').catch(()=>{});client.release();}
}));
/* 重開（補單）：言文字管理員，或帶店長識別碼（X-Manager-Pin，KK 12/1 授權店長）；關帳紀錄保留，另開一本新帳接著記 */
app.post('/api/admin/registers/:id/reopen',rateLimit({max:20}),auth,adminOnly,requireDb,superOrManagerPin,wrap(async(req,res)=>{
  const r=await loadOpenRegister(req,res);if(!r)return;
  if(!r.closed_at)return res.status(409).json({error:'這本帳還開著。'});
  const open=(await q('SELECT id,venue FROM pos_registers WHERE venue=$1 AND closed_at IS NULL ORDER BY opened_at LIMIT 1',[r.venue])).rows[0];
  if(open)return res.status(409).json({error:'已經另有一本開著的帳，請先關帳。'});
  const id=uid('rg_');
  await q('INSERT INTO pos_registers(id,day,venue,opening_cash,note,opened_by,reopened_at,reopened_by) VALUES($1,$2,$3,$4,$5,$6,now(),$6)',[id,r.day,r.venue,r.keep_cash||0,'重開補單（接 '+r.id+'）',actorOf(req.auth)||'']);
  res.status(201).json({ok:true,id,day:r.day,venue:r.venue,opening_cash:r.keep_cash||0});
}));
/* ===== 收款帳戶：現金／刷卡／LINE Pay／轉帳為內建（table-orders.PAY_METHODS，不給改／不給停用）；
 * 言文字管理員可另外新增自訂收款帳戶（例如街口支付、另一組轉帳帳號），結帳時一併出現在付款方式選項。
 * 全部品牌子帳號都能讀（櫃檯結帳要用），只有超管能新增／改名／停用。 */
// 2026-10-29 決策：信用卡改用中信行動刷卡（代碼 ctbc，自動抓中信實收對帳），移除台新手機付；
// 結帳畫面只留一個「信用卡」選項。歷史單據的 card／taishin 紀錄不回頭改，標籤仍顯示「信用卡」，日結併入 ctbc 對帳
const MERGED_PAY_LABEL={ctbc:'信用卡'};
/* groups：posPaymentMethods.groupsOf(venues)；null＝全部組（言文字管理員／標籤查詢）。內建付款方式不分組 */
/* venues：POS 目前品牌；LINE Pay／信用卡只在該品牌法人有商店時列出（KK 11/11）。不給＝全部（報表標籤用） */
async function paymentMethodsList(groups=null,venues=null,client){
  const builtin=Object.entries(tableOrders.PAY_METHODS).filter(([code])=>code!=='tappay'&&code!=='stripe'&&code!=='wallet'&&!posRegister.LEGACY_CARD.includes(code)&&(!venues||venues.some(v=>posPaymentMethods.builtinEnabled(code,v)))).map(([code,label])=>({code,label:MERGED_PAY_LABEL[code]||label,active:true,builtin:true}));
  const custom=(await (client||{query:q}).query('SELECT code,label,active,pm_group AS "group" FROM pos_payment_methods ORDER BY created_at')).rows.filter(r=>!groups||groups.includes(r.group)).map(r=>({...r,builtin:false}));
  return [...builtin,...custom];
}
async function activePaymentCodes(groups=null){
  return new Set((await q('SELECT code,pm_group FROM pos_payment_methods WHERE active')).rows.filter(r=>!groups||groups.includes(r.pm_group)).map(r=>r.code));
}
/* POS 設定頁也能管收款帳戶：超管直接過；其他帳號（品牌子帳號／平板員工）要帶店長 4 位數識別碼（X-Manager-Pin，不進網址），
 * 通過後把店長寫進 operator_id，POS 操作紀錄會記是哪位店長改的 */
async function superOrManagerPin(req,res,next){
  try{
    if(req.auth.super===true||req.auth.agent)return next();
    if(req.auth.mcp&&req.auth.operator_staff_id&&!req.get('x-manager-pin')){   // MCP：staff_pin 本身就是店長，不必再帶 manager_pin（KK 12/1）
      const me=(await q('SELECT id,name,role FROM pos_staff WHERE id=$1 AND active',[req.auth.operator_staff_id])).rows[0];
      if(me&&isManagerRole(me.role)){if(req.body&&typeof req.body==='object')req.body.operator_id=me.id;req.managerPin=me;return next();}
    }
    if(req.auth.linked_staff)return res.status(403).json({error:'此操作需要本店店長權限。'});
    const pin=String(req.get('x-manager-pin')||'').trim();
    if(!/^\d{4}$/.test(pin))return res.status(403).json({error:'請輸入店長識別碼。',need_manager_pin:true});
    const mgr=await staffByPin(pin,pinVenue(req,req.body?.venue||req.query?.venue));
    if(!mgr||!isManagerRole(mgr.role))return res.status(403).json({error:'識別碼不正確或不是店長。',need_manager_pin:true});
    if(req.body&&typeof req.body==='object')req.body.operator_id=mgr.id;
    req.managerPin=mgr;
    next();
  }catch(e){next(e);}
}
app.get('/api/admin/payment-methods',auth,adminOnly,requireDb,wrap(async(req,res)=>{res.set('Cache-Control','no-store');res.json({groups:posPaymentMethods.GROUPS,payment_methods:await paymentMethodsList(posPaymentMethods.groupsOf(posScope(req)),posScope(req))});}));
app.post('/api/admin/payment-methods',rateLimit({max:20}),auth,adminOnly,requireDb,superOrManagerPin,wrap(async(req,res)=>{
  const existing=(await q('SELECT code FROM pos_payment_methods')).rows.map(r=>r.code);
  let m;try{m=posPaymentMethods.methodInput(req.body,existing);}catch(e){return res.status(e.status||400).json({error:e.message});}
  if (req.auth.linked_staff && m.group !== posPaymentMethods.groupOf(req.auth.mcp)) return res.status(403).json({error:'只能管理本店收款組別。'});
  await q('INSERT INTO pos_payment_methods(code,label,pm_group,created_by) VALUES($1,$2,$3,$4)',[m.code,m.label,m.group,actorOf(req.auth)||'']);
  res.status(201).json({ok:true,code:m.code,label:m.label,group:m.group,active:true,builtin:false});
}));
/* POS 監視器（KK 11/29）：只有店長或管理員能看。超管直接過；其他帳號（品牌子帳號／平板員工）要店長 4 位數識別碼，
 * 通過後記一筆 POS 操作紀錄（誰、哪個品牌開了監視器）。影像本身走店內 bridge，不經過這裡 */
app.post('/api/admin/cctv/unlock',rateLimit({max:20}),auth,adminOnly,requireDb,superOrManagerPin,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  await recordPosLog(req,'開啟監視器',req.managerPin?{id:req.managerPin.id,name:req.managerPin.name}:null,{detail:req.managerPin?'店長 '+req.managerPin.name:'管理員'});
  res.json({ok:true,by:req.managerPin?.name||'admin'});
}));
app.patch('/api/admin/payment-methods/:code',rateLimit({max:20}),auth,adminOnly,requireDb,superOrManagerPin,wrap(async(req,res)=>{
  const row=(await q('SELECT code,label,active,pm_group AS "group" FROM pos_payment_methods WHERE code=$1',[req.params.code])).rows[0];
  if(!row)return res.status(404).json({error:'找不到這個收款帳戶。'});
  if (req.auth.linked_staff && row.group !== posPaymentMethods.groupOf(req.auth.mcp)) return res.status(403).json({error:'只能管理本店收款組別。'});
  const next={label:row.label,active:row.active};
  if(req.body?.label!==undefined){try{next.label=posPaymentMethods.labelInput(req.body.label);}catch(e){return res.status(e.status||400).json({error:e.message});}}
  if(req.body?.active!==undefined)next.active=req.body.active===true;
  await q('UPDATE pos_payment_methods SET label=$2,active=$3 WHERE code=$1',[row.code,next.label,next.active]);
  res.json({ok:true,code:row.code,...next,group:row.group,builtin:false});
}));
/* ===== POS 裝置綁定＋操作人員密碼登入：店長 Gmail 登入一次綁定該台 iPad，之後員工改用自己的 4 位數密碼登入（不用再經過 Gmail）=====
 * 登入後的身分＝pos_staff（操作人員），依其 venues（所屬品牌）過濾資料，不是靠裝置本身的品牌（裝置可兩店共用）。 */
app.get('/api/pos-devices/:id',requireDb,wrap(async(req,res)=>{
  const id=String(req.params.id||'').trim().slice(0,80);
  if(!id)return res.status(400).json({error:'缺少裝置代碼。'});
  const row=(await q("SELECT 1 FROM pos_devices WHERE device_id=$1 AND lower(bound_by_email)=$2 AND label<>''",[id,POS_ACCOUNT_EMAIL])).rows[0];
  res.json({bound:!!row});
}));
app.post('/api/admin/pos-devices/bind',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const id=String(req.body?.device_id||'').trim().slice(0,80);
  if(!id)return res.status(400).json({error:'缺少裝置代碼。'});
  if(String(req.auth.email||'').toLowerCase()!==POS_ACCOUNT_EMAIL)return res.status(403).json({error:'請用 POS 專用帳號登入，才能啟用員工密碼登入。'});
  const label=String(req.body?.label||'').replace(/[\x00-\x1f]/g,'').trim().slice(0,40);
  if(!label)return res.status(400).json({error:'請輸入這台 POS 的裝置名稱。'});
  await q(`INSERT INTO pos_devices(device_id,bound_by,bound_by_email,label) VALUES($1,$2,$3,$4)
    ON CONFLICT(device_id) DO UPDATE SET bound_by=$2,bound_by_email=$3,label=$4,bound_at=now()`,
    [id,req.auth.sub||'',req.auth.email||'',label]);
  res.json({ok:true});
}));
app.get('/api/admin/pos-devices',auth,adminOnly,superOnly,requireDb,wrap(async(req,res)=>{
  const rows=(await q('SELECT device_id,bound_by_email,label,bound_at FROM pos_devices ORDER BY bound_at DESC')).rows
    .map(r=>({device_id:r.device_id,bound_by_email:r.bound_by_email,label:r.label,bound_at:new Date(r.bound_at).toISOString()}));
  res.json({devices:rows});
}));
app.delete('/api/admin/pos-devices/:id',auth,adminOnly,superOnly,requireDb,wrap(async(req,res)=>{
  await q('DELETE FROM pos_devices WHERE device_id=$1',[String(req.params.id||'')]);
  res.json({ok:true});
}));
/* 操作人員密碼登入：裝置須已綁定；密碼錯誤／裝置未綁定一律用同樣的錯誤訊息（不洩漏哪個原因）。防猜碼：每台每分鐘 12 次，同打卡 */
app.post('/api/pos-devices/:id/pin-login',rateLimit({max:12}),requireDb,wrap(async(req,res)=>{
  const id=String(req.params.id||'').replace(/[\x00-\x1f]/g,'').trim().slice(0,80);
  const bound=id&&(await q('SELECT label FROM pos_devices WHERE device_id=$1 AND lower(bound_by_email)=$2',[id,POS_ACCOUNT_EMAIL])).rows[0];
  const pin=String(req.body?.pin||'').trim();
  if(!bound||!String(bound.label||'').replace(/[\x00-\x1f]/g,'').trim().slice(0,40)||!/^\d{4}$/.test(pin))return res.status(404).json({error:'密碼錯誤，請重新輸入；若是第一次使用，請先用 POS 專用帳號登入這台裝置。'});
  // 品牌先選（KK 11/4）：pos.emoji.tw 先選品牌，進品牌 POS（/atcafe、/3am）才輸入識別碼；識別碼只在該品牌內唯一，所以一定要帶 venue
  const venue=String(req.body?.venue||'').toUpperCase();
  if(!posStaff.VENUES.includes(venue))return res.status(400).json({error:'請先選擇要進入的品牌 POS。'});
  const staff=posStaff.pinMatch((await q('SELECT id,name,venues,active FROM pos_staff WHERE pin=$1 AND active',[pin])).rows,venue);
  if(!staff)return res.status(404).json({error:'密碼錯誤，請重新輸入。'});
  q('INSERT INTO pos_logs(id,venue,actor,operator_id,operator_name,action,detail,method,path) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[uid('pl_'),venue,staff.name,staff.id,staff.name,'登入 POS','裝置 '+id.slice(0,8),'POST','/api/pos-devices/pin-login']).catch(e=>console.error('[pos-log]',e.message));
  res.json({token:signToken({role:'admin',sub:'staff:'+staff.id,operator_staff_id:staff.id,name:staff.name,pos_venue:venue,pos_device:id}),name:staff.name,brands:[venue]});
}));
/* ===== 排班與打卡：員工用 4 位數識別碼在共用平板打卡（不綁登入帳號）；排班＝員工 × 營業日 × 店別；出勤給後台算工時 ===== */
const STAFF_SEL='id,name,pin,venues,role,note,active,created_at,updated_at';
const staffRow=(r,{pin=false}={})=>r&&{id:r.id,name:r.name,venues:r.venues?r.venues.split(','):null,role:r.role||'',note:r.note||'',active:r.active!==false,...(pin?{pin:r.pin}:{}),created_at:new Date(r.created_at).toISOString()};
const shiftRow=r=>({id:r.id,staff_id:r.staff_id,name:r.name,day:r.day instanceof Date?r.day.toISOString().slice(0,10):String(r.day).slice(0,10),venue:r.venue,start_time:r.start_time,end_time:r.end_time,minutes:posStaff.shiftMinutes(r.start_time,r.end_time),note:r.note||''});
const attRow=r=>{const breaks=Array.isArray(r.breaks)?r.breaks:[];const st=posStaff.breakState(breaks,r.clock_in,Date.now(),r.clock_out);
  return {id:r.id,staff_id:r.staff_id,name:r.name,day:r.day instanceof Date?r.day.toISOString().slice(0,10):String(r.day).slice(0,10),venue:r.venue,shift_id:r.shift_id||null,shift_start:r.shift_start||null,shift_end:r.shift_end||null,
  clock_in:new Date(r.clock_in).toISOString(),clock_out:r.clock_out?new Date(r.clock_out).toISOString():null,minutes:r.clock_out?(r.minutes!=null?Number(r.minutes):Math.max(0,posStaff.minutesBetween(r.clock_in,r.clock_out)-(Number(r.break_minutes)||0))):null,
  breaks,break_minutes:r.clock_out?(Number(r.break_minutes)||0):st.break_minutes,on_break:r.clock_out?false:st.on_break,break_since:r.clock_out?null:st.break_since,continuous_minutes:r.clock_out?null:st.continuous_minutes,needs_break:r.clock_out?false:st.needs_break,
  late_minutes:Number(r.late_minutes)||0,early_minutes:Number(r.early_minutes)||0,note:r.note||'',edited_by:r.edited_by||null};};
const dayOffRow=r=>({id:r.id,staff_id:r.staff_id,name:r.name,day:r.day instanceof Date?r.day.toISOString().slice(0,10):String(r.day).slice(0,10),note:r.note||''});
const staffingRow=r=>({venue:r.venue,start:r.start_time,end:r.end_time,headcount:Number(r.headcount)||0});
async function loadStaffing(venues){const rows=(await q('SELECT venue,start_time,end_time,headcount FROM pos_staffing ORDER BY venue,start_time')).rows.map(staffingRow);const list=rows.length?rows:posStaff.DEFAULT_STAFFING;return list.filter(s=>!venues||venues.includes(s.venue));}
/* 操作人員：body 給的 staff_id 存在、在職、子帳號看得到才算數；查不到就當沒給（不擋原動作，只是少了歸屬） */
async function resolveOperator(req, id, client) {
  if (req.auth?.mcp && req.auth.linked_staff) id = req.auth.linked_staff.id;
  if (!id) return null;
  const venues = tableOrders.visibleVenues(req.auth.brands);
  const staff = staffRow((await (client||{query:q}).query(`SELECT ${STAFF_SEL} FROM pos_staff WHERE id=$1 AND active`, [String(id)])).rows[0]);
  if (!staff || !posStaff.staffVisible(staff, venues)) return null;
  return { id: staff.id, name: staff.name };
}
/* 識別碼以品牌為範圍（KK 11/4）：查人一定要先決定品牌。登入鎖單一品牌的人（員工 PIN／品牌子帳號）用自己的品牌；
 * 看全部的管理員才看 requested（前端帶 SCOPE）；都沒有時只有全店唯一的識別碼才認得到（posStaff.pinMatch） */
function pinVenue(req,requested){
  const own=tableOrders.visibleVenues(req.auth&&req.auth.brands);
  if(own&&own.length===1)return own[0];
  const v=String(requested||'').trim().toUpperCase();
  return posStaff.VENUES.includes(v)&&(!own||own.includes(v))?v:'';
}
async function staffByPin(pin,venue){
  const rows=(await q(`SELECT ${STAFF_SEL} FROM pos_staff WHERE pin=$1 AND active`,[String(pin)])).rows.map(r=>staffRow(r,{pin:true}));
  return posStaff.pinMatch(rows,venue||null);
}
/* 認人（不是登入）：平板已用品牌帳號登入，這裡只是疊一層「現在是誰在操作」，供結帳／開桌記錄經手人。防猜碼：每台每分鐘 12 次，同打卡 */
app.post('/api/admin/staff/verify',rateLimit({max:12}),auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const pin=String(req.body?.pin||'').trim();
  if(!/^\d{4}$/.test(pin))return res.status(400).json({error:'請輸入 4 位數識別碼。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const staff=await staffByPin(pin,pinVenue(req,req.body?.venue||req.query.venue));
  if(!staff||!posStaff.staffVisible(staff,venues))return res.status(404).json({error:'識別碼不正確，請再試一次。'});
  const ticket=signToken({op:staff.id,name:staff.name,pos_venue:pinVenue(req,req.body?.venue||req.query.venue)},{purpose:'pos-operator'});
  res.json({ok:true,id:staff.id,name:staff.name,ticket});
}));
/* 員工名單：子帳號只看自己店別（店別為空＝兩店都看得到）；識別碼只有超管／言文字管理員看得到 */
app.get('/api/admin/staff',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  const rows=(await q(`SELECT ${STAFF_SEL} FROM pos_staff ORDER BY active DESC,name`)).rows.map(r=>staffRow(r,{pin:!req.auth.brands})).filter(s=>posStaff.staffVisible(s,venues));
  res.json({staff:rows,count:rows.length});
}));
/* 新增員工：body { name, pin?, venues?, role?, note? }；沒給識別碼就抽一組沒人用的 */
app.post('/api/admin/staff',auth,adminOnly,managerOrAdmin,requireDb,wrap(async(req,res)=>{
  let s;try{s=posStaff.staffInput(req.body,{own:req.auth.brands});}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(managerRoleBlocked(req.auth,s.role))return res.status(403).json({error:'新增店長請管理員到後台操作。'});
  // 識別碼同品牌不可重複、跨品牌可重複（KK 11/4）
  const others=(await q('SELECT id,pin,venues,active FROM pos_staff WHERE active')).rows;
  if(s.pin&&posStaff.pinTaken(s.pin,s.venues,others))return res.status(409).json({error:'這組識別碼在同品牌已有人使用，請換一組。'});
  let pin;try{pin=s.pin||posStaff.randomPin(posStaff.takenPins(s.venues,others));}catch(e){return res.status(e.status||400).json({error:e.message});}
  const id=uid('st_');
  await q('INSERT INTO pos_staff(id,name,pin,venues,role,note,active,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,s.name,pin,s.venues?s.venues.join(','):null,s.role,s.note,s.active,actorOf(req.auth)||'']);
  res.status(201).json({ok:true,id,name:s.name,pin:req.auth.linked_staff?undefined:pin,venues:s.venues,role:s.role,active:s.active});
}));
async function loadStaff(req,res){
  if(!ORDER_ID_RE.test(String(req.params.id||'')))return res.status(404).json({error:'找不到這位員工。'})&&null;
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const r=(await q(`SELECT ${STAFF_SEL} FROM pos_staff WHERE id=$1`,[req.params.id])).rows[0];
  const s=staffRow(r,{pin:true});
  if(!s||!posStaff.staffVisible(s,venues)){res.status(404).json({error:'找不到這位員工。'});return null;}
  return s;
}
/* 編輯員工：部分更新 { name?, pin?, venues?, role?, note?, active? }；active:false＝停用（離職），識別碼釋出 */
app.patch('/api/admin/staff/:id',auth,adminOnly,managerOrAdmin,requireDb,wrap(async(req,res)=>{
  const cur=await loadStaff(req,res);if(!cur)return;
  if(!ownBrandOnly(req.auth,cur.venues))return res.status(403).json({error:'這位員工跨品牌（或不限店別），請管理員到後台修改。'});
  let s;try{s=posStaff.staffInput(req.body,{own:req.auth.brands,existing:cur});}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(managerRoleBlocked(req.auth,cur.role,s.role))return res.status(403).json({error:'店長的資料（或改成店長）請管理員到後台修改。'});
  // 改碼、改品牌、重新啟用都要檢查：同品牌內不可撞碼（KK 11/4）
  const others=(await q('SELECT id,pin,venues,active FROM pos_staff WHERE active AND id<>$1',[cur.id])).rows;
  if(s.active&&posStaff.pinTaken(s.pin||cur.pin,s.venues,others,cur.id))return res.status(409).json({error:s.pin&&s.pin!==cur.pin?'這組識別碼在同品牌已有人使用，請換一組。':'原識別碼在同品牌已被別人使用，請同時指定新識別碼。'});
  await q('UPDATE pos_staff SET name=$2,pin=$3,venues=$4,role=$5,note=$6,active=$7,updated_at=now() WHERE id=$1',[cur.id,s.name,s.pin||cur.pin,s.venues?s.venues.join(','):null,s.role,s.note,s.active]);
  res.json({ok:true,id:cur.id,name:s.name,pin:req.auth.brands?undefined:(s.pin||cur.pin),venues:s.venues,role:s.role,note:s.note,active:s.active});
}));
/* 排班表：query from/to（營業日，預設本週一起 7 天）、venue、staff_id；回每一班＋員工名單 */
app.get('/api/admin/shifts',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.query.venue||''));
  const monday=posStaff.weekOf(/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from||''))?String(req.query.from):tableOrders.MenuLib.businessDay());
  const {from,to}=posStaff.dateRange(req.query.from||monday,req.query.to||posStaff.addDays(req.query.from||monday,6));
  const rows=(await q('SELECT s.id,s.staff_id,p.name,s.day,s.venue,s.start_time,s.end_time,s.note FROM pos_shifts s JOIN pos_staff p ON p.id=s.staff_id WHERE s.day>=$1 AND s.day<=$2 ORDER BY s.day,s.start_time,p.name',[from,to])).rows.map(shiftRow)
    .filter(s=>(!venues||venues.includes(s.venue))&&(!req.query.staff_id||s.staff_id===String(req.query.staff_id)));
  const staff=(await q(`SELECT ${STAFF_SEL} FROM pos_staff WHERE active ORDER BY name`)).rows.map(r=>staffRow(r)).filter(s=>posStaff.staffVisible(s,venues));
  res.json({from,to,days:posStaff.weekDays(from).filter(d=>d<=to),shifts:rows,staff,csv:posStaff.shiftsCsv(rows)});
}));
/* 排一班：body { staff_id, day, venue, start, end, note? }；同員工時間重疊回 409 */
app.post('/api/admin/shifts',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  let s;try{s=posStaff.shiftInput(req.body,{own:req.auth.brands});}catch(e){return res.status(e.status||400).json({error:e.message});}
  const staff=staffRow((await q(`SELECT ${STAFF_SEL} FROM pos_staff WHERE id=$1 AND active`,[s.staff_id])).rows[0]);
  if(!staff||!posStaff.staffVisible(staff,tableOrders.visibleVenues(req.auth.brands)))return res.status(404).json({error:'找不到這位員工。'});
  if(staff.venues&&!staff.venues.includes(s.venue))return res.status(400).json({error:`${staff.name} 只排${staff.venues.map(v=>posStaff.VENUE_LABEL[v]).join('／')}，要排到${posStaff.VENUE_LABEL[s.venue]}請先改員工店別。`});
  const near=(await q('SELECT id,staff_id,day,venue,start_time,end_time FROM pos_shifts WHERE staff_id=$1 AND day BETWEEN $2::date-1 AND $2::date+1',[s.staff_id,s.day])).rows.map(shiftRow);
  const hit=posStaff.shiftConflicts(s,near);
  if(hit)return res.status(409).json({error:`${staff.name} ${hit.day} ${hit.start_time}–${hit.end_time} 已有班，時間重疊。`});
  // 勞基法檢查只提醒不擋（管理者手動調整時自己負責）；排休那天也提醒
  const month=s.day.slice(0,7);
  const mine=(await q('SELECT id,staff_id,day,venue,start_time,end_time FROM pos_shifts WHERE staff_id=$1 AND day BETWEEN ($2::date-14) AND ($2::date+14)',[s.staff_id,s.day])).rows.map(shiftRow);
  const warnings=posStaff.shiftWarnings(s,mine);
  if((await q('SELECT 1 FROM pos_days_off WHERE staff_id=$1 AND day=$2',[s.staff_id,s.day])).rowCount)warnings.unshift(`${staff.name} 這天有排休`);
  const id=uid('sh_');
  await q('INSERT INTO pos_shifts(id,staff_id,day,venue,start_time,end_time,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,s.staff_id,s.day,s.venue,s.start,s.end,s.note,actorOf(req.auth)||'']);
  res.status(201).json({ok:true,id,staff_id:s.staff_id,name:staff.name,day:s.day,venue:s.venue,start_time:s.start,end_time:s.end,minutes:s.minutes,note:s.note,warnings,month});
}));
/* 自動排班：body { from }（該週任一天，以週一起 7 天）；依人力需求把沒排休、不違反勞基法規則的員工排進去；既有班保留。回新增的班與排不滿的警示 */
app.post('/api/admin/shifts/auto',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=tableOrders.visibleVenues(req.auth.brands,String(req.body?.venue||''));
  const monday=posStaff.weekOf(/^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.from||''))?String(req.body.from):tableOrders.MenuLib.businessDay());
  const sunday=posStaff.addDays(monday,6);
  const staff=(await q(`SELECT ${STAFF_SEL} FROM pos_staff WHERE active ORDER BY name`)).rows.map(r=>staffRow(r)).filter(s=>posStaff.staffVisible(s,venues));
  const shifts=(await q('SELECT s.id,s.staff_id,p.name,s.day,s.venue,s.start_time,s.end_time,s.note FROM pos_shifts s JOIN pos_staff p ON p.id=s.staff_id WHERE s.day BETWEEN ($1::date-31) AND ($2::date+14)',[monday,sunday])).rows.map(shiftRow);
  const daysOff=(await q('SELECT id,staff_id,day,note FROM pos_days_off WHERE day BETWEEN $1 AND $2',[monday,sunday])).rows.map(r=>({staff_id:r.staff_id,day:r.day}));
  const staffing=await loadStaffing(venues);
  const out=posStaff.autoSchedule({monday,staff,daysOff,shifts,staffing,venues});
  const by=actorOf(req.auth)||'';
  for(const s of out.added){s.id=uid('sh_');await q('INSERT INTO pos_shifts(id,staff_id,day,venue,start_time,end_time,note,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[s.id,s.staff_id,s.day,s.venue,s.start,s.end,s.note,by]);}
  res.json({ok:true,from:monday,to:sunday,added:out.added.map(s=>({id:s.id,staff_id:s.staff_id,name:s.name,day:s.day,venue:s.venue,start_time:s.start,end_time:s.end,minutes:s.minutes,note:s.note})),warnings:out.warnings});
}));
/* 排休：員工自己填（平板排班頁）或管理者代填；query from/to 預設本週起 5 週 */
app.get('/api/admin/shifts/days-off',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=posScope(req);
  const monday=posStaff.weekOf(/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from||''))?String(req.query.from):tableOrders.MenuLib.businessDay());
  const {from,to}=posStaff.dateRange(monday,req.query.to||posStaff.addDays(monday,34));
  const rows=(await q('SELECT d.id,d.staff_id,p.name,d.day,d.note,p.venues FROM pos_days_off d JOIN pos_staff p ON p.id=d.staff_id WHERE d.day>=$1 AND d.day<=$2 ORDER BY d.day,p.name',[from,to])).rows
    .filter(r=>posStaff.staffVisible({venues:r.venues?r.venues.split(','):null},venues)).map(dayOffRow);
  res.json({from,to,days_off:rows});
}));
app.post('/api/admin/shifts/days-off',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  let d;try{d=posStaff.dayOffInput(req.body);}catch(e){return res.status(e.status||400).json({error:e.message});}
  const staff=staffRow((await q(`SELECT ${STAFF_SEL} FROM pos_staff WHERE id=$1 AND active`,[d.staff_id])).rows[0]);
  if(!staff||!posStaff.staffVisible(staff,tableOrders.visibleVenues(req.auth.brands)))return res.status(404).json({error:'找不到這位員工。'});
  const id=uid('do_');
  const r=(await q('INSERT INTO pos_days_off(id,staff_id,day,note) VALUES($1,$2,$3,$4) ON CONFLICT (staff_id,day) DO UPDATE SET note=EXCLUDED.note RETURNING id',[id,d.staff_id,d.day,d.note])).rows[0];
  const clash=(await q('SELECT id,start_time,end_time FROM pos_shifts WHERE staff_id=$1 AND day=$2',[d.staff_id,d.day])).rows;
  res.status(201).json({ok:true,id:r.id,staff_id:d.staff_id,name:staff.name,day:d.day,note:d.note,warnings:clash.length?[`${staff.name} ${d.day} 已排 ${clash.map(c=>c.start_time+'–'+c.end_time).join('、')}，請管理者調整`]:[]});
}));
app.delete('/api/admin/shifts/days-off/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(String(req.params.id||'')))return res.status(404).json({error:'找不到這筆排休。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const r=(await q('SELECT d.id,p.venues FROM pos_days_off d JOIN pos_staff p ON p.id=d.staff_id WHERE d.id=$1',[req.params.id])).rows[0];
  if(!r||!posStaff.staffVisible({venues:r.venues?r.venues.split(','):null},venues))return res.status(404).json({error:'找不到這筆排休。'});
  await q('DELETE FROM pos_days_off WHERE id=$1',[r.id]);
  res.json({ok:true,id:r.id});
}));
/* 人力需求：各店各時段要幾個人（自動排班目標）。GET 回目前設定（沒設過回預設）；PUT 整組覆寫（子帳號只能覆寫自己店別的列） */
app.get('/api/admin/shifts/staffing',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.json({staffing:await loadStaffing(posScope(req))});
}));
app.put('/api/admin/shifts/staffing',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  let rows;try{rows=posStaff.staffingInput(req.body?.staffing,{own:req.auth.brands});}catch(e){return res.status(e.status||400).json({error:e.message});}
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const keep=venues?(await q('SELECT venue,start_time,end_time,headcount FROM pos_staffing')).rows.map(staffingRow).filter(s=>!venues.includes(s.venue)):[];
  await q('DELETE FROM pos_staffing');
  for(const s of [...keep,...rows])await q('INSERT INTO pos_staffing(venue,start_time,end_time,headcount) VALUES($1,$2,$3,$4)',[s.venue,s.start,s.end,s.headcount]);
  res.json({ok:true,staffing:await loadStaffing(venues)});
}));
/* 刪一班 */
app.delete('/api/admin/shifts/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(String(req.params.id||'')))return res.status(404).json({error:'找不到這班。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const r=(await q('SELECT id,venue FROM pos_shifts WHERE id=$1',[req.params.id])).rows[0];
  if(!r||(venues&&!venues.includes(r.venue)))return res.status(404).json({error:'找不到這班。'});
  await q('UPDATE pos_attendance SET shift_id=NULL WHERE shift_id=$1',[r.id]);
  await q('DELETE FROM pos_shifts WHERE id=$1',[r.id]);
  res.json({ok:true,id:r.id});
}));
/* 打卡：body { pin, type:'in'|'out'|'break_start'|'break_end', venue }；識別碼找人，上班開一筆、下班補 clock_out（工時已扣休息）；休息記在 breaks；配對當日排班算遲到／早退。防猜碼：每台每分鐘 12 次 */
app.post('/api/admin/attendance/punch',rateLimit({max:12}),auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const pin=String(req.body?.pin||'').trim();
  if(!req.auth.linked_staff&&!/^\d{4}$/.test(pin))return res.status(400).json({error:'請輸入 4 位數識別碼。'});
  const venue=pinVenue(req,req.body?.venue||req.query.venue);
  if(!venue)return res.status(400).json({error:'請指定打卡品牌。'});
  const staff=req.auth.linked_staff||await staffByPin(pin,venue);
  const open=staff?(await q('SELECT id,staff_id,day,venue,shift_id,clock_in,breaks FROM pos_attendance WHERE staff_id=$1 AND clock_out IS NULL ORDER BY clock_in DESC LIMIT 1',[staff.id])).rows[0]||null:null;
  const today=tableOrders.MenuLib.businessDay();
  const shifts=staff?(await q('SELECT id,staff_id,day,venue,start_time,end_time FROM pos_shifts WHERE staff_id=$1 AND (day=$2 OR id=$3)',[staff.id,today,open?.shift_id||''])).rows.map(shiftRow):[];
  let out;try{out=posStaff.punch({type:req.body?.type,staff,venue,open:open&&{...open,day:open.day instanceof Date?open.day.toISOString().slice(0,10):open.day},shifts});}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(out.action==='in'){
    const id=uid('at_');
    await q('INSERT INTO pos_attendance(id,staff_id,day,venue,shift_id,clock_in,late_minutes) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,staff.id,out.day,out.venue,out.shift_id,out.at,out.late_minutes]);
    return res.status(201).json({ok:true,id,action:'in',name:staff.name,day:out.day,venue:out.venue,at:out.at,shift:out.shift,late_minutes:out.late_minutes,forgot_out:out.forgot_out,message:out.message});
  }
  if(out.action==='break_start'||out.action==='break_end'){
    await q('UPDATE pos_attendance SET breaks=$2::jsonb,break_minutes=$3,venue=$4 WHERE id=$1',[out.id,JSON.stringify(out.breaks),out.break_minutes,out.venue]);
    return res.json({ok:true,id:out.id,action:out.action,name:staff.name,day:out.day,venue:out.venue,at:out.at,break_minutes:out.break_minutes,message:out.message});
  }
  await q('UPDATE pos_attendance SET clock_out=$2,minutes=$3,early_minutes=$4,breaks=$5::jsonb,break_minutes=$6,venue=$7 WHERE id=$1',[out.id,out.at,out.minutes,out.early_minutes,JSON.stringify(out.breaks),out.break_minutes,out.venue]);
  res.json({ok:true,id:out.id,action:'out',name:staff.name,day:out.day,venue:out.venue,at:out.at,minutes:out.minutes,hours:posStaff.hoursDecimal(out.minutes),break_minutes:out.break_minutes,break_short:out.break_short,shift:out.shift,early_minutes:out.early_minutes,over:out.over,message:out.message});
}));
/* 補打卡：現場人員忘了打卡，用自己的識別碼補登（body { pin, venue, clock_in?, clock_out?, break_minutes?, reason }；時間 `YYYY-MM-DDTHH:MM` 台北時間）。
   只能補自己、過去 7 天內、要寫原因、不能與自己既有出勤重疊；紀錄備註「補打卡：原因」、edited_by「補打卡：姓名」，管理員在後台看得到。防猜碼同打卡每分鐘 12 次 */
app.post('/api/admin/attendance/makeup',rateLimit({max:12}),auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const pin=String(req.body?.pin||'').trim();
  if(!req.auth.linked_staff&&!/^\d{4}$/.test(pin))return res.status(400).json({error:'請輸入 4 位數識別碼。'});
  const venue=pinVenue(req,req.body?.venue||req.query.venue);
  if(!venue)return res.status(400).json({error:'請指定打卡品牌。'});
  const staff=req.auth.linked_staff||await staffByPin(pin,venue);
  if(!staff)return res.status(404).json({error:'識別碼不正確，請再試一次。'});
  const open=(await q('SELECT id,staff_id,day,venue,shift_id,clock_in,breaks FROM pos_attendance WHERE staff_id=$1 AND clock_out IS NULL ORDER BY clock_in DESC LIMIT 1',[staff.id])).rows[0]||null;
  const existing=(await q("SELECT id,clock_in,clock_out FROM pos_attendance WHERE staff_id=$1 AND clock_in>=now()-interval '10 days'",[staff.id])).rows;
  const shifts=(await q("SELECT id,staff_id,day,venue,start_time,end_time FROM pos_shifts WHERE staff_id=$1 AND day>=(now() AT TIME ZONE 'Asia/Taipei')::date-10",[staff.id])).rows.map(shiftRow);
  let out;try{out=posStaff.makeupPunch({staff,venue,body:req.body,open:open&&{...open,day:open.day instanceof Date?open.day.toISOString().slice(0,10):open.day},existing,shifts});}catch(e){return res.status(e.status||400).json({error:e.message});}
  const by=out.edited_by;
  if(out.mode==='out'){
    await q('UPDATE pos_attendance SET clock_out=$2,minutes=$3,early_minutes=$4,breaks=$5::jsonb,break_minutes=$6,note=$7,edited_by=$8,edited_at=now(),venue=$9 WHERE id=$1',[out.id,out.clock_out,out.minutes,out.early_minutes,JSON.stringify(out.breaks),out.break_minutes,out.note,by,out.venue]);
    return res.json({ok:true,id:out.id,mode:'out',name:staff.name,day:out.day,venue:out.venue,clock_out:out.clock_out,minutes:out.minutes,hours:posStaff.hoursDecimal(out.minutes),break_minutes:out.break_minutes,message:out.message});
  }
  const id=uid('at_');
  await q('INSERT INTO pos_attendance(id,staff_id,day,venue,shift_id,clock_in,clock_out,minutes,break_minutes,late_minutes,early_minutes,note,edited_by,edited_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now())',[id,staff.id,out.day,out.venue,out.shift_id,out.clock_in,out.clock_out,out.minutes,out.break_minutes,out.late_minutes,out.early_minutes,out.note,by]);
  res.status(201).json({ok:true,id,mode:out.mode,name:staff.name,day:out.day,venue:out.venue,clock_in:out.clock_in,clock_out:out.clock_out,minutes:out.minutes,hours:out.minutes==null?null:posStaff.hoursDecimal(out.minutes),break_minutes:out.break_minutes,break_short:!!out.break_short,message:out.message});
}));
/* 出勤紀錄：query from/to（營業日，預設最近 7 天、最多 93 天）、venue、staff_id；回明細、每人彙總、CSV（總工時＋明細，給會計算薪） */
app.get('/api/admin/attendance',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const {from,to}=posStaff.dateRange(req.query.from,req.query.to);
  const rows=(await q('SELECT a.id,a.staff_id,p.name,a.day,a.venue,a.shift_id,s.start_time AS shift_start,s.end_time AS shift_end,a.clock_in,a.clock_out,a.minutes,a.breaks,a.break_minutes,a.late_minutes,a.early_minutes,a.note,a.edited_by FROM pos_attendance a JOIN pos_staff p ON p.id=a.staff_id LEFT JOIN pos_shifts s ON s.id=a.shift_id WHERE a.day>=$1 AND a.day<=$2 ORDER BY a.clock_in DESC',[from,to])).rows.map(attRow)
    .filter(a=>(!req.query.staff_id||a.staff_id===String(req.query.staff_id)));
  const av=posScope(req),okStaff=a=>!av||av.includes(a.venue);
  const working=(await q('SELECT a.id,a.staff_id,p.name,a.day,a.venue,a.shift_id,s.start_time AS shift_start,s.end_time AS shift_end,a.clock_in,a.clock_out,a.minutes,a.breaks,a.break_minutes,a.late_minutes,a.early_minutes,a.note,a.edited_by FROM pos_attendance a JOIN pos_staff p ON p.id=a.staff_id LEFT JOIN pos_shifts s ON s.id=a.shift_id WHERE a.clock_out IS NULL ORDER BY a.clock_in')).rows.map(attRow);
  const rows2=rows.filter(okStaff),working2=working.filter(okStaff);
  res.json({from,to,rows:rows2,working:working2,summary:posStaff.attendanceSummary(rows2),csv:posStaff.attendanceCsv(rows2)});
}));
/* 修正出勤（補打卡／忘了下班）：body { clock_in?, clock_out?, note? }（ISO 時間）；記修改人 */
app.patch('/api/admin/attendance/:id',auth,adminOnly,managerOrAdmin,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(String(req.params.id||'')))return res.status(404).json({error:'找不到這筆出勤。'});
  const r=(await q('SELECT a.id,a.staff_id,a.day,a.venue,a.clock_in,a.clock_out,a.break_minutes,a.note,p.venues AS staff_venues FROM pos_attendance a JOIN pos_staff p ON p.id=a.staff_id WHERE a.id=$1',[req.params.id])).rows[0];
  const venues=posScope(req);
  if(!r||(venues&&!venues.includes(r.venue)))return res.status(404).json({error:'找不到這筆出勤。'});
  if(req.auth.pin_operator&&String(r.staff_id)===String(req.auth.pin_operator.id))return res.status(403).json({error:'自己的出勤請另一位店長或管理員修正。'});
  let f;try{f=posStaff.attendanceFix(req.body,r);}catch(e){return res.status(e.status||400).json({error:e.message});}
  await q('UPDATE pos_attendance SET clock_in=$2,clock_out=$3,minutes=$4,note=$5,day=$6,edited_by=$7,edited_at=now(),break_minutes=$8 WHERE id=$1',[r.id,f.clock_in,f.clock_out,f.minutes,f.note,f.day,actorOf(req.auth)||'',f.break_minutes]);
  res.json({ok:true,id:r.id,day:f.day,clock_in:f.clock_in,clock_out:f.clock_out,minutes:f.minutes,hours:f.minutes==null?null:posStaff.hoursDecimal(f.minutes),break_minutes:f.break_minutes,note:f.note});
}));
/* 刪一筆出勤（誤打） */
app.delete('/api/admin/attendance/:id',auth,adminOnly,managerOrAdmin,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(String(req.params.id||'')))return res.status(404).json({error:'找不到這筆出勤。'});
  const r=(await q('SELECT a.id,a.staff_id,a.venue,p.venues AS staff_venues FROM pos_attendance a JOIN pos_staff p ON p.id=a.staff_id WHERE a.id=$1',[req.params.id])).rows[0];
  const venues=posScope(req);
  if(!r||(venues&&!venues.includes(r.venue)))return res.status(404).json({error:'找不到這筆出勤。'});
  if(req.auth.pin_operator&&String(r.staff_id)===String(req.auth.pin_operator.id))return res.status(403).json({error:'自己的出勤請另一位店長或管理員處理。'});
  await q('DELETE FROM pos_attendance WHERE id=$1',[r.id]);
  res.json({ok:true,id:r.id});
}));
/* LINE Pay 同步：背景每 5 分鐘抓昨今兩天、每日 04:30 抓最近 7 天（退款會回補），也可從日結頁手動按；歷史一年用 import 一次灌入 */
const linepaySyncing={};   // 依法人各自一把鎖
const SYNC_ROW={TTH:1,TWOURING:2};
async function upsertLinepay(rows,entity='TTH'){
  let n=0;
  for(const t0 of rows){
    const t=entity==='TTH'?t0:{...t0,id:`${entity}:${t0.id}`};
    await q(`INSERT INTO linepay_transactions(id,type,amount,paid_at,method,provider,origin_id,order_no,card_last4,confirm_no,entity,synced_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
      ON CONFLICT (id) DO UPDATE SET type=EXCLUDED.type,amount=EXCLUDED.amount,paid_at=EXCLUDED.paid_at,method=EXCLUDED.method,provider=EXCLUDED.provider,origin_id=EXCLUDED.origin_id,order_no=EXCLUDED.order_no,card_last4=EXCLUDED.card_last4,confirm_no=EXCLUDED.confirm_no,synced_at=now()`,
      [t.id,t.type,t.amount,t.paid_at,t.method,t.provider,t.origin_id,t.order_no,t.card_last4,t.confirm_no,entity==='TTH'?null:entity]);
    n++;
  }
  return n;
}
async function syncLinepay(start,end,entity='TTH'){
  const cfg=linepay.config(process.env,entity);
  if(!cfg)throw Object.assign(Error(`尚未設定${entities.ENTITY_LABEL[entity]}的LINE Pay 商家後台帳密，請到後台「系統設定」填入。`),{status:503});
  if(linepaySyncing[entity])throw Object.assign(Error('LINE Pay 同步正在進行中，請稍候。'),{status:409});
  linepaySyncing[entity]=true;const sid=SYNC_ROW[entity];
  try{
    const rows=await linepay.fetchTransactions(cfg,start,end,{log:m=>console.log('[linepay]',m)});
    const n=await upsertLinepay(rows,entity);
    console.log(`[linepay] 同步 ${start}~${end}：${n} 筆`);
    await q(`INSERT INTO linepay_sync_state(id,error,failed_at,ok_at) VALUES($1,NULL,NULL,now()) ON CONFLICT (id) DO UPDATE SET error=NULL,failed_at=NULL,ok_at=now()`,[sid]).catch(()=>{});
    return {start,end,count:n};
  }catch(e){
    await q(`INSERT INTO linepay_sync_state(id,error,failed_at) VALUES($2,$1,now()) ON CONFLICT (id) DO UPDATE SET error=$1,failed_at=now()`,[String(e.message||e).slice(0,500),sid]).catch(()=>{});
    throw e;
  }finally{linepaySyncing[entity]=false;}
}
/* LINE Pay 收款通知（KK 11/5）：POS 每 15 秒輪詢，最近 lookback 分鐘（預設 60、上限 720）同步進來的 LINE Pay 實收；店別依交易時間＋當天開關帳歸屬（linepay.venueOfTime），品牌 POS 只看自己的。資料來自每 5 分鐘的後台同步，非即時 */
/* 收款即時同步（KK 11/6）：伺服器端單一迴圈，同步一次做完後等 1 秒再同步（payWatchLoop，boot 啟動，只在官網服務跑）；
 * POS 不再觸發同步，只讀 GET /api/admin/orders/linepay-alerts。原本每台 POS 每秒各打一次同步，裝置一多就把 Cloud Run 執行個體塞滿（11/5 Rate exceeded）。
 * 這支端點保留給還沒重新整理的舊版 POS 頁，直接回 skipped，不做事。 */
app.post('/api/admin/orders/linepay-alerts/sync',auth,adminOnly,(req,res)=>res.json({ok:true,skipped:'server-loop'}));
app.get('/api/admin/orders/linepay-alerts',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const venues=posScope(req),mins=Math.min(720,Math.max(5,Number(req.query.lookback)||60)),hrs=Math.min(24,Math.max(1,Number(req.query.hours)||8));
  /* alerts＝最近 lookback 分鐘同步進來（判斷要不要跳）；recent＝最近 hrs 小時（預設 8）的交易，新到舊、最多 50 筆，給彈窗輪播看前幾筆（KK 11/5） */
  const all=(await q("SELECT id,type,amount,paid_at,method,provider,origin_id,order_no,card_last4,confirm_no,synced_at,claim_venue,claim_reason,entity FROM linepay_transactions WHERE paid_at>=now()-interval '1 day' AND (synced_at>=now()-($1::int*interval '1 minute') OR paid_at>=now()-($2::int*interval '1 hour')) ORDER BY paid_at",[mins,hrs])).rows;
  const txs=all.filter(t=>Date.now()-new Date(t.synced_at)<=mins*60e3),since=Date.now()-hrs*3600e3;
  const regs=all.length?(await q("SELECT day::text AS day,venue,opened_at,closed_at FROM pos_registers WHERE closed_at IS NULL OR closed_at>now()-interval '3 days' ORDER BY opened_at")).rows:[];   /* 店別依開帳日的帳本（KK 12/19） */
  res.json({alerts:linepay.alertRows(txs,regs,venues),recent:linepay.alertRows(all.filter(t=>new Date(t.paid_at)>=since),regs,venues).reverse().slice(0,50),synced_at:(await q('SELECT ok_at FROM linepay_sync_state WHERE id=1').catch(()=>({rows:[]}))).rows[0]?.ok_at||null});
}));
app.post('/api/admin/sales/linepay/sync',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const [defStart,defEnd]=linepay.syncWindow();
  const ok=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
  const start=ok(req.body?.start)?String(req.body.start):defStart,end=ok(req.body?.end)?String(req.body.end):defEnd;
  if(start>end||(new Date(end)-new Date(start))>400*86400e3)return res.status(400).json({error:'區間無效（最多 400 天）。'});
  const entity=entities.ENTITIES.includes(req.body?.entity)?req.body.entity:'TTH';
  try{res.json({ok:true,entity,...await syncLinepay(start,end,entity)});}
  catch(e){res.status(e.status||502).json({error:e.message});}
}));
// 歷史匯入：body { rows:[ LINE Pay 後台原始交易物件 或 normalize 後的列 ] }，分批 200 筆；給 AI agent 或管理員用
app.post('/api/admin/sales/linepay/import',auth,adminOnly,superOnly,requireDb,wrap(async(req,res)=>{
  const input=Array.isArray(req.body?.rows)?req.body.rows:[];
  if(!input.length||input.length>500)return res.status(400).json({error:'rows 須為 1–500 筆。'});
  const rows=input.map(t=>t.transactionSequence?linepay.normalize(t):(t.id&&t.paid_at?t:null)).filter(Boolean);
  const entity=entities.ENTITIES.includes(req.body?.entity)?req.body.entity:'TTH';
  res.json({ok:true,entity,count:await upsertLinepay(rows,entity),skipped:input.length-rows.length});
}));
/* 中信行動刷卡同步：背景每 15 分鐘抓昨今兩天、每日 04:40 抓最近 7 天（退貨會回補），也可從日結頁手動按。
 * 中信後台要登入（含驗證碼），一次約 15–30 秒，所以頻率比 LINE Pay 低 */
const ctbcSyncing={};   // 依法人各自一把鎖
async function upsertCtbc(rows,entity='TTH'){
  let n=0;
  for(const t0 of rows){
    const t=entity==='TTH'?t0:{...t0,id:`${entity}:${t0.id}`};
    await q(`INSERT INTO ctbc_transactions(id,type,amount,paid_at,card_no,card_last4,auth_code,biz,progress,settle,settle_date,pay_date,terminal_id,device_user,note,raw,entity,synced_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,now())
      ON CONFLICT (id) DO UPDATE SET type=EXCLUDED.type,amount=EXCLUDED.amount,paid_at=EXCLUDED.paid_at,card_no=EXCLUDED.card_no,card_last4=EXCLUDED.card_last4,auth_code=EXCLUDED.auth_code,biz=EXCLUDED.biz,progress=EXCLUDED.progress,settle=EXCLUDED.settle,settle_date=EXCLUDED.settle_date,pay_date=EXCLUDED.pay_date,terminal_id=EXCLUDED.terminal_id,device_user=EXCLUDED.device_user,note=EXCLUDED.note,raw=EXCLUDED.raw,synced_at=now()`,
      [t.id,t.type,t.amount,t.paid_at,t.card_no||'',t.card_last4||'',t.auth_code||'',t.biz||'',t.progress||'',t.settle||'',t.settle_date||'',t.pay_date||'',t.terminal_id||'',t.device_user||'',t.note||'',t.raw?JSON.stringify(t.raw):null,entity==='TTH'?null:entity]);
    n++;
  }
  return n;
}
async function syncCtbc(start,end,entity='TTH'){
  const cfg=ctbc.config(process.env,entity);
  if(!cfg)throw Object.assign(Error(`尚未設定${entities.ENTITY_LABEL[entity]}的中信 mPOS 商店管理平台帳密，請到後台「系統設定」填入。`),{status:503});
  if(ctbcSyncing[entity])throw Object.assign(Error('中信刷卡同步正在進行中，請稍候。'),{status:409});
  ctbcSyncing[entity]=true;const sid=SYNC_ROW[entity];
  try{
    const rows=await ctbc.fetchTransactions(cfg,start,end,{log:m=>console.log('[ctbc]',m)});
    const n=await upsertCtbc(rows,entity);
    console.log(`[ctbc] 同步 ${start}~${end}：${n} 筆`);
    await q(`INSERT INTO ctbc_sync_state(id,error,failed_at,ok_at) VALUES($1,NULL,NULL,now()) ON CONFLICT (id) DO UPDATE SET error=NULL,failed_at=NULL,ok_at=now()`,[sid]).catch(()=>{});
    return {start,end,count:n};
  }catch(e){
    await q(`INSERT INTO ctbc_sync_state(id,error,failed_at) VALUES($2,$1,now()) ON CONFLICT (id) DO UPDATE SET error=$1,failed_at=now()`,[String(e.message||e).slice(0,500),sid]).catch(()=>{});
    throw e;
  }finally{ctbcSyncing[entity]=false;}
}
app.post('/api/admin/sales/ctbc/sync',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const [defStart,defEnd]=ctbc.syncWindow();
  const ok=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
  const start=ok(req.body?.start)?String(req.body.start):defStart,end=ok(req.body?.end)?String(req.body.end):defEnd;
  if(start>end||(new Date(end)-new Date(start))>400*86400e3)return res.status(400).json({error:'區間無效（最多 400 天）。'});
  const entity=entities.ENTITIES.includes(req.body?.entity)?req.body.entity:'TTH';
  try{res.json({ok:true,entity,...await syncCtbc(start,end,entity)});}
  catch(e){res.status(e.status||502).json({error:e.message});}
}));
/* 營業時間外交易歸到本店（KK 11/15）：LINE Pay／中信只有一個商店帳號，交易當下沒有任何一本帳開著時依時間歸屬會猜錯，
 * 品牌 POS 可把它「歸到本店」（寫 claim_venue），之後對帳、日結帶入、收款彈窗都以它為準。開帳中的交易不能改；
 * 已被別店認領的回 409；body.release=true＝本店撤回認領（回到依時間歸屬）。品牌一定要是單一店別（品牌 POS 自動帶 venue）。 */
const PAY_CLAIM={linepay:{table:'linepay_transactions',label:'LINE Pay'},ctbc:{table:'ctbc_transactions',label:'中信刷卡'}};
const payClaim=gw=>wrap(async(req,res)=>{
  const g=PAY_CLAIM[gw],venues=posScope(req),venue=venues&&venues.length===1?venues[0]:null;
  if(!venue)return res.status(400).json({error:'請從品牌 POS 操作（要指定歸到哪一店）。'});
  const id=String(req.body?.id||'').slice(0,80),release=req.body?.release===true,reason=tableOrders.cleanText(req.body?.reason,80);
  if(!id)return res.status(400).json({error:'缺交易序號。'});
  const c=await pool.connect();let out;
  try{await c.query('BEGIN');out=await (async()=>{
    const t=(await c.query(`SELECT id,paid_at,amount,claim_venue,entity FROM ${g.table} WHERE id=$1 FOR UPDATE`,[id])).rows[0];
    if(!t)throw Object.assign(Error(`找不到這筆 ${g.label} 交易。`),{status:404});
    if(entities.txEntity(t)!==entities.entityOf(venue))throw Object.assign(Error(`這筆 ${g.label} 是${entities.ENTITY_LABEL[entities.txEntity(t)]}的交易，不能歸到本店（付款依法人分開）。`),{status:409});
    if(release){
      if(t.claim_venue!==venue)throw Object.assign(Error('這筆不是本店認領的，不能撤回。'),{status:409});
      await c.query(`UPDATE ${g.table} SET claim_venue=NULL,claimed_by=NULL,claimed_at=NULL,claim_reason=NULL WHERE id=$1`,[id]);
      return {t,venue:null};
    }
    if(t.claim_venue&&t.claim_venue!==venue)throw Object.assign(Error(`這筆已歸到${linepay.VENUE_LABEL[t.claim_venue]||t.claim_venue}，請該店先撤回。`),{status:409});
    const pt=+new Date(t.paid_at);   /* 不以 03:00 切帳本：取交易前後 2 天內的帳本，歸屬依開帳～關帳時間（KK 12/19） */
    const regs=(await c.query('SELECT venue,opened_at,closed_at FROM pos_registers WHERE opened_at<$2 AND (closed_at IS NULL OR closed_at>$1)',[new Date(pt-LEDGER_PAD),new Date(pt+LEDGER_PAD)])).rows;
    /* 交易當下別店開著帳（KK 11/15：別店已開帳才發現是本店的）也可以改歸本店，但要填原因；
     * 兩店帳時段重疊（2026-11-15 t_2d0e8cde）歸屬不確定，任一開著帳的店都可認領，要填原因；只有本店開著的時段本來就算本店（409） */
    const rule=linepay.claimRule(t.paid_at,regs,venue);
    if(!rule.ok)throw Object.assign(Error(rule.error),{status:rule.status});
    const from=rule.from;
    if(rule.needReason&&!reason)throw Object.assign(Error(rule.error),{status:400});
    await c.query(`UPDATE ${g.table} SET claim_venue=$2,claimed_by=$3,claimed_at=now(),claim_reason=$4 WHERE id=$1`,[id,venue,String(actorOf(req.auth)||req.auth.name||'').slice(0,120),reason||null]);
    return {t,venue,from};
  })();await c.query('COMMIT');}
  catch(e){await c.query('ROLLBACK').catch(()=>{});if(e.status)return res.status(e.status).json({error:e.message});throw e;}
  finally{c.release();}
  req.posLogDetail=`${g.label} ${id} NT$${out.t.amount} ${release?'撤回認領':(out.from?`從${out.from}改`:'')+'歸到'+linepay.VENUE_LABEL[venue]+(reason&&!release?`（${reason}）`:'')}`.slice(0,500);
  res.json({ok:true,id,claim_venue:out.venue});
});
app.post('/api/admin/sales/linepay/claim',auth,adminOnly,requireDb,payClaim('linepay'));
app.post('/api/admin/sales/ctbc/claim',auth,adminOnly,requireDb,payClaim('ctbc'));
/* 中信刷卡收款通知：同步改由伺服器端單一迴圈（payWatchLoop），這支端點只給舊版 POS 頁，直接回 skipped */
app.post('/api/admin/orders/ctbc-alerts/sync',auth,adminOnly,(req,res)=>res.json({ok:true,skipped:'server-loop'}));
/* 伺服器端收款同步迴圈（KK 11/6）：同步今天（營業日）的交易，做完等 PAY_WATCH_GAP_MS（1 秒）再做下一輪，上一輪沒做完不會開下一輪。
 * 用常駐登入分頁（fetchWarm），排程同步（linepaySyncing／ctbcSyncing）進行中就跳過這輪。
 * 失敗退避：LINE Pay 60 秒；中信登入失敗 60 秒、帳密錯誤（fatal）10 分鐘，避免每秒重登鎖帳號。不寫日結的同步狀態（由排程與手動同步負責）。
 * 只在有開帳時跑（KK 11/6 成本優化）：沒有任何開著的帳（同 POS 規則，liveFloor 以前的舊帳不算）就關掉常駐 Chrome、每 10 秒再檢查；
 * 關帳後才進來的交易由排程 linepay-recent（5 分）／ctbc-recent（15 分）補上。 */
const PAY_WATCH_GAP_MS=1000,PAY_WATCH_IDLE_MS=10000;
const anyRegisterOpen=async()=>(await q('SELECT 1 FROM pos_registers WHERE closed_at IS NULL AND day>=$1 LIMIT 1',[liveFloor()])).rows.length>0;
const payToday=()=>{const day=tableOrders.MenuLib.businessDay(),now=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'});return [day,now>day?now:day];};
const PAY_WATCHERS=[
  ...entities.ENTITIES.flatMap(en=>[   // 每個法人各自一組商店帳密、各自一個迴圈（KK 11/11 付款依法人分開）
    {name:`linepay:${en}`,enabled:()=>linepay.configured(process.env,en),busy:()=>linepaySyncing[en],
     run:async()=>upsertLinepay(await linepay.fetchWarm(linepay.config(process.env,en),...payToday()),en),close:()=>linepay.warmClose(linepay.config(process.env,en)?.merchantId),backoff:()=>60000},
    {name:`ctbc:${en}`,enabled:()=>ctbc.configured(process.env,en),busy:()=>ctbcSyncing[en],
     run:async()=>upsertCtbc(await ctbc.fetchWarm(ctbc.config(process.env,en),...payToday(),{log:m=>console.log('[ctbc-warm]',m)}),en),close:()=>ctbc.warmClose(ctbc.config(process.env,en)?.merchantId),backoff:e=>e.fatal?600000:60000},
  ]),
];
const sleep=ms=>new Promise(r=>{const t=setTimeout(r,ms);t.unref?.();});
async function payWatchLoop(w){
  for(;;){
    let wait=PAY_WATCH_GAP_MS;
    try{
      if(!dbReady||!w.enabled()||!await anyRegisterOpen()){ if(w.idle!==true)w.close(); w.idle=true; wait=PAY_WATCH_IDLE_MS; }
      else{ if(w.idle)console.log(`[pay-watch:${w.name}] 有開帳，開始同步`); w.idle=false; if(!w.busy())await w.run(); }
    }
    catch(e){ wait=w.backoff(e); console.error(`[pay-watch:${w.name}] 同步失敗，${wait/1000} 秒後重試：`,e.message); }
    await sleep(wait);
  }
}
app.get('/api/admin/orders/ctbc-alerts',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const venues=posScope(req),mins=Math.min(720,Math.max(5,Number(req.query.lookback)||60)),hrs=Math.min(24,Math.max(1,Number(req.query.hours)||8));
  /* alerts＝最近 lookback 分鐘同步進來（判斷要不要跳）；recent＝最近 hrs 小時（預設 8）的交易，新到舊、最多 50 筆，給彈窗輪播看前幾筆（KK 11/5） */
  const all=(await q("SELECT id,type,amount,paid_at,card_last4,auth_code,progress,terminal_id,device_user,note,synced_at,claim_venue,claim_reason,entity FROM ctbc_transactions WHERE paid_at>=now()-interval '1 day' AND (synced_at>=now()-($1::int*interval '1 minute') OR paid_at>=now()-($2::int*interval '1 hour')) ORDER BY paid_at",[mins,hrs])).rows;
  const txs=all.filter(t=>Date.now()-new Date(t.synced_at)<=mins*60e3),since=Date.now()-hrs*3600e3;
  const regs=all.length?(await q("SELECT day::text AS day,venue,opened_at,closed_at FROM pos_registers WHERE closed_at IS NULL OR closed_at>now()-interval '3 days' ORDER BY opened_at")).rows:[];   /* 店別依開帳日的帳本（KK 12/19） */
  res.json({alerts:ctbc.alertRows(txs,regs,venues),recent:ctbc.alertRows(all.filter(t=>new Date(t.paid_at)>=since),regs,venues).reverse().slice(0,50),synced_at:(await q('SELECT ok_at FROM ctbc_sync_state WHERE id=1').catch(()=>({rows:[]}))).rows[0]?.ok_at||null});
}));
/* 訂位：依日期列出（餐飲子帳號只看自己時段的）、改狀態（確認／婉拒會寄信給留 Email 的客人）、排桌與店內備註 */
app.get('/api/admin/reservations',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const pv=pinVenue(req,req.query.venue),venues=pv?[pv]:null;   /* 品牌 POS 帶 ?venue= 只看該品牌時段（KK 11/5）；不帶＝全部 */
  const from=/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from||''))?String(req.query.from):new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Taipei'});
  const days=Math.min(60,Math.max(1,Number(req.query.days)||7));
  const rows=(await q(`SELECT id,request_id,to_char(reserve_date,'YYYY-MM-DD') AS reserve_date,reserve_time,period,party_size,name,phone,email,note,source,status,table_no,staff_note,internal_note,COALESCE((SELECT name FROM pos_staff ps WHERE 'staff:'||ps.id=handled_by),handled_by) AS handled_by,created_at,updated_at FROM dining_reservations WHERE reserve_date>=$1::date AND reserve_date<$1::date+$2::int AND deleted_at IS NULL ORDER BY reserve_date,reserve_time`,[from,days])).rows
    .map(r=>({...r,venue:tableOrders.reservationVenue(r.reserve_time)})).filter(r=>!venues||venues.includes(r.venue));
  const pending=(await q("SELECT reserve_time FROM dining_reservations WHERE status='new' AND reserve_date>=CURRENT_DATE AND deleted_at IS NULL")).rows.filter(r=>!venues||venues.includes(tableOrders.reservationVenue(r.reserve_time))).length;
  /* 包場＋活動占用（KK 12/16）：私人包場已通過／已付款待審；公開已通過申請；沒有申請單的活動依 location 歸品牌。查不到不擋訂位清單 */
  const to=new Date(Date.parse(from+'T00:00:00Z')+days*86400e3).toISOString().slice(0,10);
  const appRows=(await q(`SELECT id,venue,zone,visibility,status,title,community_name,contact_name,contact_phone,contact_email,attendees,requirements,starts_at,ends_at,deposit_twd,deposit_paid_at FROM event_applications WHERE status<>'rejected' AND starts_at>=$1::date-1 AND starts_at<$2::date+1`,[from,to]).catch(()=>({rows:[]}))).rows;
  const eventRows=(await q(`SELECT id,title,location,starts_at,ends_at,capacity,status,visibility FROM events WHERE status<>'草稿' AND starts_at IS NOT NULL AND starts_at>=$1::date-1 AND starts_at<$2::date+1 AND id NOT IN (SELECT event_id FROM event_applications WHERE event_id IS NOT NULL)`,[from,to]).catch(()=>({rows:[]}))).rows;
  const buyouts=reservationBuyouts.mergeOccupancy(reservationBuyouts.buyoutsFor(appRows,venues),reservationBuyouts.occupanciesFor(eventRows,venues)).filter(b=>b.date>=from&&b.date<to);
  res.json({reservations:rows,buyouts,from,days,pending,labels:tableOrders.RESERVATION_LABEL});
}));
/* 可訂位時間管理：每週固定＋特定日期例外（含公休）；只限制客人端，櫃檯登記不受限 */
app.get('/api/admin/reservation-hours',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const pv=pinVenue(req,req.query.venue);
  if(pv)return res.json({ok:true,venue:pv,...reservationHours.venueView(await loadReservationHours(),t=>tableOrders.reservationVenue(t)===pv)});   /* 品牌 POS 只看自己品牌的時段（KK 11/5） */
  res.json({ok:true,all:reservationHours.ALL,...(await loadReservationHours())});
}));
app.put('/api/admin/reservation-hours',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const pv=pinVenue(req,req.body?.venue||req.query.venue),inV=t=>tableOrders.reservationVenue(t)===pv;
  const input=pv?reservationHours.mergeVenue(await loadReservationHours(),{weekly:req.body?.weekly,dates:req.body?.dates},inV):{weekly:req.body?.weekly,dates:req.body?.dates};   /* 品牌 POS 只改自己品牌的時段，別的品牌沿用現值 */
  let cfg;try{cfg=reservationHours.normalize(input,new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Taipei'}));}catch(e){return res.status(e.status||400).json({error:e.message});}
  await q(`INSERT INTO site_content (key,value,updated_at) VALUES ('reservation_hours',$1,now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,[JSON.stringify(cfg)]);
  res.json(pv?{ok:true,venue:pv,...reservationHours.venueView(cfg,inV)}:{ok:true,all:reservationHours.ALL,...cfg});
}));
/* 櫃檯登記訂位（電話／現場）：與 /api/reservations 同一套驗證，但 Email 可留空、不擋 30 分鐘內的時段；有 Email 才寄確認信 */
app.post('/api/admin/reservations',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  let r;try{r=reservations.normalizeReservation({...req.body,lang:'zh',source:'pos'},new Date(),{staff:true});}catch(e){return res.status(e.status||400).json({error:e.message});}
  try{await assertCapacity(r);}catch(e){return res.status(e.status||409).json({error:e.message});}
  const pv=pinVenue(req,req.body?.venue||req.query.venue),venues=pv?[pv]:null;   /* 品牌 POS 只能動自己品牌時段的訂位（KK 11/5） */
  if(venues&&!venues.includes(tableOrders.reservationVenue(r.time)))return res.status(403).json({error:'只能登記自己店別時段的訂位。'});
  const tableNo=tableOrders.cleanText(req.body?.table_no,8).toUpperCase();
  if(tableNo&&!tableOrders.TABLE_RE.test(tableNo))return res.status(400).json({error:'桌號只能用英數字與 -，最長 8 字。'});
  const id=uid('dr_'),internalNote=tableOrders.cleanText(req.body?.internal_note,200);
  const requestId=await insertWithRequestId(rid=>q(`INSERT INTO dining_reservations(id,request_id,reserve_date,reserve_time,period,party_size,name,phone,email,lang,note,source,status,table_no,handled_by,internal_note)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'confirmed',$13,$14,$15)`,[id,rid,r.date,r.time,r.period,r.partySize,r.name,r.phone,r.email,r.lang,r.note,r.source,tableNo,actorOf(req.auth)||'',internalNote]));
  if(r.email)sendMailQuietly({to:r.email,subject:reservations.guestSubject(r),text:reservations.guestMail(r,requestId),replyTo:NOTIFY_EMAIL,idempotencyKey:'reservation-confirm/'+id});
  lineService.notifyStaffReservation(r,requestId,'staff');
  res.status(201).json({ok:true,id,request_id:requestId,venue:tableOrders.reservationVenue(r.time),mailed:!!r.email});
}));
app.post('/api/admin/reservations/:id/status',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const pv=pinVenue(req,req.body?.venue||req.query.venue),venues=pv?[pv]:null;   /* 品牌 POS 只能動自己品牌時段的訂位（KK 11/5） */
  const r=(await q(`SELECT id,request_id,to_char(reserve_date,'YYYY-MM-DD') AS reserve_date,reserve_time,period,party_size,name,phone,email,status,table_no FROM dining_reservations WHERE id=$1`,[String(req.params.id)])).rows[0];
  if(!r||(venues&&!venues.includes(tableOrders.reservationVenue(r.reserve_time))))return res.status(404).json({error:'找不到這筆訂位。'});
  let next;try{next=tableOrders.reservationTransition(r.status,String(req.body?.status||''));}catch(e){return res.status(e.status||400).json({error:e.message});}
  const tableNo=tableOrders.cleanText(req.body?.table_no,8).toUpperCase(),staffNote=tableOrders.cleanText(req.body?.staff_note,200);
  if(tableNo&&!tableOrders.TABLE_RE.test(tableNo))return res.status(400).json({error:'桌號只能用英數字與 -，最長 8 字。'});
  await q('UPDATE dining_reservations SET status=$2,table_no=COALESCE(NULLIF($3,\'\'),table_no),staff_note=$4,handled_by=$5,updated_at=now() WHERE id=$1',[r.id,next,tableNo,staffNote,actorOf(req.auth)||'']);
  const mail=tableOrders.reservationReplyMail({...r,table_no:tableNo||r.table_no},next,{origin:SITE_BASE,staffNote});
  if(mail&&req.body?.notify!==false)sendMailQuietly({...mail,replyTo:NOTIFY_EMAIL});
  res.json({ok:true,status:next,mailed:!!(mail&&req.body?.notify!==false)});
}));
/* 修改訂位資訊（客人來電改日期／時間／人數／姓名／電話／Email／備註）：驗證同櫃檯登記（staff:true），語言與來源沿用原紀錄；不自動寄信通知客人 */
app.patch('/api/admin/reservations/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const pv=pinVenue(req,req.body?.venue||req.query.venue),venues=pv?[pv]:null;   /* 品牌 POS 只能動自己品牌時段的訂位（KK 11/5） */
  const cur=(await q(`SELECT id,reserve_time,lang,source FROM dining_reservations WHERE id=$1`,[String(req.params.id)])).rows[0];
  if(!cur||(venues&&!venues.includes(tableOrders.reservationVenue(cur.reserve_time))))return res.status(404).json({error:'找不到這筆訂位。'});
  let r;try{r=reservations.normalizeReservation({date:req.body?.date,time:req.body?.time,party_size:req.body?.party_size,name:req.body?.name,phone:req.body?.phone,email:req.body?.email,note:req.body?.note,lang:cur.lang,source:cur.source},new Date(),{staff:true});}catch(e){return res.status(e.status||400).json({error:e.message});}
  if(venues&&!venues.includes(tableOrders.reservationVenue(r.time)))return res.status(403).json({error:'改到的時段不屬於自己的店別。'});
  try{await assertTableCap(r,cur.id);}catch(e){return res.status(e.status||409).json({error:e.message});}
  const internalNote=req.body?.internal_note===undefined?null:tableOrders.cleanText(req.body.internal_note,200);   // 沒帶＝不動
  await q('UPDATE dining_reservations SET reserve_date=$2,reserve_time=$3,period=$4,party_size=$5,name=$6,phone=$7,email=$8,note=$9,internal_note=COALESCE($10,internal_note),updated_at=now() WHERE id=$1',[cur.id,r.date,r.time,r.period,r.partySize,r.name,r.phone,r.email,r.note,internalNote]);
  res.json({ok:true,id:cur.id,venue:tableOrders.reservationVenue(r.time)});
}));
/* 刪除訂位（含已取消）：客人取消後不想再留在畫面上。軟刪除（deleted_at），列表一律過濾掉，保留紀錄供日後查帳。 */
app.delete('/api/admin/reservations/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const pv=pinVenue(req,req.body?.venue||req.query.venue),venues=pv?[pv]:null;   /* 品牌 POS 只能動自己品牌時段的訂位（KK 11/5） */
  const r=(await q(`SELECT id,reserve_time FROM dining_reservations WHERE id=$1 AND deleted_at IS NULL`,[String(req.params.id)])).rows[0];
  if(!r||(venues&&!venues.includes(tableOrders.reservationVenue(r.reserve_time))))return res.status(404).json({error:'找不到這筆訂位。'});
  await q('UPDATE dining_reservations SET deleted_at=now() WHERE id=$1',[r.id]);
  res.json({ok:true});
}));
app.post('/api/admin/orders/:id/status',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const status=String(req.body?.status||'');if(!['ready','done'].includes(status)||!ORDER_ID_RE.test(req.params.id))return res.status(400).json({error:'狀態無效。'});
  // 子帳號只能按自己品牌的單；別的品牌或混牌單一律當作不存在；作廢的單不能再出餐
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const current=(await q("SELECT id,items,status FROM table_orders WHERE id=$1",[req.params.id])).rows[0];
  if(!current||!tableOrders.orderOwnedByVenues(current,venues))return res.status(404).json({error:'找不到這筆出餐單。'});
  if(current.status==='void')return res.status(409).json({error:'這張單已作廢。'});
  const o=(await q(status==='ready'?"UPDATE table_orders SET status='ready',ready_at=now() WHERE id=$1 AND status='paid' RETURNING *":"UPDATE table_orders SET status='done',done_at=now() WHERE id=$1 AND status IN ('paid','ready') RETURNING *",[req.params.id])).rows[0];
  if(!o)return res.status(409).json({error:'出餐單狀態已變更，請重新整理。'});
  let notified=0;const push=eventChannels.pushConfig();
  if(status==='ready'&&push){const payload={title:`桌號 ${o.table_no}｜餐點好了`,body:o.items.map(l=>l.zh+'×'+l.qty).join('、').slice(0,120)+'，請至櫃檯取餐。',url:tableOrders.sessionUrl(tableOrders.orderBase((o.items||[]).find(l=>l.venue)?.venue),o.session_id,SECRET)};
    for(const sub of o.push){try{await eventChannels.sendPush(push,sub,payload);notified++;}catch(e){console.warn('[table-push]',e.statusCode||e.message);}}}
  res.json({ok:true,status,notified});
}));
/* 看板「出餐」：桌邊送單（未結帳）的品項標記已出餐。body { lines?: [] }：給了就只出那幾道（部分出餐，送單留在看板），沒給＝整筆出餐。子帳號只能出自己店別的 */
app.post('/api/admin/orders/sessions/:id/tickets/:ticket/serve',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id)||!ORDER_ID_RE.test(req.params.ticket))return res.status(404).json({error:'找不到這張送單。'});
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const lines=Array.isArray(req.body?.lines)?req.body.lines.map(x=>String(x).slice(0,40)).slice(0,100):null;
  return mutateItems(req,res,items=>{const t=items.filter(l=>l.ticket===req.params.ticket);if(t.length&&!t.every(l=>tableOrders.itemInVenues(l,venues)))throw Object.assign(Error('只能出自己店別的餐。'),{status:403});return tableOrders.serveTicket(items,req.params.ticket,undefined,lines);});
}));
app.post('/api/admin/orders/sessions/:id/close',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return res.status(404).json({error:'找不到這桌。'});
  // 混桌（同桌含別的品牌品項）不可由單一品牌子帳號清掉，否則會把另一品牌未出的單一起結束
  const venues=tableOrders.visibleVenues(req.auth.brands);
  const session=(await q("SELECT id,items,space FROM table_sessions WHERE id=$1 AND status='open'",[req.params.id])).rows[0];
  if(!session)return res.status(404).json({error:'找不到這桌。'});
  if(session.space?.kiosk_hold)return spaceErr(res,409,'自助機有付款進行中，請先完成或取消。');
  if(session.space&&session.space.in_at&&!session.space.out_at)return res.status(409).json({error:'客人還在場內，請先按「離場」，系統會計算超時。'});
  if(session.space&&session.space.prepaid===true&&!session.space.in_at)return res.status(409).json({error:'這張是會員 App 線上已付款、還沒入場的方案，不能清掉；客人到場請掃碼入場，要退款請到 Stripe 後台處理後由管理員清單。'});
  if(!tableOrders.sessionClearableByVenues(session,venues))return res.status(403).json({error:'這桌還有其他品牌未結帳的品項，請等對方結帳後再清桌，或由言文字管理員清桌。'});
  // 未付品項有金額時不直接清：要先結帳或逐項作廢，避免漏收；?force=1 由言文字管理員強制（走操作紀錄）
  const open=tableOrders.billable(session.items);   /* 客人未送出的草稿不擋清桌（KK 11/21），清桌時一併丟棄 */
  if(open.length&&!(req.body?.force===true&&!venues))return res.status(409).json({error:`這桌還有 ${open.length} 項未結帳（NT$${tableOrders.sum(open).toLocaleString('zh-TW')}），請先到櫃檯結帳或逐項作廢。`,unpaid:open.length,unpaid_amount:tableOrders.sum(open)});
  await q("UPDATE table_orders SET status='done',done_at=now() WHERE session_id=$1 AND status IN ('paid','ready')",[req.params.id]);
  {const c=await pool.connect();try{await c.query('BEGIN');await refundAppRedeems(c,tableOrders.unpaid(session.items));await c.query('COMMIT');}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}}
  const r=await q("UPDATE table_sessions SET status='closed',updated_at=now() WHERE id=$1 AND status='open'",[req.params.id]);
  res.json({ok:true,closed:r.rowCount>0});
}));
/* ---- POS 空間情境（lib/pos-space.js，KK 11/15）：等等空間、約書旅以共享空間計時制營業。
   入場單＝一組客人（headcount 人）＋一個計時方案；先收款，收款當下 in_at 開始計時（checkout 路由寫入）；
   「離場」記 out_at、依寬限／計費單位自動加上超時品項（每人計），有超時再補收，結清即清單。設定 site_content pos_mode:<VENUE>。 */
async function spaceSettingsOf(venue){return posSpace.normalizeSettings(await contentValue(posSpace.contentKey(venue)),venue);}
function spaceVenue(req,res){const v=pinVenue(req,req.body?.venue||req.query?.venue);if(!v||!posSpace.VENUES.includes(v)){res.status(400).json({error:'請在品牌 POS（例如 /staysquare）操作。'});return null;}return v;}
const spaceErr=(res,status,error)=>res.status(status).json({error});
app.get('/api/admin/orders/space/settings',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const v=spaceVenue(req,res);if(!v)return;
  res.set('Cache-Control','no-store');res.json({venue:v,settings:await spaceSettingsOf(v),modes:posSpace.MODE_LABEL});
}));
app.post('/api/admin/orders/space/settings',rateLimit({max:20}),auth,adminOnly,requireDb,superOrManagerPin,wrap(async(req,res)=>{
  const v=spaceVenue(req,res);if(!v)return;
  const cur=await spaceSettingsOf(v),next=posSpace.mergeSettings(cur,req.body,v);
  if(cur.mode==='space'&&next.mode!=='space'){
    const inside=(await q("SELECT table_no FROM table_sessions WHERE status='open' AND venue=$1 AND space IS NOT NULL",[v])).rows;
    if(inside.length)return spaceErr(res,409,`還有 ${inside.length} 張入場單未離場（${inside.map(r=>posSpace.seatLabel(r.table_no,v)).join('、')}），請全部離場後再切換成餐飲。`);
  }
  await q(`INSERT INTO site_content (key,value,updated_at) VALUES ($1,$2,now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`,[posSpace.contentKey(v),JSON.stringify(next)]);
  req.posLogDetail=`${v} ${posSpace.MODE_LABEL[cur.mode]}→${posSpace.MODE_LABEL[next.mode]}；寬限 ${next.grace_min} 分、計費 ${next.unit_min} 分、上限 ${next.max_hours||'不限'} 小時、容量 ${next.capacity||'不限'}、席位 ${next.seats.length}`;
  res.json({ok:true,venue:v,settings:next});
}));
// The same queue is used for POS, kiosk and web checkouts, including seat changes.
app.post('/api/admin/orders/space/cleaned',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const v=spaceVenue(req,res);if(!v)return;
  if(v!=='STAY')return spaceErr(res,403,'請使用等等空間 POS。');
  const {id,seat,out_at}=req.body||{};
  if(typeof id!=='string'||!ORDER_ID_RE.test(id)||!/^S(?:[1-9]|10)$/.test(seat)||!out_at)
    return spaceErr(res,400,'請選擇待清潔座位。');
  const operator=await resolveOperator(req,req.body.operator_id);
  if(!operator&&!req.auth.super)return spaceErr(res,403,'請先確認清潔經手人。');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const result=await posStay.cleaned(client,{id,seat,out_at},operator?.id||actorOf(req.auth));
    await client.query('COMMIT');
    req.posLogDetail=posSpace.seatLabel(seat,v)+' 座位已確認清潔完成';
    return res.json(result);
  } catch(e) {
    await client.query('ROLLBACK').catch(()=>{});
    if(e.code==='55P03')return spaceErr(res,409,'席位正在更新，請稍後再試。');
    if(e.status)return spaceErr(res,e.status,e.message);
    throw e;
  } finally { client.release(); }
}));

/* 入場：選方案＋人數（＋需要選擇席號的分類要選席號）→ 開一張入場單、加上方案品項（未付）；收款後才開始計時 */
app.post('/api/admin/orders/space/entries',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const v=spaceVenue(req,res);if(!v)return;
  const cfg=await spaceSettingsOf(v);if(cfg.mode!=='space')return spaceErr(res,409,'這個品牌目前是餐飲情境，請到「設定 → 營業情境」切換成空間。');
  const device=await counterDevice(req);if(!device&&!(req.auth.super===true||req.auth.agent))return spaceErr(res,403,'這台 POS 尚未綁定或未設定裝置名稱，不能開入場單。');
  const operator=await resolveOperator(req,req.body?.operator_id);if(!operator&&!req.auth.agent)return spaceErr(res,400,'請先輸入 4 位數識別碼，入場要記是誰開的。');
  const menuAll=tableOrders.menuIndex(await contentValue('menu'),v,{posOnly:true});
  const wantId=posAssignedItemId(String(req.body?.item_id||''));
  const it=menuAll.get(wantId);
  if(v==='STAY'&&isAssignedMenuItem(wantId)&&wantId!==req.body?.item_id)
    return spaceErr(res,409,'已跨過票價時段，請重新選擇。');
  if(!it||it.space_role!=='plan'||posSpace.isStayUpgrade(it.id))return spaceErr(res,400,'請選一個入場方案。');
  const headcount=Math.floor(Number(req.body?.headcount||1));if(!(headcount>=1&&headcount<=20))return spaceErr(res,400,'人數須為 1–20。');
  const reserved=req.body?.reserved===true;
  if(reserved && (v!=='STAY'||!operator||!posSpace.isAssignedItemId(it.id)||it.id===posSpace.STAY_PLAN_ITEMS.assigned_month))
    return spaceErr(res,400,'保留位限等等空間店員開立二樓單次票。');
  const needSeat=posSpace.seatRequired(cfg,v,it)||reserved;
  let seat=needSeat?String(req.body?.seat||'').trim().toUpperCase():'';
  if(reserved&&!cfg.reserved_seats?.includes(seat))return spaceErr(res,400,'請重新選擇保留位。');
  if(needSeat&&!reserved&&!cfg.seats.includes(seat))return spaceErr(res,400,`「${tableOrders.MenuLib.CAT_LABEL[it.cat]?.zh||it.cat}」要選擇席號。`);
  if(needSeat&&headcount!==1)return spaceErr(res,400,'需選位的方案一席一人，多人請分開入場。');
  const client=await pool.connect();
  try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['space:'+v]);
    const open=(await client.query("SELECT table_no,items,space,venue FROM table_sessions WHERE status='open' AND venue=$1",[v])).rows;
    if(v==='STAY'){
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['assigned-seats']);
      const hireOn=(await stayBusy(client,new Date(),new Date(Date.now()+60e3))).length>0;
      if(isAssignedMenuItem(it.id)&&it.id!=='m_stay_space_assigned_mattress'){
        if(!seat||headcount!==1){await client.query('ROLLBACK');return spaceErr(res,409,'二樓須選擇單一座位。');}
        const now=Date.now(),unlimited=it.id===posSpace.STAY_PLAN_ITEMS.assigned_month;
        const end=unlimited?+assignedWindow('assigned_month',new Date(now)).end:now+posStay.validateTicket(it,now)*3600000;
        await posCapacity.checkAssigned(client,{seat,now,end,unlimited},reserved);
      } else if(!isAssignedMenuItem(it.id)){
        const cap=hireOn?10:50, n=posSpace.occupancyOpen(open,{pending:true});
        if(n+headcount>cap){await client.query('ROLLBACK');return spaceErr(res,409,hireOn?`三樓開放區包場中，上限 10 人（目前 ${n} 人）。`:`三樓開放區已滿（上限 50 人，目前 ${n} 人）。`);}
      }
    } else if(cfg.capacity&&posSpace.occupancy(open,{pending:true})+headcount>cfg.capacity){await client.query('ROLLBACK');return spaceErr(res,409,`已達容量上限 ${cfg.capacity} 人（目前 ${posSpace.occupancy(open,{pending:true})} 人）。`);}
    const used=new Set(open.map(r=>r.table_no));
    if(seat&&used.has(seat)){await client.query('ROLLBACK');return spaceErr(res,409,`席位 ${posSpace.seatLabel(seat,v)} 使用中，請選別的席位。`);}
    const table=seat||posSpace.nextEntryNo(used);if(!table){await client.query('ROLLBACK');return spaceErr(res,409,'入場單號已用完（E01–E99），請先讓離場的客人結清。');}
    const items=tableOrders.posAddLine([],menuAll,{item_id:it.id,qty:headcount,device_name:device?.label||'後台'});
    const limit=posSpace.checkLimit(items,cfg);if(limit){await client.query('ROLLBACK');return spaceErr(res,400,limit);}
    const space={seat,headcount,in_at:null,out_at:null,...(reserved&&{pos_reserved:true}),
      ...(v==='STAY'&&isAssignedMenuItem(it.id)?{stay_pass_v:2}:{})};
    const s=(await client.query('INSERT INTO table_sessions(id,table_no,opened_by_staff_id,opened_by_staff_name,party_votes,venue,items,space) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,table_no,created_at',[uid('ts_'),table,operator?.id||null,operator?.name||null,JSON.stringify(tableOrders.partySetByPos({},headcount)),v,JSON.stringify(items),JSON.stringify(space)])).rows[0];
    await client.query('COMMIT');
    if(reserved)req.posLogDetail='STAY 保留位 '+posSpace.seatLabel(seat,v)+' 開單';
    res.status(201).json({ok:true,id:s.id,table:s.table_no,seat,headcount,item:{id:it.id,zh:it.zh,price:it.price,minutes:it.space_minutes||0},amount:it.price*headcount});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});if(e.status)return spaceErr(res,e.status,e.message);throw e;}finally{client.release();}
}));
/* 延長：在原入場單加一個方案（每人一份），預計離場時間往後推；不得超過連續使用上限 */
app.post('/api/admin/orders/sessions/:id/space/extend',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return spaceErr(res,404,'找不到這張入場單。');
  const device=await counterDevice(req);if(!device&&!(req.auth.super===true||req.auth.agent))return spaceErr(res,403,'這台 POS 尚未綁定或未設定裝置名稱，不能延長。');
  const row=(await q("SELECT venue,space FROM table_sessions WHERE id=$1 AND status='open'",[req.params.id])).rows[0];
  if(!row||!row.space)return spaceErr(res,404,'找不到這張入場單。');
  if(row.space.out_at)return spaceErr(res,409,'已按離場，不能再延長；要繼續使用請重新入場。');
  const venues=tableOrders.visibleVenues(req.auth.brands);if(venues&&!venues.includes(row.venue))return spaceErr(res,403,'只能操作自己品牌的入場單。');
  const cfg=await spaceSettingsOf(row.venue),menuAll=tableOrders.menuIndex(await contentValue('menu'),row.venue,{posOnly:true});
  const it=menuAll.get(String(req.body?.item_id||''));
  const hourly=row.venue==='STAY'&&posSpace.isStayHour(it?.id);
  if(!it||(!hourly&&(it.space_role!=='plan'||!(it.space_minutes>0))))return spaceErr(res,400,'請選一個計時方案延長。');
  return mutateItems(req,res,async(items,s,client)=>{
    if(s.venue!==row.venue||!s.space||s.space.out_at)throw Object.assign(Error('入場單已異動，請重新確認。'),{status:409});
    const by=device?.label||'後台', count=req.body?.hourly_count;
    const fixed=s.venue==='STAY'&&posSpace.isAssignedSession(s);
    if((fixed&&!posSpace.isStayUpgrade(it.id))||posSpace.isAssignedItemId(it.id))
      throw Object.assign(Error('二樓只開放從原入場單補差額升級。'),{status:409});
    let next;
    if(hourly){
      if(posSpace.stayHourId(items)!==it.id)throw Object.assign(Error('超時費率與原入場票不同。'),{status:409});
      next=posSpace.addStayHour(s,menuAll,tableOrders,by,count);
    }else if(posSpace.isStayUpgrade(it.id)){
      if(count!=null&&count!==posSpace.stayHours(s).hourly_count)throw Object.assign(Error('加時已異動，請重新確認。'),{status:409});
      next=posSpace.addStayUpgrade(s,menuAll,tableOrders,by,it.id);
    }else{
      next=tableOrders.posAddLine(items,menuAll,{item_id:it.id,qty:posSpace.headcountOf(s.space,items),device_name:by});
    }
    if(fixed)await posStay.reserveExtension(client,s,next,Date.now());
    const limit=posSpace.checkLimit(next,cfg);if(limit)throw Object.assign(Error(limit),{status:400});
    return next;
  });
}));
/* 離場：記離場時間、算超時；有超時自動加超時品項（每人 units 份）等補收，沒有就直接結清清單。
   body.out_at（補登實際離場時間，客人沒按離場就走了）需店長識別碼。 */
app.post('/api/admin/orders/sessions/:id/space/leave',auth,adminOnly,requireDb,wrap(async(req,res,next)=>{
  if(!ORDER_ID_RE.test(req.params.id))return spaceErr(res,404,'找不到這張入場單。');
  let outAt=new Date();
  if(req.body?.out_at){
    let ok=false,err=null;await superOrManagerPin(req,res,e=>{if(e)err=e;else ok=true;});if(err)throw err;if(!ok)return;
    outAt=new Date(req.body.out_at);if(isNaN(outAt)||outAt>new Date())return spaceErr(res,400,'補登的離場時間不正確。');
  }
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!s||s.status!=='open'||!s.space){await client.query('ROLLBACK');return spaceErr(res,404,'找不到這張入場單。');}
    const venues=tableOrders.visibleVenues(req.auth.brands);if(venues&&!venues.includes(s.venue)){await client.query('ROLLBACK');return spaceErr(res,403,'只能操作自己品牌的入場單。');}
    if(!s.space.in_at){await client.query('ROLLBACK');return spaceErr(res,409,'這張入場單還沒收款、尚未開始計時；客人不入場請作廢方案後清單。');}
    if(s.space.out_at){await client.query('ROLLBACK');return spaceErr(res,409,'已經離場了。');}
    const fixed=s.venue==='STAY'&&posSpace.isAssignedSession(s);
    if(fixed){
      await posCapacity.lock(client);
      if(s.space.kiosk_hold||posSpace.planLines(s.items).some(l=>!l.order_id)){
        await client.query('ROLLBACK');return spaceErr(res,409,'請先完成或取消未付的入場及加時項目。');
      }
    }
    if(outAt<new Date(s.space.pos_entered_at||s.space.kiosk_entered_at||s.space.in_at)){await client.query('ROLLBACK');return spaceErr(res,400,'離場時間不能早於入場時間。');}
    const cfg=await spaceSettingsOf(s.venue),hc=posSpace.headcountOf(s.space,s.items);
    const used=Math.max(0,Math.floor((outAt-new Date(s.space.in_at))/60000));
    let items=s.items,plan=posSpace.planMinutes(items),units=posSpace.overtimeUnits(used,plan,cfg),upgraded=false,quoted=false;
    if(units>0&&s.venue==='STAY'&&posSpace.stayHours(s).hourly_pending){
      await client.query('ROLLBACK');return spaceErr(res,409,'請先結清或取消未付的加時品項，再重新確認離場費用。');
    }
    if(units>0){
      const menuAll=tableOrders.menuIndex(await contentValue('menu'),s.venue,{posOnly:true});
      const ot=posSpace.overtimeItemFor(s.items,[...menuAll.values()]);
      if(!ot){await client.query('ROLLBACK');return spaceErr(res,409,'菜單沒有這個品牌的超時品項（space_role:overtime），請先到後台菜單補上。');}
      // 離場前先比價。選擇期間釋放交易鎖，回傳選擇後在鎖內重新驗證票別、人數、時數及金額。
      if(s.venue==='STAY'&&!fixed&&req.body?.check_upgrade===true){
        const choice=posSpace.stayChoices(s,+outAt),offer=menuAll.get(choice.upgrade_id);
        if(offer&&units+choice.hourly_count>=4&&(!cfg.max_hours||cfg.max_hours>=12)){
          const hourly_due=units*hc*ot.price,upgrade_due=Math.max(0,(choice.upgrade_price ?? offer.price)-choice.hourly_credit)*hc;
          if(upgrade_due<hourly_due){
            const quote_id=[offer.id,choice.hourly_count,units,hc,upgrade_due,hourly_due].join(':');
            if(req.body.quote_id!==quote_id||!['hourly','upgrade'].includes(req.body.decision)){
              await client.query('ROLLBACK');
              return res.json({suggest_upgrade:{id:offer.id,units,headcount:hc,hourly_due,upgrade_due,quote_id}});
            }
            quoted=true;
            if(req.body.decision==='upgrade'){
              items=posSpace.addStayUpgrade(s,menuAll,tableOrders,'離場計時',offer.id,+outAt);
              plan=posSpace.planMinutes(items);units=0;upgraded=true;
            }
          }
        }
      }
      if(units>0&&(!req.body?.decision||quoted)){
        const qty=units*hc;
        if(qty>20&&(s.venue!=='STAY'||qty>120)){await client.query('ROLLBACK');return spaceErr(res,409,`超時 ${units} 小時 × ${hc} 人超過單行上限 20 份，請分開入場或由店長手動處理。`);}
        for(let left=qty;left>0;left-=20){
          items=tableOrders.posAddLine(items,menuAll,{item_id:ot.id,qty:Math.min(20,left),device_name:'離場計時',note:`超時 ${used-plan} 分（寬限 ${cfg.grace_min} 分）`});
        }
      }
    }
    if((req.body?.decision||req.body?.quote_id)&&!quoted){await client.query('ROLLBACK');return spaceErr(res,409,'入場時間或票種已變動，請重新確認離場費用。');}
    const space={...s.space,...(fixed?{cleaning_required:true}:{}),out_at:outAt.toISOString(),overtime:{used_minutes:used,plan_minutes:plan,units,headcount:hc,by:req.managerPin?.name||undefined,corrected:req.body?.out_at?true:undefined}};
    const closed=tableOrders.unpaid(items).length===0;
    if(closed)await client.query("UPDATE table_orders SET status='done',done_at=now() WHERE session_id=$1 AND status IN ('paid','ready')",[s.id]);
    await client.query('UPDATE table_sessions SET items=$2,space=$3,status=$4,updated_at=now() WHERE id=$1',[s.id,JSON.stringify(items),JSON.stringify(space),closed?'closed':'open']);
    await client.query('COMMIT');
    req.posLogDetail=`${posSpace.seatLabel(s.table_no,s.venue)} 使用 ${used} 分／方案 ${plan||'不限'} 分，超時 ${units} 單位 × ${hc} 人${upgraded?'，升至 12 小時':''}${req.body?.out_at?'（補登離場時間）':''}`;
    res.json({ok:true,id:s.id,table:s.table_no,in_at:s.space.in_at,out_at:space.out_at,used_minutes:used,plan_minutes:plan,overtime_units:units,upgraded,headcount:hc,due:tableOrders.sum(tableOrders.unpaid(items)),closed});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});if(e.status)return spaceErr(res,e.status,e.message);throw e;}finally{client.release();}
}));
/* 取消離場（按錯）：只在超時款還沒收時可以，移除離場自動加的超時行、清掉離場時間 */
app.post('/api/admin/orders/sessions/:id/space/resume',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return spaceErr(res,404,'找不到這張入場單。');
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!s||s.status!=='open'||!s.space||!s.space.out_at){await client.query('ROLLBACK');return spaceErr(res,404,'找不到已離場、未結清的入場單。');}
    const venues=tableOrders.visibleVenues(req.auth.brands);if(venues&&!venues.includes(s.venue)){await client.query('ROLLBACK');return spaceErr(res,403,'只能操作自己品牌的入場單。');}
    const auto=l=>l.device_name==='離場計時'&&!l.stay_hour&&(l.space_role==='overtime'||posSpace.isStayUpgrade(l.item_id));
    if(s.items.some(l=>auto(l)&&l.order_id&&!l.cancelled)){await client.query('ROLLBACK');return spaceErr(res,409,'離場費用已收款，請先作廢該筆付款。');}
    const items=s.items.filter(l=>!auto(l));
    if(s.venue==='STAY'&&posSpace.isAssignedSession(s)) {
      await posCapacity.lock(client);
      if(s.space.cleaned_at){await client.query('ROLLBACK');return spaceErr(res,409,'已確認清潔完成，不能取消離場。');}
    }
    const space={...s.space,out_at:null,overtime:null};
    delete space.cleaning_required;
    await client.query('UPDATE table_sessions SET items=$2,space=$3,updated_at=now() WHERE id=$1',[s.id,JSON.stringify(items),JSON.stringify(space)]);
    await client.query('COMMIT');res.json({ok:true,id:s.id});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}));
/* 掃碼進出（KK 11/17）：一律掃會員 App 的會員卡 QR，本支只查狀態不寫入。
   已在場內→inside（前端確認後 /space/leave）；線上已付未到→checkin（前端確認後 /space/checkin）；
   等等空間有效會籍→enter（前端確認後 /space/enter 才開 0 元入場單）。 */
app.post('/api/admin/orders/space/scan',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const v=spaceVenue(req,res);if(!v)return;
  const cfg=await spaceSettingsOf(v);if(cfg.mode!=='space')return spaceErr(res,409,'這個品牌目前是餐飲情境，請到「設定 → 營業情境」切換成空間。');
  const p=memberCardOf(req.body?.token);
  if(!p)return spaceErr(res,400,'不是有效的會員卡 QR。請客人打開會員 App 的「會員卡」（QR 會定時更新，截圖無效）。');
  const user=(await q('SELECT id,name FROM users WHERE id=$1',[p.sub])).rows[0];if(!user)return spaceErr(res,404,'找不到這位會員。');
  const who=user.name||'這位會員';
  const mine=(await q("SELECT id,table_no,items,space FROM table_sessions WHERE status='open' AND venue=$1 AND space->>'member_id'=$2 ORDER BY created_at",[v,user.id])).rows;
  const inside=mine.find(s=>s.space.in_at&&!s.space.out_at);
  if(inside)return res.json({ok:true,action:'inside',id:inside.id,table:inside.table_no,member:who,in_at:inside.space.in_at,plan:posSpace.planLines(inside.items).map(l=>l.zh).join('、')});
  const pending=mine.filter(s=>!s.space.in_at&&s.space.prepaid===true);
  const pass=pending.find(s=>!s.space.starts_at||(Date.parse(s.space.starts_at)-15*60000<=Date.now()&&Date.now()<Date.parse(s.space.ends_at)))||pending[0];
  if(pass){const cat=(posSpace.planLines(pass.items)[0]||{}).cat;return res.json({ok:true,action:'checkin',id:pass.id,table:pass.table_no,member:who,need_seat:posSpace.seatRequired(cfg,v,posSpace.planLines(pass.items)[0]),plan:posSpace.planLines(pass.items).map(l=>l.zh).join('、')});}
  if(v!=='STAY')return spaceErr(res,404,`${who} 沒有已購買、還沒使用的方案。請客人在 App「貴賓室」購買，或按「＋ 入場」現場收款。`);
  const now=new Date(),ent=pickEntitlementForQr(await persistLazyActivations(await loadEntitlements(user.id),now),now);
  if(!ent)return spaceErr(res,403,`${who} 沒有有效會籍。請客人在 App「共享空間」購買，或按「＋ 入場」現場收款。`);
  res.json({ok:true,action:'enter',member:who,plan:ent.plan,plan_label:PLAN_LABEL[ent.plan]||ent.plan,pending:!ent.activated_at&&ent.plan!=='founding',need_seat:ASSIGNED_PLANS.includes(ent.plan)&&cfg.seats.length>0});
}));
/* 掃碼確認入場後才寫入（等等空間有效會籍＝0 元會員入場）。token 再驗一次，避免確認前狀態已變。 */
app.post('/api/admin/orders/space/enter',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const v=spaceVenue(req,res);if(!v)return;
  if(v!=='STAY')return spaceErr(res,400,'只有等等空間用會員卡確認入場（約書旅請掃線上已付的方案）。');
  const cfg=await spaceSettingsOf(v);if(cfg.mode!=='space')return spaceErr(res,409,'這個品牌目前是餐飲情境，請到「設定 → 營業情境」切換成空間。');
  const p=memberCardOf(req.body?.token);
  if(!p)return spaceErr(res,400,'不是有效的會員卡 QR。請客人打開會員 App 的「會員卡」（QR 會定時更新，截圖無效）。');
  const user=(await q('SELECT id,name FROM users WHERE id=$1',[p.sub])).rows[0];if(!user)return spaceErr(res,404,'找不到這位會員。');
  const who=user.name||'這位會員';
  const mine=(await q("SELECT id,table_no,space FROM table_sessions WHERE status='open' AND venue=$1 AND space->>'member_id'=$2",[v,user.id])).rows;
  if(mine.find(s=>s.space.in_at&&!s.space.out_at))return spaceErr(res,409,`${who} 已在場內（${posSpace.seatLabel(mine.find(s=>s.space.in_at&&!s.space.out_at).table_no,v)}）。要離場請再掃一次。`);
  if(mine.find(s=>!s.space.in_at&&s.space.prepaid===true))return spaceErr(res,409,`${who} 有線上已付還沒入場的方案，請掃碼確認入場開始計時。`);
  const now=new Date(),ent=pickEntitlementForQr(await persistLazyActivations(await loadEntitlements(user.id),now),now);
  if(!ent)return spaceErr(res,403,`${who} 沒有有效會籍。請客人在 App「共享空間」購買，或按「＋ 入場」現場收款。`);
  const device=await counterDevice(req);if(!device&&!(req.auth.super===true||req.auth.agent))return spaceErr(res,403,'這台 POS 尚未綁定或未設定裝置名稱，不能掃碼入場。');
  const operator=await resolveOperator(req,req.body?.operator_id);
  const menuAll=tableOrders.menuIndex(await contentValue('menu'),v,{posOnly:true});
  const it=[...menuAll.values()].find(x=>x.space_role==='plan'&&!(Number(x.price)>0)&&!(Number(x.space_minutes)>0));
  if(!it)return spaceErr(res,409,'菜單沒有「會員入場」方案（0 元、不限時），請到後台菜單補上。');
  const client=await pool.connect();
  try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['space:'+v]);
    const open=(await client.query("SELECT table_no,items,space,venue FROM table_sessions WHERE status='open'")).rows;
    const here=open.filter(r=>r.venue===v);
    if(v==='STAY'){
      const hireOn=(await stayBusy(client,new Date(),new Date(Date.now()+60e3))).length>0;
      const cap=hireOn?10:50, n=posSpace.occupancyOpen(here,{pending:true});
      if(!ASSIGNED_PLANS.includes(ent.plan)&&n+1>cap){await client.query('ROLLBACK');return spaceErr(res,409,hireOn?`三樓開放區包場中，上限 10 人（目前 ${n} 人）。`:`三樓開放區已滿（上限 50 人，目前 ${n} 人）。`);}
    } else if(cfg.capacity&&posSpace.occupancy(here,{pending:true})+1>cfg.capacity){await client.query('ROLLBACK');return spaceErr(res,409,`已達容量上限 ${cfg.capacity} 人（目前 ${posSpace.occupancy(here,{pending:true})} 人）。`);}
    const seatNeed=ASSIGNED_PLANS.includes(ent.plan);   /* 二樓專屬區會籍坐固定位（KK 12/28） */
    const seat=seatNeed?String(req.body?.seat||'').trim().toUpperCase():'';
    if(seatNeed&&!cfg.seats.includes(seat)){await client.query('ROLLBACK');return spaceErr(res,400,'二樓專屬區會員要選固定位。');}
    if(seat&&here.some(r=>r.table_no===seat)){await client.query('ROLLBACK');return spaceErr(res,409,`固定位 ${posSpace.seatLabel(seat,v)} 使用中，請選別的席位。`);}
    const table=seat||posSpace.nextEntryNo(new Set(open.map(r=>r.table_no)));if(!table){await client.query('ROLLBACK');return spaceErr(res,409,'入場單號已用完（E01–E99），請先讓離場的客人結清。');}
    const timed=seatNeed&&ent.plan!=='assigned_month';
    const start=timed&&ent.starts_at?+ent.starts_at:+now;
    const end=seatNeed?+(ent.ends_at||endsAtAfterActivation(ent.plan,now)):null;
    const ticket=timed?posSpace.issuedTicket(menuAll,posAssignedItemId(posSpace.STAY_PLAN_ITEMS[ent.plan],start)):it;
    if(seatNeed){
      await posCapacity.lock(client);
      if(!ticket||timed&&(ent.source==='stripe'||ticket.space_minutes*60000!==end-start)){
        await client.query('ROLLBACK');return spaceErr(res,409,'請確認原始已付入場單，單次票無法再使用。');
      }
      const owned=await client.query('SELECT 1 FROM entitlements WHERE id=$1 AND user_id=$2 AND plan=$3 FOR UPDATE',[ent.id,user.id,ent.plan]);
      if(!owned.rowCount||here.some(r=>r.space?.member_id===user.id&&r.space?.in_at&&!r.space?.out_at)){
        await client.query('ROLLBACK');return spaceErr(res,409,'會籍或入場狀態已變動，請重新掃碼。');
      }
      await posCapacity.checkAssigned(client,{seat,now:+now,start,end,entitlementId:ent.id,unlimited:!timed});
    }
    const orderId=uid('to_'),sid=uid('ts_'),inAt=new Date(start).toISOString();
    const items=tableOrders.posAddLine([],menuAll,{item_id:ticket.id,qty:1,device_name:device?.label||'後台'})
      .map(l=>({...l,order_id:orderId,...(timed?{price:0,note:'會員權益入場'}:{})}));
    const space={seat,headcount:1,in_at:inAt,out_at:null,member_id:user.id,member_name:user.name||'',entitlement:ent.id,assigned:seatNeed||undefined,
      ...(seatNeed?{stay_pass_v:2,pos_entered_at:now.toISOString()}: {})};
    await client.query('INSERT INTO table_sessions(id,table_no,opened_by_staff_id,opened_by_staff_name,party_votes,venue,items,space,user_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[sid,table,operator?.id||null,operator?.name||null,JSON.stringify(tableOrders.partySetByPos({},1)),v,JSON.stringify(items),JSON.stringify(space),user.id]);
    await client.query(`INSERT INTO table_orders(id,session_id,table_no,items,amount,payer,invoice,status,done_at,user_id) VALUES($1,$2,$3,$4,0,$5,'{}','done',now(),$6)`,[orderId,sid,table,JSON.stringify(items),JSON.stringify({method:'cash',received:0,change:0,member:true,member_id:user.id,name:user.name||'',member_entry:true,staff:actorOf(req.auth)||''}),user.id]);
    let activated=false;
    if(!ent.activated_at&&ent.plan!=='founding'){
      if(ASSIGNED_PLANS.includes(ent.plan)&&ent.starts_at&&ent.ends_at){activated=!!(await client.query('UPDATE entitlements SET activated_at=$2 WHERE id=$1 AND activated_at IS NULL RETURNING id',[ent.id,now])).rows[0];}
      else {const ends=endsAtAfterActivation(ent.plan,now);activated=!!(await client.query('UPDATE entitlements SET activated_at=$2,starts_at=$2,ends_at=$3 WHERE id=$1 AND activated_at IS NULL RETURNING id',[ent.id,now,ends])).rows[0];}
    }
    await client.query('INSERT INTO access_scans (id,entitlement_id,user_id,token_iat,scanned_at) VALUES ($1,$2,$3,$4,now()) ON CONFLICT (entitlement_id, token_iat) DO NOTHING',[uid('as_'),ent.id,user.id,p.iat]);
    await client.query('COMMIT');
    req.posLogDetail=`${posSpace.seatLabel(table,v)} ${who} 會員掃碼確認入場（${ent.plan}${activated?'，首次進場啟用':''}）`;
    res.status(201).json({ok:true,action:'entered',id:sid,table,member:who,plan:ent.plan,activated,space_started:{paid_at:inAt,member_entry:true,in_at:inAt,due_at:timed?new Date(end).toISOString():null,seat:table,headcount:1,plan:ticket.zh}});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});if(e.status&&e.status<500)return spaceErr(res,e.status,e.message);throw e;}finally{client.release();}
}));
// 三樓單次票已實際使用、未刷入場。只處理管理員逐筆核對的單號，不會自動結束之後的預付單。
app.post('/api/admin/orders/space/complete-prepaid',auth,adminOnly,superOnly,requireDb,wrap(async(req,res)=>{
  const {venue,entries,reason,confirm_used}=req.body||{};
  if(venue!=='STAY'||pinVenue(req,venue)!=='STAY'||confirm_used!==true)return spaceErr(res,400,'請確認所選等等空間入場單均已用畢。');
  // 官網後台的實名超管由 admin_logs 記錄帳號，不把登入帳號誤記成現場員工。
  const webAdmin=req.auth.super===true&&req.auth.sub&&!req.auth.operator_staff_id&&!req.auth.mcp&&!isPosHost(req);
  const actor=actorOf(req.auth)||(webAdmin?'官網超級管理員':'');
  if(!actor)return spaceErr(res,403,'請先確認操作人員身分。');
  try {
    const result=await require('./lib/stay-prepaid-completion').completePrepaid(pool,{entries,reason,actor});
    req.posLogDetail=`補登已使用完畢 ${result.count} 筆，${reason.trim()}（${entries.map(e=>e.id).join('、')}）`;
    res.json({ok:true,...result});
  } catch(e) {
    if(e.status===400||e.status===409)return spaceErr(res,e.status,e.message);
    throw e;
  }
}));
/* 線上已付的入場單（會員 App 貴賓室）到場入場：開始計時；靜讀室要選擇席號（入場單號改成席號） */
app.post('/api/admin/orders/sessions/:id/space/checkin',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return spaceErr(res,404,'找不到這張入場單。');
  const client=await pool.connect();
  try{await client.query('BEGIN');
    const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if(!s||s.status!=='open'||!s.space||s.space.in_at||s.space.prepaid!==true){await client.query('ROLLBACK');return spaceErr(res,404,'找不到線上已付、還沒入場的入場單。');}
    const venues=tableOrders.visibleVenues(req.auth.brands);if(venues&&!venues.includes(s.venue)){await client.query('ROLLBACK');return spaceErr(res,403,'只能操作自己品牌的入場單。');}
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['space:'+s.venue]);
    const cfg=await spaceSettingsOf(s.venue),cat=(posSpace.planLines(s.items)[0]||{}).cat,needSeat=posSpace.seatRequired(cfg,s.venue,posSpace.planLines(s.items)[0]);
    const open=(await client.query("SELECT table_no,items,space,venue FROM table_sessions WHERE status='open' AND id<>$1",[s.id])).rows;
    if(s.venue==='STAY'){
      const here=open.filter(r=>r.venue==='STAY');
      const hireOn=(await stayBusy(client,new Date(),new Date(Date.now()+60e3))).length>0;
      if(posSpace.isAssignedSession(s)){
        if(!needSeat){await client.query('ROLLBACK');return spaceErr(res,409,'請先設定二樓座位。');}
      } else {
        const cap=hireOn?10:50, n=posSpace.occupancyOpen(here,{pending:true});
        if(n+1>cap){await client.query('ROLLBACK');return spaceErr(res,409,hireOn?`三樓開放區包場中，上限 10 人（目前 ${n} 人）。`:`三樓開放區已滿（上限 50 人，目前 ${n} 人）。`);}
      }
    } else if(cfg.capacity&&posSpace.occupancy(open.filter(r=>r.venue===s.venue&&r.space&&r.space.in_at),{pending:true})+1>cfg.capacity){await client.query('ROLLBACK');return spaceErr(res,409,`已達容量上限 ${cfg.capacity} 人。`);}
    let table=s.table_no,seat='';
    if(needSeat){seat=String(req.body?.seat||'').trim().toUpperCase();
      if(!cfg.seats.includes(seat)){await client.query('ROLLBACK');return spaceErr(res,400,`「${tableOrders.MenuLib.CAT_LABEL[cat]?.zh||cat}」要選擇席號。`);}
      if(open.some(r=>r.table_no===seat)){await client.query('ROLLBACK');return spaceErr(res,409,`席位 ${posSpace.seatLabel(seat,s.venue)} 使用中，請選別的席位。`);}
      table=seat;}
    const space=s.venue==='STAY'&&posSpace.isAssignedSession(s)?await posStay.prepaid(client,s,seat,Date.now())
      :{...s.space,seat,in_at:new Date().toISOString(),prepaid:false};
    const inAt=space.in_at;
    await client.query('UPDATE table_sessions SET table_no=$2,space=$3,updated_at=now() WHERE id=$1',[s.id,table,JSON.stringify(space)]);
    if(table!==s.table_no)await client.query('UPDATE table_orders SET table_no=$2 WHERE session_id=$1',[s.id,table]);
    await client.query('COMMIT');
    const m=posSpace.planMinutes(s.items),paidAt=posSpace.planPaidAt((await q("SELECT items,paid_at FROM table_orders WHERE session_id=$1 AND status<>'void'",[s.id])).rows);
    req.posLogDetail=`${posSpace.seatLabel(s.table_no,s.venue)}${table!==s.table_no?'→'+posSpace.seatLabel(table,s.venue):''} ${s.space.member_name||''} 線上已付入場`;
    res.json({ok:true,id:s.id,table,space_started:{paid_at:paidAt,online:true,in_at:inAt,due_at:m>0?new Date(Date.parse(inAt)+m*60000).toISOString():null,seat:table,headcount:1,hourly_id:posSpace.stayHourId(s.items),plan:posSpace.planLines(s.items).map(l=>l.zh).join('、')}});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});if(e.status&&e.status<500)return spaceErr(res,e.status,e.message);throw e;}finally{client.release();}
}));
/* 線上預付入場單退單（KK 11/23，lib/space-refund.js）：還沒入場的會員 App 線上購買（等等空間會籍／約書旅入場）。
   店長識別碼確認 → Stripe 退剩餘款項（已在後台退過就沿用）→ 作廢發票 → 沖回累點 → 訂單作廢、入場單收掉 → 刪除未啟用的會籍。
   退款成功後任何一步失敗都先存退款紀錄，重按不會再退一次。 */
app.post('/api/admin/orders/sessions/:id/space/refund',auth,adminOnly,requireDb,superOrManagerPin,wrap(async(req,res)=>{
  if(!ORDER_ID_RE.test(req.params.id))return spaceErr(res,404,'找不到這張入場單。');
  const reason=String(req.body?.reason||'').replace(/\s+/g,' ').trim().slice(0,80);
  if(!reason)return spaceErr(res,400,'請填寫退單原因。');
  const client=await pool.connect();let committed=false;
  try{await client.query('BEGIN');
    const s=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    const venues=tableOrders.visibleVenues(req.auth.brands);if(s&&venues&&!venues.includes(s.venue))return spaceErr(res,403,'只能操作自己品牌的入場單。');
    const o=s&&(await client.query("SELECT * FROM table_orders WHERE session_id=$1 AND status<>'void' ORDER BY paid_at LIMIT 1 FOR UPDATE",[s.id])).rows[0];
    const ent=o?.payer?.stripe_session?rowToEnt((await client.query(`SELECT ${SEL_ENT} FROM entitlements WHERE source='stripe' AND source_id=$1 FOR UPDATE`,[o.payer.stripe_session])).rows[0]):null;
    let chk;try{chk=spaceRefund.check(s,o,ent,{autoActivateAt});}catch(e){return spaceErr(res,e.status||400,e.message);}
    // 有原帳本時與關帳共用列鎖，避免關帳快照後才退單；歷史無帳本維持既有流程。
    const ledgers=(await client.query('SELECT id,closed_at FROM pos_registers WHERE venue=$1 AND opened_at<=$2 AND (closed_at IS NULL OR closed_at>$2) ORDER BY opened_at FOR UPDATE',[s.venue,o.paid_at])).rows;
    if(ledgers.length>1||ledgers.some(r=>r.closed_at))return spaceErr(res,409,'原帳本已關帳或無法判定，請聯絡言文字管理員人工處理與對帳。');
    let rec=o.payer?.online_refund||null;
    if(!rec){const out=await spaceRefund.stripeRefundRemaining(stripe,chk.intent,chk.amount,o.id).catch(e=>e);
      if(out instanceof Error)return spaceErr(res,out.status||502,out.message);
      rec={provider:'stripe',ref:chk.intent,refund_id:out.refund_id,amount:out.amount,status:out.status,existing:!!out.existing,at:new Date().toISOString(),by:actorOf(req.auth)||''};}
    const keep=async(code,msg)=>{await client.query("UPDATE table_orders SET payer=COALESCE(payer,'{}'::jsonb)||$2::jsonb WHERE id=$1",[o.id,JSON.stringify({online_refund:rec})]);await client.query('COMMIT');committed=true;return spaceErr(res,code,msg+'（已退款，請再按一次退單完成帳務）');};
    let invoice=o.invoice||{};
    if(invoice.status==='issued'){const cfg=invoiceCfg(o);if(!cfg)return await keep(503,noInvoiceCfg(o));
      try{if(!invoice.number)invoice=await ezpayInvoice.searchInvoice(cfg,o,invoice);if(invoice.status==='issued')invoice=await ezpayInvoice.invalidInvoice(cfg,o,invoice,reason);}catch(e){return await keep(e.status||502,e.message);}}
    await reverseYanForOrder(client,o.id);
    await reverseWalletForOrder(client,o.id);
    await client.query("UPDATE table_orders SET status='void',void_reason=$2,voided_by=$3,voided_at=now(),invoice=$4,payer=$5 WHERE id=$1",[o.id,reason,actorOf(req.auth)||'',JSON.stringify(invoice),JSON.stringify({...o.payer,online_refund:rec})]);
    await client.query("UPDATE table_sessions SET status='closed',updated_at=now() WHERE id=$1",[s.id]);
    if(ent)await client.query('DELETE FROM entitlements WHERE id=$1 AND activated_at IS NULL',[ent.id]);
    await client.query('COMMIT');committed=true;
    req.posLogDetail=`${posSpace.seatLabel(s.table_no,s.venue)} ${s.space.member_name||''} 線上預付退單 NT$${chk.amount}${ent?`（收回會籍 ${ent.plan}）`:''}：${reason}`;
    res.json({ok:true,table:s.table_no,amount:chk.amount,online_refund:rec,entitlement_removed:ent?ent.id:null,invoice_status:invoice.status||null});
  }finally{if(!committed)await client.query('ROLLBACK').catch(()=>{});client.release();}
}));
/* 等等空間會員（KK 11/17）：App 線上購買／現場開通的會籍，POS 看得到誰買了什麼、狀態、在不在場（電話遮罩） */
app.get('/api/admin/orders/space/members',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const v=spaceVenue(req,res);if(!v)return;
  if(v!=='STAY')return res.json({venue:v,members:[]});
  const rows=(await q(`SELECT e.id,e.user_id,e.plan,e.source,e.purchased_at,e.activated_at,e.starts_at,e.ends_at,u.name,u.phone,u.phone_e164 FROM entitlements e JOIN users u ON u.id=e.user_id
    WHERE e.activated_at IS NULL OR e.ends_at IS NULL OR e.ends_at>now()-interval '1 day' OR e.purchased_at>now()-interval '30 days' ORDER BY e.purchased_at DESC LIMIT 200`)).rows;
  const inside=new Set((await q("SELECT space->>'member_id' AS m FROM table_sessions WHERE status='open' AND venue=$1 AND space->>'in_at' IS NOT NULL AND space->>'out_at' IS NULL",[v])).rows.map(r=>r.m).filter(Boolean));
  const now=new Date();
  res.set('Cache-Control','no-store');
  res.json({venue:v,members:rows.map(r=>({id:r.id,name:r.name||'',phone:posSpace.maskPhone(r.phone_e164||r.phone),plan:r.plan,plan_label:PLAN_LABEL[r.plan]||r.plan,source:r.source,purchased_at:r.purchased_at,ends_at:r.ends_at,state:posSpace.entitlementState(applyLazyAutoActivate(rowToEnt(r),now).entitlement,now),inside:inside.has(r.user_id)}))});
}));
// 本桌點餐 QR（單次）：只給開著的桌，QR 綁這一場，結帳清桌後失效；補印／遺失帳本夾 QR 用（開桌回應已附 qr_url）
app.get('/api/admin/tables/qr',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const tables=[...new Set(String(req.query.tables||'').split(',').map(t=>t.trim().toUpperCase()).filter(Boolean))].slice(0,100);
  const bad=tables.find(t=>!tableOrders.TABLE_RE.test(t));if(bad)return res.status(400).json({error:`桌號「${bad}」只能用英數字與 -，最長 8 字。`});
  const qv=pinVenue(req,req.query.venue)||null,open=new Map();
  for(const t of tables){const r=pickVenueSession((await q("SELECT id,table_no,venue,items,created_at,party_votes FROM table_sessions WHERE status='open' AND table_no=$1 ORDER BY created_at DESC",[t])).rows,qv);if(r)open.set(t,r);}
  const closed=tables.filter(t=>!open.has(t));if(closed.length)return res.status(409).json({error:`${closed.join('、')} 尚未開桌，請先開桌再印 QR。`});
  res.json({tables:tables.map(t=>{const s=open.get(t);return{table:t,session_id:s.id,url:tableOrders.sessionUrl(tableOrders.orderBase(req.query.venue||req.auth?.pos_venue,s.created_at),s.id,SECRET),no:tableOrders.sessionNo(s.id),opened_at:s.created_at||null,party_size:tableOrders.partySize(s.party_votes),kids:tableOrders.partyKids(s.party_votes),foreign:tableOrders.partyForeign(s.party_votes)};})});
}));

// /menu 舊頁改版為空間介紹：301 導至 /space（保留語系前綴），需先於 static 攔截
function menuToSpace(req, res) {
  const lang = req.path.startsWith('/en/') ? 'en' : req.path.startsWith('/ja/') ? 'ja' : 'zh';
  const base = lang === 'zh' ? '/space' : `/${lang}/space`;
  res.redirect(301, `${base}#menu`);
}
app.get(['/menu', '/menu/', '/en/menu', '/en/menu/', '/ja/menu', '/ja/menu/'], menuToSpace);

/* ---- 點歌（lib/songs.js）：客人掃桌邊 QR 搜尋 YouTube 點歌（每首計價、掛進這桌帳單），POS「點歌」分頁的播放裝置依序播放；
   沒人點歌時播預設歌單。預設關閉，由 POS 開啟。狀態存 site_content（song_settings／song_state），綁定的 YouTube 帳號存 song_youtube（加密）。 */
/* KTV 屬於言文字系統、不分品牌（KK 11/6）：全公司一份設定／待播／播放裝置（site_content ktv_settings／ktv_state／ktv_live）。
   第一次用到時把舊的分品牌資料（song_settings:<VENUE>）合併成一份：開關任一開＝開、預設歌單取最長、時段歌單取聯集。 */
const SONG_VENUES=['CAFE','BAR','STAY','REST'];
const KTV_KEYS={settings:'ktv_settings',state:'ktv_state',live:'ktv_live'};
const songKeys=()=>KTV_KEYS;
const guestSongVenue=()=>tableOrders.MenuLib.orderWindow().venue||tableOrders.MenuLib.activeVenue()||'BAR';
const songErr=(res,e)=>{if(e&&e.status)return res.status(e.status).json({error:e.message});throw e;};
const songJson=raw=>{try{return raw?JSON.parse(raw):{};}catch{return {};}};
async function ktvSeed(client){
  const has=(await client.query('SELECT 1 FROM site_content WHERE key=$1',[KTV_KEYS.settings])).rows[0];if(has)return;
  const rows=(await client.query('SELECT key,value FROM site_content WHERE key=ANY($1::text[])',[['song_settings',...SONG_VENUES.map(v=>'song_settings:'+v)]])).rows;
  await client.query(`INSERT INTO site_content(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING`,[KTV_KEYS.settings,JSON.stringify(ktv.mergeSettings(rows.map(r=>songs.normalizeSettings(r.value))))]);
}
async function songSettings(){const raw=await contentValue(KTV_KEYS.settings);if(raw)return songs.normalizeSettings(raw);
  const rows=(await q('SELECT value FROM site_content WHERE key=ANY($1::text[])',[['song_settings',...SONG_VENUES.map(v=>'song_settings:'+v)]])).rows;return ktv.mergeSettings(rows.map(r=>songs.normalizeSettings(r.value)));}
async function withSongs(fn){const K=KTV_KEYS;
  const client=await pool.connect();
  try{await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('ktv'))`);
    await ktvSeed(client);
    await client.query(`INSERT INTO site_content(key,value) VALUES($1,'{}') ON CONFLICT(key) DO NOTHING`,[K.state]);
    const m=Object.fromEntries((await client.query('SELECT key,value FROM site_content WHERE key=ANY($1::text[]) ORDER BY key FOR UPDATE',[[K.settings,K.state]])).rows.map(r=>[r.key,r.value]));
    const out=await fn(client,{settings:songs.normalizeSettings(m[K.settings]),state:songs.normalizeState(m[K.state])});
    await client.query('COMMIT');return out;
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
const saveSongState=(client,state)=>client.query(`UPDATE site_content SET value=$1,updated_at=now() WHERE key=$2`,[JSON.stringify(state),KTV_KEYS.state]);
const saveSongSettings=(client,settings)=>client.query(`UPDATE site_content SET value=$1,updated_at=now() WHERE key=$2`,[JSON.stringify(settings),KTV_KEYS.settings]);
// 客人點的歌因影片無法播放被跳過、或店員從待播移除：這首還沒結帳就從桌上帳單拿掉（已結帳的不動，由櫃檯另行處理）
async function songRefund(client,entry){
  if(!entry||entry.source!=='guest'||!entry.session_id||!entry.line)return false;
  const s=(await client.query('SELECT id,items FROM table_sessions WHERE id=$1 FOR UPDATE',[entry.session_id])).rows[0];
  const l=s&&s.items.find(x=>x.line===entry.line);if(!l||l.order_id)return false;
  await client.query('UPDATE table_sessions SET items=$2,updated_at=now() WHERE id=$1',[s.id,JSON.stringify(s.items.filter(x=>x.line!==entry.line))]);return true;
}
// YouTube：綁了帳號就用帳號 token 呼叫 Data API，否則用 YOUTUBE_API_KEY
const YOUTUBE_REDIRECT_URI=OWN_BASE+'/auth/youtube/callback';
async function youtubeToken(){
  const c=songJson(await contentValue('song_youtube'));if(!c.refresh_token)return null;
  const access=decPII(c.access_token);if(access&&access!=='***'&&+new Date(c.expires_at)>Date.now()+60000)return access;
  const refresh=decPII(c.refresh_token);if(!refresh||refresh==='***'||!GOOGLE_CLIENT_ID)return null;
  try{const t=await songs.tokenRequest(fetch,{client_id:GOOGLE_CLIENT_ID,client_secret:GOOGLE_CLIENT_SECRET,refresh_token:refresh,grant_type:'refresh_token'});
    await q(`UPDATE site_content SET value=$1,updated_at=now() WHERE key='song_youtube'`,[JSON.stringify({...c,access_token:encSecret(t.access_token),expires_at:new Date(Date.now()+(Number(t.expires_in)||3600)*1000).toISOString()})]);
    return t.access_token;
  }catch(e){console.warn('[songs] YouTube token 更新失敗',e.message);return null;}
}
const youtube=songs.createYouTube({apiKey:()=>process.env.YOUTUBE_API_KEY||'',getToken:youtubeToken});
// 搜尋一次耗 100 單位額度（每日預設 10,000）：同一關鍵字 30 分鐘內共用結果
const SONG_SEARCH_CACHE=new Map();
async function songSearch(term){
  const k=String(term||'').trim().toLowerCase().slice(0,80);if(!k)return [];
  const hit=SONG_SEARCH_CACHE.get(k);if(hit&&hit.at>Date.now()-30*60e3)return hit.items;
  const items=await youtube.search(k);SONG_SEARCH_CACHE.set(k,{at:Date.now(),items});
  if(SONG_SEARCH_CACHE.size>500)SONG_SEARCH_CACHE.delete(SONG_SEARCH_CACHE.keys().next().value);
  return items;
}
async function songGuestSession(src){
  const id=tableOrders.verifySession(src?.s,src?.k,SECRET);if(!id)throw Object.assign(Error('QR 無效，請向服務人員索取本桌點餐 QR。'),{status:403});
  const s=(await q('SELECT id,table_no,status FROM table_sessions WHERE id=$1',[id])).rows[0];
  if(!s||s.status!=='open')throw Object.assign(Error('這桌已結束，請洽服務人員。'),{status:409});
  return s;
}
async function songPlayable(videoId,settings){
  const id=songs.parseVideoId(videoId),v=id&&(await youtube.videos([id]))[0];
  if(!v||!v.embeddable||v.live)throw Object.assign(Error('這首歌無法在店內播放，請換一首。'),{status:400});
  if(settings&&v.duration&&v.duration>settings.max_minutes*60)throw Object.assign(Error(`歌曲長度超過 ${settings.max_minutes} 分鐘，請換一首。`),{status:400});
  return v;
}
// 客人端：看待播／搜尋／點歌（掃單次 QR 帶 s、k）
app.get('/api/songs',requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{const s=await songGuestSession(req.query);const it=(await q('SELECT items FROM table_sessions WHERE id=$1',[s.id])).rows[0]?.items||[];
    res.json({...songs.publicView(songs.normalizeState(await contentValue(KTV_KEYS.state)),await songSettings(),s.table_no),pending:songPendingOf(it).length});}catch(e){return songErr(res,e);}
}));
/* 點歌流程（KK 11/6）：桌邊 QR 只能「購買點歌」（桌上加 n 行待選歌的點歌品項，記在這桌帳上）→ 店員在 KTV 控台發 6 位數兌換碼
   → 客人掃播放裝置（電視）上的 QR、輸入兌換碼選歌。桌邊 QR 不能直接選歌（舊的 /api/songs/request 已移除）。 */
const songPendingOf=items=>(items||[]).filter(songTickets.isPending);
app.post('/api/songs/buy',rateLimit({max:20}),requireDb,wrap(async(req,res)=>{
  const b=req.body||{},n=Math.round(Number(b.n));
  if(!/^[a-z0-9]{8,32}$/.test(String(b.guest||'')))return res.status(400).json({error:'缺少來賓識別。'});
  try{const s=await songGuestSession(b);await assertNotPaused();
    const venue=tableOrders.MenuLib.guestVenue();if(!venue)return res.status(423).json({error:'目前非營業時段，暫不開放點歌。'});
    const settings=await songSettings();if(!settings.enabled)return res.status(423).json({error:'點歌目前沒有開放。'});
    if(!(n>=1&&n<=settings.max_per_table))return res.status(400).json({error:`一次可買 1–${settings.max_per_table} 首。`});
    const out=await withSongs(async client=>{
      const ss=(await client.query('SELECT * FROM table_sessions WHERE id=$1 FOR UPDATE',[s.id])).rows[0];
      if(!ss||ss.status!=='open')throw Object.assign(Error('這桌已結束，請洽服務人員。'),{status:409});
      if(songPendingOf(ss.items).length+n>20)throw Object.assign(Error('這桌還有很多首沒選歌，請先向店員索取點歌兌換碼選完再買。'),{status:409});
      const lines=songTickets.buyLines(n,{price:settings.price,venue,guest:b.guest,by:tableOrders.cleanText(b.by,20)||'客人'});
      const items=ss.items.concat(lines);
      await client.query('UPDATE table_sessions SET items=$2,updated_at=now() WHERE id=$1',[ss.id,JSON.stringify(items)]);
      return {bought:n,pending:songPendingOf(items).length,price:settings.price};
    });
    res.status(201).json({ok:true,...out});
  }catch(e){return songErr(res,e);}
}));
// 熱門（店內累計點播次數）／最近點過／排行榜（YouTube 台灣音樂熱門，快取 6 小時；額度不足或未設定時回空陣列）
let SONG_CHART={at:0,items:[]};
async function songChart(){
  if(SONG_CHART.at>Date.now()-6*3600e3&&SONG_CHART.items.length)return SONG_CHART.items;
  try{SONG_CHART={at:Date.now(),items:await youtube.chart(30)};}catch(e){console.warn('[songs] 排行榜讀取失敗',e.message);if(!SONG_CHART.items.length)return [];}
  return SONG_CHART.items;
}
async function songDiscover(maxSeconds){
  const lists=songs.discoverLists(songs.normalizeStats(await contentValue('song_stats')),{maxSeconds});
  return {...lists,chart:(await songChart()).filter(v=>!maxSeconds||!v.duration||v.duration<=maxSeconds)};
}
// POS「點歌」分頁（路徑掛在 /api/admin/orders 底下＝品牌子帳號可用）
async function songAdminView(settings,state){
  const yt=songJson(await contentValue('song_youtube'));
  let board={tables:[],tickets:[]};try{board=await ticketBoard();}catch(e){console.warn('[ktv] 兌換碼',e.message);}
  return {settings,now:state.now,queue:state.queue,upcoming:songs.upcoming(state,settings),history:state.history.slice(0,20),song_tickets:board,device_url:deviceUrl(settings.player_device),
    youtube:{connected:!!yt.refresh_token,channel:yt.channel||null,connected_at:yt.connected_at||null,connected_by:yt.connected_by||'',oauth_ready:!!(GOOGLE_CLIENT_ID&&GOOGLE_CLIENT_SECRET),api_key:!!process.env.YOUTUBE_API_KEY}};
}
app.get('/api/admin/orders/songs',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const settings=await songSettings();let state=songs.normalizeState(await contentValue(KTV_KEYS.state));
  // 隨機播放：還沒洗牌（或歌單換過、袋子用完）就先洗好一輪存起來，列出的「接下來」才會跟實際播放順序一致
  const activeList=songs.activePlaylist(settings).playlist;
  if(settings.shuffle&&activeList.length&&!songs.shuffleBag(activeList,state.shuffle_bag).every((id,i)=>id===state.shuffle_bag[i]))
    state=await withSongs(async(client,{settings:s2,state:st})=>{const next={...st,shuffle_bag:songs.shuffleBag(songs.activePlaylist(s2).playlist,st.shuffle_bag)};await saveSongState(client,next);return next;});
  res.json(await songAdminView(settings,state));
}));
app.post('/api/admin/orders/songs/settings',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  try{res.json(await withSongs(async(client,{settings,state})=>{const next=songs.patchSettings(settings,req.body);await saveSongSettings(client,next);return songAdminView(next,state);}));}catch(e){return songErr(res,e);}
}));
// 指定這台平板當播放裝置（接音響的那台）；同一時間只有一台會自動播
app.post('/api/admin/orders/songs/player',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const device=tableOrders.cleanText(req.body?.device,64);
  try{res.json(await withSongs(async(client,{settings,state})=>{const next={...settings,player_device:req.body?.release===true?'':device};await saveSongSettings(client,next);return songAdminView(next,state);}));}catch(e){return songErr(res,e);}
}));
// 換下一首：播放裝置在播完（ended）、影片無法播放（error）、有人點歌／跨時段切歌（preempt／schedule）時呼叫；任何一台都能按「下一首」（skip）
// 每個用戶端（登入者＋裝置）每分鐘最多 30 次；擋住前端換歌迴圈（11/5 同一台 4 分鐘 2,814 次）把 Cloud Run 打到 429
const songNextLimit=ktv.clientLimiter({max:Number(process.env.SONG_NEXT_PER_MIN)||30});
app.post('/api/admin/orders/songs/next',auth,adminOnly,(req,res,next)=>{
  const who=(req.auth?.sub||req.auth?.email||(req.auth?.agent?'agent':req.auth?.mcp||req.ip))+'|'+String(req.body?.device||'').slice(0,64);
  const r=songNextLimit(who);if(r.ok)return next();
  res.set('Retry-After',String(r.retryAfter));return res.status(429).json({error:'換歌太頻繁，請稍後再試。'});
},requireDb,wrap(async(req,res)=>{
  const result=['ended','error','preempt','schedule','skip'].includes(req.body?.result)?req.body.result:'skip';
  try{res.json(await withSongs(async(client,{settings,state})=>{
    if(result!=='skip'&&settings.player_device&&req.body?.device!==settings.player_device)throw Object.assign(Error('這台不是播放裝置。'),{status:409});
    const out=songs.advance(state,settings,{result,current:req.body?.current?String(req.body.current):null});
    if(out.stale)return {...await songAdminView(settings,state),stale:true};
    const refunded=out.refund?await songRefund(client,out.refund):false;
    await saveSongState(client,out.state);
    return {...await songAdminView(settings,out.state),refunded};
  }));}catch(e){return songErr(res,e);}
}));
app.get('/api/admin/orders/songs/discover',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');res.json(await songDiscover(0));
}));
app.get('/api/admin/orders/songs/search',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  try{res.json({items:await songSearch(req.query.q)});}catch(e){return songErr(res,e);}
}));
// 店員代點（不收費）
app.post('/api/admin/orders/songs/queue',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  try{const video=await songPlayable(req.body?.video_id,null);
    res.json(await withSongs(async(client,{settings,state})=>{const {state:next}=songs.enqueue(state,video,{by:'櫃檯',source:'pos',front:req.body?.front===true});await saveSongState(client,next);return songAdminView(settings,next);}));
  }catch(e){return songErr(res,e);}
}));
app.delete('/api/admin/orders/songs/queue/:id',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  try{res.json(await withSongs(async(client,{settings,state})=>{const {state:next,entry}=songs.removeFromQueue(state,String(req.params.id));const refunded=await songRefund(client,entry);await saveSongState(client,next);return {...await songAdminView(settings,next),refunded};}));}catch(e){return songErr(res,e);}
}));
app.post('/api/admin/orders/songs/queue/:id/top',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  try{res.json(await withSongs(async(client,{settings,state})=>{const next=songs.moveToFront(state,String(req.params.id));await saveSongState(client,next);return songAdminView(settings,next);}));}catch(e){return songErr(res,e);}
}));
// 店員排序：移到第 to 個位置（0＝下一首）
app.post('/api/admin/orders/songs/queue/:id/move',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  try{res.json(await withSongs(async(client,{settings,state})=>{const next=songs.moveTo(state,String(req.params.id),req.body?.to);await saveSongState(client,next);return songAdminView(settings,next);}));}catch(e){return songErr(res,e);}
}));
// 預設歌單：從 YouTube 播放清單（網址或綁定帳號的清單）匯入；mode=append 接在後面，否則整份取代
app.post('/api/admin/orders/songs/playlist/import',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const pid=songs.parsePlaylistId(req.body?.playlist||'');if(!pid)return res.status(400).json({error:'請貼上 YouTube 播放清單網址（含 list=）。'});
  try{const list=await youtube.playlistItems(pid);if(!list.length)return res.status(400).json({error:'這個播放清單沒有可在店內播放的影片（可能是私人清單或影片不允許嵌入）。'});
    /* body.schedule＝新增時段歌單（KTV 歌單頁）：{name,days,start,end}，播放清單成為該時段的歌單 */
    const sch=req.body?.schedule&&typeof req.body.schedule==='object'?{...req.body.schedule,playlist:list}:null;
    if(sch&&!songs.normalizeSettings({schedules:[sch]}).schedules.length)return res.status(400).json({error:'時段格式不正確（名稱、星期、開始與結束時間）。'});
    res.json(await withSongs(async(client,{settings,state})=>{const next=songs.normalizeSettings(sch?{...settings,schedules:(settings.schedules||[]).concat([sch])}:{...settings,playlist:req.body?.mode==='append'?settings.playlist.concat(list):list});await saveSongSettings(client,next);return {...await songAdminView(next,state),imported:list.length};}));
  }catch(e){return songErr(res,e);}
}));
app.get('/api/admin/orders/songs/youtube/playlists',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  try{res.json({playlists:await youtube.myPlaylists()});}catch(e){return songErr(res,e);}
}));
// 綁定 YouTube 帳號：回 OWN_BASE 上的起始網址（state cookie 與 callback 必須同一個 host），授權完成導回 POS 點歌分頁
app.post('/api/admin/orders/songs/youtube/connect',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  if(!GOOGLE_CLIENT_ID||!GOOGLE_CLIENT_SECRET)return res.status(503).json({error:'尚未設定 Google OAuth（GOOGLE_CLIENT_ID／SECRET），無法綁定 YouTube。'});
  const state=signToken({p:'youtube',a:String(actorOf(req.auth)||'').slice(0,120),r:safeRedirect(req.body?.redirect)||KTV_BASE+'/settings',n:crypto.randomBytes(24).toString('hex')},{purpose:'oauth'});
  res.json({url:OWN_BASE+'/auth/youtube?state='+encodeURIComponent(state)});
}));
app.delete('/api/admin/orders/songs/youtube',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  await q(`DELETE FROM site_content WHERE key='song_youtube'`);res.json({ok:true});
}));
app.get('/auth/youtube',(req,res)=>{
  const state=String(req.query.state||''),st=verifyToken(state,{purpose:'oauth'});
  if(!st||st.p!=='youtube')return res.status(400).send('綁定連結已失效，請回 KTV 設定重新按「綁定 YouTube 帳號」。');
  if(!GOOGLE_CLIENT_ID)return res.status(503).send('尚未設定 Google OAuth。');
  res.cookie('youtube_oauth_state',state,{httpOnly:true,sameSite:'lax',secure:SITE_BASE.startsWith('https://'),path:'/auth/youtube',maxAge:10*60*1000});
  res.redirect(songs.authUrl({clientId:GOOGLE_CLIENT_ID,redirectUri:YOUTUBE_REDIRECT_URI,state}));
});
app.get('/auth/youtube/callback',wrap(async(req,res)=>{
  const state=String(req.query.state||''),st=verifyToken(state,{purpose:'oauth'}),cookie=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('youtube_oauth_state='))?.slice(20);
  res.clearCookie('youtube_oauth_state',{path:'/auth/youtube',httpOnly:true,sameSite:'lax',secure:SITE_BASE.startsWith('https://')});
  if(!st||st.p!=='youtube'||!safeEqual(state,cookie))return res.status(400).send('綁定連結已失效，請回 KTV 設定重新操作。');
  const back=(safeRedirect(st.r)||KTV_BASE+'/settings').split('?')[0];
  if(!req.query.code)return res.redirect(back+'?youtube=cancelled');
  if(!pool||!dbReady)return res.status(503).send('資料庫尚未就緒，請稍後再試。');
  let t;try{t=await songs.tokenRequest(fetch,{code:String(req.query.code),client_id:GOOGLE_CLIENT_ID,client_secret:GOOGLE_CLIENT_SECRET,redirect_uri:YOUTUBE_REDIRECT_URI,grant_type:'authorization_code'});}catch(e){return res.redirect(back+'?youtube=failed');}
  if(!t.refresh_token)return res.redirect(back+'?youtube=failed');
  const value={access_token:encSecret(t.access_token),refresh_token:encSecret(t.refresh_token),expires_at:new Date(Date.now()+(Number(t.expires_in)||3600)*1000).toISOString(),connected_at:new Date().toISOString(),connected_by:st.a||''};
  await q(`INSERT INTO site_content(key,value,updated_at) VALUES('song_youtube',$1,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()`,[JSON.stringify(value)]);
  try{const ch=await youtube.myChannel();if(ch)await q(`UPDATE site_content SET value=$1 WHERE key='song_youtube'`,[JSON.stringify({...value,channel:ch})]);}catch(e){console.warn('[songs] 讀取頻道名稱失敗',e.message);}
  res.redirect(back+'?youtube=connected');
}));
/* ---- 點歌兌換碼（lib/song-tickets.js，KK 11/6）：播放裝置（電視 /tv）顯示固定 QR（綁定這台）→ 客人掃了開 ktv.emoji.tw/s?d=…
   → 輸入店員在 KTV 控台發的 6 位數兌換碼 → 選歌。兌換碼＝這桌已購買、還沒發過碼的首數。 ---- */
const KTV_TICKETS='ktv_tickets';
const deviceUrl=device=>device?APP_BASE+'/ktv?d='+songTickets.deviceCode(device,SECRET):'';   // 客人點歌在會員 App（KK 11/6）
async function withTickets(client,fn){
  await client.query(`INSERT INTO site_content(key,value) VALUES($1,'{}') ON CONFLICT(key) DO NOTHING`,[KTV_TICKETS]);
  const st=songTickets.prune(songTickets.normalize((await client.query('SELECT value FROM site_content WHERE key=$1 FOR UPDATE',[KTV_TICKETS])).rows[0]?.value));
  const out=await fn(st);
  if(out&&out.state)await client.query('UPDATE site_content SET value=$1,updated_at=now() WHERE key=$2',[JSON.stringify(out.state),KTV_TICKETS]);
  return out;
}
// 控台：哪幾桌有已購買、還沒發碼的點歌；還能用的兌換碼（剩幾首）
async function ticketBoard(){
  const st=songTickets.normalize(await contentValue(KTV_TICKETS));
  const rows=(await q(`SELECT id,table_no,status,items FROM table_sessions WHERE status='open' AND items @> '[{"cat":"SONG"}]'::jsonb`)).rows;
  const byId=new Map(rows.map(r=>[r.id,r]));
  const tables=rows.map(r=>({session_id:r.id,table:r.table_no,unissued:songTickets.unissued(r.items,st).length})).filter(x=>x.unissued>0).sort((a,b)=>String(a.table).localeCompare(String(b.table)));
  const now=Date.now();
  const tickets=st.tickets.map(t=>({...t,...songTickets.view(t,(byId.get(t.session_id)||{}).items,now)})).filter(t=>t.left>0).map(t=>({id:t.id,code:t.code,comp:t.comp,table:t.table,left:t.left,total:t.total,at:t.at,expires_at:t.expires_at})).reverse();
  return {tables,tickets};
}
app.get('/api/admin/orders/songs/tickets',auth,adminOnly,requireDb,wrap(async(req,res)=>{res.set('Cache-Control','no-store');res.json(await ticketBoard());}));
app.post('/api/admin/orders/songs/tickets',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  // body.comp＝招待（KK 11/6）：不用先購買、不記帳，{ comp:true, n, label }；否則 { session_id } 發這桌已購買的首數
  const comp=req.body?.comp===true,sid=String(req.body?.session_id||'');if(!comp&&!sid)return res.status(400).json({error:'請選擇桌次。'});
  const client=await pool.connect();
  try{await client.query('BEGIN');await client.query(`SELECT pg_advisory_xact_lock(hashtext('ktv'))`);
    const by=actorOf(req.auth)||'';
    const ss=comp?null:(await client.query('SELECT id,table_no,status,items FROM table_sessions WHERE id=$1 FOR UPDATE',[sid])).rows[0];
    const out=await withTickets(client,async st=>comp?songTickets.issueComp(st,{n:req.body.n,label:tableOrders.cleanText(req.body.label,8),by}):songTickets.issue(st,{session:ss,by}));
    await client.query('COMMIT');
    if(comp)console.log('[ktv] 招待兌換碼',out.ticket.lines.length,'首',out.ticket.table||'-',by);
    res.status(201).json({ticket:{id:out.ticket.id,code:out.ticket.code,comp:!!out.ticket.comp,table:out.ticket.table,left:out.ticket.lines.length,total:out.ticket.lines.length,at:out.ticket.at,expires_at:new Date(Date.parse(out.ticket.at)+songTickets.TTL).toISOString()},...await ticketBoard()});
  }catch(e){await client.query('ROLLBACK').catch(()=>{});return songErr(res,e);}finally{client.release();}
}));
// 客人端：d＝播放裝置 QR 的代號（只認目前的播放裝置），code＝兌換碼
async function ktvDevice(src){
  const settings=await songSettings();
  if(!songTickets.deviceMatches(String(src?.d||''),settings.player_device,SECRET))throw Object.assign(Error('這個播放裝置 QR 已失效，請掃電視畫面上最新的 QR。'),{status:403});
  if(!settings.enabled)throw Object.assign(Error('點歌目前沒有開放。'),{status:423});
  return settings;
}
/* 會員（App 已登入）點歌（KK 11/6 鼓勵客人用 App）：電視顯示會員名字；用這桌的兌換碼時把會員掛到這桌，POS 結帳自動帶入累點 */
async function ktvMember(req){const sub=req.auth&&req.auth.sub;if(!sub||req.auth.operator_staff_id)return null;
  const u=(await q('SELECT id,name FROM users WHERE id=$1',[sub])).rows[0];return u?{id:u.id,name:String(u.name||'').trim().slice(0,40)}:null;}
const ktvMe=m=>m?{me:{name:m.name}}:{};
async function ktvJoinTable(sessionId,m){
  if(!sessionId||!m)return false;
  const r=await q(`UPDATE table_sessions SET members=COALESCE(members,'[]'::jsonb)||$3::jsonb
    WHERE id=$1 AND status='open' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(members,'[]'::jsonb)) y WHERE y->>'id'=$2)`,[sessionId,m.id,JSON.stringify([{id:m.id,name:m.name,at:new Date().toISOString()}])]);
  return r.rowCount>0;
}
async function ktvTicket(src){
  const t=songTickets.findByCode(songTickets.normalize(await contentValue(KTV_TICKETS)),src?.code);
  if(!t)throw Object.assign(Error('兌換碼不正確或已過期，請向店員確認。'),{status:404});
  if(t.comp)return {t,ss:{id:null,table_no:t.table,status:'open',items:[]}};   // 招待碼不綁桌
  const ss=(await q('SELECT id,table_no,status,items FROM table_sessions WHERE id=$1',[t.session_id])).rows[0];
  if(!ss||ss.status!=='open')throw Object.assign(Error('這桌已結帳，兌換碼已失效。'),{status:410});
  return {t,ss};
}
app.get('/api/ktv/device',rateLimit({max:60}),optionalAuth,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{const settings=await ktvDevice(req.query);res.json({...songs.publicView(songs.normalizeState(await contentValue(KTV_KEYS.state)),settings,''),...ktvMe(await ktvMember(req))});}catch(e){return songErr(res,e);}
}));
app.get('/api/ktv/ticket',rateLimit({max:20}),optionalAuth,requireDb,wrap(async(req,res)=>{   // 兌換碼 6 位數：限流擋暴力猜碼
  res.set('Cache-Control','no-store');
  try{const settings=await ktvDevice(req.query);const {t,ss}=await ktvTicket(req.query);const m=await ktvMember(req);
    const joined=t.comp?false:await ktvJoinTable(ss.id,m);   // 會員輸入這桌的兌換碼＝這桌的客人：掛到這桌（已掛過不重寫）
    const state=songs.normalizeState(await contentValue(KTV_KEYS.state));
    res.json({...songTickets.view(t,ss.items),...songs.publicView(state,settings,ss.table_no),...ktvMe(m),joined,own:ktvOwn(state,t),live:ktvGuestLive(ktv.liveView(ktv.normalizeLive(await contentValue(KTV_KEYS.live))))});}catch(e){return songErr(res,e);}
}));
/* 客人遙控（KK 11/6）：掃播放裝置 QR＋兌換碼（效期內，點完歌也能用）。所有人：音量、靜音、音效；只有自己點的歌正在播：重唱、暫停／播放、切歌。
   升降調做不到：YouTube 內嵌播放器拿不到音訊，網頁無法變調。 */
const ktvOwn=(state,t)=>!!(state.now&&state.now.kind==='request'&&state.now.ticket&&state.now.ticket===t.id);
const ktvGuestLive=lv=>({online:lv.online,state:lv.state,vol:lv.vol??100,muted:!!lv.muted});
app.post('/api/ktv/remote',rateLimit({max:40}),requireDb,wrap(async(req,res)=>{
  const b=req.body||{},cmd=String(b.cmd||'');
  try{await ktvDevice(b);const {t}=await ktvTicket(b);
    const by='客人'+(t.table?'・'+t.table:'');
    if(cmd==='vol_up'||cmd==='vol_down'){
      const lv=ktv.liveView(ktv.normalizeLive(await contentValue(KTV_KEYS.live)));
      return res.json({live:ktvGuestLive(await ktvPushCmd('volume',Math.max(0,Math.min(100,(lv.vol??100)+(cmd==='vol_up'?10:-10))),by))});
    }
    if(cmd==='mute'||cmd==='unmute')return res.json({live:ktvGuestLive(await ktvPushCmd(cmd,null,by))});
    if(cmd==='sfx')return res.json({live:ktvGuestLive(await ktvPushCmd('sfx',String(b.arg||''),by))});
    if(!['restart','pause','play','skip'].includes(cmd))return res.status(400).json({error:'不支援的遙控指令。'});
    const state=songs.normalizeState(await contentValue(KTV_KEYS.state));
    if(!ktvOwn(state,t))return res.status(403).json({error:'只能控制你點的歌（正在播放時）。'});
    if(cmd!=='skip')return res.json({live:ktvGuestLive(await ktvPushCmd(cmd,null,by))});
    const out=await withSongs(async(client,{settings,state:st})=>{
      if(!ktvOwn(st,t))throw Object.assign(Error('只能控制你點的歌（正在播放時）。'),{status:403});
      const r=songs.advance(st,settings,{result:'skip',current:st.now.id});if(r.stale)return st;
      await saveSongState(client,r.state);return r.state;
    });
    res.json({skipped:true,...songs.publicView(out,await songSettings(),t.table),own:false});
  }catch(e){return songErr(res,e);}
}));
app.get('/api/ktv/search',rateLimit({max:30}),requireDb,wrap(async(req,res)=>{
  try{const settings=await ktvDevice(req.query);await ktvTicket(req.query);res.json({items:(await songSearch(req.query.q)).filter(v=>!v.duration||v.duration<=settings.max_minutes*60)});}catch(e){return songErr(res,e);}
}));
app.get('/api/ktv/discover',rateLimit({max:30}),requireDb,wrap(async(req,res)=>{
  try{const settings=await ktvDevice(req.query);await ktvTicket(req.query);res.set('Cache-Control','no-store');res.json(await songDiscover(settings.max_minutes*60));}catch(e){return songErr(res,e);}
}));
app.post('/api/ktv/pick',rateLimit({max:30}),optionalAuth,requireDb,wrap(async(req,res)=>{
  const b=req.body||{};
  try{const settings0=await ktvDevice(b);const {t:t0,ss:ss0}=await ktvTicket(b);const m=await ktvMember(req);
    if(m&&!t0.comp)await ktvJoinTable(ss0.id,m);
    const video=await songPlayable(b.video_id,settings0);
    const out=await withSongs(async(client,{settings,state})=>withTickets(client,async st=>{
      const t=st.tickets.find(x=>x.id===t0.id);if(!t)throw Object.assign(Error('兌換碼已失效，請向店員確認。'),{status:410});
      const ss=t.comp?{id:null,table_no:t.table,status:'open',items:[]}:(await client.query('SELECT id,table_no,status,items FROM table_sessions WHERE id=$1 FOR UPDATE',[t.session_id])).rows[0];
      if(!ss||ss.status!=='open')throw Object.assign(Error('這桌已結帳，兌換碼已失效。'),{status:410});
      const left=songTickets.remaining(t,ss.items);if(!left.length)throw Object.assign(Error(t.comp?'這組招待兌換碼的歌都點完了。':'這組兌換碼的歌都點完了。要再點請先在桌邊點餐頁購買。'),{status:409});
      const lineId=left[0],line=t.comp?{by:'招待',price:0}:ss.items.find(l=>l.line===lineId);
      // 招待碼：不綁桌、不記帳（session_id/line 為 null，播放失敗或移除也不用退款）
      const {state:next,entry}=songs.enqueue(state,video,{table:ss.table_no,by:(m&&tableOrders.cleanText(m.name,20))||tableOrders.cleanText(b.by,20)||line.by||'客人',source:'guest',session_id:ss.id,line:t.comp?null:lineId,price:line.price,maxPerTable:20});
      next.queue=next.queue.map(e=>e.id===entry.id?{...e,ticket:t.id}:e);   // 記下哪組兌換碼點的：客人遙控只能重唱／暫停／切自己的歌
      const items=t.comp?[]:ss.items.map(l=>l.line===lineId?songTickets.pickLine(l,entry):l);
      if(!t.comp)await client.query('UPDATE table_sessions SET items=$2,updated_at=now() WHERE id=$1',[ss.id,JSON.stringify(items)]);
      await saveSongState(client,next);
      await client.query(`INSERT INTO site_content(key,value) VALUES('song_stats','{}') ON CONFLICT(key) DO NOTHING`);
      const stats=songs.normalizeStats((await client.query(`SELECT value FROM site_content WHERE key='song_stats' FOR UPDATE`)).rows[0]?.value);
      await client.query(`UPDATE site_content SET value=$1,updated_at=now() WHERE key='song_stats'`,[JSON.stringify(songs.bumpStats(stats,video))]);
      const st2=songTickets.use(st,t.id,lineId),t2=st2.tickets.find(x=>x.id===t.id);
      return {state:st2,res:{entry,...songTickets.view(t2,items),...songs.publicView(next,settings,ss.table_no),...ktvMe(m),own:ktvOwn(next,t2)}};
    }));
    res.status(201).json({ok:true,request_id:out.res.entry.id,...out.res,entry:undefined});
  }catch(e){return songErr(res,e);}
}));
/* ---- KTV 遙控／播放裝置心跳／統計（lib/ktv.js，KK 11/6）：指令與心跳存 site_content ktv_live（多台 Cloud Run 共用） ---- */
async function withKtvLive(fn){
  const client=await pool.connect();
  try{await client.query('BEGIN');
    await client.query(`INSERT INTO site_content(key,value) VALUES($1,'{}') ON CONFLICT(key) DO NOTHING`,[KTV_KEYS.live]);
    const live=ktv.normalizeLive((await client.query('SELECT value FROM site_content WHERE key=$1 FOR UPDATE',[KTV_KEYS.live])).rows[0]?.value);
    const {live:next,out}=await fn(client,live);
    if(next)await client.query('UPDATE site_content SET value=$1,updated_at=now() WHERE key=$2',[JSON.stringify(next),KTV_KEYS.live]);
    await client.query('COMMIT');return out;
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
const ktvPushCmd=(cmd,arg,by)=>withKtvLive(async(_c,live)=>{const next=ktv.pushCmd(live,{cmd,arg},{by});return {live:next,out:ktv.liveView(next)};});
// 控台／遙控看播放裝置狀態（播放中／暫停、進度、音量、在線與否）
app.get('/api/admin/orders/songs/live',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');res.json(ktv.liveView(ktv.normalizeLive(await contentValue(KTV_KEYS.live))));
}));
// 遙控：播放、暫停、音量（0–100）、靜音、重唱、音效（applause／cheer／wow／laugh／drumroll）、停止音效；播放裝置下次心跳（約 1 秒）執行
app.post('/api/admin/orders/songs/remote',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  try{res.json(await ktvPushCmd(String(req.body?.cmd||''),req.body?.arg,actorOf(req.auth)||''));}catch(e){return songErr(res,e);}
}));
// 播放裝置心跳：只有被指定的播放裝置能回報；回尚未執行的遙控指令
app.post('/api/admin/orders/songs/beat',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const device=String(req.body?.device||'').slice(0,64),settings=await songSettings();
  if(!device||device!==settings.player_device)return res.status(409).json({error:'這台不是播放裝置。'});
  try{res.json(await withKtvLive(async(_c,live)=>{const next=ktv.beat(live,req.body||{});return {live:next,out:{cmds:ktv.pendingCmds(next,req.body?.ack),seq:next.seq}};}));}catch(e){return songErr(res,e);}
}));
// 統計：區間內已結帳的點歌品項（筆數、金額、每日、每桌、點播排行），from／to 營業日，預設近 7 天
app.get('/api/admin/orders/songs/stats',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  let r;try{r=tableOrders.analyticsRange(req.query);}catch(e){return res.status(e.status||400).json({error:e.message});}
  const rows=(await q(`SELECT id,table_no,items,status,paid_at FROM table_orders WHERE status<>'void' AND items @> '[{"cat":"SONG"}]'::jsonb AND paid_at>=$1 AND paid_at<$2`,[r.start,r.end])).rows;
  res.json({from:r.from,to:r.to,...ktv.songSales(rows),popular:songs.discoverLists(songs.normalizeStats(await contentValue('song_stats')),{limit:30}).popular});
}));
/* ---- 點歌 end ---- */

/* ---- 呼叫服務（lib/service-calls.js）：客人在桌邊點餐頁按「呼叫服務」選項目送出，不進購物車；POS 各台輪詢跳通知，店員按「處理」結案。
   狀態存 site_content.service_calls，不開新表。已離場（清桌）的桌，未處理呼叫在 POS 讀取時自動結案。 */
async function withServiceCalls(fn){
  const client=await pool.connect();
  try{await client.query('BEGIN');
    await client.query(`INSERT INTO site_content(key,value) VALUES('service_calls','{}') ON CONFLICT(key) DO NOTHING`);
    const raw=(await client.query(`SELECT value FROM site_content WHERE key='service_calls' FOR UPDATE`)).rows[0]?.value;
    const {state,out}=await fn(client,serviceCalls.normalize(raw));
    await client.query(`UPDATE site_content SET value=$1,updated_at=now() WHERE key='service_calls'`,[JSON.stringify(state)]);
    await client.query('COMMIT');return out;
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
/* 品牌獨立（KK 11/5）：一桌屬於哪個品牌＝品項的店別，沒品項看開桌時間（posRegister.sessionVenues） */
const posScope=req=>tableOrders.visibleVenues(req.auth.brands,String(req.query?.venue||req.body?.venue||'').toUpperCase());
async function sessionVenueMap(ids){
  const rows=ids.length?(await q('SELECT id,venue,items,created_at FROM table_sessions WHERE id=ANY($1::text[])',[[...new Set(ids)]])).rows:[];
  return new Map(rows.map(r=>[r.id,posRegister.sessionVenues(r)]));
}
const inScope=(venues,vs)=>!venues||(vs||[]).some(v=>venues.includes(v));
const serviceErr=(res,e)=>{if(e&&e.status)return res.status(e.status).json({error:e.message,wait:e.wait});throw e;};
// 客人端：看這桌的呼叫狀態／送出呼叫（掃單次 QR 帶 s、k）
app.get('/api/service-calls',requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{const s=await songGuestSession(req.query);res.json(serviceCalls.publicView(serviceCalls.normalize(await contentValue('service_calls')),s.id));}catch(e){return serviceErr(res,e);}
}));
app.post('/api/service-calls',rateLimit({max:10}),requireDb,wrap(async(req,res)=>{
  const b=req.body||{};
  try{const s=await songGuestSession(b);
    const call=await withServiceCalls(async(_c,st)=>{const r=serviceCalls.create(st,{id:uid('sc_'),session_id:s.id,table:s.table_no,kind:String(b.kind||''),note:b.note,by:b.name});return {state:r.state,out:r.call};});
    res.status(201).json({ok:true,call:{id:call.id,kind:call.kind,at:call.at}});
  }catch(e){return serviceErr(res,e);}
}));
// POS：未處理的呼叫（含最近處理的，供「剛剛誰處理」），每 5 秒輪詢
app.get('/api/admin/orders/service-calls',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  let st=serviceCalls.normalize(await contentValue('service_calls'));
  const open=serviceCalls.pending(st);
  if(open.length){
    const live=new Set((await q(`SELECT id FROM table_sessions WHERE id=ANY($1::text[]) AND status='open'`,[[...new Set(open.map(c=>c.session_id))]])).rows.map(r=>r.id));
    const gone=[...new Set(open.filter(c=>!live.has(c.session_id)).map(c=>c.session_id))];
    if(gone.length)st=await withServiceCalls(async(_c,s0)=>{let s1=s0;for(const id of gone)s1=serviceCalls.closeSession(s1,id).state;return {state:s1,out:s1};});
  }
  const venues=posScope(req),list=serviceCalls.pending(st),vm=venues?await sessionVenueMap(list.map(c=>c.session_id)):null;
  res.json({pending:venues?list.filter(c=>inScope(venues,vm.get(c.session_id))):list,kinds:serviceCalls.KINDS});
}));
app.post('/api/admin/orders/service-calls/:id/done',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const venues=posScope(req);
  if(venues){const c=serviceCalls.normalize(await contentValue('service_calls')).calls.find(x=>x.id===String(req.params.id));
    if(!c||!inScope(venues,(await sessionVenueMap([c.session_id])).get(c.session_id)))return res.status(404).json({error:'找不到這筆呼叫。'});}
  try{const call=await withServiceCalls(async(_c,st)=>{const r=serviceCalls.resolve(st,String(req.params.id),actorOf(req.auth)||'');return {state:r.state,out:r.call};});
    res.json({ok:true,call});
  }catch(e){return serviceErr(res,e);}
}));
/* ---- 呼叫服務 end ---- */

/* ---- 意見回饋（lib/order-feedback.js）：客人在桌邊點餐頁送出，不響鈴、不進帳；POS「設定 → 回饋」查看。不限筆數（KK 2026-11-05）。 */
app.post('/api/order-feedback',rateLimit({max:5}),requireDb,wrap(async(req,res)=>{
  const b=req.body||{};
  try{const s=await songGuestSession(b);const f=orderFeedback.validate(b);
    const id=uid('fb_');
    await q('INSERT INTO order_feedback(id,session_id,table_no,kind,rating,text,name,lang) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,s.id,s.table_no,f.kind,f.rating,f.text,f.name,f.lang]);
    res.status(201).json({ok:true,id});
  }catch(e){if(e&&e.status)return res.status(e.status).json({error:e.message});throw e;}
}));
app.post('/api/me/feedback',auth,requireDb,rateLimit({max:5,windowMs:3600000}),wrap(async(req,res)=>{
  if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});
  try{
    const f=orderFeedback.validate(req.body||{});
    const user=(await q('SELECT name FROM users WHERE id=$1',[req.auth.sub])).rows[0];
    await q('INSERT INTO member_feedback(id,user_id,name,kind,rating,text,lang) VALUES($1,$2,$3,$4,$5,$6,$7)',[uid('mfb_'),req.auth.sub,String(user?.name||''),f.kind,f.rating,f.text,f.lang]);
    res.status(201).json({ok:true});
  }catch(e){if(e&&e.status)return res.status(e.status).json({error:e.message});throw e;}
}));
app.get('/api/admin/orders/feedback',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):null;const from=day(req.query.from),to=day(req.query.to);
  const venues=posScope(req);
  /* 品牌 POS（KK 11/5）：只看在自己品牌桌次留的回饋；會員 App 的回饋不屬於任何品牌，只在不分品牌時列出 */
  const rows=(await q(`SELECT f.id,'桌邊點餐' AS source,f.table_no,f.kind,f.rating,f.text,f.name,f.lang,f.created_at,f.session_id FROM order_feedback f
    WHERE ($1::date IS NULL OR f.created_at>=($1::date::timestamp AT TIME ZONE 'Asia/Taipei')) AND ($2::date IS NULL OR f.created_at<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Taipei'))
    UNION ALL
    SELECT f.id,'會員 App' AS source,'' AS table_no,f.kind,f.rating,f.text,f.name,f.lang,f.created_at,NULL AS session_id FROM member_feedback f
    WHERE NOT $3::boolean AND ($1::date IS NULL OR f.created_at>=($1::date::timestamp AT TIME ZONE 'Asia/Taipei')) AND ($2::date IS NULL OR f.created_at<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Taipei'))
    ORDER BY created_at DESC LIMIT 500`,[from,to,!!venues])).rows;
  const vm=venues?await sessionVenueMap(rows.map(r=>r.session_id).filter(Boolean)):null;
  const list=rows.filter(r=>!venues||inScope(venues,vm.get(r.session_id))).map(({session_id,...r})=>r);
  const rated=list.filter(r=>r.rating);
  res.json({feedback:list,kinds:orderFeedback.KINDS,count:list.length,avg_rating:rated.length?Math.round(rated.reduce((a,r)=>a+r.rating,0)/rated.length*10)/10:null});
}));
/* ---- 意見回饋 end ---- */

/* ---- 大家來找碴（lib/bug-reports.js）：會員在 App 拍照／選照片＋位置＋說明送出（multipart，照片 0–4 張、每張 8MB 內），
   POS「設定 → 找碴」審核：認可一件＝會員點數 +1，另有不認可／重複。照片走 igPublisher.uploadAsset（正式站＝GCS），失敗才落本機 uploads/bugs。 */
const UPLOAD_BUG_DIR=path.join(__dirname,'uploads','bugs');fs.mkdirSync(UPLOAD_BUG_DIR,{recursive:true});
const bugUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:bugReports.MAX_PHOTO_BYTES,files:bugReports.MAX_PHOTOS,fields:8,parts:bugReports.MAX_PHOTOS+8}});
const bugView=r=>({id:r.id,kind:r.kind,location:r.location,text:r.text,photos:r.photos||[],status:r.status,review_note:r.review_note,created_at:r.created_at,reviewed_at:r.reviewed_at});
app.get('/api/me/bug-reports',auth,requireDb,wrap(async(req,res)=>{
  if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});
  res.set('Cache-Control','no-store');
  const rows=(await q('SELECT * FROM bug_reports WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100',[req.auth.sub])).rows;
  res.json({reports:rows.map(bugView),points:rows.filter(r=>r.status==='accepted').length,pending:rows.filter(r=>r.status==='pending').length,kinds:bugReports.KINDS});
}));
app.post('/api/me/bug-reports',rateLimit({max:20}),auth,requireDb,(req,res,next)=>{
  if(!req.auth.sub)return res.status(403).json({error:'請以會員身分登入。'});
  bugUpload.array('photos',bugReports.MAX_PHOTOS)(req,res,async err=>{
    if(err)return res.status(400).json({error:err.code==='LIMIT_FILE_SIZE'?'每張照片上限 8 MB。':err.code==='LIMIT_FILE_COUNT'?`照片最多 ${bugReports.MAX_PHOTOS} 張。`:'上傳失敗，請重新選擇照片。'});
    try{
      const files=req.files||[];
      let f;try{f=bugReports.validate(req.body||{},files.length);}catch(e){return res.status(e.status||400).json({error:e.message});}
      const types=files.map(x=>sniffImageType(x.buffer));
      if(types.some(t=>!t))return res.status(400).json({error:'只接受 JPEG、PNG 或 WebP 照片。'});
      const n=(await q(`SELECT count(*)::int n FROM bug_reports WHERE user_id=$1 AND created_at>now()-interval '1 day'`,[req.auth.sub])).rows[0].n;
      if(n>=bugReports.MAX_PER_DAY)return res.status(429).json({error:'今天回報的數量已達上限，謝謝你。'});
      const id=uid('bug_'),photos=[];
      for(let i=0;i<files.length;i++){
        const ext={'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp'}[types[i]];
        const filename='bug-'+id.slice(4)+'-'+i+'-'+crypto.randomBytes(4).toString('hex')+ext;
        let url=await igPublisher.uploadAsset(files[i].buffer,filename,types[i]).catch(e=>{console.error('[bug-upload]',e.message);return null;});
        if(!url){await fs.promises.writeFile(path.join(UPLOAD_BUG_DIR,filename),files[i].buffer,{flag:'wx'});url='/uploads/bugs/'+filename;}
        photos.push(url);
      }
      const user=(await q('SELECT name FROM users WHERE id=$1',[req.auth.sub])).rows[0]||{};
      await q('INSERT INTO bug_reports(id,user_id,user_name,kind,location,text,photos,lang) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,req.auth.sub,String(user.name||'').slice(0,80),f.kind,f.location,f.text,JSON.stringify(photos),f.lang]);
      res.status(201).json({ok:true,id,photos});
    }catch(e){next(e);}
  });
});
app.get('/api/admin/bug-reports',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''))?String(v):null;const from=day(req.query.from),to=day(req.query.to);
  const rows=(await q(`SELECT * FROM bug_reports
    WHERE ($1::date IS NULL OR created_at>=($1::date::timestamp AT TIME ZONE 'Asia/Taipei')) AND ($2::date IS NULL OR created_at<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Taipei'))
    ORDER BY created_at DESC LIMIT 500`,[from,to])).rows;
  const counts={};for(const r of rows)counts[r.status]=(counts[r.status]||0)+1;
  res.json({reports:rows.map(r=>({...bugView(r),user_id:r.user_id,user_name:r.user_name,reviewed_by:r.reviewed_by})),kinds:bugReports.KINDS,statuses:bugReports.STATUS,counts,count:rows.length,leaderboard:bugReports.leaderboard(rows)});
}));
app.post('/api/admin/bug-reports/:id/review',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  let status;try{status=bugReports.reviewStatus(req.body?.status);}catch(e){return res.status(400).json({error:e.message});}
  const note=String(req.body?.note||'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,200);
  const by=String(actorOf(req.auth)||'').slice(0,120);
  // 認可＝會員點數帳本 +1（yan.applyBugPoint）；從認可改成其他狀態就沖回。狀態與點數同一個交易。
  const client=await pool.connect();let r,points,balance=null;
  try{
    await client.query('BEGIN');
    r=(await client.query(`UPDATE bug_reports SET status=$2,review_note=$3,reviewed_by=$4,reviewed_at=CASE WHEN $2='pending' THEN NULL ELSE now() END WHERE id=$1 RETURNING *`,[String(req.params.id),status,note,status==='pending'?'':by])).rows[0];
    if(!r){await client.query('ROLLBACK');return res.status(404).json({error:'找不到這筆回報。'});}
    if((await client.query('SELECT 1 FROM users WHERE id=$1',[r.user_id])).rows[0]){
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))',[r.user_id]);
      const before=await yanRowsFor(client,r.user_id);
      const y=yan.applyBugPoint(before,{userId:r.user_id,reportId:r.id,accepted:status==='accepted',location:r.location,actor:by});
      await persistYanDiff(client,before,y.rows);balance=yan.balance(y.rows);
    }
    points=(await client.query(`SELECT count(*)::int n FROM bug_reports WHERE user_id=$1 AND status='accepted'`,[r.user_id])).rows[0].n;
    await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
  finally{client.release();}
  res.json({ok:true,report:{...bugView(r),user_id:r.user_id,user_name:r.user_name,reviewed_by:r.reviewed_by},user_points:points,balance});
}));
/* ---- 大家來找碴 end ---- */

/* ---- 打賞（lib/tips.js）：客人掃桌邊 QR 自填金額＋選音效送出 → POS 跳「待確認」→ 店員確認才掛這桌帳（結帳一起收）、播放裝置播音效。
   代收轉付：不計營收、不開發票、不算服務費／低消／折扣／會員點數。
   店家代收後支付給表演者：「設定 → 打賞」看期間已收／已支付／未付餘額並登記支付（現金同時記錢櫃支出）。
   不開新表：site_content 的 tip_settings／tip_events／tip_payouts。 */
/* 打賞設定各品牌一份（KK 11/5）：tip_settings:<VENUE>，沒設過沿用舊的共用 tip_settings */
async function tipSettings(v){return tips.normalizeSettings((v&&await contentValue('tip_settings:'+v))||await contentValue('tip_settings'));}
async function withTipKey(key,client,fn){
  await client.query(`INSERT INTO site_content(key,value) VALUES($1,'{}') ON CONFLICT(key) DO NOTHING`,[key]);
  const raw=(await client.query('SELECT value FROM site_content WHERE key=$1 FOR UPDATE',[key])).rows[0]?.value;
  const {state,out}=await fn(raw);
  await client.query('UPDATE site_content SET value=$2,updated_at=now() WHERE key=$1',[key,JSON.stringify(state)]);return out;
}
async function tipTx(fn){
  const client=await pool.connect();
  try{await client.query('BEGIN');const out=await fn(client);await client.query('COMMIT');return out;}
  catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
}
const tipErr=(res,e)=>{if(e&&e.status)return res.status(e.status).json({error:e.message});throw e;};
app.get('/api/tips',requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  try{const s=await songGuestSession(req.query);res.json({...tips.publicView(await tipSettings(guestSongVenue())),requests:tips.guestRequests(tips.normalizeEvents(await contentValue('tip_events')),s.id)});}catch(e){return tipErr(res,e);}
}));
// 客人送出打賞：先建一筆待確認的請求（還沒掛帳、不播音效），店員在 POS 按「確認」才生效
app.post('/api/tips',rateLimit({max:20}),requireDb,wrap(async(req,res)=>{
  const b=req.body||{};
  if(!/^[a-z0-9]{8,32}$/.test(String(b.guest||'')))return res.status(400).json({error:'缺少來賓識別。'});
  try{const s=await songGuestSession(b);await assertNotPaused();
    const venue=tableOrders.MenuLib.guestVenue();if(!venue)return res.status(423).json({error:'目前非營業時段，暫不開放打賞。'});
    const settings=await tipSettings(venue);if(!settings.enabled)return res.status(423).json({error:'打賞目前沒有開放。'});
    const t=tips.parseTip(b,settings),by=tableOrders.cleanText(b.by,20)||'客人';
    const r=await tipTx(client=>withTipKey('tip_events',client,async raw=>{const o=tips.createRequest(tips.normalizeEvents(raw),{session_id:s.id,table:s.table_no,guest:b.guest,by,amount:t.amount,sfx:t.sfx,performer:settings.performer,venue});return {state:o.state,out:o.request};}));
    res.status(201).json({ok:true,id:r.id,status:r.status,amount:r.amount,sfx:r.sfx,performer:r.performer});
  }catch(e){return tipErr(res,e);}
}));
// POS：待確認＋最近 12 小時已確認的打賞（每 5 秒輪詢）；已清桌的待確認自動結案
app.get('/api/admin/orders/tips/events',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  let st=tips.normalizeEvents(await contentValue('tip_events'));const open=tips.pendingRequests(st);
  if(open.length){
    const live=new Set((await q(`SELECT id FROM table_sessions WHERE id=ANY($1::text[]) AND status='open'`,[[...new Set(open.map(e=>e.session_id))]])).rows.map(r=>r.id));
    if(open.some(e=>!live.has(e.session_id)))st=await tipTx(client=>withTipKey('tip_events',client,async raw=>{const o=tips.closeSessions(tips.normalizeEvents(raw),live);return {state:o.state,out:o.state};}));
  }
  const tv=posScope(req),mine=e=>!tv||tv.includes(e.venue||'BAR');   /* 品牌 POS 只看自己品牌的打賞（KK 11/5） */
  res.json({pending:tips.pendingRequests(st).filter(mine),events:st.events.filter(e=>e.status==='confirmed'&&mine(e))});
}));
// POS 確認：掛上這桌帳單（之後播音效）；不收：結案。同一筆重複按回原狀態
const tipDecideRoute=ok=>wrap(async(req,res)=>{
  const who=actorOf(req.auth)||'';
  try{const out=await tipTx(async client=>withTipKey('tip_events',client,async raw=>{
      const st=tips.normalizeEvents(raw),cur=st.events.find(e=>e.id===String(req.params.id)),tv=posScope(req);
      if(cur&&tv&&!tv.includes(cur.venue||'BAR'))throw Object.assign(Error('找不到這筆打賞（可能已過期）。'),{status:404});
      if(ok&&cur&&cur.status==='pending'){
        const ss=(await client.query('SELECT id,items,status FROM table_sessions WHERE id=$1 FOR UPDATE',[cur.session_id])).rows[0];
        if(!ss||ss.status!=='open')throw Object.assign(Error('這桌已結束（已清桌），不能再掛打賞。'),{status:409});
        const line=tips.tipLine({amount:cur.amount,sfx:cur.sfx,performer:cur.performer,venue:cur.venue,guest:cur.guest,by:cur.by,id:cur.id});
        await client.query('UPDATE table_sessions SET items=$2,updated_at=now() WHERE id=$1',[ss.id,JSON.stringify(ss.items.concat([line]))]);
      }
      const d=tips.decide(st,String(req.params.id),ok,who);return {state:d.state,out:d.request};
    }));
    /* 打賞確認後由 KTV 播放裝置播音效（KK 11/6：點歌已移出 POS，播放裝置在 ktv.emoji.tw） */
    if(ok&&out&&out.status==='confirmed'&&out.sfx&&ktv.SFX.includes(out.sfx))ktvPushCmd('sfx',out.sfx,'打賞').catch(e=>console.warn('[ktv] 打賞音效',e.message));
    res.json({ok:true,request:out});
  }catch(e){return tipErr(res,e);}
});
app.post('/api/admin/orders/tips/:id/confirm',auth,adminOnly,requireDb,tipDecideRoute(true));
app.post('/api/admin/orders/tips/:id/reject',auth,adminOnly,requireDb,tipDecideRoute(false));
// POS：設定＋統計（from／to 營業日，預設近 7 天）
app.get('/api/admin/orders/tips',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  const tv0=posScope(req);
  let r;try{r=tableOrders.analyticsRange(req.query,Date.now(),req.query.to===undefined?await currentLedgerDay(tv0):null);}catch(e){return res.status(e.status||400).json({error:e.message});}
  const tw=ledgerWindow(r.from,r.to),tregs=await ledgerRegisters(tw.padFrom,tw.padTo);r.start=tw.padFrom;r.end=tw.padTo;   /* 期間依開帳日（KK 12/19） */
  const sql=`SELECT id,table_no,items,status,paid_at FROM table_orders WHERE status<>'void' AND items @> '[{"cat":"TIP"}]'::jsonb`;
  /* 品牌 POS（KK 11/5）：統計只算自己品牌的打賞行（line.venue）、支付只算自己品牌登記的（payout.venue，舊資料沒記＝三點水） */
  const tv=posScope(req),lineOk=l=>!tv||!tips.isTip(l)||tv.includes(l.venue||'BAR'),own=o=>({...o,items:(o.items||[]).filter(lineOk)});
  const orders=(await q(sql+' AND paid_at>=$1 AND paid_at<$2',[r.start,r.end])).rows.map(own);
  const all=(await q(sql)).rows.map(own);
  const payouts=tips.normalizePayouts(await contentValue('tip_payouts')).payouts.filter(x=>!tv||tv.includes(x.venue||'BAR'));
  const pending=(await q(`SELECT table_no,items FROM table_sessions WHERE status='open' AND items @> '[{"cat":"TIP"}]'::jsonb`)).rows
    .reduce((a,s)=>a+s.items.filter(l=>tips.isTip(l)&&lineOk(l)&&!l.order_id&&!l.cancelled).reduce((x,l)=>x+(Number(l.price)||0)*(Number(l.qty)||1),0),0);
  res.json({settings:await tipSettings(tv&&tv.length===1?tv[0]:''),sounds:tips.SOUNDS,pay_methods:tips.PAY_METHODS,pending_unpaid_bills:pending,
    ...tips.summarize({orders,payouts,allOrders:all,allPayouts:payouts,businessDay:at=>posRegister.ledgerDay(at,tregs,tv0),from:r.from,to:r.to})});
}));
app.post('/api/admin/orders/tips/settings',auth,adminOnly,requireDb,wrap(async(req,res)=>{
  const tv=pinVenue(req,req.body?.venue||req.query.venue),key=tv?'tip_settings:'+tv:'tip_settings',base=tv?await tipSettings(tv):null;   /* 各品牌一份（KK 11/5） */
  try{const out=await tipTx(client=>withTipKey(key,client,async raw=>{const next=tips.patchSettings(tips.normalizeSettings(raw&&raw!=='{}'?raw:(base||raw)),req.body);return {state:next,out:next};}));
    res.json({ok:true,settings:out});
  }catch(e){return tipErr(res,e);}
}));
// 支付給表演者：要店長識別碼；現金從錢櫃付 → 同時在開著的帳本記一筆臨時支出（沒開帳就擋）
app.post('/api/admin/orders/tips/payouts',rateLimit({max:20}),auth,adminOnly,requireDb,superOrManagerPin,wrap(async(req,res)=>{
  let p;try{p=tips.parsePayout(req.body);}catch(e){return tipErr(res,e);}
  const by=(req.managerPin&&req.managerPin.name)||actorOf(req.auth)||'';
  try{const out=await tipTx(async client=>{
      let cash_move=null;
      if(p.method==='cash'){
        const reg=(await client.query("SELECT id,venue FROM pos_registers WHERE closed_at IS NULL AND day>=$2 AND ($1='' OR venue=$1) ORDER BY opened_at DESC LIMIT 1 FOR UPDATE",[pinVenue(req,req.body?.venue||req.query.venue),liveFloor()])).rows[0];   /* 品牌各自的抽屜（KK 11/4） */
        if(!reg)throw Object.assign(Error('現在沒有開著的帳本，現金支付要先開帳（或改選轉帳／其他）。'),{status:409});
        cash_move=uid('cm_');
        await client.query('INSERT INTO pos_cash_moves(id,register_id,type,amount,reason,staff) VALUES($1,$2,$3,$4,$5,$6)',[cash_move,reg.id,'out',p.amount,('支付打賞給 '+p.performer+(p.note?'（'+p.note+'）':'')).slice(0,80),by]);
      }
      const row={id:uid('tpo_'),...p,venue:pinVenue(req,req.body?.venue||req.query.venue)||undefined,by,cash_move,at:new Date().toISOString()};
      await withTipKey('tip_payouts',client,async raw=>{const st=tips.normalizePayouts(raw);return {state:{payouts:st.payouts.concat([row])},out:null};});
      return row;
    });
    res.status(201).json({ok:true,payout:out});
  }catch(e){return tipErr(res,e);}
}));
/* ---- 打賞 end ---- */
// 後台 SPA：一般路徑路由（/admin/members、/admin/social/edit/:id…）皆回同一頁，前端依 pathname 切換分頁；
// 舊 /admin.html 轉 301 至 /admin（瀏覽器保留 #hash，前端再轉為路徑）
const ADMIN_PAGE = path.join(PUB, 'admin.html');
app.get('/admin.html', (_req, res) => res.redirect(301, '/admin'));
// 後台只在後台服務／admin 子網域提供；官網服務（www、app、pos 等）上的 /admin 一律轉 ADMIN_BASE，本機開發（http）同源提供
app.get(['/admin', '/admin/*'], (req, res) => {
  if (!ADMIN_MODE && !isAdminHost(req) && /(^|\.)emoji\.tw$/i.test(String(req.hostname || ''))) return res.redirect(302, ADMIN_BASE + req.originalUrl);
  res.set('X-Robots-Tag', 'noindex'); res.sendFile(ADMIN_PAGE);
});
// 平板 POS（純瀏覽器，Star webPRNT Browser）：/pos、/pos/orders、/pos/soldout、/pos/inventory、/pos/reservations、/pos/history、/pos/sales、/pos/products、/pos/customers、/pos/clock、/pos/shifts 皆回同一頁（pos.emoji.tw 與 www 都可用，API 同網域）
const POS_PAGE = path.join(PUB, 'pos.html');
app.get(['/pos', '/pos/*', '/pos.html'], (_req, res) => res.redirect(302, 'https://' + POS_HOSTS[0] + '/'));   // POS 只在 pos.emoji.tw（首頁選品牌），其他網域不提供
// 部署版本號：CI 在 build 前寫入 VERSION（日期＋當日流水號，如 20261018-03）；本機開發顯示 dev
const APP_VERSION = (() => { try { return fs.readFileSync(path.join(__dirname, 'VERSION'), 'utf8').trim() || 'dev'; } catch (_) { return 'dev'; } })();
// 靜態資源版本號（快取破壞）：CI 在 build 前把當次 commit 短 hash 寫入 COMMIT；沒有時（本機、CLI 直傳）用啟動時間，每次重啟仍會換網址
const ASSET_VERSION = (() => { try { const v = fs.readFileSync(path.join(__dirname, 'COMMIT'), 'utf8').trim(); if (/^[0-9a-f]{7,40}$/i.test(v)) return v.slice(0, 12).toLowerCase(); } catch (_) {} return 'dev' + Date.now().toString(36); })();
// pos.html 裡所有本地 JS/CSS（src／href 以單一 / 開頭；外部 https:// 與 // 不動）補上 ?v=<commit>：
// pos.html 本身 no-cache，每次都拿到最新版本號，裝置不會再拿新 html 配快取 10 分鐘的舊 pos-ops.js（KK 10/18 POS 卡載入中）
const versionAssetUrls = (html, v) => html.replace(/(<(?:script|link)\b[^>]*?\s(?:src|href)=)(["'])(\/(?!\/)[^"'?#]+\.(?:m?js|css))(\?[^"'#]*)?\2/gi,
  (_m, pre, q, url, qs) => pre + q + url + (qs ? qs + '&' : '?') + 'v=' + encodeURIComponent(v) + q);
let POS_HTML_CACHE = null;
app.get('/api/version', (_req, res) => res.set('Cache-Control', 'no-store').json({ version: APP_VERSION, commit: ASSET_VERSION }));
// POS 店別網址 pos.emoji.tw/atcafe、/3am 在上方 POS 子網域中介層提供（官網 www 的 /3am 是三點水品牌頁，不可蓋掉）
const KTV_PAGE = path.join(PUB, 'ktv.html');
let KTV_HTML_CACHE = null;
function sendKtvPage(res) {
  res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-cache', 'Content-Type': 'text/html; charset=utf-8' });
  if (!KTV_HTML_CACHE) KTV_HTML_CACHE = fs.readFileSync(KTV_PAGE, 'utf8').replace(/<!--KTV_VERSION-->/g, APP_VERSION);
  res.send(KTV_HTML_CACHE);
}
function sendPosPage(res) {
  res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-cache', 'Content-Type': 'text/html; charset=utf-8' });
  if (!POS_HTML_CACHE) POS_HTML_CACHE = versionAssetUrls(fs.readFileSync(POS_PAGE, 'utf8'), ASSET_VERSION).replace('<!--POS_VERSION_FULL-->', APP_VERSION).replace('<!--POS_VERSION-->', APP_VERSION.replace(/^\d{4}(?=\d{4}-)/, ''));
  res.send(POS_HTML_CACHE);
}
// 舊的官網會員頁（/member 三語）已全部移到會員 App：保留轉址給舊連結、通知信與書籤（查詢字串原樣帶過去）
app.get(['/member', '/member.html', '/en/member', '/en/member.html', '/ja/member', '/ja/member.html', '/login', '/signin', '/en/login', '/en/signin', '/ja/login', '/ja/signin'], (req, res) => {
  let qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  // 官網「會員登入」：/en、/ja 路徑帶語系過去（App 首頁會先引導加到主畫面）
  const lang = /^\/(en|ja)\//.exec(req.path)?.[1];
  if (lang && !/[?&]lang=/.test(qs)) qs = (qs ? qs + '&' : '?') + 'lang=' + lang;
  res.set('X-Robots-Tag', 'noindex');
  res.redirect(302, APP_BASE + '/' + qs);
});
// 桌邊點餐收進會員 App：開桌 QR 印 app.emoji.tw/order；舊的 www.emoji.tw/order 連結（已印的 QR、推播）帶查詢字串轉過去
app.get(['/order', '/order/'], (req, res, next) => {
  if (isAppHost(req) || !APP_BASE.startsWith('https://') || String(req.hostname || '').toLowerCase() !== SITE_HOST) return next();
  res.set('X-Robots-Tag', 'noindex'); res.redirect(302, APP_BASE + req.originalUrl);
});
// 會員 PWA（手機）：/m 回同一頁；scope 只到 /m，不影響官網其他頁
app.get(['/m', '/m/*'], (_req, res) => { res.set({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-cache' }); res.sendFile(path.join(PUB, 'm.html')); });
app.get('/m.webmanifest', (req, res) => {
  res.type('application/manifest+json');
  if (!isAppHost(req)) return res.sendFile(path.join(PUB, 'm.webmanifest'));
  // app.emoji.tw：App 本身在根路徑，scope 涵蓋整個子網域
  const m = JSON.parse(fs.readFileSync(path.join(PUB, 'm.webmanifest'), 'utf8'));
  res.json({ ...m, id: '/', start_url: '/', scope: '/' });
});
app.get('/m-sw.js', (_req, res) => { res.set({ 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': isAppHost(_req) ? '/' : '/m' }); res.sendFile(path.join(PUB, 'm-sw.js')); });
// 含 <!--SITE_HEADER--> 的 HTML（member、menu、語系首頁…）在 static 前組裝
app.use(layoutMiddleware(PUB));
app.use('/fellow', express.static(path.join(PUB, 'fellow'), { extensions: ['html'] }));
// 空間介紹圖片上傳檔（管理後台上傳，需先於 static 掛載）
// 媒體代理：物件儲存不公開，社群素材／貼文圖／活動圖皆由同網域 /ig-media/<key> 讀出（DB 網址即此形式）
const imgAccel = require('./lib/img-accel');
app.get('/ig-media/*', wrap(async (req, res) => {
  const key = String(req.params[0] || '');
  if (!/^(assets|posts)\/[A-Za-z0-9._-]{1,200}$/.test(key)) return res.status(404).json({ error: '找不到檔案。' });
  const obj = await igPublisher.getAsset(key);
  if (!obj) return res.status(404).json({ error: '找不到檔案。' });
  // 型別只信副檔名白名單，不信物件自帶的 Content-Type（同網域 XSS 防線）；其餘一律當附件下載
  const IMG = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4' };   // mp4：門市 Reels 由 IG 抓影片（KK 11/19）
  const ext = key.slice(key.lastIndexOf('.') + 1).toLowerCase(), type = IMG[ext] || (ext === 'pdf' ? 'application/pdf' : 'application/octet-stream');
  const headers = { 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" };
  const accel = imgAccel.params(req.query, ext);
  if (accel) {
    let buf;
    try { buf = await imgAccel.readStream(obj.body); }
    catch { return res.status(404).json({ error: '找不到檔案。' }); }
    try {
      const out = await imgAccel.convert(buf, { key, w: accel.w });
      res.set({ ...headers, 'Content-Type': 'image/webp', 'Content-Length': String(out.length) });
      return res.end(out);
    } catch (e) {
      console.error('[img-accel]', e.message);
      res.set({ ...headers, 'Content-Type': type, 'Content-Length': String(buf.length) });
      return res.end(buf);
    }
  }
  res.set({ ...headers, 'Content-Type': type, ...(obj.contentLength ? { 'Content-Length': String(obj.contentLength) } : {}) });
  if (!IMG[ext]) res.set('Content-Disposition', 'attachment');
  obj.body.on('error', () => res.destroy()).pipe(res);
}));
// MEDIA_DIR 放在 uploads 掛載底下時，不讓 /uploads 靜態服務繞過 /ig-media 的型別白名單
app.use('/uploads/ig-media', (_req, res) => res.status(404).json({ error: '找不到檔案。' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  setHeaders: (res,file) => {res.set('X-Content-Type-Options', 'nosniff');if(file.endsWith('.pdf'))res.set({'Content-Disposition':'attachment','Content-Security-Policy':"sandbox; default-src 'none'"});},   // 上傳目錄防內容嗅探
}));
// 靜態官網（無標記 HTML／資產）：圖片／字型／vendor 可快取一天，css／js 十分鐘（保留 ETag 供再驗證）
app.use(express.static(PUB, { extensions: ['html'], setHeaders: (res, file) => {
  if (/\.(?:png|jpe?g|webp|gif|svg|ico|avif|woff2?|ttf|otf|mp3|mp4|webm|pdf)$/i.test(file) || file.includes(`${path.sep}vendor${path.sep}`)) res.set('Cache-Control', 'public, max-age=86400');
  // 帶 ?v= 但不是本次部署版本（新舊 instance 切換期間互拿到對方網址）時不快取，避免把舊內容記在新版網址下
  else if (/\.(?:css|js|mjs)$/i.test(file)) res.set('Cache-Control', res.req?.query?.v && res.req.query.v !== ASSET_VERSION ? 'no-store' : 'public, max-age=600');
} }));
// JSON/parser/路由錯誤不可回傳 Express 預設的 stack trace 或伺服器路徑。
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('[request error]', err.message);
  res.status(status).json({ error: status === 413 ? '請求內容過大。' : status < 500 ? '請求格式不正確。' : '伺服器處理失敗。' });
});

/* ---------- 啟動 ---------- */
async function deliverEventWebhookOnce(){
 const client=await pool.connect();let delivery;
 try{await client.query('BEGIN');
  delivery=(await client.query(`SELECT d.*,h.url,h.secret FROM event_webhook_deliveries d JOIN event_webhooks h ON h.id=d.webhook_id
    WHERE h.state='active' AND ((d.state IN ('queued','retry') AND d.next_attempt_at<=now()) OR (d.state='processing' AND d.updated_at<now()-interval '10 minutes'))
    ORDER BY d.next_attempt_at,d.created_at FOR UPDATE OF d SKIP LOCKED LIMIT 1`)).rows[0];
  if(!delivery){await client.query('COMMIT');return false;}
  delivery.attempts+=1;await client.query("UPDATE event_webhook_deliveries SET state='processing',attempts=$2,updated_at=now() WHERE id=$1",[delivery.id,delivery.attempts]);await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 let status=0,error='';try{const result=await sendWebhook({url:delivery.url,secret:decPII(delivery.secret),id:delivery.id,payload:delivery.payload},{allowLoopback:EVENT_WEBHOOK_ALLOW_LOOPBACK});status=result.status;if(status>=200&&status<300){await q("UPDATE event_webhook_deliveries SET state='delivered',response_status=$2,last_error=NULL,delivered_at=now(),updated_at=now() WHERE id=$1",[delivery.id,status]);return true;}error=`HTTP ${status}`;}catch(e){error=String(e.message||'投遞失敗').slice(0,1000);}
 if(status===410){await q("UPDATE event_webhooks SET state='paused',updated_at=now() WHERE id=$1",[delivery.webhook_id]);await q("UPDATE event_webhook_deliveries SET state='failed',response_status=410,last_error='HTTP 410，Webhook 已自動暫停',updated_at=now() WHERE id=$1",[delivery.id]);return true;}
 const retry=delivery.attempts<4,delay=[60,120,240][delivery.attempts-1]||240;
 await q(`UPDATE event_webhook_deliveries SET state=$2,response_status=$3,last_error=$4,next_attempt_at=CASE WHEN $2='retry' THEN now()+($5||' seconds')::interval ELSE next_attempt_at END,updated_at=now() WHERE id=$1`,[delivery.id,retry?'retry':'failed',status||null,error,delay]);return true;
}

async function syncIssuedWalletPasses(){
 let did=false,retryBlocked=false;const google=eventWallets.googleConfig(),apple=eventWallets.appleConfig();
 if(google){const issue=(await q("SELECT * FROM event_wallet_issues WHERE provider='google' AND updated_at>COALESCE(last_sync_at,'epoch') ORDER BY updated_at LIMIT 1")).rows[0];if(issue){did=true;try{const data=await eventWalletTicketBySerial(issue.serial,issue.language);if(data)await eventWallets.updateGoogleWallet(google,{...data,origin:SITE_BASE});else await eventWallets.expireGoogleWallet(google,issue.serial);await q('UPDATE event_wallet_issues SET last_sync_at=updated_at,last_error=NULL WHERE provider=$1 AND serial=$2',['google',issue.serial]);}catch(error){retryBlocked=true;await q('UPDATE event_wallet_issues SET last_error=$3 WHERE provider=$1 AND serial=$2',['google',issue.serial,String(error.message).slice(0,500)]);}}}
 if(apple){const issue=(await q(`SELECT i.serial,array_agg(DISTINCT d.push_token) AS tokens FROM event_wallet_issues i JOIN event_apple_devices d ON d.serial=i.serial WHERE i.provider='apple' AND i.updated_at>COALESCE(d.last_notified_at,'epoch') GROUP BY i.serial,i.updated_at ORDER BY i.updated_at LIMIT 1`)).rows[0];if(issue){did=true;try{const result=await eventWallets.notifyAppleDevices(apple,issue.tokens);if(result.sent)await q(`UPDATE event_apple_devices SET last_notified_at=i.updated_at FROM event_wallet_issues i WHERE i.provider='apple' AND i.serial=$1 AND event_apple_devices.serial=i.serial AND NOT (push_token=ANY($2::text[]))`,[issue.serial,result.failed]);if(result.failed.length){retryBlocked=true;await q("UPDATE event_wallet_issues SET last_error=$2 WHERE provider='apple' AND serial=$1",[issue.serial,'APNs 未接受 '+result.failed.length+' 個裝置']);}else await q("UPDATE event_wallet_issues SET last_error=NULL WHERE provider='apple' AND serial=$1",[issue.serial]);}catch(error){retryBlocked=true;await q("UPDATE event_wallet_issues SET last_error=$2 WHERE provider='apple' AND serial=$1",[issue.serial,String(error.message).slice(0,500)]);}}}return did&&!retryBlocked;
}

/* ---------- 排程工作 ----------
   程序內（node-cron／setInterval）與 Cloud Scheduler（POST /internal/cron/*）共用：同一個執行個體內「正在跑就跳過」，
   HTTP 觸發另加 DB 租約（cron_leases），多個執行個體不會同時跑同一個 job。錯誤 log 與告警信沿用原本格式。 */
const CRON_WEBHOOK_BUDGET_MS = Math.min(55000, Math.max(1000, Number(process.env.CRON_WEBHOOK_BUDGET_MS) || 50000));
const cronLease = {
  async acquire(name, sec) {
    const token = crypto.randomBytes(12).toString('hex');
    const r = await q(`INSERT INTO cron_leases(name,token,expires_at) VALUES($1,$2,now()+($3||' seconds')::interval)
      ON CONFLICT (name) DO UPDATE SET token=EXCLUDED.token,expires_at=EXCLUDED.expires_at WHERE cron_leases.expires_at<now() RETURNING token`, [name, token, sec]);
    return r.rows[0]?.token === token ? token : null;
  },
  async release(name, token) { await q('DELETE FROM cron_leases WHERE name=$1 AND token=$2', [name, token]); },
};
const cronRunner = cronJobs.createRunner({ lease: cronLease });
const eventMailEnabled = () => !!(process.env.RESEND_API_KEY || eventChannels.twilioConfig() || eventChannels.pushConfig());
// 活動 webhook：程序內每輪最多 20 筆（原行為）；HTTP 觸發時處理到佇列清空或約 50 秒（取代原本每 10 秒一輪）
cronRunner.define('event-webhooks', ({ http } = {}) => cronJobs.drain(deliverEventWebhookOnce, http ? { budgetMs: CRON_WEBHOOK_BUDGET_MS } : { max: 20 }),
  { onError: e => console.error('[event-webhook]', e.message), leaseSec: 120 });
cronRunner.define('wallet-sync', () => cronJobs.drain(syncIssuedWalletPasses, { max: 20 }),
  { enabled: () => !!(eventWallets.googleConfig() || eventWallets.appleConfig()), onError: e => console.error('[event-wallet-sync]', e.message) });
cronRunner.define('authorization-expiry', async () => {
  await expireEventAuthorizations();
  await reconcileExpiredEventCheckouts();
  await openAiAdsCapi.deliverPass(q).catch(() => console.warn('[openai-ads] day pass delivery failed'));
},
  { enabled: () => !!stripe, onError: e => console.error('[authorization-expiry]', e.message) });
cronRunner.define('event-mail', async () => {
  await drainApplicationMail();const pending=(await q("SELECT r.user_id,r.event_id FROM event_regs r JOIN events e ON e.id=r.event_id WHERE r.status='registered' AND e.status<>'已取消' AND r.confirmation_queued=false LIMIT 100")).rows;if(process.env.RESEND_API_KEY){for(const r of pending)await notifyRegistration(r.user_id,r.event_id);await require('./lib/event-mailer').queueFeedbackRequests(q,SITE_BASE);}await require('./lib/event-mailer').queueReminders(q,APP_BASE);const twilio=eventChannels.twilioConfig(),push=eventChannels.pushConfig(),providers={email:process.env.RESEND_API_KEY?sendMail:null,text:twilio?options=>eventChannels.sendText(twilio,options):null,push:push?(subscription,payload)=>eventChannels.sendPush(push,subscription,payload):null};for(let i=0;i<30;i++){if(!await require('./lib/event-mailer').deliverDue(q,providers,SITE_BASE,SECRET))break;}
}, { enabled: eventMailEnabled, onError: e => console.error('[event-mail]', e.message) });
cronRunner.define('line-delivery', () => lineDelivery.run(), { onError: () => console.error('[line-delivery] scheduler_failed') });
// 預約取餐：取餐前 PREP_MIN 分鐘自動送單；過期未取自動收掉
cronRunner.define('pickup', async () => ({ ...(await placeDuePickups()), shop_expired: await expireShopOrders(), online_invoices: await sweepOnlineInvoices().catch(e => ({ error: e.message })) }), { onError: e => console.error('[pickup]', e.message) });
// 會員活動結束後自動建立待撥款（冪等，每小時檢查）
cronRunner.define('event-auto-end', () => closeEndedEvents(), { onError: e => console.error('[event-auto-end]', e.message) });
cronRunner.define('event-settlements', () => scheduleEndedEventSettlements(), { onError: e => console.error('[event-settlements]', e.message) });
cronRunner.define('event-credits', () => syncEventCredits(), { onError: e => console.error('[event-credits]', e.message) });
// LINE 訂位前一日提醒：一筆只提醒一次
cronRunner.define('line-reminders', () => lineService.sendReminders(), { onError: e => console.error('[line] 提醒失敗：', e.message) });
cronRunner.define('line-invites', () => lineService.sendInvites(), { onError: e => console.error('[line] 邀請失敗：', e.message) });
// 會籍到期前 7 天提醒
cronRunner.define('membership-reminders', () => remindExpiringMemberships(), { onError: e => console.error('[remind] 失敗：', e.message) });
cronRunner.define('venue-notice-push', () => pushVenueNotices(), { onError: e => console.error('[venue-notice-push]', e.message) });
// LINE Pay 對帳：每日抓最近 7 天；每 5 分鐘抓昨今兩天（正在同步就跳過）。失敗不寄信，錯誤記在 linepay_sync_state。兩者共用租約，跨執行個體不會同時開 puppeteer
const eachEntity = (lib, fn) => async () => { const out = {}; for (const en of entities.ENTITIES) if (lib.configured(process.env, en)) out[en] = await fn(en); return out; };
const anyEntity = lib => () => entities.ENTITIES.some(en => lib.configured(process.env, en));
cronRunner.define('linepay-daily', eachEntity(linepay, en => syncLinepay(...linepay.syncWindow(), en)),
  { enabled: anyEntity(linepay), onError: e => console.error('[linepay] 同步失敗：', e.message), lockKey: 'linepay', leaseSec: 900 });
cronRunner.define('linepay-recent', eachEntity(linepay, en => linepaySyncing[en] ? 'busy' : syncLinepay(...linepay.syncWindow(Date.now(), 1), en)),
  { enabled: anyEntity(linepay), onError: e => console.error('[linepay] 5 分鐘同步失敗：', e.message), lockKey: 'linepay', leaseSec: 900 });
// 中信刷卡對帳：每日 04:40 抓最近 7 天；每 15 分鐘抓昨今兩天（正在同步就跳過）。失敗不寄信，錯誤記在 ctbc_sync_state，日結頁顯示
cronRunner.define('ctbc-daily', eachEntity(ctbc, en => syncCtbc(...ctbc.syncWindow(), en)),
  { enabled: anyEntity(ctbc), onError: e => console.error('[ctbc] 同步失敗：', e.message), lockKey: 'ctbc', leaseSec: 900 });
cronRunner.define('ctbc-recent', eachEntity(ctbc, en => ctbcSyncing[en] ? 'busy' : syncCtbc(...ctbc.syncWindow(Date.now(), 1), en)),
  { enabled: anyEntity(ctbc), onError: e => console.error('[ctbc] 15 分鐘同步失敗：', e.message), lockKey: 'ctbc', leaseSec: 900 });
// IG 自動發佈：env IG_AUTOPUBLISH=1 才啟用（本機開發預設不跑，避免誤發）；失敗即寄信（2026-09-20 失敗篇躺 7 天沒人發現）；改回「已排程」即重試
const igAlert = (subject, text) => sendMailQuietly({ to: NOTIFY_EMAIL, subject: `[IG] ${subject}`, text });
const igEnabled = () => process.env.IG_AUTOPUBLISH === '1';
cronRunner.define('ig-publish', async () => {
  const rs = await igPublisher.publishDue(igDeps());
  // 等告警信寄完才結束：HTTP 觸發時回應後 CPU 會被限制
  await Promise.all(rs.filter(r => !r.ok).map(r => igAlert(`發文失敗：${r.title}`,
    `貼文「${r.title}」自動發佈失敗，已標為錯誤、不會自動重發。\n\n原因：${r.error}\n\n處理：${ADMIN_BASE}/admin/social/edit/${r.id}（修正後把狀態改回「已排程」並設定新時間即重發）`)));
  return rs.length;
}, { enabled: igEnabled, onError: e => console.error('[ig-publish] cron 失敗：', e.message), leaseSec: 600 });
// 長期 token 60 天效期，每日續期一次；失敗每天提醒，過期前須處理
cronRunner.define('ig-token-refresh', async () => {
  try { const sec = await igPublisher.refreshToken(igDeps()); if (sec) console.log(`[ig-publish] token 已續期，效期 ${Math.round(sec / 86400)} 天`); }
  catch (e) { console.error('[ig-publish] token 續期失敗：', e.message); await igAlert('token 續期失敗', `IG token 今日續期失敗，60 天效期到期後自動發文會全部停擺。\n\n原因：${e.message}`); throw Object.assign(e, { alerted: true }); }
}, { enabled: igEnabled, onError: () => {} });

const appCronRunner = cronRunner;
async function boot() {
  // 程序內排程一律經過這層：CRON_DRIVER=hermes 時跳過（由 Hermes 觸發 /internal/cron/tick），每次結果寫入 automation_jobs
  const cronRunner = { run: n => hermesDriven() ? Promise.resolve({ job: n, status: 'skipped', reason: 'hermes' })
    : appCronRunner.run(n).then(r => { hub.recordWebsiteRuns(q, [r], cronJobs.SCHEDULE).catch(() => {}); return r; }) };
  if (pool) {
    try { await migrate(); dbReady = true; console.log('[db] 連線並完成 migrate'); liveHub.start(); tableLive.startListener(pool, liveHub); }
    catch (e) { console.error('[db] migrate 失敗（前端仍會運作，API 回 503）：', e.message); }
  } else {
    console.warn('[db] 未設定 DATABASE_URL / POSTGRES_*，API 將回 503；請於 Zeabur 設定資料庫連線。');
  }
  app.listen(PORT, () => console.log(`[server] listening on ${PORT}`));

  // 後台「系統設定」的 live 鍵（ezPay 發票、LINE Pay 帳密）每分鐘從 DB 重載：兩個服務都要跑（在後台存的憑證，POS 結帳那台要拿得到），這不是排程、不會重複寄信
  // CRON_MODE=scheduler 時不掛計時器，只靠請求進來時的 lazy 重載（liveSettings 中介層）
  if (dbReady && !CRON_SCHEDULER) { const t = setInterval(() => refreshLiveSettings().catch(e => console.error('[system-settings] 重載失敗：', e.message)), 60000); t.unref(); }

  // 後台服務不跑排程：webhook 投遞、活動信件、會籍提醒、LINE Pay 對帳、IG 自動發佈全由官網服務負責，兩邊都跑會重複寄信／重複發文
  if (ADMIN_MODE) { console.log('[boot] SERVICE_ROLE=admin：排程由官網服務負責，本服務不啟動'); return; }
  // Railway 專案只留作回滾備援（2026-10-12 搬到 GCP）：它的 GitHub 自動部署仍跟著 main 更新、連的是自己那顆舊資料庫（排程貼文備份）、
  // 用同一支 IG token，排程若也跑就會和 Cloud Run 各發一次（2026-10-13 IG 雙發事故）。Railway 一律不跑排程。
  if (RAILWAY_MODE) { console.log('[boot] RAILWAY_ENVIRONMENT：Railway 僅為備援，排程由 Cloud Run 官網服務負責，本服務不啟動'); return; }
  // 收款即時同步（LINE Pay／中信）：伺服器端單一迴圈，同步完等 1 秒再同步；POS 只讀結果（KK 11/6）
  for (const w of PAY_WATCHERS) payWatchLoop(w);
  // Cloud Scheduler 模式：程序內不啟動任何排程，由 POST /internal/cron/* 觸發（見 docs/cloud-scheduler-cron.md）
  if (CRON_SCHEDULER) {
    if (!cronJobs.secretMatches(CRON_SECRET, CRON_SECRET)) console.warn(`[warn] CRON_MODE=scheduler 但 CRON_SECRET 未設定或短於 ${cronJobs.CRON_SECRET_MIN} 字元：/internal/cron/* 停用，排程不會執行！`);
    console.log('[boot] CRON_MODE=scheduler：排程改由 Cloud Scheduler 觸發 /internal/cron/*，程序內不啟動');
    return;
  }

  if (dbReady) {
    const cron = require('node-cron');
    const webhookTimer=setInterval(()=>cronRunner.run('event-webhooks'),Math.max(EVENT_WEBHOOK_ALLOW_LOOPBACK?100:1000,Number(process.env.EVENT_WEBHOOK_POLL_MS)||10000));webhookTimer.unref();
    if(eventWallets.googleConfig()||eventWallets.appleConfig())cron.schedule('* * * * *',()=>cronRunner.run('wallet-sync'));
    if(stripe)cron.schedule('* * * * *',()=>cronRunner.run('authorization-expiry'));
    if(eventMailEnabled())cron.schedule('* * * * *',()=>cronRunner.run('event-mail'));
    cron.schedule('* * * * *',()=>cronRunner.run('line-delivery'));
    // 預約取餐：每分鐘檢查
    cron.schedule('* * * * *',()=>cronRunner.run('pickup'));
    // 已辦完的活動自動改「已結束」：每 5 分鐘
    cron.schedule('*/5 * * * *', () => cronRunner.run('event-auto-end'));
    // 會員活動自動待撥款：每小時 15 分
    cron.schedule('15 * * * *', () => cronRunner.run('event-settlements'), { timezone: 'Asia/Taipei' });
    // 活動當日餐飲額度：入帳／收回，每 5 分鐘
    cron.schedule('*/5 * * * *', () => cronRunner.run('event-credits'));
    // LINE 訂位前一日提醒：每天 18:00（台北）
    cron.schedule('0 18 * * *', () => cronRunner.run('line-reminders'), { timezone: 'Asia/Taipei' });
    // LINE 依問卷標籤的不定時邀請：11／14／18 點（台北），每人 7–10 天最多一則
    cron.schedule('5 11,14,18 * * *', () => cronRunner.run('line-invites'), { timezone: 'Asia/Taipei' });
    // 會籍到期前 7 天提醒：每日 09:00（台北）
    cron.schedule('0 9 * * *', () => cronRunner.run('membership-reminders'), { timezone: 'Asia/Taipei' });
    cron.schedule('*/10 * * * *', () => cronRunner.run('venue-notice-push'), { timezone: 'Asia/Taipei' });
    // LINE Pay 對帳：每日 04:30（三點水 03:00 收班後）抓最近 7 天；背景每 5 分鐘抓昨天～今天營業日。帳密執行時才檢查（後台存檔後自動啟用）
    cron.schedule('30 4 * * *', () => cronRunner.run('linepay-daily'), { timezone: 'Asia/Taipei' });
    cron.schedule('*/5 * * * *', () => cronRunner.run('linepay-recent'), { timezone: 'Asia/Taipei' });
    if (linepay.configured()) console.log('[linepay] 對帳同步已啟用（每 5 分鐘抓昨今兩天、每日 04:30 抓最近 7 天）');
    else console.warn('[warn] LINE Pay 商家後台帳密未設定（後台「系統設定」可填），對帳同步待設定後自動啟用。');
    cron.schedule('40 4 * * *', () => cronRunner.run('ctbc-daily'), { timezone: 'Asia/Taipei' });
    cron.schedule('*/15 * * * *', () => cronRunner.run('ctbc-recent'), { timezone: 'Asia/Taipei' });
    if (ctbc.configured()) console.log('[ctbc] 中信刷卡對帳同步已啟用（每 15 分鐘抓昨今兩天、每日 04:40 抓最近 7 天）');
  }

  // IG 自動發佈 cron：env IG_AUTOPUBLISH=1 才啟用（本機開發預設不跑，避免誤發）
  if (igEnabled() && dbReady) {
    const cron = require('node-cron');
    cron.schedule('*/5 * * * *', () => cronRunner.run('ig-publish'));
    cron.schedule('10 4 * * *', () => cronRunner.run('ig-token-refresh'), { timezone: 'Asia/Taipei' });
    console.log('[ig-publish] 自動發佈已啟用（每 5 分掃描；失敗寄信）');
  } else {
    console.log('[ig-publish] 自動發佈未啟用（IG_AUTOPUBLISH!=1 或無資料庫）');
  }
}
if (require.main === module) boot();
module.exports = { app, boot };
