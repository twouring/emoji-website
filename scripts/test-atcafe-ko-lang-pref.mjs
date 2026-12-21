import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { pickLang, langPrefMiddleware } = createRequire(import.meta.url)('../lib/lang-pref.js');
const standard = ['zh', 'en', 'ja'];
const cafe = [...standard, 'ko'];
const middleware = langPrefMiddleware({
  applies: () => true,
  supported: (req, p) => req.hostname === 'atcafe.emoji.tw' && /^\/(?:ko\/?(?:index\.html)?|(?:ko\/)?book\/?|(?:index\.html)?)$/.test(p) ? cafe : standard,
  localized: (_req, p) => p === '/' || p === '/book',
});
function run(hostname, path, headers = {}) {
  const state = { cookies: [] };
  const req = { method: 'GET', hostname, path, originalUrl: path, headers, get: k => headers[k.toLowerCase()], secure: true };
  const res = { cookie: (...x) => state.cookies.push(x), vary: () => res, set: () => res, redirect: (status, url) => { state.status = status; state.url = url; } };
  middleware(req, res, () => { state.next = true; });
  return state;
}
test('韓語以頁面範圍明確啟用，其他品牌維持原有支援語系', () => {
  assert.equal(pickLang('ko-KR,ja;q=0.8', cafe), 'ko');
  assert.equal(pickLang('ko-KR,ja;q=0.8'), 'ja');
  assert.equal(run('atcafe.emoji.tw', '/', {'accept-language':'ko-KR'}).url, '/ko');
  assert.equal(run('3am.emoji.tw', '/', {'accept-language':'ko-KR'}).url, '/en');
  assert.equal(run('atcafe.emoji.tw', '/book', {'accept-language':'ko-KR'}).url, '/ko/book');
  assert.equal(run('atcafe.emoji.tw', '/', {cookie:'site_lang=ko'}).url, '/ko');
  assert.equal(run('3am.emoji.tw', '/', {cookie:'site_lang=ko','accept-language':'ja'}).url, '/ja');
  assert.equal(run('atcafe.emoji.tw', '/ko').cookies[0][1], 'ko');
  assert.equal(run('atcafe.emoji.tw', '/ko/book').cookies[0][1], 'ko');
  assert.equal(run('atcafe.emoji.tw', '/', {referer:'https://atcafe.emoji.tw/ko',cookie:'site_lang=ko'}).cookies[0][1], 'zh');
  assert.equal(run('atcafe.emoji.tw', '/', {'user-agent':'Googlebot','accept-language':'ko'}).next, true);
});
