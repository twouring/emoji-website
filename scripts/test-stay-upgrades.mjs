import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const space = require('../lib/pos-space.js');
const orders = require('../lib/table-orders.js');

const doc = JSON.stringify({ version: 1, items: space.STAY_ITEMS });
const menu = orders.menuIndex(doc, 'STAY', { posOnly: true });
const cfg = space.normalizeSettings({}, 'STAY');
const plans = space.STAY_PLAN_ITEMS;
const regular = '2027-01-08T17:30:00+08:00'; // 週五尖峰前
const peak = '2027-01-10T02:30:00+08:00';    // 週日尖峰內
const hour = 3600000;

function entry(plan, in_at = regular) {
  const item_id = plans[plan];
  const seat = space.seatRequired(cfg, 'STAY', menu.get(item_id)) ? 'S1' : '';
  const items = orders.posAddLine([], menu, { item_id, qty: 1 });
  items[0].order_id = 'paid';
  return { venue: 'STAY', status: 'open', table_no: seat || 'E01', space: { seat, headcount: 1, in_at }, items };
}
function add(session, item_id) {
  session.items = orders.posAddLine(session.items, menu, { item_id, qty: 1 });
  return session.items.at(-1);
}
// 查詢時已跨越尖峰邊界，仍應沿用原票與首次入場時段。
const view = s => space.view(s, cfg, Date.parse(s.space.in_at || regular) + 4 * hour);

test('官網 FAQ 的三種升級、六種個人席加購均限等等空間 POS 且按牌價補收', () => {
  const html = readFileSync(new URL('../public/brand-sites/stay-square-cis.html', import.meta.url), 'utf8');
  const amounts = question => {
    const answer = html.split('<summary>' + question + '</summary>')[1]?.split('</details>')[0];
    assert.ok(answer, question);
    return [...answer.matchAll(/NT\$([\d,]+)/g)].map(m => Number(m[1].replaceAll(',', '')));
  };
  const upgrades = ['m_stay_upgrade_open', 'm_stay_upgrade_fixed', 'm_stay_upgrade_fixed_peak'];
  const personal = ['', '_peak'].flatMap(suffix => ['6h', '12h', 'extend'].map(type => 'm_stay_personal_' + type + suffix));
  const prices = [...amounts('半日票可以改全日票嗎？'), ...amounts('三樓開放區可以加購個人席嗎？')];
  assert.deepEqual(prices, [150, 300, 500, 250, 400, 150, 450, 800, 350]);
  const guest = orders.menuIndex(doc, 'STAY');
  const other = orders.menuIndex(doc, 'REST', { posOnly: true });
  for (const [i, id] of [...upgrades, ...personal].entries()) {
    assert.equal(menu.get(id)?.pos_only, true, id);
    assert.equal(guest.has(id) || other.has(id), false, id);
    const [line] = orders.posAddLine([], menu, { item_id: id, qty: 1, price: 1 });
    assert.equal(line.price, prices[i], id);
    assert.equal(line.cat, 'SPACE', id);
    assert.equal(line.space_role, upgrades.includes(id) ? 'plan' : undefined, id);
    assert.equal(line.space_minutes, upgrades.includes(id) ? 360 : undefined, id);
  }
});

test('同席別半日升全日只補一次差額，從原入場時間算滿 12 小時', () => {
  for (const [half, full, start, upgrade] of [
    ['day_4h', 'day_12h', regular, 'm_stay_upgrade_open'],
    ['assigned_6h', 'assigned_12h', regular, 'm_stay_upgrade_fixed'],
    ['assigned_6h_peak', 'assigned_12h_peak', peak, 'm_stay_upgrade_fixed_peak'],
  ]) {
    const s = entry(half, start);
    assert.equal(view(s).upgrade_id, upgrade);
    const line = add(s, upgrade);
    assert.ok(!view(s).upgrade_id, '補款待結帳時不能重複加');
    line.order_id = 'paid-upgrade';
    const after = view(s);
    assert.ok(!after.upgrade_id);
    assert.equal(after.plan_minutes, 720);
    assert.equal(Date.parse(after.due_at), Date.parse(start) + 12 * hour);
    assert.equal(after.paid_total, menu.get(plans[full]).price);
  }
});

test('未付款、未入場、已離場、多張方案、舊四小時票和全日票不提供半日升級', () => {
  for (const invalidate of [
    s => { s.items[0].order_id = null; },
    s => { s.space.in_at = null; },
    s => { s.space.out_at = '2027-01-08T18:00:00+08:00'; },
    s => { add(s, plans.day_4h).order_id = 'second'; },
    s => { s.items[0].space_minutes = 240; },
  ]) {
    const s = entry('day_4h');
    invalidate(s);
    assert.ok(!view(s).upgrade_id);
  }
  assert.ok(!view(entry('day_12h')).upgrade_id);
  for (const plan of ['assigned_6h', 'assigned_12h', 'assigned_month']) {
    assert.deepEqual(view(entry(plan)).personal_ids, [], plan);
  }
});

for (const [start, suffix, full] of [[regular, '', 'assigned_12h'], [peak, '_peak', 'assigned_12h_peak']]) {
  test('三樓開放區加購個人席依首次入場計費，不重複加時或占用固定位（' + (suffix ? '尖峰' : '一般') + '）', () => {
    const six = 'm_stay_personal_6h' + suffix;
    const twelve = 'm_stay_personal_12h' + suffix;
    const extend = 'm_stay_personal_extend' + suffix;
    const day = entry('day_12h', start);
    assert.deepEqual(view(day).personal_ids, [six, twelve], '全日可選 6 或 12 小時，未加購不能只付延長差額');
    add(day, twelve).order_id = 'paid-personal';
    assert.deepEqual(view(day).personal_ids, []);
    assert.equal(view(day).plan_minutes, 720);

    const s = entry('day_4h', start);
    assert.deepEqual(view(s).personal_ids, [six]);
    const line = add(s, six);
    assert.deepEqual(view(s).personal_ids, [], '已加購待結帳時不可重複加');
    line.order_id = 'paid-personal';
    assert.deepEqual(view(s).personal_ids, [], '尚未升全日不能延長個人席');
    assert.equal(view(s).plan_minutes, 360);
    add(s, view(s).upgrade_id).order_id = 'paid-upgrade';
    assert.deepEqual(view(s).personal_ids, [extend]);
    add(s, extend).order_id = 'paid-extension';
    assert.deepEqual(view(s).personal_ids, []);
    assert.equal(view(s).plan_minutes, 720);
    assert.equal(view(s).paid_total, menu.get(plans[full]).price);
    assert.equal(space.occupancyOpen([s]), 1);
    assert.equal(space.occupancyAssigned([s]), 0);
  });
}

test('先收原票與加購款，避免作廢待付款項後只剩延長差額', () => {
  const s = entry('day_4h');
  const half = add(s, 'm_stay_personal_6h');
  const upgrade = add(s, 'm_stay_upgrade_open');
  assert.deepEqual(view(s).personal_ids, []);
  upgrade.order_id = 'paid-upgrade';
  assert.deepEqual(view(s).personal_ids, []);
  half.order_id = 'paid-half';
  assert.deepEqual(view(s).personal_ids, ['m_stay_personal_extend']);
});

test('多人原票及升級分開付款，每次方案只計時一次', () => {
  const s = entry('day_4h');
  s.space.headcount = 2;
  function split(line) {
    line.qty = 2;
    line.order_id = null;
    s.items = orders.settleItems(s.items, orders.partialQty([line], { [line.line]: 1 }), 'part');
    assert.ok(!view(s).upgrade_id);
    s.items = orders.settleItems(s.items, orders.unpaid(s.items), 'rest');
  }
  split(s.items[0]);
  assert.equal(view(s).plan_minutes, 360);
  assert.equal(view(s).upgrade_id, 'm_stay_upgrade_open');
  split(add(s, view(s).upgrade_id));
  assert.equal(view(s).plan_minutes, 720);
  assert.equal(view(s).paid_total, 800);
  assert.ok(!view(s).upgrade_id);
});

test('特定假日前夕依公告收尖峰價，作廢未付加購後可重新選擇，票期結束不再提供補款', () => {
  const start = '2026-12-31T18:00:00+08:00';
  const s = entry('day_4h', start);
  const id = 'm_stay_personal_6h_peak';
  assert.deepEqual(view(s).personal_ids, [id]);
  const line = add(s, id);
  s.items = orders.voidLine(s.items, line.line, '測試取消');
  assert.deepEqual(view(s).personal_ids, [id]);
  const expired = space.view(s, cfg, Date.parse(start) + 12 * hour);
  assert.ok(!expired.upgrade_id);
  assert.deepEqual(expired.personal_ids, []);
});

test('等等空間升級和個人席加購有四語品名，僅補齊本店缺少的翻譯', () => {
  const fees = space.STAY_ITEMS.filter(i => space.isStayUpgrade(i.id) || space.isPersonalFee(i.id));
  assert.equal(fees.length, 9);
  const rows = fees.map(({id, venue, zh, price}) => ({id, venue, zh, price, en:'', ja:'', ko:''}));
  const other = {...rows[0], venue:'REST'};
  const custom = {...rows[1], ko:'점포 전용'};
  assert.deepEqual(space.backfillStayFees(rows), fees.map(i => i.id));
  assert.deepEqual(space.backfillStayFees(rows), []);
  for (const item of rows) {
    const [line] = orders.posAddLine([], menu, { item_id: item.id, qty: 1 });
    for (const lang of ['zh','en','ja','ko']) {
      assert.ok(line[lang], item.id + ' ' + lang);
      assert.equal(item[lang], line[lang]);
    }
    assert.doesNotMatch(item.en, /[樓區階층]/);
    for (const lang of ['zh','ja','ko']) assert.doesNotMatch(item[lang], /Public Area|Private Area/);
  }
  assert.deepEqual(space.backfillStayFees([other, custom]), [custom.id]);
  assert.equal(other.en, '');
  assert.equal(custom.ko, '점포 전용');
});
