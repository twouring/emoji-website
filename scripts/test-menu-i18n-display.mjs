import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { DomUtils, parseDocument } from 'htmlparser2';

const require = createRequire(import.meta.url);
require('../public/menu-lib.js');
require('../public/order-lib.js');
const { MenuLib: M, OrderLib: O } = globalThis;
const T = require('../lib/table-orders.js');
const C = require('../lib/menu-content.js');
const read = file => readFileSync(new URL('../public/' + file, import.meta.url), 'utf8');
const food = M.normalizeItem({
  id: 'toast', venue: 'CAFE', cat: 'BREAD', zh: '吐司', en: 'Toast', ja: 'トースト', price: 100, published: true,
  options: [{
    label: '加料', en: 'Extras', ja: 'トッピング', ko: '추가',
    choices: [
      { zh: '不加', en: 'None', ja: 'なし', ko: '없음' },
      { zh: '美式炒蛋', en: 'Scrambled eggs', add: 35 },
      { zh: '加蛋', en: 'Egg', ja: '卵', ko: '달걀', add: 20 },
    ],
  }],
});
const combo = M.normalizeItem({
  id: 'set', venue: 'CAFE', cat: 'COMBO', zh: '早餐', price: 150, published: true,
  combo: M.comboFromText('主餐：吐司+10'),
});
const items = [food, combo], guest = 'guest12345';
const menu = new Map(items.map(it => [it.id, it]));

test('各語系顯示譯名與原加價，缺譯時韓文退英文、日文退中文，估清依中文比對', () => {
  for (const [lang, label, egg, scrambled] of [
    ['zh', '加料', '加蛋', '美式炒蛋'], ['en', 'Extras', 'Egg', 'Scrambled eggs'],
    ['ja', 'トッピング', '卵', '美式炒蛋'], ['ko', '추가', '달걀', 'Scrambled eggs'],
  ]) {
    const [group] = O.optionGroups(food, lang);
    assert.equal(group.label, label);
    assert.equal(group.choices[1], scrambled + ' +$35');
    const [available] = O.optionGroups(food, lang, { offNames: new Set(['美式炒蛋']) });
    assert.equal(available.choices[1], egg + ' +$20');
    assert.deepEqual(O.choiceValues(available), ['不加', '加蛋 +$20']);
    assert.equal(O.optionSegment(available, available.choices[1]), '加料：加蛋 +$20');
    assert.equal(O.displayOptionNote(food, '加料：加蛋 +$20；不要切', lang), label + '：' + egg + ' +$20；不要切');
  }
  assert.equal(O.displayOptionNote(food, '加料：加蛋 +$15', 'ko'), '加料：加蛋 +$15');
  assert.equal(O.displayOptionNote(null, '加料：加蛋 +$20', 'en'), '加料：加蛋 +$20');
});

// 執行桌邊點餐頁的渲染、回填及組單函式。以解析後的 input 驗證實際表單值。
function page(lang, rows = items) {
  const html = read('order.html');
  const slice = (from, to) => html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)));
  const radios = new Map();
  const body = {
    set innerHTML(value) {
      this.markup = value;
      radios.clear();
      for (const input of DomUtils.findAll(n => n.name === 'input', parseDocument(value).children)) {
        const { name, value, checked } = input.attribs;
        if (!radios.has(name)) radios.set(name, []);
        const group = radios.get(name);
        const button = { value, get checked() { return group.selected === this; },
          set checked(on) { if (on) group.selected = this; } };
        group.push(button);
        button.checked = checked !== undefined;
      }
    },
  };
  const inputs = selector => radios.get(selector.match(/name="([^"]+)"/)?.[1]) || [];
  const ctx = {
    MenuLib: M, OrderLib: O, MENU: rows, MENU_DOC: { items: rows }, VENUE: 'CAFE', LANG: lang,
    MATERIAL_OFF: new Set(), PAUSED: false, money: String, openSheet() {},
    $: sel => sel === '#detail-body' ? body : sel === '#detail-note' ? null : {},
    document: { querySelectorAll: inputs, querySelector: sel => inputs(sel).selected },
  };
  vm.runInNewContext([
    slice('var esc=function', 'var icon=function'), slice('var tr=function', 'function applyLanguage()'),
    slice('function comboPool()', 'var SHEET_OPEN='), slice('function prefillEdit(', 'var unpaid='),
  ].join('\n'), ctx);
  return { ...ctx, body, radios };
}

test('單點顯示外文但送出中文鍵，跨語系重開編輯保留選擇與定價', () => {
  const en = page('en');
  en.openItem(food.id);
  assert.match(en.body.markup, /value="加蛋 \+\$20"[^>]*><span>Egg \+\$20<\/span>/);
  en.radios.get('opt_x0')[2].checked = true;
  const [line] = T.addLine([], menu, { item_id: food.id, qty: 1, guest, note: en.optionNote() });
  assert.equal(line.note, '加料：加蛋 +$20');
  assert.equal(line.price, 120);
  const ko = page('ko');
  ko.openItem(food.id, line);
  assert.equal(ko.displayNote(line), '추가：달걀 +$20');
  assert.equal(ko.optionNote(), line.note);
});

test('套餐選項顯示外文，回填與送單使用中文，餐點與選項分別計價', () => {
  const en = page('en');
  en.openItem(combo.id);
  assert.match(en.body.markup, /Toast・Extras/);
  en.radios.get('opt_main__0__x0')[2].checked = true;
  const [line] = T.addLine([], menu, { item_id: combo.id, qty: 1, guest, ...en.comboBody() });
  assert.equal(line.parts[0].note, '加料：加蛋 +$20');
  assert.equal(line.price, 180);
  const ja = page('ja');
  ja.openItem(combo.id, line);
  assert.match(ja.partsLines(line), /トースト（トッピング：卵 \+\$20）/);
  assert.deepEqual(ja.comboBody().combo, en.comboBody().combo);
});

test('同譯名、同價選項仍送出正確的中文鍵，HTML 特殊字元安全顯示', () => {
  const it = structuredClone(food);
  it.options[0].en = 'A & "B"';
  for (const c of it.options[0].choices.slice(1)) { c.en = 'Egg'; c.add = 20; }
  const en = page('en', [it]);
  en.openItem(it.id);
  assert.match(en.body.markup, /A &amp; &quot;B&quot;/);
  en.radios.get('opt_x0')[2].checked = true;
  assert.equal(en.optionNote(), '加料：加蛋 +$20');
});

test('POS 文字表單重存及行內同步沿用中文鍵，保留譯文、更新加價和排序', () => {
  const ctx = { MenuLib: M, MENU_DOC: { items: [] } };
  vm.runInNewContext(read('pos-content.js'), ctx);
  const doc = JSON.stringify({ version: 1, items: [food] });
  const saved = C.editItem(doc, { id: food.id, options_text: '加料：不加、加蛋+25、美式炒蛋+35' }, { venues: ['CAFE'] });
  ctx.mcSyncMenu(C.view(saved.item));
  assert.deepEqual(ctx.MENU_DOC.items[0].options, saved.item.options);
  assert.equal(O.optionGroups(ctx.MENU_DOC.items[0], 'en')[0].choices[1], 'Egg +$25');
  ctx.mcSyncMenu({ id: food.id, options_text: C.view(saved.item).options_text });
  assert.deepEqual(ctx.MENU_DOC.items[0].options, saved.item.options);
});
