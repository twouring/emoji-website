// scripts/test-dev-api.mjs — 開發者 API（KK 2026-12-30）：個人金鑰權限白名單、開發者 MCP、/developers 文件同步與不外洩
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const devKeys = require(join(ROOT, 'lib/dev-keys.js'));
const devMcp = require(join(ROOT, 'lib/dev-mcp.js'));
const server = readFileSync(join(ROOT, 'server.js'), 'utf8');
const read = f => readFileSync(join(ROOT, f), 'utf8');

test('金鑰格式：emk_＋43 字 base64url，前綴 12 字，只存雜湊', () => {
  const k = devKeys.newKey();
  assert.match(k, devKeys.KEY_RE);
  assert.equal(devKeys.prefixOf(k).length, 12);
  assert.equal(devKeys.hash(k).length, 64);
  assert.notEqual(devKeys.hash(k), devKeys.hash(devKeys.newKey()));
  assert.equal(devKeys.cleanName('a\u0000b'.repeat(40)).length, 60);
});

test('金鑰白名單：會員與自己的活動可用，後台／POS／金流／金鑰管理一律擋', () => {
  const ok = [['GET', '/api/events'], ['GET', '/api/events/abc'], ['POST', '/api/events/e1/register'], ['DELETE', '/api/events/e1/register'],
    ['GET', '/api/me/registrations'], ['POST', '/api/me/reservations'], ['DELETE', '/api/me/reservations/r1'], ['GET', '/api/organizer/state'],
    ['POST', '/api/admin/events'], ['GET', '/api/admin/events/e1/regs'], ['POST', '/api/admin/events/e1/check-in'], ['POST', '/api/admin/events/e1/tickets'],
    ['POST', '/api/event-applications'], ['POST', '/api/event-applications/a1/deposit/checkout'], ['GET', '/api/stay/availability'], ['POST', '/api/dev/mcp'], ['POST', '/mcp'], ['GET', '/api/me/payout-account']];
  for (const [m, p] of ok) assert.ok(devKeys.allowed(m, p), `${m} ${p} 應放行`);
  const no = [['GET', '/api/state'], ['GET', '/api/admin/orders'], ['POST', '/api/admin/orders/sessions/x/checkout'], ['GET', '/api/admin/users'],
    ['POST', '/api/admin/system-settings'], ['GET', '/api/admin/sales'], ['POST', '/api/mcp'], ['GET', '/api/me/api-keys'], ['POST', '/api/me/api-keys'],
    ['DELETE', '/api/me/api-keys/k1'], ['PUT', '/api/me/payout-account'], ['POST', '/api/me/entitlements/x/transfer'], ['POST', '/api/me/email/start'],
    ['POST', '/api/me/line-link'], ['POST', '/api/admin/events/e1/integration/key'], ['DELETE', '/api/admin/events/e1/integration/key'],
    ['POST', '/api/admin/events/e1/revenue-share'], ['POST', '/api/admin/events/e1/settlements'], ['POST', '/api/me/plans/checkout'], ['POST', '/api/auth/renew'],
    ['GET', '/api/admin/yan/members'], ['POST', '/api/me/redeem']];
  for (const [m, p] of no) assert.ok(!devKeys.allowed(m, p), `${m} ${p} 應擋下`);
});

test('server：emk_ 金鑰在 auth 內先驗白名單、身分刻意降級（無後台、不能建立活動）', () => {
  const a = server.slice(server.indexOf('async function auth(req, res, next)'), server.indexOf('async function eventSessionOrKey'));
  assert.match(a, /t\.startsWith\('emk_'\)/);
  assert.match(a, /devKeys\.allowed\(req\.method, req\.path\)/);
  const d = server.slice(server.indexOf('async function devKeyAuth'), server.indexOf('function doorAuth'));
  assert.match(d, /super: false, brands: null, can_create_events: false/);
  assert.match(d, /role: host \? 'organizer' : 'invited'/);
  assert.doesNotMatch(d, /is_admin/);
  // 金鑰管理只接受 App 登入 token：用金鑰本身不能再產生金鑰
  assert.match(server, /const memberSessionOnly = \(req, res, next\) => \(!req\.auth\.sub \|\| req\.auth\.dev_key/);
  for (const r of ["app.get('/api/me/api-keys', auth, requireDb, memberSessionOnly", "app.post('/api/me/api-keys', auth, requireDb, memberSessionOnly", "app.delete('/api/me/api-keys/:id', auth, requireDb, memberSessionOnly"]) assert.ok(server.includes(r), r);
  // optionalAuth 也要認得金鑰，否則活動詳情／報名會當成未登入
  const o = server.slice(server.indexOf('async function optionalAuth'), server.indexOf('async function devKeyAuth'));
  assert.match(o, /emk_/);
  // 資料表
  assert.match(server, /for \(const sql of devKeys\.DDL\) await q\(sql\)/);
  assert.match(devKeys.DDL[0], /key_hash TEXT UNIQUE NOT NULL/);
  assert.doesNotMatch(devKeys.DDL.join(' '), /\bkey TEXT\b|plain/);
});

const call = (responses) => { const seen = []; return { seen, fn: async (method, path, body) => { seen.push({ method, path, body }); const r = responses[`${method} ${path.split('?')[0]}`]; return r || { status: 200, data: { ok: true } }; } }; };

test('MCP：initialize／tools/list／通知', async () => {
  const ctx = { member: false, call: call({}).fn, uuid: () => 'u' };
  const init = await devMcp.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, ctx);
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'emoji-dev');
  const list = await devMcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx);
  assert.equal(list.result.tools.length, devMcp.TOOLS.length);
  for (const t of devMcp.TOOLS) { assert.ok(devMcp.RUN[t.name], t.name); assert.equal(t.inputSchema.type, 'object'); assert.ok(t.annotations); }
  assert.equal(await devMcp.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), null);
  assert.equal((await devMcp.handle({ jsonrpc: '2.0', id: 3, method: 'nope' }, ctx)).error.code, -32601);
});

test('MCP：未帶金鑰只能用公開工具；登入工具回 isError 指向 App', async () => {
  const c = call({ 'GET /api/events': { status: 200, data: [{ id: 'e1', slug: 's1', title: 'T', secret: 'x' }] } });
  const ctx = { member: false, call: c.fn, uuid: () => 'u' };
  const pub = await devMcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'events_list', arguments: { lang: 'en' } } }, ctx);
  assert.equal(pub.result.isError, undefined);
  assert.equal(pub.result.structuredContent.events[0].url, 'https://www.emoji.tw/events/s1');
  assert.equal(pub.result.structuredContent.events[0].secret, undefined);
  assert.equal(c.seen[0].path, '/api/events?lang=en');
  const priv = await devMcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'my_registrations', arguments: {} } }, ctx);
  assert.equal(priv.result.isError, true);
  assert.match(priv.result.content[0].text, /app\.emoji\.tw/);
  assert.equal(c.seen.length, 1, '未登入不得呼叫 API');
});

test('MCP：申請場地要 consent、自動帶 request_id；API 錯誤轉 isError', async () => {
  const c = call({ 'POST /api/event-applications': { status: 409, data: { error: '時段已被預約' } } });
  const ctx = { member: true, call: c.fn, uuid: () => 'uuid-1' };
  const no = await devMcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'venue_apply', arguments: { consent: false } } }, ctx);
  assert.equal(no.result.isError, true);
  assert.equal(c.seen.length, 0);
  const r = await devMcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'venue_apply', arguments: { consent: true, visibility: 'private', title: 'x' } } }, ctx);
  assert.equal(r.result.isError, true);
  assert.equal(r.result.content[0].text, '時段已被預約');
  assert.equal(c.seen[0].body.request_id, 'uuid-1');
  assert.equal(c.seen[0].body.registration_mode, 'closed');
});

test('MCP：更新活動先讀自己可管理的活動、只覆寫有帶的欄位', async () => {
  const c = call({ 'GET /api/organizer/state': { status: 200, data: { events: [{ id: 'e1', title: '舊', description: 'd', location: 'L', starts_at: 's', ends_at: 'e', capacity: 10, price_twd: 0, visibility: 'public', status: '報名中', slug: 'x' }] } } });
  const ctx = { member: true, call: c.fn, uuid: () => 'u' };
  const miss = await devMcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'event_update', arguments: { id: 'nope', title: 'n' } } }, ctx);
  assert.equal(miss.result.isError, true);
  await devMcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'event_update', arguments: { id: 'e1', title: '新' } } }, ctx);
  const post = c.seen.find(x => x.method === 'POST');
  assert.equal(post.path, '/api/admin/events');
  assert.deepEqual(post.body, { id: 'e1', slug: 'x', title: '新', description: 'd', location: 'L', starts_at: 's', ends_at: 'e', capacity: 10, price_twd: 0, visibility: 'public', status: '報名中' });
});

test('MCP 路由：/api/dev/mcp 無憑證可進、有憑證走 auth；與 POS MCP 分開', () => {
  assert.ok(server.includes("app.post('/api/dev/mcp', devMcpAuth,"));
  assert.match(server, /const devMcpAuth = \(req, res, next\) => \(req\.headers\.authorization \? auth\(req, res, next\)/);
  assert.ok(server.includes("app.post('/api/mcp', auth,"), 'POS MCP 維持原樣');
  assert.ok(!devKeys.allowed('POST', '/api/mcp'));
});

test('/developers 文件與 docs/API.md 同步（改 API.md 後要重跑 node tools/build-dev-docs.mjs）', async () => {
  const { build } = await import(join(ROOT, 'tools/build-dev-docs.mjs'));
  const out = build();
  for (const f of ['public/developers/index.html', 'public/en/developers/index.html', 'public/developers/openapi.json'])
    assert.equal(read(f), out[f], `${f} 過期：請跑 node tools/build-dev-docs.mjs`);
  assert.ok(out.count > 60, `只收到 ${out.count} 個端點`);
});

test('/developers 不外洩內部資訊與後台 API', () => {
  for (const f of ['public/developers/index.html', 'public/en/developers/index.html', 'public/developers/openapi.json']) {
    const s = read(f);
    assert.doesNotMatch(s, /ADMIN_API_KEY|APP_SECRET|NOTIFY_EMAIL|STRIPE_[A-Z_]*SECRET|_CLIENT_SECRET|agent 金鑰|\/workspace\/|pmk_|sk_live|KK \d|\(KK|（KK/, f);
    assert.doesNotMatch(s, /\/api\/admin\/(orders|sales|registers|users|system-settings|yan|staff|inventory|menu|reservations|accounting|exec)\b/, f);
    assert.doesNotMatch(s, /"\/api\/state"|<code>\/api\/state<\/code>/, f);
    assert.doesNotMatch(s, /\/api\/admin\/events\/(\{id\}|:id)\/(revenue-share|settlements|integration\/key|regs\/[^/]+\/refund|orders\/[^/]+\/refund)/, f);
  }
  const zh = read('public/developers/index.html');
  for (const k of ['https://emoji.tw/mcp', 'emk_', 'POST /api/events/:id/register'.split(' ')[1], '/api/event-applications', '/api/stay/availability', 'app.emoji.tw'])
    assert.ok(zh.includes(k), k);
  assert.match(zh, /<!--SITE_HEADER-->[\s\S]*<!--SITE_FOOTER-->/);
  assert.match(zh, /hreflang="en" href="https:\/\/www\.emoji\.tw\/en\/developers"/);
  const spec = JSON.parse(read('public/developers/openapi.json'));
  assert.equal(spec.openapi, '3.1.0');
  assert.ok(spec.components.securitySchemes.memberKey);
  assert.ok(spec.paths['/api/events/{id}/register'].post);
});

test('會員 App：「我的」有開發者 API 金鑰入口、三語字串、不寫 inline style', () => {
  const m = read('public/m.html');
  assert.match(m, /id="dev-keys" type="button"/);
  assert.match(m, /document\.getElementById\('dev-keys'\)\.onclick=devKeysPage/);
  for (const k of ['devKeys:', 'devKeyOnce:', 'devKeyRevokeQ:']) assert.equal(m.split(k).length - 1, 3, k);
  const fn = m.slice(m.indexOf('function devKeysPage'), m.indexOf('function badgesSec'));
  assert.doesNotMatch(fn, /style=/);
  assert.match(fn, /post\('\/api\/me\/api-keys\/'\+encodeURIComponent\(b\.dataset\.dkDel\),null,'DELETE'\)/);
});

test('中英開發者文件、OpenAPI 與站台摘要分列官網會員和 POS OAuth 入口', () => {
  for (const file of ['public/llms.txt', 'public/llms-full.txt', 'public/developers/index.html', 'public/en/developers/index.html', 'public/developers/openapi.json']) {
    const s = read(file);
    assert.ok(s.includes('https://www.emoji.tw/developers'), file);
    assert.ok(s.includes('https://emoji.tw/mcp'), file);
    assert.ok(s.includes('https://pos.emoji.tw/mcp'), file);
    assert.ok(s.includes('OAuth'), file);
    assert.doesNotMatch(s, /\/api\/(dev\/)?mcp|https:\/\/www\.emoji\.tw\/mcp|X-Emoji-(Dev-Key|Member)|staff_pin|personalKeyHeader|storeKey/i, file);
    if (file.endsWith('.html')) {
      const access = s.slice(s.indexOf('<h2 id="mcp">'), s.indexOf('<h2 id="auth">'));
      for (const n of [6, 19, 39, 47]) assert.ok(access.includes(n + ' '), file + ' ' + n);
      assert.doesNotMatch(access, /(?:26|20) (?:tools|項)/, file);
      assert.match(access, /四位數員工識別碼|four-digit staff PIN/, file);
    }
  }
  const spec = JSON.parse(read('public/developers/openapi.json'));
  assert.equal(spec.servers[0].url, 'https://www.emoji.tw');
  const mcp = spec.paths['/mcp'];
  assert.deepEqual(mcp.servers, [{ url: 'https://emoji.tw' }]);
  assert.ok(mcp.post.description.includes('tools/list') && mcp.post.description.includes('tools/call'));
  assert.deepEqual(mcp.post.security, [{}, { memberKey: [] }]);
  assert.deepEqual(spec['x-pos-mcp'], {
    url: 'https://pos.emoji.tw/mcp', scope: 'pos', authorizationServer: 'https://sso.emoji.tw',
    resourceMetadata: 'https://pos.emoji.tw/.well-known/oauth-protected-resource/mcp',
  });
  assert.ok(mcp.post.responses[202] && mcp.get.responses[405] && mcp.delete.responses[204]);
});
