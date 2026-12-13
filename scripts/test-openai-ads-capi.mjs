import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const require = createRequire(import.meta.url);
const capi = require(path.join(root, 'lib/openai-ads-capi.js'));
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const reserve = fs.readFileSync(path.join(root, 'public/reserve.js'), 'utf8');
const capture = fs.readFileSync(path.join(root, 'public/openai-ads-consent.js'), 'utf8');

const enabled = { OPENAI_ADS_ENABLED: 'true', OPENAI_ADS_PIXEL_ID: 'pixel_test_42', OPENAI_ADS_CAPI_KEY: 'test-key-only' };

test('OpenAI Ads CAPI 預設、無憑證或未同意時完全停用，不出網', async () => {
  const saved = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls++; throw new Error('must not fetch'); };
  try {
    assert.equal(capi.config({}).enabled, false);
    assert.equal(capi.config({ ...enabled, OPENAI_ADS_ENABLED: 'false' }).enabled, false);
    assert.deepEqual(await capi.sendReservation({ venue: 'CAFE', lang: 'en', refId: 'private-ref', oppref: 'oppref_ok' }, {}), { skipped: true });
    assert.deepEqual(await capi.sendReservation({ venue: 'CAFE', lang: 'en', refId: 'private-ref', oppref: '' }, enabled), { skipped: true });
    assert.equal(calls, 0);
  } finally { global.fetch = saved; }
});

test('OpenAI Ads CAPI 僅送兩品牌的最小成功訂位事件，攔截網路驗證 body', async () => {
  const saved = global.fetch;
  const seen = [];
  global.fetch = async (url, init) => { seen.push({ url, init }); return { ok: true, status: 200 }; };
  try {
    const result = await capi.sendReservation({ venue: 'CAFE', lang: 'en', refId: 'dr_secret_booking_id', oppref: 'oppref_original-value' }, enabled);
    assert.deepEqual(result, { sent: true });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, 'https://bzr.openai.com/v1/events?pid=pixel_test_42');
    assert.equal(seen[0].init.headers.Authorization, 'Bearer test-key-only');
    const event = JSON.parse(seen[0].init.body).events[0];
    assert.deepEqual(event, {
      id: capi.eventId({ venue: 'CAFE', refId: 'dr_secret_booking_id', key: 'test-key-only' }),
      type: 'custom', custom_event_name: 'atcafe_reservation', timestamp_ms: event.timestamp_ms,
      action_source: 'web', source_url: 'https://atcafe.emoji.tw/en/book', oppref: 'oppref_original-value', opt_out: true, data: { type: 'custom' },
    });
    assert.match(event.id, /^oai_resv_[A-Za-z0-9_-]{43}$/);
    assert.doesNotMatch(JSON.stringify(event), /dr_secret_booking_id|"(?:email|phone|name|ip|user_agent|referer)"/i);
    const bar = capi.buildEvent({ venue: 'BAR', lang: 'ja', refId: 'x', oppref: 'raw', key: 'k', now: 1 });
    assert.equal(bar.custom_event_name, 'threeam_reservation');
    assert.equal(bar.source_url, 'https://3am.emoji.tw/ja/book');
    assert.equal(capi.buildEvent({ venue: 'STAY', lang: 'en', refId: 'x', oppref: 'raw', key: 'k' }), null);
  } finally { global.fetch = saved; }
});

test('landing oppref 僅由 ChatGPT UTM 保存於本分頁，15 分鐘過期並從網址移除', () => {
  const storage = new Map(), replaced = [];
  const context = {
    URLSearchParams, Date, JSON, Number, RegExp,
    location: { search: '?utm_source=chatgpt&oppref=opaque_123&other=ok', pathname: '/en', hash: '#visit' },
    history: { replaceState: (_a, _b, url) => replaced.push(url) },
    sessionStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    window: {},
  };
  vm.runInNewContext(capture, context);
  assert.equal(context.window.OpenAIAdsConsent.readOppref(), 'opaque_123');
  assert.deepEqual(replaced, ['/en?utm_source=chatgpt&other=ok#visit']);
  const expired = { oppref: 'expired', expiresAt: Date.now() - 1 };
  storage.set('emoji_openai_ads_oppref_v1', JSON.stringify(expired));
  assert.equal(context.window.OpenAIAdsConsent.readOppref(), null, '逾時資料需撤回');
  context.window.OpenAIAdsConsent.clear();
  const nonAd = { ...context, location: { search: '?utm_source=meta&oppref=must_not_keep', pathname: '/', hash: '' }, window: {} };
  vm.runInNewContext(capture, nonAd);
  assert.equal(nonAd.window.OpenAIAdsConsent.readOppref(), null, '跨廣告需撤回');
  const blockedReplaced = [];
  const blocked = { URLSearchParams, Date, JSON, Number, RegExp, location: { search: '?utm_source=chatgpt&oppref=blocked&keep=utm', pathname: '/en', hash: '#visit' }, history: { replaceState: (_a, _b, url) => blockedReplaced.push(url) }, sessionStorage: { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } }, window: {} };
  assert.doesNotThrow(() => vm.runInNewContext(capture, blocked));
  assert.deepEqual(blockedReplaced, ['/en?utm_source=chatgpt&keep=utm#visit'], '儲存被封鎖仍須移除 oppref、保留 UTM 與 hash');
  assert.equal(blocked.window.OpenAIAdsConsent.readOppref(), null, '儲存遭封鎖時不可送出');
});

test('訂位頁三語明確同意且預設不選；後端僅成功訂位後非阻塞送出', () => {
  for (const copy of ['提供給 OpenAI', 'share a successful-booking advertising measurement event with OpenAI', 'OpenAI に送る', '去重碼', 'deduplication ID', '重複排除 ID', 'oppref']) assert.ok(reserve.includes(copy));
  assert.match(reserve, /input\.type='checkbox';input\.name='openai_ads_consent'/);
  assert.match(reserve, /var currentOppref=openAiAds&&openAiAds\.readOppref&&openAiAds\.readOppref\(\);/);
  assert.match(reserve, /openAiConsent\.checked&&currentOppref&&currentOppref===openAiOppref/);
  assert.match(reserve, /else if\(openAiAds&&openAiAds\.clear\)openAiAds\.clear\(\)/);
  assert.match(fs.readFileSync(path.join(root, 'lib/openai-ads-capi.js'), 'utf8'), /OPENAI_ADS_ENABLED/);
  assert.match(server, /trackOpenAiReservation\(req, \{ venue: tableOrders\.reservationVenue\(r\.time\), lang: r\.lang, refId: id \}\);/);
  const post = server.slice(server.indexOf("app.post('/api/reservations'"), server.indexOf("app.post('/api/me/reservations'"));
  assert.ok(post.indexOf('INSERT INTO dining_reservations') < post.indexOf('trackOpenAiReservation'), '須先實際建立訂位');
  assert.doesNotMatch(post.slice(post.indexOf('trackOpenAiReservation'), post.indexOf('res.status(201)')), /await\s+trackOpenAiReservation/, 'CAPI 不可阻擋訂位回應');
  assert.match(server, /if \(req\.body\?\.openai_ads_consent !== true \|\| !\['CAFE', 'BAR'\]\.includes\(venue\)\) return;/);
  assert.doesNotMatch(server.slice(server.indexOf('function trackOpenAiReservation'), server.indexOf("/* Meta Pixel 載入腳本")), /req\.ip|user-agent|referer|email|phone|request_id/i);
  assert.match(server, /withOpenAiAdsConsent/);
  assert.match(server, /!openAiAdsCapi\.config\(\)\.enabled/);
  assert.match(server, /html\.replace\('<head>', '<head><script src="\/openai-ads-consent\.js"><\/script>'\)/);
  assert.doesNotMatch(server.slice(server.indexOf('function trackOpenAiReservation'), server.indexOf('app.get(\'/pixel.js\'')), /INSERT|UPDATE|bookingAttr|console\.log/);
});
