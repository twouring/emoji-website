import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import express from 'express';
import oauth from '../lib/pos-oauth.js';
import posMember from '../lib/pos-member.js';
import posStaff from '../lib/pos-staff.js';
import security from '../lib/security.js';

const origin = 'https://sso.emoji.tw', resource = 'https://pos.emoji.tw/mcp';
const secret = 'test-only', client = 'twouring-hermes-pos';
const callback = 'https://hermes.twouring.com/portal-api/oauth/callback';
const verifier = 'm'.repeat(60);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const base = { client_id: client, redirect_uri: callback, scope: 'pos', resource,
  response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'test state' };
const authPath = options => '/oauth/pos/authorize?' + new URLSearchParams({ ...base, ...options });
const proofOf = html => html.match(/name="proof" value="([^"]+)"/)?.[1];
const exchange = code => ({ grant_type: 'authorization_code', client_id: client, code, redirect_uri: callback, code_verifier: verifier });
const refresh = token => ({ grant_type: 'refresh_token', client_id: client, refresh_token: token });

async function harness(t, q) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  oauth.register({
    app, q, SECRET: secret, requireDb: (_req, _res, next) => next(),
    wrap: fn => (req, res, next) => fn(req, res).catch(next),
    ssoUser: async req => req.headers.cookie ? { id: req.headers.cookie.slice(5), email: 'member@example.test' } : null,
    staffByPin: async (pin, venue) => posStaff.pinMatch(
      (await q('SELECT * FROM pos_staff WHERE pin=$1 AND active', [pin])).rows, venue),
  });
  const http = app.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(() => new Promise(resolve => { http.close(resolve); http.closeAllConnections(); }));
  return (path, { host = 'sso.emoji.tw', member = 'm-1', form, json, source = origin } = {}) =>
    fetch('http://127.0.0.1:' + http.address().port + path, {
      method: form || json ? 'POST' : 'GET', redirect: 'manual',
      headers: { 'x-forwarded-host': host, origin: source, ...(member ? { cookie: 'user=' + member } : {}),
        ...(json ? { 'content-type': 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : form ? new URLSearchParams(form) : undefined,
    });
}

test('POS 專用探索及 DCR 僅接受 HTTPS 回調和 PKCE 公開客戶端', async t => {
  const registrations = new Map();
  const call = await harness(t, async (sql, [id, redirect]) => {
    if (sql.startsWith('INSERT INTO pos_oauth_limits')) return { rows: [{}] };
    if (sql.startsWith('INSERT INTO pos_oauth_clients')) registrations.set(id, redirect);
    else if (sql.startsWith('SELECT 1 FROM pos_oauth_clients')) return { rows: registrations.get(id)?.includes(redirect) ? [{}] : [] };
    else throw Error('unexpected SQL');
  });
  const meta = await (await call('/.well-known/oauth-authorization-server')).json();
  assert.equal(meta.issuer, origin);
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(meta.scopes_supported, ['pos']);
  for (const suffix of ['', '/mcp']) {
    const path = '/.well-known/oauth-protected-resource' + suffix;
    assert.equal((await call(path)).status, 404);
    const info = await (await call(path, { host: 'pos.emoji.tw' })).json();
    assert.equal(info.resource, resource);
    assert.deepEqual(info.authorization_servers, [origin]);
  }
  const register = (uri, extra) => call('/oauth/pos/register', { json: { redirect_uris: [uri], ...extra } });
  for (const uri of ['http://client.example/callback', 'https://client.example/', 'https://client.example/other',
    'https://client.example/callback#x', 'https://user@client.example/callback', 'https://client.example/callback?next=/',
    'https://client.example/a/../callback', 'https://localhost/callback', callback]) {
    assert.equal((await register(uri)).status, 400);
  }
  const uri = 'https://chatgpt.com/connector_platform_oauth_redirect';
  assert.equal((await register(uri, { token_endpoint_auth_method: 'client_secret_post' })).status, 400);
  const r = await register(uri, { token_endpoint_auth_method: 'none' });
  assert.equal(r.status, 201);
  const { client_id } = await r.json();
  assert.ok(client_id && client_id !== client);
  assert.equal((await call(authPath({ client_id, redirect_uri: uri }))).status, 200);
  assert.equal((await call(authPath({ client_id, redirect_uri: uri + '/' }))).status, 400);
});

test('已登入仍須選店驗證，拒絕換人、跨站、跨店、其他 OAuth client 或資源', async t => {
  const call = await harness(t, () => assert.fail('invalid request reached database'));
  const path = authPath({ venue: 'CAFE' });
  const login = await call(path, { member: '' });
  assert.equal(login.status, 302);
  assert.equal(new URL(login.headers.get('location'), origin).searchParams.get('redirect'), origin + path);
  assert.match(readFileSync(new URL('../public/sso.html', import.meta.url), 'utf8'), /posGrant\?target:authorize\(target\)/);
  assert.equal((await call(path, { host: 'www.emoji.tw' })).status, 404);
  for (const invalid of [{ client_id: 'twouring-hermes' }, { code_challenge_method: 'plain' },
    { redirect_uri: callback + '/' }, { scope: 'admin' }, { resource: 'https://www.emoji.tw/mcp' },
    { venue: 'OTHER' }, { code_challenge: 'short' }]) {
    assert.equal((await call(authPath(invalid))).status, 400);
  }
  const r = await call(path);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const page = await r.text();
  assert.match(page, /name="pin" type="password"/);
  assert.match(page, /在咖啡/);
  assert.doesNotMatch(page, /三點水/);
  const proof = proofOf(page);
  assert.ok(proof);
  const form = { proof, venue: 'CAFE', pin: '0246' };
  for (const extra of [{ member: '' }, { member: 'm-2' }, { source: 'https://www.emoji.tw' },
    { form: { ...form, venue: 'BAR' } }, { form: { ...form, proof: 'invalid' } }]) {
    assert.equal((await call('/oauth/pos/authorize', { form, ...extra })).status, 403);
  }
  assert.equal(await oauth.authorize(null, secret, security.signToken({ sub: 'm-1', role: 'admin' }, secret)), null);
});

// POS_MEMBER_TEST_PGBIN=/path/to/postgresql/16/bin node --test scripts/test-pos-oauth.mjs
// Every test cluster is temporary, socket-only and independent of DATABASE_URL.
const bin = process.env.POS_MEMBER_TEST_PGBIN;
test('PostgreSQL 雙實例授權碼只可用一次，更新、職務、停用與撤銷均即時生效', { skip: !bin }, async t => {
  const { default: pg } = await import('pg');
  const dir = mkdtempSync('/tmp/pos-oauth-test-');
  const data = join(dir, 'data');
  const run = (cmd, args) => execFileSync(join(bin, cmd), args, { cwd: dir, env: { LC_ALL: 'C' } });
  let started = false, pool;
  t.after(async () => {
    if (pool) await pool.end();
    if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  });
  run('initdb', ['-D', data, '-U', 'pos_test', '-E', 'UTF8', '--auth-local=trust', '--auth-host=reject', '--no-sync']);
  run('pg_ctl', ['-D', data, '-l', join(dir, 'server.log'), '-o', `-F -h '' -k ${dir} -p 55635`, '-w', 'start']);
  started = true;
  pool = new pg.Pool({ host: dir, port: 55635, database: 'postgres', user: 'pos_test', ssl: false });
  const q = pool.query.bind(pool);
  await q(`CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT);
    CREATE TABLE pos_staff(id TEXT PRIMARY KEY, name TEXT, role TEXT, active BOOLEAN, pin TEXT, venues TEXT);
    INSERT INTO users VALUES ('m-1', 'member@example.test'), ('m-2', 'another@example.test');
    INSERT INTO pos_staff VALUES
      ('s-1', '測試', '店長', true, '0246', 'CAFE'),
      ('s-2', '測試 2', '店員', true, '0246', 'BAR');`);
  await posMember.init(q);
  await Promise.all([oauth.init(q), oauth.init(q)]);
  const a = await harness(t, q), b = await harness(t, q);
  const authorize = access => oauth.authorize(q, secret, access);
  const token = (form, call = a) => call('/oauth/pos/token', { form });
  const grant = async (venue = 'CAFE', params = {}) => {
    const page = await (await a(authPath(params))).text();
    assert.match(page, /三點水/);
    const proof = proofOf(page);
    const submit = (pin, member) => b('/oauth/pos/authorize', { member, form: { venue, proof, pin } });
    assert.equal((await submit('1234')).status, 403);
    const response = await submit('0246');
    assert.equal(response.status, 200);
    const { redirect } = await response.json();
    const url = new URL(redirect);
    assert.equal(url.origin + url.pathname, params.redirect_uri || callback);
    assert.equal(url.searchParams.get('state'), base.state);
    assert.deepEqual([...url.searchParams.keys()].sort(), ['code', 'state']);
    assert.equal((await submit('0246')).status, 403);
    return url.searchParams.get('code');
  };
  const code = await grant();
  const req = exchange(code);
  for (const args of [{ code_verifier: 'v'.repeat(60) }, { redirect_uri: callback + '/' },
    { client_id: 'twouring-hermes' }, { resource: origin }]) {
    assert.ok((await token({ ...req, ...args })).status >= 400);
  }
  const replies = await Promise.all([token(req, a), token(req, b)]);
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 400]);
  const first = await replies.find(r => r.ok).json();
  assert.equal(first.venue, 'CAFE');
  assert.equal(first.scope, 'pos');
  assert.equal(first.token_type, 'Bearer');
  assert.equal(first.user.email, 'member@example.test');
  assert.ok(first.expires_in > 0);
  assert.equal(security.verifyToken(first.access_token, secret), null);
  assert.equal(security.verifyToken(first.refresh_token, secret), null);
  assert.equal(await authorize(first.refresh_token), null);
  assert.equal((await token(refresh(first.access_token))).status, 400);
  assert.deepEqual(await authorize(first.access_token),
    { venue: 'CAFE', userId: 'm-1', staff: { id: 's-1', name: '測試', role: '店長' } });
  const rotated = await (await token(refresh(first.refresh_token), b)).json();
  assert.notEqual(rotated.refresh_token, first.refresh_token);
  assert.equal((await token(refresh(first.refresh_token))).status, 400);
  assert.equal(await authorize(first.access_token), null);
  await q("UPDATE pos_staff SET role='店員' WHERE id='s-1'");
  assert.equal((await authorize(rotated.access_token)).staff.role, '店員');
  await q("UPDATE pos_staff SET active=false WHERE id='s-1'");
  await q("UPDATE pos_staff SET active=true WHERE id='s-1'");
  const second = await (await token(exchange(await grant()))).json();
  assert.equal(await authorize(rotated.access_token), null);
  assert.equal((await token(refresh(rotated.refresh_token))).status, 400);
  assert.equal((await authorize(second.access_token)).staff.role, '店員');
  assert.equal((await a('/oauth/pos/revoke', { form: { client_id: client, token: second.refresh_token } })).status, 200);
  assert.equal(await authorize(second.access_token), null);
  const redirect_uri = 'https://client.example/oauth/callback';
  const { client_id } = await (await a('/oauth/pos/register', { json: { redirect_uris: [redirect_uri] } })).json();
  const alt = await grant('BAR', { client_id, redirect_uri });
  assert.equal((await token(exchange(alt))).status, 400);
  const bar = await (await token({ ...exchange(alt), client_id, redirect_uri }, b)).json();
  assert.equal((await authorize(bar.access_token)).staff.id, 's-2');
  await q("UPDATE pos_staff SET pin='1357' WHERE id='s-2'");
  assert.equal(await authorize(bar.access_token), null);
  assert.equal((await token({ ...refresh(bar.refresh_token), client_id })).status, 400);
  const proof = proofOf(await (await a(authPath())).text());
  for (let i = 0; i < 9; i++) {
    const res = await (i % 2 ? a : b)('/oauth/pos/authorize', { form: { venue: 'CAFE', proof, pin: '0000' } });
    assert.equal(res.status, i < 8 ? 403 : 429);
  }
});
