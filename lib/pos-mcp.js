'use strict';
/* POS MCP（KK 11/5）：讓各品牌（子租戶）的 AI 代理以 MCP 串接自己品牌的 POS。
 * 傳輸：Streamable HTTP 無狀態模式，POST /api/mcp 收 JSON-RPC、回 application/json。
 * 身分：品牌金鑰 pmk_<cafe|bar|stay|rest>_<32 字>＝HMAC(APP_SECRET, 'pos-mcp:<版本>:<品牌>')，不必另存資料；
 *   換版本（POS_MCP_KEY_VERSION）＝全部金鑰作廢。金鑰在 auth() 換成「只有該品牌」的後台身分，
 *   沿用既有 posScope／visibleVenues 隔離，權限＝品牌 POS 帳號（FOOD_API，KK 11/5 全功能開放）。
 * 工具內部以同一把金鑰呼叫本機既有 REST API（call），不另寫一套查詢。 */
const crypto = require('crypto');
const { safeEqual } = require('./security');
require('../public/menu-lib.js');   // 掛到 globalThis.MenuLib
const ML = globalThis.MenuLib;

const VENUES = { cafe: 'CAFE', bar: 'BAR', stay: 'STAY', rest: 'REST' };
const LABEL = { CAFE: '在咖啡', BAR: '三點水', STAY: '等等空間', REST: '約書旅' };
const KEY_RE = /^pmk_(cafe|bar|stay|rest)_([A-Za-z0-9_-]{32})$/;
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

function keyFor(venue, secret, version = 'v1') {
  const slug = Object.keys(VENUES).find(k => VENUES[k] === venue);
  if (!slug || !secret) return '';
  const mac = crypto.createHmac('sha256', secret).update(`pos-mcp:${version}:${venue}`).digest('base64url').slice(0, 32);
  return `pmk_${slug}_${mac}`;
}
/* 品牌金鑰 → 品牌代碼；不是有效金鑰回 null */
function venueOfKey(token, secret, version = 'v1') {
  const m = KEY_RE.exec(String(token || ''));
  if (!m || !secret) return null;
  const venue = VENUES[m[1]];
  return safeEqual(token, keyFor(venue, secret, version)) ? venue : null;
}

/* 品牌金鑰能打的路徑＝品牌 POS 帳號能打的全部 API（server.js 的 FOOD_API＋抽屜事件），由 server 傳入 posRe；
 * 例外：SSE 串流（orders/live）MCP 收不了。這樣 POS 以後新增的 API 自動開放給 MCP，不必改這裡（KK 11/5）。 */
const NO_MCP = new Set(['GET /api/admin/orders/live']);
const allowed = (method, path, posRe) => {
  const k = `${String(method).toUpperCase()} ${path}`;
  if (k === 'POST /api/mcp') return true;
  if (NO_MCP.has(k)) return false;
  return !!posRe && (posRe.test(path) || path === '/api/admin/pos/drawer-events' || path === '/api/admin/pos-logs');
};
/* 端點說明：由 docs/API.md 產生（scripts/build-pos-mcp-catalog.mjs；docs 不進 image），test-pos-mcp 鎖住要與路由同步 */
let CATALOG = {}; try { CATALOG = require('./pos-mcp-catalog.json'); } catch { CATALOG = {}; }

const DAY = { type: 'string', description: '營業日 YYYY-MM-DD（台北 03:00 換日），不填＝今天' };
const VENUE_ARG = { type: 'string', enum: ['CAFE', 'BAR', 'STAY', 'REST'], description: '品牌（只有總公司金鑰需要；品牌金鑰固定為自己品牌）' };
const obj = (props = {}, required = []) => ({ type: 'object', properties: { venue: VENUE_ARG, ...props }, required, additionalProperties: false });
const STAFF_PIN = { type: 'string', pattern: '^\\d{4}$', description: '操作員工的 4 位數識別碼（寫入必填，操作紀錄記到這位員工）' };
const RO = { readOnlyHint: true, openWorldHint: false };

// 翻譯只使用既有中文鍵，不帶選項金額或排序。執行時由鎖內的菜單再次核對。
const translated = maxLength => ({ type: 'string', minLength: 1, maxLength });
const names = { en: translated(80), ja: translated(80), ko: translated(80) };
const choicesI18n = {
  type: 'array', minItems: 1, maxItems: 12,
  items: { type: 'object', additionalProperties: false, required: ['zh'],
    properties: { zh: translated(20), ...names } },
};
const optionsI18n = {
  type: 'array', minItems: 1, maxItems: 6,
  description: '既有自訂選項翻譯。按中文 label 與 choices[].zh 精確配對，只填要新增或修改的 en、ja、ko。單筆須帶 id，不可混用 options_text 或加價。',
  items: { type: 'object', additionalProperties: false, required: ['label'],
    properties: { label: translated(6), ...names, choices: choicesI18n } },
};
const translationFields = {
  ...names, note_en: translated(600), note_ja: translated(600), note_ko: translated(600),
  options_i18n: optionsI18n,
};
const translations = {
  type: 'array', minItems: 1, maxItems: 20,
  description: '一次更新 1 至 20 款既有品項的外文。每項帶 id、原中文品名 source_zh 及要更新的外文欄位，整批全部成功才寫入。不可同傳單筆欄位。',
  items: { type: 'object', additionalProperties: false, required: ['id', 'source_zh'],
    properties: { id: { type: 'string', minLength: 1 }, source_zh: translated(80), ...translationFields } },
};

const storeTools = require('./pos-store-tools');
const adminTools = require('./pos-admin-tools');
const boundTools = [...storeTools.TOOLS, ...adminTools.TOOLS];
const boundNames = new Set(boundTools.map(t => t.name));
const TOOLS = [
  ...boundTools,
  { name: 'pos_status', title: '目前營運狀態', description: '這個品牌現在有沒有開帳、開帳時間、帳上現金與營收、開著的桌數與未結金額。', inputSchema: obj(), annotations: RO },
  { name: 'pos_tables', title: '桌況', description: '目前每桌（含外帶 W 號）的狀態、未結品項與金額、人數。', inputSchema: obj(), annotations: RO },
  { name: 'pos_sales', title: '日結營收', description: '某營業日的營收、單數、付款方式分布、熱銷品項、折扣與作廢。', inputSchema: obj({ day: DAY }), annotations: RO },
  { name: 'pos_orders', title: '查單', description: '某營業日的訂單清單（最新在前），可用桌號／金額／發票號碼／單號尾碼搜尋。', inputSchema: obj({ day: DAY, q: { type: 'string', description: '搜尋字串（選填）' }, limit: { type: 'integer', minimum: 1, maximum: 200, description: '最多幾筆，預設 50' } }), annotations: RO },
  { name: 'pos_analytics', title: '銷量與客群分析', description: '日期區間（最長 93 天）的營收趨勢、時段、星期、品項排行、會員占比、來客數與外國客比例。', inputSchema: obj({ from: { type: 'string', description: 'YYYY-MM-DD，預設 6 天前' }, to: { type: 'string', description: 'YYYY-MM-DD，預設今天' } }), annotations: RO },
  { name: 'pos_reservations', title: '訂位', description: '從某天起 N 天內的訂位（狀態、人數、桌號、備註）與待確認數。', inputSchema: obj({ from: { type: 'string', description: 'YYYY-MM-DD，預設今天' }, days: { type: 'integer', minimum: 1, maximum: 60, description: '預設 7' } }), annotations: RO },
  { name: 'pos_menu', title: '菜單與估清', description: '這個品牌目前上架的品項、價格、是否估清、今日剩餘份數。', inputSchema: obj({ include_unpublished: { type: 'boolean', description: '含未上架品項，預設否' } }), annotations: RO },
  { name: 'pos_inventory', title: '庫存', description: '庫存品項現量、安全量、均價；可只列低於安全量的。', inputSchema: obj({ low_only: { type: 'boolean', description: '只列低於安全量，預設否' } }), annotations: RO },
  { name: 'pos_feedback', title: '客人回饋', description: '桌邊點餐留下的回饋與平均滿意度。', inputSchema: obj({ from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' } }), annotations: RO },
  { name: 'pos_endpoints', title: 'POS 全部功能清單', description: '列出這把金鑰能用的所有 POS API（開桌、加點、結帳、作廢、折扣、開關帳、訂位、員工、排班、出勤、庫存、點歌、打賞、呼叫服務、會員點數…），含說明。先用這個找功能，再用 pos_call 執行。', inputSchema: obj({ keyword: { type: 'string', description: '關鍵字（中文或路徑片段），不填列全部' } }), annotations: RO },
  { name: 'pos_call', title: '呼叫 POS 功能', description: '執行任一 POS API（路徑先用 pos_endpoints 查）。品牌金鑰的 venue 會自動鎖成自己品牌。需要店長識別碼的功能（打賞支付、收款帳戶、操作紀錄等）帶 manager_pin；GET 以外（寫入）一律要帶 staff_pin（員工 4 位數識別碼），伺服器驗證後記到該員工；店長功能（員工新增／修改／停用、修正出勤、重開帳本、收款帳戶、打賞支付、操作紀錄、會員標籤與合併、空間設定與退款）：staff_pin 是店長就直接通過，員工管理優先用 pos_staff_* 與 pos_attendance_fix。會改資料的動作請先跟使用者確認。', inputSchema: obj({ method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }, path: { type: 'string', description: '例：/api/admin/orders/sessions/abc/checkout（路徑參數直接代入）' }, query: { type: 'object', description: '查詢參數', additionalProperties: true }, body: { type: 'object', description: 'JSON body', additionalProperties: true }, staff_pin: STAFF_PIN, manager_pin: { type: 'string', description: '店長 4 位數識別碼（店長功能才要）' } }, ['method', 'path']), annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } },
  { name: 'pos_menu_items', title: '菜單內容（編輯用）', description: '列出這個品牌菜單品項的完整內容：中英日韓品名、分類、價格、會員價、兌換點數、說明、照片網址、上架狀態、排序、供應期間、套餐內容與自訂選項的中文原文及譯文（options_i18n）。改菜單前先用這個查 id 與現值。can_edit＝目前是否有內容權限。', inputSchema: obj({ keyword: { type: 'string', description: '品名關鍵字（選填）' } }), annotations: RO },
  { name: 'pos_menu_save', title: '新增／修改菜單品項', description: '新增或修改這個品牌的菜單品項（只改有帶的欄位）。帶 id＝修改，不帶＝新增。需要 staff_pin，且那位員工職稱要含「內容管理員」或「店長」。既有菜單翻譯可單筆使用 options_i18n 或批次提供 translations，先核對完整內容並請本人確認。可改自訂選項（options_text：辣度、加料等，可加價）與是否套系統預設選項（auto_options）。估清請用 pos_set_sold_out；照片請用 pos_menu_photo。改價或下架前先跟使用者確認。', inputSchema: obj({ id: { type: 'string', description: '品項 id（修改時必填，用 pos_menu_items 查）' }, zh: { type: 'string', description: '中文品名（新增必填）' }, en: { type: 'string' }, ja: { type: 'string' }, ko: { type: 'string' }, cat: { type: 'string', description: '分類代碼（COFFEE、TEA、DESSERT、COMBO…，見 pos_menu_items 的 cats）' }, price: { type: 'number', minimum: 0, description: '售價（元）' }, emo: { type: 'number', minimum: 0, description: '會員價；0＝原價九折' }, points: { type: 'integer', minimum: 0, description: '兌換所需點數；0＝不開放兌換' }, note: { type: 'string', description: '中文說明' }, note_en: { type: 'string' }, note_ja: { type: 'string' }, note_ko: { type: 'string' }, published: { type: 'boolean', description: '是否上架（新增預設不上架）' }, sort: { type: 'number', minimum: 0, description: '排序，小的在前' }, available_from: { type: 'string', description: '供應起日 YYYY-MM-DD（空字串＝不限）' }, available_to: { type: 'string', description: '供應迄日 YYYY-MM-DD' }, hours_from: { type: 'string', description: '每日供應開始（台北 HH:MM，例 11:00）；與 hours_to 同時給，兩個都空字串＝不限' }, hours_to: { type: 'string', description: '每日停售時間（台北 HH:MM，例 14:00，這一刻起不能點）' }, display_cat: { type: 'string', description: '顯示分類（只改菜單分組排序，計價與選項仍依 cat；例：COMBO＝排進套餐區；空字串＝同 cat）' }, alcohol: { type: 'boolean' }, pos_only: { type: 'boolean', description: '只在 POS 顯示、客人點餐看不到' }, combo_text: { type: 'string', description: '套餐內容，每行一欄：「主餐：原味貝果、鮪魚貝果+30」；可放「不加購」讓這欄可不選（例「飲品：不加購、美式咖啡+80」）' }, combo_only: { type: 'boolean', description: '只當套餐內容：不單獨出現在菜單與 POS 加點格，套餐照樣選得到' }, translations, options_i18n: optionsI18n, options_text: { type: 'string', description: '自訂選項（客人點餐與 POS 加點時單選，第一個為預設）：每行一組「名稱：選項、選項+加價」，例「辣度：不辣、小辣、大辣」「加料：不加、加蛋+20」。名稱最多 6 字、每組 2–12 個選項、最多 6 組；空字串＝清掉。套餐不適用' }, auto_options: { type: 'boolean', description: '是否套用系統預設選項（飲品冰熱／冰塊、飯量、麵量、甜點上餐時間）；false＝只用自訂選項' }, staff_pin: STAFF_PIN }, ['staff_pin']), annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
  { name: 'pos_menu_photo', title: '更新菜單照片', description: '替品項換照片：給可直接下載的 https 圖片網址（image_url）或 base64（image_base64），JPEG／PNG／WebP、5MB 以下。上傳後自動寫回品項。需要 staff_pin，員工職稱要含「內容管理員」或「店長」。', inputSchema: obj({ item_id: { type: 'string' }, image_url: { type: 'string', description: 'https 圖片網址' }, image_base64: { type: 'string', description: '圖片 base64（可含 data:image/...;base64, 前綴）' }, staff_pin: STAFF_PIN }, ['item_id', 'staff_pin']), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true } },
  { name: 'pos_staff_list', title: '員工名單', description: '這個品牌的員工（id、姓名、職稱、備註、在職與否）。識別碼不會列出。', inputSchema: obj({ include_inactive: { type: 'boolean', description: '含已停用（離職）員工，預設否' } }), annotations: RO },
  { name: 'pos_staff_add', title: '新增員工（店長）', description: '替這個品牌新增一位員工（只會加到自己品牌）。staff_pin 必須是職稱含「店長」的員工。識別碼不填由系統抽一組同品牌沒人用的；回傳的 pin 要轉交給新員工（打卡、POS 登入用）。不能新增「店長」職稱（由後台管理員設定）。新增前先跟使用者確認姓名與職稱。', inputSchema: obj({ name: { type: 'string', description: '員工姓名（40 字內）' }, pin: { type: 'string', pattern: '^\\d{4}$', description: '新員工的 4 位數識別碼（選填，同品牌不可重複）' }, role: { type: 'string', description: '職稱（20 字內，例：外場、廚房、內容管理員）' }, note: { type: 'string', description: '備註（120 字內）' }, staff_pin: { ...STAFF_PIN, description: '操作的店長 4 位數識別碼' } }, ['name', 'staff_pin']), annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
  { name: 'pos_staff_update', title: '修改／停用員工（店長）', description: '修改自己品牌員工的姓名、識別碼、職稱、備註，或停用（離職，active:false，識別碼釋出）／重新啟用。只帶要改的欄位。staff_pin 必須是店長。跨品牌員工、店長本人或改成「店長」職稱要後台管理員處理。停用前先跟使用者確認。', inputSchema: obj({ staff_id: { type: 'string', description: '員工 id（用 pos_staff_list 查）' }, name: { type: 'string' }, pin: { type: 'string', pattern: '^\\d{4}$', description: '新識別碼' }, role: { type: 'string' }, note: { type: 'string' }, active: { type: 'boolean', description: 'false＝停用（離職）' }, staff_pin: { ...STAFF_PIN, description: '操作的店長 4 位數識別碼' } }, ['staff_id', 'staff_pin']), annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } },
  { name: 'pos_attendance', title: '出勤紀錄', description: '日期區間的出勤（上下班時間、時數、休息），含目前還在上班的人與每人合計。', inputSchema: obj({ from: { type: 'string', description: 'YYYY-MM-DD（營業日），預設本週一' }, to: { type: 'string', description: 'YYYY-MM-DD' }, staff_id: { type: 'string', description: '只看某位員工' } }), annotations: RO },
  { name: 'pos_attendance_fix', title: '修正／刪除出勤（店長）', description: '補打卡、忘了下班、休息時間打錯時修正某筆出勤；delete:true＝刪掉誤打的那筆。時間用 ISO（例 2026-12-01T18:00:00+08:00）。staff_pin 必須是店長，不能改自己的出勤。改前先跟使用者確認。', inputSchema: obj({ attendance_id: { type: 'string', description: '出勤 id（用 pos_attendance 查）' }, clock_in: { type: 'string' }, clock_out: { type: 'string' }, break_minutes: { type: 'integer', minimum: 0 }, note: { type: 'string' }, delete: { type: 'boolean', description: 'true＝刪除這筆' }, staff_pin: { ...STAFF_PIN, description: '操作的店長 4 位數識別碼' } }, ['attendance_id', 'staff_pin']), annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } },
  { name: 'pos_set_sold_out', title: '估清／恢復供應', description: '把品項設為今日售完（隔天 03:00 自動恢復）或恢復供應。只能改自己品牌的品項；品項 id 先用 pos_menu 查。', inputSchema: obj({ item_id: { type: 'string' }, sold_out: { type: 'boolean', description: 'true＝估清，false＝恢復供應' }, staff_pin: STAFF_PIN }, ['item_id', 'sold_out', 'staff_pin']), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
];

/* 員工識別碼防猜：每個品牌金鑰 15 分鐘內錯 10 次就鎖 15 分鐘（記在記憶體，各 Cloud Run 執行個體各自計） */
const PIN_FAILS = new Map(), PIN_MAX = 10, PIN_WIN = 15 * 60e3;
function pinLocked(venue, now = Date.now()) {
  const f = PIN_FAILS.get(venue); if (!f) return 0;
  if (now - f.first > PIN_WIN) { PIN_FAILS.delete(venue); return 0; }
  return f.n >= PIN_MAX ? Math.ceil((f.first + PIN_WIN - now) / 60e3) : 0;
}
function pinFail(venue, now = Date.now()) {
  const f = PIN_FAILS.get(venue);
  if (!f || now - f.first > PIN_WIN) PIN_FAILS.set(venue, { n: 1, first: now }); else f.n++;
}
const pinOk = venue => PIN_FAILS.delete(venue);

const qs = o => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); const s = p.toString(); return s ? '?' + s : ''; };
const lineText = l => `${l.zh || l.name || l.item_id}×${l.qty || 1}`;
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o && o[k] !== undefined).map(k => [k, o[k]]));

/* 各工具：args（已補 venue）→ 結果物件；call(method, path, body) 打本機 API，回 {status, data} */
const RUN = {
  ...storeTools.RUN, ...adminTools.RUN,
  async pos_status(a, call) {
    const r = (await call('GET', '/api/admin/registers' + qs({ venue: a.venue }))).data;
    const reg = r.current?.[a.venue] || null;
    const o = (await call('GET', '/api/admin/orders' + qs({ venue: a.venue }))).data;
    const open = (o.sessions || []).filter(s => s.state !== 'empty');
    return {
      venue: a.venue, label: LABEL[a.venue], day: r.day,
      register: reg ? { state: reg.closed_at ? 'closed' : 'open', opened_at: reg.opened_at, closed_at: reg.closed_at || null, opened_by: reg.opened_by || null, opening_cash: reg.opening_cash, cash_sales: reg.cash_sales, sales: reg.sales ? pick(reg.sales, ['orders', 'amount', 'collected', 'by_method', 'voided']) : null } : { state: 'none' },
      open_tables: open.length, unpaid_amount: open.reduce((s, x) => s + (Number(x.unpaid_amount) || 0), 0),
      waiting_tickets: (o.orders || []).length, ordering_pause: o.pause?.[a.venue] || null,
    };
  },
  async pos_tables(a, call) {
    const o = (await call('GET', '/api/admin/orders' + qs({ venue: a.venue }))).data;
    return { venue: a.venue, tables: (o.sessions || []).map(s => ({ table: s.table, takeout: s.takeout, state: s.state, party: s.party_size ?? null, kids: s.kids ?? null, foreign: s.foreign ?? null, staff: s.operator, unpaid_amount: s.unpaid_amount, unpaid: (s.lines || []).map(lineText), opened_at: s.created_at, pickup_at: s.pickup_at })) };
  },
  async pos_sales(a, call) {
    const d = (await call('GET', '/api/admin/sales' + qs({ venue: a.venue, day: a.day }))).data;
    const out = pick(d, ['day', 'orders', 'amount', 'collected', 'by_method', 'by_hour', 'voided', 'void_amount', 'discount_amount', 'discount_count', 'comp_count', 'redeem_points', 'redeem_count', 'tip_amount', 'service_charge']);
    out.items = (d.items || []).slice(0, 30);
    if (d.linepay) out.linepay = pick(d.linepay, ['synced_at', 'diff', 'pos', 'linepay']);
    if (d.ctbc) out.ctbc = pick(d.ctbc, ['synced_at', 'diff', 'pos', 'ctbc', 'sync_error']);
    return { venue: a.venue, ...out };
  },
  async pos_orders(a, call) {
    const d = (await call('GET', '/api/admin/orders/history' + qs({ venue: a.venue, day: a.day, q: a.q }))).data;
    const limit = Math.min(200, Math.max(1, Number(a.limit) || 50));
    return { venue: a.venue, day: d.day, count: d.count, orders: (d.orders || []).slice(0, limit).map(o => ({ id: o.id, no: String(o.id || '').slice(-6).toUpperCase(), table: o.table_no, amount: o.amount, status: o.status, paid_at: o.paid_at, method: o.payer?.method || null, member: !!(o.user_id || o.payer?.member_id), invoice: o.invoice?.number || o.invoice?.InvoiceNumber || null, void_reason: o.void_reason || null, items: (o.items || []).filter(l => !l.cancelled_at).map(lineText) })) };
  },
  async pos_analytics(a, call) {
    const d = (await call('GET', '/api/admin/analytics' + qs({ venue: a.venue, from: a.from, to: a.to }))).data;
    return { venue: a.venue, ...pick(d, ['from', 'to', 'orders', 'amount', 'qty', 'avg_ticket', 'avg_items', 'by_day', 'by_hour', 'by_weekday', 'by_method', 'categories', 'customers', 'visitors']), items: (d.items || []).slice(0, 30) };
  },
  async pos_reservations(a, call) {
    const d = (await call('GET', '/api/admin/reservations' + qs({ venue: a.venue, from: a.from, days: a.days }))).data;
    return { venue: a.venue, from: d.from, days: d.days, pending: d.pending, reservations: (d.reservations || []).map(r => pick(r, ['id', 'reserve_date', 'reserve_time', 'party_size', 'name', 'status', 'table_no', 'note', 'internal_note', 'source'])) };
  },
  async pos_menu(a, call) {
    const d = (await call('GET', '/api/public')).data;
    const items = ML.forVenue(ML.parseMenuDoc(d.content?.menu).items, a.venue).filter(it => a.include_unpublished || it.published !== false);
    return { venue: a.venue, business_day: ML.businessDay(), items: items.map(it => ({ id: it.id, name: it.zh, en: it.en || '', cat: it.cat, price: it.price, published: it.published !== false, sold_out: ML.soldOutToday(it), stock_left: ML.stockLeft(it) })) };
  },
  async pos_inventory(a, call) {
    const d = (await call('GET', '/api/admin/inventory' + qs({ venue: a.venue }))).data;
    let items = (d.items || []).map(i => ({ id: i.id, name: i.name, unit: i.unit, qty: i.qty, safety_qty: i.safety_qty, avg_cost: i.avg_cost, category: i.category, supplier: i.supplier, low: i.safety_qty != null && i.qty < i.safety_qty }));
    if (a.low_only) items = items.filter(i => i.low);
    return { venue: a.venue, low: d.low, items };
  },
  async pos_feedback(a, call) {
    const d = (await call('GET', '/api/admin/orders/feedback' + qs({ venue: a.venue, from: a.from, to: a.to }))).data;
    return { venue: a.venue, count: d.count, avg_rating: d.avg_rating, feedback: (d.feedback || []).slice(0, 100).map(f => pick(f, ['created_at', 'table_no', 'kind', 'rating', 'text', 'name', 'lang'])) };
  },
  async pos_endpoints(a, call, ctx) {
    const kw = String(a.keyword || '').trim().toLowerCase();
    const list = (ctx.routes ? ctx.routes() : []).map(r => ({ ...r, doc: CATALOG[`${r.method} ${r.path}`] || '' }))
      .filter(r => !kw || (r.path + ' ' + r.doc).toLowerCase().includes(kw));
    return { venue: a.venue, count: list.length, endpoints: list };
  },
  async pos_call(a, call) {
    const method = String(a.method || 'GET').toUpperCase(), path = String(a.path || '');
    if (!/^\/api\/admin\/[A-Za-z0-9_\-/:.%]+$/.test(path) || path.includes('..')) throw new ToolError('path 必須是 /api/admin/ 開頭的 POS API（先用 pos_endpoints 查）。');
    const query = { ...(a.query && typeof a.query === 'object' ? a.query : {}), venue: a.venue };
    let body = a.body && typeof a.body === 'object' && !Array.isArray(a.body) ? { ...a.body } : undefined;
    if (method !== 'GET' && method !== 'DELETE') body = { ...(body || {}), venue: a.venue };
    const headers = {};
    if (a.manager_pin) headers['X-Manager-Pin'] = String(a.manager_pin);
    if (a.staff_pin) headers['X-Staff-Pin'] = String(a.staff_pin);
    const r = await call(method, path + qs(query), body, headers);
    return { venue: a.venue, status: r.status, data: r.data };
  },
  async pos_menu_items(a, call) {
    const d = (await call('GET', '/api/admin/menu/items' + qs({ venue: a.venue }))).data;
    const kw = String(a.keyword || '').trim().toLowerCase();
    const items = (d.items || []).filter(it => !kw || [it.zh, it.en, it.ja, it.ko].some(s => String(s || '').toLowerCase().includes(kw)));
    return { venue: a.venue, can_edit: d.can_edit, cats: d.cats, count: items.length, items };
  },
  async pos_menu_save(a, call) {
    const headers = a.staff_pin ? { 'X-Staff-Pin': String(a.staff_pin) } : {};
    const fields = Object.keys(a).filter(k => k !== 'venue' && k !== 'staff_pin');
    if (Object.hasOwn(a, 'translations')) {
      if (fields.length !== 1 || !Array.isArray(a.translations) || a.translations.length < 1 || a.translations.length > 20)
        throw new ToolError('批次翻譯限 1 至 20 項，請勿同時傳入單筆欄位。');
      const r = await call('POST', '/api/admin/menu/items/translations', { venue: a.venue, translations: a.translations }, headers);
      return { venue: a.venue, ...r.data };
    }
    if (Object.hasOwn(a, 'options_i18n') && (!a.id || fields.some(k => k !== 'id' && !Object.hasOwn(translationFields, k))))
      throw new ToolError('自訂選項翻譯需帶既有品項 id，僅可同時修改外文。');
    const keys = ['zh', 'en', 'ja', 'ko', 'cat', 'price', 'emo', 'points', 'note', 'note_en', 'note_ja', 'note_ko', 'published', 'sort', 'available_from', 'available_to', 'alcohol', 'pos_only', 'options_i18n', 'combo_text', 'options_text', 'auto_options'].concat(['hours_from', 'hours_to', 'display_cat', 'combo_only']);   // 每日供應時段（KK 11/22）
    const body = pick(a, keys);
    if (!a.id && !body.zh) throw new ToolError('新增品項要帶 zh（中文品名）。');
    if (a.id && !Object.keys(body).length) throw new ToolError('沒有要修改的欄位。');
    const r = a.id ? await call('PATCH', '/api/admin/menu/items/' + encodeURIComponent(a.id), { ...body, venue: a.venue }, headers) : await call('POST', '/api/admin/menu/items', { ...body, venue: a.venue }, headers);
    return { venue: a.venue, ...r.data };
  },
  async pos_menu_photo(a, call) {
    if (!a.image_url && !a.image_base64) throw new ToolError('請帶 image_url 或 image_base64。');
    const r = await call('POST', '/api/admin/menu/items/' + encodeURIComponent(String(a.item_id || '')) + '/photo', { ...pick(a, ['image_url', 'image_base64']), venue: a.venue }, { 'X-Staff-Pin': String(a.staff_pin || '') });
    return { venue: a.venue, ...r.data };
  },
  async pos_staff_list(a, call) {
    const d = (await call('GET', '/api/admin/staff' + qs({ venue: a.venue }))).data;
    const staff = (d.staff || []).filter(s => a.include_inactive || s.active !== false).map(s => ({ id: s.id, name: s.name, role: s.role, note: s.note, venues: s.venues, active: s.active }));
    return { venue: a.venue, count: staff.length, staff };
  },
  async pos_staff_update(a, call) {
    const body = pick(a, ['name', 'pin', 'role', 'note', 'active']);
    if (!Object.keys(body).length) throw new ToolError('沒有要修改的欄位。');
    const r = await call('PATCH', '/api/admin/staff/' + encodeURIComponent(String(a.staff_id || '')), { ...body, venue: a.venue }, { 'X-Staff-Pin': String(a.staff_pin || '') });
    return { venue: a.venue, ...r.data };
  },
  async pos_attendance(a, call) {
    const d = (await call('GET', '/api/admin/attendance' + qs({ venue: a.venue, from: a.from, to: a.to, staff_id: a.staff_id }))).data;
    return { venue: a.venue, from: d.from, to: d.to, rows: d.rows, working: d.working, summary: d.summary };
  },
  async pos_attendance_fix(a, call) {
    const path = '/api/admin/attendance/' + encodeURIComponent(String(a.attendance_id || '')), h = { 'X-Staff-Pin': String(a.staff_pin || '') };
    if (a.delete === true) return { venue: a.venue, deleted: true, ...(await call('DELETE', path + qs({ venue: a.venue }), undefined, h)).data };
    const body = pick(a, ['clock_in', 'clock_out', 'break_minutes', 'note']);
    if (!Object.keys(body).length) throw new ToolError('沒有要修正的欄位。');
    return { venue: a.venue, ...(await call('PATCH', path, { ...body, venue: a.venue }, h)).data };
  },
  async pos_staff_add(a, call) {
    if (!String(a.name || '').trim()) throw new ToolError('請帶 name（員工姓名）。');
    const r = await call('POST', '/api/admin/staff', { ...pick(a, ['name', 'pin', 'role', 'note']), venues: [a.venue] }, { 'X-Staff-Pin': String(a.staff_pin || '') });
    return { venue: a.venue, ...r.data };
  },
  async pos_set_sold_out(a, call) {
    const r = await call('POST', '/api/admin/menu/sold-out', { item_id: String(a.item_id || ''), sold_out: a.sold_out === true, venue: a.venue }, a.staff_pin ? { 'X-Staff-Pin': String(a.staff_pin) } : {});
    return { venue: a.venue, item_id: a.item_id, ...r.data };
  },
};

class ToolError extends Error {}

/* 一個 JSON-RPC 訊息 → 回應物件（通知回 null）。ctx = { venue（品牌金鑰的品牌，總公司金鑰為 null）, call } */
async function handle(msg, ctx) {
  const id = msg && msg.id;
  const isNote = !msg || id === undefined || id === null;
  const ok = result => (isNote ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, message) => (isNote ? null : { jsonrpc: '2.0', id, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid Request');
  const p = msg.params || {};
  switch (msg.method) {
    case 'initialize': {
      const v = PROTOCOLS.includes(p.protocolVersion) ? p.protocolVersion : PROTOCOLS[0];
      return ok({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'emoji-pos', title: '言文字 POS', version: '1.0.0' },
        instructions: ctx.venue ? `這把金鑰等同「${LABEL[ctx.venue]}」(${ctx.venue}) 的 POS 帳號，可用 POS 全部功能、只限自己品牌。改菜單品項與照片（pos_menu_save／pos_menu_photo）要職稱含「內容管理員」或「店長」的員工識別碼。查詢不必登入；任何寫入都要 staff_pin（操作員工的 4 位數識別碼，向使用者索取，不要猜、不要記在對話以外），等同那位員工在平板上操作。店長（職稱含「店長」）另可：新增／修改／停用自己品牌員工（pos_staff_add／pos_staff_update，不能設店長職稱）、修正或刪除出勤（pos_attendance_fix，不能改自己的）、重開帳本補單、收款帳戶、打賞支付、會員標籤與合併、空間設定與退款、看操作紀錄（GET /api/admin/pos-logs 帶 manager_pin），這些用店長的 staff_pin 即可。常用查詢有專用工具；其他功能用 pos_endpoints 找、pos_call 執行。會改資料前先跟使用者確認。金額單位新台幣元；營業日台北 03:00 換日。` : '總公司金鑰：各工具可帶 venue（CAFE 在咖啡／BAR 三點水／STAY 等等空間／REST 約書旅）。' });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': {
      // The shared connector may discover these schemas but cannot use its brand key to run them.
      if (boundNames.has(p.name) && !ctx.grant)
        return ok({ content: [{ type: 'text', text: '請先綁定本人的言文字 POS MCP。' }], isError: true });
      const run = Object.hasOwn(RUN, p.name) && RUN[p.name];
      if (!run) return fail(-32602, `Unknown tool: ${p.name}`);
      const args = { ...(p.arguments || {}) };
      if (ctx.venue) args.venue = ctx.venue;                    // 品牌金鑰：一律鎖自己品牌，忽略傳入的 venue
      else if (!args.venue) return ok({ content: [{ type: 'text', text: '請帶 venue（CAFE／BAR／STAY／REST）。' }], isError: true });
      try {
        const data = await run(args, async (method, path, body, headers) => {
          const r = await ctx.call(method, path, body, headers);
          if (ctx.grant && (r.data?.need_manager_pin || r.data?.need_staff_pin || r.data?.need_operator_pin))
            throw new ToolError(r.data.need_manager_pin ? '本項操作需要本店店長權限。' : '本項操作需重新核對門市員工權限。');
          if (r.status >= 400) throw new ToolError((r.data && r.data.error) || `HTTP ${r.status}`);
          return r;
        }, { ...ctx, ToolError });
        let text = JSON.stringify(data);
        // 菜單核對與批次回讀需要完整、可解析的 JSON。
        if (p.name !== 'pos_menu_items' && p.name !== 'pos_menu_save' && text.length > 200000) text = text.slice(0, 200000) + '…（結果過長已截斷，請縮小日期範圍或加條件）';
        return ok({ content: [{ type: 'text', text }], structuredContent: data });
      } catch (e) {
        if (!(e instanceof ToolError)) console.error('[pos-mcp]', p.name, e);
        return ok({ content: [{ type: 'text', text: e instanceof ToolError ? e.message : '查詢失敗，請稍後再試。' }], isError: true });
      }
    }
    default:
      if (msg.method.startsWith('notifications/')) return null;
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

module.exports = { VENUES, LABEL, TOOLS, NO_MCP, allowed, keyFor, venueOfKey, handle, pinLocked, pinFail, pinOk };
