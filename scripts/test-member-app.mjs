// 會員功能全部在會員 App（app.emoji.tw／public/m.html）；官網不再有 /member 會員頁
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname || path.dirname(new URL(import.meta.url).pathname), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const m = read('public/m.html'), server = read('server.js');

async function boot(t, env = {}) {
  const run = async () => ({ rows: [], rowCount: 0 });
  const localRequire = name => {
    if (name === 'pg') return { Pool: class { query = run; async connect() { return { query: run, release() {} }; } } };
    if (name === 'stripe') return class { constructor() { return {}; } };
    return createRequire(path.join(root, 'server.js'))(name);
  };
  const module = { exports: {} };
  const context = vm.createContext({ require: localRequire, module, __dirname: root,
    process: { env: { NODE_ENV: 'test', APP_SECRET: 'local-test-secret-not-used-in-production', DATABASE_URL: 'unused', STRIPE_SECRET_KEY: 'stub', STRIPE_WEBHOOK_SECRET: 'stub',
      GOOGLE_CLIENT_ID: 'stub', PUBLIC_ORIGIN: 'https://www.emoji.tw', ACCESS_QR_SECRET: 'x', ACCESS_DOOR_SECRET: 'x', ...env } },
    Buffer, URL, URLSearchParams, AbortSignal, Date, setTimeout,
    fetch: () => { throw new Error('External network forbidden in test'); },
    console: { log() {}, warn() {}, error() {} },
  });
  new vm.Script(server + '\ndbReady = true;').runInContext(context);
  const http = module.exports.app.listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(() => new Promise(resolve => { http.close(resolve); http.closeAllConnections(); }));
  const base = `http://127.0.0.1:${http.address().port}`;
  return (url, headers = {}) => new Promise((resolve, reject) => {
    const req = httpRequest(base + url, { headers }, res => { let body = ''; res.setEncoding('utf8'); res.on('data', c => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, body, headers: { get: k => res.headers[k.toLowerCase()] ?? null } })); });
    req.on('error', reject); req.end();
  });
}

test('官網會員頁已刪除；/member 三語（含舊 .html）302 到會員 App 並保留查詢字串', async t => {
  for (const f of ['public/member.html', 'public/en/member.html', 'public/ja/member.html', 'lib/member-ui.js']) assert.equal(fs.existsSync(path.join(root, f)), false, f);
  const get = await boot(t);
  for (const url of ['/member', '/member.html', '/login', '/signin']) {
    const res = await get(url, { host: 'www.emoji.tw' });
    assert.equal(res.status, 302, url); assert.equal(res.headers.get('location'), 'https://app.emoji.tw/', url); assert.equal(res.headers.get('x-robots-tag'), 'noindex', url);
  }
  for (const [url, lang] of [['/en/member', 'en'], ['/ja/member', 'ja'], ['/en/member.html', 'en'], ['/en/login', 'en'], ['/ja/login', 'ja']]) {
    const res = await get(url, { host: 'www.emoji.tw' });
    assert.equal(res.status, 302, url); assert.equal(res.headers.get('location'), 'https://app.emoji.tw/?lang=' + lang, url);
  }
  const paid = await get('/member?plan_paid=1&s=cs_x', { host: 'www.emoji.tw' });
  assert.equal(paid.headers.get('location'), 'https://app.emoji.tw/?plan_paid=1&s=cs_x', 'Stripe 舊導回連結仍能到 App 驗證付款');
});

test('登入預設導回會員 App；App 網域在導回白名單；Stripe 會籍付款成功／取消都回 App', () => {
  assert.match(server, /const APP_BASE = \(process\.env\.APP_ORIGIN \|\| 'https:\/\/app\.emoji\.tw'\)/);
  assert.match(server, /const DEFAULT_MEMBER_URL = \(process\.env\.MEMBER_URL \|\| APP_BASE \+ '\/'\)/);
  assert.match(server, /SITE_BASE, ADMIN_BASE, APP_BASE,[\s\S]{0,200}ORDER_HOSTS\)\.map\(h => 'https:\/\/' \+ h\),[\s\S]{0,200}SSO_BASE, \.\.\.Object\.keys\(BRAND_HOSTS\)\.map\(h => 'https:\/\/' \+ h\),[\s\S]{0,200}KTV_HOSTS[\s\S]{0,200}\]\)\]/);   // KTV（KK 11/6）也在導回白名單
  // 等等空間站（staysquare.emoji.tw）結帳帶 return_host 時回該站，其餘回 App
  // 付款成功一律跳到言文字 App（KK 11/17）；取消才回原站
  assert.match(server, /success_url: appPaidUrl\(req\.body, 'plan_paid=1&s=\{CHECKOUT_SESSION_ID\}'\)/);
  assert.match(server, /success_url: appPaidUrl\(req\.body, 'lounge_paid=1&s=\{CHECKOUT_SESSION_ID\}'\)/);
  assert.match(server, /success_url: appPaidUrl\(req\.body, 'deposit_paid=\{CHECKOUT_SESSION_ID\}'\)/);
  assert.doesNotMatch(server, /success_url: [^\n]*brandReturnBase/, '付款成功不再回子品牌站');
  assert.match(server, /function appPaidUrl\(body, query\) \{\n  return `\$\{APP_BASE\}\/\?\$\{query\}/);
  assert.match(m, /async function fulfillDepositIfNeeded\(\)/); assert.match(m, /await fulfillDepositIfNeeded\(\);/);
  assert.match(m, /\/api\/event-applications\/deposit\/verify/);
  assert.match(server, /cancel_url: `\$\{brandReturnBase\(req\.body\) \|\| APP_BASE \+ '\/'\}\?plan_canceled=1`/);
  assert.doesNotMatch(server, /\$\{SITE_BASE\}\/member|memberBase|lang === 'en' \? '\/en\/member'/);
  assert.match(server, /app\.get\(\['\/member', '\/member\.html', '\/en\/member', '\/en\/member\.html', '\/ja\/member', '\/ja\/member\.html', '\/login'/, '舊網址 302 轉址路由');
  // 通知信也改指 App
  assert.doesNotMatch(server, /會員專區：\$\{SITE_BASE\}/);
  assert.match(server, /會員 App：\$\{APP_BASE\}\//);
});

test('/api/state 會員資料依 ?lang= 回活動語系', () => {
  assert.match(server, /const lang = \['en', 'ja'\]\.includes\(String\(req\.query\.lang \|\| ''\)\) \? String\(req\.query\.lang\) : 'zh';/);
  assert.match(server, /events:events\.map\(e=>publicEventCopy\(localizeEvent\(e,lang\)\)\)/);
  assert.match(m, /get\('\/api\/state\?view=member&lang='\+LANG\)/);
});

test('App 含官網會員頁搬過來的全部功能：會籍狀態與購買、會員卡 QR（進出共用）、活動與會員動態、資料編輯、LINE 綁定、三語', () => {
  for (const tab of ['home', 'plan', 'events', 'me']) assert.match(m, new RegExp(`data-tab="${tab}"`), tab);
  assert.doesNotMatch(m, /\/api\/me\/access-qr/, '不再有獨立進出 QR'); assert.match(m, /\/api\/me\/card/); assert.match(m, /\/api\/me\/yan/); assert.match(m, /\/api\/me\/rewards/);
  assert.match(m, /\/api\/me\/plans\/checkout/); assert.match(m, /\/api\/me\/plans\/verify/); assert.match(m, /plan_paid/); assert.match(m, /plan_canceled/);
  assert.match(m, /\/api\/me\/profile/); assert.match(m, /\/api\/me\/line-link/); assert.doesNotMatch(m, /\/api\/passkey/, 'Passkey 已移除');
  assert.match(m, /data\.updates/); assert.match(m, /commitments/); assert.match(m, /cert_no/);
  assert.match(m, /fetch\('\/api\/brand-catalog\?lang='\+LANG/);
  assert.match(m, /catalog\.stay\.groups\.map/);
  assert.doesNotMatch(m, /PLAN_PRICES|SALE_PLANS|opening_unlimited:|founding_resident_month:/);
  assert.doesNotMatch(m, /promoOpen|data-plan="year_promo"/, '開幕優惠已下架（KK 11/19）');
  for (const lang of ['zh', 'en', 'ja']) assert.match(m, new RegExp(`\\n\\s+${lang}:\\{locale:'`), lang + ' i18n');
  assert.match(m, /\/api\/auth\/email\/start/, 'Email 登入直接在 App 內寄連結');
  // 活動詳情連回官網並帶 token，不用再登入
  // 規格 v2 §4.1：活動詳情與報名在 App 內部路由 /e/<slug>，不再帶 token 跳官網
  assert.match(m, /const eventUrl=e=>'\/e\/'\+encodeURIComponent\(e\.slug\|\|e\.id\)/);
  assert.doesNotMatch(m, /'#token='\+encodeURIComponent\(token\(\)/);
  // 不再連回已刪除的官網會員頁
  assert.doesNotMatch(m, /\/member\b/);
  // 使用者資料一律 esc()
  assert.match(m, /esc\(me\.name/); assert.match(m, /esc\(e\.title\)/); assert.match(m, /esc\(u\.title\)/);
  assert.match(read('public/m-sw.js'), /VERSION = 'm-v(9|\d{2,})'/);
});

test('官網不再有會員入口：導覽／頁尾／消費方式／首頁連到 App，nav.js 不讀 token', () => {
  for (const f of ['public/index.html', 'public/en/index.html', 'public/ja/index.html', 'public/system.html', 'public/en/system.html', 'public/ja/system.html', 'public/nav.js', 'lib/layout.js',
    'views/partials/header-zh.html', 'views/partials/header-en.html', 'views/partials/header-ja.html', 'views/partials/footer-zh.html', 'views/partials/footer-en.html', 'views/partials/footer-ja.html']) {
    assert.doesNotMatch(read(f), /href="(?:\/en|\/ja)?\/member"|NAV_MEMBER_CURRENT|data-label-authed|會員專區|Member area|会員エリア/, f);
  }
  assert.doesNotMatch(read('public/nav.js'), /tth_token|\/api\/state/);
  for (const f of ['public/system.html', 'views/partials/header-zh.html', 'views/partials/footer-zh.html']) assert.match(read(f), /https:\/\/app\.emoji\.tw\//, f);
  const login = read('public/event-login.html');
  assert.match(login, /const APP='https:\/\/app\.emoji\.tw\/'/); assert.doesNotMatch(login, /location\.origin\+'\/member'/);
});

test('會員卡 QR 回前景或快過期就重抓（KK 11/17：鎖屏回來掃到過期 QR 變無效）', () => {
  const src = fs.readFileSync(new URL('../public/m.html', import.meta.url), 'utf8');
  assert.match(src, /qrExp=Number\(d\.exp\)/);
  assert.match(src, /visibilitychange',\(\)=>\{if\(!document\.hidden\)qrStale\(\);\}/);
  assert.match(src, /qrExp-10\)qrStale\(\)/);
  assert.match(src, /qrMode='ticket';showOv\(\)/);
});

test('會員卡和官網共用中英日三語原文、售價、區域及實景，約書旅轉往等等空間', async t => {
  const get = await boot(t);
  const { PLAN_PRICE_TWD } = require('../lib/plans');
  const { ASSIGNED_PEAK_TWD } = require('../lib/assigned');
  const appHost = { host: 'app.emoji.tw' };
  const entryUrl = read('public/m.html').match(/src="(\/brand-sites\/stay-entry\.js\?v=[^"]+)"/)?.[1];
  assert.ok(entryUrl && read('public/m-sw.js').includes("'" + entryUrl + "'"));
  const script = await get(entryUrl, appHost);
  assert.equal(script.status, 200);
  const window = {};
  vm.runInNewContext(script.body, { window });
  const { hourly, issuedHourly, labels } = window.StayEntry;
  assert.deepEqual([...hourly], require('../lib/stay-pass').plans);
  assert.ok(issuedHourly.includes('assigned_14h') && !hourly.includes('assigned_14h'));
  for (const lang of ['zh', 'en', 'ja']) {
    assert.match(labels[lang].assigned_14h, /14/);
    const page = lang === 'zh' ? '/' : '/' + lang;
    const response = await get('/api/brand-catalog?lang=' + lang, appHost);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const catalog = JSON.parse(response.body);
    const redirect = await get(page, {host:'restbook.emoji.tw','accept-language':'zh-TW'});
    assert.equal(redirect.headers.get('location'), catalog.stay.site);
    for (const key of ['cafe', 'bar', 'stay']) {
      const b = catalog[key];
      const { hostname: host, pathname } = new URL(b.site);
      assert.equal(pathname, page);
      const site = await get(page, { host, 'accept-language':'zh-TW' });
      assert.equal(site.status, 200, host);
      const html = site.body;
      for (const field of [b.name, ...b.hours.split('\n'), ...b.address.split('\n')]) {
        assert.ok(html.includes(field), lang + ' ' + host + ' ' + field);
      }
      if (key !== 'stay') {
        assert.ok(b.hours.includes(b.opens) && b.hours.includes(b.closes));
        for (const {label, value} of [b.last, ...b.policy]) {
          assert.ok(html.includes('<dt>' + label + '</dt><dd>' + value + '</dd>'));
        }
        continue;
      }
      const ids = b.groups.flatMap(g => g.plans.map(p => p.id));
      assert.deepEqual(ids.filter(id => /^assigned_\d+h$/.test(id)), [...hourly]);
      assert.deepEqual(ids, [...html.matchAll(/data-plan="([^"]+)"/g)].map(m => m[1]));
      assert.deepEqual(b.areas.map(a => a.floor), [3, 2]);
      for (const area of b.areas) {
        assert.ok(html.includes(area.name) && html.includes(area.intro));
        for (const row of area.facts) assert.ok(html.includes(row.value), row.value);
      }
      for (const g of b.groups) {
        assert.ok(html.includes(g.title));
        for (const note of g.notes) assert.ok(html.includes(note), note);
        for (const { id, price, peak, label, action } of g.plans) {
          assert.ok(window.StayEntry.labels[lang][id], id);
          assert.equal(price, PLAN_PRICE_TWD[id]);
          assert.ok(action.includes('NT$' + price.toLocaleString('en-US')));
          assert.ok(html.includes('data-plan="' + id + '" data-price="' + price + '"'));
          if (ASSIGNED_PEAK_TWD[id]) {
            assert.ok(html.includes(label), id + ' rate label');
            assert.equal(peak, ASSIGNED_PEAK_TWD[id]);
            assert.ok(label.includes('NT$' + peak.toLocaleString('en-US')));
          }
        }
      }
      const book = await get((lang === 'zh' ? '' : '/' + lang) + '/book', {host, 'accept-language':'zh-TW'});
      for (const body of [html, book.body]) {
        assert.ok(body.includes('src="' + entryUrl + '"'));
        for (const file of ['stay-square-shop.js','stay-square-cis.css']) {
          assert.ok(body.includes('/brand-sites/' + file + '?' + entryUrl.split('?')[1] + '"'));
        }
        assert.ok(body.indexOf('/brand-sites/stay-entry.js') < body.indexOf('/brand-sites/stay-square-shop.js'));
        assert.ok(body.includes('data-plan="day_4h" data-price="' + PLAN_PRICE_TWD.day_4h + '"'));
      }
    }
    for (const [key,venue] of [['cafe','CAFE'],['bar','BAR']]) {
      const menu = await get('/api/brand-menu?venue=' + venue + '&lang=' + lang, appHost);
      assert.equal(menu.status, 200);
      const site = await get(page, {host:new URL(catalog[key].site).hostname, 'accept-language':'zh-TW'});
      assert.ok(site.body.includes(JSON.parse(menu.body).html));
    }
  }
  assert.equal((await get('/api/brand-menu?venue=POS',appHost)).status, 400);
});

test('同一個行程跨台北午夜時，會員卡和官網同步停止販售，仍保留歷史票種名稱', () => {
  const { catalog, homeFile } = require('../lib/brand-catalog');
  const { renderSpace } = require('../lib/public-render');
  const { SALE_PLANS, planIsForSale } = require('../lib/plans');
  const times = ['2026-12-31T15:59:59Z','2026-12-31T16:00:00Z','2027-01-31T15:59:59Z','2027-01-31T16:00:00Z'];
  for (const lang of ['zh','en','ja']) {
    const template = fs.readFileSync(homeFile('stay-square',lang),'utf8');
    for (const time of times) {
      const now = new Date(time);
      const html = renderSpace(template, {}, lang, 'stay-square', now);
      const ids = catalog(lang, now).stay.groups.flatMap(g => g.plans.map(p => p.id));
      assert.deepEqual(ids, [...html.matchAll(/data-plan="([^"]+)"/g)].map(m=>m[1]));
      assert.deepEqual(ids.slice().sort(), SALE_PLANS.filter(id=>planIsForSale(id,now)).sort());
    }
  }
});

test('會員卡營業狀態採官網區間，支援中間休息、跨日、臨時包場及來源異動', () => {
  const catalog = structuredClone(require('../lib/brand-catalog').catalog('zh'));
  const data = {notices:[]};
  const sandbox = {catalog,data,Date:class extends Date {static now(){return Date.parse('2027-01-02T17:10:00+08:00');}}};
  vm.runInNewContext(m.slice(m.indexOf('  function during('), m.indexOf('  function updateStatus(')) +
    '\nthis.venue=venueOfTime;this.late=isLateBar;this.open=brandOpen;', sandbox);
  for (const [time,venue] of Object.entries({'08:59':'','09:00':'CAFE','17:29':'CAFE','17:30':'','17:59':'','18:00':'BAR','23:59':'BAR','00:00':'BAR','02:59':'BAR','03:00':''})) {
    assert.equal(sandbox.venue(time),venue,time);
  }
  assert.ok(sandbox.late('02:59'));
  const cafe = {k:'cafe',v:'CAFE'};
  assert.equal(sandbox.open(cafe),true);
  const notice = {venue:'CAFE',level:'partial',date:'2027-01-02',start:'17:00',ends_at:'2027-01-02T18:00:00+08:00'};
  data.notices.push(notice);
  assert.equal(sandbox.open(cafe),true);
  notice.level='closed';
  assert.equal(sandbox.open(cafe),false);
  data.notices.length=0;
  catalog.cafe.closes='17:05';
  assert.equal(sandbox.open(cafe),false);
});
