import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import security from '../lib/security.js';
import menuContent from '../lib/menu-content.js';
import adminKey from '../lib/admin-key.js';
import posMember from '../lib/pos-member.js';
import posMcp from '../lib/pos-mcp.js';
import posStaff from '../lib/pos-staff.js';

const userId = 'member-a', venue = 'CAFE';
const base = { userId, venue, action: 'status' };
const empty = { linked: false, id: null, can_edit: false, venue };

test('拒絕沒有會員、未知店別或操作，以及非配對操作帶識別碼', async () => {
  for (const invalid of [{ userId: null }, { userId: '' }, { venue: 'ANY' }, { action: 'update' },
    { pin: '0123' }, { action: 'unlink', pin: '0123' }, { action: 'link', pin: 1234 },
    { action: 'link', pin: ' 1234' }, { action: 'link', pin: '123' }]) {
    const r = await posMember.manage({ ...base, ...invalid });
    assert.ok([400, 403].includes(r.status));
    assert.deepEqual(Object.keys(r.data), ['error']);
  }
  assert.equal(await posMember.resolve(null, userId, 'ANY'), null);
});

test('查詢與解除只依本會員和本店，回傳欄位不含憑證或個資', async () => {
  const q = async (sql, params) => {
    assert.deepEqual(params, [userId, venue]);
    return { rows: [{ id: 'staff-a', name: '小花', role: '內容管理員', pin: '0123' }] };
  };
  assert.deepEqual(await posMember.manage({ ...base, q }), { status: 200,
    data: { linked: true, id: 'staff-a', can_edit: true, venue } });
  assert.deepEqual(await posMember.manage({ ...base, q, action: 'unlink' }), { status: 200, data: empty });
});

test('配對沿用品牌識別碼鎖，已鎖定時仍可查詢', async t => {
  t.after(() => posMcp.pinOk(venue));
  let attempts = 0;
  const staffByPin = async (pin, store) => {
    attempts++;
    assert.equal(pin, '0231');
    assert.equal(store, venue);
    return null;
  };
  const link = () => posMember.manage({ ...base, action: 'link', pin: '0231', staffByPin });
  for (let i = 0; i < 10; i++) assert.equal((await link()).status, 403);
  assert.equal((await link()).status, 429);
  assert.equal(attempts, 10);
  assert.equal(posMcp.pinLocked('BAR'), 0);
  assert.deepEqual((await posMember.manage({ ...base, q: async () => ({ rows: [] }) })).data, empty);
});

test('實際 MCP 與 REST middleware 保持會員、品牌與員工一致，每次重查職務', async () => {
  const src = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const extract = name => {
    const start = src.indexOf(`async function ${name}(`);
    assert.ok(start !== -1);
    return src.slice(start, src.indexOf('\n}', start) + 2);
  };
  const routes = {};
  const app = { get() {}, delete() {}, post(path, ...handlers) { routes[path] = handlers.at(-1); } };
  const secret = 'fixture-only';
  const staff = { id: 'staff-a', name: '小花', role: '內容管理員', active: true };
  const q = async (sql, [id, store]) => {
    if (sql.includes('FROM users')) return { rows: [userId, 'member-b'].includes(id) ? [{ sub: id }] : [] };
    if (sql.includes('FROM pos_member_links')) return { rows: staff.active && id === userId && store === venue ? [staff] : [] };
    if (sql.includes('SELECT role FROM pos_staff')) return { rows: staff.active && id === staff.id ? [staff] : [] };
    throw Error('unexpected test query');
  };
  const ctx = {
    app, q, posMcp, posMember, posOauth: { authorize: async (_q, _s, token) =>
      token === 'pos-access' && staff.active ? { venue, staff, userId } : null }, menuContent, SECRET: secret, POS_MCP_KEY_VERSION: 'v1',
    isAdminApiKey: adminKey.isAdminApiKey, ADMIN_API_KEY: '', pool: {}, dbReady: true, PORT: 1234,
    requireDb() {}, wrap: fn => fn, sessionAuth: async () => null,
    verifyToken: token => security.verifyToken(token, secret),
    staffByPin: async () => { throw Error('linked staff must not fall back to PIN'); },
  };
  const mcp = src.slice(src.indexOf('function mixedMcpHeaders('), src.indexOf('/* ---- POS MCP end ----'));
  vm.runInNewContext([src.match(/^const isMcpPath = .*;$/m)[0], src.match(/^const FOOD_API = .*;$/m)[0], extract('auth'), extract('contentEditor'),
    extract('managerOrAdmin'), mcp].join('\n'), ctx);
  const session = (fields, options) => security.signToken({ sub: userId, role: 'admin', super: true, ...fields }, secret, options);
  const brand = v => 'Bearer ' + posMcp.keyFor(v, secret);
  const headers = { authorization: brand(venue), 'x-pos-access': 'pos-access', 'x-pos-staff': staff.id };
  const run = async (path, h, body = {}) => {
    const req = { path, posAccess: { grant: { userId, venue } }, headers: h, method: 'POST', get: name => h[name.toLowerCase()], body };
    const res = { code: 200, set() { return this; }, status(n) { this.code = n; return this; }, json(d) { this.data = d; } };
    const next = err => { if (err) throw err; };
    if (path !== '/api/mcp/staff-link') await ctx.auth(req, res, next);
    if (res.code === 200) {
      if (routes[path]) await routes[path](req, res);
      else await (path.includes('/staff') ? ctx.managerOrAdmin : ctx.contentEditor)(req, res, next);
    }
    return { status: res.code, data: res.data, req };
  };
  const path = '/api/admin/menu/items';
  const link = args => run('/api/mcp/staff-link', {}, { action: 'status', venue, ...args });
  // Exercise the link handler after the POS bearer middleware.
  assert.equal((await link()).data.id, 'staff-a');
  assert.equal((await link({ venue: 'BAR' })).status, 403);
  assert.equal((await link({ action: 'link' })).status, 400);
  for (const token of [undefined, 'invalid', session({}, { now: 1 }), session({}, { purpose: 'sso' }),
    session({ operator_staff_id: staff.id }), session({ sub: 'deleted' })]) {
    assert.equal((await run(path, { ...headers, 'x-pos-access': token })).status, 401);
  }
  for (const other of [{ authorization: brand('BAR') }, { 'x-emoji-member': session({ sub: 'member-b' }) },
    { 'x-pos-staff': 'staff-b' }, { 'x-pos-staff': undefined }]) {
    assert.equal((await run(path, { ...headers, ...other })).status, 403);
  }
  const { req, status } = await run(path, headers, { operator_id: 'staff-b' });
  assert.equal(status, 200);
  assert.equal(req.auth.super, false);
  assert.equal(req.auth.sub, 'staff:staff-a');
  assert.equal(req.auth.pin_operator.id, staff.id);
  assert.equal(req.body.operator_id, staff.id);
  assert.equal((await run('/api/admin/staff', headers)).status, 403);
  staff.role = '店長';
  assert.equal((await run('/api/admin/staff', headers)).status, 200);
  for (const field of ['x-staff-pin', 'x-manager-pin']) {
    assert.equal((await run(path, { ...headers, [field]: '0123' })).status, 400);
  }
  assert.equal((await run(path, headers, { operator_pin: '0123' })).status, 400);

  // Route MCP's loopback call to the actual REST auth checks without a network or a sale.
  const writes = [];
  ctx.fetch = async (url, opts) => {
    assert.equal(opts.redirect, 'error');
    assert.equal(url, 'http://127.0.0.1:1234/api/admin/menu/items/tea/photo');
    const h = Object.fromEntries(new Headers(opts.headers));
    const r = await run(new URL(url).pathname, h, JSON.parse(opts.body));
    if (r.status === 200) writes.push([r.req.auth.operator_staff_id, r.req.body.venue]);
    return { status: r.status, json: async () => r.data || { ok: true } };
  };
  const call = vm.runInNewContext("posMcpCall(key, { 'X-Pos-Access': 'pos-access', 'X-Pos-Staff': 'staff-a' })",
    Object.assign(ctx, { key: posMcp.keyFor(venue, secret) }));
  const photo = async args => (await posMcp.handle({
    id: 1, jsonrpc: '2.0', method: 'tools/call', params: { name: 'pos_menu_photo',
      arguments: { item_id: 'tea', image_base64: 'fixture', ...args } },
  }, { call, venue })).result;
  assert.ok(!(await photo()).isError);
  assert.equal((await photo({ staff_pin: '0123' })).isError, true);
  staff.role = '店員';
  assert.equal((await photo()).isError, true);
  staff.role = '店長';
  staff.active = false;
  assert.equal((await photo()).isError, true);
  staff.active = true;
  staff.id = 'staff-b';
  assert.equal((await photo()).isError, true);
  assert.deepEqual(writes, [['staff-a', 'CAFE']]);
});

// Opt in with POS_MEMBER_TEST_PGBIN=/path/to/postgresql/16/bin. Always start
// a disposable, Unix-socket-only cluster. Never use an application database.
const bin = process.env.POS_MEMBER_TEST_PGBIN;
test('PostgreSQL 配對、並行更新、跨店和撤銷', { skip: !bin }, async t => {
  const { default: pg } = await import('pg');
  const dir = mkdtempSync('/tmp/pos-member-test-');
  const data = join(dir, 'data');
  const run = (cmd, args) => execFileSync(join(bin, cmd), args, { cwd: dir, env: { LC_ALL: 'C' } });
  let started = false;
  let pool;
  t.after(async () => {
    if (pool) await pool.end();
    if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  });
  run('initdb', ['-D', data, '-U', 'pos_test', '-E', 'UTF8', '--auth-local=trust', '--auth-host=reject', '--no-sync']);
  run('pg_ctl', ['-D', data, '-l', join(dir, 'server.log'), '-o', `-F -h '' -k ${dir} -p 55634`, '-w', 'start']);
  started = true;
  pool = new pg.Pool({ host: dir, port: 55634, database: 'postgres', user: 'pos_test', ssl: false });
  const q = pool.query.bind(pool);
  await q(`CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE pos_staff(id TEXT PRIMARY KEY, name TEXT, role TEXT, active BOOLEAN, pin TEXT, venues TEXT);
    INSERT INTO users VALUES ('member-a'), ('member-b');
    INSERT INTO pos_staff VALUES
      ('a', '小花', '店長', true, '0123', 'CAFE'),
      ('b', '小白', '店員', true, '0123', 'BAR'),
      ('c', '小明', '內容管理員', true, '4567', null),
      ('d', '小黑', '店長', false, '8901', 'CAFE');`);
  await Promise.all(Array.from({ length: 6 }, () => posMember.init(q)));
  const staffByPin = async (pin, store) => posStaff.pinMatch(
    (await q('SELECT * FROM pos_staff WHERE pin=$1 AND active', [pin])).rows, store);
  const call = (action, params) => posMember.manage({ ...base, q, staffByPin, action, ...params });
  const link = (pin, params) => call('link', { pin, ...params });
  const status = async params => (await call('status', params)).data;
  const other = { userId: 'member-b' };
  const bar = { venue: 'BAR' };

  assert.deepEqual(await status(), empty);
  assert.equal((await link('8901')).status, 403);
  assert.equal((await link('0123', { venue: 'REST' })).status, 403);
  assert.deepEqual((await link('0123')).data, { linked: true, id: 'a', can_edit: true, venue });
  assert.equal((await link('0123')).status, 200);
  assert.deepEqual(await posMember.resolve(q, userId, venue), { id: 'a', name: '小花', role: '店長' });
  assert.equal((await link('0123', other)).status, 409);
  assert.equal((await link('4567')).status, 409);
  assert.equal((await link('0001')).status, 403);
  assert.equal((await status()).id, 'a');
  assert.deepEqual(await status(other), empty);
  assert.deepEqual((await link('0123', bar)).data, { linked: true, id: 'b', can_edit: false, venue: 'BAR' });
  await call('unlink', other);
  await q("UPDATE pos_staff SET role='店員', pin=pin, active=true, venues=venues WHERE id='a'");
  assert.deepEqual(await status(), { linked: true, id: 'a', can_edit: false, venue });
  await q("UPDATE pos_staff SET role='內容管理員' WHERE id='a'");
  assert.equal((await status()).can_edit, true);

  for (const change of ["active=false", "pin='1972'", "venues='STAY'"]) {
    await q(`UPDATE pos_staff SET ${change} WHERE id='a'`);
    assert.deepEqual(await status(), empty);
    await q("UPDATE pos_staff SET active=true, pin='0123', venues='CAFE' WHERE id='a'");
    assert.deepEqual(await status(), empty);
    assert.equal((await link('0123')).status, 200);
  }
  await call('unlink');
  assert.equal((await status(bar)).id, 'b');
  assert.deepEqual(await status(), empty);

  // Change after initial verification. Reused or now-ambiguous PIN must fail.
  const stale = await staffByPin('0123', venue);
  await q("UPDATE pos_staff SET pin='0123', active=true WHERE id='d'");
  assert.equal((await link('0123', { staffByPin: async () => stale })).status, 403);
  await q("UPDATE pos_staff SET pin='8123' WHERE id='a'");
  assert.equal((await link('0123', { staffByPin: async () => stale })).status, 403);
  assert.deepEqual(await status(), empty);

  const compete = await Promise.all([link('4567'), link('4567', other)]);
  assert.deepEqual(compete.map(r => r.status).sort(), [200, 409]);
  const winner = compete[0].status === 200 ? {} : other;
  assert.equal((await status(winner)).id, 'c');
  await q("DELETE FROM pos_staff WHERE id='c'");
  assert.deepEqual(await status(winner), empty);
  const swap = await Promise.all([link('8123'), link('0123')]);
  assert.deepEqual(swap.map(r => r.status).sort(), [200, 409]);
  await q("DELETE FROM users WHERE id='member-a'");
  assert.equal((await q('SELECT * FROM pos_member_links')).rows.length, 0);
});
