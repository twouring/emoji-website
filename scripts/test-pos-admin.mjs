// POS_MEMBER_TEST_PGBIN=/path/to/postgresql/16/bin node --test scripts/test-pos-admin.mjs
// Exercise the actual Express middleware against disposable, Unix-socket-only PostgreSQL.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import pg from 'pg';
import posMember from '../lib/pos-member.js';
import posOauth from '../lib/pos-oauth.js';
import security from '../lib/security.js';

const root = new URL('../', import.meta.url);
const use = createRequire(new URL('server.js', root));
const bin = process.env.POS_MEMBER_TEST_PGBIN;
const secret = 'test-only-pos-admin-fixture';
const hermes = { client_id: 'twouring-hermes-pos', redirect_uri: 'https://hermes.twouring.com/portal-api/oauth/callback' };
const verifier = 'x'.repeat(64);
const venue = 'CAFE';
const save = 'pos_admin_announcement_save';
const list = 'pos_admin_announcements';
const announcement = { title: '測試通知', content: '測試內容', type: '重大事項', date: '2026-12-30' };

async function fixture(t) {
  const dir = mkdtempSync('/tmp/pos-admin-');
  const db = join(dir, 'cluster');
  const run = (name, args) => execFileSync(join(bin, name), args, { cwd: dir, env: { LC_ALL: 'C' } });
  let started = false, pool, listener, origin;
  t.after(async () => {
    if (listener) {
      listener.closeAllConnections();
      listener.close();
    }
    if (pool) await pool.end();
    if (started) run('pg_ctl', ['-D', db, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  });
  run('initdb', ['-D', db, '-U', 'test', '-E', 'UTF8', '--auth-local=trust', '--auth-host=reject', '--no-sync']);
  run('pg_ctl', ['-D', db, '-l', join(dir, 'log'), '-o', `-F -h '' -k ${dir} -p 55639`, '-w', 'start']);
  started = true;
  pool = new pg.Pool({ host: dir, port: 55639, user: 'test', database: 'postgres', ssl: false });
  const q = pool.query.bind(pool);
  await q(`CREATE TABLE users(id text PRIMARY KEY, name text, email text, is_admin boolean, admin_brand text,
      outreach_access boolean, phone text, phone_e164 text, member_tag text, created_at timestamptz DEFAULT now());
    CREATE TABLE pos_staff(id text PRIMARY KEY, name text, role text, active boolean, pin text, venues text, note text,
      created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    CREATE TABLE admin_logs(id text PRIMARY KEY, actor text, method text, path text, summary text, status integer);
    CREATE TABLE pos_logs(id text PRIMARY KEY, venue text, actor text, operator_id text, operator_name text,
      action text, detail text, method text, path text);
    CREATE TABLE events(id text PRIMARY KEY, owner_id text, slug text, title text, description text, location text,
      starts_at timestamptz, ends_at timestamptz, capacity integer, price_twd integer, visibility text, status text,
      translations jsonb, tickets jsonb, created_at timestamptz DEFAULT now());
    CREATE TABLE event_activity(id serial PRIMARY KEY, event_id text, registration_id text, actor_id text, action text);
    CREATE TABLE event_wallet_issues(event_id text,updated_at timestamptz);
    CREATE TABLE event_webhooks(id text, event_id text, state text, events jsonb);
    CREATE TABLE event_hosts(event_id text, email text, can_manage boolean);
    CREATE TABLE entitlements(id text PRIMARY KEY, user_id text, plan text, source text, source_id text,
      purchased_at timestamptz, activated_at timestamptz, starts_at timestamptz, ends_at timestamptz, transferred_from text);
    CREATE TABLE updates(id text PRIMARY KEY, title text, content text, type text, visible_to text DEFAULT 'all', published_at date);
    INSERT INTO users(id,name,email,is_admin,admin_brand) VALUES
      ('hq','Admin','hq@example.test',true,null),
      ('store','Store','store@example.test',true,'CAFE'),
      ('staff','Staff','staff@example.test',false,null),
      ('owner','Owner','owner@example.test',false,null);
    UPDATE users SET phone='0912345678' WHERE id='staff';
    INSERT INTO pos_staff(id,name,role,active,pin,venues) VALUES
      ('a','Operator A','店員',true,'0123','CAFE'),
      ('b','Operator B','店長',true,'0123','BAR'),
      ('c','Operator C','店長',true,'2222','CAFE'),
      ('d','Operator D','店員',true,'3333','CAFE');`);
  await posMember.init(q);
  await posOauth.init(q);

  const env = { NODE_ENV: 'test', APP_SECRET: secret, DATABASE_URL: 'unused', SUPER_ADMIN_EMAIL: 'owner@example.test',
    STRIPE_SECRET_KEY: 'stub', STRIPE_WEBHOOK_SECRET: 'stub', GOOGLE_CLIENT_ID: 'stub', PUBLIC_ORIGIN: 'https://www.emoji.tw',
    ACCESS_QR_SECRET: 'stub', ACCESS_DOOR_SECRET: 'stub' };
  const module = { exports: {} };
  const calls = [];
  const ctx = vm.createContext({
    require(name) {
      if (name === 'pg') return { Pool: class { constructor() { return pool; } } };
      if (name === 'stripe') return class {};
      return use(name);
    },
    module, __dirname: root.pathname, process: { env }, Buffer, URL, URLSearchParams, AbortSignal, Date,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
    fetch(url, options) {
      const request = new URL(url);
      assert.equal(request.origin, 'http://127.0.0.1:8080');
      assert.equal(options.redirect, 'error');
      calls.push(request.pathname);
      return fetch(origin + request.pathname + request.search, options);
    },
  });
  new vm.Script(readFileSync(new URL('server.js', root), 'utf8') + '\ndbReady = true;').runInContext(ctx);
  listener = module.exports.app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  origin = 'http://127.0.0.1:' + listener.address().port;
  async function request(path, { user = 'hq', form, json, token, extra, status = 200 } = {}) {
    const headers = token ? { 'x-forwarded-host': 'pos.emoji.tw', authorization: 'Bearer ' + token } :
      { 'x-forwarded-host': 'sso.emoji.tw', origin: 'https://sso.emoji.tw',
        cookie: 'emoji_sso=' + security.signToken({ sub: user }, secret, { purpose: 'sso' }) };
    if (json) headers['content-type'] = 'application/json';
    const res = await fetch(origin + path, { method: form || json ? 'POST' : 'GET', redirect: 'manual',
      headers: { ...headers, ...extra }, body: json ? JSON.stringify(json) : form ? new URLSearchParams(form) : undefined });
    assert.equal(res.status, status, path.split('?')[0]);
    return res.headers.get('content-type')?.includes('json') ? res.json() : res.text();
  }
  async function consent(user, eligible, client = hermes) {
    const params = new URLSearchParams({ ...client, state: 'fixture', response_type: 'code', scope: 'pos', venue,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    const page = await request('/oauth/pos/authorize?' + params, { user });
    assert.equal(/<input\b[^>]*\bname="web_admin"/i.test(page), eligible, user);
    return page.match(/name="proof" value="([^"]+)"/)[1];
  }
  async function bind(user, proof, pin, includeAdmin, status = 200) {
    const form = { venue, proof, pin, ...(includeAdmin && { web_admin: '1' }) };
    const grant = await request('/oauth/pos/authorize', { form, user, status });
    if (status !== 200) return;
    const code = new URL(grant.redirect).searchParams.get('code');
    return request('/oauth/pos/token', { form: { ...hermes, grant_type: 'authorization_code', code, code_verifier: verifier } });
  }
  const tool = (token, name, args = {}, options = {}) => request('/mcp', { token, ...options,
    json: { id: 1, jsonrpc: '2.0', method: 'tools/call', params: { name, arguments: args } } });
  async function catalog(token, admin) {
    const reply = await request('/mcp', { token, json: { jsonrpc: '2.0', method: 'tools/list', id: 2 } });
    const names = reply.result.tools.map(t => t.name);
    assert.equal(new Set(names).size, admin ? 47 : 39);
    assert.ok(names.includes('pos_admin_access'));
    assert.equal(names.includes(save), admin);
    assert.equal(names.filter(name => name.startsWith('pos_admin_')).length, admin ? 9 : 1);
  }
  return { q, request, consent, bind, tool, calls, catalog };
}

function data(reply) {
  assert.ok(reply.result?.structuredContent && !reply.result.isError, JSON.stringify(reply).slice(0, 180));
  return reply.result.structuredContent;
}
async function denied(promise) {
  const reply = await promise;
  assert.ok(reply.result?.isError || Number.isInteger(reply.error?.code), 'expected tool denial');
}

test('POS 授權的後台同意與現職分開核對，店長或品牌身分無法取得全站權限', { skip: !bin }, async t => {
  const { q, request, consent, bind, tool, calls, catalog } = await fixture(t);
  await t.test('官網管理員才能同意，授權頁與送出時都重查身分和權限', async () => {
    const proof = await consent('hq', true);
    await bind('staff', proof, '2222', true, 403);
    await q("UPDATE users SET is_admin=false WHERE id='hq'");
    await bind('hq', proof, '0123', true, 403);
    await q("UPDATE users SET is_admin=true WHERE id='hq'");
    await bind('store', await consent('store', false), '2222', true, 403);
    await q("UPDATE users SET admin_brand='BAR' WHERE id='store'");
    await bind('store', await consent('store', false), '2222', true, 403);
    const redirect_uri = 'https://client.example/oauth/callback';
    const { client_id } = await request('/oauth/pos/register', { json: { redirect_uris: [redirect_uri] }, status: 201 });
    await bind('hq', await consent('hq', false, { client_id, redirect_uri }), '0123', true, 403);
  });

  await t.test('舊版 POS 授權與只有店長職務均不授予官網後台權限', async () => {
    const { access_token: old } = await bind('hq', await consent('hq', true), '0123', false);
    const proof = await consent('staff', false);
    await bind('staff', proof, '2222', true, 403);
    const { access_token: manager } = await bind('staff', proof, '2222', false);
    const before = calls.length;
    for (const token of [old, manager]) {
      await catalog(token, false);
      assert.equal(data(await tool(token, 'pos_admin_access')).web_admin, false);
      await denied(tool(token, save, announcement));
      await denied(tool(token, list));
      await denied(tool(token, 'pos_admin_events'));
      await denied(tool(token, 'pos_admin_members', { q: 'Staff' }));
    }
    assert.equal(calls.length, before);
    assert.equal((await q('SELECT * FROM updates')).rowCount, 0);
  });

  await t.test('一般店員具官網管理員授權可讀寫公告，不能混用身分或跨店，撤權即失效', async () => {
    const issued = await bind('hq', await consent('hq', true), '0123', true);
    const token = issued.access_token;
    await catalog(token, true);
    const access = data(await tool(token, 'pos_admin_access'));
    assert.equal(access.web_admin, true);
    assert.equal(access.member_tag, false);
    const staff = data(await tool(token, 'pos_staff_list')).staff;
    assert.ok(staff.some(s => s.id === 'a') && !staff.some(s => s.id === 'b'));
    await tool(token, save, announcement, { extra: { 'x-emoji-member': 'invalid' }, status: 400 });
    await tool(token, save, announcement, { extra: { origin: 'https://foreign.example' }, status: 403 });
    await request('/api/admin/updates', { token, json: announcement, status: 401 });
    await denied(tool(token, save, { ...announcement, venue: 'BAR' }));
    await denied(tool(token, save, { ...announcement, operator_id: 'b' }));
    assert.equal((await q('SELECT * FROM updates')).rowCount, 0);

    const created = data(await tool(token, save, announcement));
    assert.equal(created.ok, true);
    assert.ok(created.id);
    const change = { id: created.id, title: '公告修訂' };
    assert.equal(data(await tool(token, save, change)).ok, true);
    assert.deepEqual((await q('SELECT id,title,content FROM updates')).rows, [{ ...change, content: announcement.content }]);
    const rows = data(await tool(token, list, { q: change.title })).announcements;
    assert.deepEqual(rows.map(x => x.id), [created.id]);
    assert.ok(calls.includes('/api/admin/updates'));

    const event = data(await tool(token, 'pos_admin_event_save', {
      title: '測試草稿', description: '活動簡介', location: '測試場地', capacity: 5, price_twd: 0,
      starts_at: '2027-05-02T10:00:00+08:00', ends_at: '2027-05-02T12:00:00+08:00', visibility: 'public', status: '草稿',
    }));
    assert.ok(event.id);
    assert.deepEqual((await q('SELECT owner_id,status FROM events WHERE id=$1', [event.id])).rows, [{ owner_id: 'hq', status: '草稿' }]);
    assert.deepEqual((await q('SELECT actor_id,action FROM event_activity WHERE event_id=$1', [event.id])).rows,
      [{ actor_id: 'hq', action: 'event_created' }]);
    const events = data(await tool(token, 'pos_admin_events', { id: event.id })).events;
    assert.equal(events[0].description, '活動簡介');
    const members = data(await tool(token, 'pos_admin_members', { q: 'Staff' }));
    assert.deepEqual(members.members.map(m => m.id), ['staff']);
    assert.equal(members.members[0].phone_last3, '678');
    assert.doesNotMatch(JSON.stringify(members), /staff@example|0912345678/);
    await denied(tool(token, 'pos_admin_member_tag', { member_id: 'staff', tag: 'partner' }));
    assert.equal((await q("SELECT member_tag FROM users WHERE id='staff'")).rows[0].member_tag, null);
    const entry = data(await tool(token, 'pos_admin_member_grant', { member_id: 'staff', plan: 'day_4h' }));
    const info = data(await tool(token, 'pos_admin_member_info', { member_id: 'staff' }));
    assert.deepEqual(info.entitlements.map(e => e.id), [entry.id]);
    assert.equal(info.entitlements[0].plan, 'day_4h');
    assert.doesNotMatch(JSON.stringify(info), /staff@example|0912345678/);
    await denied(tool(token, 'pos_staff_update', { staff_id: 'd', name: '無權修改' }));
    assert.equal((await q("SELECT name FROM pos_staff WHERE id='d'")).rows[0].name, 'Operator D');

    const { access_token: rotated } = await request('/oauth/pos/token', { form: {
      client_id: hermes.client_id, grant_type: 'refresh_token', refresh_token: issued.refresh_token } });
    await tool(token, list, {}, { status: 401 });
    assert.equal(data(await tool(rotated, list)).announcements.length, 1);
    const before = calls.length;
    for (const [admin, brand] of [[true, 'CAFE'], [true, 'BAR'], [false, null]]) {
      await q("UPDATE users SET is_admin=$1,admin_brand=$2 WHERE id='hq'", [admin, brand]);
      await denied(tool(rotated, save, { ...change, title: '撤權後不應寫入' }));
      await denied(tool(rotated, list));
    }
    assert.equal(calls.length, before);
    await catalog(rotated, false);
    assert.equal((await q('SELECT title FROM updates')).rows[0].title, change.title);
    const logs = (await q("SELECT actor FROM admin_logs WHERE path='/api/admin/updates'")).rows;
    assert.deepEqual(logs.map(row => row.actor), ['pos-admin:hq:a', 'pos-admin:hq:a']);
    assert.ok(data(await tool(rotated, 'pos_staff_list')).staff.length);
    await q("UPDATE pos_staff SET active=false WHERE id='a'");
    await tool(rotated, list, {}, { status: 401 });
  });

  await t.test('超管會員亦須本人同意及在職綁定', async () => {
    const { access_token } = await bind('owner', await consent('owner', true), '3333', true);
    assert.equal(data(await tool(access_token, list)).announcements.length, 1);
    assert.equal(data(await tool(access_token, 'pos_admin_access')).member_tag, true);
    assert.equal(data(await tool(access_token, 'pos_admin_member_tag', { member_id: 'staff', tag: 'partner' })).ok, true);
    assert.equal((await q("SELECT member_tag FROM users WHERE id='staff'")).rows[0].member_tag, 'partner');
  });
});
