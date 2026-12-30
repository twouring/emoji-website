// Run the real Express middleware and MCP handlers. Only PostgreSQL, Stripe
// and the downstream web/POS API calls are replaced with local doubles.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(resolve(root, 'server.js'));
const devKeys = require('./lib/dev-keys');
const dev = require('./lib/dev-mcp');
const pos = require('./lib/pos-mcp');
const secret = 'test-only-unified-mcp-secret';
const admin = 'test-only-admin-key-for-unified-mcp';
const cafe = pos.keyFor('CAFE', secret);
const member = devKeys.newKey();
const bearer = key => ({ Authorization: 'Bearer ' + key });
const access = 'epos_a_' + 'a'.repeat(43);
const store = { Host: 'pos.emoji.tw', ...bearer(access) };
const rpc = (method, params = {}, id = 1) => ({ jsonrpc: '2.0', id, method, params });
const tool = (name, args = {}, id) => rpc('tools/call', { name, arguments: args }, id);
const note = { jsonrpc: '2.0', method: 'notifications/initialized' };

async function server(t) {
  const calls = [];
  const user = { id: 'member-1', name: '會員', email: 'member@example.test' };
  const query = async (sql, [arg] = []) => {
    if (sql.includes('FROM member_api_keys WHERE key_hash=$1'))
      return { rows: arg === devKeys.hash(member) ? [{ id: 'key-1', user_id: user.id }] : [] };
    if (sql.includes('FROM users WHERE id=$1')) return { rows: arg === user.id ? [user] : [] };
    if (sql.includes('FROM event_hosts')) return { rows: [{ allowed: false }] };
    if (sql.startsWith('UPDATE member_api_keys SET last_used_at')) return { rows: [] };
    throw new Error('Unexpected query in MCP test: ' + sql);
  };
  const module = { exports: {} };
  const env = {
    NODE_ENV: 'test', APP_SECRET: secret, ADMIN_API_KEY: admin, DATABASE_URL: 'unused',
    STRIPE_SECRET_KEY: 'stub', STRIPE_WEBHOOK_SECRET: 'stub', GOOGLE_CLIENT_ID: 'stub',
    PUBLIC_ORIGIN: 'https://www.emoji.tw', ACCESS_QR_SECRET: 'stub', ACCESS_DOOR_SECRET: 'stub',
  };
  const context = vm.createContext({
    require(name) {
      if (name === './lib/pos-oauth') return { ...require(name), authorize: async (_q, _s, token) =>
        token === access ? { venue: 'CAFE', userId: user.id, staff: { id: 'staff-1' } } : null };
      if (name === 'pg') return { Pool: class { query = query; } };
      if (name === 'stripe') return class {};
      return require(name);
    },
    module, __dirname: root, process: { env }, Buffer, URL, URLSearchParams, AbortSignal, Date,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
    async fetch(url, { method, headers, body }) {
      const { origin, pathname, searchParams } = new URL(url);
      assert.equal(origin, 'http://127.0.0.1:8080');
      calls.push({ method, pathname, searchParams, headers: new Headers(headers), body: body && JSON.parse(body) });
      return Response.json({ ok: true });
    },
  });
  new vm.Script(readFileSync(resolve(root, 'server.js'), 'utf8') + '\ndbReady = true;').runInContext(context);
  const listener = module.exports.app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => new Promise(done => { listener.close(done); listener.closeAllConnections(); }));

  // The apex redirect checks the actual Host header. Never follow redirects in this test.
  function send(body, headers = {}, path = '/mcp', method = 'POST') {
    return new Promise((accept, reject) => {
      const req = request({
        hostname: '127.0.0.1', port: listener.address().port, path, method,
        headers: { Host: 'emoji.tw', 'Content-Type': 'application/json', ...headers },
      }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString();
          try {
            const data = res.headers['content-type']?.includes('application/json') ? JSON.parse(text) : text;
            accept({ status: res.statusCode, headers: res.headers, data });
          } catch (err) { reject(err); }
        });
      });
      req.on('error', reject);
      req.end(JSON.stringify(body));
    });
  }
  return { send, calls };
}

test('emoji.tw/mcp 直接處理握手、通知與批次，其他路徑保留 www 轉址', async t => {
  const { send } = await server(t);
  const redirect = await send(undefined, {}, '/developers?ref=mcp', 'GET');
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.location, 'https://www.emoji.tw/developers?ref=mcp');
  const get = await send(undefined, {}, '/mcp', 'GET');
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, 'POST, DELETE');
  assert.equal((await send(undefined, {}, '/mcp', 'DELETE')).status, 204);
  const init = await send(rpc('initialize', { protocolVersion: '2025-03-26' }));
  assert.equal(init.status, 200);
  assert.equal(init.headers['cache-control'], 'no-store');
  assert.ok(init.headers['mcp-session-id']);
  assert.equal(init.data.result.serverInfo.name, 'emoji');
  assert.equal(init.data.result.protocolVersion, '2025-03-26');
  assert.ok(init.data.result.capabilities.tools);
  assert.equal((await send(note)).status, 202);
  assert.equal((await send([note, note])).status, 202);
  const batch = await send([rpc('ping'), note, rpc('tools/list', {}, 2)]);
  assert.deepEqual(batch.data.map(x => x.id), [1, 2]);
  assert.deepEqual(batch.data[0].result, {});
  assert.equal(batch.data[1].result.tools.length, 6);
});

test('官網只提供公開或會員工具，POS 必須獨立授權', async t => {
  const { send, calls } = await server(t);
  const list = rpc('tools/list');
  const web = (await send(list, bearer(member))).data.result.tools;
  assert.deepEqual(web.map(t => t.name), dev.TOOLS.map(t => t.name));
  const staff = (await send(list, store)).data.result.tools;
  assert.equal(staff.length, 39);
  assert.deepEqual(staff.map(t => t.name), pos.TOOLS.filter(t => !t.name.startsWith('pos_admin_') || t.name === 'pos_admin_access').map(t => t.name));
  assert.doesNotMatch(JSON.stringify(staff), /staff_pin|manager_pin|輸入識別碼/);
  assert.equal((await send(rpc('initialize'), store)).data.result.serverInfo.name, 'emoji-pos');
  for (const key of [cafe, member, admin, null]) {
    const r = await send(list, { Host: store.Host, ...(key && bearer(key)) });
    assert.equal(r.status, 401);
    assert.match(r.headers['www-authenticate'], /pos\.emoji\.tw\/\.well-known\/oauth-protected-resource\/mcp/);
  }
  for (const key of [cafe, admin, access]) assert.ok([401, 403].includes((await send(list, bearer(key))).status));
  for (const h of [store, bearer(member)]) {
    for (const k of ['X-Emoji-Dev-Key', 'X-Emoji-Member', 'X-Pos-Staff', 'X-Staff-Pin'])
      assert.equal((await send(list, { ...h, [k]: 'invalid' })).status, 400);
    const mix = [tool(h === store ? web[0].name : 'pos_status'), note, tool('constructor', {}, 2)];
    assert.deepEqual((await send(mix, h)).data.map(r => r.error.code), [-32602, -32602]);
  }
  assert.equal(calls.length, 0);
});

test('OAuth discovery 在正確子網域，POS 只轉送本店已驗證身分', async t => {
  const { send, calls } = await server(t);
  const meta = await send(undefined, { Host: store.Host }, '/.well-known/oauth-protected-resource/mcp', 'GET');
  assert.equal(meta.data.resource, 'https://pos.emoji.tw/mcp');
  const auth = await send(undefined, { Host: 'sso.emoji.tw' }, '/.well-known/oauth-authorization-server', 'GET');
  assert.equal(auth.data.authorization_endpoint, 'https://sso.emoji.tw/oauth/pos/authorize');
  const invalid = [tool('pos_status', { venue: 'BAR' }), tool('pos_menu_save', { staff_pin: '0123' }),
    tool('pos_call', { method: 'POST', path: '/api/admin/staff', body: { operator_pin: '0000' } }),
    tool('pos_call', { method: 'GET', path: '/api/admin/staff/verify' })];
  for (const r of (await send(invalid, store)).data) assert.equal(r.error.code, -32602);
  assert.equal(calls.length, 0);
  const r = await send(tool('pos_call', { method: 'GET', path: '/api/admin/menu/items' }), store);
  assert.ok(!r.data.result.isError);
  assert.equal(calls[0].headers.get('authorization'), bearer(cafe).Authorization);
  assert.equal(calls[0].headers.get('x-pos-access'), access);
  assert.equal(calls[0].headers.get('x-pos-staff'), 'staff-1');
  assert.equal(calls[0].searchParams.get('venue'), 'CAFE');
  assert.equal((await send({ action: 'link', venue: 'CAFE' }, store, '/api/mcp/staff-link')).status, 400);
  assert.equal((await send({ action: 'status', venue: 'BAR' }, store, '/api/mcp/staff-link')).status, 403);
});

test('MCP 菜單照片超過一般 JSON 限制仍可傳送，超過 8 MiB 的請求拒絕', async t => {
  const { send, calls } = await server(t);
  const photo = size => tool('pos_menu_photo', { item_id: 'tea', image_base64: 'A'.repeat(size) });
  const accepted = await send(photo(512 * 1024), store);
  assert.equal(accepted.status, 200);
  assert.equal(accepted.data.result.structuredContent.ok, true);
  assert.equal(calls[0].pathname, '/api/admin/menu/items/tea/photo');
  assert.equal(calls[0].body.image_base64.length, 512 * 1024);
  assert.equal(calls[0].headers.get('x-staff-pin') || '', '');
  assert.equal((await send(photo(8 * 1024 * 1024), store)).status, 413);
  assert.equal(calls.length, 1);
});

test('原有開發者及 POS 端點保留原工具目錄', async t => {
  const { send } = await server(t);
  for (const [host, path, headers, tools] of [
    ['www.emoji.tw', '/api/dev/mcp', {}, dev.TOOLS],
    ['pos.emoji.tw', '/api/mcp', bearer(cafe), pos.TOOLS],
  ]) {
    const { status, data } = await send(rpc('tools/list'), { Host: host, ...headers }, path);
    assert.equal(status, 200);
    assert.deepEqual(data.result.tools.map(t => t.name).sort(), tools.map(t => t.name).sort());
  }
});
