import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const space = require('../lib/pos-space.js');
const orders = require('../lib/table-orders.js');

const doc = JSON.stringify({ version: 1, items: space.STAY_ITEMS });
const menu = orders.menuIndex(doc, 'STAY', { posOnly: true });
const guest = orders.menuIndex(doc, 'STAY');
const cfg = space.normalizeSettings({}, 'STAY');
const rates = [
  ['day_4h', 'day_12h', 'm_stay_space_overtime_1_hour', 50, 0],
  ['assigned_6h', 'assigned_12h', 'm_stay_space_overtime_fixed', 100, 0],
  ['assigned_6h_peak', 'assigned_12h_peak', 'm_stay_space_overtime_peak', 150, 50],
];

function entry(plan, headcount = 1) {
  const item_id = space.STAY_PLAN_ITEMS[plan] || plan;
  const seat = space.seatRequired(cfg, 'STAY', menu.get(item_id)) ? 'S1' : '';
  const items = orders.posAddLine([], menu, { item_id, qty: headcount });
  items[0].order_id = 'entry';
  // 一般票跨入尖峰、尖峰票跨回一般時段，費率均依首次入場的票種。
  const in_at = plan.endsWith('_peak') ? '2027-01-10T02:30:00+08:00' : '2027-01-08T17:30:00+08:00';
  return { status: 'open', venue: 'STAY', table_no: seat || 'E01', space: { seat, in_at, headcount }, items };
}
const at = (s, minutes) => Date.parse(s.space.in_at) + minutes * 60000;
const view = (s, minutes = 360) => space.view(s, cfg, at(s, minutes));
const addHour = (s, count) => space.addStayHour(s, menu, orders, '櫃檯', count);
const upgrade = (s, id, minutes) => space.addStayUpgrade(s, menu, orders, '櫃檯', id, at(s, minutes));

function pay(s, orderId, quantities) {
  const bill = orders.posCheckout(s.items, { method: 'cash', quantities }, menu);
  s.items = orders.settleItems(s.items, bill.lines, orderId);
  return bill.amount;
}

for (const [half, full, sku, price, balance] of rates) {
  test(half + ' 半日與全日適用同一超時費率，缺品不改收其他費率', () => {
    assert.equal(guest.has(sku), false);
    assert.equal(menu.get(sku).space_role, 'overtime');
    assert.equal(menu.get(sku).price, price);
    const all = [...menu.values()];
    for (const plan of [half, full]) {
      const s = entry(plan);
      assert.equal(view(s).hourly_id, sku);
      assert.equal(space.overtimeItemFor(s.items, all)?.id, sku);
      assert.ok(!space.overtimeItemFor(s.items, all.filter(it => it.id !== sku)));
    }
  });

  test(half + ' 已付 3 小時抵升級差額，升全日後從第 12 小時起再計費', () => {
    const s = entry(half);
    const id = view(s).upgrade_id;
    for (let count = 0; count < 3; count++) {
      s.items = addHour(s, count);
      assert.equal(s.items.at(-1).item_id, sku);
      assert.equal(pay(s, 'hour' + count), price);
      const sp = view(s, 360 + (count + 1) * 60);
      assert.equal(sp.hourly_count, count + 1);
      assert.equal(sp.hourly_credit, price * (count + 1));
      assert.equal(sp.plan_minutes, 360 + (count + 1) * 60);
      assert.equal(sp.upgrade_id, id);
    }
    s.items = upgrade(s, id, 540);
    assert.equal(pay(s, 'upgrade'), balance);
    assert.equal(view(s).paid_total, menu.get(space.STAY_PLAN_ITEMS[full]).price);
    assert.equal(view(s).plan_minutes, 720);
    assert.equal(space.overtimeItemFor(s.items, [...menu.values()])?.id, sku);
    assert.throws(() => upgrade(s, id, 540));
    s.items = addHour(s, view(s).hourly_count);
    assert.equal(pay(s, 'more'), price);
    assert.equal(view(s).plan_minutes, 780);
    assert.equal(Date.parse(view(s).due_at), at(s, 780));
    assert.equal(view(s, 795).overtime_units, 0);
    assert.equal(view(s, 796).overtime_units, 1);
  });
}

test('待收款和已收款均擋下重送，作廢待收款後恢復原票時數', () => {
  const s = entry('day_4h');
  const id = view(s).upgrade_id;
  s.items = addHour(s, 0);
  assert.throws(() => addHour(s, 0));
  assert.throws(() => addHour(s, 1));
  assert.throws(() => upgrade(s, id, 360));
  s.items = orders.voidLine(s.items, s.items.at(-1).line, '按錯');
  assert.equal(view(s).plan_minutes, 360);
  assert.equal(view(s).hourly_count, 0);
  s.items = addHour(s, 0);
  assert.equal(pay(s, 'hour'), 50);
  assert.throws(() => addHour(s, 0));
  for (const [used, units] of [[375, 0], [376, 0], [435, 0], [436, 1], [495, 1], [496, 2]]) {
    assert.equal(view(s, used).overtime_units, units, '已用 ' + used + ' 分');
  }
});

test('兩人按人數收費，分帳只延長一次，抵扣按每人已付金額計算', () => {
  const s = entry('day_4h', 2);
  s.items = addHour(s, 0);
  const line = s.items.at(-1);
  assert.equal(line.qty, 2);
  assert.equal(pay(s, 'first', { [line.line]: 1 }), 50);
  assert.throws(() => addHour(s, 1));
  assert.equal(pay(s, 'second'), 50);
  const sp = view(s, 420);
  assert.equal(sp.hourly_count, 1);
  assert.equal(sp.hourly_credit, 50);
  assert.equal(sp.plan_minutes, 420);
  s.items = upgrade(s, sp.upgrade_id, 420);
  assert.equal(pay(s, 'upgrade'), 200);
  assert.equal(view(s).paid_total, 800);
  assert.equal(view(s).plan_minutes, 720);
});

test('未收款、未入場、已離場和不限時票都不能手動加時', () => {
  const unpaid = entry('day_4h'), waiting = entry('day_4h'), left = entry('day_4h');
  unpaid.items[0].order_id = null;
  waiting.space.in_at = null;
  left.space.out_at = new Date(at(left, 300)).toISOString();
  for (const s of [unpaid, waiting, left, entry('assigned_month'), entry('m_stay_space_member_entry')]) {
    assert.throws(() => addHour(s, 0));
  }
  assert.equal(view(entry('assigned_month'), 2000).overtime_units, 0);
  assert.equal(view(entry('m_stay_space_member_entry'), 2000).overtime_units, 0);
});

test('約書旅沿用最後一張方案分類，超時不受等等空間費率影響', () => {
  const rest = [
    { id: 'lounge', venue: 'REST', cat: 'LOUNGE', space_role: 'overtime', price: 100 },
    { id: 'quiet', venue: 'REST', cat: 'QUIET', space_role: 'overtime', price: 150 },
  ];
  const items = rest.map(it => ({ venue: 'REST', cat: it.cat, space_role: 'plan', space_minutes: 60, order_id: 'paid' }));
  assert.equal(space.overtimeItemFor(items, [...menu.values(), ...rest]).id, 'quiet');
  const s = { venue: 'REST', space: { in_at: '2027-01-01T10:00:00+08:00', headcount: 1 }, items };
  const sp = space.view(s, space.normalizeSettings({}, 'REST'), at(s, 136));
  assert.equal(sp.plan_minutes, 120);
  assert.equal(sp.overtime_units, 1);
  assert.ok(!sp.hourly_id);
  assert.throws(() => addHour(s, 0));
});
