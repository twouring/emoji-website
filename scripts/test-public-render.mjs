// 官網公開內容伺服器端渲染（lib/public-render.js）：首頁消息／活動、空間文案、菜單、JSON-LD、動態 sitemap；
// 頁面不再抓 /api/public；HTTP 層以隔離的 server.js（pg／stripe 替身）驗證 gzip 與快取標頭。
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { gunzipSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname || path.dirname(new URL(import.meta.url).pathname), '..');
const read = f => readFileSync(path.join(root, f), 'utf8');
const R = require('../lib/public-render');

const EVENT = {
  id: 'e1', slug: 'ai-night', title: '生成式 AI 之夜', description: '一起聊聊 <b>AI</b>', location: '等等空間',
  translations: { en: { title: 'Generative AI Night', description: 'An evening on AI' }, ja: { title: '生成AIナイト' } },
  starts_at: '2026/11/20 19:00', starts_at_iso: '2026-11-20T19:00', ends_at_iso: '2026-11-20T21:00',
  price_twd: 999, tickets: [{ id: 't_default', name: '一般票', active: true, price_twd: 300 }], status: '報名中', visibility: 'public',
  created_at: new Date('2026-11-01T02:30:00Z'),
};
const DRAFTISH = { ...EVENT, id: 'e2', slug: 'ended', title: '已結束', status: '已結束' };
const PRIVATE = { ...EVENT, id: 'e3', slug: 'secret', title: '私人', visibility: 'private' };
const MENU = JSON.stringify({ version: 1, items: [
  { id: 'm1', venue: 'CAFE', cat: 'COFFEE', zh: '拿鐵', en: 'Latte', ja: 'ラテ', price: 150, emo: 120, note: '雙份濃縮', published: true },
  { id: 'm2', venue: 'BAR', cat: 'SAKE', zh: '純米吟釀', en: 'Junmai Ginjo', price: 280, published: true, alcohol: true },
  { id: 'm3', venue: 'CAFE', cat: 'DESSERT', zh: '未發布布丁', price: 90, published: false },
] });
const SNAP = {
  events: [EVENT, DRAFTISH, PRIVATE],
  updates: [{ id: 1, title: '開幕倒數', content: '11/1 見\n第二行', type: '公告', published_at: '2026/10/10' }],
  content: {
    home_notice: '創始名額 <倒數>',
    space_1f_zh: '# 在咖啡\n\n<img src=x onerror=alert(1)>\n\n![外觀](https://cdn.example/a.jpg)\n\n- 約 25 坪',
    space_1f_en: 'Coffee by day.',
    space_hero_image: 'https://cdn.example/hero.jpg',
    space_2f_image: '/uploads/space/2.webp',
    menu: MENU,
  },
};

test('renderHome：公告、活動（連到活動頁）、消息填入並解除 hidden；全部跳脫；活動 ItemList JSON-LD', () => {
  const html = R.renderHome(read('public/index.html'), SNAP, 'zh');
  assert.match(html, /<div id="site-notice" style="[^"]*">創始名額 &lt;倒數&gt;<\/div>/);
  assert.match(html, /<section id="news" style=/);
  assert.match(html, /<div id="news-events">/);
  assert.match(html, /<a href="\/events\/ai-night"[^>]*>生成式 AI 之夜<\/a>/);
  assert.match(html, /2026\/11\/20<span>19:00<\/span>[\s\S]*<p>等等空間<\/p>/);
  assert.match(html, /一起聊聊 &lt;b&gt;AI&lt;\/b&gt;/);
  assert.doesNotMatch(html, /已結束|私人/, '非公開／非進行中活動不出現');
  assert.match(html, /<div id="news-updates">/);
  assert.match(html, /2026\/10\/10[\s\S]*開幕倒數[\s\S]*<p>公告<\/p>[\s\S]*<details>[\s\S]*11\/1 見\n第二行/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const list = ld.find(s => s['@type'] === 'ItemList');
  assert.equal(list.itemListElement.length, 1);
  const ev = list.itemListElement[0].item;
  assert.equal(ev['@type'], 'Event'); assert.equal(ev.name, '生成式 AI 之夜');
  assert.equal(ev.startDate, '2026-11-20T19:00:00+08:00'); assert.equal(ev.url, 'https://www.emoji.tw/events/ai-night');
  assert.equal(ev.location.address, '台北市中正區重慶南路一段 11 號');
  assert.deepEqual(ev.offers, { '@type': 'Offer', price: 300, priceCurrency: 'TWD', availability: 'https://schema.org/InStock', url: 'https://www.emoji.tw/events/ai-night', validFrom: '2026-11-01T10:30:00+08:00' });
  assert.doesNotMatch(html, /<!--FEATURED_EVENT-->[\s\S]*<!--FEATURED_EVENT-->/);
});

test('renderHome：en／ja 用翻譯並連到語系活動頁；空快照時區塊維持 hidden、不注入 JSON-LD', () => {
  const en = R.renderHome(read('public/en/index.html'), SNAP, 'en');
  assert.match(en, /<a href="\/en\/events\/ai-night"[^>]*>Generative AI Night<\/a>/);
  assert.match(en, /2026\/11\/20<span>19:00<\/span>[\s\S]*<p>等等空間<\/p>/);
  const ja = R.renderHome(read('public/ja/index.html'), SNAP, 'ja');
  assert.match(ja, /<a href="\/ja\/events\/ai-night"[^>]*>生成AIナイト<\/a>/);
  for (const snap of [null, {}, { events: [], updates: [], content: {} }]) {
    const html = R.renderHome(read('public/index.html'), snap, 'zh');
    assert.match(html, /<section id="news" hidden/); assert.match(html, /<div id="site-notice" hidden/);
    assert.doesNotMatch(html, /ItemList/);
  }
});

test('近況清單預設收合內文，無日期、連結或內文時仍可讀', () => {
  const events = [EVENT, { ...EVENT, slug: null, starts_at: null, starts_at_iso: null, description: '', title: 'A < B' }];
  const html = R.renderHome(read('public/index.html'), { events }, 'zh');
  const list = html.split('<div id="news-events-list">')[1].split('<div id="news-updates"')[0];
  assert.equal((list.match(/<details/g) || []).length, 1);
  assert.match(list, /<details><summary aria-label="詳細內容 · 生成式 AI 之夜"><\/summary><p>一起聊聊 &lt;b&gt;AI&lt;\/b&gt;<\/p>/);
  assert.match(list, /時間待定[\s\S]*<h4>A &lt; B<\/h4>/);
  assert.match(html, /<div id="news-updates" hidden>/);
});

test('renderSpace：Markdown 消毒（onerror 移除、圖片保留）、CMS 圖片覆蓋、無文案區塊 hidden、三語菜單', () => {
  const zh = R.renderSpace(read('public/space.html'), SNAP, 'zh', 'space');
  const md1 = zh.match(/<div class="md-content" data-md="1">([\s\S]*?)<\/div>/)[1];
  assert.match(md1, /<h1>在咖啡<\/h1>/); assert.match(md1, /<li>約 25 坪<\/li>/);
  assert.doesNotMatch(md1, /onerror|alert/);
  assert.match(md1, /<img src="https:\/\/cdn\.example\/a\.jpg" alt="外觀" loading="lazy"/);
  assert.match(zh, /<div class="md-content" data-md="3" hidden><\/div>/);
  assert.match(zh, /<figure class="hero-media" id="media-hero">\s*<img src="https:\/\/cdn\.example\/hero\.jpg"(?![^>]*width=)[^>]*>\s*<figcaption><\/figcaption>/);
  assert.match(zh, /data-image="2"><img src="\/uploads\/space\/2\.webp"(?![^>]*width=)[^>]*>\s*<figcaption>等等空間/);
  assert.match(zh, /data-image="3"><img src="\/brand-sites\/assets\/stay\/photo\/hall-stair-800\.webp" [^>]*width="800"/);
  const cafe = zh.match(/<div data-menu="CAFE">([\s\S]*?)<div data-menu="BAR">/)[1];
  assert.match(cafe, /menu-venue__title">在咖啡/); assert.match(cafe, /拿鐵/); assert.doesNotMatch(cafe.split('</ul>')[0], /聚落價|NT\$120/); assert.match(cafe, /NT\$150/); assert.match(cafe, /雙份濃縮/);
  assert.doesNotMatch(cafe, /未發布布丁|純米吟釀/);
  const bar = zh.match(/<div data-menu="BAR">([\s\S]*?)<\/section>\s*<section class="space-brand" id="stay">/)[1];
  assert.match(bar, /純米吟釀/); assert.match(bar, /未滿十八歲禁止飲酒/);
  assert.doesNotMatch(zh, /CafeOrCoffeeShop|BarOrPub/, 'space 總覽頁不附餐廳 JSON-LD');

  const en = R.renderSpace(read('public/en/space.html'), SNAP, 'en', 'space');
  assert.match(en, /<div class="md-content" data-md="1"><p>Coffee by day\.<\/p>\n<\/div>/);
  assert.doesNotMatch(en.split('id="menu-cafe"')[1].split('</ul>')[0], /Hub rate|NT\$120/); assert.match(en, /Latte/);
  const ja = R.renderSpace(read('public/ja/space.html'), SNAP, 'ja', 'space');
  assert.match(ja, /<div class="md-content" data-md="1" hidden><\/div>/, 'ja 無文案且不退回 zh');
  assert.match(ja, /ラテ/); assert.doesNotMatch(ja.split('id="menu-cafe"')[1].split('</ul>')[0], /ハブ価格|NT\$120/);
  for (const [lang, file] of [['zh', 'public/space.html'], ['en', 'public/en/space.html'], ['ja', 'public/ja/space.html']]) {
    const empty = R.renderSpace(read(file), null, lang, 'space');
    assert.match(empty, /data-image="2"><img src="\/brand-sites\/assets\/stay\/departure-books\.webp" alt="[^"]+" width="1024" height="768"/);
    assert.match(empty, /data-image="3"><img src="\/brand-sites\/assets\/stay\/photo\/hall-stair-800\.webp" alt="[^"]+" width="800" height="600"/);
    assert.doesNotMatch(empty, /[23]f-concept\.jpg/);
    assert.match(empty, new RegExp(`<div data-menu="CAFE"><p class="menu-empty">${R.EMPTY_MENU[lang]}</p></div>`));
    assert.doesNotMatch(empty, /ld\+json">\{"@context":"https:\/\/schema.org","@type":"(?:CafeOrCoffeeShop|BarOrPub)/);
  }
});

test('菜單 JSON-LD：at-cafe → CafeOrCoffeeShop、3am → BarOrPub，hasMenu 依分類分段、只含已發布品項與 TWD 價格', () => {
  const cafe = R.renderSpace(read('public/at-cafe.html'), SNAP, 'zh', 'at-cafe');
  const ld = [...cafe.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const shop = ld.find(s => s['@type'] === 'CafeOrCoffeeShop');
  assert.equal(shop.url, 'https://www.emoji.tw/at-cafe');
  assert.equal(shop.hasMenu.hasMenuSection.length, 1);
  assert.equal(shop.hasMenu.hasMenuSection[0].name, '喫茶飲品');
  assert.deepEqual(shop.hasMenu.hasMenuSection[0].hasMenuItem, [{ '@type': 'MenuItem', name: '拿鐵', description: '雙份濃縮', offers: { '@type': 'Offer', price: 150, priceCurrency: 'TWD' } }]);
  const bar = R.renderSpace(read('public/en/3am.html'), SNAP, 'en', '3am');
  const barLd = JSON.parse(bar.match(/<script type="application\/ld\+json">(\{"@context":"https:\/\/schema\.org","@type":"BarOrPub"[\s\S]*?)<\/script>/)[1]);
  assert.equal(barLd.url, 'https://www.emoji.tw/en/3am');
  assert.equal(barLd.hasMenu.hasMenuSection[0].name, 'Sake');
  assert.equal(barLd.hasMenu.hasMenuSection[0].hasMenuItem[0].name, 'Junmai Ginjo');
  assert.doesNotMatch(bar, /CafeOrCoffeeShop/);
  // JSON-LD 內的 < 跳脫為 \u003c，品項備註不可提早關閉 <script>
  const evil = { ...SNAP, content: { ...SNAP.content, menu: JSON.stringify({ items: [{ id: 'x', venue: 'CAFE', cat: 'COFFEE', zh: '拿鐵', price: 1, published: true, note: '</script><script>alert(1)' }] }) } };
  const evilHtml = R.renderSpace(read('public/at-cafe.html'), evil, 'zh', 'at-cafe');
  assert.match(evilHtml, /"description":"\\u003c\/script>\\u003cscript>alert\(1\)"/);
  assert.doesNotMatch(evilHtml, /<\/script><script>alert\(1\)/);
});

test('buildSitemap：靜態清單後附公開活動三語網址，lastmod 為台北當天；無活動時原樣回傳', () => {
  const xml = read('public/sitemap.xml');
  const out = R.buildSitemap(xml, SNAP.events, '2026-10-16');
  assert.ok(out.startsWith(xml.slice(0, 200)));
  for (const pre of ['', '/en', '/ja']) assert.match(out, new RegExp(`<loc>https://www\\.emoji\\.tw${pre}/events/ai-night</loc>\\s*<lastmod>2026-10-16</lastmod>`));
  assert.doesNotMatch(out, /events\/ended|events\/secret/);
  assert.equal((out.match(/<\/urlset>/g) || []).length, 1);
  assert.equal(R.buildSitemap(xml, [], '2026-10-16'), xml);
  assert.equal(R.buildSitemap(xml, null, '2026-10-16'), xml);
  assert.match(R.taipeiToday(new Date('2026-10-16T17:30:00Z')), /^2026-10-17$/);
});

test('15 個公開頁不再抓 /api/public，也不載瀏覽器端 marked／DOMPurify／menu-lib', () => {
  for (const pre of ['', 'en/', 'ja/']) {
    for (const page of ['index', 'space', 'at-cafe', '3am', 'stay-square']) {
      const html = read(`public/${pre}${page}.html`);
      assert.doesNotMatch(html, /fetch\('\/api\/public'\)|\/vendor\/marked\.js|\/vendor\/purify\.min\.js|<script src="\/menu-lib\.js">/, `${pre}${page}.html`);
      if (page === 'index') assert.match(html, /<div id="news-events-list"><\/div>[\s\S]*<div id="news-updates-list"><\/div>/);
      else if (page === 'stay-square') assert.match(html, /<div class="md-content" data-md="[2-4]"><\/div>/);
      else assert.match(html, /<div data-menu="(?:CAFE|BAR)"><\/div>/);
    }
  }
  const server = read('server.js');
  assert.match(server, /app\.use\(compression\(\)\)/);
  assert.match(server, /publicRender\.renderHome\(html, snapshot/);
  assert.match(server, /publicRender\.renderSpace\(html, snapshot/);
  assert.match(server, /app\.get\('\/sitemap\.xml'/);
  assert.match(server, /"compression": "\^1\.8\.2"/.test(read('package.json')) ? /compression/ : /NEVER/, 'package.json 需列 compression 依賴');
});

// ---- HTTP：隔離 server.js（無真 DB、無外網）----
async function server(t) {
  const rows = { events: [EVENT], updates: SNAP.updates, content: Object.entries(SNAP.content).map(([key, value]) => ({ key, value })) };
  const run = async (sql) => {
    if (/FROM events e WHERE status IN/.test(sql)) return { rows: rows.events, rowCount: 1 };
    if (/FROM updates ORDER BY/.test(sql)) return { rows: rows.updates, rowCount: 1 };
    if (/FROM site_content WHERE key = ANY/.test(sql)) return { rows: rows.content, rowCount: rows.content.length };
    return { rows: [], rowCount: 0 };
  };
  const localRequire = name => {
    if (name === 'pg') return { Pool: class { query = run; async connect() { return { query: run, release() {} }; } } };
    if (name === 'stripe') return class { constructor() { return {}; } };
    return createRequire(path.join(root, 'server.js'))(name);
  };
  const module = { exports: {} };
  const context = vm.createContext({ require: localRequire, module, __dirname: root,
    process: { env: { NODE_ENV: 'test', APP_SECRET: 'local-test-secret-not-used-in-production', DATABASE_URL: 'unused', STRIPE_SECRET_KEY: 'stub', STRIPE_WEBHOOK_SECRET: 'stub',
      GOOGLE_CLIENT_ID: 'stub', PUBLIC_ORIGIN: 'https://www.emoji.tw', ACCESS_QR_SECRET: 'x', ACCESS_DOOR_SECRET: 'x' } },
    Buffer, URL, URLSearchParams, AbortSignal, Date, setTimeout,
    fetch: () => { throw new Error('External network forbidden in test'); },
    console: { log() {}, warn() {}, error() {} },
  });
  new vm.Script(read('server.js') + '\ndbReady = true;').runInContext(context);
  const http = module.exports.app.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(() => new Promise(resolve => { http.close(resolve); http.closeAllConnections(); }));
  const base = `http://127.0.0.1:${http.address().port}`;
  return (url, headers = {}) => new Promise((resolve, reject) => {
    const req = httpRequest(base + url, { headers: { host: 'www.emoji.tw', 'accept-language': 'zh-TW', ...headers } }, res => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks); resolve({ status: res.statusCode, raw: buf, body: (res.headers['content-encoding'] === 'gzip' ? gunzipSync(buf) : buf).toString('utf8'), headers: { get: k => res.headers[k.toLowerCase()] ?? null } }); });
    });
    req.on('error', reject); req.end();
  });
}

test('HTTP：首頁與空間頁 200、gzip、public max-age=60；內容已伺服器端渲染且無 layout 標記；utm_source 維持 no-store', async t => {
  const get = await server(t);
  for (const url of ['/', '/en/', '/ja', '/space']) {
    const res = await get(url, { 'accept-encoding': 'gzip' });
    assert.equal(res.status, 200, url);
    assert.equal(res.headers.get('content-encoding'), 'gzip', url);
    assert.match(res.headers.get('cache-control'), /public, max-age=60, stale-while-revalidate=600/, url);
    assert.doesNotMatch(res.body, /<!--SITE_HEADER-->|<!--SITE_FOOTER-->|fetch\('\/api\/public'\)/, url);
    assert.match(res.body, /site-nav/, url);
  }
  const home = await get('/');
  assert.equal(home.headers.get('content-encoding'), null, '未要求壓縮時原文回傳');
  assert.match(home.body, /<a href="\/events\/ai-night"[^>]*>生成式 AI 之夜<\/a>/);
  assert.match(home.body, /創始名額 &lt;倒數&gt;/);
  assert.match(home.body, /"@type":"ItemList"/);
  // 官網子品牌頁一律轉子品牌官網（KK 12/1），保留語系與 utm
  const redirects = {
    '/at-cafe': 'https://atcafe.emoji.tw/', '/en/at-cafe': 'https://atcafe.emoji.tw/en', '/ja/3am/': 'https://3am.emoji.tw/ja',
    '/stay-square': 'https://staysquare.emoji.tw/', '/en/stay-square.html': 'https://staysquare.emoji.tw/en',
    '/rest-book': 'https://staysquare.emoji.tw/', '/ja/rest-book': 'https://staysquare.emoji.tw/ja',
    '/3am?utm_source=ig&utm_medium=bio': 'https://3am.emoji.tw/?utm_source=ig&utm_medium=bio',
  };
  for (const [url, to] of Object.entries(redirects)) {
    const res = await get(url);
    assert.equal(res.status, 302, url); assert.equal(res.headers.get('location'), to, url);
  }
  assert.notEqual((await get('/at-cafe-menu')).status, 302, '只比對完整路徑');
  const utm = await get('/?utm_source=ig', { 'accept-encoding': 'gzip' });
  assert.equal(utm.status, 200); assert.equal(utm.headers.get('cache-control'), 'no-store');
  assert.match(utm.headers.get('set-cookie')?.[0] || '', /^src=ig/);
  // ChatGPT 廣告：首次進站寫入跨 .emoji.tw 的最小來源 cookie；之後換語系、點到兩個訂位品牌仍會帶著同一來源。
  const chatgpt = await get('/en?utm_source=chatgpt&utm_medium=paid&utm_campaign=emoji_hub_taipei_station', { host: 'atcafe.emoji.tw', 'accept-language': 'en' });
  assert.equal(chatgpt.status, 200); assert.equal(chatgpt.headers.get('cache-control'), 'no-store');
  assert.match(chatgpt.headers.get('set-cookie')?.[0] || '', /^src=chatgpt%7Cpaid%7Cemoji_hub_taipei_station;/);
  const src = 'src=chatgpt%7Cpaid%7Cemoji_hub_taipei_station';
  for (const [host, venue] of [['atcafe.emoji.tw', 'CAFE'], ['3am.emoji.tw', 'BAR']]) {
    const book = await get('/en/book', { host, cookie: src, 'accept-language': 'en' });
    assert.equal(book.status, 200, host + ' 英文訂位頁');
    assert.match(book.body, new RegExp(`data-venue="${venue}"`), host + ' 店別不混淆');
  }
  const events = await get('/events');
  assert.match(events.headers.get('cache-control'), /max-age=60/);
  const api = await get('/api/public');
  assert.equal(api.headers.get('cache-control'), 'no-store');
});

test('HTTP：動態 sitemap 含活動頁、application/xml、快取一小時；靜態資產依類型快取並保留 ETag', async t => {
  const get = await server(t);
  const sm = await get('/sitemap.xml');
  assert.equal(sm.status, 200);
  assert.match(sm.headers.get('content-type'), /^application\/xml/);
  assert.equal(sm.headers.get('cache-control'), 'public, max-age=3600');
  assert.match(sm.body, /<loc>https:\/\/www\.emoji\.tw\/ja\/events\/ai-night<\/loc>/);
  assert.match(sm.body, /<loc>https:\/\/www\.emoji\.tw\/space<\/loc>/);
  // pos.emoji.tw 整站 noindex，不回官網 sitemap（Search Console 11/26）
  const posSm = await get('/sitemap.xml', { host: 'pos.emoji.tw' });
  assert.equal(posSm.status, 404); assert.doesNotMatch(posSm.body, /<urlset/);
  const css = await get('/style.css', { 'accept-encoding': 'gzip' });
  assert.equal(css.status, 200); assert.equal(css.headers.get('cache-control'), 'public, max-age=600');
  assert.equal(css.headers.get('content-encoding'), 'gzip'); assert.ok(css.headers.get('etag'));
  const img = await get('/favicon.svg');
  assert.equal(img.status, 200); assert.equal(img.headers.get('cache-control'), 'public, max-age=86400');
  const vendor = await get('/vendor/qrcode.min.js');
  assert.equal(vendor.status, 200); assert.equal(vendor.headers.get('cache-control'), 'public, max-age=86400');
});

test('HTTP：子品牌站 robots／sitemap／llms.txt（KK 11/10 SEO／GEO），菜單 JSON-LD 併入同一個商家 @id', async t => {
  const get = await server(t);
  const robots = await get('/robots.txt', { host: 'staysquare.emoji.tw' });
  assert.match(robots.body, /Disallow: \/api\//); assert.match(robots.body, /Sitemap: https:\/\/staysquare\.emoji\.tw\/sitemap\.xml/);
  const sm = await get('/sitemap.xml', { host: 'staysquare.emoji.tw' });
  assert.match(sm.headers.get('content-type'), /^application\/xml/);
  for (const loc of ['https://staysquare.emoji.tw/', 'https://staysquare.emoji.tw/en', 'https://staysquare.emoji.tw/ja'])
    assert.ok(sm.body.includes(`<loc>${loc}</loc>`), loc);
  assert.equal((sm.body.match(/<url>/g) || []).length, 12, '等等空間：三語首頁＋三語預約頁（KK 12/8）＋三語包場頁（KK 11/29）＋三語場地照片頁');
  assert.ok(sm.body.includes('<loc>https://staysquare.emoji.tw/ja/photos</loc>'));
  const photos = await get('/en/photos', { host: 'staysquare.emoji.tw' });
  assert.equal(photos.status, 200); assert.match(photos.body, /class="ss-ptab" href="#av"/, '場地照片頁可開啟');
  const photosSlash = await get('/photos/', { host: 'staysquare.emoji.tw' });
  assert.equal(photosSlash.status, 301); assert.equal(photosSlash.headers.get('location'), '/photos');
  assert.ok(sm.body.includes('<loc>https://staysquare.emoji.tw/en/book</loc>'));
  assert.ok(sm.body.includes('<loc>https://staysquare.emoji.tw/ja/venue</loc>'));
  const old = await get('/ja/access', { host: 'staysquare.emoji.tw' });
  assert.equal(old.status, 301); assert.equal(old.headers.get('location'), '/ja#access', '舊子頁 301 到錨點');
  const venue = await get('/ja/venue', { host: 'staysquare.emoji.tw' });
  assert.equal(venue.status, 200, '包場獨立頁（KK 11/29）'); assert.match(venue.body, /id="sq-book-form"/);
  const slash = await get('/ja/venue/', { host: 'staysquare.emoji.tw' });
  assert.equal(slash.status, 301); assert.equal(slash.headers.get('location'), '/ja/venue');
  const small = await get('/sitemap.xml', { host: 'restbook.emoji.tw' });
  assert.equal(small.status, 302); assert.equal(small.headers.get('location'), 'https://staysquare.emoji.tw/sitemap.xml');
  // 各品牌預約頁（KK 12/8）：/book、/en/book、/ja/book；結尾斜線 302 回正規網址並保留 utm
  for (const [host, venue] of [['atcafe.emoji.tw', 'CAFE'], ['3am.emoji.tw', 'BAR']]) {
    const bk = await get('/book', { host, 'accept-language': 'zh-TW' });
    assert.equal(bk.status, 200, host + ' /book'); assert.match(bk.body, new RegExp(`data-venue="${venue}"`)); assert.match(bk.body, /\/pixel\.js/);
    const consent = await get('/openai-ads-consent.js', { host });
    assert.equal(consent.status, 200, host + ' OpenAI consent 靜態檔不可導回 www');
    assert.match(consent.headers.get('content-type'), /^application\/javascript/);
    assert.match(consent.body, /emoji_openai_ads_oppref_v1/);
  }
  const bkJa = await get('/ja/book', { host: 'restbook.emoji.tw' });
  assert.equal(bkJa.status, 302); assert.equal(bkJa.headers.get('location'), 'https://staysquare.emoji.tw/ja/book');
  const bkSlash = await get('/en/book/?utm_source=meta', { host: 'staysquare.emoji.tw' });
  assert.equal(bkSlash.status, 302); assert.equal(bkSlash.headers.get('location'), '/en/book?utm_source=meta');
  const llms = await get('/llms.txt', { host: 'restbook.emoji.tw' });
  assert.equal(llms.status, 302); assert.equal(llms.headers.get('location'), 'https://staysquare.emoji.tw/llms.txt');
  const cafe = await get('/', { host: 'atcafe.emoji.tw' });
  const ld = [...cafe.body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(m => { const j = JSON.parse(m[1]); return j['@graph'] || [j]; });
  const shops = ld.filter(x => x['@type'] === 'CafeOrCoffeeShop');
  assert.ok(shops.length >= 1 && shops.every(x => x['@id'] === 'https://atcafe.emoji.tw/#place'), '商家與菜單同一個 @id');
  assert.ok(shops.some(x => x.openingHoursSpecification) && shops.some(x => x.hasMenu));
  assert.ok(ld.some(x => x['@type'] === 'FAQPage'));
});

test('三點水今晚的套餐：sold_out 是估清日期，過了那天套餐要回來（12/8 上線事故）', () => {
  const combo = (id, sold_out) => ({ id, venue: 'BAR', cat: 'COMBO', zh: '小酌前麵食套餐', price: 360, published: true, sold_out, combo_text: '麵：醬香野菇蕎麥麵附溫泉蛋\n飲品：柚子氣泡' });
  assert.equal((R.combosHtml([combo('a', '2000-01-01')], 'BAR', 'zh').match(/class="tam-combo"/g) || []).length, 1, '舊日期估清不算售完');
  assert.equal((R.combosHtml([combo('a', '')], 'BAR', 'zh').match(/class="tam-combo"/g) || []).length, 1);
  assert.equal(R.combosHtml([], 'BAR', 'zh'), '', '沒有套餐就回空字串（整區隱藏）');
  const withImg = combo('a', '');
  withImg.image = 'https://www.emoji.tw/ig-media/assets/combo.jpg';
  assert.match(R.combosHtml([withImg], 'BAR', 'zh'), /src="\/ig-media\/assets\/combo.jpg\?w=720"/);
});

test('三點水導覽「套餐」：有套餐跳 #food；沒套餐時整區隱藏、改跳 #menu', () => {
  const html = '<a href="#food">套餐</a>\n<section class="tam-food" id="food"><div class="tam-combos" data-combos="BAR"></div></section>\n<div data-menu="BAR"></div>';
  const empty = R.renderSpace(html, { content: { menu: JSON.stringify({ items: [] }) } }, 'zh', '3am');
  assert.ok(!empty.includes('id="food"')); assert.ok(empty.includes('href="#menu"')); assert.ok(!empty.includes('href="#food"'));
});


test('在咖啡官網六分類獨立於 POS、依上架狀態與原價顯示，結構化資料一致', () => {
  const items = [
    ['a','JAPANESE','LUNCH','商業午餐｜定食',320], ['b','BREAD','','在咖啡輕鬆自選盤',250],
    ['c','BREAD','TEATIME','原味貝果',80], ['d','COMBO','','晨光貝果套餐',200],
    ['e','DESSERT','SERIES','美式軟餅乾',75], ['f','TEA','KISSA','漂浮冰紅茶',220],
    ['g','COFFEE','','拿鐵咖啡',180], ['h','DESSERT','','已下架品',150],
    ['i','BEVERAGE','','牛乳',180], ['j','TEA','','紅茶',180], ['k','SPARKLING','','泡泡',180],
  ].map(([id,cat,display_cat,zh,price]) => ({id,cat,display_cat,zh,price,venue:'CAFE',published:id !== 'h'}));
  const original = JSON.stringify(items);
  const html = R.renderSpace('<html><head></head><body><div data-menu="CAFE"></div></body></html>', {content:{menu:JSON.stringify({items})}}, 'zh', 'at-cafe');
  const titles = [...html.matchAll(/<h3 class="menu-group__zh">([^<]+)<\/h3>/g)].map(m => m[1]);
  assert.deepEqual(titles, ['喫茶飯食・飯糰與定食','慢食餐盤・三明治與可頌','喫茶輕點・貝果與烤點','慢享套餐','午後甘味・甜點','喫茶飲品']);
  const sections = [...html.matchAll(/<section class="menu-group">([\s\S]*?)<\/section>/g)].map(m => m[1]);
  for (const [index, name, price] of [[0,'商業午餐｜定食',320],[1,'在咖啡輕鬆自選盤',250],[2,'原味貝果',80],[3,'晨光貝果套餐',200],[4,'美式軟餅乾',75],[5,'漂浮冰紅茶',220]]) {
    assert.ok(sections[index].includes(name)); assert.ok(sections[index].includes('NT$'+price));
  }
  assert.match(sections[4], /在咖啡 X Healing Forest/);
  assert.match(sections[5], /喫茶時光/);
  assert.match(sections[5], /香香咖啡/);
  const subheads = [...sections[5].matchAll(/<h4[^>]*>([^<]+)<\/h4>/g)].map(m => m[1]);
  assert.deepEqual(subheads, ['香香咖啡', '在地台灣茶', '哞哞鮮乳', '喫茶時光', '泡泡飲']);
  assert.doesNotMatch(html, /已下架品/);
  const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(schema.hasMenu.hasMenuSection.map(x => x.name), titles);
  assert.equal(schema.hasMenu.hasMenuSection.reduce((n,x) => n+x.hasMenuItem.length,0), 10);
  assert.equal(JSON.stringify(items), original);
});

test('AI 轉介跨品牌保留首次來源，最近轉介獨立且不快取，不保存對話網址', async t => {
  const get = await server(t);
  const host = 'atcafe.emoji.tw';
  const r = await get('/en', {host, referer:'https://chatgpt.com/c/private-chat'});
  assert.equal(r.status,200);
  assert.equal(r.headers.get('cache-control'),'no-store');
  const cookies = r.headers.get('set-cookie').join(' ');
  assert.match(cookies,/src=chatgpt%7Cai_referral%7C; Max-Age=2592000; Domain=.emoji.tw/);
  assert.match(cookies,/latest_ai=chatgpt/);
  assert.doesNotMatch(cookies,/private-chat/);
  const revisit = await get('/ja?utm_source=perplexity.ai',{host:'3am.emoji.tw',cookie:'src=chatgpt%7Cpaid%7Cfirst'});
  assert.match(revisit.headers.get('set-cookie').join(' '),/latest_ai=perplexity/);
  assert.doesNotMatch(revisit.headers.get('set-cookie').join(' '),/src=/);
  const paid = await get('/en?utm_source=chatgpt&utm_medium=paid&utm_campaign=abc',{host,cookie:'latest_ai=chatgpt',referer:'https://chatgpt.com/'});
  assert.match(paid.headers.get('set-cookie').join(' '),/src=chatgpt%7Cpaid%7Cabc/);
  assert.doesNotMatch(paid.headers.get('set-cookie').join(' '),/latest_ai=chatgpt/);
  const slash = await get('/en/?utm_source=chatgpt.com',{host});
  assert.equal(slash.headers.get('location'),'/en?utm_source=chatgpt.com');
  const hub = await get('/en/');
  assert.match(hub.body,/attribution\/map\?referral=1/);
  const crawler = await get('/',{host,'user-agent':'OAI-SearchBot','accept-language':'en-US'});
  assert.equal(crawler.status,200);
  assert.match(crawler.body,/平日不限時/);
});

test('三語三樓開放區票價跟結帳一致，活動按台北時間分兩次下架', () => {
  const {PLAN_PRICE_TWD: price} = require('../lib/plans');
  for (const lang of ['zh','en','ja']) {
    const h = read('public/brand-sites/'+(lang==='zh'?'':lang+'/')+'stay-square-cis.html');
    const faq = h.split('id="faq"')[1].split('</section>')[0];
    for (const id of ['day_4h','day_12h']) assert.ok(faq.includes('NT$'+price[id]));
    assert.doesNotMatch(faq,/NT\$200 covers|NT\$200で4時間/);
    const render = d => R.renderSpace(h,SNAP,lang,'stay-square',new Date(d));
    assert.match(render('2026-12-31T15:59:59Z'),/ss-opening__offer--day/);
    const jan = render('2026-12-31T16:00:00Z');
    assert.doesNotMatch(jan,/ss-opening__offer--day/);
    assert.match(jan,/ss-opening__offer--found/);
    assert.doesNotMatch(render('2027-01-31T16:00:00Z'),/id="opening-season"/);
  }
});
