// 廣告歸因（KK 11/23）：Meta 廣告落地頁是子品牌站，utm 首次來源 cookie 必須在子品牌分流前寫入、跨 .emoji.tw，訂位帶進 source。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const s = readFileSync(new URL('../server.js', import.meta.url), 'utf8');

test('utm 來源 cookie 在子品牌站分流之前', () => {
  const utm = s.indexOf("res.cookie('src',");
  const brand = s.indexOf('const slug = BRAND_HOSTS[String(req.hostname');
  assert.ok(utm > 0 && brand > 0);
  assert.ok(utm < brand, 'utm 中介層要排在子品牌站分流前，否則 atcafe/3am/staysquare/restbook 的廣告到訪會漏記');
});

test('來源 cookie 設在 .emoji.tw', () => {
  assert.match(s, /res\.cookie\('src',[^\n]*domain: srcCookieDomain\(req\)/);
  assert.match(s, /const srcCookieDomain = req => [^\n]*'\.emoji\.tw'/);
});

test('ChatGPT 廣告來源只保存許可的三個 UTM 欄位，首次來源不被後續廣告覆寫', () => {
  assert.ok(s.includes("const utmPart = v => String(v || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);"), 'UTM 值需正規化並限長');
  assert.match(s, /const source = req\.method === 'GET' \? utmPart\(req\.query\.utm_source\) : '';/, '只從 GET 落地網址取來源');
  assert.match(s, /const medium = utmPart\(req\.query\.utm_medium\), campaign = utmPart\(req\.query\.utm_campaign\);/, '只保存 source／medium／campaign');
  assert.match(s, /if \(!srcOf\(req\)\) res\.cookie\('src', \[source, medium, campaign\]\.join\('\|'\)/, '已有首次來源時不可被後續 Meta 等來源覆寫');
  assert.doesNotMatch(s.slice(s.indexOf('// 導流歸因'), s.indexOf('// 官網上的子品牌頁')), /utm_content|utm_term|gclid|fbclid/i, '來源 cookie 不擴存其他廣告識別碼');
});

test('官網與 App 訂位都把首次來源寫進 source', () => {
  const web = s.slice(s.indexOf("app.post('/api/reservations'"), s.indexOf("app.post('/api/me/reservations'"));
  const app = s.slice(s.indexOf("app.post('/api/me/reservations'"), s.indexOf("app.get('/api/me/reservations'"));
  for (const block of [web, app]) {
    const set = block.indexOf("r.source = ('src:' + src");
    assert.ok(set > 0, '缺少 src 歸因');
    assert.ok(set < block.indexOf('INSERT INTO dining_reservations'), '要在寫入前設定');
  }
});
