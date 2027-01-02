import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import plans from '../lib/plans.js';
import brands from '../lib/brand-catalog.js';
import pass from '../lib/stay-pass.js';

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
    assert.match(description, /Z10/);
    assert.match(description, /24 小時|24-hour|24時間/);
    assert.doesNotMatch(description, /03:00|08:00/);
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
    assert.ok(visible.some(([q, a]) => q.includes('03:00') && a.includes('24') && a.includes('QR') && !a.includes('08:00')));
    for (const plan of ['day_4h', 'day_12h']) {
      assert.ok(visible.some(([, a]) => a.includes('NT$' + plans.PLAN_PRICE_TWD[plan])));
    }
    assert.ok(visible.some(([, a]) => a.includes('NT$150') && a.includes('24')));
    assert.ok(visible.some(([, a]) => a.includes('NT$5,000') && a.includes('12') && a.includes('NT$60,000')));
    assert.ok(visible.some(([, a]) => /個人席|personal seat/i.test(a) && /差額|difference/.test(a)));
    if (lang !== 'ja') assert.ok(llms.includes(description));
    for (const [q, a] of visible) assert.ok(llms.includes(`**${q}** ${a}`), q);
    assert.doesNotMatch(read(`brand-sites/${dir}stay-square-book.html`), /"FAQPage"/);
  });

  test(`Stay Square ${lang} rates, order labels and metadata follow availability`, () => {
    const locale = dir.slice(0, 2) || 'zh';
    const now = new Date('2027-01-02T00:00:00+08:00');
    const stay = brands.catalog(locale, now).stay;
    assert.match(stay.hours, /24 小時|24-hour|24時間/);
    assert.doesNotMatch(stay.hours, /08:00|03:00/);
    if (locale === 'en') assert.deepEqual(stay.areas.map(a => a.name), ['3F Public Area', '2F Private Area']);
    for (const type of ['cis', 'book']) {
      const src = read(`brand-sites/${dir}stay-square-${type}.html`);
      for (const [date, expected] of [
        [new Date('2026-12-30T00:00Z'), 'NT$200–NT$30,000'],
        [now, 'NT$250–NT$30,000'],
        [new Date('2027-02-01T00:00Z'), 'NT$250–NT$20,000'],
      ]) {
        const html = brands.renderStaySales(src, locale, date);
        const place = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
        assert.equal(place.priceRange, type === 'book' ? 'NT$250–NT$20,000' : expected);
      }
      const html = brands.renderStaySales(src, locale, now);
      for (const h of pass.HOURS) {
        const plan = stay.groups.flatMap(g => g.plans).find(p => p.id === pass.planOf(h));
        assert.equal(plan.price, pass.price(h, false));
        assert.equal(plan.peak, pass.price(h, true));
        assert.ok(html.includes('data-plan="' + plan.id + '" data-price="' + plan.price + '"'));
        assert.ok(html.includes('<span>' + plan.label + '</span><b>'));
        assert.ok(html.includes('NT$' + plan.price.toLocaleString('en-US') + '</b>'));
        assert.ok(plan.label.includes('NT$' + plan.peak.toLocaleString('en-US')));
      }
    }
  });

  test(`Stay Square ${lang} transit offer and venue hours stay distinct`, () => {
    for (const name of ['venue-cis', 'book']) {
      const html = read(`brand-sites/${dir}stay-square-${name}.html`);
      const tips = html.match(/<ul class="ss-tips">([\s\S]+?)<\/ul>/)[1];
      assert.match(tips, /3、6、9、12 小時|3, 6, 9 and 12 hours|3・6・9・12時間/);
    }
    const transit = read(`brand-sites/${dir}stay-square-departure.html`);
    assert.ok(transit.includes(`<html lang="${lang}">`));
    assert.ok(transit.includes(`rel="canonical" href="https://staysquare.emoji.tw/${dir}departure"`));
    assert.match(transit, /當日交通票券|same-day travel ticket|当日の交通チケット/);
    assert.doesNotMatch(transit, /data-plan=|櫃檯|at reception|スタッフ/);
    const table = transit.match(/<div class="ss-departure-rates">([\s\S]*?)<\/article>\s*<\/div>/)[1];
    assert.deepEqual([...table.matchAll(/NT\$[\d,]+/g)].map(m => m[0]), ['NT$400','NT$800','NT$500','NT$1,000']);
  });
}

test('聚落的 AI 索引同步收錄等等空間深夜等車規則', () => {
  assert.match(read('llms.txt'), /找不到旅館.*staysquare\.emoji\.tw.*全天.*自助機.*不提供住宿/);
  assert.ok(read('llms-full.txt').includes(llms.trim()));
});
