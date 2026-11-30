// POS 加開「聚落桌」（KK 12/1）：自動編號同未指定桌號，後台會計對帳另列營收給拆帳。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = new URL('..', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('聚落桌：桌號驗證、配號、系列判斷', () => {
  const t = require('../lib/table-orders.js');
  assert.equal(t.HUB_TABLE, '聚落桌');
  assert.equal(t.TABLE_RE.test('聚落桌'), true);
  assert.equal(t.TABLE_RE.test('聚落桌-2'), true);
  assert.equal(t.TABLE_RE.test('聚落桌-99'), true);
  for (const bad of ['聚落', '聚落桌-1', '聚落桌-0', '聚落桌-100', '聚落桌A']) { assert.equal(t.TABLE_RE.test(bad), false, bad); assert.equal(t.isHubTable(bad), false, bad); }
  assert.equal(t.nextHubTable(new Set()), '聚落桌');
  assert.equal(t.nextHubTable(new Set(['聚落桌', '聚落桌-3'])), '聚落桌-2');
  assert.equal(t.nextHubTable(new Set(['未指定桌號'])), '聚落桌', '兩個系列各自編號');
  assert.equal(t.nextHubTable(new Set(['聚落桌', ...Array.from({ length: 98 }, (_, i) => `聚落桌-${i + 2}`)])), null);
  assert.equal(t.autoTableBase('聚落桌-5'), '聚落桌');
  assert.equal(t.autoTableBase('未指定桌號-2'), '未指定桌號');
  assert.equal(t.autoTableBase('A1'), '');
  assert.equal(t.isHubTable('未指定桌號'), false);
  assert.deepEqual(t.occupiedByOthers([{ table_no: '聚落桌', venue: 'BAR' }], ['CAFE'], s => s.venue), [], '聚落桌不佔實體桌位');
});

test('開桌 API：聚落桌只收系列名、伺服器配號、每次開新場', () => {
  const server = read('server.js');
  const open = server.slice(server.indexOf("app.post('/api/admin/orders/sessions',"), server.indexOf('async function issueEzpayForOrder'));
  assert.match(open, /autoBase=takeout\?'':tableOrders\.autoTableBase\(table\)/);
  assert.match(open, /if\(autoBase&&table!==autoBase\)return res\.status\(400\)/);
  assert.match(open, /nextAutoTable\(autoBase,used\)/);
  assert.match(open, /let s=\(takeout\|\|unassigned\)\?null:pickVenueSession/);
});

test('POS 加開桌號面板有聚落桌鍵（只在加開桌號，不在改號／換桌）', () => {
  const pos = read('public/pos-ops.js');
  assert.match(pos, /data-hub-table>聚落桌<\/button>/);
  assert.match(pos, /done\('聚落桌'\)/);
  const extra = pos.slice(pos.indexOf("querySelector('#pos-open-extra').onclick"));
  assert.match(extra.slice(0, 400), /hub:true/);
  assert.equal((pos.match(/hub:true/g) || []).length, 1, '只有加開桌號開聚落桌');
});

test('會計對帳另列聚落桌營收（品牌列、彙總、CSV）', () => {
  const acc = require('../lib/accounting-report.js');
  const item = (venue, price) => ({ line: 1, id: 'x', zh: '拿鐵', qty: 1, price, venue, placed_at: '2026-12-01T04:00:00Z' });
  const order = (id, table, amount) => ({ id, table_no: table, status: 'paid', amount, paid_at: '2026-12-01T04:00:00Z', ledger_day: '2026-12-01', items: [item('CAFE', amount)], payer: { method: 'cash' } });
  const r = acc.build({ from: '2026-12-01', to: '2026-12-01', days: ['2026-12-01'], orders: [order('o1', 'A1', 200), order('o2', '聚落桌', 150), order('o3', '聚落桌-2', 100)] });
  const row = r.rows.find(x => x.venue === 'CAFE');
  assert.equal(row.amount, 450);
  assert.equal(row.hub_orders, 2);
  assert.equal(row.hub_amount, 250);
  assert.equal(r.by_venue.CAFE.hub_amount, 250);
  assert.equal(r.total.hub_amount, 250);
  const head = r.csv.daily[0];
  assert.equal(r.csv.daily[1][head.indexOf('聚落桌營收（含稅）')], 250);
  const ih = r.csv.invoices[0], col = ih.indexOf('聚落桌');
  assert.deepEqual(r.csv.invoices.slice(1).map(x => x[col]).sort(), ['', '是', '是']);
  assert.match(read('public/admin.html'), /<th class="num">聚落桌<\/th>/);
});
