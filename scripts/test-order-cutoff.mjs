import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import '../public/menu-lib.js';
import '../public/order-lib.js';
const M = globalThis.MenuLib;
const at = hhmm => M.orderWindow(`2026-11-02T${hhmm}:00+08:00`);
const food = { venue: 'CAFE', cat: 'BREAD' }, coffee = { venue: 'CAFE', cat: 'COFFEE' };
const bite = { venue: 'BAR', cat: 'FRIED' }, sake = { venue: 'BAR', cat: 'SAKE' }, combo = { venue: 'CAFE', cat: 'COMBO' };

test('在咖啡：16:45 停餐點、17:00 停飲品、17:30 打烊；18:00 換三點水', () => {
  assert.equal(at('08:59').venue, null);
  assert.deepEqual(at('09:00'), { venue: 'CAFE', food: true, drink: true });
  assert.deepEqual(at('16:44'), { venue: 'CAFE', food: true, drink: true });
  assert.deepEqual(at('16:45'), { venue: 'CAFE', food: false, drink: true });
  assert.deepEqual(at('16:59'), { venue: 'CAFE', food: false, drink: true });
  assert.deepEqual(at('17:00'), { venue: null, food: false, drink: false });
  assert.equal(at('17:29').venue, null);
  const venue = time => M.guestVenue('2026-12-28T' + time + ':00+08:00');
  assert.equal(venue('17:00'), 'CAFE', '點歌與打賞仍可用');
  assert.equal(venue('17:29'), 'CAFE');
  assert.equal(venue('17:30'), null);
  assert.equal(venue('18:00'), 'BAR');
  assert.equal(venue('02:30'), null);
  assert.equal(at('17:30').venue, null);
  assert.equal(at('17:59').venue, null);
  assert.deepEqual(at('18:00'), { venue: 'BAR', food: true, drink: true });
});
test('三點水：02:00 停餐點、02:30 停酒水', () => {
  assert.deepEqual(at('23:59'), { venue: 'BAR', food: true, drink: true });
  assert.deepEqual(at('01:59'), { venue: 'BAR', food: true, drink: true });
  assert.deepEqual(at('02:00'), { venue: 'BAR', food: false, drink: true });
  assert.deepEqual(at('02:29'), { venue: 'BAR', food: false, drink: true });
  assert.equal(at('02:30').venue, null);
});
test('orderableInWindow：飲品／酒水看 drink，其餘（含套餐）看 food', () => {
  assert.equal(M.orderableInWindow(food, at('16:00')), true);
  assert.equal(M.orderableInWindow(food, at('16:45')), false);
  assert.equal(M.orderableInWindow(combo, at('16:45')), false);
  assert.equal(M.orderableInWindow(coffee, at('16:45')), true);
  assert.equal(M.orderableInWindow({ venue: 'CAFE', cat: 'DESSERT' }, at('16:45')), false);
  assert.equal(M.orderableInWindow(coffee, at('17:00')), false);
  assert.equal(M.orderableInWindow(sake, at('18:10')), true);
  assert.equal(M.orderableInWindow(bite, at('02:10')), false);
  assert.equal(M.orderableInWindow(sake, at('02:10')), true);
  assert.equal(M.orderableInWindow(sake, at('02:40')), false);
});
test('伺服器：掃碼加點／兌換用時段菜單，送單檢查最後點餐', () => {
  const s = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(s, /async function currentMenu\(opt\)\{const w=tableOrders\.MenuLib\.orderWindow\(\)/);
  assert.match(s, /assertLinesInWindow\(items\);return tableOrders\.placeLines\(items,new Date\(\),null,guest\)\.items;/);
  assert.match(s, /pauseFor\(await contentValue\('ordering_pause'\),tableOrders\.MenuLib\.guestVenue\(\)\)/);
});
test('order.html 依時段過濾菜單並顯示最後點餐提示', () => {
  const h = readFileSync(new URL('../public/order.html', import.meta.url), 'utf8');
  assert.match(h, /MenuLib\.orderableInWindow\(it,WIN\)/);
  assert.match(h, /cafe_food_closed/);
});
test('order.html 常駐提醒最後點餐時間，30 分內轉橘色', () => {
  const h = readFileSync(new URL('../public/order.html', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('../public/order-lib.js', import.meta.url), 'utf8');
  assert.match(h, /function renderShift\(\)/);
  assert.match(h, /tr\(W2\.food\?'cafe_last_order':'cafe_food_closed'\)/);
  assert.match(h, /classList\.toggle\('soon',!PAUSED&&left!=null&&left<=30\)/);
  assert.match(h, /\.menu-status\.soon\{/);
  assert.match(h, /else renderShift\(\);\},30000\)/);
  for (const s of ['餐點點到 16:45・飲品點到 17:00', '餐點點到 02:00・酒水點到 02:30', 'Food until 16:45', 'フード02:00・ドリンク02:30まで']) assert.ok(lib.includes(s), s);
});

test('伺服器在送單時重新檢查末點，保留已送出及已結帳的明細', () => {
  const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const fn = source.match(/^function assertLinesInWindow\(items\).+$/m)[0];
  let now;
  const check = vm.runInNewContext('(' + fn + ')', {
    tableOrders: { MenuLib: { ...M, orderWindow: () => M.orderWindow(now) } },
  });
  now = '2026-12-28T08:44:59Z';
  check([food, coffee]);
  now = '2026-12-28T08:45:00Z';
  assert.throws(() => check([food, coffee]), { status: 409 });
  check([{ ...food, placed_at: 'earlier' }, coffee]);
  now = '2026-12-28T09:00:00Z';
  assert.throws(() => check([coffee]), { status: 409 });
  check([{ ...coffee, order_id: 'paid' }]);
});

test('在咖啡點餐頁四語顯示末點、打烊及內用規則，不更動三點水', () => {
  for (const [lang, outside] of Object.entries({ zh: '禁止攜帶外食', en: 'No outside food', ja: '持ち込み', ko: '외부 음식' })) {
    const t = globalThis.OrderLib.TEXT[lang];
    for (const key of ['cafe_last_order', 'cafe_food_closed']) {
      assert.ok(t[key].includes('16:45') && t[key].includes('17:00'), lang + '.' + key);
    }
    assert.match(t.cafe_orders_closed, /17:30/);
    for (const key of ['policy_note_cafe', 'cafe_policy']) {
      assert.ok(t[key].includes('17:30') && t[key].includes(outside), lang + '.' + key);
    }
    assert.match(t.cafe_policy, /10%/);
    assert.ok(!t.bar_policy.includes(outside));
  }
});

test('桌邊提示依台北時間於末點前半小時變色，並區分末點與打烊', () => {
  const page = readFileSync(new URL('../public/order.html', import.meta.url), 'utf8');
  const render = page.match(/function renderShift\(\)\{[\s\S]*?\n  \}/)[0];
  const elements = { '#menu-hours': {}, '#menu-shift-title': {}, '#menu-shift': {
    classList: { toggle(key, value) { this[key] = value; } },
  } };
  const t = globalThis.OrderLib.TEXT.zh;
  const shift = vm.runInNewContext('(' + render + ')', {
    MenuLib: M, PAUSED: null, tr: key => t[key], $: selector => elements[selector],
    Date: class extends Date { constructor() { super('2026-12-28T' + clock + ':00+08:00'); } },
  });
  let clock;
  for (const [time, key, soon] of [
    ['16:14', 'cafe_last_order', false], ['16:15', 'cafe_last_order', true],
    ['16:45', 'cafe_food_closed', true], ['17:00', 'cafe_orders_closed', false],
    ['17:30', 'closed_message', false], ['18:00', 'bar_last_order', false],
  ]) {
    clock = time;
    shift();
    assert.equal(elements['#menu-hours'].textContent, t[key], time);
    assert.equal(elements['#menu-shift'].classList.soon, soon, time);
  }
});
