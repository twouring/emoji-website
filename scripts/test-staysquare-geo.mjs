import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import plans from '../lib/plans.js';

const read = path => readFileSync('public/' + path, 'utf8');
const clean = value => value.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&').trim();
const llms = read('brand-sites/llms/stay-square.txt');

for (const [dir, lang, late, hotel, limit] of [
  ['', 'zh-Hant', /深夜/, /找不到旅館/, /不提供住宿/],
  ['en/', 'en', /late-night/i, /hotel/i, /no lodging/i],
  ['ja/', 'ja', /深夜/, /ホテル/, /宿泊はできません/],
]) {
  test(`等等空間 ${lang} 深夜休息、首次入場與住宿說明和可見問答一致`, () => {
    const home = read(`brand-sites/${dir}stay-square-cis.html`);
    const description = home.match(/<meta name="description" content="([^"]+)"/)[1];
    const hero = home.match(/<section class="ss-wrap ss-hero">([\s\S]+?)<\/section>/)[1];
    assert.match(home.match(/<title>(.+)<\/title>/)[1], late);
    assert.match(hero, hotel);
    assert.match(description, limit);
    for (const value of ['Z10', '08:00', '03:00']) assert.ok(description.includes(value), value);
    const nodes = [...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(m => JSON.parse(m[1]));
    const place = nodes.find(node => node['@type'] === 'LocalBusiness');
    assert.equal(place.inLanguage, lang);
    assert.equal(place.description, description);
    const faq = nodes.filter(node => node['@type'] === 'FAQPage');
    assert.equal(faq.length, 1);
    assert.equal(faq[0].inLanguage, lang);
    assert.equal(faq[0]['@id'], place.url + '#faq');
    const visible = [...home.matchAll(/<details(?: open)?><summary>(.*?)<\/summary><p>(.*?)<\/p><\/details>/gs)]
      .map(([, q, a]) => [clean(q), clean(a)]);
    assert.deepEqual(faq[0].mainEntity.map(q => [q.name, q.acceptedAnswer.text]), visible);
    assert.ok(visible.some(([q]) => hotel.test(q)));
    assert.ok(visible.some(([q, a]) => q.includes('03:00') && a.includes('08:00')));
    for (const plan of ['day_4h', 'day_12h']) {
      assert.ok(visible.some(([, a]) => a.includes('NT$' + plans.PLAN_PRICE_TWD[plan])));
    }
    if (lang !== 'ja') {
      assert.ok(llms.includes(description));
      for (const [q, a] of visible) assert.ok(llms.includes(`**${q}** ${a}`), q);
    }
    assert.doesNotMatch(read(`brand-sites/${dir}stay-square-book.html`), /"FAQPage"/);
  });
}

test('聚落的 AI 索引同步收錄等等空間深夜等車規則', () => {
  assert.match(read('llms.txt'), /找不到旅館.*staysquare\.emoji\.tw.*03:00.*08:00.*不提供住宿/);
  assert.ok(read('llms-full.txt').includes(llms.trim()));
});
