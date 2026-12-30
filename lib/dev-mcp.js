'use strict';
/* 言文字開發者 MCP（KK 2026-12-30）：POST /api/dev/mcp，Streamable HTTP 無狀態、JSON-RPC 2.0。
 * 身分＝會員個人 API 金鑰（emk_…，lib/dev-keys.js）或會員登入 token；權限等同該會員本人。
 * 工具內部用同一把憑證呼叫本機既有 REST API（call），不另寫查詢；未登入也可用公開工具。 */
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const RO = { readOnlyHint: true, openWorldHint: false };
const WR = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const DEL = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
const LANG = { type: 'string', enum: ['zh', 'en', 'ja'], description: '回傳語系，預設 zh' };
const DATE = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'YYYY-MM-DD（台北日期）' };
const obj = (props = {}, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const ID = d => ({ type: 'string', description: d });

const TOOLS = [
  { name: 'whoami', title: '目前身分', description: '這把金鑰代表哪位會員（姓名、Email）、是否為活動主辦人。', inputSchema: obj(), annotations: RO },
  { name: 'events_list', title: '活動列表', description: '公開的近期活動（預告與報名中），含日期、地點、票價、名額與已報名數。', inputSchema: obj({ lang: LANG }), annotations: RO },
  { name: 'event_get', title: '活動詳情', description: '用 slug 或 id 讀單場活動：說明、票種、報名表題目、地點；登入時另回自己的報名狀態。', inputSchema: obj({ slug: ID('活動 slug 或 id'), lang: LANG }, ['slug']), annotations: RO },
  { name: 'event_register', title: '報名活動', description: '以這位會員身分報名活動。免費票直接成立；付費票回 Stripe 付款網址（checkout_url），請把網址交給使用者自行付款。報名前先用 event_get 看票種與必填題目，並跟使用者確認。', inputSchema: obj({ event_id: ID('活動 id（event_get 回傳的 id）'), ticket_id: ID('票種 id（自訂票種活動必填）'), quantity: { type: 'integer', minimum: 1, maximum: 20, description: '張數，預設 1' }, answers: { type: 'object', additionalProperties: true, description: '報名表答案，以題目 id 為鍵' }, lang: LANG }, ['event_id']), annotations: WR },
  { name: 'my_registrations', title: '我的報名', description: '這位會員近期已報名或待付款的活動。', inputSchema: obj(), annotations: RO },
  { name: 'my_events', title: '我主辦的活動', description: '這位會員是負責人或共同管理者的活動，以及自己送出的場地申請與審核進度。', inputSchema: obj(), annotations: RO },
  { name: 'event_update', title: '更新活動內容', description: '更新自己主辦的活動（只改有帶的欄位以外會沿用原值）。審核通過前不能改時間地點或公開。改名稱、時間、地點會通知已報名來賓，先跟使用者確認。', inputSchema: obj({ id: ID('活動 id'), title: { type: 'string' }, description: { type: 'string' }, location: { type: 'string' }, starts_at: { type: 'string', description: 'ISO 8601 或台灣時間 YYYY-MM-DDTHH:mm' }, ends_at: { type: 'string' }, capacity: { type: 'integer', minimum: 0 }, status: { type: 'string', enum: ['草稿', '預告', '報名中', '已結束'] }, visibility: { type: 'string', enum: ['public', 'private', 'members'] }, translations: { type: 'object', additionalProperties: true, description: '{en:{title,description,location},ja:{…}}' } }, ['id']), annotations: WR },
  { name: 'event_tickets_set', title: '設定票種', description: '整份覆寫活動票種（最多 30 種）。每張：id、name、description、price_twd、capacity、active、opens_at、closes_at。付費票需先在 App 設定撥款帳戶。先用 event_get 讀現值再改。', inputSchema: obj({ id: ID('活動 id'), tickets: { type: 'array', maxItems: 30, items: { type: 'object', additionalProperties: true } } }, ['id', 'tickets']), annotations: DEL },
  { name: 'event_registrations', title: '報名名單', description: '自己主辦活動的報名名單：姓名、Email、票券狀態、付款與簽到時間。含個資，只在使用者需要時讀，不要外傳。', inputSchema: obj({ id: ID('活動 id') }, ['id']), annotations: RO },
  { name: 'event_checkin', title: '簽到', description: '幫來賓簽到：帶票券 QR 內容（token）或報名 id（registration_id）。重複簽到回 duplicate。', inputSchema: obj({ id: ID('活動 id'), token: { type: 'string' }, registration_id: { type: 'string' }, attendee_id: { type: 'string' } }, ['id']), annotations: WR },
  { name: 'venue_schedule', title: '場地已排定時段', description: '未來 90 天各樓層已排定的包場與公開活動，用來判斷哪天比較空。', inputSchema: obj(), annotations: RO },
  { name: 'stay_availability', title: '等等空間包場空檔', description: '等等空間（3F）分區包場某天起 1–14 天的佔用時段。', inputSchema: obj({ date: DATE, days: { type: 'integer', minimum: 1, maximum: 14 } }, ['date']), annotations: RO },
  { name: 'venue_fee_quote', title: '場地費試算', description: '依樓層、公開／私人、人數試算主辦人要付的場地費。', inputSchema: obj({ venue: { type: 'string', enum: ['1F', '2F', '3F'] }, visibility: { type: 'string', enum: ['public', 'private'] }, attendees: { type: 'integer', minimum: 1, maximum: 10000 } }, ['venue', 'visibility', 'attendees']), annotations: RO },
  { name: 'venue_apply', title: '申請場地／建立活動', description: '送出場地申請（社群活動或企業包場）；送出即建立一場待審草稿活動，這位會員是負責人。私人包場要付場地費，回傳後可用 venue_deposit_checkout 取得付款網址。欄位與限制見 https://www.emoji.tw/developers#venue-apply 。送出前一定要跟使用者確認內容。', inputSchema: obj({ visibility: { type: 'string', enum: ['public', 'private'] }, kind: { type: 'string', enum: ['community', 'business'] }, venue: { type: 'string', enum: ['1F', '2F', '3F'] }, zone: { type: 'string', description: '等等空間分區包場：A B C D E AB ABC ABCD ALL（只限 3F 私人）' }, community_name: { type: 'string' }, contact_name: { type: 'string' }, contact_email: { type: 'string' }, contact_phone: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, starts_at: { type: 'string', description: '台灣時間 YYYY-MM-DDTHH:mm' }, ends_at: { type: 'string' }, attendees: { type: 'integer', minimum: 1 }, requirements: { type: 'string' }, refund_policy: { type: 'string', enum: ['accept', 'none'] }, source_url: { type: 'string' }, catering: { type: 'string', enum: ['', 'buffet', 'set'] }, alcohol: { type: 'boolean' }, outside_food: { type: 'boolean' }, equipment: { type: 'array', items: { type: 'string', enum: ['screen', 'hdmi', 'mic', 'whiteboard', 'power'] } }, consent: { type: 'boolean', description: '使用者已同意場地使用須知（https://www.emoji.tw/events?apply=1）' } }, ['visibility', 'community_name', 'contact_name', 'contact_email', 'title', 'description', 'starts_at', 'ends_at', 'attendees', 'consent']), annotations: WR },
  { name: 'venue_deposit_checkout', title: '場地費付款網址', description: '替自己尚未付款的場地申請建立 Stripe 付款網址，交給使用者自行付款。', inputSchema: obj({ application_id: ID('申請 id'), lang: LANG }, ['application_id']), annotations: WR },
  { name: 'reservation_slots', title: '可訂位時段', description: '一樓（在咖啡 08:00–16:30、三點水 17:00–02:30）某天可訂的 30 分鐘時段與剩餘桌數。', inputSchema: obj({ date: DATE }, ['date']), annotations: RO },
  { name: 'reservation_create', title: '訂位', description: '以這位會員身分訂位（姓名電話沒帶就用會員資料）。先用 reservation_slots 確認時段，並跟使用者確認日期、時間、人數。', inputSchema: obj({ date: DATE, time: { type: 'string', pattern: '^\\d{2}:\\d{2}$' }, party_size: { type: 'integer', minimum: 1, maximum: 50 }, purpose: { type: 'string', enum: ['coffee', 'work', 'meal', 'drinks', 'celebrate'] }, note: { type: 'string' }, lang: LANG }, ['date', 'time', 'party_size']), annotations: WR },
  { name: 'my_reservations', title: '我的訂位', description: '這位會員的訂位紀錄與狀態。', inputSchema: obj(), annotations: RO },
  { name: 'reservation_cancel', title: '取消訂位', description: '取消自己的一筆訂位。先跟使用者確認。', inputSchema: obj({ id: ID('訂位 id') }, ['id']), annotations: DEL },
];

const qs = o => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o || {})) if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); const s = p.toString(); return s ? '?' + s : ''; };
const enc = encodeURIComponent;
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o && o[k] !== undefined).map(k => [k, o[k]]));
class ToolError extends Error {}
const LOGIN = new Set(['whoami', 'event_register', 'my_registrations', 'my_events', 'event_update', 'event_tickets_set', 'event_registrations', 'event_checkin', 'venue_apply', 'venue_deposit_checkout', 'reservation_create', 'my_reservations', 'reservation_cancel']);

const RUN = {
  async whoami(a, call) { const d = (await call('GET', '/api/auth/session')).data; return d; },
  async events_list(a, call) {
    const d = (await call('GET', '/api/events' + qs({ lang: a.lang }))).data;
    const list = Array.isArray(d) ? d : (d.events || []);
    return { count: list.length, events: list.map(e => pick(e, ['id', 'slug', 'title', 'status', 'visibility', 'starts_at', 'ends_at', 'location', 'price_twd', 'capacity', 'reg_count', 'host_names'])).map(e => ({ ...e, url: e.slug ? `https://www.emoji.tw/events/${e.slug}` : undefined })) };
  },
  async event_get(a, call) { return (await call('GET', '/api/events/' + enc(a.slug) + qs({ lang: a.lang }))).data; },
  async event_register(a, call) {
    const body = { ...pick(a, ['ticket_id', 'quantity', 'answers', 'lang']) };
    return (await call('POST', '/api/events/' + enc(a.event_id) + '/register', body)).data;
  },
  async my_registrations(a, call) { return (await call('GET', '/api/me/registrations')).data; },
  async my_events(a, call) { const d = (await call('GET', '/api/organizer/state')).data; return pick(d, ['me', 'events', 'applications', 'can_create_events']); },
  async event_update(a, call) {
    const cur = (await call('GET', '/api/organizer/state')).data;
    const ev = (cur.events || []).find(e => e.id === a.id);
    if (!ev) throw new ToolError('找不到你可管理的這場活動（先用 my_events 查 id）。');
    const keys = ['slug', 'title', 'description', 'location', 'starts_at', 'ends_at', 'capacity', 'price_twd', 'visibility', 'status', 'translations'];
    const body = { id: a.id, ...pick(ev, keys), ...pick(a, keys) };
    return (await call('POST', '/api/admin/events', body)).data;
  },
  async event_tickets_set(a, call) { return (await call('POST', '/api/admin/events/' + enc(a.id) + '/tickets', { tickets: a.tickets })).data; },
  async event_registrations(a, call) { return (await call('GET', '/api/admin/events/' + enc(a.id) + '/regs')).data; },
  async event_checkin(a, call) {
    if (!a.token && !a.registration_id) throw new ToolError('請帶 token 或 registration_id。');
    return (await call('POST', '/api/admin/events/' + enc(a.id) + '/check-in', pick(a, ['token', 'registration_id', 'attendee_id']))).data;
  },
  async venue_schedule(a, call) { return (await call('GET', '/api/venue/schedule')).data; },
  async stay_availability(a, call) { return (await call('GET', '/api/stay/availability' + qs({ date: a.date, days: a.days }))).data; },
  async venue_fee_quote(a, call) { return (await call('GET', '/api/venue-fee/quote' + qs({ venue: a.venue, visibility: a.visibility, attendees: a.attendees, registration_mode: a.visibility === 'public' ? 'native' : undefined }))).data; },
  async venue_apply(a, call, ctx) {
    if (a.consent !== true) throw new ToolError('使用者要先同意場地使用須知（consent:true）。');
    const body = { ...a, request_id: ctx.uuid(), registration_mode: a.visibility === 'private' ? 'closed' : 'native' };
    return (await call('POST', '/api/event-applications', body)).data;
  },
  async venue_deposit_checkout(a, call) { return (await call('POST', '/api/event-applications/' + enc(a.application_id) + '/deposit/checkout', { lang: a.lang })).data; },
  async reservation_slots(a, call) { return (await call('GET', '/api/reservations/slots' + qs({ date: a.date }))).data; },
  async reservation_create(a, call) { return (await call('POST', '/api/me/reservations', pick(a, ['date', 'time', 'party_size', 'purpose', 'note', 'lang']))).data; },
  async my_reservations(a, call) { return (await call('GET', '/api/me/reservations')).data; },
  async reservation_cancel(a, call) { return (await call('DELETE', '/api/me/reservations/' + enc(a.id))).data; },
};

const INSTRUCTIONS = '言文字｜台灣人才聚落（台北車站 Z10 出口旁：在咖啡、三點水、等等空間）的開發者 MCP。'
  + '憑證是會員個人 API 金鑰（在 https://app.emoji.tw 「我的 → 開發者 API 金鑰」產生），權限等同該會員本人：可報名活動、訂位、申請場地，並管理自己主辦的活動。'
  + '沒有金鑰也能用公開工具（events_list、event_get、venue_schedule、stay_availability、venue_fee_quote、reservation_slots）。'
  + '付款一律回 Stripe 網址交給使用者自己付，不能代付。報名、訂位、申請場地、改活動前都要先跟使用者確認。金額單位新台幣元，時間為台北時間。完整文件 https://www.emoji.tw/developers';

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
      return ok({ protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'emoji-dev', title: '言文字開發者 API', version: '1.0.0' }, instructions: INSTRUCTIONS });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': {
      const run = RUN[p.name];
      if (!run) return fail(-32602, `Unknown tool: ${p.name}`);
      if (LOGIN.has(p.name) && !ctx.member) return ok({ content: [{ type: 'text', text: '這個工具要會員個人 API 金鑰（Authorization: Bearer emk_…），請到 https://app.emoji.tw 「我的 → 開發者 API 金鑰」產生。' }], isError: true });
      try {
        const data = await run({ ...(p.arguments || {}) }, async (method, path, body) => {
          const r = await ctx.call(method, path, body);
          if (r.status >= 400) throw new ToolError((r.data && r.data.error) || `HTTP ${r.status}`);
          return r;
        }, ctx);
        let text = JSON.stringify(data);
        if (text.length > 200000) text = text.slice(0, 200000) + '…（結果過長已截斷）';
        return ok({ content: [{ type: 'text', text }], structuredContent: data && typeof data === 'object' && !Array.isArray(data) ? data : { result: data } });
      } catch (e) {
        if (!(e instanceof ToolError)) console.error('[dev-mcp]', p.name, e);
        return ok({ content: [{ type: 'text', text: e instanceof ToolError ? e.message : '執行失敗，請稍後再試。' }], isError: true });
      }
    }
    default:
      if (msg.method.startsWith('notifications/')) return null;
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

module.exports = { TOOLS, RUN, LOGIN, INSTRUCTIONS, handle };
