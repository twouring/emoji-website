import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const T = require('../lib/table-orders');
const M = T.MenuLib;
const win = { MenuLib: M };
vm.runInNewContext(fs.readFileSync(new URL('../public/order-lib.js', import.meta.url), 'utf8'), { window: win, global: win, globalThis: win, console, MenuLib: M });
const O = win.OrderLib;

const plate = M.normalizeItem({
  id: 'm_plate', venue: 'CAFE', cat: 'BREAD', zh: '在咖啡輕鬆自選盤', price: 250, published: true, auto_options: false,
  options: M.optionsFromText('主食：酸種、貝果、可頌+20\n醬料一：不加、奶油起司+10、美式炒蛋+35\n配料一：不加、美式炒蛋+35、燻鮭魚+60'),
});

test('optionChoiceOff：不加永遠可選；對到估清庫存名才隱藏', () => {
  const off = new Set(['美式炒蛋', '冷凍燻鮭魚']);
  assert.equal(M.optionChoiceOff('不加', off), false);
  assert.equal(M.optionChoiceOff('美式炒蛋', off), true);
  assert.equal(M.optionChoiceOff('燻鮭魚', off), true);
  assert.equal(M.optionChoiceOff('貝果', off), false);
  assert.equal(M.optionChoiceOff('美式炒蛋', new Set()), false);
});

test('optionGroups 隱藏已估清的加購，整道餐仍可點', () => {
  const g = O.optionGroups(plate, 'zh', { offNames: new Set(['美式炒蛋', '冷凍燻鮭魚']) });
  const sauce = g.find(x => x.label === '醬料一');
  const topping = g.find(x => x.label === '配料一');
  assert.ok(sauce.choices.join('|').includes('不加'));
  assert.ok(!sauce.choices.join('|').includes('美式炒蛋'));
  assert.ok(!topping.choices.join('|').includes('燻鮭魚'));
  assert.ok(g.find(x => x.label === '主食'));
});

test('客人加點估清中的加購會 409；沒帶 offNames 不擋（櫃檯）', () => {
  const menu = new Map([[plate.id, plate]]);
  const guest = 'abcdefgh';
  assert.throws(() => T.addLine([], menu, { item_id: plate.id, qty: 1, guest, note: '主食：酸種；醬料一：美式炒蛋 +$35；配料一：不加', offNames: ['美式炒蛋'] }), /今日估清/);
  const ok = T.addLine([], menu, { item_id: plate.id, qty: 1, guest, note: '主食：酸種；醬料一：不加；配料一：不加' });
  assert.equal(ok[0].zh, '在咖啡輕鬆自選盤');
  const staff = T.addLine([], menu, { item_id: plate.id, qty: 1, guest, note: '主食：酸種；醬料一：美式炒蛋 +$35；配料一：不加' });
  assert.ok(staff[0].price > 250);
});

test('optionAddonUsages 列出用到該食材的加購品項', () => {
  const u = M.optionAddonUsages([plate], '美式炒蛋');
  assert.ok(u.some(x => x.zh === '在咖啡輕鬆自選盤' && x.choice === '美式炒蛋'));
});
