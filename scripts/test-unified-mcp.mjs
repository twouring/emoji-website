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
const both = { ...bearer(cafe), 'X-Emoji-Dev-Key': member };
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

test('工具目錄逐次依憑證決定，匿名 6、會員 19、品牌或總公司 26、雙憑證 39', async t => {
  const { send } = await server(t);
  const publicNames = ['events_list', 'event_get', 'venue_schedule', 'stay_availability', 'venue_fee_quote', 'reservation_slots'];
  const memberNames = dev.TOOLS.map(x => x.name);
  const posNames = pos.TOOLS.map(x => x.name);
  for (const [headers, count, expected] of [
    [bearer(member), 19, memberNames],
    [bearer(cafe), 26, [...publicNames, ...posNames]],
    [bearer(admin), 26, [...publicNames, ...posNames]],
    [both, 39, [...memberNames, ...posNames]],
    [{}, 6, publicNames],
  ]) {
    const { status, data } = await send(rpc('tools/list'), headers);
    assert.equal(status, 200);
    assert.equal(data.result.tools.length, count);
    assert.deepEqual(data.result.tools.map(x => x.name).sort(), [...expected].sort());
  }
});

test('錯誤憑證、錯置會員金鑰及不完整員工配對都拒絕，不能直接呼叫未授權工具', async t => {
  const { send, calls } = await server(t);
  for (const [headers, status] of [
    [bearer(devKeys.newKey()), 401],
    [bearer(pos.keyFor('CAFE', 'different-test-secret')), 401],
    [{ ...bearer(cafe), 'X-Emoji-Dev-Key': devKeys.newKey() }, 401],
    [{ 'X-Emoji-Dev-Key': member }, 400],
    [{ ...bearer(member), 'X-Emoji-Dev-Key': member }, 400],
    [{ ...bearer(cafe), 'X-Emoji-Member': 'member-session' }, 403],
    [{ ...bearer(cafe), 'X-Pos-Staff': 'staff-1' }, 403],
  ]) assert.equal((await send(rpc('tools/list'), headers)).status, status);
  for (const [headers, name] of [
    [{}, 'whoami'], [bearer(member), 'pos_sales'], [bearer(cafe), 'my_reservations'], [bearer(admin), 'whoami'],
  ]) {
    const { data } = await send(tool(name, { venue: 'CAFE' }), headers);
    assert.equal(data.error.code, -32602);
  }
  assert.deepEqual(calls, []);
});

test('混合批次的會員與 POS 請求分開帶憑證，品牌金鑰鎖定原店', async t => {
  const { send, calls } = await server(t);
  const { data } = await send([tool('whoami'), tool('pos_sales', { venue: 'BAR' }, 2)], both);
  assert.equal(data[0].result.structuredContent.ok, true);
  assert.equal(data[1].result.structuredContent.venue, 'CAFE');
  assert.equal(calls.length, 2);
  const web = calls.find(c => c.pathname === '/api/auth/session');
  const sale = calls.find(c => c.pathname === '/api/admin/sales');
  assert.equal(web.headers.get('authorization'), 'Bearer ' + member);
  assert.equal(sale.headers.get('authorization'), 'Bearer ' + cafe);
  assert.equal(sale.searchParams.get('venue'), 'CAFE');
  for (const { headers } of calls) assert.equal(headers.has('x-emoji-dev-key'), false);
});

test('員工配對限指定品牌的 POS 操作，不得用於會員查詢或帶到公開 API', async t => {
  const { send, calls } = await server(t);
  const identity = { 'X-Emoji-Member': 'member-session', 'X-Pos-Staff': 'staff-1' };
  const paired = { ...bearer(cafe), ...identity };
  const { data } = await send([tool('events_list'), tool('pos_sales', {}, 2), tool('whoami', {}, 3)], paired);
  assert.equal(data[0].result.structuredContent.count, 0);
  assert.equal(data[1].result.structuredContent.venue, 'CAFE');
  assert.equal(data[2].error.code, -32602);
  assert.equal(calls.length, 2);
  const web = calls.find(c => c.pathname === '/api/events');
  const sale = calls.find(c => c.pathname === '/api/admin/sales');
  assert.equal(web.headers.has('authorization'), false);
  for (const [header, value] of Object.entries(identity)) {
    assert.equal(web.headers.has(header), false);
    assert.equal(sale.headers.get(header), value);
  }
  for (const key of [admin, member])
    assert.equal((await send(rpc('tools/list'), { ...bearer(key), ...identity })).status, 403);
});

test('MCP 菜單照片超過一般 JSON 限制仍可傳送，超過 8 MiB 的請求拒絕', async t => {
  const { send, calls } = await server(t);
  const photo = size => tool('pos_menu_photo', { item_id: 'tea', staff_pin: '1234', image_base64: 'A'.repeat(size) });
  const accepted = await send(photo(512 * 1024), bearer(cafe));
  assert.equal(accepted.status, 200);
  assert.equal(accepted.data.result.structuredContent.ok, true);
  assert.equal(calls[0].pathname, '/api/admin/menu/items/tea/photo');
  assert.equal(calls[0].body.image_base64.length, 512 * 1024);
  assert.equal(calls[0].headers.get('x-staff-pin'), '1234');
  assert.equal((await send(photo(8 * 1024 * 1024), bearer(cafe))).status, 413);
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
