// scripts/test-layout.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  composeLayout, composeEventMeta, localePaths, resolvePublicHtml, MARKER_HEADER, MARKER_FOOTER,
} = require('../lib/layout.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(__dirname, '..', 'public');

test('localePaths maps home locales', () => {
  assert.deepEqual(localePaths('/'), { lang: 'zh', slug: '', zh: '/', en: '/en/', ja: '/ja/' });
  assert.equal(localePaths('/en/').lang, 'en');
  assert.equal(localePaths('/en').zh, '/');
  assert.equal(localePaths('/ja/startup').ja, '/ja/startup');
});

test('localePaths maps programs and cis slash', () => {
  assert.equal(localePaths('/startup').slug, 'startup');
  assert.equal(localePaths('/en/partner').en, '/en/partner');
  assert.equal(localePaths('/cis').zh, '/cis/');
  assert.equal(localePaths('/en/cis/').en, '/en/cis/');
});

test('localePaths maps about locales', () => {
  assert.equal(localePaths('/about').slug, 'about');
  assert.equal(localePaths('/about').zh, '/about');
  assert.equal(localePaths('/en/about').en, '/en/about');
  assert.equal(localePaths('/ja/about').ja, '/ja/about');
  assert.equal(localePaths('/about.html').slug, 'about');
});

test('header and footer link to /about not /#about', () => {
  for (const lang of ['zh', 'en', 'ja']) {
    const h = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', `header-${lang}.html`), 'utf8');
    const f = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', `footer-${lang}.html`), 'utf8');
    assert.doesNotMatch(h, /\/#about/);
    assert.doesNotMatch(f, /\/#about/);
    assert.match(h, /NAV_ABOUT_CURRENT/);
    if (lang === 'zh') {
      assert.match(h, /href="\/about"/);
      assert.match(f, /href="\/about"/);
    } else {
      assert.match(h, new RegExp(`href="/${lang}/about"`));
      assert.match(f, new RegExp(`href="/${lang}/about"`));
    }
  }
});

test('composeLayout about page marks about current', () => {
  const raw = `<!doctype html><body>${MARKER_HEADER}<main></main>${MARKER_FOOTER}</body>`;
  const html = composeLayout(raw, '/about');
  assert.match(html, /href="\/about"[^>]*aria-current="page"/);
  assert.doesNotMatch(html, /href="\/#about"/);
});

test('localePaths maps menu and space locales', () => {
  const m = localePaths('/system');
  assert.equal(m.lang, 'zh');
  assert.equal(m.zh, '/system');
  assert.equal(m.en, '/en/system');
  assert.equal(m.ja, '/ja/system');
  assert.equal(localePaths('/en/system').lang, 'en');
  assert.equal(localePaths('/menu/').zh, '/menu');
  assert.equal(localePaths('/menu').en, '/en/menu');
  assert.equal(localePaths('/en/menu/').en, '/en/menu');
  assert.equal(localePaths('/ja/menu/').ja, '/ja/menu');
  assert.equal(localePaths('/space').slug, 'space');
  assert.equal(localePaths('/space').zh, '/space');
  assert.equal(localePaths('/en/space').en, '/en/space');
  assert.equal(localePaths('/ja/space').ja, '/ja/space');
  assert.equal(localePaths('/space.html').slug, 'space');
});

test('localePaths maps system locales', () => {
  assert.equal(localePaths('/system').slug, 'system');
  assert.equal(localePaths('/system').zh, '/system');
  assert.equal(localePaths('/en/system').en, '/en/system');
  assert.equal(localePaths('/ja/system').ja, '/ja/system');
  assert.equal(localePaths('/system.html').slug, 'system');
});

test('composeLayout system page marks system current', () => {
  const raw = `<!doctype html><body>${MARKER_HEADER}<main></main>${MARKER_FOOTER}</body>`;
  const html = composeLayout(raw, '/system');
  assert.match(html, /href="\/system"[^>]*aria-current="page"/);
});

test('composeLayout event list and detail mark events current', () => {
  const raw = `<!doctype html><body>${MARKER_HEADER}<main></main>${MARKER_FOOTER}</body>`;
  assert.match(composeLayout(raw, '/events'), /href="\/events"[^>]*aria-current="page"/);
  assert.match(composeLayout(raw, '/en/events/private-demo'), /href="\/en\/events"[^>]*aria-current="page"/);
  assert.equal(localePaths('/ja/events/private-demo').ja, '/ja/events/private-demo');
});

test('shared event pages return localized metadata before JavaScript runs', () => {
  const raw = `<!doctype html><html lang="zh-Hant"><head><title>活動</title><meta name="description" content="中文"></head><body>${MARKER_HEADER}${MARKER_FOOTER}</body></html>`;
  const list = composeLayout(raw, '/en/events');
  assert.match(list, /<html lang="en">/);
  assert.match(list, /<title>Events and venue \| emoji/);
  assert.match(list, /canonical" href="https:\/\/www\.emoji\.tw\/en\/events"/);
  assert.match(list, /hreflang="zh-Hant" href="https:\/\/www\.emoji\.tw\/events"/);
  assert.match(list, /property="og:title" content="Events/);

});

test('public event detail has event metadata and safe JSON-LD', () => {
  const raw = `<!doctype html><html lang="zh-Hant"><head><title>活動</title><meta name="description" content="中文"></head><body>${MARKER_HEADER}${MARKER_FOOTER}</body></html>`;
  const base = composeLayout(raw, '/en/events/demo');
  const html = composeEventMeta(base, {
    title: 'Meet <Build>', description: 'A practical meetup.', visibility: 'public', status: '報名中',
    location: '3F', starts_at_iso: '2026-11-08T14:00', ends_at_iso: '2026-11-08T16:00', price_twd: 999, tickets: [{ id: 't_default', name: '一般票', active: true, price_twd: 200 }],
    created_at: new Date('2026-11-01T00:00:00Z'),
  }, '/en/events/demo');
  assert.match(html, /"offers":\{[^}]*"validFrom":"2026-11-01T08:00:00\+08:00"/, 'offers 帶 validFrom（無開賣時間用建立時間）');
  assert.match(html, /<title>Meet &lt;Build&gt;｜Events/);
  assert.match(html, /property="og:type" content="event"/);
  assert.match(html, /"@type":"Event"/);
  assert.match(html, /"startDate":"2026-11-08T14:00:00\+08:00"/);
  assert.match(html, /"price":200/);
  assert.doesNotMatch(html, /<title>Meet <Build>/);
  assert.match(html, /og:image" content="https:\/\/www\.emoji\.tw\/og-cover\.jpg"/, 'no cover keeps the site og image');
  assert.doesNotMatch(html, /"image":/);
  assert.equal(composeEventMeta(base, { visibility: 'private' }, '/en/events/private'), base);

  // 活動封面進分享預覽（og:image／twitter:image）與 JSON-LD image；非 https 或帶標記的值不採用。
  const withCover = composeEventMeta(base, {
    title: 'Covered', description: 'x', visibility: 'public', status: '報名中', starts_at_iso: '2026-11-01T14:00',
    event_details: { cover_url: 'https://www.emoji.tw/ig-media/assets/event-cover.jpg' },
  }, '/events/covered');
  assert.match(withCover, /property="og:image" content="https:\/\/www\.emoji\.tw\/ig-media\/assets\/event-cover\.jpg"/);
  assert.match(withCover, /name="twitter:image" content="https:\/\/www\.emoji\.tw\/ig-media\/assets\/event-cover\.jpg"/);
  assert.match(withCover, /"image":\["https:\/\/www\.emoji\.tw\/ig-media\/assets\/event-cover\.jpg"\]/);
  assert.doesNotMatch(withCover, /og-cover\.jpg/);
  for (const bad of ['/uploads/relative.jpg', 'http://insecure.example/x.jpg', 'https://x.example/a.jpg"><script>']) {
    const out = composeEventMeta(base, { title: 'T', visibility: 'public', status: '報名中', event_details: { cover_url: bad } }, '/events/t');
    assert.match(out, /og:image" content="https:\/\/www\.emoji\.tw\/og-cover\.jpg"/, bad);
    assert.doesNotMatch(out, /<script>/, bad);
  }
  const cancelled = composeEventMeta(base, { title: 'C', visibility: 'public', status: '已取消' }, '/events/c');
  assert.match(cancelled, /"eventStatus":"https:\/\/schema\.org\/EventCancelled"/);
});

test('composeLayout injects header and footer with aria-current', () => {
  const raw = `<!doctype html><body>${MARKER_HEADER}<main></main>${MARKER_FOOTER}</body>`;
  const html = composeLayout(raw, '/en/startup');
  assert.match(html, /class="site-nav"/);
  assert.match(html, /class="site-foot"/);
  assert.doesNotMatch(html, /SITE_HEADER/);
  assert.match(html, /hreflang="en"[^>]*aria-current="page"/);
});

test('composeLayout passes through unmarked html', () => {
  const raw = '<html><body><header class="a-top">x</header></body></html>';
  assert.equal(composeLayout(raw, '/admin'), raw);
});

test('resolvePublicHtml resolves known pages', () => {
  assert.ok(resolvePublicHtml(PUB, '/').endsWith('index.html'));
  assert.equal(resolvePublicHtml(PUB, '/member'), null, '會員頁已移到 app.emoji.tw');
  assert.equal(resolvePublicHtml(PUB, '/fellow'), null, '創始會員頁已下架');
});

test('header and footer partials guide to brand sites and never show 消費方式 (KK 2026-11-04)', () => {
  const expect = {
    zh: { label: '進駐品牌', prefix: '' },
    en: { label: 'Brands', prefix: '/en' },
    ja: { label: '入居ブランド', prefix: '/ja' },
  };
  for (const lang of ['zh', 'en', 'ja']) {
    const h = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', `header-${lang}.html`), 'utf8');
    const f = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', `footer-${lang}.html`), 'utf8');
    assert.doesNotMatch(h, /href="[^"]*\/menu/);
    assert.doesNotMatch(h, /#floors/);
    assert.doesNotMatch(h, /\/cis\/|Programs|聚落計畫|プログラム/);
    for (const html of [h, f]) {
      assert.doesNotMatch(html, /href="[^"]*\/system"|消費方式|>Membership<|会員プラン/);
      for (const host of ['atcafe', '3am', 'staysquare']) assert.match(html, new RegExp(`href="https://${host}\\.emoji\\.tw${expect[lang].prefix}"`), `${lang} ${host}`);
    }
    assert.match(h, new RegExp(`href="${expect[lang].prefix}/#brands"[^>]*>\\s*${expect[lang].label}`));
    const positions = [`${expect[lang].prefix}/about"`, `${expect[lang].prefix}/#brands"`, `${expect[lang].prefix}/events"`, `${expect[lang].prefix}/access"`].map(href => h.indexOf(`href="${href}`));
    assert.ok(positions.every((position, index) => position >= 0 && (!index || position > positions[index - 1])), `${lang} nav order`);
  }
});

test('composeLayout access page marks directions current', () => {
  const raw = `<!doctype html><body>${MARKER_HEADER}<main></main>${MARKER_FOOTER}</body>`;
  const html = composeLayout(raw, '/access');
  assert.match(html, /href="\/access"[^>]*aria-current="page"/);
});

test('composeLayout space and brand pages mark the about dropdown current', () => {
  const raw = `<!doctype html><body>${MARKER_HEADER}<main></main>${MARKER_FOOTER}</body>`;
  const html = composeLayout(raw, '/space');
  assert.match(html, /class="site-nav__dd-top" href="\/about"[^>]*aria-current="page"/);
  const brand = composeLayout(raw, '/en/3am');
  assert.match(brand, /href="\/en\/3am"[^>]*aria-current="page"/);
  for (const file of ['at-cafe.html', '3am.html', 'stay-square.html']) {
    for (const dir of ['', 'en', 'ja']) assert.ok(fs.existsSync(path.join(PUB, dir, file)), `${dir}/${file}`);
  }
  assert.doesNotMatch(html, /\/menu\//);
});

test('source pages use markers', () => {
  const index = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
  assert.match(index, /SITE_HEADER/);
  assert.match(index, /SITE_FOOTER/);
});

test('header and footer link to the member app instead of a site member page', () => {
  for (const lang of ['zh', 'en', 'ja']) {
    for (const part of ['header', 'footer']) {
      const h = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', `${part}-${lang}.html`), 'utf8');
      assert.match(h, /href="https:\/\/app\.emoji\.tw\//, `${part}-${lang}`);
      assert.doesNotMatch(h, /href="(?:\/en|\/ja)?\/member"|NAV_MEMBER_CURRENT|data-label-authed/, `${part}-${lang}`);
    }
  }
});

test('about zh page structure', () => {
  const html = fs.readFileSync(path.join(PUB, 'about.html'), 'utf8');
  assert.match(html, /SITE_HEADER/);
  assert.match(html, /SITE_FOOTER/);
  assert.match(html, /id="why"/);
  assert.match(html, /id="kk"/);
  assert.match(html, /about\.css/);
  assert.match(html, /href="\/space"/);
  assert.doesNotMatch(html, /旅館|hotel|住宿|過夜/i);
  assert.doesNotMatch(html, /哈哈|～～/);
});

test('resolvePublicHtml resolves about zh', () => {
  assert.ok(resolvePublicHtml(PUB, '/about').endsWith('about.html'));
});

test('system zh page structure', () => {
  const html = fs.readFileSync(path.join(PUB, 'system.html'), 'utf8');
  assert.match(html, /SITE_HEADER/);
  assert.match(html, /SITE_FOOTER/);
  assert.match(html, /system\.css/);
  assert.match(html, /id="overview"/);
  assert.match(html, /id="membership"/);
  assert.match(html, /id="facilities"/);
  assert.match(html, /id="booking"/);
  assert.match(html, /id="cafe"/);
  assert.match(html, /href="\/events#venue"/);
  assert.match(html, /href="\/at-cafe"/);
  assert.match(html, /href="\/3am"/);
  assert.match(html, /NT\$5,000／月/); // 自由席月票
  assert.doesNotMatch(html.replace(/不是住宿|不提供住宿/g,''), /旅館|hotel|住宿|過夜|共居|居住|入住|酒吧|Cafe &amp; Bar|Cafe & Bar|Member Plaza|Talent Lounge/i);
});

test('resolvePublicHtml resolves system zh', () => {
  assert.ok(resolvePublicHtml(PUB, '/system').endsWith('system.html'));
});

test('system en page structure', () => {
  const html = fs.readFileSync(path.join(PUB, 'en', 'system.html'), 'utf8');
  assert.match(html, /lang="en"/);
  assert.match(html, /id="membership"/);
  assert.match(html, /href="\/en\/events#venue"/);
  assert.match(html, /href="\/en\/at-cafe"/);
  assert.match(html, /href="\/en\/3am"/);
  assert.match(html, /canonical" href="https:\/\/www\.emoji\.tw\/en\/system"/);
  assert.doesNotMatch(html, /旅館|hotel|住宿|過夜|共居|居住|入住|酒吧|Cafe &amp; Bar|Cafe & Bar|Member Plaza|Talent Lounge/i);
});

test('system ja page structure', () => {
  const html = fs.readFileSync(path.join(PUB, 'ja', 'system.html'), 'utf8');
  assert.match(html, /lang="ja"/);
  assert.match(html, /id="membership"/);
  assert.match(html, /href="\/ja\/events#venue"/);
  assert.match(html, /href="\/ja\/at-cafe"/);
  assert.match(html, /href="\/ja\/3am"/);
  assert.match(html, /canonical" href="https:\/\/www\.emoji\.tw\/ja\/system"/);
  assert.doesNotMatch(html.replace(/宿泊ではありません/g,''), /旅館|hotel|宿泊|ホテル|過夜|共居|居住|入住/i);
});

test('plan choices, venue enquiries and account limits are explicit in all locales', () => {
  const pages = [
    ['system.html', 'data-label="適合情境"', '現場辦理', 'https://app.emoji.tw/host', '24 小時開放'],
    [path.join('en', 'system.html'), 'data-label="Best for"', 'Available on site', 'https://app.emoji.tw/host', 'open 24 hours'],
    [path.join('ja', 'system.html'), 'data-label="おすすめ"', '現地で利用開始', 'https://app.emoji.tw/host', '24時間ご利用いただけます'],
  ];
  for (const [rel, situation, availability, application, conditionalAccess] of pages) {
    const html = fs.readFileSync(path.join(PUB, rel), 'utf8');
    assert.match(html, /class="system-table membership-table"/);
    assert.ok(html.includes(situation));
    assert.ok(html.includes(availability));
    assert.ok(html.includes(application));
    assert.ok(html.includes(conditionalAccess));
    assert.match(html, /mailto:contact@emoji\.tw/);
    assert.doesNotMatch(html, />[^<]*Active[^<]*</);
  }

  const css = fs.readFileSync(path.join(PUB, 'system.css'), 'utf8');
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.membership-table td::before/);

  const events = fs.readFileSync(path.join(PUB, 'events.html'), 'utf8');
  assert.ok(events.indexOf('id="ev-app"') < events.indexOf('id="ev-apply"'));
  assert.match(events, /instagram\.com\/emoji0701/);

  const m = fs.readFileSync(path.join(PUB, 'm.html'), 'utf8');
  assert.doesNotMatch(m, /accessOn:'Active'|accessOff:'Not Active|非 Active|No active (?:or|plan)|\$\{plan\}(?:進行中|利用中)/);
});

test('events page carries the venue guide in all three languages and routes both enquiry types', () => {
  const html = fs.readFileSync(path.join(PUB, 'events.html'), 'utf8');
  for (const lang of ['zh', 'en', 'ja']) {
    const block = html.match(new RegExp('<div class="ev-lang" data-lang="' + lang + '"[\\s\\S]*?\\n</div>\\n'));
    assert.ok(block, `${lang} venue block`);
    assert.match(block[0], /href="mailto:contact\+staysquare@emoji\.tw\?subject=/, `${lang} business email`);
    assert.match(block[0], /ev-facts/, `${lang} venue facts`);
    assert.match(block[0], /ev-notes/, `${lang} honest notes`);
  }
  assert.match(html, /id="venue"/);
  assert.match(html, /id="notes"/);
  assert.match(html, /getElementById\('ev-apply-link'\)\.href='https:\/\/app\.emoji\.tw\/host'/);
  assert.match(html, /id="ea-root"/);
});

test('public hours copy carries no opening wording and Japanese membership terms match the customer flow', () => {
  const opening = [
    ['access.html', '營業時間'],
    [path.join('en', 'access.html'), 'Opening hours'],
    [path.join('ja', 'access.html'), '営業時間'],
  ];
  for (const [rel, expected] of opening) {
    const html = fs.readFileSync(path.join(PUB, rel), 'utf8');
    assert.ok(html.includes(expected));
    assert.doesNotMatch(html, /試營運|開幕|grand opening|soft opening|正式オープン|プレオープン/);
  }
  const footerOpening = { zh: '在咖啡 09:00–18:00', en: 'at cafe 09:00–18:00', ja: '在咖啡 09:00–18:00' };
  for (const lang of ['zh', 'en', 'ja']) {
    const footer = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', `footer-${lang}.html`), 'utf8');
    assert.ok(footer.includes(footerOpening[lang]));
    assert.doesNotMatch(footer, /試營運|開幕|grand opening|soft opening|正式オープン|プレオープン/);
  }
  for (const rel of ['m.html']) {
    const html = fs.readFileSync(path.join(PUB, rel), 'utf8');
    assert.doesNotMatch(html, /会籍|購入元本/);
  }
});

test('三語頁面、搜尋引擎與公開摘要的在咖啡時間一致', () => {
  for (const pre of ['', 'en', 'ja']) {
    const read = file => fs.readFileSync(path.join(PUB, pre, file), 'utf8');
    const home = read('index.html');
    const graph = JSON.parse(home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
    const cafe = graph.flatMap(n => n.openingHoursSpecification || []).find(h => h.name.includes('at cafe'));
    assert.deepEqual([cafe.opens, cafe.closes], ['09:00', '17:30']);
    assert.match(home, /09:00[–〜]17:30/);
    for (const page of ['access', 'at-cafe', 'space', 'system', 'cis/index']) {
      assert.match(read(page + '.html'), /09:00–18:00/, pre + '/' + page);
    }
  }
  for (const name of ['faq', 'service', 'summary']) {
    assert.match(fs.readFileSync(path.join(PUB, 'ai', name + '.json'), 'utf8'), /09:00–18:00/);
  }
});

test('about en page structure', () => {
  const html = fs.readFileSync(path.join(PUB, 'en', 'about.html'), 'utf8');
  assert.match(html, /lang="en"/);
  assert.match(html, /id="why"/);
  assert.match(html, /id="kk"/);
  assert.match(html, /href="\/en\/space"/);
  assert.match(html, /canonical" href="https:\/\/www\.emoji\.tw\/en\/about"/);
  assert.match(html, /SITE_HEADER/);
  assert.match(html, /about\.css/);
  assert.doesNotMatch(html, /旅館|hotel|住宿|過夜/i);
});

test('resolvePublicHtml resolves about en', () => {
  assert.ok(resolvePublicHtml(PUB, '/en/about').endsWith(`en${path.sep}about.html`));
});

test('about ja page structure', () => {
  const html = fs.readFileSync(path.join(PUB, 'ja', 'about.html'), 'utf8');
  assert.match(html, /lang="ja"/);
  assert.match(html, /id="why"/);
  assert.match(html, /id="kk"/);
  assert.match(html, /href="\/ja\/space"/);
  assert.match(html, /canonical" href="https:\/\/www\.emoji\.tw\/ja\/about"/);
  assert.match(html, /SITE_HEADER/);
  assert.match(html, /about\.css/);
  assert.doesNotMatch(html, /旅館|hotel|住宿|過夜|ホテル/i);
});

test('resolvePublicHtml resolves about ja', () => {
  assert.ok(resolvePublicHtml(PUB, '/ja/about').endsWith(`ja${path.sep}about.html`));
});

test('homepages no longer ship #about section', () => {
  for (const rel of ['index.html', path.join('en', 'index.html'), path.join('ja', 'index.html')]) {
    const html = fs.readFileSync(path.join(PUB, rel), 'utf8');
    assert.doesNotMatch(html, /id="about"/);
    assert.doesNotMatch(html, /class="about"/);
  }
});

test('homepage is a village directory: hero, three brand cards linking out to each brand site, no consumption info (KK 2026-12-16)', () => {
  const site = { 'index.html': '', [path.join('en', 'index.html')]: '/en', [path.join('ja', 'index.html')]: '/ja' };
  for (const [rel, pre] of Object.entries(site)) {
    const html = fs.readFileSync(path.join(PUB, rel), 'utf8');
    assert.match(html, /<link rel="stylesheet" href="\/hub\.css">/);
    for (const id of ['top', 'brands', 'day', 'idea', 'community']) assert.match(html, new RegExp('id="' + id + '"'), rel + ' #' + id);
    assert.match(html, /class="vl-dir"/);
    assert.ok(html.includes(`href="${pre}/reserve" data-cta="home-reserve"`), rel);
    assert.ok(html.includes(`class="vl-hero__loc" href="${pre}/access"`), rel);
    assert.match(html, /class="vl-hero__image"[^>]*fetchpriority="high"/);
    assert.match(html, /id="our-partners-list"/);
    for (const id of ['cafe', 'bar', 'stay']) {
      assert.ok(html.includes(`href="#brand-${id}"`) && html.includes(`id="brand-${id}"`), rel);
    }
    assert.equal((html.match(/<article class="vl-brand reveal"/g) || []).length, 3);
    // CIS 順序：在咖啡 → 三點水 → 等等空間（約書旅併入等等空間）
    const order = ['atcafe', '3am', 'staysquare'].map(h => html.indexOf(`class="vl-brand__go" href="https://${h}.emoji.tw${pre}"`));
    assert.ok(order.every((n, i) => n > 0 && (!i || n > order[i - 1])), rel + ' brand order');
    for (const slug of ['at-cafe', '3am', 'stay-square']) assert.match(html, new RegExp(`/cis/brands/assets/${slug}/preview/logo-01\\.webp`));
    assert.match(html, /assets\/space\/atcafe-interior-2\.jpg/);   // 在咖啡改店內實拍（12/2）
    assert.doesNotMatch(html.slice(html.indexOf('id="brand-cafe"'), html.indexOf('id="brand-bar"')), /vl-brand__tag/, rel + ' 在咖啡實拍不標示意圖');
    assert.match(html, /assets\/space\/staysquare-interior\.jpg/);   // 等等空間改店內實拍（12/2）
    assert.doesNotMatch(html.slice(html.indexOf('id="brand-stay"'), html.indexOf('</article>', html.indexOf('id="brand-stay"'))), /vl-brand__tag/, rel + ' 等等空間實拍不標示意圖');
    assert.match(html, new RegExp(`href="${pre}/events"`));
    // 官網不寫任何消費方式：價格、會籍方案、低消、場地費、Offer
    assert.doesNotMatch(html, /NT\$|\/system|makesOffer|"Offer"|priceRange|會員方案|會籍|單日會|月會員|会員プラン|Membership|membership|低消|場地費|包場|貸切|buyout/, rel);
    // 子品牌色不與母品牌黃並置：黃只用在 h1 swash
    const hub = html.slice(html.indexOf('<!-- HUB:START'), html.indexOf('<!-- HUB:END'));
    assert.equal((hub.match(/class="swash"/g) || []).length, 1, rel + ' one swash in the hub block');
    assert.doesNotMatch(html, /#FFDE34/i);
  }
});

test('sitemap includes about locales', () => {
  const sm = fs.readFileSync(path.join(PUB, 'sitemap.xml'), 'utf8');
  assert.match(sm, /https:\/\/www\.emoji\.tw\/about/);
  assert.match(sm, /https:\/\/www\.emoji\.tw\/en\/about/);
  assert.match(sm, /https:\/\/www\.emoji\.tw\/ja\/about/);
});

// SEO（KK 2026-11-10）：/system 官網已不連過去（價格只放品牌站），noindex 並移出 sitemap；
// www 的 /at-cafe、/3am、/stay-square 與子品牌站重複，canonical 指向子網域、移出 www sitemap
test('sitemap 不列 /system 與重複的子品牌頁；/system noindex；www 子品牌頁 canonical 指向子網域', () => {
  const sm = fs.readFileSync(path.join(PUB, 'sitemap.xml'), 'utf8');
  assert.doesNotMatch(sm, /www\.emoji\.tw\/(?:en\/|ja\/)?(?:system|at-cafe|3am|stay-square)</);
  assert.doesNotMatch(sm, /2026-09-06/, 'lastmod 不停在 9/6');
  const host = { 'at-cafe': 'atcafe', '3am': '3am', 'stay-square': 'staysquare' };
  for (const pre of ['', 'en/', 'ja/']) {
    assert.match(fs.readFileSync(path.join(PUB, pre + 'system.html'), 'utf8'), /<meta name="robots" content="noindex,follow">/);
    for (const [page, h] of Object.entries(host)) {
      const html = fs.readFileSync(path.join(PUB, pre + page + '.html'), 'utf8');
      assert.ok(html.includes(`<link rel="canonical" href="https://${h}.emoji.tw/${pre.replace('/', '')}">`), pre + page);
    }
  }
  const robots = fs.readFileSync(path.join(PUB, 'robots.txt'), 'utf8');
  assert.match(robots, /Disallow: \/api\//);
  for (const h of ['www', 'atcafe', '3am', 'staysquare', 'restbook']) assert.match(robots, new RegExp(`Sitemap: https://${h}\\.emoji\\.tw/sitemap\\.xml`));
});

test('llms.txt：官網總覽列出四個品牌與各自 llms.txt；不再寫過時的會籍價、膠囊、淋浴', () => {
  const llms = fs.readFileSync(path.join(PUB, 'llms.txt'), 'utf8');
  for (const h of ['atcafe', '3am', 'staysquare', 'restbook']) assert.match(llms, new RegExp(`https://${h}\\.emoji\\.tw/`));
  assert.doesNotMatch(llms, /NT\$|膠囊|capsule|條件式|人臉辨識/);
  const full = fs.readFileSync(path.join(PUB, 'llms-full.txt'), 'utf8');
  for (const b of ['在咖啡 at cafe', '三點水 3AM', '等等空間 Stay Square', '約書旅 Rest Book']) assert.ok(full.includes('# ' + b), b);
  for (const slug of ['at-cafe', '3am', 'stay-square', 'rest-book']) assert.ok(fs.existsSync(path.join(PUB, 'brand-sites', 'llms', slug + '.txt')), slug);
});

test('www layout applies zine skin with a single header booking action', () => {
  const raw = `<!doctype html><html><head></head><body>${MARKER_HEADER}<main></main>${MARKER_FOOTER}</body></html>`;
  const zh = composeLayout(raw, '/about');
  assert.match(zh, /cis-zine\.css/);
  assert.match(zh, /class="cis-zine"/);
  assert.doesNotMatch(zh, /class="cis-ribbon"/);
  assert.match(zh, /href="\/reserve" class="btn"/);
  const en = composeLayout(raw, '/en/about');
  assert.match(en, /href="\/en\/reserve" class="btn"/);
  const skip = composeLayout(raw, '/3am');
  assert.doesNotMatch(skip, /cis-zine\.css/);
  assert.doesNotMatch(skip, /class="cis-ribbon"/);
});

test('language switcher lives outside the hamburger menu so phones can change language from the top bar', () => {
  for (const lang of ['zh', 'en', 'ja']) {
    const h = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', `header-${lang}.html`), 'utf8');
    const navClose = h.indexOf('</nav>');
    const langAt = h.indexOf('class="site-nav__dd site-nav__lang"');
    const toggleAt = h.indexOf('id="navToggle"');
    assert.ok(navClose > 0 && langAt > navClose, `${lang}: lang switcher must sit after </nav>, not inside navLinks`);
    assert.ok(langAt < toggleAt, `${lang}: lang switcher sits before the hamburger toggle`);
    assert.match(h, /hreflang="en" lang="en"\{\{LANG_EN_CURRENT\}\}>English</);
  }
  const css = fs.readFileSync(path.join(PUB, 'nav.css'), 'utf8');
  assert.match(css, /\.site-nav__links\{[^}]*margin-left:auto/);
  const mobile = css.slice(css.indexOf('@media(max-width:1000px){'));
  assert.match(mobile, /\.site-nav__lang\{display:inline-flex;width:auto/);
  assert.match(mobile, /\.site-nav__lang-label\{display:inline/);
  assert.match(mobile, /\.site-nav__lang \.site-nav__menu\{position:absolute/);
  const html = composeLayout(`<!doctype html><body>${MARKER_HEADER}<main></main>${MARKER_FOOTER}</body>`, '/en/reserve');
  assert.match(html, /<\/nav>\s*<div class="site-nav__dd site-nav__lang">/);
  assert.match(html, /href="\/reserve" hreflang="zh-Hant"/);
  assert.match(html, /href="\/ja\/reserve" hreflang="ja"/);
});
