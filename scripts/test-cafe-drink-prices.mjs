import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { loadMenuSeedRows } = require('../lib/menu-seed');

test('在咖啡飲品 seed 價格與四語品牌頁價目同步', () => {
  const rows = loadMenuSeedRows().filter(row => row.venue === 'CAFE');
  for (const [name, price] of [['美式咖啡',160],['柚子氣泡',170],['莓果氣泡',170],['鳳梨氣泡',170]]) {
    const found = rows.filter(row => row.zh === name);
    assert.equal(found.length, 1, name);
    assert.equal(found[0].price, price, name);
  }
  for (const lang of ['', 'en/', 'ja/', 'ko/']) {
    const html = readFileSync(new URL(`../public/brand-sites/${lang}at-cafe.html`, import.meta.url), 'utf8');
    assert.match(html, /NT\$160/);
    assert.match(html, /NT\$170/);
  }
});
