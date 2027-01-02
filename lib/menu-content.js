'use strict';
/* 菜單內容管理（KK 11/15）：POS 員工職稱含「內容管理員」（或「店長」）可在 POS 與 MCP 更新自己品牌的菜單品項與照片。
 * 本檔只放純邏輯（可單測）：權限判斷、單一品項編輯（部分更新、不動估清／份數這些 POS 即時欄位）、圖片解碼與 https 下載。
 * 讀寫資料庫在 server.js（patchMenu 鎖 menu 列）。 */
const https = require('node:https');
require('../public/menu-lib.js');
const ML = globalThis.MenuLib;
const { checkUrl } = require('./event-import');
const { sniffImageType, MAX_BYTES } = require('./social-upload');

const CONTENT_ROLE_RE = /內容管理員|店長/;
const canEditContent = role => CONTENT_ROLE_RE.test(String(role || ''));
/* 內容管理員 Email（系統設定 CONTENT_MANAGER_EMAILS，KK 11/22）：會員帳號（含 OAuth 服務帳號）只開菜單品項 API */
const CONTENT_API = /^\/api\/admin\/menu\/items(\/|$)/;
const isContentEmail = (email, list = process.env.CONTENT_MANAGER_EMAILS) =>
  !!email && String(list || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean).includes(String(email).trim().toLowerCase());
const err = (msg, status = 400) => Object.assign(Error(msg), { status });

/* 可編輯欄位（POS／MCP 白名單）；估清、剩餘份數、書籍欄位不在這裡（各有專用功能） */
const EDITABLE = ['zh', 'zh_cn', 'note_zh_cn', 'en', 'ja', 'ko', 'cat', 'price', 'emo', 'points', 'note', 'note_en', 'note_ja', 'note_ko', 'image', 'published', 'sort', 'available_from', 'available_to', 'alcohol', 'pos_only', 'custom_price', 'combo', 'options', 'auto_options', 'hours_from', 'hours_to', 'display_cat', 'combo_only'];
const LIVE = ['sold_out', 'sold_out_by', 'stock_day', 'stock_left'];

const LANGS = ['en', 'ja', 'ko'];
const ITEM_TEXT = [...LANGS, 'note_en', 'note_ja', 'note_ko'];
const textFields = venue => venue === 'STAY' ? [...ITEM_TEXT, 'zh_cn', 'note_zh_cn'] : ITEM_TEXT;
function checkFields(row, keys) {
  if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(k => !keys.includes(k))) {
    throw err('翻譯只能包含原品項識別及指定的多語欄位。');
  }
}
function updateText(target, row, fields) {
  let changed = false;
  for (const key of fields) {
    if (!Object.hasOwn(row, key)) continue;
    const max = key.startsWith('note_') ? 600 : 80;
    const value = ML.translationText(row[key], max);
    if (!value) throw err(`${key} 翻譯須為 1 至 ${max} 字的非空白純文字。`);
    target[key] = value;
    changed = true;
  }
  return changed;
}

// 群組及選項皆依現有中文鍵精確比對。先檢查原始資料，避免正規化時去重掩蓋歧義。
function patchOptions(existing, changes, group = true) {
  const key = group ? 'label' : 'zh';
  const allowed = group ? [key, ...LANGS, 'choices'] : [key, ...LANGS];
  const limit = group ? 6 : 12;
  if (!Array.isArray(changes) || !changes.length || changes.length > limit) throw err(`每次請指定 1 至 ${limit} 個${group ? '群組' : '選項'}。`);
  const seen = new Set();
  for (const patch of changes) {
    checkFields(patch, allowed);
    const name = patch[key];
    if (typeof name !== 'string' || !name.trim() || seen.has(name)) throw err('請提供不重複的群組或選項中文名稱。');
    seen.add(name);
    const matches = Array.isArray(existing) ? existing.filter(x =>
      (!group && typeof x === 'string' ? x : x?.[key]) === name) : [];
    if (matches.length !== 1) throw err('菜單群組或選項已改名、重複或不存在，請重新讀取菜單。', 409);
    let target = matches[0];
    if (typeof target === 'string') {
      // 舊版的零元選項只存中文名稱，第一次翻譯時才轉成物件。
      const index = existing.indexOf(target);
      existing[index] = target = { zh: name, add: 0 };
    }
    const updated = updateText(target, patch, LANGS);
    if (group && Object.hasOwn(patch, 'choices')) patchOptions(target.choices, patch.choices, false);
    else if (!updated) throw err('群組或選項至少須指定一項翻譯。');
  }
}

// 在 patchMenu 已鎖定的單份快照中逐筆驗證。僅修改 JSON 副本，全部成功才回傳一次存檔內容。
function translateItems(menuJson, translations, { venue, venues } = {}) {
  if (!Array.isArray(translations) || !translations.length || translations.length > 20) throw err('一次可翻譯 1 至 20 個品項。');
  const shop = venue || (Array.isArray(venues) && venues.length === 1 ? venues[0] : '');
  if (!ML.ITEM_VENUES.includes(shop) || (venues != null && (!Array.isArray(venues) || !venues.includes(shop)))) {
    throw err('只能翻譯自己品牌的品項。', 403);
  }
  let doc;
  try { doc = JSON.parse(menuJson); } catch { throw err('菜單格式無效。'); }
  if (!Array.isArray(doc?.items)) throw err('菜單格式無效。');
  const seen = new Set(), items = [];
  for (const row of translations) {
    checkFields(row, ['id', 'source_zh', ...textFields(shop), 'options_i18n']);
    if (typeof row.id !== 'string' || !row.id.trim() || seen.has(row.id)) throw err('品項 id 必填且不可重複。');
    seen.add(row.id);
    if (typeof row.source_zh !== 'string' || !row.source_zh.trim()) throw err('請提供品項原中文名稱 source_zh。');
    const matches = doc.items.filter(x => x?.id === row.id);
    if (!matches.length) throw err('找不到這個品項。', 404);
    if (matches.length > 1) throw err('品項 id 重複，無法確認更新目標。', 409);
    const item = matches[0];
    if (!ML.inVenue(item, shop)) throw err('只能翻譯自己品牌的品項。', 403);
    if (item.zh !== row.source_zh) throw err('原中文品名不符，請重新讀取菜單。', 409);
    const updated = updateText(item, row, textFields(shop));
    if (Object.hasOwn(row, 'options_i18n')) {
      if (item.cat === 'COMBO') throw err('套餐不支援自訂選項。');
      patchOptions(item.options, row.options_i18n);
    } else if (!updated) throw err('每個品項至少須指定一項翻譯。');
    items.push(item);
  }
  const json = ML.stringifyDoc(ML.touch(doc));
  const validated = ML.validateDoc(ML.parseMenuDoc(json));
  if (!validated.ok) throw err(validated.error);
  return { json, items };
}

function optionsView(raw) {
  return ML.normalizeOptions(raw).map(({ choices, ...group }) => ({
    ...group, choices: choices.map(({ add, ...choice }) => choice),
  }));
}

/* 圖片網址只收站內上傳路徑或 https（避免 javascript:／data: 等） */
function cleanImage(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (/^\/(ig-media|uploads)\/[A-Za-z0-9._\-/]+$/.test(s) && !s.includes('..')) return s;
  if (/^https:\/\/[^\s"'<>]+$/.test(s) && s.length <= 500) return s;
  throw err('照片網址格式不正確（請用上傳照片功能）。');
}

/* 單一品項新增／修改。input.id 有值＝修改（部分更新），沒有＝新增到 venue。venues＝這個帳號可改的品牌（null＝不限）。
 * 回 { json, item }；違規丟 { status } 錯誤 */
function editItem(menuJson, input, { venue, venues, now } = {}) {
  const b = input && typeof input === 'object' ? input : {};
  const doc = ML.parseMenuDoc(menuJson || '');
  const id = String(b.id || b.item_id || '').trim();
  const cur = id ? doc.items.find(x => x.id === id) : null;
  if (id && !cur) throw err('找不到這個品項。', 404);
  const own = Array.isArray(venues) && venues.length ? venues : null;
  if (cur && own && !own.includes(cur.venue)) throw err('只能修改自己品牌的品項。', 403);
  const target = cur ? cur.venue : String(venue || (own && own.length === 1 ? own[0] : '')).toUpperCase();
  if (Object.hasOwn(b, 'options_i18n')) {
    if (!cur) throw err('翻譯自訂選項需要現有品項 id。');
    checkFields(b, ['id', 'item_id', ...textFields(target), 'options_i18n']);
    if ((b.id !== undefined && b.id !== id) || (b.item_id !== undefined && b.item_id !== id)) throw err('品項 id 不符。');
    const { item_id, ...fields } = b;
    const out = translateItems(menuJson, [{ ...fields, id, source_zh: cur.zh }], { venue: venue || target, venues });
    return { json: out.json, item: ML.normalizeItem(out.items[0]), created: false };
  }
  if (!cur) {
    if (!ML.ITEM_VENUES.includes(target)) throw err('這個品牌沒有菜單品項（在咖啡、三點水、等等空間、約書旅才有）。');
    if (own && !own.includes(target)) throw err('只能新增到自己品牌。', 403);
  }
  const patch = {};
  for (const k of EDITABLE) if (b[k] !== undefined) patch[k] = b[k];
  if (b.combo_text !== undefined) patch.combo = ML.comboFromText(b.combo_text);
  if (b.options_text !== undefined) {
    patch.options = ML.optionsFromText(b.options_text);
    const bad = String(b.options_text).split('\n').map(x => x.trim()).filter(Boolean).length - patch.options.length;
    if (bad > 0) throw err('自訂選項有 ' + bad + ' 行看不懂：每行「名稱：選項A、選項B+加價」，名稱最多 6 字、至少 2 個選項、名稱不可重複。');
  }
  if (cur && patch.options !== undefined) patch.options = ML.preserveOptionTranslations(cur.options, patch.options);
  if (patch.auto_options !== undefined) patch.auto_options = !(patch.auto_options === false || patch.auto_options === 'false');
  if (patch.image !== undefined) patch.image = cleanImage(patch.image);
  if (patch.display_cat !== undefined) { patch.display_cat = String(patch.display_cat || '').trim().toUpperCase(); if (patch.display_cat && !ML.CATS.includes(patch.display_cat)) throw err('顯示分類無效：' + patch.display_cat); }   // 只影響菜單分組排序；空字串＝跟分類一樣
  for (const k of ['hours_from', 'hours_to']) if (patch[k] !== undefined) {   // 每日供應時段（台北 HH:MM，KK 11/22）：兩個都空＝不限；只給一個或格式錯回 400
    patch[k] = String(patch[k] ?? '').trim();
    if (patch[k] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(patch[k])) throw err('供應時段格式要是 HH:MM（例：11:00）。');
  }
  if (patch.cat !== undefined && !ML.CATS.includes(patch.cat)) throw err('分類無效：' + patch.cat);
  if (patch.cat === 'BOOK' && cur?.cat !== 'BOOK') throw err('書籍請用約書旅書冊（掃 ISBN）新增。');
  if (cur?.cat === 'BOOK' && patch.cat && patch.cat !== 'BOOK') throw err('書籍不能改成其他分類。');
  for (const k of ['price', 'emo', 'points', 'sort']) if (patch[k] !== undefined && !(Number.isFinite(Number(patch[k])) && Number(patch[k]) >= 0)) throw err(`${k} 必須是 0 以上的數字。`);
  for (const k of ['published', 'alcohol', 'pos_only', 'custom_price', 'combo_only']) if (patch[k] !== undefined) patch[k] = patch[k] === true || patch[k] === 'true';
  for (const k of ['zh', 'zh_cn', 'en', 'ja', 'ko']) if (patch[k] !== undefined) patch[k] = String(patch[k]).slice(0, 80);
  for (const k of ['note', 'note_zh_cn', 'note_en', 'note_ja', 'note_ko']) if (patch[k] !== undefined) patch[k] = String(patch[k]).slice(0, 600);
  const raw = { ...(cur || { published: false, cat: 'FOOD', sort: (Math.max(0, ...doc.items.filter(x => x.venue === target).map(x => Number(x.sort) || 0)) + 10) }), ...patch, venue: target };
  if (!cur) raw.id = undefined;
  if ((patch.hours_from !== undefined || patch.hours_to !== undefined) && (!!raw.hours_from !== !!raw.hours_to || (raw.hours_from && raw.hours_from === raw.hours_to))) throw err('供應時段要同時填開始與停售時間，且不能相同。');
  if (!raw.hours_from || !raw.hours_to) { delete raw.hours_from; delete raw.hours_to; }
  const item = ML.normalizeItem(raw);
  if (!item.zh) throw err('品名（中文）必填。');
  if (cur) for (const k of LIVE) item[k] = cur[k];
  if (cur && cur.cat === 'BOOK') Object.assign(item, { isbn: cur.isbn, barcode: cur.barcode, barcode_format: cur.barcode_format, author: cur.author, publisher: cur.publisher, list_price: cur.list_price, pub_date: cur.pub_date, stock_left: cur.stock_left });
  const next = ML.upsertItem(doc, item);
  next.items = next.items.map(x => (x.id === item.id ? item : x));
  ML.linkCombo(item, next.items);
  const v = ML.validateDoc(next);
  if (!v.ok) throw err(v.error);
  return { json: ML.stringifyDoc(next), item, created: !cur };
}

/* 編輯畫面／MCP 用的品項欄位（含照片、多語、說明；不含書籍內部欄位） */
const view = it => ({ id: it.id, venue: it.venue, cat: it.cat, zh: it.zh, en: it.en, ja: it.ja, ko: it.ko, ...(it.venue === 'STAY' && {zh_cn: it.zh_cn, note_zh_cn: it.note_zh_cn}), price: it.price, emo: it.emo, member_price: ML.HUB_PRICE_ON ? ML.memberPrice(it) : it.price, points: it.points, note: it.note, note_en: it.note_en, note_ja: it.note_ja, note_ko: it.note_ko, image: it.image, published: it.published, pos_only: it.pos_only, custom_price: it.custom_price, alcohol: it.alcohol, sort: it.sort, available_from: it.available_from, available_to: it.available_to, hours_from: it.hours_from || '', hours_to: it.hours_to || '', display_cat: it.display_cat || '', combo_only: !!it.combo_only, options_text: ML.optionsToText(it.options), options_i18n: optionsView(it.options), auto_options: it.auto_options !== false, combo_text: it.cat === 'COMBO' ? ML.comboToText(it.combo) : '', sold_out: ML.soldOutToday(it), stock_left: ML.stockLeft(it), shared: ML.isShared(it) });

/* base64（可含 data:image/...;base64, 前綴）→ { buffer, mimetype }；只收 JPEG／PNG／WebP、≤5MB，檔頭要對 */
function decodeImage(b64) {
  const s = String(b64 || '').replace(/^data:image\/[a-z+]+;base64,/i, '').replace(/\s+/g, '');
  if (!s || !/^[A-Za-z0-9+/=_-]+$/.test(s)) throw err('照片資料格式不正確。');
  const buffer = Buffer.from(s, 'base64');
  if (buffer.length > MAX_BYTES) throw err('照片要 5MB 以下。');
  const mimetype = sniffImageType(buffer.subarray(0, 12));
  if (!mimetype) throw err('只接受 JPEG、PNG 或 WebP 照片。');
  return { buffer, mimetype };
}

/* 從 https 網址下載照片（MCP 給的網址）：SSRF 檢查沿用活動匯入（擋私網、釘 IP），最多轉址 3 次、10 秒、5MB */
function getOnce(url, { address, family }, signal) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'GET', signal, headers: { 'user-agent': 'emoji-menu-content/1.0 (+https://www.emoji.tw)', accept: 'image/*' },
      lookup: (_h, o, cb) => (o && o.all ? cb(null, [{ address, family }]) : cb(null, address, family)) }, res => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400) { res.resume(); return resolve({ status, location: res.headers.location }); }
      const chunks = []; let size = 0;
      res.on('data', c => { size += c.length; if (size > MAX_BYTES) { res.destroy(); reject(err('照片要 5MB 以下。')); } else chunks.push(c); });
      res.on('end', () => resolve({ status, buffer: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject); req.end();
  });
}
async function fetchImage(raw, { resolve, request = getOnce, timeoutMs = 10000 } = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    let current = raw;
    for (let hop = 0; hop <= 3; hop++) {
      let target;
      try { target = await checkUrl(current, resolve ? { resolve } : {}); } catch (e) { throw err(e.message || '照片網址無法使用。'); }
      let r;
      try { r = await request(target.url, target, ctl.signal); } catch (e) { if (e.status) throw e; throw err(ctl.signal.aborted ? '下載照片逾時。' : '無法下載這個照片網址。'); }
      if (r.status >= 300 && r.status < 400) { if (!r.location || hop === 3) throw err('照片網址轉址過多。'); current = new URL(r.location, target.url).toString(); continue; }
      if (r.status !== 200) throw err(`照片網址回應 ${r.status}。`);
      const mimetype = sniffImageType(r.buffer.subarray(0, 12));
      if (!mimetype) throw err('這個網址不是 JPEG、PNG 或 WebP 照片（Google Drive 請用可直接下載的連結）。');
      return { buffer: r.buffer, mimetype };
    }
    throw err('照片網址轉址過多。');
  } finally { clearTimeout(timer); }
}

module.exports = { CONTENT_ROLE_RE, CONTENT_API, isContentEmail, canEditContent, EDITABLE, editItem, translateItems, view, cleanImage, decodeImage, fetchImage };
