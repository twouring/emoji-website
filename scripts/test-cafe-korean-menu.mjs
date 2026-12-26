import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../lib/public-render');

const items = [
  { id: 'coffee', venue: 'CAFE', cat: 'COFFEE', zh: '咖啡', en: 'Coffee', ko: '커피', note: '中文說明', note_ko: '한국어 설명', price: 120, published: true },
  { id: 'set', venue: 'CAFE', cat: 'COMBO', zh: '套餐', en: 'Set', ko: '세트', note: '套餐說明', note_ko: '세트 설명', price: 200, published: true, combo: [{ label: '飲品', choices: [{ id: 'coffee', zh: '咖啡', add: 20 }, { zh: '不加購' }] }] },
];
test('在咖啡韓文動態菜單與結構化資料一致', () => {
  const html = R.renderSpace('<html><head></head><body><div data-menu="CAFE"></div></body></html>', { content: { menu: JSON.stringify({ items }) } }, 'ko', 'at-cafe');
  assert.match(html, /향긋한 커피/);
  assert.match(html, /커피/);
  assert.match(html, /한국어 설명/);
  assert.match(html, /음료：커피（\+20）/);
  assert.match(html, /선택 안 함/);
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(schema.hasMenu.inLanguage, 'ko');
  assert.equal(schema.hasMenu.name, '메뉴');
  const coffee = schema.hasMenu.hasMenuSection.flatMap(s => s.hasMenuItem).find(i => i.name === '커피');
  assert.equal(coffee.description, '한국어 설명');
});

test('韓文缺譯安全回退中文，並跳脫內容', () => {
  const source = [{ id: 'x', venue: 'CAFE', cat: 'COFFEE', zh: '<咖啡>', note: '原文 & 說明', price: 80, published: true }];
  const html = R.renderSpace('<head></head><div data-menu="CAFE"></div>', { content: { menu: JSON.stringify({ items: source }) } }, 'ko', 'at-cafe');
  assert.match(html, /&lt;咖啡&gt;/);
  assert.match(html, /原文 &amp; 說明/);
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const item = schema.hasMenu.hasMenuSection[0].hasMenuItem[0];
  assert.equal(item.name, '<咖啡>');
  assert.equal(item.description, '原文 & 說明');
});

test('在咖啡空菜單使用韓文提示', () => {
  const html = R.renderSpace('<head></head><div data-menu="CAFE"></div>', {}, 'ko', 'at-cafe');
  assert.match(html, /메뉴 준비 중입니다/);
});
