#!/usr/bin/env node
// tools/build-dev-docs.mjs — 由 docs/API.md 產生公開開發者文件（KK 2026-12-30）
//   public/developers/index.html（中）、public/en/developers/index.html（英）、public/developers/openapi.json
// 只收「外部開發者用得到」的端點：會員個人金鑰（lib/dev-keys.js allowed）能打的路徑＋公開端點清單＋活動整合金鑰。
// 後台、POS、金流內部 API 不公開。改 docs/API.md 後重跑本檔；scripts/test-dev-docs.mjs 會擋未同步。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const devKeys = require(join(ROOT, 'lib/dev-keys.js'));
const devMcp = require(join(ROOT, 'lib/dev-mcp.js'));
const markedMod = require(join(ROOT, 'public/vendor/marked.js'));
const marked = markedMod.marked || markedMod;

const SITE = 'https://www.emoji.tw';
const MCP_ORIGIN = 'https://emoji.tw';
const MCP_URL = MCP_ORIGIN + '/mcp';

/* 不需金鑰也能用、且對外部開發者有意義的端點 */
const PUBLIC = new Set([
  'GET /api/health', 'GET /api/public', 'GET /api/events', 'GET /api/events/:slug', 'GET /api/events/calendar.ics',
  'GET /api/events/:slug/calendar.ics', 'GET /api/events/:slug/calendar/google', 'GET /api/events/:id/guests',
  'POST /api/events/:id/register', 'POST /api/events/:id/quote', 'POST /api/events/:id/ticket-options', 'POST /api/events/:id/view',
  'POST /api/events/checkout/verify', 'GET /api/venue/schedule', 'GET /api/venue/notices', 'GET /api/venue-fee/quote',
  'GET /api/stay/availability', 'GET /api/reservations/slots', 'POST /api/reservations', 'GET /api/lounge/plans',
  'POST /mcp', 'GET /mcp', 'DELETE /mcp',
]);
/* 金鑰管理只能在 App 登入狀態做，但要讓開發者知道有這組 API */
const EXTRA = new Set(['GET /api/me/api-keys', 'POST /api/me/api-keys', 'DELETE /api/me/api-keys/:id']);
const INTEGRATION = /^\/api\/integrations\/events\//;
/* 即使金鑰路徑放行，也不放進公開文件的端點（平台管理員專用或內部營運） */
const HIDE = new Set(['POST /api/admin/events/:id/revenue-share', 'POST /api/admin/events/:id/settlements', 'PATCH /api/admin/events/:id/settlements/:settlementId',
  'POST /api/admin/events/:id/integration/key', 'DELETE /api/admin/events/:id/integration/key', 'POST /api/admin/events/:id/partner', 'POST /api/admin/events/:id/batch-table',
  'POST /api/admin/events/:id/regs/:registrationId/refund', 'POST /api/admin/events/:id/orders/:orderId/refund']);

const sample = p => p.replace(/:[A-Za-z_]+(\.png)?/g, 'x');
function include(method, path) {
  const k = `${method} ${path}`;
  // 相容路由仍可使用，但新連線只公布 /mcp。
  if (HIDE.has(k) || path === '/api/dev/mcp' || path === '/api/mcp') return false;
  if (PUBLIC.has(k) || EXTRA.has(k) || INTEGRATION.test(path)) return true;
  return devKeys.allowed(method, sample(path));
}

const GROUPS = [
  { id: 'public', zh: '公開資料（免金鑰）', en: 'Public data (no key)', test: (m, p) => /^\/api\/(health|public|venue|venue-fee|lounge)/.test(p) },
  { id: 'events', zh: '活動：瀏覽與報名', en: 'Events: browse & register', test: (m, p) => /^\/api\/events/.test(p) },
  { id: 'organizer', zh: '活動管理（主辦人）', en: 'Event management (organizers)', test: (m, p) => /^\/api\/(admin\/events|organizer)/.test(p) && !/webhooks|integration/.test(p) },
  { id: 'integration', zh: '活動整合金鑰與 Webhook', en: 'Event integration keys & webhooks', test: (m, p) => /^\/api\/integrations\//.test(p) || /\/(webhooks|integration)/.test(p) },
  { id: 'venue', zh: '場地申請與包場', en: 'Venue booking', test: (m, p) => /^\/api\/(event-applications|stay\/|me\/event-applications|me\/event-import|me\/payout-account)/.test(p) },
  { id: 'reservations', zh: '一般訂位', en: 'Table reservations', test: (m, p) => /reservations/.test(p) },
  { id: 'member', zh: '會員資料', en: 'Member', test: (m, p) => /^\/api\/(me|auth)\//.test(p) && !/api-keys/.test(p) },
  { id: 'keys', zh: '金鑰與 MCP', en: 'Keys & MCP', test: (m, p) => /api-keys/.test(p) || p === '/mcp' },
];

/* 內部註記清掉：KK 日期、程式檔路徑 */
function clean(md) {
  return md
    .split('\n').map(line => line.split(/(?<=[。；])/).filter(x => !/agent 金鑰|ADMIN_API_KEY|AI agent|須設定|[A-Z]+_(CLIENT_ID|CLIENT_SECRET|SECRET|API_KEY|TOKEN|REDIRECT_URI)\b|\/api\/admin\/(?!events)/.test(x)).join('')).join('\n')
    .replace(/[（(]`?NOTIFY_EMAIL`?[）)]/g, '')
    .replace(/`?NOTIFY_EMAIL`?/g, '店家信箱')
    .replace(/未設定 `?STRIPE_WEBHOOK_SECRET`? 時/g, '金流未設定時')
    .replace(/`?[A-Z][A-Z0-9_]*_(SECRET|KEY|TOKEN)`?/g, '伺服器設定')
    .replace(/員工 LINE 群組/g, '店家')
    .replace(/[（(]\s*KK[^）)]*[）)]/g, '')
    .replace(/KK\s*\d{1,2}\/\d{1,2}[：:]?/g, '')
    .replace(/`(?:lib|scripts|tools|docs)\/[^`]+`/g, code => ['`tools/list`', '`tools/call`'].includes(code) ? code : '')
    .replace(/`server\.js`/g, '')
    .replace(/（\s*[，、]?\s*）/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function parseDocs() {
  const src = readFileSync(join(ROOT, 'docs/API.md'), 'utf8');
  const lines = src.split('\n');
  const out = [];
  let cur = null;
  for (const line of lines) {
    const m = /^### (GET|POST|PUT|PATCH|DELETE) (\/api\/\S+|\/mcp)$/.exec(line);
    if (m) { cur = { method: m[1], path: m[2], body: [] }; out.push(cur); continue; }
    if (/^#{1,3} /.test(line)) { cur = null; continue; }
    if (cur) cur.body.push(line);
  }
  const seen = new Set(), list = [];
  for (const e of out) {
    const k = `${e.method} ${e.path}`;
    if (seen.has(k) || !include(e.method, e.path)) continue;
    seen.add(k);
    list.push({ ...e, text: clean(e.body.join('\n')) });
  }
  return list;
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const anchor = e => (e.method + '-' + e.path).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const auth = e => e.path === '/mcp' && e.method === 'POST' ? 'mcp' : PUBLIC.has(`${e.method} ${e.path}`) ? 'public' : INTEGRATION.test(e.path) ? 'evk' : EXTRA.has(`${e.method} ${e.path}`) ? 'session' : 'key';
const AUTH_LABEL = { zh: { mcp: '依工具授權', public: '免金鑰', key: '個人金鑰', evk: '活動金鑰', session: 'App 登入' }, en: { mcp: 'Depends on tool', public: 'No key', key: 'Personal key', evk: 'Event key', session: 'App session' } };

function grouped(list) {
  const used = new Set();
  return GROUPS.map(g => {
    const items = list.filter(e => !used.has(e) && g.test(e.method, e.path));
    items.forEach(e => used.add(e));
    return { ...g, items };
  }).filter(g => g.items.length);
}

const T = {
  zh: {
    lang: 'zh-Hant', path: '/developers', title: '開發者 API · 言文字｜台灣人才聚落',
    desc: '用 REST API 或 MCP 串接言文字：查活動、報名、主辦活動、申請場地、訂位。會員自助產生個人 API 金鑰。',
    h1: '開發者 API', lead: '用 REST API 或 MCP（給 AI 代理）串接言文字｜台灣人才聚落：查活動與場地空檔、報名、管理自己主辦的活動、申請場地與訂位。',
    toc: '目錄',
    intro: `
## 三種接法 {#ways}

| 用途 | 怎麼接 | 憑證 |
|---|---|---|
| 一般程式串接 | REST API，Base URL \`${SITE}\`，JSON 進出 | 會員個人 API 金鑰 \`emk_…\` |
| AI 代理（Claude、ChatGPT、Hermes、Cursor…） | MCP \`${MCP_URL}\`（Streamable HTTP） | 公開查詢免金鑰，其他工具依會員或門市身分授權 |
| 單場活動對接（售票平台、簽到 App） | 活動整合金鑰 \`evk_…\`＋Webhook | 活動管理頁「API 整合」產生 |

## 快速開始 {#quickstart}

1. 用手機或電腦開 [言文字會員 App](https://app.emoji.tw/)，登入後到「我的 → 開發者 API 金鑰」，按「產生金鑰」。**完整金鑰只會顯示這一次**，請存進密碼管理器或環境變數。
2. 每個請求帶 \`Authorization: Bearer emk_…\`：

\`\`\`bash
export EMOJI_API_KEY=emk_xxxxxxxx
curl -H "Authorization: Bearer $EMOJI_API_KEY" ${SITE}/api/me/registrations
curl "${SITE}/api/events?lang=zh"            # 公開資料不必帶金鑰
\`\`\`

3. 不用的金鑰隨時在同一頁撤銷，撤銷後立即失效。每位會員最多 5 把有效金鑰。

## 接上 MCP {#mcp}

請直接連到 **\`${MCP_URL}\`**。會員與門市 POS 共用這個網址，設定一個 MCP 伺服器即可。

| 連線身分 | 請求標頭 | 可用工具 |
|---|---|---|
| 訪客 | 不帶金鑰 | 6 項公開查詢，涵蓋活動、場地與訂位時段 |
| 會員 | \`Authorization: Bearer <個人金鑰>\` | 19 項，含公開查詢、報名、主辦管理、場地申請與訂位 |
| 授權門市 | \`Authorization: Bearer <門市金鑰>\` | 26 項，含 6 項公開查詢與該門市的 20 項 POS 工具 |
| 同時使用兩種身分 | 保留門市標頭，另加 \`X-Emoji-Dev-Key: <個人金鑰>\` | 全部 39 項，限本人專用連線 |

**請勿把個人金鑰放進共用設定。** 會員與門市分別驗證權限。門市可查營收、桌況、訂單與庫存，修改菜單或員工資料仍須驗證員工身分及職務。用 \`tools/list\` 查詢目前連線的工具。

連線使用無狀態 JSON-RPC 2.0，支援 MCP 協定版本 2025-06-18、2025-03-26、2024-11-05。以下設定範例使用個人金鑰。

Claude Desktop／Cursor 等支援遠端 MCP 的用戶端：

\`\`\`json
{
  "mcpServers": {
    "emoji": {
      "type": "http",
      "url": "${MCP_URL}",
      "headers": { "Authorization": "Bearer emk_xxxxxxxx" }
    }
  }
}
\`\`\`

Hermes Agent（\`config.yaml\`）：

\`\`\`yaml
mcp_servers:
  emoji:
    url: ${MCP_URL}
    headers:
      Authorization: Bearer \${EMOJI_API_KEY}
\`\`\`

用 curl 測試：

\`\`\`bash
curl -s ${MCP_URL} -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
\`\`\`

## 權限與限制 {#auth}

- 個人金鑰＝**你自己的會員身分**：可以報名、訂位、申請場地，並管理你是負責人或共同管理者的活動。看不到別人的資料。
- 個人金鑰不含後台或門市 POS 權限，即使你是管理員也一樣。
- 產生或撤銷金鑰、修改撥款帳戶、轉讓會籍、換綁 Email／LINE、更換活動整合金鑰、設定分潤與結算等操作，請登入網站辦理。
- 付款一律回 Stripe Checkout 網址（\`url\`／\`checkout_url\`），由使用者自己在瀏覽器付款；API 不能代付。
- 金額單位新台幣元（整數）；時間為台北時間（UTC+8），回應多為 ISO 8601。
- 錯誤：非 2xx 一律回 \`{"error":"中文訊息"}\`；401＝金鑰無效或已撤銷，403＝沒有權限或金鑰不能用這個功能，404＝找不到或不是你可管理的資源，409＝狀態衝突（名額、時段、重複），429＝太頻繁，503＝服務暫時不可用。
- 請合理使用：請求過於頻繁會被擋（429），批次作業請自行間隔。
- 給 AI／爬蟲的站台摘要：[llms.txt](${SITE}/llms.txt)；機器可讀規格：[openapi.json](${SITE}/developers/openapi.json)。
`,
    toolsH: 'MCP 公開與會員工具', toolsNote: '下表列出 6 項公開查詢與 13 項需個人金鑰的工具。授權門市可在同一端點用 tools/list 查閱另外 20 項 POS 工具。', needKey: '個人金鑰', open: '公開',
    refH: 'API 參考', refNote: '以下說明由言文字系統文件自動產生，與正式站程式同步。路徑中的 `:id`、`:slug` 代入實際值。',
    contact: '問題或要開更多 API：寫信到 <a href="mailto:contact@emoji.tw">contact@emoji.tw</a>。', other: 'English', otherHref: '/en/developers',
  },
  en: {
    lang: 'en', path: '/en/developers', title: 'Developer API · emoji — Taiwan Talent Hub',
    desc: 'Integrate with emoji — Taiwan Talent Hub via REST API or MCP: events, registrations, organizer tools, venue booking and table reservations. Self-serve personal API keys.',
    h1: 'Developer API', lead: 'Integrate with emoji — Taiwan Talent Hub (next to Taipei Main Station) using the REST API or MCP for AI agents: browse events and venue availability, register, manage the events you organize, book the venue and reserve tables.',
    toc: 'Contents',
    intro: `
## Three ways to integrate {#ways}

| Use case | How | Credential |
|---|---|---|
| Apps and scripts | REST API, base URL \`${SITE}\`, JSON | Personal API key \`emk_…\` |
| AI agents (Claude, ChatGPT, Hermes, Cursor…) | MCP at \`${MCP_URL}\` (Streamable HTTP) | Public queries need no key. Other tools require member or store access. |
| One event ↔ ticketing / check-in app | Event integration key \`evk_…\` + webhooks | Created on the event's "API integration" page |

## Quick start {#quickstart}

1. Open the [emoji member app](https://app.emoji.tw/?lang=en), sign in, go to **Me → Developer API keys** and tap **Create key**. The full key is shown **only once** — store it in a password manager or environment variable.
2. Send \`Authorization: Bearer emk_…\` with every request:

\`\`\`bash
export EMOJI_API_KEY=emk_xxxxxxxx
curl -H "Authorization: Bearer $EMOJI_API_KEY" ${SITE}/api/me/registrations
curl "${SITE}/api/events?lang=en"            # public data needs no key
\`\`\`

3. Revoke keys you no longer use on the same screen; revocation is immediate. Up to 5 active keys per member.

## Connect via MCP {#mcp}

Connect directly to **\`${MCP_URL}\`**. Configure one MCP server for both member and store POS tools.

| Access | Request headers | Available tools |
|---|---|---|
| Guest | No key | 6 public queries for events, venues and reservation slots |
| Member | \`Authorization: Bearer <personal key>\` | 19 tools including public queries, registration, event management, venue booking and reservations |
| Authorized store | \`Authorization: Bearer <store key>\` | 26 tools including 6 public queries and 20 POS tools for that store |
| Both | Keep the store header and add \`X-Emoji-Dev-Key: <personal key>\` | All 39 tools on a private, single-user connection |

**Never put a personal key in a shared configuration.** Member and store permissions are checked separately. Store tools cover sales, tables, orders and inventory. Changes to menus or staff records still require staff verification and the appropriate role. Use \`tools/list\` to see the tools for your connection.

The endpoint uses stateless JSON-RPC 2.0 and supports MCP protocol versions 2025-06-18, 2025-03-26 and 2024-11-05. The configuration examples below use a personal key.

Claude Desktop, Cursor and other clients with remote MCP support:

\`\`\`json
{
  "mcpServers": {
    "emoji": {
      "type": "http",
      "url": "${MCP_URL}",
      "headers": { "Authorization": "Bearer emk_xxxxxxxx" }
    }
  }
}
\`\`\`

Hermes Agent (\`config.yaml\`):

\`\`\`yaml
mcp_servers:
  emoji:
    url: ${MCP_URL}
    headers:
      Authorization: Bearer \${EMOJI_API_KEY}
\`\`\`

Test with curl:

\`\`\`bash
curl -s ${MCP_URL} -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
\`\`\`

## Permissions and limits {#auth}

- A personal key acts as **you**: register for events, reserve tables, apply for the venue, and manage events where you are the owner or a co-host. It cannot see other members' data.
- Personal keys grant no back-office or POS access, even for administrators.
- To create or revoke keys, change payout accounts, transfer memberships, rebind email/LINE, rotate event integration keys or set revenue sharing, sign in to the website.
- Payments always return a Stripe Checkout URL (\`url\` / \`checkout_url\`) for the user to pay in a browser; the API never pays on anyone's behalf.
- Amounts are integers in TWD. Times are Taipei time (UTC+8); responses are mostly ISO 8601.
- Errors: any non-2xx returns \`{"error":"message"}\` (messages are in Traditional Chinese). 401 invalid/revoked key, 403 not permitted, 404 not found or not yours, 409 conflict (capacity, time slot, duplicate), 429 too many requests, 503 temporarily unavailable.
- Be reasonable with request rates; space out batch jobs.
- Site summary for AI crawlers: [llms.txt](${SITE}/llms.txt). Machine-readable spec: [openapi.json](${SITE}/developers/openapi.json).
`,
    toolsH: 'Public and member MCP tools', toolsNote: 'This table lists 6 public queries and 13 tools that require a personal key. Authorized stores can use tools/list at the same endpoint to discover the 20 additional POS tools. Tool descriptions are in Traditional Chinese.', needKey: 'Personal key', open: 'Public',
    refH: 'API reference', refNote: 'Generated from emoji\'s internal API documentation and kept in sync with production. Endpoint descriptions are in Traditional Chinese. Replace `:id` / `:slug` with real values.',
    contact: 'Questions or need more endpoints? Email <a href="mailto:contact@emoji.tw">contact@emoji.tw</a>.', other: '中文', otherHref: '/developers',
  },
};

function md(s) {
  // {#id} 標題錨點
  const html = marked.parse(s.replace(/^(#{2,3}) (.+?) \{#([a-z0-9-]+)\}$/gm, (_, h, t, id) => `${h} ${t} <!--id:${id}-->`), { gfm: true });
  return html.replace(/<h([23])>(.*?) <!--id:([a-z0-9-]+)--><\/h\1>/g, '<h$1 id="$3">$2</h$1>');
}

function page(lang, list) {
  const t = T[lang], groups = grouped(list);
  const toolRows = devMcp.TOOLS.map(x => `<tr><td><code>${esc(x.name)}</code></td><td>${esc(x.title)}</td><td>${devMcp.LOGIN.has(x.name) ? t.needKey : t.open}</td><td>${esc(x.description)}</td></tr>`).join('\n');
  const ref = groups.map(g => `<section class="dev-group" id="ref-${g.id}">\n<h3>${esc(g[lang])}</h3>\n${g.items.map(e => `<article class="dev-ep" id="${anchor(e)}">\n<h4><span class="dev-m dev-m--${e.method.toLowerCase()}">${e.method}</span> <code>${esc(e.path === '/mcp' ? MCP_URL : e.path)}</code> <span class="dev-auth dev-auth--${auth(e)}">${AUTH_LABEL[lang][auth(e)]}</span></h4>\n${md(e.text || '—')}</article>`).join('\n')}\n</section>`).join('\n');
  const toc = [['ways', lang === 'zh' ? '三種接法' : 'Ways to integrate'], ['quickstart', lang === 'zh' ? '快速開始' : 'Quick start'], ['mcp', 'MCP'], ['auth', lang === 'zh' ? '權限與限制' : 'Permissions'], ['tools', t.toolsH], ['reference', t.refH]]
    .map(([id, l]) => `<li><a href="#${id}">${esc(l)}</a></li>`).join('') + groups.map(g => `<li class="sub"><a href="#ref-${g.id}">${esc(g[lang])}</a></li>`).join('');
  const other = lang === 'zh' ? 'en' : 'zh';
  return `<!DOCTYPE html>
<html lang="${t.lang}">
<head>
<script>document.documentElement.className='js'</script>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#1B1A17">
<title>${esc(t.title)}</title>
<meta name="description" content="${esc(t.desc)}">
<link rel="canonical" href="${SITE}${t.path}">
<link rel="alternate" hreflang="zh-Hant" href="${SITE}/developers">
<link rel="alternate" hreflang="en" href="${SITE}/en/developers">
<link rel="alternate" hreflang="x-default" href="${SITE}/developers">
<meta property="og:title" content="${esc(t.title)}">
<meta property="og:description" content="${esc(t.desc)}">
<meta property="og:url" content="${SITE}${t.path}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/logo.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700&family=Noto+Serif+TC:wght@700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/nav.css">
<link rel="stylesheet" href="/developers/dev.css">
<script defer src="/nav.js"></script>
</head>
<body>
<!--SITE_HEADER-->
<main id="content" class="dev-page">
<div class="dev-wrap">
<nav class="dev-toc" aria-label="${esc(t.toc)}"><p class="dev-toc__h">${esc(t.toc)}</p><ol>${toc}</ol><p class="dev-toc__lang"><a href="${T[other].path}" hreflang="${T[other].lang}">${esc(t.other)}</a></p></nav>
<article class="dev-body">
<h1>${esc(t.h1)}</h1>
<p class="dev-lead">${esc(t.lead)}</p>
${md(t.intro)}
<h2 id="tools">${esc(t.toolsH)}</h2>
<p>${esc(t.toolsNote)}</p>
<div class="dev-tbl"><table><thead><tr><th>${lang === 'zh' ? '工具' : 'Tool'}</th><th>${lang === 'zh' ? '名稱' : 'Name'}</th><th>${lang === 'zh' ? '權限' : 'Auth'}</th><th>${lang === 'zh' ? '說明' : 'Description'}</th></tr></thead><tbody>
${toolRows}
</tbody></table></div>
<h2 id="reference">${esc(t.refH)}</h2>
${md(t.refNote)}
${ref}
<p class="dev-contact">${t.contact}</p>
</article>
</div>
</main>
<!--SITE_FOOTER-->
</body>
</html>
`;
}

function openapi(list) {
  const paths = {};
  for (const e of list) {
    const p = e.path.replace(/:([A-Za-z_]+)/g, '{$1}');
    const params = [...e.path.matchAll(/:([A-Za-z_]+)/g)].map(m => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
    const plain = e.text.replace(/`/g, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
    const summary = (plain.split(/[。.](?=\s|$)|\n/)[0] || `${e.method} ${e.path}`).slice(0, 120);
    const a = auth(e);
    (paths[p] ||= {})[e.method.toLowerCase()] = {
      operationId: anchor(e), summary, description: e.text, tags: [grouped([e])[0]?.id || 'other'],
      ...(params.length ? { parameters: params } : {}),
      security: a === 'public' ? [{}, { memberKey: [] }] : a === 'evk' ? [{ eventKey: [] }] : [{ memberKey: [] }],
      responses: { 200: { description: 'OK（JSON）' }, default: { description: '錯誤 {"error":"訊息"}', content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'string' } } } } } } },
    };
  }
  // REST 與 MCP 使用不同主機，直接傳送要求以保留 Authorization 標頭。
  const mcp = paths['/mcp'];
  mcp.servers = [{ url: MCP_ORIGIN }];
  mcp.post.security = [{}, { memberKey: [] }, { storeKey: [] }, { storeKey: [], personalKeyHeader: [] }];
  mcp.post.requestBody = {
    required: true,
    content: { 'application/json': {
      schema: { oneOf: [{ type: 'object' }, { type: 'array', items: { type: 'object' } }] },
      example: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    } },
  };
  mcp.post.responses[202] = { description: '已接收通知' };
  mcp.get.responses = { 405: { description: '請用 POST 送出 MCP 請求' } };
  mcp.delete.responses = { 204: { description: '連線已結束' } };
  return {
    openapi: '3.1.0',
    info: { title: '言文字開發者 API emoji Developer API', version: '1.0.0', description: `言文字｜台灣人才聚落的公開 API。文件：${SITE}/developers ；MCP：${MCP_URL}`, contact: { email: 'contact@emoji.tw' } },
    servers: [{ url: SITE }],
    tags: GROUPS.map(g => ({ name: g.id, description: `${g.zh} / ${g.en}` })),
    components: { securitySchemes: {
      memberKey: { type: 'http', scheme: 'bearer', description: '會員個人 API 金鑰 emk_…（會員 App「我的 → 開發者 API 金鑰」產生）' },
      eventKey: { type: 'http', scheme: 'bearer', description: '單場活動整合金鑰 evk_…（活動管理頁「API 整合」產生）' },
      storeKey: { type: 'http', scheme: 'bearer', description: '限該門市的 POS 金鑰' },
      personalKeyHeader: { type: 'apiKey', in: 'header', name: 'X-Emoji-Dev-Key', description: '搭配門市金鑰使用的個人開發者金鑰，限本人專用連線，勿存入共用設定。' },
    } },
    paths,
  };
}

export function build() {
  const list = parseDocs();
  return {
    'public/developers/index.html': page('zh', list),
    'public/en/developers/index.html': page('en', list),
    'public/developers/openapi.json': JSON.stringify(openapi(list), null, 2) + '\n',
    count: list.length,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = build();
  for (const [f, body] of Object.entries(out)) {
    if (f === 'count') continue;
    mkdirSync(dirname(join(ROOT, f)), { recursive: true });
    writeFileSync(join(ROOT, f), body);
  }
  console.log(`developers: ${out.count} endpoints`);
}
