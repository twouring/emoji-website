// 二樓專屬區預約／轉讓（KK 12/26）：預約時段不被自動啟用覆寫、只在時段內入場；三語官網照片與「全額付款、可轉讓、不可退費」口徑
import test from 'node:test';
import vm from 'node:vm';
import { setImmediate } from 'node:timers/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const E = require('../lib/entitlements');

const booked = { id: 'en_1', plan: 'assigned_6h', purchased_at: new Date('2026-12-01T00:00:00Z'), activated_at: null,
  starts_at: new Date('2026-12-20T02:00:00Z'), ends_at: new Date('2026-12-20T08:00:00Z') };

test('預約超過 7 天的二樓專屬區不會被自動啟用、時段不被覆寫', () => {
  const r = E.applyLazyAutoActivate(booked, new Date('2026-12-15T00:00:00Z'));
  assert.equal(r.changed, false);
  assert.equal(+r.entitlement.starts_at, +booked.starts_at);
  const free = { ...booked, plan: 'day_4h', starts_at: null, ends_at: null };
  assert.equal(E.applyLazyAutoActivate(free, new Date('2026-12-15T00:00:00Z')).changed, true, '三樓開放區沿用 7 天自動啟用');
});

test('預約時段：開始前 15 分鐘起至結束前可入場', () => {
  assert.equal(E.pickEntitlementForQr([booked], new Date('2026-12-20T01:30:00Z')), null, '太早');
  assert.equal(E.pickEntitlementForQr([booked], new Date('2026-12-20T01:50:00Z'))?.id, 'en_1');
  assert.equal(E.pickEntitlementForQr([booked], new Date('2026-12-20T08:00:00Z')), null, '已結束');
});

test('server：剩餘席位查詢、轉讓 API、門禁不覆寫預約時段', () => {
  const s = fs.readFileSync('server.js', 'utf8');
  assert.match(s, /app\.get\('\/api\/stay\/assigned'/);
  assert.match(s, /app\.post\('\/api\/me\/entitlements\/:id\/transfer'/);
  assert.match(s, /只有二樓專屬區票券可以轉讓/);
  assert.match(s, /已入場使用的二樓專屬區票券不能轉讓/);
  assert.match(s, /booked \? ent\.starts_at : now/);
  assert.match(s, /可轉讓，不可退費/);
});

test('三語官網：二樓專屬區照片、預約按鈕、不可退費可轉讓、僅 10 席', () => {
  for (const [dir, words] of [['', ['可轉讓', '不可退費', '僅開放 10 席', '預約 NT$500']], ['en/', ['transferable', 'non-refundable', 'Only ten seats', 'Book from NT$500']], ['ja/', ['譲渡可', '返金不可', '全10席のみ', '予約 NT$500']]]) {
    const html = fs.readFileSync(`public/brand-sites/${dir}stay-square-cis.html`, 'utf8');
    const h = require('../lib/brand-catalog').renderStaySales(html, dir.slice(0, 2) || 'zh');
    for (const id of require('../lib/stay-pass').plans) assert.ok(h.includes('data-plan="' + id + '"'));
    assert.match(h, /data-hourly/);
    assert.doesNotMatch(h, /假日前夕|holiday eves|祝日の前夜/);
    assert.match(h, /class="ss-plan__photo"><img src="\/brand-sites\/assets\/stay\/photo\/assigned-seat-800\.webp"/, dir);
    for (const w of words) assert.ok(h.includes(w), dir + ' ' + w);
    const p = fs.readFileSync(`public/brand-sites/${dir}stay-square-photos-cis.html`, 'utf8');
    const zone = p.match(/<section class="ss-photos__zone" id="assigned".*?<\/section>/s)[0];
    assert.match(zone, /assigned-seat-800\.webp/); assert.match(zone, /assigned-row-800\.webp/);
    assert.doesNotMatch(zone, /ss-photos__empty/);
  }
  for (const f of ['assigned-seat-800', 'assigned-seat-1200', 'assigned-row-800', 'assigned-row-1200']) assert.ok(fs.existsSync(`public/brand-sites/assets/stay/photo/${f}.webp`), f);
});

test('退費政策三語：二樓專屬區不適用 7 日退款、可轉讓', () => {
  assert.match(fs.readFileSync('public/refund.html', 'utf8'), /二樓專屬區.*不可退費.*轉讓/);
  assert.match(fs.readFileSync('public/en/refund.html', 'utf8'), /Private Area.*non-refundable.*transferred/);
  assert.match(fs.readFileSync('public/ja/refund.html', 'utf8'), /2階専用エリア.*返金はできません.*譲渡/);
});

test('購買腳本與 App：預約前查剩餘席位、需勾選同意；App 可轉讓', () => {
  const js = fs.readFileSync('public/brand-sites/stay-entry.js', 'utf8');
  assert.match(js, /\/api\/stay\/assigned\?plan=/);
  assert.match(js, /name="agree" required/);
  assert.match(js, /formnovalidate/);
  const m = fs.readFileSync('public/m.html', 'utf8');
  assert.match(m, /\/api\/me\/entitlements\/'\+encodeURIComponent\(id\)\+'\/transfer'/);
  assert.match(m, /StayEntry\.open\(/);
  assert.match(m, /\/brand-sites\/stay-entry\.js/);
});

// 用可控制回應順序的 fetch 模擬使用者快速改時間、報價失敗與額滿。
function mountEntry(plan = 'assigned_6h') {
  const window = {}, pending = [], confirmed = [];
  const at = { parentElement: {}, validity: { valid: true } }, mattress = { parentElement: {} }, agree = {};
  const nodes = { form: { elements: { at, mattress, agree } } };
  const dlg = { setAttribute() {}, querySelector: selector => nodes[selector] ??= {}, showModal() {}, remove() {} };
  const document = { getElementById() {}, createElement: () => dlg, body: { appendChild() {} } };
  vm.runInNewContext(fs.readFileSync('public/brand-sites/stay-entry.js', 'utf8'), {
    window, document, Date: class extends Date { static now() { return Date.parse('2027-01-01T17:00:59Z'); } },
    fetch: url => new Promise(resolve => {
      const args = new URL(url, 'https://app.emoji.tw').searchParams;
      pending.push({ args, respond: fields => resolve({ ok: true, json: async () => ({
        plan, left: 3, seats: 7, starts_at: args.get('entry_at'), price: 501, peak: false, mattress_twd: 308, ...fields
      }) }) });
    })
  });
  window.StayEntry.open({ plan, lang: 'zh', onConfirm: result => confirmed.push({ ...result }) });
  return { at, agree, mattress, pending, confirmed, dlg, ok: nodes['[value=ok]'], price: nodes['[data-sq-entry-price]'],
    left: nodes['[data-sq-entry-left]'], retry: nodes['[data-retry]'] };
}

test('台北時間選位，只採用最新報價的尖峰、加購和剩餘席位，送出同一時段', async () => {
  const { at, agree, mattress, pending, confirmed, dlg, ok, price, left } = mountEntry();
  assert.equal(at.value, '2027-01-02T01:00');
  assert.equal(ok.disabled, true);
  at.value = '2027-01-02T23:30';
  at.oninput();
  assert.equal(pending[1].args.get('entry_at'), '2027-01-02T15:30:00.000Z');
  pending[1].respond({ price: 735, peak: true });
  await setImmediate();
  pending[0].respond({ left: 0 });
  await setImmediate();
  assert.equal(left.textContent, '剩餘 3／7 席');
  assert.equal(ok.disabled, false);
  assert.equal(price.textContent, 'NT$735 · 尖峰');
  mattress.checked = true;
  mattress.onchange();
  assert.equal(price.textContent, 'NT$1,043 · 尖峰');
  agree.checked = true;
  dlg.returnValue = 'ok';
  dlg.onclose();
  assert.deepEqual(confirmed, [{ entry_at: '2027-01-02T15:30:00.000Z', mattress: true, amount: 1043 }]);
});

test('查價失敗、無效時段、額滿、未勾選同意都不能付款', async () => {
  const { at, pending, confirmed, dlg, ok, price, retry } = mountEntry();
  pending[0].respond({ price: null });
  await setImmediate();
  assert.equal(ok.disabled, true);
  assert.equal(retry.hidden, false);
  retry.onclick();
  pending[1].respond({ left: 0 });
  await setImmediate();
  assert.equal(ok.disabled, true);
  at.oninput();
  pending[2].respond({});
  await setImmediate();
  assert.equal(ok.disabled, false);
  dlg.returnValue = 'ok';
  dlg.onclose();
  assert.equal(confirmed.length, 0);
  at.validity.valid = false;
  at.oninput();
  assert.equal(ok.disabled, true);
  assert.equal(price.textContent, '');
});

test('二樓月票即時查詢席位與統一售價，無指定時間與床墊加購', async () => {
  const { at, agree, mattress, pending, confirmed, dlg, price } = mountEntry('assigned_month');
  assert.equal(at.disabled, true);
  assert.equal(pending[0].args.has('entry_at'), false);
  pending[0].respond({ price: 21000 });
  await setImmediate();
  assert.equal(price.textContent, 'NT$21,000');
  assert.equal(mattress.parentElement.hidden, true);
  agree.checked = true;
  dlg.returnValue = 'ok';
  dlg.onclose();
  assert.deepEqual(confirmed, [{ entry_at: undefined, mattress: false, amount: 21000 }]);
});
