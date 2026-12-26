'use strict';

// 僅保留已知來源代碼。未標付費也可能是分享連結，不能據此推論推薦或到店。
const engines = new Map([
  ['chatgpt.com','chatgpt'], ['chat.openai.com','chatgpt'], ['www.chatgpt.com','chatgpt'],
  ['perplexity.ai','perplexity'], ['www.perplexity.ai','perplexity'],
  ['gemini.google.com','gemini'], ['copilot.microsoft.com','copilot'], ['claude.ai','claude']
]);
const codes = [...new Set(engines.values())];
const brands = new Map([['atcafe.emoji.tw','CAFE'], ['3am.emoji.tw','BAR'], ['staysquare.emoji.tw','STAY'], ['www.emoji.tw','EMOJI']]);
const page = /^\/(?:(?:en|ja|ko)(?:\/|$))?(?:(?:book|venue|photos|reserve|access|menu|space|system|index\.html)\/?)?$/;

const guide = path => /^\/en\/guides\/(cafes-for-work|breakfast|between-trains)\/?$/.exec(path)?.[1];

function referral(req) {
  const brand = brands.get(req.hostname);
  const h = req.headers, q = req.query;
  if (!brand || req.method !== 'GET' || (!page.test(req.path) && !(brand === 'EMOJI' && guide(req.path))) ||
      (h['sec-fetch-dest'] && h['sec-fetch-dest'] !== 'document') ||
      /bot|spider|crawl|preview|chatgpt-user|headless/i.test(h['user-agent'] || '') ||
      /prefetch/i.test([h.purpose,h['sec-purpose']].join(' '))) return null;
  if (['oppref','gclid','fbclid','msclkid','ttclid'].some(k => Object.hasOwn(q,k)) ||
      !/^(organic|referral|ai)?$/i.test(q.utm_medium ?? '') || Array.isArray(q.utm_medium)) return null;
  let engine;
  if (Object.hasOwn(q,'utm_source')) {
    if (typeof q.utm_source !== 'string') return null;
    const tag = q.utm_source.toLowerCase();
    engine = engines.get(tag) || (codes.includes(tag) && q.utm_medium ? tag : null);
  } else {
    try {
      const url = new URL(h.referer);
      if (url.protocol === 'https:') engine = engines.get(url.hostname);
    } catch { return null; }
  }
  return engine ? { brand, engine } : null;
}

const firstAI = src => codes.find(c => src === c + '|ai_referral|') || '';
const latestAI = value => codes.includes(value) ? value : '';
const SCHEMA_SQL = `CREATE TABLE IF NOT EXISTS ai_referral_daily (
  day DATE NOT NULL, brand TEXT NOT NULL, engine TEXT NOT NULL,
  visits INT NOT NULL DEFAULT 0, maps INT NOT NULL DEFAULT 0,
  PRIMARY KEY(day,brand,engine));
  ALTER TABLE booking_attribution ADD COLUMN IF NOT EXISTS latest_ai TEXT NOT NULL DEFAULT ''`;

function count(q, brand, engine, map = false) {
  return q(`INSERT INTO ai_referral_daily(day,brand,engine,visits,maps)
    VALUES ((now() AT TIME ZONE 'Asia/Taipei')::date,$1,$2,$3,$4)
    ON CONFLICT(day,brand,engine) DO UPDATE SET visits=ai_referral_daily.visits+excluded.visits,
      maps=ai_referral_daily.maps+excluded.maps`, [brand,engine,map ? 0 : 1,map ? 1 : 0]);
}

// 首次歸因，依到訪日、點擊日或訂單建立日統計。未經下單的現場客人另看 POS。
async function report(q, from, to, { PASS_SQL, DAY_PASSES }) {
  return (await q(`WITH tickets AS (${PASS_SQL}), stats AS (
    SELECT brand,engine,visits,maps,0 bookings,0 arrived,0 passes,0 used,0 revenue
    FROM ai_referral_daily WHERE day BETWEEN $1::date AND $2::date
    UNION ALL
    SELECT b.brand,b.source,0,0,1,(r.status='arrived')::int,0,0,0
    FROM booking_attribution b JOIN dining_reservations r ON r.id=b.ref_id
    WHERE b.medium='ai_referral' AND b.kind='table' AND r.deleted_at IS NULL
      AND b.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Taipei')
      AND b.created_at < (($2::date+1)::timestamp AT TIME ZONE 'Asia/Taipei')
    UNION ALL
    SELECT 'STAY',source,0,0,0,0,1,entered::int,value_twd FROM tickets
  ) SELECT brand,engine,sum(visits)::int visits,sum(maps)::int map_clicks,
      sum(bookings)::int bookings,sum(arrived)::int arrived,sum(passes)::int day_passes_paid,
      sum(used)::int day_passes_used,sum(revenue)::int paid_twd FROM stats
    WHERE engine=ANY($4::text[]) GROUP BY brand,engine ORDER BY brand,engine`,
  [from,to,DAY_PASSES,codes,'ai_referral'])).rows;
}

module.exports = { referral, firstAI, latestAI, brands, guide, count, report, SCHEMA_SQL };
