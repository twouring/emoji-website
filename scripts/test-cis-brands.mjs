// CIS 搬遷（KK 2026-11-04）：cis.emoji.tw 整站併入 www.emoji.tw/cis；子品牌 CIS 綁在各自網站的 /cis。
// 頁面由 tools/build-cis-brands.py 產生（public/{,en/,ja/}cis/brands/），素材只放一份在 public/cis/brands/assets。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const server = fs.readFileSync('server.js', 'utf8');
const HOSTS = { 'at-cafe': 'atcafe.emoji.tw', '3am': '3am.emoji.tw', 'stay-square': 'staysquare.emoji.tw', 'rest-book': 'restbook.emoji.tw' };
const SLUGS = Object.keys(HOSTS);
const LANGS = { '': 'zh-Hant', 'en/': 'en', 'ja/': 'ja' };
const url = (slug, pre) => HOSTS[slug] ? `https://${HOSTS[slug]}/${pre}cis` : `https://www.emoji.tw/${pre}cis/brands/${slug}/`;

test('server：子品牌網站 /cis 提供自己的 CIS；官網舊路徑 301 到子品牌網站', () => {
  assert.match(server, /path\.join\(PUB, cisM\[1\] \|\| '', 'cis', 'brands', slug, 'index\.html'\)/);
  assert.match(server, /`\$\{pre\}\/cis\/brands\/\$\{slug\}`/);
  assert.match(server, /res\.redirect\(301, `https:\/\/\$\{host\}\$\{pre\}\/cis`\)/);
  assert.match(server, /BRAND_HOST_OWN = [^\n]*cis\\\/\(assets\|brands\\\/assets\|logo\|moji\)/);
});

for (const [pre, lang] of Object.entries(LANGS)) {
  test(`${lang}：子品牌總覽與四個子品牌頁`, () => {
    const index = fs.readFileSync(`public/${pre}cis/brands/index.html`, 'utf8');
    assert.ok(index.includes(`<html lang="${lang}">`));
    assert.equal((index.match(/class="brand"/g) || []).length, 4);
    const order = ['at-cafe', '3am', 'stay-square', 'rest-book'].map(s => index.indexOf(`href="${url(s, pre)}"`));
    assert.ok(order.every(i => i > 0) && order.every((v, i) => !i || v > order[i - 1]), '順序：在咖啡、三點水、等等空間、約書旅');
    for (const slug of SLUGS) {
      const html = fs.readFileSync(`public/${pre}cis/brands/${slug}/index.html`, 'utf8');
      assert.ok(html.includes(`<link rel="canonical" href="${url(slug, pre)}">`), slug + ' canonical');
      for (const p of Object.keys(LANGS)) assert.ok(html.includes(`href="${url(slug, p)}"`), slug + ' hreflang ' + p);
      for (const other of SLUGS.filter(s => s !== slug)) assert.ok(!html.includes(`/${other}/`) && !(HOSTS[other] && html.includes(HOSTS[other])), `${slug} 不連到 ${other}`);
      assert.ok(!html.includes('cis.emoji.tw'), 'cis.emoji.tw 已停用');
      for (const m of html.matchAll(/(?:src|href)="(\/cis\/[^"#]+)"/g)) {
        assert.ok(fs.existsSync(path.join('public', decodeURIComponent(m[1]))), `${slug}：${m[1]} 不存在`);
      }
    }
  });
}

test('三點水 CIS：Liquid Glass class、第 07 節、樣式令牌', () => {
  for (const pre of Object.keys(LANGS)) {
    const html = fs.readFileSync(`public/${pre}cis/brands/3am/index.html`, 'utf8');
    assert.ok(html.includes('class="cis-3am"'), pre + ' html class');
    assert.ok(html.includes('id="glass"'), pre + ' #glass');
    assert.ok(html.includes('id="noir"'), pre + ' #noir');
    assert.ok(html.includes('Liquid Glass'), pre + ' Liquid Glass copy');
    assert.ok(html.includes('Neo-noir') || html.includes('neo-noir'), pre + ' Neo-noir');
    assert.ok((html.match(/class="lg-ex /g) || []).length >= 6, pre + ' glass examples');
  }
  const atcafe = fs.readFileSync('public/cis/brands/at-cafe/index.html', 'utf8');
  assert.ok(!atcafe.includes('class="cis-3am"') && !atcafe.includes('id="glass"'));
  const css = fs.readFileSync('public/cis/brands/styles.css', 'utf8');
  assert.ok(css.includes('html.cis-3am'));
  assert.ok(css.includes('--3am-liquid-filter'));
  assert.ok(css.includes('rgba(122,166,191,.12)'));
  assert.ok(css.includes('#0C1016') && css.includes('#C99A61'));
  assert.ok(css.includes('.lg-gallery'));
  assert.ok(css.includes('.noir-demo'));
  const skin = fs.readFileSync('public/brand-sites/3am-cis.css', 'utf8');
  assert.ok(skin.includes('--3am-glass:'));
  assert.ok(skin.includes('--3am-liquid-filter'));
  assert.ok(skin.includes('.tam-hero__copy') && skin.includes('.bs-gallery figcaption'), '官網浮層也用 Liquid Glass');
  assert.ok(!skin.includes('拉絲鋼') && !skin.includes('#3A3E45'), '套餐不再用金屬拉絲');
  assert.ok(skin.includes('.tam-combo{') && skin.includes('--3am-liquid-fill'), '套餐卡改 Liquid Glass');
  const zhCis = fs.readFileSync('public/cis/brands/3am/index.html', 'utf8');
  assert.ok(zhCis.includes('不做金屬拉絲') || zhCis.includes('金屬拉絲'), 'CIS 禁止金屬');
});

test('約書旅：霧苔綠、手冊與標誌包；日文名同中文', () => {
  const zh = fs.readFileSync('public/cis/brands/rest-book/index.html', 'utf8');
  const ja = fs.readFileSync('public/ja/cis/brands/rest-book/index.html', 'utf8');
  assert.ok(zh.includes('#687C70') && zh.includes('約書旅（Rest Book）'));
  assert.ok(ja.includes('<h1>約書旅<span class="latin">Rest Book</span></h1>'));
  const src = fs.readdirSync('public/cis/brands/assets/rest-book/source');
  assert.ok(src.some(f => f.endsWith('.pdf')) && src.some(f => f.endsWith('.zip')));
});

test('約書旅 CIS：層疊剪紙 class、第 07／08 節、主色不變、衍伸色', () => {
  for (const pre of Object.keys(LANGS)) {
    const html = fs.readFileSync(`public/${pre}cis/brands/rest-book/index.html`, 'utf8');
    assert.ok(html.includes('class="cis-rest-book"'), pre + ' html class');
    assert.ok(html.includes('id="paper"'), pre + ' #paper');
    assert.ok(html.includes('id="cases"'), pre + ' #cases');
    assert.ok((html.match(/class="rb-case/g) || []).length >= 12, pre + ' cases');
    assert.ok(html.includes('#687C70'), pre + ' 主色');
    assert.ok(html.includes('#F3EED9') && html.includes('#1A221E') && html.includes('#C9A55C'), pre + ' 衍伸色');
    assert.ok(!html.includes('class="cis-3am"') && !html.includes('id="glass"'));
    assert.ok(!html.includes('id="neo"'));
  }
  const atcafe = fs.readFileSync('public/cis/brands/at-cafe/index.html', 'utf8');
  assert.ok(!atcafe.includes('class="cis-rest-book"') && !atcafe.includes('id="paper"') && !atcafe.includes('id="cases"'));
  const css = fs.readFileSync('public/cis/brands/styles.css', 'utf8');
  assert.ok(css.includes('html.cis-rest-book'));
  assert.ok(css.includes('Layered Papercraft'));
  assert.ok(!css.includes('6px 6px 0 #1A221E'));
  assert.ok(css.includes('--brand:#687C70'));
  const restCss = css.slice(css.indexOf('html.cis-rest-book'));
  assert.ok(!restCss.includes('#FFDE34'), '約書旅表面不用母品牌黃');
  assert.ok(!restCss.includes('backdrop-filter:blur'), '約書旅不做玻璃');
});

test('官網 CIS 主頁三語都列四個子品牌，子品牌卡連到各自網站的 /cis', () => {
  for (const pre of Object.keys(LANGS)) {
    const html = fs.readFileSync(`public/${pre}cis/index.html`, 'utf8');
    assert.ok(html.includes('cis-names--4'));
    for (const slug of SLUGS) assert.ok(html.includes(`href="${url(slug, pre)}"`), pre + slug);
    assert.ok(!html.includes('cis.emoji.tw/'), pre + ' 不再連 cis.emoji.tw');
  }
});

test('母品牌 CIS v1.7：手帳形象層，正式名稱與黃不變', () => {
  const zh = fs.readFileSync('public/cis/index.html', 'utf8');
  const en = fs.readFileSync('public/en/cis/index.html', 'utf8');
  const ja = fs.readFileSync('public/ja/cis/index.html', 'utf8');
  assert.ok(zh.includes('id="mind"') && zh.includes('id="journal"') && zh.includes('id="voice"'));
  assert.ok(zh.includes('生活，值得多寫一頁'));
  assert.ok(en.includes('Make room for everyday stories'));
  assert.ok(ja.includes('生活には、もう一ページを'));
  assert.ok(zh.includes('讓你平常不會遇到的人，在台北車站旁相遇'));
  assert.ok(zh.includes('emoji — Taiwan Talent Hub'));
  assert.ok(zh.includes('#FFDE34') && !zh.includes('#FBD844'));
  assert.ok(!zh.includes('STAY &amp; READ') && !zh.includes('STAY & READ'));
  assert.ok(zh.includes('Rest Book') && en.includes('Rest Book') && ja.includes('Rest Book'));
  assert.equal((zh.match(/class="cis-kit__item"/g) || []).length, 6);
});

test('母品牌專屬圖章：大象＋EMOJI，不用「言」圓章', () => {
  const stamp = fs.readFileSync('public/cis/assets/moji/emoji-stamp.svg', 'utf8');
  assert.ok(stamp.includes('EMOJI'));
  assert.ok(stamp.includes('#FFDE34'));
  assert.ok(stamp.includes('#9E2B24'));
  for (const rel of ['public/cis/index.html', 'public/en/cis/index.html', 'public/ja/cis/index.html', 'public/index.html', 'public/en/index.html', 'public/ja/index.html']) {
    const html = fs.readFileSync(rel, 'utf8');
    assert.ok(html.includes('/cis/assets/moji/emoji-stamp.svg'), rel);
    assert.doesNotMatch(html, /cis-stamp--seal">言</);
  }
});
