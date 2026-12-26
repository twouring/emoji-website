import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const require = createRequire(import.meta.url);
const reservations = require(path.join(root, 'lib/reservations.js'));
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/reserve.html'), 'utf8');
const htmlEn = fs.readFileSync(path.join(root, 'public/en/reserve.html'), 'utf8');
const htmlJa = fs.readFileSync(path.join(root, 'public/ja/reserve.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'public/reserve.js'), 'utf8');

test('www /reserve is a brand hub and does not take bookings', () => {
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.emoji\.tw\/reserve">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover">/);
  assert.doesNotMatch(html, /<form id="reserveForm"/, '官網不再放訂位表單');
  assert.doesNotMatch(html, /<script defer src="\/reserve\.js">/);
  assert.doesNotMatch(html, /<script defer src="\/menu-lib\.js">/);
  assert.match(html, /選品牌訂位/);
  assert.match(html, /官網不直接收訂位/);
  const order = ['atcafe.emoji.tw/book', '3am.emoji.tw/book', 'staysquare.emoji.tw/book', 'restbook.emoji.tw/book'];
  let last = 0;
  for (const u of order) {
    const i = html.indexOf(u);
    assert.ok(i > last, u);
    last = i;
  }
  assert.equal((html.match(/<a class="brand-card" data-brand-book /g) || []).length, 4);
  assert.match(html, /tel:\+886921102067/);
  assert.match(html, /map=\{CAFE:'atcafe',ATCAFE:'atcafe',BAR:'3am','3AM':'3am'/);
});

test('reservation hub ships in all three site locales with hreflang', () => {
  const pages = [
    ['zh', html, 'zh-Hant', 'https://www.emoji.tw/reserve', /選品牌訂位/],
    ['en', htmlEn, 'en', 'https://www.emoji.tw/en/reserve', /Book with a brand/],
    ['ja', htmlJa, 'ja', 'https://www.emoji.tw/ja/reserve', /ブランドから予約/],
  ];
  for (const [lang, page, htmlLang, canonical, h1] of pages) {
    assert.match(page, new RegExp(`<html lang="${htmlLang}">`), lang);
    assert.ok(page.includes(`<link rel="canonical" href="${canonical}">`), `${lang} canonical`);
    assert.match(page, /hreflang="zh-Hant" href="https:\/\/www\.emoji\.tw\/reserve"/, lang);
    assert.match(page, /hreflang="en" href="https:\/\/www\.emoji\.tw\/en\/reserve"/, lang);
    assert.match(page, /hreflang="ja" href="https:\/\/www\.emoji\.tw\/ja\/reserve"/, lang);
    assert.match(page, /hreflang="x-default" href="https:\/\/www\.emoji\.tw\/reserve"/, lang);
    assert.match(page, h1, lang);
    assert.match(page, /<!--SITE_HEADER-->/, lang);
    assert.doesNotMatch(page, /<script defer src="\/reserve\.js"><\/script>/, lang);
    assert.doesNotMatch(page, /<form id="reserveForm"/, lang);
    assert.equal((page.match(/<a class="brand-card" data-brand-book /g) || []).length, 4, `${lang} brand cards`);
    assert.match(page, /tel:\+886921102067/, lang);
  }
  const enBody = htmlEn.replace(/<head>[\s\S]*?<\/head>/, '');
  const leftovers = (enBody.match(/[\u4e00-\u9fff]+/g) || []).filter(w => !/^(在咖啡|三點水|言文字)$/.test(w));
  assert.deepEqual(leftovers, [], 'en page must not leak Chinese UI copy');
  assert.match(htmlEn, /For 7 or more, please call/);
  assert.match(htmlJa, /7名以上はお電話で/);
  // 只有中文入口頁依瀏覽器語言自動導向；站內連過來或本次已導過不再跳
  assert.match(html, /location\.pathname!=='\/reserve'/);
  assert.match(html, /sessionStorage\.getItem\('reserve_lang_auto'\)/);
  assert.match(html, /langPref=\/\^ja\/\.test\(l\)\?'\/ja':\(l&&!\/\^zh\/\.test\(l\)\?'\/en':''\)/);
  assert.match(html, /if\(host\)\{/, 'venue 與語系同一支腳本');
  assert.doesNotMatch(htmlEn, /reserve_lang_auto/);
  assert.doesNotMatch(htmlJa, /reserve_lang_auto/);
  // 實際執行導向腳本：模擬各種瀏覽器語言與來源
  const redirectScript = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('reserve_lang_auto'));
  assert.ok(redirectScript, 'inline redirect script present');
  const run = ({ languages, language, referrer = '', path = '/reserve', stored = null, search = '', hash = '' }) => {
    const store = new Map(stored ? [['reserve_lang_auto', stored]] : []);
    const replaced = [];
    vm.runInNewContext(redirectScript, {
      URLSearchParams,
      location: { pathname: path, origin: 'https://www.emoji.tw', search, hash, replace: to => replaced.push(to) },
      document: { referrer },
      navigator: { languages, language },
      sessionStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    });
    return replaced[0] || null;
  };
  assert.equal(run({ languages: ['en-US', 'en'], language: 'en-US' }), '/en/reserve', '英文瀏覽器直接開 → 英文頁');
  assert.equal(run({ languages: ['ja-JP'], language: 'ja-JP' }), '/ja/reserve', '日文瀏覽器 → 日文頁');
  assert.equal(run({ languages: ['fr-FR'], language: 'fr-FR' }), '/en/reserve', '其他外語 → 英文頁');
  assert.equal(run({ languages: ['zh-TW', 'en'], language: 'zh-TW' }), null, '中文瀏覽器不跳');
  assert.equal(run({ languages: ['zh-Hant-TW'], language: 'zh-Hant-TW' }), null);
  assert.equal(run({ languages: undefined, language: '' }), null, '沒語言資訊不跳');
  assert.equal(run({ languages: ['en-US'], language: 'en-US', referrer: 'https://www.emoji.tw/about' }), null, '站內連過來不跳（使用者自己選的語系）');
  assert.equal(run({ languages: ['en-US'], language: 'en-US', referrer: 'https://www.google.com/maps' }), '/en/reserve', 'Google Maps 來的照跳');
  assert.equal(run({ languages: ['en-US'], language: 'en-US', stored: '1' }), null, '本次已導過（例如手動切回中文）不再跳');
  assert.equal(run({ languages: ['en-US'], language: 'en-US', search: '?utm_source=line', hash: '#x' }), '/en/reserve?utm_source=line#x', '保留查詢參數');
  assert.equal(run({ languages: ['en-US'], language: 'en-US', path: '/en/reserve' }), null, '只在中文入口頁作用');
  assert.equal(run({ languages: ['en-US'], language: 'en-US', search: '?venue=CAFE&utm_source=line' }), 'https://atcafe.emoji.tw/en/book?venue=CAFE&utm_source=line', '外語＋venue 直接進品牌英文預約頁');
  assert.equal(run({ languages: ['ja-JP'], language: 'ja-JP', search: '?venue=BAR' }), 'https://3am.emoji.tw/ja/book?venue=BAR');
  assert.equal(run({ languages: ['zh-TW'], language: 'zh-TW', search: '?venue=3am' }), 'https://3am.emoji.tw/book?venue=3am', '別名 3am');
  assert.equal(run({ languages: ['en-US'], language: 'en-US', search: '?venue=CAFE', referrer: 'https://www.emoji.tw/about' }), 'https://atcafe.emoji.tw/book?venue=CAFE', '站內切回中文時 venue 跟頁面語系');
  assert.match(fs.readFileSync(path.join(root, 'public/sitemap.xml'), 'utf8'), /https:\/\/www\.emoji\.tw\/en\/reserve[\s\S]*https:\/\/www\.emoji\.tw\/ja\/reserve/);
});

test('reservation frontend follows <html lang>, renders 30-minute slots per brand and posts JSON safely', () => {
  assert.match(js, /document\.documentElement\.lang/);
  assert.match(js, /zh:\{cafe:'在咖啡',bar:'三點水'/);
  assert.match(js, /en:\{cafe:'at cafe',bar:'3AM'/);
  assert.match(js, /ja:\{cafe:'在咖啡 at cafe',bar:'三點水 3AM'/);
  assert.match(js, /lang:LANG/, '送出帶 lang 讓後端回同語言錯誤與確認信');
  // 時段依時間帶分組（早上／中午／下午＝在咖啡；晚餐／晚上／深夜＝三點水），合起來是 09:00–17:00＋18:00–03:00（12/9 在咖啡 09:00 開門）
  for (const r of [/slots\(9\*60,11\*60\)/, /slots\(11\*60,14\*60\)/, /slots\(14\*60,17\*60\)/, /slots\(18\*60,21\*60\)/, /slots\(21\*60,24\*60\)/, /slots\(0,3\*60\)/]) assert.match(js, r);
  assert.match(js, /timeZone:'Asia\/Taipei'/);
  assert.match(js, /absMins\(t\)<=now\.minutes\+30/, '今天已過（含 30 分鐘準備）的時段不列');
  assert.match(js, /fetch\('\/api\/reservations'/);
  assert.match(js, /method:'POST'/);
  assert.match(js, /email:val\('email'\)/);
  assert.match(js, /HOLD_MINUTES=10/);
  assert.match(js, /summary\.textContent=''/);
  assert.match(js, /document\.createTextNode/);
  assert.doesNotMatch(js, /innerHTML/);
});

test('reservation API confirms immediately, stores email and lang, mails guest in their language', () => {
  assert.match(server, /CREATE TABLE IF NOT EXISTS dining_reservations/);
  assert.match(server, /email TEXT NOT NULL DEFAULT ''/);
  assert.match(server, /lang TEXT NOT NULL DEFAULT 'zh'/);
  assert.match(server, /ALTER TABLE dining_reservations ADD COLUMN IF NOT EXISTS email/);
  assert.match(server, /ALTER TABLE dining_reservations ADD COLUMN IF NOT EXISTS lang/);
  assert.match(server, /CREATE INDEX IF NOT EXISTS dining_reservations_date_idx/);
  assert.match(server, /app\.post\('\/api\/reservations', rateLimit\(\{ max: 30, windowMs: 3600000 \}\), requireDb, wrap/);
  assert.match(server, /reservations\.normalizeReservation\(req\.body, new Date\(\), \{ hours:/);
  assert.match(server, /r\.email, r\.lang, r\.note, r\.source, 'confirmed'\]/);
  assert.match(server, /sendMailQuietly\(\{ to: r\.email, subject: reservations\.guestSubject\(r\), text: reservations\.guestMail\(r, requestId\)/);
  assert.match(server, /sendMailQuietly\(\{ to: NOTIFY_EMAIL, subject: `\[訂位\]/);
  assert.match(server, /hold_until: reservations\.holdUntil\(r\.time\), hold_minutes: reservations\.HOLD_MINUTES/);
  assert.match(server, /assertCafeHolidayCap/);
  assert.match(server, /CAFE_HOLIDAY_CAP/);
});

test('reservation slots: 平日固定每 30 分、假日兩小時一梯，店別由時間判斷、過期時段拒絕', () => {
  const { SLOTS, normalizeReservation, holdUntil, HOLD_MINUTES } = reservations;
  assert.equal(HOLD_MINUTES, 10);
  assert.equal(SLOTS.size, 16 + 12 + 6, "在咖啡 09:00–16:30、三點水 18:00–23:30、凌晨 00:00–02:30");
  assert.equal(SLOTS.get('08:00'), undefined, '12/9：在咖啡 09:00 開門，不能訂 08:00');
  assert.equal(SLOTS.get('08:30'), undefined);
  assert.equal(SLOTS.get('09:00'), '在咖啡');
  assert.equal(SLOTS.get('16:30'), '在咖啡');
  assert.equal(SLOTS.get('17:00'), undefined); assert.equal(SLOTS.get('18:00'), '三點水');
  assert.equal(SLOTS.get('23:30'), '三點水');
  assert.equal(SLOTS.get('02:30'), '三點水');
  assert.equal(SLOTS.get('03:00'), undefined);
  assert.equal(SLOTS.get('07:30'), undefined);
  assert.deepEqual(reservations.CAFE_HOLIDAY_TIMES, ['09:00', '11:00', '13:00', '15:00']);
  assert.equal(reservations.CAFE_HOLIDAY_CAP, 20);
  assert.equal(reservations.cafeHolidayDate('2026-12-12'), true, '週六');
  assert.equal(reservations.cafeHolidayDate('2026-12-13'), true, '週日');
  assert.equal(reservations.cafeHolidayDate('2026-12-11'), false, '週五');
  assert.equal(reservations.cafeHolidayDate('2026-12-25'), true, '12/25 視同假日（KK 12/25）');
  assert.equal(holdUntil('19:00'), '19:10');
  assert.equal(holdUntil('23:30'), '23:40');
  assert.equal(holdUntil('02:30'), '02:40');

  const now = new Date('2026-10-11T12:00:00+08:00');
  const base = { date: '2026-10-12', time: '19:00', party_size: 2, name: '王小姐', phone: '0912-345-678', email: 'Guest@Example.com' };
  const ok = normalizeReservation(base, now);
  assert.equal(ok.period, '三點水');
  assert.equal(ok.email, 'guest@example.com');
  assert.equal(ok.lang, 'zh', '未帶 lang 預設中文');
  assert.throws(() => normalizeReservation({ ...base, time: '19:15' }, now), /時段/);
  assert.throws(() => normalizeReservation({ ...base, time: '07:30' }, now), /時段/);
  assert.throws(() => normalizeReservation({ ...base, date: '2026-10-11', time: '11:00' }, now), /已經過了/, '假日 11:00 已過（now 正好中午）');
  assert.throws(() => normalizeReservation({ ...base, date: '2026-10-11', time: '12:30' }, now), /時段/, '假日沒有 30 分鐘格');
  assert.throws(() => normalizeReservation({ ...base, date: '2026-10-16', time: '12:00' }, new Date('2026-10-16T12:00:00+08:00')), /已經過了/, '平日已過的 30 分鐘格仍擋');
  assert.equal(normalizeReservation({ ...base, date: '2026-10-11', time: '13:00' }, now).period, '在咖啡');
  assert.throws(() => normalizeReservation({ ...base, date: '2026-12-12', time: '09:30' }, now), /時段/, '假日不能訂 30 分鐘格');
  assert.throws(() => normalizeReservation({ ...base, date: '2026-12-12', time: '10:00' }, now), /時段/, '假日只能選兩小時一梯');
  assert.equal(normalizeReservation({ ...base, date: '2026-12-12', time: '09:00' }, now).period, '在咖啡');
  assert.equal(normalizeReservation({ ...base, date: '2026-12-12', time: '11:00' }, now).period, '在咖啡');
  assert.equal(normalizeReservation({ ...base, date: '2026-12-12', time: '15:00' }, now).period, '在咖啡');
  assert.throws(() => normalizeReservation({ ...base, date: '2026-12-12', time: '16:00' }, now), /時段/, '最後一梯 15:00 用餐至 17:00，16:00 不另開梯');
  assert.throws(() => normalizeReservation({ ...base, date: '2026-12-12', time: '16:30' }, now), /時段/, '假日最後一檔 16:00');
  assert.throws(() => normalizeReservation({ ...base, date: '2026-12-12', time: '09:00', party_size: 21 }, now), /人數/);
  assert.equal(normalizeReservation({ ...base, date: '2026-12-11', time: '09:30' }, now).period, '在咖啡', '平日仍 30 分鐘');
  assert.throws(() => normalizeReservation({ ...base, date: '2026-10-10' }, now), /早於今天/);
  assert.throws(() => normalizeReservation({ ...base, date: '2027-03-01' }, now), /120 天/);
  assert.throws(() => normalizeReservation({ ...base, email: 'nope' }, now), /Email/);
  assert.throws(() => normalizeReservation({ ...base, party_size: 0 }, now), /人數/);
  assert.throws(() => normalizeReservation({ ...base, party_size: 51 }, now), /人數/);
  assert.throws(() => normalizeReservation({ ...base, phone: '123' }, now), /手機/);
});

test('reservation errors and guest confirmation follow the visitor language; staff mail stays Chinese', () => {
  const { normalizeReservation, guestMail, guestSubject, staffMail, pickLang, MESSAGES } = reservations;
  assert.equal(pickLang('en-US'), 'en');
  assert.equal(pickLang('ja'), 'ja');
  assert.equal(pickLang('zh-Hant'), 'zh');
  assert.equal(pickLang('fr'), 'zh', '未支援語言退回中文');
  for (const lang of ['zh', 'en', 'ja']) assert.deepEqual(Object.keys(MESSAGES[lang]).sort(), Object.keys(MESSAGES.zh).sort(), `${lang} message keys`);

  const now = new Date('2026-10-11T12:00:00+08:00');
  const base = { date: '2026-10-12', time: '19:00', party_size: 2, name: 'Alex', phone: '+44 7700 900123', email: 'alex@example.com' };
  assert.throws(() => normalizeReservation({ ...base, lang: 'en', time: '19:15' }, now), /Please choose a time slot/);
  assert.throws(() => normalizeReservation({ ...base, lang: 'en', email: 'nope' }, now), /valid email/);
  assert.throws(() => normalizeReservation({ ...base, lang: 'ja', time: '19:15' }, now), /時間枠を選んでください/);
  assert.throws(() => normalizeReservation({ ...base, lang: 'ja', date: '2026-10-16', time: '12:00' }, new Date('2026-10-16T12:00:00+08:00')), /その枠は終了しています/);
  assert.equal(normalizeReservation({ ...base, lang: 'en' }, now).phone, '+44 7700 900123', '國際電話格式可通過');

  const en = normalizeReservation({ ...base, lang: 'en' }, now);
  const enMail = guestMail(en, 'R261011-AB12');
  assert.match(guestSubject(en), /^\[emoji\] Booking confirmed 2026-10-12 19:00 · 2 guests$/);
  assert.match(enMail, /Your table is booked/);
  assert.match(enMail, /3AM \(bistro\)/);
  assert.match(enMail, /Chongqing S\. Rd\./);
  assert.match(enMail, /until 19:10 \(10 minutes after your booking time\)/);
  assert.match(enMail, /R261011-AB12/);
  assert.doesNotMatch(enMail.replace(/言文字/g, ''), /[\u4e00-\u9fff]/, 'English mail must not contain Chinese copy');

  const ja = normalizeReservation({ ...base, lang: 'ja', time: '10:00' }, now);
  assert.match(guestSubject(ja), /ご予約確認 2026-10-12 10:00｜2名/);
  const jaMail = guestMail(ja, 'R261011-AB12');
  assert.match(jaMail, /ご予約が確定しました/);
  assert.match(jaMail, /在咖啡 at cafe（カフェ）/);
  assert.match(jaMail, /10:10（予約時間の10分後）/);

  const zh = normalizeReservation({ ...base, lang: 'zh' }, now);
  assert.match(guestSubject(zh), /訂位確認 2026-10-12 19:00｜2 位/);
  assert.match(guestMail(zh, 'R1'), /座位保留至 19:10（預約時間後 10 分鐘）/);

  const staff = staffMail(en, 'R261011-AB12', 'https://www.emoji.tw');
  assert.match(staff, /新訂位 R261011-AB12（已成立）/);
  assert.match(staff, /語言：en/);
  assert.match(staff, /alex@example\.com/);
  assert.match(staff, /https:\/\/www\.emoji\.tw\/reserve/);
});

test('訂位編號是 MMDD-NN（台北時間當天第幾筆），好在電話裡報', () => {
  const now = new Date('2026-10-15T17:30:00Z'); // 台北已是 10/16 01:30
  assert.equal(reservations.requestIdPrefix(now), '1016');
  assert.equal(reservations.requestId(now, 3), '1016-03');
  assert.equal(reservations.requestId(now, 120), '1016-120');
  assert.match(server, /insertWithRequestId/);
  assert.doesNotMatch(server, /randomBytes\(2\)\.toString\('hex'\)\.toUpperCase\(\)/, '不再用隨機英數字編號');
});

test('現場人員（四位數密碼登入）的操作紀錄記姓名，不記 staff:st_… 代號', () => {
  assert.match(server, /const actorOf = a => \(a && a\.pin_operator && a\.pin_operator\.name\) \|\| \(a && a\.agent \? 'admin-api-key' : ''\) \|\| ''/ );
  assert.doesNotMatch(server, /req\.auth\.email\|\|req\.auth\.sub/);
  assert.match(server, /'staff:'\|\|ps\.id=handled_by/, '舊紀錄列表時換成姓名');
});

test('訂位以客人為出發：目的 → 日期 → 時段 → 人數（KK 11/7）', () => {
  const bookZh = fs.readFileSync(path.join(root, 'public/brand-sites/at-cafe-book.html'), 'utf8');
  const bookEn = fs.readFileSync(path.join(root, 'public/brand-sites/en/at-cafe-book.html'), 'utf8');
  const bookJa = fs.readFileSync(path.join(root, 'public/brand-sites/ja/at-cafe-book.html'), 'utf8');
  for (const [lang, page] of [['zh', bookZh], ['en', bookEn], ['ja', bookJa]]) {
    const iP = page.indexOf('id="purposeChips"'), iD = page.indexOf('id="dateChips"'), iT = page.indexOf('id="slotGroups"'), iN = page.indexOf('name="party_size"');
    assert.ok(iP > 0 && iP < iD && iD < iT && iT < iN, `${lang}：順序要是 目的→日期→時段→人數`);
    assert.match(page, /id="venueInfo"/, lang);
    assert.match(page, /<input name="date" type="date" required>/, `${lang}：仍保留日曆選更遠的日期`);
    assert.match(page, /<script defer src="\/menu-lib\.js"><\/script>\n<script defer src="\/reserve\.js">/, `${lang}：低消數字取自 MenuLib`);
  }
  assert.match(bookZh, /想做什麼？/); assert.match(bookEn, /What brings you in\?/); assert.match(bookJa, /ご利用目的/);
  // 目的對應店別：咖啡→在咖啡；晚餐、小酌→三點水；工作、慶生、都可以→兩店。工作・讀書可訂到半夜（23:30），不列 00:00 後的深夜場（KK 11/7）
  assert.match(js, /&&!\(g\.k==='late'&&P==='work'\)/);
  assert.match(js, /\{k:'coffee',v:'CAFE'\},\{k:'work',v:'',noLate:true\},\{k:'meal',v:'BAR'\},\{k:'drinks',v:'BAR'\},\{k:'celebrate',v:''\},\{k:'any',v:''\}/);
  for (const k of ['coffee', 'work', 'meal', 'drinks', 'celebrate', 'any']) assert.equal((js.match(new RegExp(`\\b${k}:'[^<]`, 'g')) || []).length, 4, `目的 ${k} 四語都要有`);
  assert.match(js, /params\.get\('purpose'\)/, '品牌站可用 ?purpose= 或 ?venue= 直接帶入');
  assert.match(js, /ML\.MIN_SPEND\.weekend:ML\.MIN_SPEND\.weekday/, '三點水低消依所選日期顯示，不寫死金額');
  assert.match(js, /calDate=isLate\(picked\.value\)\?addDays\(bizDate,1\):bizDate/, '深夜時段送出時換成隔天日曆日');
  assert.match(js, /purpose:P&&P!=='any'\?P:''/);
  assert.match(js, /text\/calendar/, '完成頁可加入行事曆');
  assert.doesNotMatch(js, /innerHTML/);
});

test('伺服器：目的寫進備註、深夜時段依營業日檢查不可訂位設定', () => {
  const { normalizeReservation, purposeNote, businessDate, PURPOSES } = reservations;
  const now = new Date('2026-11-07T12:00:00+08:00');
  const base = { date: '2026-11-08', time: '19:00', party_size: 2, name: '王小姐', phone: '0912-345-678', email: 'a@b.co' };
  assert.equal(normalizeReservation({ ...base, purpose: 'celebrate', note: '蛋糕自帶' }, now).note, '【慶生・紀念日】 蛋糕自帶');
  assert.equal(normalizeReservation({ ...base, purpose: 'meal' }, now).note, '【晚餐・聚餐】');
  assert.equal(normalizeReservation({ ...base, purpose: 'hack<script>', note: 'x' }, now).note, 'x', '不認得的目的忽略');
  assert.equal(normalizeReservation({ ...base, purpose: 'drinks' }, now).purpose, 'drinks');
  assert.equal(purposeNote('', 'abc'), 'abc');
  assert.equal(purposeNote('work', 'y'.repeat(600)).length, 500);
  assert.deepEqual(Object.keys(PURPOSES).sort(), ['celebrate', 'coffee', 'drinks', 'meal', 'work']);
  assert.equal(businessDate('2026-11-09', '01:00'), '2026-11-08');
  assert.equal(businessDate('2026-11-09', '19:00'), '2026-11-09');
  // 11/8（週日）營業日整晚不可訂 → 11/9 凌晨 01:00 也不能訂；11/9 營業日本身開放不影響
  const hours = { weekly: {}, dates: { '2026-11-08': [] } };
  assert.throws(() => normalizeReservation({ ...base, date: '2026-11-09', time: '01:00' }, now, { hours }), /不開放/);
  assert.equal(normalizeReservation({ ...base, date: '2026-11-09', time: '19:00' }, now, { hours }).period, '三點水');
  assert.throws(() => normalizeReservation({ ...base, date: '2026-11-08', time: '19:00' }, now, { hours }), /不開放/);
});

test('訂位頁線稿 icon 只輔助、不取代文字（KK 11/7）', () => {
  for (const k of ['compass', 'calendar', 'clock', 'people', 'coffee', 'work', 'meal', 'drinks', 'celebrate', 'any', 'morning', 'noon', 'afternoon', 'evening', 'night', 'late', 'check', 'pin', 'phone']) assert.match(js, new RegExp(`\\b${k}:'<`), `icon ${k}`);
  assert.match(js, /setAttribute\('aria-hidden','true'\)/);
  assert.match(js, /DOMParser\(\)\.parseFromString/);
  assert.match(js, /prependIco\(c\.querySelector\('span'\),x\.k\)/, '目的按鈕：icon＋文字');
  assert.match(js, /prependIco\(h,g\.k\)/, '時段分組標題');
  assert.match(js, /'hero-art','0 0 220 96'/, '頁首插圖');
  assert.match(fs.readFileSync(path.join(root, 'public/brand-sites/booking.css'), 'utf8'), /\.bk-table \.ico \{[^}]*stroke: currentColor/);
});
