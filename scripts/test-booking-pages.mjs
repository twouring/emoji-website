// 各品牌預約頁 /book（KK 12/8）：四個子品牌各有一頁、同一個版型；每種預約都能被廣告與行銷追蹤。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ba = require('../lib/booking-attribution.js');
const mp = require('../lib/meta-pixel.js');
const { HIRE_ZONES, STAY_ZONES } = require('../lib/venue-fees.js');

const SITES = { 'at-cafe': 'atcafe.emoji.tw', '3am': '3am.emoji.tw', 'stay-square': 'staysquare.emoji.tw', 'rest-book': 'restbook.emoji.tw' };
const LANGS = { zh: '', en: 'en/', ja: 'ja/' };
const read = f => fs.readFileSync(f, 'utf8');
const server = read('server.js');
const gen = read('tools/build-brand-sites.py');

for (const [slug, host] of Object.entries(SITES)) {
  for (const [lang, dir] of Object.entries(LANGS)) {
    test(`${slug}/${lang}：預約頁同一版型、canonical、Pixel、追蹤腳本`, () => {
      const html = read(`public/brand-sites/${dir}${slug}-book.html`);
      const url = `https://${host}/${lang === 'zh' ? '' : lang + '/'}book`;
      assert.ok(html.includes(`<link rel="canonical" href="${url}">`), 'canonical');
      for (const l of Object.keys(LANGS)) assert.ok(html.includes(`href="https://${host}/${l === 'zh' ? '' : l + '/'}book"`), 'hreflang／語言切換 ' + l);
      assert.ok(html.includes('<script async src="/pixel.js"></script>'), 'Meta Pixel');
      assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, '只有一個 h1');
      if (slug === 'stay-square') {
        // 等等空間 /book 用 CIS 版型（tools/stay_book_cis.py，母版 stay-square-cis.html／stay-square-venue-cis.html），不再用舊 bs 版型
        assert.ok(html.includes('<body class="ss ss-bookpage">'), 'CIS 版型 class');
        assert.ok(html.includes('/brand-sites/stay-square-cis.css') && html.includes('/brand-sites/stay-square-cis-book.css'), 'CIS 樣式');
        assert.ok(!html.includes('/brand-sites/stay-square.css') && !html.includes('/brand-sites/booking.css') && !html.includes('class="bs '), '不混用舊版型');
        assert.ok(html.includes('id="plan"') && html.includes('id="venue"'), '方案與包場兩個分區');
        assert.doesNotMatch(html, /免場地費|and the venue fee is waived|会場費無料/, '餐飲只折抵 1 個時段，不寫免場地費');
      } else {
        assert.ok(html.includes(`class="bs bs--${slug} bk-page"`), '共用版型 class');
        assert.ok(html.includes('/brand-sites/booking.css'), '共用樣式');
        assert.equal((html.match(/class="bk-opt"/g) || []).length, 2, '兩張預約項目卡');
        assert.equal((html.match(/class="bk-sec"/g) || []).length, 2, '兩個預約分區');
        assert.ok(!/FFDE34/i.test(html), '不用母品牌黃');
        assert.ok(!/style="/.test(html), '沒有行內樣式');
      }
      for (const h of Object.values(SITES).filter(h => h !== host)) assert.ok(!html.includes(h), '不連其他子品牌 ' + h);
      if (slug === 'at-cafe' || slug === '3am') {
        assert.ok(html.includes(`id="reserveForm" data-venue="${slug === 'at-cafe' ? 'CAFE' : 'BAR'}"`), '訂位鎖定本店');
        assert.ok(html.includes('/reserve.js') && html.includes('/menu-lib.js'), '沿用官網訂位腳本');
      }
      if (slug !== 'stay-square') {
        const zone = { 'at-cafe': 'CAFE', '3am': 'BAR', 'rest-book': 'LOUNGE' }[slug], z = HIRE_ZONES[zone];
        assert.ok(html.includes(`value="${zone}" data-fee="${z.fee}" data-max="${z.max}" data-hours="${z.hours || 2}"`), '包場價格與後端一致');
        assert.ok(html.includes('id="sq-book-form"') && html.includes('/brand-sites/stay-square-shop.js'), '包場表單');
      }
      if (slug === 'rest-book') {
        assert.equal((html.match(/data-rb-item="m_rest_space_/g) || []).length, 6, '入場／靜讀室六個方案');
        assert.ok(html.indexOf('/sso-client.js') < html.indexOf('/brand-sites/rest-book-shop.js'), 'SSO 腳本先載');
        assert.doesNotMatch(html.replace(/<script[\s\S]*?<\/script>/g, ''), /住宿|過夜|休憩|會員|会員|member/i, '約書旅法遵與不提會員');
      }
      if (slug === 'stay-square') {
        for (const p of ['day_4h', 'day_12h', 'resident']) assert.ok(html.includes(`data-plan="${p}"`), '方案 ' + p);
        assert.ok(html.includes(`${lang === 'zh' ? '' : '/' + lang}/venue#book`), '包場導到 /venue 分步表單');
      }
    });
  }
}

test('在咖啡首頁僅提供訂位與包場入口，付款表單只保留在 /book', () => {
  for (const [lang, dir] of Object.entries(LANGS)) {
    const home = read(`public/brand-sites/${dir}at-cafe.html`);
    const base = `https://atcafe.emoji.tw/${lang === 'zh' ? '' : lang + '/'}`;
    assert.doesNotMatch(home, /id="sq-book-form"/, `${lang} 首頁不嵌入包場付款表單`);
    assert.ok(home.includes(`${base}book#table`) && home.includes(`${base}book#hire`), `${lang} 訂位與包場入口`);
  }
});

test('在咖啡鎖定訂位頁以台北曆日標示今天，不套用跨午夜營業日倒退', () => {
  const reserve = read('public/reserve.js');
  assert.match(reserve, /form\.getAttribute\('data-venue'\)==='CAFE'\|\|cal\.minutes>=180/, 'CAFE 使用曆日基準');
  assert.match(reserve, /跨午夜營業日僅保留給未鎖定的共用訂位頁/, '保留三點水凌晨營業日邏輯');
});

test('品牌首頁與 CIS 頁都連到本站預約頁、載入 Pixel', () => {
  for (const dir of Object.values(LANGS)) {
    for (const slug of ['at-cafe', '3am', 'rest-book']) assert.match(read(`public/brand-sites/${dir}${slug}.html`), new RegExp(`https://${SITES[slug].replace(/\./g, '\\.')}/(?:(?:en|ja)/)?book`), slug);
    for (const f of ['stay-square-cis.html', 'stay-square-venue-cis.html']) {
      const html = read(`public/brand-sites/${dir}${f}`);
      assert.ok(html.includes('/pixel.js'), f + ' Pixel');
      assert.match(html, /href="(?:\/en|\/ja)?\/book"/, f + ' 預約頁連結');
    }
  }
});

// Search Console 11/26「重複網頁、Google 選的標準網頁不同」：等等空間 en／ja 首頁與包場頁 canonical、og:url 要自我參照，與 sitemap loc 一致
test('等等空間首頁與 /venue 三語 canonical、og:url 自我參照', () => {
  for (const [lang, dir] of Object.entries(LANGS)) {
    const pre = lang === 'zh' ? '' : '/' + lang;
    for (const [f, url] of [['stay-square-cis.html', `https://staysquare.emoji.tw${pre || '/'}`], ['stay-square-venue-cis.html', `https://staysquare.emoji.tw${pre}/venue`]]) {
      const html = read(`public/brand-sites/${dir}${f}`);
      assert.ok(html.includes(`<link rel="canonical" href="${url}">`), `${lang}/${f} canonical`);
      assert.ok(html.includes(`<meta property="og:url" content="${url}">`), `${lang}/${f} og:url`);
      assert.equal((html.match(/rel="canonical"/g) || []).length, 1, `${lang}/${f} 只有一個 canonical`);
    }
  }
});

test('約書旅入場價格與首頁價目一致', () => {
  for (const [k, p] of [['entry_1_hour', 150], ['entry_4_hours', 450], ['entry_8_hours', 720], ['quiet_room_1_hour', 250], ['quiet_room_4_hours', 750], ['quiet_room_8_hours', 1200]]) {
    assert.match(read('public/brand-sites/rest-book-book.html'), new RegExp(`data-rb-item="m_rest_space_(?:lounge_)?${k}" data-price="${p}"`), k);
    assert.ok(read('public/brand-sites/rest-book.html').includes(`NT$${p.toLocaleString('en-US')}`), k + ' 首頁價目');
  }
});

test('server：/book 依 host 分流、語系、sitemap；歸因寫入四種預約', () => {
  assert.match(server, /const bookM = \/\^\(\?:\\\/\(en\|ja\|ko\)\)\?\\\/book\\\/\?\$\/\.exec\(req\.path\)/);
  assert.match(server, /bookM\[1\] === 'ko' && slug !== 'at-cafe'/);
  assert.match(server, /slug \+ '-book\.html'/);
  assert.match(server, /const subs = \['', 'book'\]/);
  assert.match(server, /cis\\\/\?\|book\\\/\?/);
  for (const kind of ['table', 'hire', 'plan', 'lounge', 'event']) assert.match(server, new RegExp(`trackBooking\\(req, \\{ kind: '${kind}'`), kind);
  for (const kind of ['hire', 'plan', 'lounge', 'event']) assert.match(server, new RegExp(`trackPaid\\('${kind}'`), kind + ' 付款完成');
  assert.match(server, /bookings: bookingAttr\.summarize\(booked\)/, '歸因 API 回四品牌預約');
  assert.match(server, /name: 'Lead', eventId/, '包場送 Lead');
  assert.match(server, /name: 'Purchase', eventId: `\$\{kind\}-paid-\$\{refId\}`/, '付款完成送 Purchase（event_id 固定可去重）');
  assert.match(gen, /BOOK_SUB = 'book'/);
});

test('booking-attribution：來源解析、品牌對應、彙總只回數字', () => {
  assert.deepEqual(ba.splitSrc('meta|paid|3am_xmas'), { source: 'meta', medium: 'paid', campaign: '3am_xmas' });
  assert.deepEqual(ba.splitSrc(''), { source: 'direct', medium: '', campaign: '' });
  assert.equal(ba.hireBrand('CAFE', STAY_ZONES), 'CAFE');
  assert.equal(ba.hireBrand('LOUNGE', STAY_ZONES), 'REST');
  assert.equal(ba.hireBrand('AB', STAY_ZONES), 'STAY');
  assert.equal(ba.hireBrand(null, STAY_ZONES), 'EMOJI');
  const a = ba.fromRequest({ ip: '1.2.3.4', headers: { cookie: '_fbp=fb.1.1.2; _fbc=fb.1.x', referer: 'https://3am.emoji.tw/book', 'user-agent': 'UA' } }, 'ig|social|');
  assert.equal(a.fbp, 'fb.1.1.2'); assert.equal(a.fbc, 'fb.1.x'); assert.equal(a.source, 'ig'); assert.equal(a.landing, 'https://3am.emoji.tw/book');
  const s = ba.summarize([
    { kind: 'hire', brand: 'BAR', source: 'meta', medium: 'paid', campaign: 'x', value_twd: 30000, paid_at: new Date() },
    { kind: 'hire', brand: 'BAR', source: 'meta', medium: 'paid', campaign: 'x', value_twd: 30000, paid_at: null },
    { kind: 'plan', brand: 'STAY', source: 'direct', medium: '', campaign: '', value_twd: 200, paid_at: new Date() },
  ]);
  assert.deepEqual(s[0], { kind: 'hire', brand: 'BAR', source: 'meta', medium: 'paid', campaign: 'x', bookings: 2, paid: 1, value_twd: 30000 });
  assert.equal(s.length, 2);
});

test('booking-attribution：同一筆只記一次；付款只回第一次並清掉 IP／UA', async () => {
  const rows = new Map(), calls = [];
  const q = async (sql, args) => {
    calls.push(sql);
    if (/^INSERT INTO booking_attribution/.test(sql)) { const k = args[1] + '|' + args[3]; if (rows.has(k)) return { rows: [] }; rows.set(k, { id: args[0], kind: args[1], brand: args[2], ref_id: args[3], value_twd: args[8], ip: args[11], ua: args[12], paid_at: null }); return { rows: [{ id: args[0] }] }; }
    if (/^UPDATE booking_attribution SET paid_at/.test(sql)) { const r = rows.get(args[0] + '|' + args[1]); if (!r || r.paid_at) return { rows: [] }; r.paid_at = new Date(); if (args[2] != null) r.value_twd = args[2]; return { rows: [{ ...r }] }; }
    if (/SET ip=NULL/.test(sql)) { for (const r of rows.values()) if (r.id === args[0]) { r.ip = null; r.ua = null; } return { rows: [] }; }
    return { rows: [] };
  };
  let n = 0; const uid = () => 'ba_' + (++n);
  const req = { ip: '1.2.3.4', headers: { 'user-agent': 'UA' } };
  assert.ok(await ba.record(q, { kind: 'plan', brand: 'STAY', refId: 'cs_1', value: 200, req, src: 'meta|paid|c1', uid }));
  assert.equal(await ba.record(q, { kind: 'plan', brand: 'STAY', refId: 'cs_1', value: 200, req, src: '', uid }), null, '重複不記');
  assert.equal(await ba.record(q, { kind: 'bogus', brand: 'STAY', refId: 'x', req, uid }), null, '未知類型不記');
  const paid = await ba.markPaid(q, { kind: 'plan', refId: 'cs_1', value: 200 });
  assert.equal(paid.ip, '1.2.3.4', '第一次付款回傳 IP 給 CAPI');
  assert.equal(rows.get('plan|cs_1').ip, null, '送完即清除 IP');
  assert.equal(await ba.markPaid(q, { kind: 'plan', refId: 'cs_1', value: 200 }), null, '重複付款通知不重送');
  const bad = await ba.record(async () => { throw new Error('db down'); }, { kind: 'plan', brand: 'STAY', refId: 'cs_2', req, uid });
  assert.equal(bad, null, '資料庫失敗不擋預約');
});

test('/pixel.js：Pixel 關閉時仍提供 EmojiTrack（前端事件 id 不中斷）', () => {
  for (const id of ['', '1643272883590523']) {
    const js = mp.pixelScript(id);
    assert.match(js, /window\.EmojiTrack=\{id:/);
    for (const ev of ['Lead', 'Schedule', 'InitiateCheckout']) assert.ok(js.includes(`'${ev}'`), ev);
  }
  const shop = read('public/brand-sites/stay-square-shop.js');
  assert.match(shop, /event_id: evId/, '包場送出帶 event_id');
  assert.match(shop, /EmojiTrack\.lead\(/);
  assert.match(shop, /EmojiTrack\.checkout\(\{ brand: 'STAY', kind: 'plan'/);
  assert.match(read('public/brand-sites/rest-book-shop.js'), /EmojiTrack\.checkout\(\{ brand: 'REST', kind: 'lounge'/);
  assert.match(read('public/reserve.js'), /EmojiTrack\.schedule\(/);
  assert.match(read('public/m.html'), /<script async src="\/pixel.js"><\/script>/, 'App 載 Pixel');
  assert.match(read('public/m-event.js'), /EmojiTrack\.checkout\(\{brand:'EMOJI',kind:'event'/, '活動購票送 InitiateCheckout');
});
