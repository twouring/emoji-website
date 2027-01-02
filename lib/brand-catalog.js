'use strict';

// The same local templates served by the brand hosts are the editorial source.
// Read their public fields once per locale, never fetch a live site or a user's page.
const fs = require('node:fs');
const path = require('node:path');
const { parseDocument, DomUtils: dom } = require('htmlparser2');
const { PLAN_PRICE_TWD, PLAN_SALE_ENDS_AT, planIsForSale } = require('./plans');
const pass = require('./stay-pass');

// One tariff table feeds the booking page, brand homepage and membership catalogue.
function hourlyOffers(lang) {
  const t = {
    zh: ['查詢時數與席位', '查看一般與尖峰價', ' 小時', '尖峰', '預約 NT$'],
    en: ['Check times and seats', 'View regular and peak prices', ' hrs', 'Peak', 'Book from NT$'],
    ja: ['利用時間と空席を確認', '通常・ピーク料金を見る', '時間', 'ピーク', '予約 NT$']
  }[lang];
  const items = pass.HOURS.map(h => {
    const plan = pass.planOf(h);
    const label = h + t[2] + ' · ' + t[3] + ' NT$' + pass.price(h, true).toLocaleString('en-US');
    return '<li><span>' + label + '</span><button type="button" class="sq-buy" data-plan="' + plan + '">' +
      t[4] + pass.price(h, false).toLocaleString('en-US') + '</button></li>';
  }).join('');
  return '<button type="button" class="sq-buy" data-hourly aria-haspopup="dialog">' + t[0] + '</button>' +
    '<details class="sq-hourly"><summary>' + t[1] + '</summary><ul class="sq-buylist">' + items + '</ul></details>';
}

function homeFile(slug, lang) {
  const name = slug === 'stay-square' ? 'stay-square-cis' : slug;
  return path.join(__dirname, '../public/brand-sites', lang === 'zh' ? '' : lang, name + '.html');
}

// Apply checkout availability and the actual amount on the home and booking pages.
function renderStaySales(html, lang, now = new Date()) {
  html = html.replace('<!-- stay-hourly -->', () => hourlyOffers(lang || 'zh'));
  if (!planIsForSale('founding_resident_month', now)) {
    html = html.replace(/<section class="ss-opening"[\s\S]*?<\/section>/, '');
  } else if (!planIsForSale('opening_unlimited', now)) {
    html = html.replace(/<article class="ss-opening__offer ss-opening__offer--day">[\s\S]*?<\/article>/, '')
      .replace(/<header class="ss-opening__head">[\s\S]*?<\/header>/,
        '<header class="ss-opening__head"><h2 id="opening-h">' +
        ({ en: 'Founding membership', ja: '創始レジデント会員', zh: '創始進駐會員' }[lang] || '創始進駐會員') + '</h2></header>');
  }
  return html.replace(/<button ([^>]*\bdata-plan="([\w-]+)"[^>]*)>([\s\S]*?)<\/button>/g, (_, attr, id, body) => {
    if (!planIsForSale(id, now)) return '';
    const price = PLAN_PRICE_TWD[id];
    return '<button ' + attr + ' data-price="' + price + '">' +
      body.replace(/NT\$[\d,]+/g, () => 'NT$' + price.toLocaleString('en-US')) + '</button>';
  }).replace('<script src="/sso-client.js"', '<script src="/brand-sites/stay-entry.js" defer></script>\n<script src="/sso-client.js"');
}

const tags = (root, tag) => dom.getElementsByTagName(tag, root.children);
const hasClass = (node, name) => (node.attribs.class || '').split(/\s+/).includes(name);
const one = (root, cls) => dom.findOne(node => hasClass(node, cls), root.children);
const text = node => dom.innerText(node).trim().replace(/\s+/g, ' ');
const lines = node => node.children.map(child => child.name === 'br' ? '\n' : dom.innerText(child)).join('').trim();
const facts = dl => tags(dl, 'dt').map(dt => ({ label: text(dt), value: lines(dom.nextElementSibling(dt)) }));

function business(doc, lang) {
  const place = tags(doc, 'script').filter(s => s.attribs.type === 'application/ld+json')
    .flatMap(s => { const data = JSON.parse(dom.textContent(s)); return data['@graph'] || data; })
    .find(node => node['@id']?.endsWith('/#place'));
  const site = tags(doc, 'link').find(node => node.attribs.rel === 'canonical').attribs.href;
  return { name: place.alternateName[lang === 'en' ? 1 : 0], title: place.name, site, hours: place.openingHoursSpecification?.[0] };
}

function dining(doc, lang, venue) {
  const { name, site, hours: { opens, closes } } = business(doc, lang);
  const visit = one(doc, 'bs-visit');
  const [hours, last] = facts(visit);
  // A broken template must not silently give the status and caption different times.
  if (!hours.value.includes(opens) || !hours.value.includes(closes)) throw new Error('Inconsistent business hours: ' + site);
  const policy = venue === 'CAFE' ? facts(one(doc, 'atc-about__facts')).slice(3)
    : facts(one(dom.getElementById('policy', doc.children), 'bs-facts')).slice(0, 2);
  const address = text(tags(visit, 'address')[0].children[0]);
  return { name, site, opens, closes, hours: hours.value, last, address, policy };
}

// Dining hours and menus are independent of the workspace sale window.
const restaurants = new Map();
function diningGuide(lang) {
  if (!restaurants.has(lang)) {
    const read = slug => parseDocument(fs.readFileSync(homeFile(slug, lang), 'utf8'));
    restaurants.set(lang, {
      cafe: dining(read('at-cafe'), lang, 'CAFE'),
      bar: dining(read('3am'), lang, 'BAR')
    });
  }
  return restaurants.get(lang);
}

function stay(doc, lang) {
  const { name, title: brandTitle, site } = business(doc, lang);
  const [address, hours] = facts(one(doc, 'ss-visit'));
  const areas = tags(doc, 'dialog').filter(d => hasClass(d, 'ss-area-dialog')).map(d => ({
    floor: Number(dom.findOne(n => n.attribs['data-stay-floor'], d.children).attribs['data-stay-floor']),
    name: text(tags(d, 'h2')[0]), intro: text(tags(d, 'p')[0]), facts: facts(d)
  }));
  const groups = [];
  for (const card of tags(doc, 'article')) {
    const buttons = tags(card, 'button').filter(b => b.attribs['data-plan']);
    if (!buttons.length) continue;
    const promo = hasClass(card, 'ss-opening__offer');
    const title = text(tags(card, promo ? 'h3' : 'h4')[0]);
    const notes = promo ? [text(tags(card, 'p').at(-1)), text(tags(card, 'strong')[0])]
      : tags(one(card, 'ss-plan__pts'), 'li').map(text);
    const plans = buttons.map(button => {
      const id = button.attribs['data-plan'];
      const action = text(tags(button, 'small')[0] || button);
      const label = promo
        ? (tags(button, 'small').length ? text(button.children[0]).split('NT$')[0].trim().replace(/\s*·$/, '') : '')
        : text(tags(button.parent, 'span')[0]);
      const peak = pass.price(pass.hoursOf(id), true);
      return { id, label, action, price: Number(button.attribs['data-price']), peak, until: PLAN_SALE_ENDS_AT[id] };
    });
    groups.push({ title, notes, plans });
  }
  return { name, title: brandTitle, site, hours: hours.value, address: address.value, areas, groups };
}

// Cache immutable template data, keyed by active sale windows so a cutoff never
// requires a new build or a process restart.
const cache = new Map();
function catalog(locale, now = new Date()) {
  const lang = ['en', 'ja'].includes(locale) ? locale : 'zh';
  const key = lang + ':' + Object.keys(PLAN_SALE_ENDS_AT).filter(id => planIsForSale(id, now)).join(',');
  if (!cache.has(key)) {
    const source = fs.readFileSync(homeFile('stay-square', lang), 'utf8');
    cache.set(key, {
      ...diningGuide(lang),
      stay: stay(parseDocument(renderStaySales(source, lang, now)), lang)
    });
  }
  return cache.get(key);
}

module.exports = { homeFile, renderStaySales, diningGuide, catalog };
