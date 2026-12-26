// 訂位只開放在咖啡、三點水；四個品牌站都能線上付費包場（KK 2026-11-17）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { HIRE_ZONES, quoteZoneFee, restBookHireError } = require('../lib/venue-fees.js');
const { normalizeEventApplication, applicationDeposit, applicationVenueText, venuesOfLocation } = require('../lib/event-applications.js');

const base = { community_name: 'x', contact_name: 'K', contact_email: 'k@x.tw', title: 't', description: 'd', attendees: '8', kind: 'business', visibility: 'private', consent: true };
const app = o => normalizeEventApplication({ ...base, ...o });

test('包場區域：約書旅交誼廳 2F 每時段 3 小時 NT$5,000（KK 11/24）、在咖啡／三點水 1F NT$30,000，等等空間分區每時段 3 小時（Sam 12/21）', () => {
  assert.deepEqual([HIRE_ZONES.LOUNGE.venue, HIRE_ZONES.LOUNGE.fee, HIRE_ZONES.LOUNGE.max, HIRE_ZONES.LOUNGE.hours], ['2F', 5000, 10, 3]);
  assert.deepEqual([quoteZoneFee({ zone: 'LOUNGE', slots: 2 }).fee_twd, quoteZoneFee({ zone: 'LOUNGE', slots: 2 }).slot_hours, quoteZoneFee({ zone: 'A', slots: 1 }).slot_hours], [10000, 3, 3]);
  for (const z of ['CAFE', 'BAR']) assert.deepEqual([HIRE_ZONES[z].venue, HIRE_ZONES[z].fee, HIRE_ZONES[z].max], ['1F', 30000, 50]);
  assert.equal(HIRE_ZONES.A.venue, '3F');
  assert.equal(quoteZoneFee({ zone: 'CAFE', slots: 2 }).fee_twd, 60000);
  assert.match(quoteZoneFee({ zone: 'LOUNGE', slots: 1, attendees: 11 }).error, /約書旅交誼廳至多 10 人/);
});

test('申請：zone 決定空間與場地費；venue 不一致擋下', () => {
  const lounge = app({ zone: 'LOUNGE', starts_at: '2099-06-20T14:00', ends_at: '2099-06-20T17:00' }).value; // 週六，一個 3 小時時段
  assert.equal(lounge.venue, '2F'); assert.equal(applicationDeposit(lounge), 5000);
  assert.equal(applicationDeposit(app({ zone: 'LOUNGE', starts_at: '2099-06-20T14:00', ends_at: '2099-06-20T20:00' }).value), 10000, '兩個時段 6 小時');
  assert.match(app({ zone: 'LOUNGE', starts_at: '2099-06-20T14:00', ends_at: '2099-06-20T16:00' }).error, /3 小時為一個時段/, '交誼廳不收 2 小時');
  assert.ok(app({ zone: 'A', venue: '3F', starts_at: '2099-06-20T14:00', ends_at: '2099-06-20T17:00' }).value, '等等空間 3 小時'); assert.match(app({ zone: 'A', venue: '3F', starts_at: '2099-06-20T14:00', ends_at: '2099-06-20T16:00' }).error, /3 小時為一個時段/, '等等空間不收 2 小時'); assert.equal(applicationVenueText(lounge), '約書旅交誼廳');
  const cafe = app({ zone: 'CAFE', attendees: '40', starts_at: '2099-06-22T09:00', ends_at: '2099-06-22T13:00' }).value;
  assert.equal(cafe.venue, '1F'); assert.equal(applicationDeposit(cafe), 60000);
  assert.deepEqual(venuesOfLocation(applicationVenueText(cafe)), ['1F'], '活動地點要能推回 1F（檔期衝突）');
  assert.deepEqual(venuesOfLocation(applicationVenueText(app({ zone: 'BAR', starts_at: '2099-06-22T19:00', ends_at: '2099-06-22T21:00' }).value)), ['1F']);
  assert.ok(app({ zone: 'BAR', venue: '3F', starts_at: '2099-06-22T19:00', ends_at: '2099-06-22T21:00' }).error);
  assert.match(app({ zone: 'BAR', attendees: '51', starts_at: '2099-06-22T19:00', ends_at: '2099-06-22T21:00' }).error, /至多 50 人/);
  assert.ok(app({ zone: 'CAFE', visibility: 'public', registration_mode: 'native', starts_at: '2099-06-22T09:00', ends_at: '2099-06-22T11:00' }).error, '只限包場');
});

test('約書旅交誼廳：24 小時都可包場（KK 11/24）', () => {
  for (const [a, b] of [['2099-06-22T06:00:00.000Z', '2099-06-22T09:00:00.000Z'], ['2099-06-23T10:00:00.000Z', '2099-06-23T13:00:00.000Z'], ['2099-06-22T17:00:00.000Z', '2099-06-22T20:00:00.000Z']])
    assert.equal(restBookHireError(a, b), null);
  assert.ok(app({ zone: 'LOUNGE', starts_at: '2099-06-23T19:00', ends_at: '2099-06-23T22:00' }).value, '週二晚上也可');
});

for (const dir of ['', 'en/', 'ja/']) {
  test(`${dir || 'zh/'}品牌站：在咖啡、三點水、約書旅都有付費包場表單，訂位連結只在在咖啡、三點水（連本站 /book）`, () => {
    for (const [slug, zone] of [['at-cafe', 'CAFE'], ['3am', 'BAR'], ['rest-book', 'LOUNGE']]) {
      const html = fs.readFileSync(`public/brand-sites/${dir}${slug}.html`, 'utf8');
      const z = HIRE_ZONES[zone];
      if (slug === 'at-cafe') {
        /* 在咖啡首頁僅保留資訊與跳轉；實際付款表單必須集中於 /book#hire。 */
        assert.ok(html.includes(`https://atcafe.emoji.tw/${dir ? dir : ''}book#hire`), 'at-cafe 包場入口指向本站 /book#hire');
        assert.doesNotMatch(html, /id="sq-book-form"/, 'at-cafe 首頁不嵌入付款表單');
        continue;
      }
      assert.ok(html.includes(`value="${zone}" data-fee="${z.fee}" data-max="${z.max}" data-hours="${z.hours || 2}"`), slug + ' 價格與時段長度與後端一致');
      assert.ok(html.includes('id="sq-book-form"') && html.includes('id="sq-login"') && html.includes('/brand-sites/stay-square-shop.js'), slug);
      assert.ok(html.includes('data-sq-lazy') && html.includes('/brand-sites/hire.css'), slug + ' 不在進站時跳 SSO');
      assert.equal(html.includes(`/book#table"`), slug !== 'rest-book', slug + ' 訂位連結到本站預約頁（KK 12/8）');
      assert.ok(!html.includes('www.emoji.tw/reserve'), slug + ' 不再導到官網 /reserve');
      assert.ok(!html.includes('mailto:us@emoji.tw?subject=約書旅交誼廳包場'), '包場不再寄信');
    }
  });
}

test('官網：訂位頁不收表單，改連四個品牌 /book', () => {
  for (const f of ['public/reserve.html', 'public/en/reserve.html', 'public/ja/reserve.html']) {
    const html = fs.readFileSync(f, 'utf8');
    assert.ok(html.includes('class="hint reserve-scope"'), f);
    assert.ok(!html.includes('id="reserveForm"'), f + ' 不放訂位表單');
    for (const u of ['staysquare.emoji.tw', 'restbook.emoji.tw', 'atcafe.emoji.tw', '3am.emoji.tw']) assert.ok(html.includes(u), f + ' ' + u);
    assert.ok(html.includes('/book'), f + ' 連品牌預約頁');
  }
  const js = fs.readFileSync('public/brand-sites/stay-square-shop.js', 'utf8');
  assert.match(js, /request_id: rid, kind: 'business', visibility: 'private', zone: form\.zone\.value/, '空間由 zone 決定，不寫死 3F');
  assert.match(js, /data-sq-lazy/);
});

test('約書旅／等等空間：線上先買、入場才計時', () => {
  const rb = fs.readFileSync('public/brand-sites/rest-book.html', 'utf8');
  assert.match(rb, /掃碼入場後才開始計時/);
  assert.match(rb, /可以線上先買嗎？入場才開始計時嗎？/);
  assert.match(rb, /data-rb-buy/);
  const st = fs.readFileSync('public/brand-sites/stay-square.html', 'utf8');
  assert.match(st, /掃碼入場後才開始計時/);
  const js = fs.readFileSync('public/brand-sites/stay-square-shop.js', 'utf8');
  assert.match(js, /掃碼入場後才開始計時/);
  assert.doesNotMatch(js, /7 天內未進場/);
});
