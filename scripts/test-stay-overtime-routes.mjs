// 直接擷取 POS 路由。只替換資料庫、裝置與外部服務，使用實際的菜單、訂單和計費函式。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const posSpace = require('../lib/pos-space.js');
const tableOrders = require('../lib/table-orders.js');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const base = '/api/admin/orders/sessions/:id/space/';
const start = server.indexOf("app.post('" + base + "extend'");
const end = server.indexOf("app.post('/api/admin/orders/space/scan'", start);
assert.ok(start >= 0 && end > start);
const routes = server.slice(start, end);
const rate = {
  day_4h: ['m_stay_space_overtime_1_hour', 50, 'm_stay_upgrade_open', 150],
  assigned_6h: ['m_stay_space_overtime_fixed', 100, 'm_stay_upgrade_fixed', 300],
  assigned_6h_peak: ['m_stay_space_overtime_peak', 150, 'm_stay_upgrade_fixed_peak', 500],
};

function fixture(plan, minutes = 556) {
  const prices = structuredClone(posSpace.STAY_ITEMS);
  const contentValue = () => JSON.stringify({ version: 1, items: prices });
  const menu = tableOrders.menuIndex(contentValue(), 'STAY', { posOnly: true });
  const items = tableOrders.posAddLine([], menu, { item_id: posSpace.STAY_PLAN_ITEMS[plan], qty: 1 });
  items[0].order_id = 'to_entry';
  let now = Date.now();
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const s = {
    id: 'ts_stay_test', venue: 'STAY', table_no: plan === 'day_4h' ? 'E01' : 'S1', status: 'open',
    space: { in_at: new Date(now - minutes * 60000).toISOString(), out_at: null, headcount: 1 }, items,
  };
  const writes = [];
  const query = async (sql, params) => {
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [] };
    if (sql.startsWith('SELECT') && sql.includes('FROM table_sessions')) {
      assert.equal(params[0], s.id);
      return { rows: [structuredClone(s)] };
    }
    writes.push(sql);
    if (sql.startsWith('UPDATE table_sessions SET items=')) {
      assert.equal(params[0], s.id);
      s.items = JSON.parse(params[1]);
      if (params[2]) s.space = JSON.parse(params[2]);
      if (params[3]) s.status = params[3];
    } else assert.match(sql, /^UPDATE table_orders SET status='done'/);
    return { rows: [] };
  };
  const callbacks = new Map();
  vm.runInNewContext(routes, {
    Date: Clock,
    app: { post: (path, ...handlers) => callbacks.set(path, handlers.at(-1)) },
    auth: null, adminOnly: null, requireDb: null, wrap: fn => fn, ORDER_ID_RE: /^ts_/,
    q: query, pool: { connect: async () => ({ query, release() {} }) },
    counterDevice: async () => ({ label: '櫃檯' }), contentValue, tableOrders, posSpace,
    spaceSettingsOf: venue => posSpace.normalizeSettings({}, venue),
    spaceErr: (res, status, error) => res.status(status).json({ error }),
    async mutateItems(req, res, change) {
      const locked = structuredClone(s);
      try {
        const next = await change(locked.items, locked);
        writes.push('mutateItems');
        s.items = next;
        res.json({ ok: true });
      } catch (e) {
        if (!e.status) throw e;
        res.status(e.status).json({ error: e.message });
      }
    },
  });
  async function call(action, body = {}) {
    const res = {
      code: 200, status(code) { this.code = code; return this; },
      json(data) { this.data = data; return this; },
    };
    await callbacks.get(base + action)({ params: { id: s.id }, body, auth: { brands: ['STAY'] } }, res);
    return res;
  }
  const extend = (item_id, hourly_count) => call('extend', { item_id, hourly_count });
  const leave = (decision, quote_id) => call('leave', { check_upgrade: true, decision, quote_id });
  const resume = () => call('resume');
  return { s, writes, extend, leave, resume, prices, advance(min) { now += min * 60000; } };
}

function success(r) {
  assert.equal(r.code, 200, JSON.stringify(r.data));
  return r.data;
}

test('二樓專屬區 Private Zone 尖峰加時拒絕其他票價及重送，抵扣實收後只補剩餘分鐘', async () => {
  const h = fixture('assigned_6h_peak', 400);
  const [sku, hourly, upgrade] = rate.assigned_6h_peak;
  assert.equal((await h.extend(rate.day_4h[0], 0)).code, 409);
  assert.equal(h.writes.length, 0);
  success(await h.extend(sku, 0));
  assert.equal(h.s.items.at(-1).price, hourly);
  assert.equal((await h.extend(sku, 0)).code, 409);
  assert.equal((await h.extend(sku, 1)).code, 409);
  h.s.items.at(-1).order_id = 'to_hour';
  assert.equal((await h.extend(sku, 0)).code, 409);
  success(await h.extend(upgrade, 1));
  assert.equal(h.s.items.at(-1).price, 350);
  assert.equal(posSpace.planMinutes(h.s.items), 720);
});

for (const [plan, [sku, hourly, upgrade, difference]] of Object.entries(rate)) {
  test(plan + ' 第四個計費小時先報價，確認升級後可撤銷並改按小時計費', async () => {
    const h = fixture(plan);
    const original = structuredClone(h.s);
    const q = success(await h.leave()).suggest_upgrade;
    assert.equal(q.id, upgrade);
    assert.equal(q.units, 4);
    assert.equal(q.hourly_due, hourly * 4);
    assert.equal(q.upgrade_due, difference);
    assert.ok(q.quote_id);
    assert.equal(h.writes.length, 0);
    assert.deepEqual(h.s, original);

    const result = success(await h.leave('upgrade', q.quote_id));
    assert.equal(result.upgraded, true);
    assert.equal(result.due, difference);
    assert.equal(h.s.items.at(-1).item_id, upgrade);
    assert.ok(h.s.space.out_at);
    assert.equal(posSpace.planMinutes(h.s.items), 720);
    success(await h.resume());
    assert.deepEqual(h.s.items, original.items);
    assert.equal(h.s.space.out_at, null);

    const retry = success(await h.leave()).suggest_upgrade;
    const hourlyResult = success(await h.leave('hourly', retry.quote_id));
    assert.equal(hourlyResult.due, hourly * 4);
    assert.equal(h.s.items.at(-1).item_id, sku);
    assert.equal(h.s.items.at(-1).qty, 4);
  });
}

test('取消報價不寫入，重新確認時若費率變動不得照舊收款', async () => {
  const h = fixture('day_4h');
  const first = success(await h.leave()).suggest_upgrade;
  h.prices.find(it => it.id === first.id).price += 10;
  const stale = await h.leave('upgrade', first.quote_id);
  assert.equal(h.writes.length, 0);
  assert.equal(h.s.space.out_at, null);
  const retry = success(stale).suggest_upgrade;
  assert.notEqual(retry.quote_id, first.quote_id);
  assert.equal(retry.upgrade_due, 160);
  assert.equal(success(await h.leave('upgrade', retry.quote_id)).due, 160);
});

test('第 3 個計費小時仍按原票逐時計費，已收離場費不能直接撤銷', async () => {
  const h = fixture('day_4h', 555);
  const result = success(await h.leave());
  assert.equal(result.overtime_units, 3);
  assert.equal(result.due, 150);
  h.s.items.at(-1).order_id = 'to_settled';
  assert.equal((await h.resume()).code, 409);
  assert.ok(h.s.space.out_at);
});

test('第 4 小時已含前 3 小時的實收，確認升級只補尖峰差額，取消離場保留已付紀錄', async () => {
  const h = fixture('assigned_6h_peak');
  const [sku] = rate.assigned_6h_peak;
  for (let count = 0; count < 3; count++) {
    success(await h.extend(sku, count));
    h.s.items.at(-1).order_id = 'to_hour_' + count;
  }
  const paid = structuredClone(h.s.items);
  const q = success(await h.leave()).suggest_upgrade;
  assert.equal(q.units, 1);
  assert.equal(q.hourly_due, 150);
  assert.equal(q.upgrade_due, 50);
  assert.equal(h.writes.length, 3);
  const result = success(await h.leave('upgrade', q.quote_id));
  assert.equal(result.due, 50);
  assert.equal(result.plan_minutes, 720);
  assert.equal(result.overtime_units, 0);
  assert.equal(h.s.items.at(-1).stay_credit, 450);
  success(await h.resume());
  assert.deepEqual(h.s.items, paid);
  assert.equal(posSpace.planMinutes(h.s.items), 540);
});

test('選擇逐時計費前已超過 12 小時，舊報價失效且不寫入離場', async () => {
  const h = fixture('day_4h');
  const first = success(await h.leave()).suggest_upgrade;
  h.advance(165);
  const stale = await h.leave('hourly', first.quote_id);
  assert.equal(stale.code, 409);
  assert.equal(h.writes.length, 0);
  assert.equal(h.s.space.out_at, null);
});
