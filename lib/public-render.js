'use strict';
/**
 * 官網公開內容伺服器端渲染（取代瀏覽器端 fetch('/api/public')）：
 * - renderHome：首頁公告、近期活動、最新消息 + 活動 ItemList JSON-LD
 * - renderSpace：空間文案（Markdown → 消毒 HTML）、CMS 圖片、在咖啡／三點水菜單 + 餐廳菜單 JSON-LD
 * - buildSitemap：靜態 sitemap 加上公開活動頁
 * 純函式，只吃 snapshot = { events, updates, content }（與 /api/public 同來源的原始列），無 DB 依賴。
 */
const sanitizeHtml = require('sanitize-html');
const marked = require('../public/vendor/marked.js');
require('../public/menu-lib.js');
const MenuLib = globalThis.MenuLib;
const { localizeEvent } = require('./events');
const { publicContent, publicEventCopy } = require('./public-copy');
const { resolveFloorMarkdown, resolveSpaceImage } = require('./space-content');

const SITE_ORIGIN = 'https://www.emoji.tw';
const ADDRESS = '台北市中正區重慶南路一段 11 號';
const ORG_NAME = '言文字・台灣人才聚落';
const PUBLIC_STATUS = ['預告', '報名中'];
const LANGS = ['zh', 'en', 'ja'];
const EMPTY_MENU = { zh: '目前尚未提供菜單資料。', en: 'Menu coming soon.', ja: 'メニュー準備中。', ko: '메뉴 준비 중입니다.' };
const TIME_TBD = { zh: '時間待定', en: 'Time TBD', ja: '日時未定' };
const DETAILS = { zh: '詳細內容', en: 'Details', ja: '詳細' };
const VENUE_SCHEMA = {
  CAFE: { type: 'CafeOrCoffeeShop', id: 'https://atcafe.emoji.tw/#place', name: { zh: '在咖啡 at cafe', en: 'at cafe', ja: '在咖啡 at cafe', ko: 'at cafe' }, path: '/at-cafe' },
  BAR: { type: 'BarOrPub', id: 'https://3am.emoji.tw/#place', name: { zh: '三點水 3AM', en: '3AM', ja: '三點水 3AM' }, path: '/3am' },
};

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const langOf = lang => (LANGS.includes(lang) ? lang : 'zh');
const baseOf = lang => (lang === 'zh' ? '' : '/' + lang);
const jsonLd = schema => `<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>`;
const injectHead = (html, schema) => (schema ? html.replace('</head>', `${jsonLd(schema)}\n</head>`) : html);

function normalizeSnapshot(snapshot) {
  const s = snapshot && typeof snapshot === 'object' ? snapshot : {};
  return {
    events: Array.isArray(s.events) ? s.events : [],
    updates: Array.isArray(s.updates) ? s.updates : [],
    content: s.content && typeof s.content === 'object' ? s.content : {},
    partners: Array.isArray(s.partners) ? s.partners : [],
  };
}

/** 公開活動（預告／報名中、visibility=public），依語系在地化並套品牌文案 */
function publicEvents(events, lang) {
  return events
    .filter(e => e && e.visibility === 'public' && PUBLIC_STATUS.includes(e.status))
    .map(e => publicEventCopy(localizeEvent(e, lang)));
}

function eventUrl(event, lang) {
  return event.slug ? `${baseOf(lang)}/events/${encodeURIComponent(event.slug)}` : '';
}

/* ---------- Markdown → 消毒 HTML（允許圖片與基本排版，無 script／事件屬性） ---------- */
function markdownHtml(md) {
  const raw = String(md || '').trim();
  if (!raw) return '';
  return sanitizeHtml(marked.parse(raw), {
    allowedTags: ['p', 'br', 'h1', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'blockquote', 'ul', 'ol', 'li', 'a', 'img', 'figure', 'figcaption', 'hr', 'pre', 'code', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    allowedAttributes: { a: ['href', 'title'], img: ['src', 'alt', 'width', 'height', 'loading'], ol: ['start'] },
    allowedSchemes: ['https', 'http', 'mailto', 'tel'],
    allowProtocolRelative: false,
    transformTags: {
      a: (tag, attrs) => ({ tagName: 'a', attribs: /^https?:\/\//.test(attrs.href || '') ? { ...attrs, target: '_blank', rel: 'noopener noreferrer' } : attrs }),
      img: (tag, attrs) => ({ tagName: 'img', attribs: { ...attrs, alt: String(attrs.alt || '').slice(0, 300), loading: 'lazy' } }),
    },
    exclusiveFilter: frame => frame.tag === 'img' && !frame.attribs.src,
  });
}


/* ---------- 合作夥伴（首頁 #our-partners；無夥伴則整區隱藏） ---------- */
function partnersHtml(partners) {
  return partners.map(p => {
    const logo = p.logo_url ? `<img src="${esc(p.logo_url)}" alt="${esc(p.name)}" loading="lazy" decoding="async">` : `<span class="partner-name">${esc(p.name)}</span>`;
    const inner = `${logo}${p.logo_url ? `<span class="partner-name">${esc(p.name)}</span>` : ''}`;
    return /^https?:\/\//.test(p.url || '')
      ? `<a class="partner-card" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer" title="${esc(p.description || p.name)}">${inner}</a>`
      : `<div class="partner-card" title="${esc(p.description || p.name)}">${inner}</div>`;
  }).join('');
}

function renderPartners(html, partners) {
  if (!partners.length) return html;
  return html
    .replace('<div id="our-partners-list" class="partner-grid"></div>', `<div id="our-partners-list" class="partner-grid">${partnersHtml(partners)}</div>`)
    .replace(/<section id="our-partners"\s+hidden/, '<section id="our-partners"');
}

/* ---------- 首頁 ---------- */
function agendaRow(lang, date, title, meta, body, href = '') {
  const label = esc(title);
  const heading = href ? `<a href="${esc(href)}">${label}</a>` : label;
  const [day, time] = String(date || '').split(' ');
  return `<article class="vl-entry">
    <div class="vl-entry__date">${esc(day || TIME_TBD[lang])}${time ? `<span>${esc(time)}</span>` : ''}</div>
    <div><h4>${heading}</h4>${meta ? `<p>${esc(meta)}</p>` : ''}</div>
    ${body ? `<details><summary aria-label="${DETAILS[lang]} · ${label}"></summary><p>${esc(body)}</p></details>` : ''}
  </article>`;
}

/** 近期公開活動 ItemList（活動頁本身另有完整 Event JSON-LD） */
function eventsJsonLd(events, lang) {
  if (!events.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: { zh: '近期活動', en: 'Upcoming events', ja: '近日のイベント' }[lang],
    itemListElement: events.map((e, i) => {
      const url = SITE_ORIGIN + (eventUrl(e, lang) || baseOf(lang) + '/events');
      const item = {
        '@type': 'Event',
        name: String(e.title || ''),
        url,
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        eventStatus: 'https://schema.org/EventScheduled',
        location: { '@type': 'Place', name: String(e.location || ORG_NAME), address: ADDRESS },
        organizer: { '@type': 'Organization', name: ORG_NAME, url: SITE_ORIGIN },
      };
      if (e.description) item.description = String(e.description).replace(/\s+/g, ' ').trim().slice(0, 300);
      if (e.starts_at_iso) item.startDate = `${e.starts_at_iso}:00+08:00`;
      if (e.ends_at_iso) item.endDate = `${e.ends_at_iso}:00+08:00`;
      const { lowestTicketPrice, offerValidFrom } = require('./event-tickets');
      const offerPrice = lowestTicketPrice(e.tickets || []);
      if (offerPrice > 0 && e.status === '報名中') {
        item.offers = { '@type': 'Offer', price: offerPrice, priceCurrency: 'TWD', availability: 'https://schema.org/InStock', url };
        const validFrom = offerValidFrom(e.tickets, e.created_at);
        if (validFrom) item.offers.validFrom = validFrom;
      }
      return { '@type': 'ListItem', position: i + 1, item };
    }),
  };
}

function renderHome(html, snapshot, lang) {
  lang = langOf(lang);
  const snap = normalizeSnapshot(snapshot);
  const content = publicContent(snap.content);
  const events = publicEvents(snap.events, lang);
  const updates = snap.updates.slice(0, 5);
  let out = String(html);
  const notice = String(content.home_notice || '').trim();
  if (notice) out = out.replace(/(<div id="site-notice")\s+hidden([^>]*>)<\/div>/, (_, open, rest) => `${open}${rest}${esc(notice)}</div>`);
  if (events.length) out = out
    .replace('<div id="news-events-list"></div>', `<div id="news-events-list">${events.map(e => agendaRow(lang, e.starts_at, e.title, e.location, e.description, eventUrl(e, lang))).join('')}</div>`)
    .replace(/<div id="news-events"\s+hidden>/, '<div id="news-events">');
  if (updates.length) out = out
    .replace('<div id="news-updates-list"></div>', `<div id="news-updates-list">${updates.map(u => agendaRow(lang, u.published_at, u.title, u.type, u.content)).join('')}</div>`)
    .replace(/<div id="news-updates"\s+hidden>/, '<div id="news-updates">');
  if (events.length || updates.length) out = out.replace(/<section id="news"\s+hidden/, '<section id="news"');
  out = renderPartners(out, snap.partners);
  return injectHead(out, eventsJsonLd(events, lang));
}

/* ---------- 空間／品牌頁 ---------- */
// The brand pages and the member card share the public menu snapshot, category
// mapping, translations, combo choices, prices and visibility rules.
function venueMenu(items, venue, lang) {
  const venueItems = MenuLib.sortItems(MenuLib.forVenue(items, venue));
  const cafe = venue === 'CAFE';
  const policy = venueItems.length && LANGS.includes(lang)
    ? require('./brand-catalog').diningGuide(lang)[cafe ? 'cafe' : 'bar'].policy
    : undefined;
  return MenuLib.renderMenuHtml(cafe ? cafeWebItems(venueItems) : venueItems, lang, EMPTY_MENU[lang], cafe ? CAFE_WEB_LABELS : undefined, policy);
}
function brandMenu(snapshot, venue, lang) {
  return venueMenu(menuItems(publicContent(normalizeSnapshot(snapshot).content)), venue, langOf(lang));
}

function menuItems(content) {
  if (!content.menu) return [];
  return MenuLib.sortItems(MenuLib.publishedOnly(MenuLib.parseMenuDoc(content.menu)));
}

function itemName(item, lang) {
  if (lang === 'en') return item.en || item.zh;
  if (lang === 'ja') return item.ja || item.zh;
  if (lang === 'ko') return item.ko || item.zh;
  return item.zh;
}

// 官網專用投影；不改 POS 品項、分類或點餐資料。
const CAFE_WEB_LABELS = {
  JAPANESE: { zh: '喫茶飯食・飯糰與定食', en: 'Kissa Rice · Onigiri & Set Meals', ja: '喫茶ご飯・おにぎりと定食', ko: '킷사 식사 · 주먹밥과 정식' },
  BREAD: { zh: '慢食餐盤・三明治與可頌', en: 'Slow Plates · Sandwiches & Croissants', ja: 'ゆっくりプレート・サンドとクロワッサン', ko: '슬로 플레이트 · 샌드위치와 크루아상' },
  TEATIME: { zh: '喫茶輕點・貝果與烤點', en: 'Kissa Bites · Bagels & Bakes', ja: '喫茶の軽食・ベーグルと焼きもの', ko: '킷사 간식 · 베이글과 구움과자' },
  COMBO: { zh: '慢享套餐', en: 'Slow Sets', ja: 'ゆっくりセット', ko: '슬로 세트' },
  DESSERT: { zh: '午後甘味・甜點', en: 'Afternoon Sweets · Desserts', ja: '午後の甘味・デザート', ko: '오후의 달콤함 · 디저트' },
  COFFEE: { zh: '喫茶飲品', en: 'Kissa Drinks', ja: '喫茶ドリンク', ko: '킷사 음료' },
};
const CAFE_WEB_ORDER = Object.keys(CAFE_WEB_LABELS);
function cafeWebItems(items) {
  return items.map(it => {
    let cat = it.cat;
    if (cat === 'BREAD') cat = /貝果/.test(it.zh) ? 'TEATIME' : 'BREAD';
    else if (['COFFEE', 'TEA', 'BEVERAGE', 'KISSA', 'SPARKLING'].includes(cat)) cat = 'COFFEE';
    else if (!['DESSERT', 'COMBO', 'JAPANESE'].includes(cat)) return { ...it }; // 未知分類保留原本顯示
    return { ...it, display_cat: cat, _webSubCat: ['DESSERT', 'COFFEE'].includes(cat) ? MenuLib.shownCat(it) : '' };
  }).sort((a, b) => {
    const rank = it => { const i = CAFE_WEB_ORDER.indexOf(MenuLib.shownCat(it)); return i < 0 ? CAFE_WEB_ORDER.length : i; };
    const drinks = ['COFFEE', 'TEA', 'BEVERAGE', 'KISSA', 'SPARKLING'];
    const subRank = it => {
      const i = drinks.indexOf(it._webSubCat);
      return i < 0 ? drinks.length : i;
    };
    return rank(a) - rank(b) || (a.display_cat === 'COFFEE' && b.display_cat === 'COFFEE' ? subRank(a) - subRank(b) : 0) || (a.sort - b.sort) || a.zh.localeCompare(b.zh, 'zh-Hant');
  });
}

/** 餐廳 + hasMenu（分類 MenuSection → MenuItem/Offer），只用已發布品項 */
function menuJsonLd(items, venue, lang) {
  const venueItems = MenuLib.sortItems(MenuLib.forVenue(items, venue));
  const list = venue === 'CAFE' ? cafeWebItems(venueItems) : venueItems;
  const v = VENUE_SCHEMA[venue];
  if (!list.length || !v) return null;
  const sections = [];
  for (const it of list) {
    const shown = MenuLib.shownCat(it);
    let sec = sections.find(s => s.cat === shown);
    if (!sec) { sec = { cat: shown, items: [] }; sections.push(sec); }
    sec.items.push(it);
  }
  const url = SITE_ORIGIN + baseOf(lang) + v.path;
  return {
    '@context': 'https://schema.org',
    '@type': v.type,
    '@id': v.id, // 與品牌站頁首 JSON-LD 同一實體（答案引擎合併店家資訊與菜單）
    name: v.name[lang] || v.name.zh,
    url,
    address: { '@type': 'PostalAddress', streetAddress: ADDRESS, addressLocality: '台北市', addressCountry: 'TW' },
    servesCuisine: venue === 'CAFE' ? ['Brunch', 'Coffee', 'Japanese'] : ['Japanese', 'Izakaya'],
    hasMenu: {
      '@type': 'Menu',
      name: { zh: '菜單', en: 'Menu', ja: 'メニュー', ko: '메뉴' }[lang],
      inLanguage: lang === 'zh' ? 'zh-Hant' : lang,
      hasMenuSection: sections.map(sec => {
        const label = (venue === 'CAFE' && CAFE_WEB_LABELS[sec.cat]) || MenuLib.catLabelOf(sec.cat, venue) || { zh: sec.cat, en: sec.cat, ja: sec.cat };
        return {
          '@type': 'MenuSection',
          name: label[lang] || label.zh,
          hasMenuItem: sec.items.map(it => {
            const note = (lang !== 'zh' && it['note_' + lang]) || it.note;
            const mi = { '@type': 'MenuItem', name: itemName(it, lang) };
            if (note) mi.description = note;
            if (it.image) mi.image = /^https?:\/\//.test(it.image) ? it.image : SITE_ORIGIN + it.image;
            if (!it.custom_price && Number(it.price) >= 0) mi.offers = { '@type': 'Offer', price: Number(it.price), priceCurrency: 'TWD' };
            return mi;
          }),
        };
      }),
    },
  };
}

function swapImage(html, selectorAttr, url, { clearCaption = false } = {}) {
  if (!url) return html;
  const re = new RegExp(`(<figure[^>]*${selectorAttr}[^>]*>\\s*)<img\\b([^>]*)>(\\s*<figcaption>[\\s\\S]*?</figcaption>)?`);
  return html.replace(re, (m, open, attrs, caption) => {
    const next = attrs
      .replace(/\s+src="[^"]*"/, ` src="${esc(url)}"`)
      .replace(/\s+width="[^"]*"/, '')
      .replace(/\s+height="[^"]*"/, '');
    const cap = caption ? (clearCaption ? caption.replace(/<figcaption>[\s\S]*?<\/figcaption>/, '<figcaption></figcaption>') : caption) : '';
    return `${open}<img${next}>${cap}`;
  });
}

/* 三點水官網「今晚的套餐」（Sam 12/8）：直接讀 POS 菜單的 COMBO 品項（已發布、未估清），
 * 套餐沒照片時用第一個選項的單點照片；內容依 combo（或 combo_text）列出。沒有套餐就整區隱藏。 */
function combosHtml(items, venue, lang) {
  const pick = (it, k) => (lang === 'en' && it[k + '_en']) || (lang === 'ja' && it[k + '_ja']) || it[k] || '';
  const name = it => (lang === 'en' && it.en) || (lang === 'ja' && it.ja) || it.zh;
  const pool = MenuLib.forVenue(items, venue);
  const combos = pool.filter(it => it.cat === 'COMBO' && !MenuLib.soldOutToday(it));   // sold_out 存的是估清日期，只有今天才算售完
  if (!combos.length) return '';
  return combos.map(it => {
    const slots = (it.combo && it.combo.length) ? it.combo : MenuLib.comboFromText(it.combo_text || '');
    const first = slots[0] && slots[0].choices && slots[0].choices.find(c => !c.none);
    const target = first ? MenuLib.comboTarget(first, pool, venue) : null;
    // 優先用第一個選項的實拍單點照（套餐圖常是插畫）；沒有才用套餐圖
    const img = (target && target.image) || it.image || '';
    const rows = slots.map(sl => {
      const ch = (sl.choices || []).filter(c => !c.none).map(c => {
        const m = MenuLib.comboTarget(c, pool, venue);
        const n = (m && name(m)) || c.zh;
        return esc(n) + (c.add ? `<span class="tam-combo__add">+NT$${esc(c.add)}</span>` : '');
      });
      return `<li><b>${esc(sl.label)}</b><span>${ch.join('<i aria-hidden="true">／</i>')}</span></li>`;
    }).join('');
    return `<article class="tam-combo">` +
      (img ? `<div class="tam-combo__img"><img src="${esc(MenuLib.accelImage(img, 720))}" alt="${esc(name(it))}" loading="lazy" decoding="async"></div>` : '') +
      `<div class="tam-combo__body"><h3>${esc(name(it))}</h3>` +
      (lang !== 'en' && it.en ? `<p class="tam-combo__en">${esc(it.en)}</p>` : '') +
      `<p class="tam-combo__price">NT$${esc(Number(it.price).toLocaleString('en-US'))}</p>` +
      (pick(it, 'note') ? `<p class="tam-combo__note">${esc(pick(it, 'note'))}</p>` : '') +
      (rows ? `<ul class="tam-combo__list">${rows}</ul>` : '') +
      `</div></article>`;
  }).join('');
}

/**
 * @param {string} html 已組裝 header／footer 的頁面
 * @param {object|null} snapshot { events, updates, content }
 * @param {'zh'|'en'|'ja'|'ko'} lang
 * @param {'space'|'at-cafe'|'3am'|'stay-square'} [page] 決定附加哪一家的菜單 JSON-LD
 */
function renderSpace(html, snapshot, lang, page, now = new Date()) {
  if (page === 'stay-square') html = require('./brand-catalog').renderStaySales(html, lang, now);
  lang = lang === 'ko' && page === 'at-cafe' ? 'ko' : langOf(lang);
  const snap = normalizeSnapshot(snapshot);
  const content = publicContent(snap.content);
  let out = String(html);
  out = swapImage(out, 'id="media-hero"', resolveSpaceImage(content, 'hero'), { clearCaption: true });
  for (const f of [1, 2, 3, 4]) {
    const body = markdownHtml(resolveFloorMarkdown(content, f, lang));
    out = out.replace(new RegExp(`<div class="md-content" data-md="${f}"></div>`), body
      ? `<div class="md-content" data-md="${f}">${body}</div>`
      : `<div class="md-content" data-md="${f}" hidden></div>`);
    out = swapImage(out, `data-image="${f}"`, resolveSpaceImage(content, f));
  }
  const items = menuItems(content);
  for (const venue of ['CAFE', 'BAR']) {
    if (!out.includes('data-menu="' + venue + '"')) continue;
    const menu = venueMenu(items, venue, lang);
    out = out.split(`<div data-menu="${venue}"></div>`).join(`<div data-menu="${venue}">${menu}</div>`);
  }
  if (out.includes('<div class="tam-combos" data-combos="BAR"></div>')) {
    const combos = combosHtml(items, 'BAR', lang);
    out = combos
      ? out.replace('<div class="tam-combos" data-combos="BAR"></div>', `<div class="tam-combos" data-combos="BAR">${combos}</div>`)
      : out.replace(/<section class="tam-food"[\s\S]*?<\/section>\n/, '').split('href="#food"').join('href="#menu"');   // 沒套餐時導覽「套餐」改跳菜單
  }
  const schemaVenue = page === 'at-cafe' ? 'CAFE' : page === '3am' ? 'BAR' : null;
  const schema = schemaVenue ? menuJsonLd(items, schemaVenue, lang) : null;
  // 子品牌站（atcafe／3am.emoji.tw）頁首已有商家 JSON-LD（tools/build-brand-sites.py）：菜單掛到同一個 @id，網址用子網域，
  // 搜尋引擎合併成一個商家，不會在同一頁出現兩家同名店
  const brand = /"@id": ?"(https:\/\/[a-z0-9]+\.emoji\.tw\/)#place"/.exec(out);
  if (schema && brand && schema['@id'] === brand[1] + '#place') schema.url = brand[1] + (lang === 'zh' ? '' : lang);
  return injectHead(out, schema);
}

/* ---------- sitemap ---------- */
function taipeiToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function buildSitemap(staticXml, events, today = taipeiToday()) {
  const xml = String(staticXml || '');
  const slugs = (Array.isArray(events) ? events : [])
    .filter(e => e && e.slug && e.visibility === 'public' && PUBLIC_STATUS.includes(e.status))
    .map(e => encodeURIComponent(e.slug));
  const seen = new Set();
  const entries = [];
  for (const slug of slugs) {
    if (seen.has(slug)) continue;
    seen.add(slug);
    for (const pre of ['', '/en', '/ja']) {
      const loc = `${SITE_ORIGIN}${pre}/events/${slug}`;
      if (xml.includes(`<loc>${loc}</loc>`)) continue;
      entries.push(`  <url>\n    <loc>${esc(loc)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>0.7</priority>\n  </url>`);
    }
  }
  if (!entries.length || !xml.includes('</urlset>')) return xml;
  return xml.replace('</urlset>', `${entries.join('\n')}\n</urlset>`);
}

module.exports = {
  renderPartners, renderHome, renderSpace, brandMenu, combosHtml, markdownHtml, menuJsonLd, eventsJsonLd, buildSitemap, taipeiToday, EMPTY_MENU, publicEvents };
