// 等等空間場地照片頁 /photos：三語檔案、區域分頁（含二樓專屬區／公共空間／視聽室）、導覽連結、server 路由與 sitemap
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BS = path.join(ROOT, 'public', 'brand-sites');
const ZONES = ['lobby', 'passage', 'waiting', 'skybridge', 'assigned', 'common', 'av'];

test('場地照片頁三語皆有全部區域分頁與對應區塊', () => {
  for (const [dir, pre] of [['', ''], ['en', '/en'], ['ja', '/ja']]) {
    const html = fs.readFileSync(path.join(BS, dir, 'stay-square-photos-cis.html'), 'utf8');
    assert.match(html, /data-zone="all"[^>]*aria-current="true"/, dir + ' 預設顯示全部');
    for (const z of ZONES) {
      assert.match(html, new RegExp(`class="ss-ptab" href="#${z}"`), dir + ' 分頁 ' + z);
      assert.match(html, new RegExp(`<section class="ss-photos__zone" id="${z}"`), dir + ' 區塊 ' + z);
    }
    assert.match(html, new RegExp(`<link rel="canonical" href="https://staysquare.emoji.tw${pre}/photos">`), dir + ' canonical');
    for (const src of html.matchAll(/src="(\/brand-sites\/assets\/[^"]+)"/g)) {
      assert.ok(fs.existsSync(path.join(ROOT, 'public', src[1])), dir + ' 圖檔存在 ' + src[1]);
    }
  }
  const zh = fs.readFileSync(path.join(BS, 'stay-square-photos-cis.html'), 'utf8');
  for (const name of ['二樓專屬區', '三樓開放區', '視聽室', '等等大廳', '等等通廊', '等等候車室', '等等天橋']) assert.ok(zh.includes(name), name);
});

test('首頁與包場頁導覽有場地照片連結', () => {
  for (const [dir, pre] of [['', ''], ['en', '/en'], ['ja', '/ja']]) {
    for (const f of ['stay-square-cis.html', 'stay-square-venue-cis.html']) {
      const html = fs.readFileSync(path.join(BS, dir, f), 'utf8');
      assert.equal((html.match(new RegExp(`href="${pre}/photos"`, 'g')) || []).length, 3, dir + '/' + f);
    }
  }
});

test('server：/photos 路由與 sitemap', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(server, /about\|spaces\|membership\|venue\|photos\|access/);
  assert.match(server, /stay-square-photos-cis\.html/);
  assert.match(server, /\['venue', 'photos'\]/);
});

test('等等空間首頁、預約、包場和照片頁保留語系，三處語言切換只標記目前頁面', () => {
  const pages = [['cis', ''], ['book', '/book'], ['venue-cis', '/venue'], ['photos-cis', '/photos']];
  const locales = [['', 'zh_TW'], ['en', 'en_US'], ['ja', 'ja_JP']];
  for (const [dir, locale] of locales) {
    const prefix = dir ? '/' + dir : '';
    for (const [name, suffix] of pages) {
      const file = path.join(BS, dir, 'stay-square-' + name + '.html');
      const page = fs.readFileSync(file, 'utf8');
      const current = 'https://staysquare.emoji.tw' + ((prefix + suffix) || '/');
      assert.ok(page.includes('<meta property="og:locale" content="' + locale + '">'), file);
      const font = dir === 'ja' ? 'JP' : 'TC';
      assert.ok(page.includes('family=Noto+Sans+' + font + ':'), file + ' web font');
      const menus = [...page.matchAll(/<nav class="ss-lang"[^>]*>(.*?)<\/nav>/gs)];
      assert.equal(menus.length, 3, file);
      for (const [, menu] of menus) {
        assert.equal((menu.match(/aria-current="page"/g) || []).length, 1, file);
        assert.equal(menu.match(/<a href="([^"]+)"[^>]*aria-current="page"/)?.[1], current, file);
      }
      for (const [, href] of page.matchAll(/<a [^>]*href="(\/[^"]*)"/g)) {
        if (/^\/(?:auth\/|event-login\.html)/.test(href)) continue;
        const dest = href.split('#')[0];
        assert.ok(pages.some(([, sub]) => dest === ((prefix + sub) || '/')), file + ' → ' + href);
      }
      if (!suffix) assert.ok(page.includes('location.replace("' + prefix + '/venue?from=home"'), file);
    }
  }
});
