import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../public/' + path, import.meta.url), 'utf8');
const languages = [
  ['', '壽喜燒洋蔥豬肉片定食', '禁止攜帶外食'],
  ['en/', 'Sukiyaki Pork with Onions Set', 'No outside food'],
  ['ja/', 'すき焼き風 豚肉と玉ねぎ定食', '飲食物の持ち込み'],
  ['ko/', '스키야키풍 양파 돼지고기 정식', '외부 음식은 반입할 수 없습니다'],
];

for (const [lang, dish, outside] of languages) {
  test('在咖啡 ' + (lang || 'zh') + ' 營業與兩次末點、店內須知、商業午餐與單點價', () => {
    const page = read('brand-sites/' + lang + 'at-cafe.html');
    const body = page.slice(page.indexOf('<body'));
    assert.match(body, /09:00–17:30.{0,90}16:45.{0,24}17:00/);
    assert.match(body, /<time>17:00<\/time><p>[^<]*17:30/);
    assert.ok(body.includes(dish + '</h3><p class="atc-set__price">NT$240</p>'));
    assert.ok(body.includes(dish + ' NT$280'));
    assert.ok(!body.includes(dish + ' NT$260'));
    const faq = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .flatMap(match => JSON.parse(match[1])['@graph'] ?? []).find(entry => entry['@type'] === 'FAQPage');
    const answers = faq.mainEntity.map(q => q.acceptedAnswer.text);
    assert.ok(answers.some(text => text.includes(outside) && text.includes('10%') && body.includes(text)));
    assert.ok(answers.some(text => /16:45.*17:00/.test(text) && body.includes(text)));
  });
}

test('在咖啡品牌手冊、動態跑馬燈與搜尋摘要使用同一組末點時間', () => {
  for (const lang of ['', 'en/', 'ja/']) {
    const manual = read(lang + 'cis/brands/at-cafe/index.html');
    assert.match(manual, /16:45.{0,30}17:00/);
    assert.match(manual, /<span class="t">17:00<\/span>.*17:30/);
  }
  const motion = read('brand-sites/at-cafe-cis-motion.js');
  assert.equal(motion.match(/09:00–17:30.{0,55}16:45.{0,55}17:00/g)?.length, 4);
  for (const file of ['brand-sites/llms/at-cafe.txt', 'llms-full.txt']) {
    assert.match(read(file), /餐點最後點餐 16:45、飲品最後點餐 17:00/);
  }
});
