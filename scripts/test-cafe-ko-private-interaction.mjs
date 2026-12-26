import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/brand-sites/stay-square-shop.js', import.meta.url), 'utf8');

function page(lang) {
  const handlers = {};
  const field = (value = '') => ({ value, addEventListener() {}, max: '' });
  const option = { getAttribute: name => ({ 'data-fee': '3000', 'data-max': '40', 'data-hours': '2', 'data-name': 'CAFE' })[name] || null, hasAttribute: () => false };
  const zone = { ...field('CAFE'), selectedOptions: [option] };
  const form = { date: field('2030-01-01'), start: field('23:00'), slots: field('1'), attendees: field('20'), zone,
    hasAttribute: () => false, querySelectorAll: () => [], addEventListener: (name, fn) => { handlers[name] = fn; }, reportValidity: () => true };
  form.elements = form;
  const total = { textContent: '' };
  const flash = { textContent: '', hidden: true, classList: { toggle() {} }, scrollIntoView() {} };
  const links = { google: {}, line: {}, email: {} };
  const dialog = { querySelector: s => links[(s.match(/data-login=(\w+)/) || [])[1]] || { addEventListener() {} }, addEventListener() {}, showModal() { this.open = true; } };
  const document = { documentElement: { lang }, body: { hasAttribute: () => true }, activeElement: null,
    querySelector: s => ({ '#sq-book-form': form, '[data-sq-total]': total, '[data-sq-flash]': flash, '#sq-login': dialog })[s] || null,
    querySelectorAll: () => [] };
  const location = { hash: '', search: '', origin: 'https://atcafe.emoji.tw', pathname: '/ko/at-cafe-book.html', hostname: 'atcafe.emoji.tw' };
  const context = { document, location, window: {}, history: { replaceState() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, URLSearchParams, Date, Promise, Number, Math, Object, Array, String, isFinite, encodeURIComponent, setTimeout, clearTimeout,
    fetch: async () => ({ json: async () => ({}) }) };
  vm.runInNewContext(source, context);
  return { total, flash, dialog, links, submit: () => handlers.submit({ preventDefault() {} }) };
}

test('韓文包場試算、跨日與登入提示使用韓文', () => {
  const p = page('ko');
  assert.match(p.total.textContent, /대관료.*NT\$3,000/);
  assert.match(p.total.textContent, /다음 날/);
  p.submit();
  assert.match(p.flash.textContent, /로그인/);
  assert.equal(p.dialog.open, true);
  assert.match(p.links.email.href, /&lang=ko$/);
});

test('既有語系包場試算與登入提示維持不變', () => {
  for (const [lang, amount, login] of [['zh', '場地費合計', '送出前請先登入'], ['en', 'Venue fee', 'Please sign in'], ['ja', '会場費合計', 'ログインしてください']]) {
    const p = page(lang);
    assert.ok(p.total.textContent.includes(amount));
    p.submit();
    assert.ok(p.flash.textContent.includes(login));
  }
});
