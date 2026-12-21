import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import '../public/order-lib.js';

const O = globalThis.OrderLib;

test('AA 平均分帳以整數元分配，尾差不遺失', () => {
  assert.deepEqual(O.splitBill(1000, 3), { base: 333, remainder: 1, people: 3, total: 1000 });
  assert.deepEqual(O.splitBill(900, 3), { base: 300, remainder: 0, people: 3, total: 900 });
});

test('AA 人數限制為 2–20，金額不得為負數', () => {
  assert.throws(() => O.splitBill(100, 1));
  assert.throws(() => O.splitBill(100, 21));
  assert.throws(() => O.splitBill(-1, 2));
});

test('中英文字典涵蓋桌邊點餐與 AA 結帳核心文案', () => {
  assert.equal(O.text('zh', 'split_evenly'), '平均分攤');
  assert.equal(O.text('en', 'split_evenly'), 'Split evenly');
  assert.equal(O.text('en', 'checkout_title'), 'Pay at the counter after dining');
  assert.equal(O.text('en', 'my_items'), 'Pay my own items');
});


test('飲料規格依供應方式限制；熱飲不顯示冰塊、冷飲不提供常溫', () => {
  assert.equal(O.text('ja', 'checkout_title'), 'お食事後にカウンターで会計');
  const latte = O.optionGroups({ cat: 'COFFEE', zh: '拿鐵咖啡' }, 'zh');
  assert.deepEqual(latte.map(g => g.key), ['temperature', 'ice']);
  assert.deepEqual(O.activeOptionGroups(latte, { temperature: '熱' }).map(g => g.key), ['temperature']);
  assert.deepEqual(O.activeOptionGroups(latte, { temperature: '冰' }).map(g => g.key), ['temperature', 'ice']);
  assert.deepEqual(O.optionGroups({ cat: 'TEA', zh: '紅烏龍', note: '紅烏龍茶葉、熱水。' }, 'zh'), [], '固定熱泡茶不問糖冰');
  const sparkling = O.optionGroups({ cat: 'SPARKLING', zh: '柚子氣泡' }, 'zh');
  assert.deepEqual(sparkling.map(g => g.key), ['ice'], '氣泡飲不可調甜度');
  const matchaIchigo = O.optionGroups({ cat: 'BEVERAGE', zh: '宇治抹茶草莓牛乳', en: 'Uji Matcha Strawberry Milk' }, 'zh');
  assert.deepEqual(matchaIchigo.map(g => g.key), ['ice'], '宇治抹茶草莓牛乳只能冰');
  const lovingFeeling = O.optionGroups({ cat: 'BEVERAGE', zh: '戀愛的感覺', en: 'That Loving Feeling' }, 'zh');
  assert.deepEqual(lovingFeeling.map(g => g.key), ['ice'], '戀愛的感覺只能冰');
  assert.deepEqual(lovingFeeling.find(g => g.key === 'ice').choices, ['正常冰', '少冰']);
  assert.deepEqual(latte.find(g => g.key === 'ice').choices, ['正常冰', '少冰'], '所有飲品冰塊僅正常冰／少冰（11/18 拔除去冰）');
  for (const l of ['en', 'ja', 'ko']) assert.equal(O.optionGroups({ cat: 'COFFEE', zh: '拿鐵咖啡' }, l).find(g => g.key === 'ice').choices.length, 2);
  assert.equal(O.optionZh('Ice：No ice (small crushed ice)'), '冰塊：去冰（有小碎冰）', '舊單據的去冰仍可翻回中文');
});

test('現行完整菜單逐品檢查：麵類無飯量、固定熱飲無冰塊、冰塊依冰飲條件顯示', () => {
  const c = { window: {} }; vm.createContext(c);
  vm.runInContext(fs.readFileSync(new URL('../public/menu-data.js', import.meta.url), 'utf8'), c);
  for (const item of c.window.__MENU_SEED) {
    const groups = O.optionGroups(item, 'zh'), keys = groups.map(g => g.key), tag = `${item.venue}/${item.zh}`;
    assert.ok(!(keys.includes('rice') && keys.includes('noodle')), `${tag} 不可同時有飯量與麵量`);
    if (/麵|noodle|pasta|udon|soba|義大利/i.test([item.zh,item.en].join(' '))) assert.ok(!keys.includes('rice'), `${tag} 麵類不可有飯量`);
    if (/熱水|hot water/i.test(item.note || '')) assert.ok(!keys.includes('ice'), `${tag} 固定熱飲不可有冰塊`);
    if (keys.includes('temperature') && keys.includes('ice')) assert.deepEqual(groups.find(g => g.key === 'ice').when, { key: 'temperature', value: '冰' }, `${tag} 冰塊需受冰飲條件限制`);
  }
});

test('麵量、飯量只能正常／減量，不能加量（KK 11/7）', () => {
  assert.deepEqual(O.optionGroups({ cat: 'JAPANESE', zh: '柚香紫蘇雞腿冷蕎麥麵' }, 'zh').map(g => g.key), ['noodle']);
  assert.deepEqual(O.optionGroups({ cat: 'MAIN', zh: '濃香味噌肉醬烏龍麵附溫泉蛋' }, 'zh').find(g => g.key === 'noodle').choices.slice(), ['正常麵', '少麵']);
  assert.deepEqual(O.optionGroups({ cat: 'MAIN', zh: '炙燒明太子烤飯糰茶泡飯' }, 'zh').find(g => g.key === 'rice').choices.slice(), ['正常飯', '少飯']);
  assert.deepEqual(O.optionGroups({ cat: 'MAIN', zh: '牛肉麵飯' }, 'zh').map(g => g.key), ['noodle'], '品名同時命中時麵量優先');
  for (const l of ['zh', 'en', 'ja', 'ko']) for (const zh of ['醬香野菇蕎麥麵附溫泉蛋', '太陽蛋番茄雞肉乾咖哩飯']) {
    const g = O.optionGroups({ cat: 'MAIN', zh }, l).find(x => x.key === 'rice' || x.key === 'noodle');
    assert.equal(g.choices.length, 2, `${l}/${zh} 只能兩選`);
    assert.ok(!g.choices.some(c => /多|Extra|多め|많이/.test(c)), `${l}/${zh} 不可加量`);
  }
  assert.equal(O.optionZh('Noodle amount：Extra noodles'), '麵量：麵多', '舊單據的麵量仍能翻回中文');
  assert.equal(O.optionZh('Rice amount：Less rice'), '飯量：少飯');
  assert.deepEqual(O.optionGroups({ cat: 'MAIN', zh: '烤雞腿排' }, 'zh'), [], 'MAIN 類別本身不等於有飯');
  assert.deepEqual(O.optionGroups({ cat: 'BREAD', zh: '開放式三明治', note: '使用酸種麵包' }, 'zh'), [], '產品說明中的「麵包」不等於麵量');
});

test('12/7 在咖啡飲品固定甜度：美式、拿鐵以外的在咖啡飲品多一行「糖度：固定甜度」，三點水與餐點不變', () => {
  const O = globalThis.OrderLib;
  const M = { normalizeItem: x => x };   // optionGroups 只看 cat／zh／venue
  const g = (zh, cat, venue, lang = 'zh') => O.optionGroups(M.normalizeItem({ zh, cat, venue, price: 100 }), lang);
  const sugar = gs => gs.find(x => x.key === 'sugar');
  for (const [zh, cat] of [['黑糖拿鐵', 'COFFEE'], ['柚子泡泡', 'SPARKLING'], ['在地台東紅烏龍（熱）', 'TEA'], ['宇治抹茶牛乳', 'BEVERAGE'], ['宇治抹茶草莓牛乳', 'BEVERAGE'], ['可可牛乳', 'BEVERAGE'], ['戀愛的感覺', 'BEVERAGE'], ['黑糖牛乳', 'BEVERAGE']]) {
    const s = sugar(g(zh, cat, 'CAFE'));
    assert.ok(s, zh); assert.deepEqual(s.choices, ['固定甜度']); assert.equal(s.label, '糖度'); assert.equal(s.fixed, true);
  }
  assert.equal(sugar(g('美式咖啡', 'COFFEE', 'CAFE')), undefined);
  assert.equal(sugar(g('拿鐵咖啡', 'COFFEE', 'CAFE')), undefined);
  assert.equal(sugar(g('柚子氣泡', 'SPARKLING', 'BAR')), undefined);
  assert.equal(sugar(g('鹽烤雞腿昆布飯糰', 'JAPANESE', 'CAFE')), undefined);
  assert.deepEqual(sugar(g('黑糖拿鐵', 'COFFEE', 'CAFE', 'en')).choices, ['Fixed sweetness']);
  assert.equal(O.optionZh('Sweetness：Fixed sweetness'), '糖度：固定甜度');
  assert.equal(O.optionZh('甘さ：甘さ固定'), '糖度：固定甜度');
});

test('12/17 皇家鮮奶茶：糖度可選半糖／無糖（預設半糖），仍有冰熱，其他飲品維持固定甜度', () => {
  const O = globalThis.OrderLib;
  const gs = (lang = 'zh') => O.optionGroups({ zh: '皇家鮮奶茶', cat: 'BEVERAGE', venue: 'CAFE', price: 160 }, lang);
  const s = gs().find(x => x.key === 'sugar');
  assert.equal(s.choices.join('|'), '半糖|無糖'); assert.ok(!s.fixed);
  assert.equal(gs().map(x => x.key).join('|'), 'temperature|ice|sugar');
  assert.equal(gs('en').find(x => x.key === 'sugar').choices.join('|'), 'Half sugar|No sugar');
  assert.equal(O.optionZh('Sweetness：No sugar'), '糖度：無糖');
  assert.ok(O.optionGroups({ zh: '宇治抹茶牛乳', cat: 'BEVERAGE', venue: 'CAFE', price: 220 }, 'zh').find(x => x.key === 'sugar').fixed);
});

test('12/17 只有皇家鮮奶茶、紅烏龍牛乳可選半糖／無糖', () => {
  const O = globalThis.OrderLib;
  const s = O.optionGroups({ zh: '紅烏龍牛乳', cat: 'BEVERAGE', venue: 'CAFE', price: 250 }, 'zh').find(x => x.key === 'sugar');
  assert.equal(s && s.choices.join('|'), '半糖|無糖'); assert.ok(!s.fixed);
  for (const zh of ['可可牛乳', '戀愛的感覺', '黑糖牛乳']) {
    const f = O.optionGroups({ zh, cat: 'BEVERAGE', venue: 'CAFE', price: 200 }, 'zh').find(x => x.key === 'sugar');
    assert.ok(f && f.fixed, zh + ' 維持固定甜度');
  }
  // 只留冰塊的宇治抹茶草莓牛乳不加甜度選項
  const uji = O.optionGroups({ zh: '宇治抹茶草莓牛乳', cat: 'BEVERAGE', venue: 'CAFE', price: 230, auto_options: false }, 'zh');
  assert.ok(!uji.some(x => x.key === 'sugar' && !x.fixed));
  assert.equal(O.optionGroups({ zh: '紅烏龍牛乳', cat: 'BEVERAGE', venue: 'BAR', price: 250 }, 'zh').find(x => x.key === 'sugar'), undefined);
});

test('12/17 喫茶時光漂浮飲：三款固定冰量、無溫度；漂浮冰紅茶可選半糖／無糖，其餘固定甜度', () => {
  const g = (zh, cat) => O.optionGroups({ venue: 'CAFE', cat, zh }, 'zh');
  for (const [zh, cat] of [['漂浮海洋泡泡', 'SPARKLING'], ['漂浮海洋泡泡（冰）', 'SPARKLING'], ['戀愛漂浮', 'BEVERAGE'], ['終極版戀愛的感覺', 'BEVERAGE'], ['漂浮冰紅茶', 'TEA']]) {
    const gs = g(zh, cat);
    assert.ok(!gs.some(x => x.key === 'temperature'), zh);
    const ice = gs.find(x => x.key === 'ice');
    assert.equal(ice.choices.join('|'), '固定冰量', zh);
    assert.equal(ice.fixed, true, zh);
  }
  assert.equal(g('漂浮冰紅茶', 'TEA').find(x => x.key === 'sugar').choices.join('|'), '半糖|無糖');
  assert.equal(g('漂浮海洋泡泡', 'SPARKLING').find(x => x.key === 'sugar').choices.join('|'), '固定甜度');
  assert.equal(g('終極版戀愛的感覺', 'BEVERAGE').find(x => x.key === 'sugar').choices.join('|'), '固定甜度');
  // 12/21 改名後的戀愛漂浮：不能選熱，英文版也只有固定冰量
  assert.ok(!O.optionGroups({ venue: 'CAFE', cat: 'BEVERAGE', zh: '戀愛漂浮' }, 'en').some(x => x.key === 'temperature'));
  assert.equal(O.optionGroups({ venue: 'CAFE', cat: 'BEVERAGE', zh: '戀愛漂浮' }, 'en').find(x => x.key === 'ice').choices.join('|'), 'Fixed ice');
  assert.equal(O.optionGroups({ venue: 'CAFE', cat: 'SPARKLING', zh: '海洋泡泡' }, 'zh').find(x => x.key === 'ice').choices.join('|'), '正常冰|少冰');
  assert.equal(O.optionGroups({ venue: 'CAFE', cat: 'SPARKLING', zh: '漂浮海洋泡泡' }, 'en').find(x => x.key === 'ice').choices.join('|'), 'Fixed ice');
});

test('12/21 只能冰的飲品改名加「（冰）」後仍只能冰；戀愛的感覺加購鮮奶油接在冰塊後', () => {
  const g = (zh, cat, extra = {}) => O.optionGroups({ venue: 'CAFE', cat, zh, ...extra }, 'zh');
  for (const [zh, cat] of [['西西里咖啡（冰）', 'COFFEE'], ['柚子美式（冰）', 'COFFEE'], ['戀愛的感覺（冰）', 'BEVERAGE'], ['柚子泡泡（冰）', 'SPARKLING'], ['莓果泡泡（冰）', 'SPARKLING'], ['鳳梨泡泡（冰）', 'SPARKLING']]) {
    const gs = g(zh, cat);
    assert.ok(!gs.some(x => x.key === 'temperature'), zh);
    assert.equal(gs.find(x => x.key === 'ice').choices.join('|'), '正常冰|少冰', zh);
  }
  assert.equal(g('漂浮海洋泡泡（冰）', 'SPARKLING').find(x => x.key === 'ice').choices.join('|'), '固定冰量');
  const ML = globalThis.MenuLib;
  if (ML && ML.normalizeItem) {
    const it = ML.normalizeItem({ venue: 'CAFE', cat: 'BEVERAGE', zh: '戀愛的感覺（冰）', price: 190, options_text: '加購：不加、鮮奶油+20' });
    const keys = O.optionGroups(it, 'zh').map(x => x.key).join('|');
    assert.match(keys, /^ice\|sugar\|x0$/);
  }
});
