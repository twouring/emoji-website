import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { MAP_CLICK_JS, mapBrand, chatgptOutcomes } = require('../lib/booking-attribution');

test('地圖只計算三品牌同站點擊，排除跨站、其他來源和合成事件', () => {
  for (const [host, code] of [['atcafe.emoji.tw','CAFE'],['3am.emoji.tw','BAR'],['staysquare.emoji.tw','STAY']]) {
    const src = 'chatgpt|paid|emoji_hub_taipei_station';
    assert.equal(mapBrand(host, 'https://' + host, src), code);
    assert.equal(mapBrand(host, 'https://example.com', src), null);
    assert.equal(mapBrand(host, 'https://' + host, 'ig|paid|xyz'), null);
    assert.equal(mapBrand(host, 'https://' + host, 'chatgpt|paid|data@other'), null);
    let click;
    const sent = [];
    const ctx = { location: { hostname: host, search:'?utm_medium=paid&utm_source=chatgpt' }, URLSearchParams,
      document: { addEventListener(type, fn) { if (type === 'click') click = fn; } },
      fetch: async (...args) => sent.push(args) };
    vm.runInNewContext(MAP_CLICK_JS, ctx);
    const target = { closest: selector => selector.includes('maps.app.goo.gl') };
    click({ target, isTrusted: false });
    click({ target, isTrusted: true, defaultPrevented: true });
    click({ target: { closest: () => false }, isTrusted: true });
    click({ target, isTrusted: true });
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], '/api/attribution/map');
    assert.equal(sent[0][1].referrerPolicy,'no-referrer');
    assert.equal(sent[0][1].body, undefined);
  }
});

// 僅連測試者指定的本機 socket，使用暫存表，結束即清空。
test('PostgreSQL 日票排除月票、未付款、作廢及其他來源，重複核銷只計一次', {skip: !process.env.ADS_TEST_SOCKET}, async t => {
  const { Client } = require('pg');
  const client = new Client({host:process.env.ADS_TEST_SOCKET, database:'postgres', user:'report'});
  await client.connect();
  const q = client.query.bind(client);
  try {
    await q('BEGIN');
    await q('SET LOCAL search_path = pg_temp');
    const ddl = readFileSync(new URL('../server.js', import.meta.url),'utf8').match(/CREATE TABLE IF NOT EXISTS chatgpt_map_clicks[^;]+;/)[0];
    await q(ddl.replace('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE'));
    await q(`
      CREATE TEMP TABLE booking_attribution AS
        SELECT n::text ref_id,'plan' kind,'STAY' brand,CASE WHEN n=7 THEN 'ig' ELSE 'chatgpt' END source,
          'paid' medium,'test' campaign,200 value_twd,CASE WHEN n<>5 THEN now() END paid_at,
          CASE WHEN n=8 THEN '2026-12-21 16:00Z' ELSE '2026-12-20 16:00Z' END::timestamptz created_at
        FROM generate_series(1,8) n;
      CREATE TEMP TABLE entitlements AS SELECT ref_id id,ref_id source_id,'stripe' source,
        CASE WHEN ref_id='4' THEN 'assigned_month' WHEN ref_id='2' THEN 'opening_unlimited' ELSE 'day_4h' END plan FROM booking_attribution;
      CREATE TEMP TABLE table_orders AS SELECT ref_id session_id,jsonb_build_object('stripe_session',ref_id) payer,
        CASE WHEN ref_id='6' THEN 'void' ELSE 'done' END status FROM booking_attribution;
      CREATE TEMP TABLE table_sessions AS SELECT ref_id id,'STAY' venue, CASE WHEN ref_id='1' THEN '{"in_at":"2026-12-22"}'::jsonb END space FROM booking_attribution;
      CREATE TEMP TABLE access_scans(entitlement_id text);
      INSERT INTO access_scans VALUES ('1'),('2'),('2');
      INSERT INTO chatgpt_map_clicks VALUES ('2026-12-21','BAR','test',2);
    `);
    assert.deepEqual(await chatgptOutcomes(q,'2026-12-21','2026-12-21'), {
      maps:[{brand:'BAR', campaign:'test',map_clicks:2}],
      day_passes:[{campaign:'test',day_passes_paid:3,paid_twd:600,day_passes_used:2}]
    });
    const consent = readFileSync(new URL('../server.js', import.meta.url),'utf8').match(/CREATE TABLE IF NOT EXISTS openai_pass_consent[^;]+;/)[0];
    await q(consent.replace('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE'));
    await q("ALTER TABLE table_orders ADD amount int DEFAULT 200, ADD paid_at timestamptz DEFAULT now()");
    await q("UPDATE table_orders SET paid_at=NULL WHERE session_id='5'");
    for (const id of ['1','2','4','5','6']) await capi.rememberPass(q, req, {...session,id}, env);
    await q("UPDATE openai_pass_consent SET expires_at=now() WHERE ref_id='2'");
    const mock = t.mock.method(global,'fetch',async () => ({ok:true}));
    await Promise.all([capi.deliverPass(q,env), capi.deliverPass(q,env)]);
    assert.equal(mock.mock.callCount(),1);
    assert.deepEqual((await q('SELECT ref_id FROM openai_pass_consent ORDER BY 1')).rows.map(x=>x.ref_id),['4','5','6']);
  } finally { await q('ROLLBACK'); await client.end(); }
});

const capi = require('../lib/openai-ads-capi');
const env = { OPENAI_ADS_ENABLED:'true', OPENAI_ADS_CAPI_KEY:'test-only', OPENAI_ADS_PIXEL_ID:'test_only', APP_SECRET:'only-in-test' };
const req = { hostname:'staysquare.emoji.tw', headers:{origin:'https://staysquare.emoji.tw'}, body:{lang:'en',openai_ads_consent:true,openai_ads_oppref:'opaque_click'} };
const session = {id:'cs_private',mode:'payment',livemode:true,metadata:{kind:'plan',plan:'day_4h'}};

test('同意不得預選，未同意、跨站、測試交易、非日票或功能關閉一律不存', async () => {
  let inserts = 0;
  const q = async () => { inserts++; };
  for (const body of [{}, {...req.body,openai_ads_consent:false}, {...req.body,openai_ads_consent:'true'}, {...req.body,openai_ads_oppref:''}])
    await capi.rememberPass(q, {...req,body}, session, env);
  await capi.rememberPass(q, {...req,headers:{origin:'https://example.org'}}, session, env);
  await capi.rememberPass(q, req, {...session,livemode:false}, env);
  await capi.rememberPass(q, req, {...session,metadata:{kind:'plan',plan:'assigned_month'}}, env);
  await capi.rememberPass(q, req, session, {});
  assert.equal(inserts,0);
  await capi.rememberPass(q, req, session, env);
  assert.equal(inserts,1);
});

test('日票：加密暫存、付款後送出、失敗重試去重、不外傳訂單或個資', async t => {
  let pending, sent = [];
  const q = async (sql, values) => {
    if (sql.startsWith('INSERT')) {
      const [ref_id,lang,sealed] = values;
      pending = {ref_id,lang,sealed,paid_at:new Date(1797868800000),amount:250};
      assert.ok(!sealed.includes('opaque_click'));
    } else if (sql.startsWith('WITH')) return {rows:pending?[pending]:[]};
    else if (sql.includes('WHERE ref_id=')) pending = null;
  };
  t.mock.method(global,'fetch',async (_url, init) => {
    sent.push(JSON.parse(init.body).events[0]);
    return { ok:sent.length>1, status:sent.length>1?200:503 };
  });
  await capi.rememberPass(q, req, session, env);
  await assert.rejects(capi.deliverPass(q, env), /503/);
  await capi.deliverPass(q, env);
  await capi.deliverPass(q, env);
  assert.equal(sent.length,2);
  assert.deepEqual(sent[0],sent[1]);
  assert.match(sent[0].id,/^oai_pass_/);
  assert.deepEqual(sent[0], {id:sent[0].id,type:'order_created',timestamp_ms:1797868800000,action_source:'web',
    source_url:'https://staysquare.emoji.tw/en',oppref:'opaque_click',opt_out:true,data:{type:'contents',amount:25000,currency:'TWD'}});
  assert.doesNotMatch(JSON.stringify(sent), /cs_private|email|phone|member_id|user_id/);
});
