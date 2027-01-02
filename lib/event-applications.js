'use strict';
const { quoteVenueFee, quoteZoneFee, quoteStayHire, stayHireTimeError, stayCateringTimeError, STAY_ZONES, STAY_CATERING, STAY_EQUIPMENT, HIRE_ZONES, hireZone, zoneSlotHours, restBookHireError, SLOT_HOURS, MEMBER_VENUES, STAY_ZONE_HIRE, REST_BOOK_HIRE } = require('./venue-fees');

/** 不含帳密的 HTTP(S) 網址（2000 字內）→ 正規化字串；否則回 ''。 */
function safeHttpUrl(raw) {
  try {
    if (typeof raw !== 'string' || raw.length > 2000) return '';
    const url = new URL(raw);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

// 空間（代碼 → 中文名）；前台表單、通知信與檔期 API 共用。4F 保留給既有資料與檔期判斷，會員申請只開放 MEMBER_VENUES。
const VENUES = { '3F': '等等空間共享活動區', '4F': '等等空間休憩區', '2F': '約書旅交誼廳', '1F': '在咖啡／三點水餐飲空間' };
const venueLabel = code => VENUES[code] || VENUES['3F'];
/** 申請的場地文字（含等等空間分區，例：等等空間共享活動區｜A+B）：通知信、活動地點共用。 */
const applicationVenueText = a => {
  const z = a.zone && hireZone(a.zone);
  if (!z) return venueLabel(a.venue);
  return z.venue === '3F' ? venueLabel('3F') + '｜' + z.zh : z.zh;   // 約書旅交誼廳／在咖啡、三點水包場直接寫品牌名
};
/** 分區包場的時段數（結束−開始，除以該區時段長度：等等空間與交誼廳 3 小時、一樓 2 小時）。 */
// 等等空間分區在 3 小時版上線前送出的申請以 2 小時為一時段（Sam 2026-12-21 改 3 小時）；舊單顯示與對帳仍用 2 小時換算。
const STAY_SLOT_3H_FROM = Date.parse('2026-12-21T21:45:00+08:00');
// 部署期間新舊版並存：時長只整除 2 小時（2/4/8h）必為舊單、只整除 3 小時（3/9h）必為新單；兩者皆整除（6/12h）才依送件時間判斷。
const slotHoursOf = a => {
  if (!STAY_ZONES[a.zone] || STAY_ZONES[a.zone].hours) return zoneSlotHours(a.zone);  // E 貓咪會議室按小時計（KK 2027-01-02）
  const h = (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 3600e3;
  if (h % 3 !== 0 && h % 2 === 0) return 2;
  if (h % 3 === 0 && h % 2 !== 0) return 3;
  return a.created_at && Date.parse(a.created_at) < STAY_SLOT_3H_FROM ? 2 : 3;
};
const zoneSlots = a => Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / (slotHoursOf(a) * 3600e3));
/** 活動地點文字 → 佔用的空間代碼。
 *  ponytail: 由地點文字推斷；寫不出樓層（例如只填地址的全棟活動）視為佔用全部空間。要精確就替 events 加 venues 欄位。 */
function venuesOfLocation(location) {
  const text = String(location || ''), hit = [];
  for (const [code, re] of [['1F', /一樓|1\s*F|1\s*樓|咖啡餐酒館|在咖啡|三點水/i], ['2F', /二樓|2\s*F|2\s*樓|交誼廳/i], ['3F', /三樓|3\s*F|3\s*樓|等等空間共享活動區/i], ['4F', /閣樓|四樓|4\s*F|4\s*樓|等等空間休憩區/i]])
    if (re.test(text)) hit.push(code);
  return hit.length ? hit : Object.keys(VENUES);
}

/** 等等空間包場加購欄位 → { catering:''|'buffet'|'set', alcohol, outside_food, equipment:[…] }。 */
function parseStayAddons(body) {
  const catering = body.catering == null ? '' : body.catering;
  if (typeof catering !== 'string' || (catering && !Object.prototype.hasOwnProperty.call(STAY_CATERING, catering))) return { error: '請選擇餐飲方案。' };
  for (const k of ['alcohol', 'outside_food']) if (body[k] != null && typeof body[k] !== 'boolean') return { error: '加購選項格式不正確。' };
  const equipment = body.equipment == null ? [] : body.equipment;
  if (!Array.isArray(equipment) || equipment.length > 10 || equipment.some(x => typeof x !== 'string' || !Object.prototype.hasOwnProperty.call(STAY_EQUIPMENT, x))) return { error: '設備選項不正確。' };
  return { value: { catering, alcohol: !!(catering && body.alcohol), outside_food: !!body.outside_food, equipment: [...new Set(equipment)] } };
}
/** 加購內容的中文摘要（通知信、後台用）。 */
function addonsText(a) {
  const x = a && a.addons;
  if (!x) return '';
  const parts = [];
  if (x.catering) parts.push(`餐飲：${STAY_CATERING[x.catering].zh}（${x.alcohol ? '有酒精' : '無酒精'}）× ${a.attendees} 人`);
  if (x.outside_food) parts.push(`自帶外食：清潔費 × ${a.attendees} 人`);
  if (x.equipment && x.equipment.length) parts.push('設備：' + x.equipment.map(k => STAY_EQUIPMENT[k].zh).join('、'));
  return parts.join('\n');
}

function normalizeEventApplication(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: '申請資料格式不正確。' };
  const fields = {
    community_name: [120, '社群名稱'], contact_name: [80, '聯絡人'],
    contact_email: [254, 'Email'], contact_phone: [40, '電話', true],
    title: [160, '活動名稱'], description: [5000, '活動內容'],
    requirements: [2000, '場地與設備需求', true],
  };
  const value = {};
  for (const [key, [max, label, optional]] of Object.entries(fields)) {
    const raw = body[key] ?? '';
    if (typeof raw !== 'string' || raw.includes('\0')) return { error: `${label}格式不正確。` };
    const text = raw.trim();
    if (!text && !optional) return { error: `請填寫${label}。` };
    if (text.length > max) return { error: `${label}請勿超過 ${max} 字。` };
    value[key] = text;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.contact_email)) return { error: '請填寫有效的 Email。' };
  for (const key of ['starts_at', 'ends_at']) {
    const raw = body[key];
    if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw))
      return { error: '請填寫完整的開始與結束時間（台灣時間）。' };
    const date = new Date(`${raw}:00+08:00`);
    if (!Number.isFinite(+date) || new Date(+date + 8 * 3600000).toISOString().slice(0, 16) !== raw)
      return { error: '活動日期或時間不正確。' };
    value[key] = date.toISOString();
  }
  if (value.ends_at <= value.starts_at) return { error: '結束時間必須晚於開始時間。' };
  if (!['number', 'string'].includes(typeof body.attendees) || !/^\d+$/.test(String(body.attendees)))
    return { error: '預估人數必須是 1 至 10000 的整數。' };
  value.attendees = Number(body.attendees);
  if (!Number.isInteger(value.attendees) || value.attendees < 1 || value.attendees > 10000)
    return { error: '預估人數必須是 1 至 10000 的整數。' };
  // 申請類型：社群／企業都從三個正式空間選一；社群活動未選時預設等等空間共享活動區，企業包場必選。
  const kind = body.kind == null || body.kind === '' ? 'community' : body.kind;
  if (!['community', 'business'].includes(kind)) return { error: '申請類型不正確。' };
  value.kind = kind;
  // 品牌站付費包場（zone）：空間由 zone 決定；有帶 venue 時必須一致。
  const zoneDef = body.zone != null && body.zone !== '' && typeof body.zone === 'string' ? hireZone(body.zone) : null;
  if (zoneDef && (body.venue == null || body.venue === '')) value.venue = zoneDef.venue;
  else if (kind === 'community' && (body.venue == null || body.venue === '')) value.venue = '3F';
  else {
    if (body.venue === '2F') return { error: REST_BOOK_HIRE };
    if (!MEMBER_VENUES.includes(body.venue)) return { error: kind === 'community' ? '請選擇在咖啡／三點水餐飲空間或等等空間共享活動區。' : '請選擇包場空間。' };
    value.venue = body.venue;
  }
  // 空間人數上限（等等空間交誼廳 ≤10、在咖啡／三點水餐飲空間 ≤50）；等等空間共享活動區不設硬上限，超過 60 人只提示。
  // 品牌站包場（zone）改由該區上限判斷（錯誤訊息寫品牌名），不走空間級距。
  const capacity = zoneDef ? {} : quoteVenueFee({ venue: value.venue, visibility: 'public', attendees: value.attendees });
  if (capacity.error) return { error: capacity.error };
  // 舊版已送出的草稿維持原驗證結果；新表單明確選擇公開方式。
  if (body.visibility !== undefined) {
    if (!['public', 'private'].includes(body.visibility)) return { error: '請選擇公開或包場活動。' };
    value.visibility = body.visibility;
    // 公開活動一律言文字報名（native，參加者每人茶飲費 150）；包場不開放報名（closed），送件後依品牌價目付款。
    if (body.visibility === 'private') value.registration_mode = 'closed';
    else {
      if (body.registration_mode === 'external') return { error: '公開活動須從言文字報名，參加者每人茶飲費 NT$150。' };
      if (body.registration_mode != null && body.registration_mode !== '' && body.registration_mode !== 'native') return { error: '公開活動須從言文字報名。' };
      value.registration_mode = 'native';
    }
    value.registration_url = '';
    // 參加者退票政策（言文字售票）：accept＝活動前 8 日前可自行退票（預設），none＝不可退、可轉票。
    const policy = body.refund_policy == null || body.refund_policy === '' ? 'accept' : body.refund_policy;
    if (!['accept', 'none'].includes(policy)) return { error: '退票政策只可選接受退票或不接受退票。' };
    value.refund_policy = policy;
  }
  // 匯入來源網址（選填）
  if (body.source_url != null && body.source_url !== '') {
    value.source_url = safeHttpUrl(body.source_url);
    if (!value.source_url) return { error: '來源網址須為有效的 HTTP 或 HTTPS 網址。' };
  }
  // 品牌站付費包場（等等空間分區、約書旅交誼廳、在咖啡、三點水）：只限包場；整點開始、長度為該區時段（等等空間與交誼廳 3 小時、一樓 2 小時）的倍數，人數不超過該區上限。
  if (body.zone != null && body.zone !== '') {
    if (!zoneDef) return { error: '請選擇包場區域。' };
    if (zoneDef.closed) return { error: zoneDef.closed };  // 暫停開放的區域（設 closed 即可擋下）
    if (value.venue !== zoneDef.venue || value.visibility !== 'private') return { error: '線上包場只適用所選品牌的包場空間。' };
    value.zone = body.zone;
    const ms = Date.parse(value.ends_at) - Date.parse(value.starts_at);
    const hrs = zoneSlotHours(value.zone);
    if (new Date(value.starts_at).getUTCMinutes() !== 0 || ms % (hrs * 3600e3)) return { error: `${zoneDef.zh}包場以 ${hrs} 小時為一個時段，請從整點開始。` };
    const quote = quoteZoneFee({ zone: value.zone, slots: zoneSlots(value), attendees: value.attendees });
    if (quote.error) return { error: quote.error };
    if (zoneDef.restBook) { const err = restBookHireError(value.starts_at, value.ends_at); if (err) return { error: err }; }
    // 等等空間加購（KK 11/29）：設備（免費、記錄需求）、餐飲（全體人數，有加購則免場地費）、自帶外食清潔費
    if (STAY_ZONES[value.zone]) {
      const timeErr = stayHireTimeError(value.zone, value.starts_at, value.ends_at);
      if (timeErr) return { error: timeErr };
      const addons = parseStayAddons(body);
      if (addons.error) return addons;
      value.addons = addons.value;
      const foodErr = stayCateringTimeError(value.addons.catering, value.starts_at, value.ends_at);
      if (foodErr) return { error: foodErr };
    }
  }
  // 等等空間包場一律分區計價：沒帶 zone 的 3F 包場不收件（否則場地費算不出、變成免費包場）
  if (value.venue === '3F' && value.visibility === 'private' && !value.zone) return { error: STAY_ZONE_HIRE };
  if (body.consent !== true) return { error: '請先閱讀並同意申請須知與資料使用說明。' };
  return { value };
}

/** 等等空間包場訂金：總額 50%，無條件進位到元。 */
const stayDeposit = total => Math.ceil(total / 2);

/** 送件時主辦人應付的場地費（新台幣，存 event_applications.deposit_twd）：
 *  包場活動＝依品牌價目（一樓餐飲／等等空間分區／交誼廳），送件後立即付款才審核；
 *  公開活動送件時為 0：參加者從言文字報名，每張票付 150。舊外部售票申請在審核通過時才設定 150×預估人數（見 approvalVenueFee）。 */
function applicationDeposit(a, { member = false } = {}) {
  if (!a || a.visibility !== 'private') return 0;
  if (a.zone && STAY_ZONES[a.zone] && a.addons) {
    const z = quoteStayHire({ zone: a.zone, slots: zoneSlots(a), attendees: Number(a.attendees), member, ...a.addons });
    return z.error ? 0 : stayDeposit(z.fee_twd);  // 等等空間包場先收 50% 訂金（Sam 2026-12-07）
  }
  if (a.zone) { const z = quoteZoneFee({ zone: a.zone, slots: zoneSlots(a), member }); return z.error ? 0 : z.fee_twd; }
  const quote = quoteVenueFee({ venue: a.venue || '3F', visibility: 'private', attendees: Number(a.attendees) });
  return quote.error ? 0 : quote.fee_twd;  // 只剩 1F 餐飲空間包場走這裡；3F 未帶 zone 已在 normalize 擋下
}
/** 公開外部售票：審核通過後主辦人依預估人數先付的場地茶飲費；其餘為 0。 */
function approvalVenueFee(a) {
  if (!a || a.visibility !== 'public' || a.registration_mode !== 'external') return 0;
  const quote = quoteVenueFee({ venue: a.venue || '3F', visibility: 'public', attendees: Number(a.attendees), registration_mode: 'external' });
  return quote.error ? 0 : quote.fee_twd;
}

module.exports = { parseStayAddons, addonsText, VENUES, MEMBER_VENUES, venueLabel, applicationVenueText, zoneSlots, venuesOfLocation, normalizeEventApplication, safeHttpUrl, applicationDeposit, approvalVenueFee, stayDeposit };
