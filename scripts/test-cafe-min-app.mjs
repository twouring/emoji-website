import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brandMenu, renderSpace } from '../lib/public-render.js';
import { catalog, homeFile } from '../lib/brand-catalog.js';

test('會員卡使用官網原文的低消、假日客滿限時、服務費和外帶規則', () => {
  const m = readFileSync(new URL('../public/m.html', import.meta.url), 'utf8');
  assert.match(m, /showFacts\(\[info\.last,\.\.\.info\.policy\]\)/);
  assert.doesNotMatch(m, /bCafeRule|bBarRule/);
  for (const lang of ['zh', 'en', 'ja']) {
    const { cafe, bar } = catalog(lang);
    for (const [slug, brand] of [['at-cafe', cafe], ['3am', bar]]) {
      const site = readFileSync(homeFile(slug, lang), 'utf8');
      const venue = slug === 'at-cafe' ? 'CAFE' : 'BAR';
      const item = { id:'sample', venue, cat:'COFFEE', zh:'測試', price:80, published:true };
      const snapshot = { content: { menu: JSON.stringify({items:[item]}) } };
      const menu = brandMenu(snapshot, venue, lang);
      assert.ok(renderSpace(site, snapshot, lang, slug).includes(menu));
      for (const row of brand.policy) assert.ok(menu.includes(row.value));
      for (const row of [brand.last, ...brand.policy]) {
        assert.ok(site.includes('<dt>' + row.label + '</dt><dd>' + row.value + '</dd>'));
      }
      assert.match(brand.policy[0].value, /300/);
      assert.match(brand.policy.map(r => r.value).join(' '), /10%/);
    }
    assert.match(cafe.policy[0].value, /客滿|full|満席/);
    assert.match(bar.policy[0].value, /600/);
  }
});
