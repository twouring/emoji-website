// scripts/test-menu-lib.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const code = fs.readFileSync(new URL('../public/menu-lib.js', import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(code, { window, console });
const M = window.MenuLib;

test('CATS includes SNACK, BEER, BOTTLE', () => {
  assert.ok(M.CATS.includes('SNACK'));
  assert.ok(M.CATS.includes('COFFEE'));
  assert.ok(M.CATS.includes('BEER'));
  assert.ok(M.CATS.includes('BOTTLE'));
  assert.equal(M.CAT_LABEL.BEER.zh, '啤酒');
  assert.equal(M.CAT_LABEL.BOTTLE.zh, '整瓶');
  assert.equal(M.stationOf({ cat: 'BEER' }), 'bar');
  assert.equal(M.stationOf({ cat: 'BOTTLE' }), 'bar');
  assert.equal(M.normalizeItem({ cat: 'BEER', zh: '生啤', price: 240 }).alcohol, true);
  assert.equal(M.normalizeItem({ cat: 'BOTTLE', zh: '整瓶', price: 3200 }).alcohol, true);
});

test('venue defaults to CAFE; sortItems groups CAFE before BAR', () => {
  const a = M.normalizeItem({ cat: 'COFFEE', zh: 'a', price: 1, emo: 1 });
  assert.equal(a.venue, 'CAFE');
  const b = M.normalizeItem({ venue: 'BAR', cat: 'COFFEE', zh: 'b', price: 1, emo: 1 });
  const sorted = M.sortItems([b, a]);
  assert.deepEqual(sorted.map(x => x.zh), ['a', 'b']);
  assert.equal(M.validateDoc({ version: 1, items: [{ ...a, venue: 'XX' }] }).ok, false);
});

test('renderMenuHtml groups by venue then cat', () => {
  const items = M.sortItems([
    M.normalizeItem({ venue: 'BAR', cat: 'ALCOHOL', zh: '琴通寧', en: 'GIN TONIC', price: 250, published: true }),
    M.normalizeItem({ venue: 'CAFE', cat: 'TEA', zh: '果茶', price: 220, published: true }),
    M.normalizeItem({ venue: 'CAFE', cat: 'COFFEE', zh: '拿鐵', price: 180, published: true }),
  ]);
  const html = M.renderMenuHtml(items, 'zh', '空');
  assert.ok(html.indexOf('id="menu-cafe"') < html.indexOf('id="menu-bar"'));
  assert.ok(html.indexOf('拿鐵') < html.indexOf('果茶'));
  assert.ok(html.includes('menu-notice')); // alcohol present
  assert.ok(html.includes('<s>') === false); // no member price → no strikethrough
  assert.equal(M.renderMenuHtml([], 'en', 'Menu coming soon.'), '<p class="menu-empty">Menu coming soon.</p>');
});

test('在咖啡、三點水公開菜單都不顯示聚落價（只顯示一般價、不附聚落價說明）', () => {
  for (const venue of ['CAFE', 'BAR']) {
    const item = M.normalizeItem({ venue, cat: 'COFFEE', zh: '拿鐵', price: 180, emo: 150, published: true });
    for (const lang of ['zh', 'en', 'ja']) {
      const html = M.renderMenuHtml([item], lang, '');
      assert.doesNotMatch(html, /聚落|Hub rate|ハブ価格|NT\$150/, venue + ' ' + lang);
      assert.match(html, /NT\$180/);
    }
    assert.equal(M.memberPrice(item), 150, 'POS／App 結帳仍套聚落價');
  }
});

test('image field: kept, validated, rendered', () => {
  const it = M.normalizeItem({ cat: 'COFFEE', zh: '拿鐵', price: 180, image: ' https://x.test/a.jpg ', published: true });
  assert.equal(it.image, 'https://x.test/a.jpg');
  assert.equal(M.validateDoc({ version: 1, items: [it] }).ok, true);
  assert.equal(M.validateDoc({ version: 1, items: [{ ...it, image: 'javascript:alert(1)' }] }).ok, false);
  assert.equal(M.validateDoc({ version: 1, items: [{ ...it, image: '/uploads/menu/a.jpg' }] }).ok, true);
  const html = M.renderMenuHtml([it], 'zh', '');
  assert.ok(html.includes('class="menu-item__img" src="https://x.test/a.jpg"'));
  assert.ok(html.includes('decoding="async"'));
  assert.ok(!M.renderMenuHtml([{ ...it, image: '' }], 'zh', '').includes('menu-item__img'));
  assert.equal(M.accelImage('https://www.emoji.tw/ig-media/assets/foo.jpg', 440), '/ig-media/assets/foo.jpg?w=440');
  assert.equal(M.accelImage('/ig-media/assets/foo.png', 720), '/ig-media/assets/foo.png?w=720');
  assert.equal(M.accelImage('https://cdn.example/a.jpg', 440), 'https://cdn.example/a.jpg');
  const local = M.renderMenuHtml([M.normalizeItem({ ...it, image: 'https://www.emoji.tw/ig-media/assets/foo.jpg' })], 'zh', '');
  assert.ok(local.includes('src="/ig-media/assets/foo.jpg?w=440"'));
});

test('sortItems puts food before drinks, drinks before sake; new cats keep alcohol flag', () => {
  const items = M.sortItems([
    M.normalizeItem({ venue: 'BAR', cat: 'SAKE', zh: '清酒', price: 450, published: true }),
    M.normalizeItem({ venue: 'BAR', cat: 'SPARKLING', zh: '柚子氣泡', price: 160, published: true }),
    M.normalizeItem({ venue: 'BAR', cat: 'COLD_APP', zh: '冷盤', price: 320, published: true }),
    M.normalizeItem({ venue: 'CAFE', cat: 'COFFEE', zh: '拿鐵', price: 180, published: true }),
    M.normalizeItem({ venue: 'CAFE', cat: 'DESSERT', zh: '可麗露', price: 80, published: true }),
  ]);
  assert.deepEqual(items.map(x => x.zh), ['可麗露', '拿鐵', '冷盤', '柚子氣泡', '清酒']);
  assert.equal(items[4].alcohol, true);
  assert.equal(items[3].alcohol, false);
  assert.equal(items[4].cat, 'SAKE');
  const html = M.renderMenuHtml(items, 'zh', '');
  assert.ok(html.includes('清酒') && html.includes('氣泡飲') && html.includes('menu-notice'));
});

test('normalizeItem forces alcohol for ALCOHOL cat', () => {
  const it = M.normalizeItem({ cat: 'ALCOHOL', zh: '啤酒', price: 200, emo: 150, alcohol: false });
  assert.equal(it.alcohol, true);
  assert.equal(it.published, false); // default
  assert.ok(it.id);
});

test('normalizeItem note 含酒精 → alcohol', () => {
  const it = M.normalizeItem({ cat: 'COFFEE', zh: '愛爾蘭', note: '含酒精', price: 1, emo: 1 });
  assert.equal(it.alcohol, true);
});

test('normalizeItem note 僅「酒精」字樣不強制 alcohol', () => {
  const it = M.normalizeItem({ cat: 'COFFEE', zh: '特調', note: '無酒精風味', price: 1, emo: 1 });
  assert.equal(it.alcohol, false);
});

test('parseMenuDoc empty → empty items', () => {
  const doc = M.parseMenuDoc('');
  assert.equal(doc.version, 1);
  assert.ok(Array.isArray(doc.items));
  assert.equal(doc.items.length, 0);
});

test('parseMenuDoc invalid JSON throws or returns empty', () => {
  const doc = M.parseMenuDoc('{not json');
  assert.ok(Array.isArray(doc.items));
  assert.equal(doc.items.length, 0);
});

test('validateDoc rejects empty zh', () => {
  const r = M.validateDoc({
    version: 1, items: [{ id: 'x', cat: 'FOOD', zh: '', en: '', price: 1, emo: 1, alcohol: false, published: false, sort: 0 }],
  });
  assert.equal(r.ok, false);
});

test('validateDoc accepts valid', () => {
  const item = M.normalizeItem({ cat: 'FOOD', zh: '薯條', en: 'FRIES', price: 180, emo: 150 });
  const r = M.validateDoc({ version: 1, items: [item] });
  assert.equal(r.ok, true);
});

test('upsertItem insert and update', () => {
  let doc = { version: 1, items: [] };
  doc = M.upsertItem(doc, { cat: 'FOOD', zh: '水餃', price: 200, emo: 180 });
  assert.equal(doc.items.length, 1);
  const id = doc.items[0].id;
  doc = M.upsertItem(doc, { id, cat: 'FOOD', zh: '實力水餃', price: 200, emo: 180 });
  assert.equal(doc.items.length, 1);
  assert.equal(doc.items[0].zh, '實力水餃');
});

test('removeItem', () => {
  let doc = { version: 1, items: [M.normalizeItem({ cat: 'FOOD', zh: 'A', price: 1, emo: 1 })] };
  const id = doc.items[0].id;
  doc = M.removeItem(doc, id);
  assert.equal(doc.items.length, 0);
});

test('publishedOnly', () => {
  const a = M.normalizeItem({ cat: 'FOOD', zh: 'A', price: 1, emo: 1, published: true });
  const b = M.normalizeItem({ cat: 'FOOD', zh: 'B', price: 1, emo: 1, published: false });
  assert.equal(M.publishedOnly({ items: [a, b] }).length, 1);
});

test('fromSeedRows maps legacy rows', () => {
  const rows = [{ cat: 'COFFEE', zh: '美式', en: 'AMERICANO', price: 170, emo: 150 }];
  const doc = M.fromSeedRows(rows);
  assert.equal(doc.items[0].published, false);
  assert.equal(doc.items[0].zh, '美式');
});

test('activeVenue 依台北時間切品牌：09–18 在咖啡、18–03 三點水、03–09 無', () => {
  const at = hhmm => M.activeVenue(`2026-11-02T${hhmm}:00+08:00`);
  assert.equal(at('08:59'), null);
  assert.equal(at('09:00'), 'CAFE');
  assert.equal(at('17:59'), 'CAFE');
  assert.equal(at('18:00'), 'BAR');
  assert.equal(at('23:30'), 'BAR');
  assert.equal(at('02:59'), 'BAR');
  assert.equal(at('03:00'), null);
});

test('combo contents follow page language on en/ja menus (zh stays zh)', () => {
  const items = M.sortItems([
    M.normalizeItem({ id: 'b1', venue: 'CAFE', cat: 'FOOD', zh: '原味貝果', en: 'Plain Bagel', ja: 'プレーンベーグル', price: 80, published: true }),
    M.normalizeItem({ id: 'd1', venue: 'CAFE', cat: 'COFFEE', zh: '拿鐵咖啡', en: 'Latte', ja: 'カフェラテ', price: 150, published: true }),
    M.normalizeItem({ venue: 'CAFE', cat: 'COMBO', zh: '貝果套餐', en: 'Bagel Set', price: 200, published: true,
      combo: [{ key: 'main', label: '貝果', choices: [{ id: 'b1', zh: '原味貝果', add: 0 }] }, { key: 'drink', label: '飲品', choices: [{ id: 'd1', zh: '拿鐵咖啡', add: 30 }] }] }),
  ]);
  const en = M.renderMenuHtml(items, 'en', ''), ja = M.renderMenuHtml(items, 'ja', ''), zh = M.renderMenuHtml(items, 'zh', '');
  assert.ok(en.includes('Bagel: Plain Bagel') && en.includes('Drink: Latte (+30)'), en);
  assert.ok(ja.includes('ベーグル：プレーンベーグル') && ja.includes('ドリンク：カフェラテ（+30）'));
  assert.ok(zh.includes('貝果：原味貝果') && zh.includes('飲品：拿鐵咖啡（+30）'));
});

test('12/6 店別分類名：在咖啡 咖啡→香香咖啡、氣泡飲→泡泡飲；三點水維持原名', () => {
  assert.equal(M.catLabelOf('COFFEE', 'CAFE').zh, '香香咖啡');
  assert.equal(M.catLabelOf('SPARKLING', 'CAFE').zh, '泡泡飲');
  assert.equal(M.catLabelOf('DESSERT', 'CAFE').zh, '甜甜蛋糕');
  assert.equal(M.catLabelOf('SPARKLING', 'BAR').zh, '氣泡飲');
  assert.equal(M.catLabelOf('COFFEE', 'BAR').zh, '咖啡');
  assert.equal(M.catLabelOf('DESSERT', 'BAR').zh, '甜點');
  assert.equal(M.catLabelOf('COFFEE').zh, '咖啡');
  assert.equal(M.catLabelOf('DESSERT').zh, '甜點');
  assert.equal(M.catLabelOf('TEA', 'CAFE').zh, '在地台灣茶');   // 12/21 在咖啡改名
  assert.equal(M.catLabelOf('TEA', 'BAR').zh, '台灣茶');
  assert.ok(M.CATS.indexOf('COFFEE') + 1 === M.CATS.indexOf('TEA') && M.CATS.indexOf('TEA') < M.CATS.indexOf('BEVERAGE'), '12/21 在地台灣茶排在香香咖啡下面');
  for (const l of ['en', 'ja', 'ko']) assert.ok(M.catLabelOf('TEA', 'CAFE')[l]);
  for (const L of ['en', 'ja', 'ko']) {
    assert.ok(M.catLabelOf('COFFEE', 'CAFE')[L] && M.catLabelOf('SPARKLING', 'CAFE')[L] && M.catLabelOf('DESSERT', 'CAFE')[L], L);
  }
  const cafe = M.renderMenuHtml(M.sortItems([M.normalizeItem({ venue: 'CAFE', cat: 'SPARKLING', zh: '柚子氣泡', price: 160 }), M.normalizeItem({ venue: 'CAFE', cat: 'COFFEE', zh: '美式咖啡', price: 150 }), M.normalizeItem({ venue: 'CAFE', cat: 'DESSERT', zh: '巴斯克蛋糕', price: 100 })]), 'zh');
  assert.match(cafe, />泡泡飲</); assert.match(cafe, />香香咖啡</); assert.match(cafe, />甜甜蛋糕</);
  const bar = M.renderMenuHtml(M.sortItems([M.normalizeItem({ venue: 'BAR', cat: 'SPARKLING', zh: '柚子氣泡', price: 160 }), M.normalizeItem({ venue: 'BAR', cat: 'DESSERT', zh: '可麗露', price: 80 })]), 'zh');
  assert.match(bar, />氣泡飲</); assert.doesNotMatch(bar, /泡泡飲/);
  assert.match(bar, />甜點</); assert.doesNotMatch(bar, /甜甜蛋糕/);
});

test('商業午餐分類（12/9）：LUNCH 排在最前，午餐價品項用 display_cat 放進來，計價分類不變', () => {
  assert.equal(M.CATS[0], 'LUNCH');
  assert.ok(M.CATS.indexOf('LUNCH') < M.CATS.indexOf('COMBO'));
  assert.deepEqual(['zh', 'en', 'ja', 'ko'].map(l => M.CAT_LABEL.LUNCH[l]).join('|'), '商業午餐|Business Lunch|ビジネスランチ|비즈니스 런치');
  const lunch = M.normalizeItem({ venue: 'CAFE', cat: 'JAPANESE', display_cat: 'LUNCH', zh: '商業午餐｜日式醬燒雞腿排定食', price: 320, hours_from: '11:00', hours_to: '13:00' });
  const reg = M.normalizeItem({ venue: 'CAFE', cat: 'JAPANESE', zh: '日式醬燒雞腿排定食', price: 340, hours_from: '13:00', hours_to: '11:00' });
  const set = M.normalizeItem({ venue: 'CAFE', cat: 'COMBO', zh: '晨光貝果套餐', price: 200 });
  assert.equal(lunch.display_cat, 'LUNCH'); assert.equal(lunch.cat, 'JAPANESE');
  assert.equal(M.shownCat(lunch), 'LUNCH');
  const sorted = M.sortItems([reg, set, lunch]).map(i => i.zh);
  assert.equal(sorted[0], '商業午餐｜日式醬燒雞腿排定食');
  const html = M.renderMenuHtml(M.sortItems([reg, set, lunch]), 'zh');
  assert.ok(html.indexOf('>商業午餐<') > -1 && html.indexOf('>商業午餐<') < html.indexOf('>套餐<'));
});

test('12/17 在咖啡 X Healing Forest：SERIES 排在甜甜蛋糕後，兩道聯名甜點用 display_cat 放進來', () => {
  assert.ok(M.CATS.indexOf('DESSERT') < M.CATS.indexOf('SERIES'));
  assert.ok(M.CATS.indexOf('SERIES') < M.CATS.indexOf('COFFEE'));
  assert.equal(M.CAT_LABEL.SERIES.zh, '在咖啡 X Healing Forest');
  const cookie = M.normalizeItem({ venue: 'CAFE', cat: 'DESSERT', display_cat: 'SERIES', zh: '美式軟餅乾', price: 70 });
  const brownie = M.normalizeItem({ venue: 'CAFE', cat: 'DESSERT', display_cat: 'SERIES', zh: '海鹽核桃布朗尼', price: 100 });
  const cake = M.normalizeItem({ venue: 'CAFE', cat: 'DESSERT', zh: '巴斯克蛋糕', price: 100 });
  assert.equal(M.shownCat(cookie), 'SERIES');
  assert.equal(M.shownCat(brownie), 'SERIES');
  assert.equal(M.shownCat(cake), 'DESSERT');
  const html = M.renderMenuHtml(M.sortItems([cookie, brownie, cake]), 'zh');
  assert.match(html, />甜甜蛋糕</);
  assert.match(html, />在咖啡 X Healing Forest</);
  assert.ok(html.indexOf('>甜甜蛋糕<') < html.indexOf('>在咖啡 X Healing Forest<'));
  assert.match(html, /美式軟餅乾/);
  assert.match(html, /海鹽核桃布朗尼/);
});

test('12/17 在咖啡「喫茶時光」：KISSA 排在泡泡飲上面，品項用 display_cat 放進來', () => {
  assert.ok(M.CATS.indexOf('TEA') < M.CATS.indexOf('KISSA'));
  assert.ok(M.CATS.indexOf('KISSA') < M.CATS.indexOf('SPARKLING'));
  assert.equal(M.CAT_LABEL.KISSA.zh, '喫茶時光');
  for (const l of ['en', 'ja', 'ko']) assert.ok(M.CAT_LABEL.KISSA[l]);
  const ocean = M.normalizeItem({ venue: 'CAFE', cat: 'SPARKLING', display_cat: 'KISSA', zh: '海洋泡泡', price: 160 });
  assert.equal(M.shownCat(ocean), 'KISSA');
  assert.equal(M.catLabelOf('KISSA', 'CAFE').zh, '喫茶時光');
  const html = M.renderMenuHtml(M.sortItems([
    M.normalizeItem({ venue: 'CAFE', cat: 'SPARKLING', zh: '柚子泡泡', price: 160 }),
    M.normalizeItem({ venue: 'CAFE', cat: 'BEVERAGE', display_cat: 'KISSA', zh: '漂浮冰紅茶', price: 180 }),
  ]), 'zh');
  assert.match(html, />喫茶時光</);
  assert.match(html, />泡泡飲</);
  assert.ok(html.indexOf('>喫茶時光<') < html.indexOf('>泡泡飲<'));
});
