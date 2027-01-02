// Local Express routes, actual MCP adapters, lock and transaction flow. No live account or database.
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
const pos = require('./lib/pos-mcp');
const { staffHandler } = require('./lib/unified-mcp');
const rpc = (name, args) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
const options = [{ label: '加料', en: 'Extras', ja: 'トッピング', ko: '추가', choices: [
  { zh: '加蛋', en: 'Add egg', ja: '卵を追加', ko: '달걀 추가' },
] }];
const translations = [
  { id: 'tea', source_zh: '蜂蜜紅茶', en: 'Honey Black Tea', note_ja: '蜂蜜入り' },
  { id: 'toast', source_zh: '吐司', options_i18n: options },
];

async function serve(t) {
  const raw = (venue, rows) => JSON.stringify({ version: 1, items: rows.map(row => ({
    venue, cat: 'FOOD', price: 160, published: true, ...row,
  })) });
  const state = { role: '店長', transactions: [], logs: [], rows: {
    'menu:CAFE': raw('CAFE', [
      { id: 'tea', zh: '蜂蜜紅茶', cat: 'TEA' },
      { id: 'toast', zh: '吐司', options: [{ label: '加料', choices: [{ zh: '不加', add: 0 }, { zh: '加蛋', add: 20 }] }] },
    ]),
    'menu:BAR': raw('BAR', [{ id: 'wine', zh: '紅酒' }]),
  } };
  const query = async (sql, params = []) => {
    if (sql.startsWith('SELECT role FROM pos_staff WHERE id=')) return { rows: [{ role: state.role }] };
    if (sql.includes('SELECT key,value FROM site_content WHERE key=ANY')) {
      return { rows: Object.entries(state.rows).map(([key, value]) => ({ key, value })) };
    }
    if (sql.startsWith('INSERT INTO pos_logs')) state.logs.push(params);
    else if (sql.includes('SUM(amount)')) return { rows: [{ s: 0 }] };
    else if (!/INSERT INTO admin_logs|FROM (updates|events|site_content)/.test(sql)) throw Error('Unexpected query: ' + sql);
    return { rows: [] };
  };
  class Pool {
    query = query;
    async connect() {
      const tx = [], staged = {};
      state.transactions.push(tx);
      return {
        release() {},
        async query(sql, params = []) {
          if (sql === 'BEGIN' || sql === 'ROLLBACK') tx.push(sql);
          else if (sql === 'COMMIT') { tx.push(sql); Object.assign(state.rows, staged); }
          else if (sql.includes('pg_advisory_xact_lock')) tx.push('lock');
          else if (sql.startsWith('INSERT INTO site_content')) { tx.push(params[0]); staged[params[0]] = params[1]; }
          else { tx.push('read'); return query(sql, params); }
          return { rows: [] };
        },
      };
    }
  }
  const token = 'epos_a_' + 'a'.repeat(43);
  const env = {
    NODE_ENV: 'test', APP_SECRET: 'test-only-menu-i18n-secret', ADMIN_API_KEY: 'test-only-menu-i18n-admin-key-0001', DATABASE_URL: 'unused',
    STRIPE_SECRET_KEY: 'stub', STRIPE_WEBHOOK_SECRET: 'stub', GOOGLE_CLIENT_ID: 'stub',
    PUBLIC_ORIGIN: 'https://www.emoji.tw', ACCESS_QR_SECRET: 'stub', ACCESS_DOOR_SECRET: 'stub',
  };
  const module = { exports: {} };
  const context = vm.createContext({
    module, __dirname: root, process: { env }, Buffer, URL, URLSearchParams, AbortSignal, Date,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
    require(name) {
      if (name === './lib/pos-oauth') return { ...require(name), authorize: async (_q, _secret, access) =>
        access === token ? { venue: 'CAFE', userId: 'user', staff: { id: 'operator', name: '測試' } } : null };
      if (name === 'pg') return { Pool };
      if (name === 'stripe') return class {};
      return require(name);
    },
    fetch(url, init) {
      const { origin, pathname, search } = new URL(url);
      assert.equal(origin, 'http://127.0.0.1:8080');
      return fetch('http://127.0.0.1:' + listener.address().port + pathname + search, init);
    },
  });
  new vm.Script(readFileSync(resolve(root, 'server.js'), 'utf8') + '\ndbReady = true;').runInContext(context);
  const listener = module.exports.app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => new Promise(done => { listener.close(done); listener.closeAllConnections(); }));
  state.call = (args, name = 'pos_menu_save') => new Promise((accept, reject) => {
    const req = request({
      hostname: '127.0.0.1', port: listener.address().port, method: 'POST', path: '/mcp',
      headers: { Host: 'pos.emoji.tw', Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        try { accept(JSON.parse(Buffer.concat(chunks))); } catch (err) { reject(err); }
      });
    });
    req.on('error', reject);
    req.end(JSON.stringify(rpc(name, args)));
  });
  state.publicMenu = async () => {
    const res = await fetch('http://127.0.0.1:' + listener.address().port + '/api/public');
    return JSON.parse((await res.json()).content.menu).items;
  };
  return state;
}

test('個人 POS MCP 同店翻譯共用一筆交易，公開點餐菜單保留選項文字、順序與原價', async t => {
  const state = await serve(t);
  const reply = await state.call({ translations });
  const result = reply.result;
  assert.ok(!result?.isError && result?.structuredContent?.ok, JSON.stringify(reply));
  assert.equal(result.structuredContent.count, 2);
  assert.deepEqual(state.transactions, [['BEGIN', 'lock', 'read', 'menu:CAFE', 'COMMIT']]);
  assert.equal(state.logs.length, 1);
  assert.equal(state.logs[0][3], 'operator');
  assert.equal(state.logs[0][5], '更新菜單外文');
  const { items } = (await state.call({}, 'pos_menu_items')).result.structuredContent;
  assert.equal(items.length, 2);
  assert.equal(items.find(it => it.id === 'tea').en, 'Honey Black Tea');
  const toast = items.find(it => it.id === 'toast');
  assert.equal(toast.options_text, '加料：不加、加蛋+20');
  assert.deepEqual(toast.options_i18n[0].choices[1], options[0].choices[0]);
  const group = (await state.publicMenu()).find(it => it.id === 'toast').options[0];
  assert.deepEqual(group, { ...options[0], choices: [{ zh: '不加', add: 0 }, { ...options[0].choices[0], add: 20 }] });
  state.role = '內容管理員';
  const single = await state.call({ id: 'toast', options_i18n: [{ label: '加料', en: 'Add-ons' }] });
  assert.equal(single.result.structuredContent.item.options_i18n[0].en, 'Add-ons');
  assert.equal(single.result.structuredContent.item.options_i18n[0].ko, '추가');
});

test('批次任一項有誤即回滾，現職、綁定身分、門市和來源均須通過核對', async t => {
  const state = await serve(t);
  const before = { ...state.rows };
  for (const change of [
    { id: 'wine', source_zh: '紅酒', en: 'Wine' }, { ...translations[1], source_zh: '改名' },
    { ...translations[1], price: 0 }, { ...translations[1], options_i18n: [{ label: '加料', choices: [{ zh: '加蛋', add: 0 }] }] },
    { ...translations[1], source_zh: undefined }, translations[0],
  ]) {
    const r = await state.call({ translations: [translations[0], change] });
    assert.ok(r.result.isError);
    assert.deepEqual(state.transactions.at(-1), ['BEGIN', 'lock', 'read', 'ROLLBACK']);
  }
  const n = state.transactions.length;
  for (const args of [
    { translations, id: 'tea' }, { translations, price: 10 }, { translations: [] },
    { translations: Array(21).fill(translations[0]) }, { options_i18n: options, zh: '新增' },
    { id: 'toast', options_i18n: options, options_text: '' },
  ]) assert.ok((await state.call(args)).result.isError);
  for (const args of [{ translations, venue: 'BAR' }, { translations: [{ ...translations[0], staff_pin: '1234' }] }])
    assert.equal((await state.call(args)).error.code, -32602);
  state.role = '工讀';
  assert.ok((await state.call({ translations })).result.isError);
  assert.ok((await state.call({ id: 'toast', options_i18n: options })).result.isError);
  assert.equal(state.transactions.length, n);
  assert.deepEqual(state.rows, before);
  assert.equal(state.logs.length, 0);
});

test('個人與品牌 MCP 共用同一工具，長菜單維持完整 JSON', async () => {
  const items = Array.from({ length: 400 }, (_, n) => ({ id: String(n), zh: '品項' + n, note: '茶'.repeat(600) }));
  const call = async () => ({ status: 200, data: { items } });
  const staff = staffHandler({ venue: 'CAFE', grant: {}, call });
  const available = (await staff({ jsonrpc: '2.0', method: 'tools/list', id: 1 })).result.tools;
  const personal = available.find(t => t.name === 'pos_menu_save').inputSchema;
  assert.ok(!personal.properties.staff_pin && !personal.properties.venue);
  assert.equal(personal.properties.translations.maxItems, 20);
  assert.deepEqual(personal.properties.translations.items.required, ['id', 'source_zh']);
  assert.deepEqual(personal.properties.options_i18n.items.properties.choices.items.required, ['zh']);
  const reply = await staff(rpc('pos_menu_items', {}));
  assert.equal(JSON.parse(reply.result.content[0].text).items.length, items.length);
  const calls = [];
  await pos.handle(rpc('pos_menu_save', { translations, staff_pin: '1234' }), {
    venue: 'CAFE', call: async (...args) => { calls.push(args); return { status: 200, data: { ok: true } }; },
  });
  assert.deepEqual(calls, [['POST', '/api/admin/menu/items/translations', { venue: 'CAFE', translations }, { 'X-Staff-Pin': '1234' }]]);
});
