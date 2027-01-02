import test from 'node:test';
import assert from 'node:assert/strict';
import C from '../lib/menu-content.js';
import T from '../lib/table-orders.js';
import brands from '../lib/menu-per-brand.js';

const ML = T.MenuLib;
const scope = { venue: 'CAFE', venues: ['CAFE'] };
const bagel = {
  id: 'bagel', zh: '原味貝果', venue: 'CAFE', cat: 'BREAD', price: 100, published: true,
  stock_day: '2027-01-02', stock_left: 7, auto_options: false,
  options: [
    { label: '加料', choices: [{ zh: '不加', add: 0 }, { zh: '加蛋', add: 20, ja: '卵を追加' }] },
    { label: '醬料', en: 'Sauce', choices: [{ zh: '不加', add: 0 }, { zh: '奶油起司', add: 35 }] },
  ],
};
const tea = { id: 'tea', zh: '蜂蜜紅茶', venue: 'CAFE', cat: 'TEA', price: 80, en: 'Honey Black Tea' };
const bar = { id: 'beer', zh: '啤酒', venue: 'BAR', cat: 'BEER', price: 200 };
const menu = JSON.stringify({ version: 1, items: [bagel, tea, bar] });
const additions = [{ label: '加料', en: 'Extras', ja: 'トッピング', ko: '추가',
  choices: [{ zh: '加蛋', en: 'Add egg', ko: '달걀 추가' }] }];
const translated = { id: bagel.id, source_zh: bagel.zh, en: 'Plain bagel', options_i18n: additions };
const translate = (rows, opts = scope) => C.translateItems(menu, rows, opts);
const editOptions = (options_i18n, extra = {}) => C.editItem(menu, { id: bagel.id, options_i18n, ...extra }, scope);

test('自訂選項列出所有中文鍵，翻譯部分更新不動選項順序、原譯文或計價', () => {
  assert.deepEqual(C.view(tea).options_i18n, []);
  const { item, json, created } = editOptions(additions, { en: 'Plain bagel' });
  assert.equal(created, false);
  const view = C.view(item);
  assert.equal(view.options_text, '加料：不加、加蛋+20\n醬料：不加、奶油起司+35');
  assert.deepEqual(view.options_i18n, [
    { label: '加料', en: 'Extras', ja: 'トッピング', ko: '추가',
      choices: [{ zh: '不加' }, { zh: '加蛋', ja: '卵を追加', en: 'Add egg', ko: '달걀 추가' }] },
    { label: '醬料', en: 'Sauce', choices: [{ zh: '不加' }, { zh: '奶油起司' }] },
  ]);
  assert.deepEqual(item.options, ML.parseMenuDoc(json).items[0].options);
  assert.equal(ML.optionAdd(item, '加料：加蛋 +$999；醬料：奶油起司'), 55);
  assert.equal(ML.optionAdd(item, 'Extras：Add egg +$20'), 0);
  assert.equal(item.price, bagel.price);
  assert.equal(item.stock_left, bagel.stock_left);
  assert.equal(item.auto_options, false);
  assert.equal(item.published, true);
  const more = C.editItem(json, { id: bagel.id, options_i18n: [
    { label: '醬料', choices: [{ zh: '不加', en: 'No sauce' }] },
  ] }, scope);
  assert.equal(more.item.options[1].choices[0].en, 'No sauce');
  assert.equal(more.item.options[0].choices[0].en, undefined);
  assert.equal(more.item.options[0].choices[1].en, 'Add egg');
});

test('舊編輯器、整份存檔及估清不丟翻譯，改名不套舊譯文，排序依中文鍵', () => {
  const { json } = translate([translated]);
  const reordered = '醬料：奶油起司+35、不加\n加料：加蛋+25、不加';
  const edited = C.editItem(json, { id: bagel.id, options_text: reordered }, scope);
  assert.equal(ML.optionsToText(edited.item.options), reordered);
  assert.equal(edited.item.options[0].en, 'Sauce');
  assert.equal(edited.item.options[1].choices[0].en, 'Add egg');
  assert.equal(edited.item.options[1].choices[1].en, undefined);
  const renamed = C.editItem(json, { id: bagel.id, options_text: '加料：不加、加菇+20\n沾醬：不加、奶油起司+35' }, scope);
  assert.equal(renamed.item.options[0].en, 'Extras');
  assert.equal(renamed.item.options[0].choices[1].en, undefined);
  assert.equal(renamed.item.options[1].en, undefined);
  const stale = JSON.parse(menu);
  stale.items[0].stock_left = 0;
  stale.items[0].options = ML.optionsFromText(reordered);
  stale.items[0].options[1].en = 'Old label';
  const saved = JSON.parse(T.keepLiveMenuFields(json, JSON.stringify(stale))).items[0];
  assert.deepEqual(saved.options, edited.item.options);
  assert.equal(saved.stock_left, 7);
  assert.deepEqual(C.editItem(json, { id: bagel.id, options_text: '' }, scope).item.options, []);
  assert.deepEqual(C.editItem(json, { id: bagel.id, sort: 2 }, scope).item.options, JSON.parse(json).items[0].options);
});

test('選項翻譯拒絕錯字、重複鍵、無效值、額外欄位及混合加價操作', () => {
  const egg = { zh: '加蛋', en: 'Add egg' };
  const group = { label: '加料', en: 'Extras' };
  for (const value of [null, {}, [], [null], [group, group], [{ ...group, label: ' 加料' }],
    [{ label: '加料' }], [{ ...group, price: 1 }], [{ ...group, choices: [] }],
    ...[[egg, egg], [{ ...egg, zh: '蛋' }], [{ ...egg, add: 1 }], [{ zh: '加蛋' }], [null]]
      .map(choices => [{ ...group, choices }])]) {
    assert.throws(() => editOptions(value), e => e.status === 400 || e.status === 409);
  }
  for (const en of [null, true, [], {}, '', ' ', '\u200b', '\u202eabc', '<b>Tea</b>', 'a\nb', 'a'.repeat(81)]) {
    assert.throws(() => editOptions([{ ...group, en }]), { status: 400 });
  }
  for (const extra of [{ price: 9 }, { zh: '蛋餅' }, { options_text: '' }, { published: false }, { item_id: 'tea' }]) {
    assert.throws(() => editOptions(additions, extra), { status: 400 });
  }
});

test('批次每筆比對原名，只變更本店指定欄位，回傳與輸入相同的品項順序', () => {
  const teaUpdate = { id: tea.id, source_zh: tea.zh, ja: 'はちみつ紅茶', note_ko: '꿀 홍차' };
  const { json, items } = translate([teaUpdate, translated]);
  const changed = JSON.parse(json);
  assert.deepEqual(changed.items[1], { ...tea, ja: teaUpdate.ja, note_ko: teaUpdate.note_ko });
  assert.deepEqual(items, [changed.items[1], changed.items[0]]);
  assert.deepEqual(changed.items[2], bar);
  assert.deepEqual(Object.keys(brands.changedRows(menu, json)), ['menu:CAFE']);
  assert.equal(changed.items[0].options[0].choices[1].add, 20);
  assert.equal(changed.items[0].options[0].choices[1].en, 'Add egg');
  assert.equal(changed.items[0].options[0].choices[1].ja, '卵を追加');
});

test('整批拒絕跨店、重複 id、改名、空白翻譯、價錢或其他欄位，不得部分寫入', () => {
  const row = { id: tea.id, source_zh: tea.zh, ko: '꿀 홍차' };
  for (const bad of [null, {}, [], [translated, translated], [translated, null],
    [translated, { id: tea.id, source_zh: tea.zh }], [{ id: tea.id, en: 'Tea' }],
    ...[{ ko: '' }, { ko: false }, { price: 0 }, { published: true }, { zh: 'x' }, { options: [] },
      { note_ja: 'x'.repeat(601) }, { staff_pin: '1234' }].map(extra => [translated, { ...row, ...extra }])]) {
    assert.throws(() => translate(bad), { status: 400 });
  }
  assert.throws(() => translate([translated, { ...row, source_zh: '蜂蜜茶' }]), { status: 409 });
  assert.throws(() => translate([translated, { ...row, id: 'missing' }]), { status: 404 });
  assert.throws(() => translate([translated, { id: bar.id, source_zh: bar.zh, en: 'Beer' }]), { status: 403 });
  for (const opts of [{}, { venue: 'BAR' }, { venue: 'CAFE', venues: [] }, { venue: 'CAFE', venues: ['BAR'] }]) {
    assert.throws(() => translate([translated], opts), { status: 403 });
  }
  assert.equal(JSON.parse(menu).items[0].en, undefined);
});

test('批次上限 20 筆、現有菜單重複鍵及舊式字串選項', () => {
  const items = Array.from({ length: 21 }, (_, i) => ({ ...tea, id: 't' + i, zh: '紅茶' + i }));
  const rows = items.map(it => ({ id: it.id, source_zh: it.zh, en: 'Tea' }));
  const raw = JSON.stringify({ items });
  assert.equal(C.translateItems(raw, rows.slice(0, 20), scope).items.length, 20);
  assert.throws(() => C.translateItems(raw, rows, scope), { status: 400 });
  for (const duplicate of [
    [bagel, bagel],
    [{ ...bagel, options: [bagel.options[0], bagel.options[0]] }],
    [{ ...bagel, options: [{ label: '加料', choices: ['不加', '加蛋', { zh: '加蛋', add: 30 }] }] }],
  ]) {
    assert.throws(() => C.translateItems(JSON.stringify({ items: duplicate }), [translated], scope), { status: 409 });
  }
  const legacy = { ...bagel, options: [{ label: '加料', choices: ['不加', '加蛋'] }] };
  const [result] = C.translateItems(JSON.stringify({ items: [legacy] }), [translated], scope).items;
  assert.deepEqual(result.options[0].choices[1], { zh: '加蛋', add: 0, en: 'Add egg', ko: '달걀 추가' });
});
