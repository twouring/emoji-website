// 等等空間站：言文字會員登入、購買會籍、分區包場（KK 2026-11-04）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { STAY_ZONES, zoneSlotHours, quoteZoneFee, quoteStayHire, stayHireTimeError, STAY_CATERING, STAY_EQUIPMENT, OUTSIDE_FOOD_FEE } = require('../lib/venue-fees.js');
const { normalizeEventApplication, applicationDeposit, applicationVenueText, addonsText, zoneSlots } = require('../lib/event-applications.js');
const { PLAN_PRICE_TWD, SALE_PLANS, planIsForSale } = require('../lib/plans.js');
const { renderStaySales } = require('../lib/brand-catalog');
const hourlyPlans = require('../lib/stay-pass').plans;

test('開幕季與創始進駐方案：價格、可售期間與權益期限固定', () => {
  assert.equal(PLAN_PRICE_TWD.opening_unlimited, 200);
  assert.equal(PLAN_PRICE_TWD.founding_resident_month, 3000);
  assert.equal(PLAN_PRICE_TWD.founding_resident_year, 30000);
  for (const plan of ['opening_unlimited', 'founding_resident_month', 'founding_resident_year']) assert.ok(SALE_PLANS.includes(plan), plan + ' 可在線上銷售');
  assert.equal(planIsForSale('opening_unlimited', new Date('2026-12-31T15:59:59.999Z')), true, '開幕季至台北時間 12/31 結束');
  assert.equal(planIsForSale('opening_unlimited', new Date('2026-12-31T16:00:00.000Z')), false, '開幕季跨入 1/1 後停止');
  assert.equal(planIsForSale('founding_resident_year', new Date('2027-01-31T15:59:59.999Z')), true, '創始方案至台北時間 1/31 結束');
  assert.equal(planIsForSale('founding_resident_year', new Date('2027-01-31T16:00:00.000Z')), false, '創始方案跨入 2/1 後停止');
});

test('開幕季區塊可購買，創始進駐標示 24 小時權益', () => {
  const shop = fs.readFileSync('public/brand-sites/stay-square-shop.js', 'utf8');
  assert.match(shop, /Number\(btn\.dataset\.price\)/);
  assert.doesNotMatch(shop, /opening_unlimited: \d+|founding_resident_\w+: \d+|resident: \d+/);
  for (const dir of ['', 'en/', 'ja/']) {
    const html = fs.readFileSync(`public/brand-sites/${dir}stay-square-cis.html`, 'utf8');
    const rendered = renderStaySales(html, dir.slice(0, 2) || 'zh', new Date('2026-12-30T00:00:00Z'));
    assert.match(rendered, /stay-entry\.js[\s\S]*stay-square-shop\.js/);
    for (const id of SALE_PLANS) {
      const amount = Number(rendered.match(new RegExp('data-plan="' + id + '"[^>]*data-price="(\\d+)"'))?.[1]);
      assert.equal(amount, PLAN_PRICE_TWD[id], dir + id);
    }
    assert.match(html, /id="opening-season"/, dir + ' 開幕季區塊');
    for (const plan of ['opening_unlimited', 'founding_resident_month', 'founding_resident_year']) {
      assert.match(html, new RegExp(`data-plan="${plan}"`), dir + ' ' + plan);
      assert.doesNotMatch(html, new RegExp(`data-plan="${plan}"[^>]*data-placeholder="true"`), dir + ' ' + plan + ' 可結帳');
    }
    assert.match(html, /24 小時隨時進出|24 hours access|24時間いつでも入退館可能/, dir + ' 創始進駐 24 小時權益');
  }
});

test('常駐方案保留三樓開放區半日 6 小時、全日 12 小時與月票', () => {
  for (const dir of ['', 'en/', 'ja/']) {
    for (const file of [`public/brand-sites/${dir}stay-square-cis.html`, `public/brand-sites/${dir}stay-square-book.html`]) {
      const html = renderStaySales(fs.readFileSync(file, 'utf8'), dir.slice(0, 2) || 'zh');
      const membership = file.includes('-book')
        ? html.match(/id="plan"[\s\S]*?<\/section>/)?.[0] || html
        : html.match(/id="membership"[\s\S]*?<\/section>/)?.[0] || '';
      assert.match(membership, /data-plan="day_4h"/, file + ' 三樓開放區半日');
      assert.match(membership, /data-plan="day_12h"/, file + ' 三樓開放區全日');
      for (const id of hourlyPlans) assert.ok(membership.includes('data-plan="' + id + '"'), file + ' ' + id);
      assert.match(membership, /data-plan="resident"/, file + ' 進駐');
      assert.match(membership, /5,000/, file + ' 進駐為 NT$5,000');
      assert.doesNotMatch(membership, /data-plan="opening_unlimited"/, file + ' 開幕季不佔常駐方案區');
    }
  }
});

const base = {
  community_name: '測試', contact_name: '測試', contact_email: 'a@example.test', contact_phone: '', title: '讀書會',
  description: '內容', requirements: '', consent: true, kind: 'business', venue: '3F', visibility: 'private',
  starts_at: '2099-06-20T14:00', ends_at: '2099-06-20T17:00', attendees: '10',
};

test('分區場地費＝場地說明 2026-11 版（每時段 3 小時，Sam 12/21 由 2 小時改，價格不變）', () => {
  const want = { A: 1800, B: 1400, C: 1400, D: 1200, E: 200, AB: 3000, ABC: 4200, ABCD: 5200, ALL: 6400 };
  assert.deepEqual(Object.fromEntries(Object.entries(STAY_ZONES).map(([k, v]) => [k, v.fee])), want);
  assert.equal(quoteZoneFee({ zone: 'AB', slots: 2 }).fee_twd, 6000);
  assert.equal(quoteZoneFee({ zone: 'E', slots: 1, member: true }).fee_twd, 200, 'E 貓咪會議室方案不含，會員也要租（Sam 12/07）');
  assert.equal(quoteZoneFee({ zone: 'E', slots: 3 }).fee_twd, 600, '貓咪會議室每小時 NT$200（KK 2027-01-02）');
  assert.equal(quoteZoneFee({ zone: 'E', slots: 12 }).fee_twd, 2400, '貓咪會議室最多 12 小時');
  assert.ok(quoteZoneFee({ zone: 'E', slots: 13 }).error);
  assert.ok(quoteZoneFee({ zone: 'E', slots: 1, attendees: 5 }).error, '貓咪會議室至多 4 人');
  assert.ok(quoteZoneFee({ zone: 'toString', slots: 1 }).error);
  assert.ok(quoteZoneFee({ zone: 'A', slots: 0 }).error);
  assert.ok(quoteZoneFee({ zone: 'D', slots: 1, attendees: 11 }).error, 'D 區至多 10 人');
  for (const z of Object.keys(STAY_ZONES)) assert.equal(quoteZoneFee({ zone: z, slots: 1 }).slot_hours, z === 'E' ? 1 : 3, z + (z === 'E' ? ' 按小時計' : ' 每時段 3 小時'));
});

test('12/21 前送出的等等空間申請仍以 2 小時換算時段數（舊單對帳）', () => {
  const old = { zone: 'A', starts_at: '2026-12-20T06:00:00Z', ends_at: '2026-12-20T10:00:00Z', created_at: '2026-12-19T10:00:00+08:00' };
  assert.equal(zoneSlots(old), 2, '舊單 4 小時＝2 時段');
  assert.equal(zoneSlots({ ...old, ends_at: '2026-12-20T12:00:00Z', created_at: '2026-12-23T09:00:00+08:00' }), 2, '新單 6 小時＝2 時段');
  assert.equal(zoneSlots({ zone: 'A', starts_at: '2099-06-20T06:00:00Z', ends_at: '2099-06-20T09:00:00Z' }), 1, '送件當下（無 created_at）用 3 小時');
  assert.equal(zoneSlots({ zone: 'A', starts_at: '2026-12-21T06:00:00Z', ends_at: '2026-12-21T10:00:00Z', created_at: '2026-12-23T09:00:00+08:00' }), 2, '4 小時只可能是舊版 2 小時×2');
  assert.equal(zoneSlots({ zone: 'A', starts_at: '2026-12-21T06:00:00Z', ends_at: '2026-12-21T09:00:00Z', created_at: '2026-12-19T09:00:00+08:00' }), 1, '3 小時只可能是新版');
});

test('分區包場申請：整點、3 小時倍數、人數上限、只限 3F 包場', () => {
  const v = normalizeEventApplication({ ...base, zone: 'ABC', ends_at: '2099-06-20T20:00', attendees: '40' }).value;
  assert.equal(v.zone, 'ABC');
  assert.equal(applicationDeposit(v), 4200, '總額 8,400 先收 50% 訂金');
  assert.equal(applicationVenueText(v), '等等空間共享活動區｜大廳＋通廊＋候車室');
  const cat = normalizeEventApplication({ ...base, zone: 'E', attendees: '4', ends_at: '2099-06-20T16:00' }).value;
  assert.ok(cat, '貓咪會議室開放預約（KK 2027-01-02）');
  assert.equal(zoneSlots(cat), 2, '2 小時＝2 個小時段');
  assert.equal(applicationVenueText(cat), '等等空間共享活動區｜貓咪會議室');
  assert.match(normalizeEventApplication({ ...base, zone: 'E', attendees: '5' }).error, /至多 4 人/);
  assert.match(normalizeEventApplication({ ...base, zone: 'E', attendees: '4', starts_at: '2099-06-20T14:30', ends_at: '2099-06-20T15:30' }).error, /整點/);
  assert.match(normalizeEventApplication({ ...base, zone: 'A', ends_at: '2099-06-20T16:00' }).error, /3 小時/);
  assert.match(normalizeEventApplication({ ...base, zone: 'A', starts_at: '2099-06-20T14:30', ends_at: '2099-06-20T17:30' }).error, /整點/);
  assert.match(normalizeEventApplication({ ...base, zone: 'A', attendees: '16' }).error, /至多 15 人/);
  assert.ok(normalizeEventApplication({ ...base, zone: 'A', venue: '2F', attendees: '5' }).error);
  assert.ok(normalizeEventApplication({ ...base, zone: 'A', visibility: 'public', registration_mode: 'native' }).error);
  assert.ok(normalizeEventApplication({ ...base, zone: 'Z' }).error);
  assert.match(normalizeEventApplication(base).error, /staysquare\.emoji\.tw\/#venue/, '沒帶 zone 的等等空間包場不收件（KK 11/17，舊人數級距停用）');
});

const server = fs.readFileSync('server.js', 'utf8');
test('server：子品牌站可登入回跳、取消付款回到等等空間站（成功跳 App）、會員摘要 API', () => {
  assert.match(server, /SSO_BASE, \.\.\.Object\.keys\(BRAND_HOSTS\)\.map/, '品牌站（含 staysquare）在登入導回白名單');
  assert.match(server, /app\.get\('\/api\/me\/summary', auth, requireDb/);
  assert.match(server, /brandReturnBase\(req\.body\) \|\| APP_BASE/);
  assert.match(server, /ADD COLUMN IF NOT EXISTS zone TEXT/);
});

for (const dir of ['', 'en/', 'ja/']) {
  test(`等等空間 ${dir || 'zh/'}：登入、購買、包場表單價格與後端一致`, () => {
    // 一頁式（KK 11/17）：方案購買與包場表單都在首頁
    for (const page of ['']) {
      const any = fs.readFileSync(`public/brand-sites/${dir}stay-square${page}.html`, 'utf8');
      assert.ok(any.includes('<script src="/sso-client.js" defer></script>\n<script src="/brand-sites/stay-square-shop.js" defer></script>'), page + ' 先載 SSO 再載購買腳本');
      assert.ok(any.includes('id="sq-login"') && any.includes('data-sq-flash'), page + ' 登入對話框與提示');
    }
    let html = renderStaySales(fs.readFileSync(`public/brand-sites/${dir}stay-square-cis.html`, 'utf8'), dir.slice(0, 2) || 'zh');
    assert.ok(html.includes('data-sq-login') && html.includes('id="member"'));
    for (const plan of ['month', 'quarter', 'year', 'year_promo']) assert.ok(!html.includes(`data-plan="${plan}"`), plan + ' 已停售（KK 11/19）');
    assert.doesNotMatch(html.replace(/<[^>]+>/g, ' '), /會籍/, '會籍改稱方案（KK 11/19）');
    for (const plan of ['day_4h', 'day_12h', 'assigned_month', 'resident']) {
      const m = html.match(new RegExp(`data-plan="${plan}"[^>]*>[^<]*NT\\$([\\d,]+)<`));
      assert.ok(m, plan);
      assert.equal(Number(m[1].replace(/,/g, '')), PLAN_PRICE_TWD[plan], plan + ' 價格');
    }
    const rates = html.match(/class="sq-hourly"[^>]*>(.*?)<\/details>/s)?.[1];
    const amounts = [...rates.matchAll(/NT\$([\d,]+)/g)].map(m => Number(m[1].replace(/,/g, '')));
    const { ASSIGNED_PEAK_TWD } = require('../lib/assigned');
    assert.deepEqual(amounts, hourlyPlans.flatMap(plan => plan === 'assigned_4h' ? [PLAN_PRICE_TWD[plan]] : [ASSIGNED_PEAK_TWD[plan], PLAN_PRICE_TWD[plan]]));
    for (const plan of hourlyPlans) assert.ok(html.includes('data-plan="' + plan + '" data-price="' + PLAN_PRICE_TWD[plan] + '"'));
    html = fs.readFileSync(`public/brand-sites/${dir}stay-square-venue.html`, 'utf8');  // 包場表單在 /venue（KK 11/29）
    assert.ok(html.includes('<script src="/sso-client.js" defer></script>\n<script src="/brand-sites/stay-square-shop.js" defer></script>'));
    for (const [k, c] of Object.entries(STAY_CATERING)) assert.ok(html.includes(`value="${k}" data-soft="${c.soft}" data-alcohol="${c.alcohol}"`), k + ' 餐飲價與後端一致');
    for (const k of Object.keys(STAY_EQUIPMENT)) assert.ok(html.includes(`name="equipment" value="${k}"`), k);
    assert.ok(html.includes(`NT$${OUTSIDE_FOOD_FEE}`) && html.includes('name="outside_food"'));
    // 分步精靈（KK 11/29「流程感要做強」）：5 步 fieldset、步驟條、底部合計列；無 JS 時整張表單仍可送出
    assert.equal((html.match(/data-step="\d"/g) || []).length, 5, '5 個步驟');
    assert.equal((html.match(/<li data-goto="\d">/g) || []).length, 5, '步驟條 5 格');
    assert.ok(html.includes('data-sq-wizbar hidden') && html.includes('data-sq-next') && html.includes('data-sq-prev') && html.includes('data-sq-review'));
    assert.ok(html.includes('<button type="submit" class="sq-action">'), '原生送出鈕保留（無 JS 後備）');
    assert.ok(html.includes('data-sq-cal hidden') && html.includes('data-sq-grid') && html.includes('data-sq-days'), '行事曆（KK 11/29）');
    for (const [zone, z] of Object.entries(STAY_ZONES)) {
      assert.ok(html.includes(`value="${zone}" data-fee="${z.fee}" data-max="${z.max}"`), zone);
    }
    assert.ok(html.includes('id="sq-book-form"') && html.includes('name="consent"'));
    assert.ok(!html.includes('/events?apply=1'), '包場改在本站預約');
  });
}

test('英文頁吉祥物 title 不截斷單引號字串', () => {
  for (const file of ['public/brand-sites/en/stay-square-cis.html', 'public/brand-sites/en/stay-square-book.html', 'public/brand-sites/en/stay-square-venue-cis.html']) {
    const html = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(html, /m\.title='Hi, I'm Fang Fang'/, file);
    assert.match(html, /m\.title=\"Hi, I'm Fang Fang\"/, file);
  }
});

test('日文區名用等等通廊，不用等等通路', () => {
  for (const file of ['public/brand-sites/ja/stay-square-cis.html', 'public/brand-sites/ja/stay-square-venue-cis.html']) {
    const html = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(html, /等等通路/, file);
    assert.match(html, /等等通廊/, file);
  }
});

test('公開目錄有 favicon.ico', () => {
  assert.ok(fs.existsSync('public/favicon.ico'), 'public/favicon.ico');
});

test('前端只在本站存 token、結帳帶 return_host', () => {
  const js = fs.readFileSync('public/brand-sites/stay-square-shop.js', 'utf8');
  assert.match(js, /history\.replaceState\(null, '', location\.pathname \+ location\.search\)/, '取得 token 後從網址移除');
  assert.match(js, /api\('\/api\/me\/plans\/checkout', body\)/);
  assert.match(js, /deposit\/checkout', \{ return_host: location\.hostname/);
  assert.match(js, /\/api\/me\/plans\/verify/);
  assert.match(js, /SSO\.silent\(KEY\)/, '沒 token 先向 SSO 靜默取');
  assert.match(js, /SSO && ssoOk \? SSO\.wrap\(u\) : u/, '登入鈕經 SSO callback；SSO 連不上退回本站登入');
  assert.ok(!/innerHTML\s*=\s*[^;]*(name|email|who)/.test(js), '不用 innerHTML 塞使用者資料');
  assert.match(js, /function stepOk\(/, '下一步前逐步驗證');
  assert.match(js, /form\.requestSubmit/, '第 5 步底部按鈕直接送出');
});

// 包場加購：buffet 500／750、套餐 750／1,000（每人、全體人數）；加購餐飲僅折抵 1 時段；自帶外食清潔費 100／人
test('加購價格與一時段場地費折抵規則', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(STAY_CATERING).map(([k, c]) => [k, [c.soft, c.alcohol]])), { buffet: [500, 750], set: [750, 1000] });
  assert.equal(OUTSIDE_FOOD_FEE, 100);
  const plain = quoteStayHire({ zone: 'AB', slots: 2, attendees: 20 });
  assert.equal(plain.fee_twd, 6000, '沒加購＝場地費');
  const buffet = quoteStayHire({ zone: 'AB', slots: 2, attendees: 20, catering: 'buffet' });
  assert.equal(buffet.venue_twd, 3000); assert.equal(buffet.venue_waived_twd, 3000); assert.equal(buffet.venue_waived, true); assert.equal(buffet.fee_twd, 13000, 'buffet 無酒精 500×20，只折抵 1 時段 NT$3,000');
  assert.equal(quoteStayHire({ zone: 'AB', slots: 2, attendees: 20, catering: 'buffet', alcohol: true }).fee_twd, 18000);
  assert.equal(quoteStayHire({ zone: 'A', slots: 1, attendees: 10, catering: 'set' }).fee_twd, 7500);
  assert.equal(quoteStayHire({ zone: 'A', slots: 1, attendees: 10, catering: 'set', alcohol: true }).fee_twd, 10000);
  assert.equal(quoteStayHire({ zone: 'A', slots: 1, attendees: 10, alcohol: true }).fee_twd, 1800, '沒選餐飲時酒精選項無效');
  assert.equal(quoteStayHire({ zone: 'A', slots: 1, attendees: 10, outside_food: true }).fee_twd, 2800, '場地費＋清潔費 100×10');
  assert.equal(quoteStayHire({ zone: 'A', slots: 1, attendees: 10, catering: 'buffet', outside_food: true }).fee_twd, 6000, '餐飲＋清潔費，1 時段全額折抵');
  assert.ok(quoteStayHire({ zone: 'A', slots: 1, attendees: 10, catering: 'toString' }).error);
  assert.ok(quoteStayHire({ zone: 'A', slots: 1, attendees: 16 }).error, '人數上限照舊');
});

test('分區包場申請帶加購：存 addons、應付金額含餐飲與清潔費', () => {
  const v = normalizeEventApplication({ ...base, zone: 'A', attendees: '10', catering: 'set', alcohol: true, outside_food: true, equipment: ['mic', 'hdmi', 'mic'] }).value;
  assert.deepEqual(v.addons, { catering: 'set', alcohol: true, outside_food: true, equipment: ['mic', 'hdmi'] });
  assert.equal(applicationDeposit(v), 5500, '單一時段套餐含酒 1,000×10＋清潔費 100×10＝11,000，折抵場地費；先收 50% 訂金');
  assert.match(addonsText(v), /套餐（有酒精）× 10 人/);
  assert.match(addonsText(v), /麥克風與喇叭/);
  const none = normalizeEventApplication({ ...base, zone: 'A', attendees: '10' }).value;
  assert.deepEqual(none.addons, { catering: '', alcohol: false, outside_food: false, equipment: [] });
  assert.equal(applicationDeposit(none), 900, '場地費 1,800 先收 50% 訂金');
  assert.ok(normalizeEventApplication({ ...base, zone: 'A', attendees: '10', catering: 'x' }).error);
  assert.ok(normalizeEventApplication({ ...base, zone: 'A', attendees: '10', equipment: ['laser'] }).error);
  assert.ok(normalizeEventApplication({ ...base, zone: 'A', attendees: '10', outside_food: 'yes' }).error);
});

test('平日 09:00–18:00 只開放單區與 A+B', () => {
  // 2099-06-22 是週一（非國定假日清單年份，只排除週六日）
  assert.match(stayHireTimeError('ABC', '2099-06-22T06:00:00.000Z', '2099-06-22T08:00:00.000Z'), /平日 09:00–18:00/);
  assert.equal(stayHireTimeError('AB', '2099-06-22T06:00:00.000Z', '2099-06-22T08:00:00.000Z'), null);
  assert.equal(stayHireTimeError('ALL', '2099-06-22T10:00:00.000Z', '2099-06-22T12:00:00.000Z'), null, '平日 18:00 後可');
  assert.match(stayHireTimeError('ALL', '2099-06-22T09:00:00.000Z', '2099-06-22T11:00:00.000Z'), /平日/, '跨進 17:00 也擋');
  assert.equal(stayHireTimeError('ALL', '2099-06-20T06:00:00.000Z', '2099-06-20T08:00:00.000Z'), null, '週六可');
  assert.match(normalizeEventApplication({ ...base, zone: 'ABC', attendees: '30', starts_at: '2099-06-22T14:00', ends_at: '2099-06-22T17:00' }).error, /平日/);
});

test('server：空檔查詢 API、重複預約擋下、addons 欄位、包場頁取消付款回 /venue', () => {
  assert.match(server, /app\.get\('\/api\/stay\/availability', optionalAuth, requireDb/, '行事曆：登入者看自己的、管理員看誰預約');
  assert.match(server, /if \(a && me && a\.user_id === me\) \{ out\.mine = true; out\.label = a\.title; \}/);
  assert.match(server, /if \(admin\) \{ out\.label = /, '公開只給狀態，不洩漏申請人');
  assert.match(server, /ADD COLUMN IF NOT EXISTS addons JSONB/);
  assert.match(server, /pg_advisory_xact_lock\(hashtext\('stay-hire'\)\)/);
  assert.match(server, /status\(409\)\.json\(\{ error: '這個時段所選區域已有預約/);
  assert.match(server, /return_path === 'venue'/);
});

test('03:00–09:00 包場不能加購餐點（兩家都沒營業）', async () => {
  const { stayCateringTimeError } = await import('../lib/venue-fees.js').then(m => m.default || m);
  assert.ok(stayCateringTimeError('buffet', '2026-12-12T02:00:00+08:00', '2026-12-12T04:00:00+08:00'), '02–04 碰到 03 點');
  assert.ok(stayCateringTimeError('set', '2026-12-12T07:00:00+08:00', '2026-12-12T09:00:00+08:00'));
  assert.equal(stayCateringTimeError('buffet', '2026-12-12T09:00:00+08:00', '2026-12-12T11:00:00+08:00'), null);
  assert.equal(stayCateringTimeError('buffet', '2026-12-12T01:00:00+08:00', '2026-12-12T03:00:00+08:00'), null, '01–03 三點水還在營業');
  assert.equal(stayCateringTimeError('', '2026-12-12T04:00:00+08:00', '2026-12-12T06:00:00+08:00'), null, '不加購不擋');
});
