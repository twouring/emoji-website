'use strict';

// The same local templates served by the brand hosts are the editorial source.
// Read their public fields once per locale, never fetch a live site or a user's page.
const fs = require('node:fs');
const path = require('node:path');
const { parseDocument, DomUtils: dom } = require('htmlparser2');
const { PLAN_PRICE_TWD, PLAN_SALE_ENDS_AT, planIsForSale } = require('./plans');
const pass = require('./stay-pass');
const { isFareAvailable } = require('./assigned');

// One tariff table feeds the booking page, brand homepage and membership catalogue.
const hourlyText = {
  zh: { choose:'選擇其他入場時間', prices:'查看一般與尖峰價', unit:' 小時', regular:'一般', peak:'尖峰', na:'不適用', book:'預約', loading:'查詢中…' },
  en: { choose:'Choose another check-in time', prices:'View regular and peak prices', unit:' hrs', regular:'Off-peak', peak:'Peak', na:'N/A', book:'Book from', loading:'Checking…' },
  ja: { choose:'別の入場日時を選ぶ', prices:'通常・ピーク料金を見る', unit:'時間', regular:'通常', peak:'ピーク', na:'対象外', book:'予約', loading:'確認中…' }
};
function hourlyInfo(lang, h) {
  const t = hourlyText[lang], duration = h + t.unit;
  const base = 'NT$' + pass.price(h, false).toLocaleString('en-US');
  const peak = isFareAvailable(h, true) ? pass.price(h, true) : null;
  const label = duration + ' · ' + t.peak + ' ' + (peak === null ? t.na : 'NT$' + peak.toLocaleString('en-US'));
  return { id:pass.planOf(h), duration, base, peak, label, action:t.book + ' ' + base };
}
function hourlyOffers(lang) {
  const t = hourlyText[lang], offers = pass.HOURS.map(h => hourlyInfo(lang, h));
  const items = offers.map(p =>
    '<button type="button" class="sq-buy" disabled data-state="loading" aria-haspopup="dialog" data-plan="' + p.id + '">' +
    '<b>' + p.duration + '</b><span data-rate></span><small data-status>' + t.loading + '</small></button>'
  ).join('');
  const rates = offers.map(p => '<li><span>' + p.label + '</span><b>' + t.regular + ' ' + p.base + '</b></li>').join('');
  return '<button type="button" class="sq-buy" data-hourly aria-haspopup="dialog">' + t.choose + '</button>' +
    '<div data-hourly-list>' + items + '</div>' +
    '<details class="sq-hourly"><summary>' + t.prices + '</summary><ul class="sq-buylist">' + rates + '</ul></details>';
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
  const prices = [];
  html = html.replace(/<button ([^>]*\bdata-plan="([\w-]+)"[^>]*)>([\s\S]*?)<\/button>/g, (_, attr, id, body) => {
    if (!planIsForSale(id, now)) return '';
    const price = PLAN_PRICE_TWD[id];
    prices.push(price);
    return '<button ' + attr + ' data-price="' + price + '">' +
      body.replace(/NT\$[\d,]+/g, () => 'NT$' + price.toLocaleString('en-US')) + '</button>';
  }).replace('<script src="/sso-client.js"', '<script src="/brand-sites/stay-entry.js" defer></script>\n<script src="/sso-client.js"')
    // Refresh the all-hours controller and self-service copy together.
    .replace(/\/brand-sites\/(?:stay-entry\.js|stay-square-shop\.js|stay-square-cis\.css)(?=")/g, '$&?v=stay-self-service-20270102');
  // Offer cutoffs apply to search metadata at the same instant as the buttons.
  // Use the amount charged at checkout, including the first subscription payment.
  if (!prices.length) return html;
  const money = value => 'NT$' + value.toLocaleString('en-US');
  return html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (script, json) => {
    const node = JSON.parse(json);
    if (node['@type'] !== 'LocalBusiness') return script;
    node.priceRange = money(Math.min(...prices)) + '–' + money(Math.max(...prices));
    return '<script type="application/ld+json">' + JSON.stringify(node).replaceAll('<', '\\u003c') + '</script>';
  });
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
      const hours = pass.hoursOf(id);
      if (hours) {
        const { label, action, peak } = hourlyInfo(lang, hours);
        return { id, label, action, price: Number(button.attribs['data-price']), peak };
      }
      const action = text(tags(button, 'small')[0] || button);
      const label = promo
        ? (tags(button, 'small').length ? text(button.children[0]).split('NT$')[0].trim().replace(/\s*·$/, '') : '')
        : text(tags(button.parent, 'span')[0]);
      return { id, label, action, price: Number(button.attribs['data-price']), until: PLAN_SALE_ENDS_AT[id] };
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
