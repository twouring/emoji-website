'use strict';

const { BlockList, isIP } = require('node:net');
const { brands, guide: guideSlug } = require('./ai-referrals');

function ranges(prefixes) {
  if (!prefixes.length) throw Error('missing prefixes');
  const list = new BlockList();
  for (const prefix of prefixes) {
    const [address, bits] = prefix.split('/');
    if (!isIP(address) || !Number.isInteger(+bits) || +bits < 1) throw Error('invalid prefix');
    list.addSubnet(address, +bits, isIP(address) === 6 ? 'ipv6' : 'ipv4');
  }
  return list;
}

// 冷啟動先用部署快照。每個執行個體每日最多更新一次，失敗沿用最後成功的清單。
let searchIPs = ranges(require('./openai-searchbot.json'));
let nextRefresh = 0;
async function refresh() {
  if (Date.now() < nextRefresh) return;
  nextRefresh = Date.now() + 86400e3;
  try {
    const response = await fetch('https://openai.com/searchbot.json', {signal:AbortSignal.timeout(4000), redirect:'error'});
    if (!response.ok) throw Error('HTTP failure');
    const { prefixes } = await response.json();
    searchIPs = ranges(prefixes.map(p => p.ipv4Prefix || p.ipv6Prefix));
  } catch {
    console.warn('[ai-crawlers] retaining previous searchbot ranges');
  }
}

function classify(req) {
  const ua = req.headers['user-agent'] || '';
  const token = /\b(OAI-SearchBot|ChatGPT-User|GPTBot)\b/i.exec(ua);
  if (!token || req.method !== 'GET') return null;
  const brand = brands.get(req.hostname);
  if (!brand) return null;
  const guide = brand === 'EMOJI' && guideSlug(req.path);
  const match = /^\/(?:(en|ja|ko)(?:\/|$))?(book|venue|photos|robots\.txt|sitemap\.xml|llms\.txt)?\/?$/.exec(req.path);
  if (!guide && !match) return null;
  if (match && match[1] && match[2]?.includes('.')) return null;
  const page = guide || match[2] || 'home';
  const lang = guide ? 'en' : match[1] || 'zh';
  let bot = token[1].toLowerCase();
  if (bot === 'oai-searchbot' && isIP(req.ip) &&
      searchIPs.check(req.ip, isIP(req.ip) === 6 ? 'ipv6' : 'ipv4')) bot = 'search-ip';
  return {brand, bot, page, lang, tagged:Object.keys(req.query).length > 0};
}

const SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS ai_crawler_daily (
  day date NOT NULL, brand text NOT NULL, bot text NOT NULL, page text NOT NULL,
  lang text NOT NULL, tagged boolean NOT NULL, status int NOT NULL, hits int NOT NULL DEFAULT 1,
  PRIMARY KEY(day,brand,bot,page,lang,tagged,status))`;

function record(q, {brand,bot,page,lang,tagged}, status) {
  return q(`INSERT INTO ai_crawler_daily(day,brand,bot,page,lang,tagged,status)
    VALUES ((now() AT TIME ZONE 'Asia/Taipei')::date,$1,$2,$3,$4,$5,$6)
    ON CONFLICT(day,brand,bot,page,lang,tagged,status) DO UPDATE SET hits=ai_crawler_daily.hits+1`,
    [brand,bot,page,lang,tagged,status]);
}

async function report(q, from, to) {
  return (await q(`SELECT brand,bot,page,lang,tagged,status,sum(hits)::int hits,
    to_char(max(day),'YYYY-MM-DD') AS last_day FROM ai_crawler_daily
    WHERE day BETWEEN $1::date AND $2::date
    GROUP BY brand,bot,page,lang,tagged,status ORDER BY brand,bot,page,lang,tagged,status`,[from,to])).rows;
}

module.exports = { classify, record, report, refresh, SCHEMA_SQL };
