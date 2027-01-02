import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const pages = ['index','space','system','at-cafe','3am','stay-square','access','about','events','cis/index','startup/index'];
const floors = /(?:[一二三四五]樓|二、三樓|二三樓|樓層|閣樓|頂樓|樓上|[1-5]F\b|[1-5]階|屋上|屋根裏|上階|フロア|\b(?:floors?|rooftop|attic|upstairs|three-story|three-storey)\b)/i;
// Stay Square sells floor-specific passes. Other brands keep the no-level rule.
const withoutZones = text => text.replace(/三樓開放區 Public Zone|二樓專屬區 Private Zone|3F Public Zone|2F Private Zone|3階開放エリア Public Zone|2階専用エリア Private Zone|閣樓|reception desk on the third floor|3階の受付/g, '');
test('machine-readable public descriptions only use levels for Stay Square', () => {
  for (const file of ['public/llms.txt','public/llms-full.txt','public/feed.xml',...fs.readdirSync('public/ai').filter(f=>f.endsWith('.json')).map(f=>'public/ai/'+f)]) {
    const copy = fs.readFileSync(file,'utf8');
    const otherBrands = file === 'public/llms-full.txt' ? copy.replace(/^# 等等空間 Stay Square$[^]*?(?=^# 約書旅 Rest Book$)/m, '') : copy;
    assert.doesNotMatch(file.startsWith('public/llms') ? withoutZones(otherBrands) : copy,floors,file);
  }
});
test('consumption pages separate both dining brands from Stay Square fees',()=>{
  for(const locale of ['', 'en/', 'ja/']) {
    const html=fs.readFileSync(`public/${locale}system.html`,'utf8');
    for(const id of ['cafe','bar','membership','facilities','booking']) assert.ok(html.includes(`id="${id}"`));
    for(const price of ['NT$250','NT$400','NT$5,000','NT$20,000','NT$1,800']) assert.ok(html.includes(price),`${locale}: ${price}`);
    // 交誼廳包場仍 NT$5,000；三樓開放區 Public Zone 月票也是 NT$5,000
    assert.match(html,/restbook\.emoji\.tw[^"]*#hire/,locale); assert.ok((html.match(/NT\$5,000/g)||[]).length>=2,locale); assert.doesNotMatch(html,/NT\$2,000/,locale);
    assert.ok(html.indexOf('id="cafe"')<html.indexOf('id="membership"'));
    assert.ok(html.indexOf('id="bar"')<html.indexOf('id="membership"'));
    // KK 11/17：包場一律線上付款；等等空間分區、交誼廳歸約書旅，不再列舊人數級距與現金
    assert.doesNotMatch(html,/cash-only|現金のみ|維持現金|NT\$15,000|膠囊|capsule|カプセル|social room|ソーシャルルーム|條件式|conditional|条件付き/,locale);
    assert.ok(html.includes('staysquare.emoji.tw/')&&html.includes('restbook.emoji.tw/'),locale);
  }
});
for (const locale of ['', 'en/', 'ja/']) {
  test(`${locale || 'zh/'} public pages reserve floor labels for Stay Square zones`, () => {
    const violations = [];
    for (const page of pages) {
      const path = `public/${locale}${page}.html`;
      if (!fs.existsSync(path)) continue;
      const html = fs.readFileSync(path,'utf8').replace(/<!--[^]*?-->|<style\b[^]*?<\/style>|<script\b(?![^>]*application\/ld\+json)[^]*?<\/script>/gi,'');
      const copy = html.replace(/<[^>]*>/g, tag => [...tag.matchAll(/(?:alt|title|content|aria-label)="([^"]*)"/g)].map(m=>m[1]).join(' '));
      const match = (['system','index','space'].includes(page) ? withoutZones(copy) : copy).match(floors);
      if (match) violations.push(`${path}: ${match[0]}`);
    }
    assert.deepEqual(violations, []);
  });
}
