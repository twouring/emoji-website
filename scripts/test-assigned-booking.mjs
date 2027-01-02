// 二樓專屬區 Private Zone 預約／轉讓（KK 12/26）：預約時段不被自動啟用覆寫、只在時段內入場；三語官網照片與「全額付款、可轉讓、不可退費」口徑
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const E = require('../lib/entitlements');

const booked = { id: 'en_1', plan: 'assigned_6h', purchased_at: new Date('2026-12-01T00:00:00Z'), activated_at: null,
  starts_at: new Date('2026-12-20T02:00:00Z'), ends_at: new Date('2026-12-20T08:00:00Z') };

test('預約超過 7 天的二樓專屬區 Private Zone 不會被自動啟用、時段不被覆寫', () => {
  const r = E.applyLazyAutoActivate(booked, new Date('2026-12-15T00:00:00Z'));
  assert.equal(r.changed, false);
  assert.equal(+r.entitlement.starts_at, +booked.starts_at);
  const free = { ...booked, plan: 'day_4h', starts_at: null, ends_at: null };
  assert.equal(E.applyLazyAutoActivate(free, new Date('2026-12-15T00:00:00Z')).changed, true, '三樓開放區 Public Zone 沿用 7 天自動啟用');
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
  assert.match(s, /只有二樓專屬區 Private Zone 票券可以轉讓/);
  assert.match(s, /已入場使用的二樓專屬區 Private Zone 票券不能轉讓/);
  assert.match(s, /booked \? ent\.starts_at : now/);
  assert.match(s, /可轉讓，不可退費/);
});

test('三語官網：二樓專屬區 Private Zone 照片、預約按鈕、不可退費可轉讓、僅 10 席', () => {
  for (const [dir, words] of [['', ['可轉讓', '不可退費', '僅開放 10 席', '預約 NT$500']], ['en/', ['transferable', 'non-refundable', 'Only ten seats', 'Book from NT$500']], ['ja/', ['譲渡可', '返金不可', '全10席のみ', '予約 NT$500']]]) {
    const h = fs.readFileSync(`public/brand-sites/${dir}stay-square-cis.html`, 'utf8');
    assert.match(h, /class="ss-plan__photo"><img src="\/brand-sites\/assets\/stay\/photo\/assigned-seat-800\.webp"/, dir);
    for (const w of words) assert.ok(h.includes(w), dir + ' ' + w);
    const p = fs.readFileSync(`public/brand-sites/${dir}stay-square-photos-cis.html`, 'utf8');
    const zone = p.match(/<section class="ss-photos__zone" id="assigned".*?<\/section>/s)[0];
    assert.match(zone, /assigned-seat-800\.webp/); assert.match(zone, /assigned-row-800\.webp/);
    assert.doesNotMatch(zone, /ss-photos__empty/);
  }
  for (const f of ['assigned-seat-800', 'assigned-seat-1200', 'assigned-row-800', 'assigned-row-1200']) assert.ok(fs.existsSync(`public/brand-sites/assets/stay/photo/${f}.webp`), f);
});

test('退費政策三語：二樓專屬區 Private Zone 不適用 7 日退款、可轉讓', () => {
  assert.match(fs.readFileSync('public/refund.html', 'utf8'), /二樓專屬區 Private Zone.*不可退費.*轉讓/);
  assert.match(fs.readFileSync('public/en/refund.html', 'utf8'), /2F Private Zone.*non-refundable.*transferred/);
  assert.match(fs.readFileSync('public/ja/refund.html', 'utf8'), /2階専用エリア Private Zone.*返金はできません.*譲渡/);
});

test('購買腳本與 App：預約前查剩餘席位、需勾選同意；App 可轉讓', () => {
  const js = fs.readFileSync('public/brand-sites/stay-square-shop.js', 'utf8');
  assert.match(js, /\/api\/stay\/assigned\?plan=/);
  assert.match(js, /name="agree" required/);
  assert.match(js, /formnovalidate/);
  const m = fs.readFileSync('public/m.html', 'utf8');
  assert.match(m, /\/api\/me\/entitlements\/'\+encodeURIComponent\(id\)\+'\/transfer'/);
  assert.match(m, /asgBuyOk/);
});
