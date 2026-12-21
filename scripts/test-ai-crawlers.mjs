import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Client } from 'pg';
import bots from '../lib/ai-crawlers.js';
import ai from '../lib/ai-referrals.js';
import layout from '../lib/layout.js';

const sample = { method:'GET', hostname:'atcafe.emoji.tw', path:'/en', ip:'::ffff:20.14.99.101',
  headers:{'user-agent':'Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)'}, query:{} };
const row = {brand:'CAFE',bot:'search-ip',lang:'en',page:'home',tagged:false};
const check = opts => bots.classify({...sample,...opts});
test('官方搜尋網段、宣告身分、標記及用戶造訪分流', () => {
  assert.deepEqual(check({}), row);
  assert.equal(check({ip:'20.14.99.111'}).bot,'search-ip');
  assert.equal(check({ip:'20.14.99.112'}).bot,'oai-searchbot');
  assert.equal(check({path:'/robots.txt'}).page,'robots.txt');
  assert.equal(check({hostname:'3am.emoji.tw',path:'/ja/book'}).brand,'BAR');
  assert.equal(check({path:'/ko'}).lang,'ko');
  assert.equal(check({query:{utm_medium:'paid'}}).tagged,true);
  for(const bot of ['ChatGPT-User','GPTBot']) {
    const req = {...sample,hostname:'staysquare.emoji.tw',headers:{'user-agent':bot+'/1.0',referer:'https://chatgpt.com/'}};
    assert.deepEqual(bots.classify(req),{...row,brand:'STAY',bot:bot.toLowerCase()});
    assert.equal(ai.referral(req),null);
  }
  for(const item of [{path:'/api/me'},{path:'/admin'},{path:'/asset.png'},{hostname:'example.org'},{headers:{}},{method:'HEAD'}])
    assert.equal(check(item),null);
});

test('更新公開搜尋網段，網路失敗時沿用快照，不重複發出請求', async t => {
  const fetch = t.mock.method(globalThis,'fetch',async url => {
    assert.equal(url,'https://openai.com/searchbot.json');
    throw Error('offline');
  });
  await bots.refresh();
  await bots.refresh();
  assert.equal(fetch.mock.calls.length,1);
  assert.equal(check({}).bot,'search-ip');
});

test('英文指南可發現、共用導覽、不把機器人算作轉介', () => {
  const read = path => readFileSync('public/'+path,'utf8');
  for (const slug of ['cafes-for-work','breakfast','between-trains']) {
    const path = '/en/guides/'+slug, url = 'https://www.emoji.tw'+path;
    const html = layout.composeLayout(read(path.slice(1)+'.html'),path);
    for(const doc of ['en/index.html','sitemap.xml','llms.txt','llms-full.txt']) assert.ok(read(doc).includes(path),doc);
    assert.ok(html.includes('rel="canonical" href="'+url+'"'));
    assert.ok(html.includes('https://atcafe.emoji.tw/en'));
    assert.ok(html.includes('Z10') && html.includes('17:30'));
    assert.doesNotMatch(html,/href="\/(ja\/)?guides\/|SITE_HEADER|SITE_FOOTER/);
    const article = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(article.mainEntityOfPage,url);
    const req={...sample,hostname:'www.emoji.tw',path};
    assert.equal(bots.classify(req).page,slug);
    assert.equal(ai.referral(req),null);
    assert.equal(ai.referral({...req,headers:{referer:'https://chatgpt.com/'}}).brand,'EMOJI');
  }
});

test('管理畫面不將廣告、錯誤或僅帶標記的要求列入搜尋首頁',()=>{
  const js=readFileSync('public/admin.html','utf8').split('function crawlerSummary')[1].split('function igStatusHTML')[0];
  const show=vm.runInNewContext('(function crawlerSummary'+js+')',{esc:String});
  const r={...row,status:200,hits:1,last_day:'2026-12-22'};
  const html=show([r,{...r,tagged:true},{...r,status:404},{...r,bot:'oai-searchbot'},{...r,page:'robots.txt'}]);
  assert.match(html,/在咖啡.*搜尋首頁 1（英文 1）.*robots.txt 1.*僅搜尋標記 1.*錯誤 1/);
  assert.match(show([]),/尚無紀錄/);
});

test('PostgreSQL 每日合併、狀態、參數和報表日期', {skip:!process.env.ADS_TEST_SOCKET}, async () => {
  const db = new Client({host:process.env.ADS_TEST_SOCKET,database:'postgres',user:'report'});
  await db.connect();
  const q=db.query.bind(db);
  try {
    await q('BEGIN');
    await q('SET LOCAL search_path = pg_temp');
    await q(bots.SCHEMA_SQL.replace('CREATE TABLE IF NOT EXISTS','CREATE TEMP TABLE'));
    for(const status of [200,200,403]) await bots.record(q,row,status);
    await bots.record(q,{...row,tagged:true},200);
    const day=(await q("SELECT to_char(now() AT TIME ZONE 'Asia/Taipei','YYYY-MM-DD') AS day")).rows[0].day;
    const rows=await bots.report(q,day,day);
    assert.equal(rows.length,3);
    assert.deepEqual(rows[0],{...row,status:200,hits:2,last_day:day});
    assert.deepEqual(await bots.report(q,'2020-01-01','2020-01-02'),[]);
  } finally { await q('ROLLBACK'); await db.end(); }
});
