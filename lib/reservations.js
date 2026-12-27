'use strict';
/* at cafe / 3AM 訂位（/reserve、/en/reserve、/ja/reserve）：固定 30 分鐘時段、店別由時段推得、送出即成立並保留 10 分鐘。
 * 四語：錯誤訊息與客人確認信依 body.lang（zh｜en｜ja｜ko）；店家通知信一律中文。
 * ponytail: 純函式、無 DB；排程釋位與後台列表要做時再擴。 */

const HOLD_MINUTES = 10;
const LANGS = ['zh', 'en', 'ja', 'ko'];
const PHONE_DISPLAY = '+886-921-102-067';
const MAP_URL = 'https://maps.app.goo.gl/aFdoEB3RhweCqLbQ9';
const pad = n => String(n).padStart(2, '0');
const hhmm = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);

// 在咖啡 09:00–16:30（12/9：09:00 開門，拿掉 08:00、08:30）、三點水 18:00–23:30 與 00:00–02:30（視為該日清晨）
const SLOTS = (() => {
  const out = new Map();
  const add = (from, to, brand) => { for (let m = from; m < to; m += 30) out.set(hhmm(m), brand); };
  add(9 * 60, 17 * 60, '在咖啡'); add(18 * 60, 24 * 60, '三點水'); add(0, 3 * 60, '三點水');
  return out;
})();

/* 在咖啡假日（週六、週日）訂位：兩小時一梯 09:00、11:00、13:00、15:00，對齊假日限時兩小時與 18:00 打烊；每梯 20 位。國定假日不算。 */
const CAFE_HOLIDAY_TIMES = ['09:00', '11:00', '13:00', '15:00'];
const CAFE_HOLIDAY_CAP = 20;
require('../public/menu-lib.js');
const cafeHolidayDate = date => globalThis.MenuLib.CAFE_EXTRA_HOLIDAYS.includes(date) || (w => w === 0 || w === 6)(new Date(date + 'T12:00:00Z').getUTCDay());   /* 額外假日（12/25）清單在 menu-lib */
const applyCafeHolidaySlots = (date, list) => cafeHolidayDate(date) ? list.filter(t => SLOTS.get(t) !== '在咖啡' || CAFE_HOLIDAY_TIMES.includes(t)) : list;

/* 客席上限（KK 12/13）：在咖啡、三點水同一個廳，至多 17 桌、每桌 2 人；一筆訂位佔 ceil(人數/2) 桌、用餐抓 2 小時。
 * 佔用時間以營業日時間軸算（凌晨 00:00–02:30＝前一營業日 24:00 之後），並截在該店打烊（在咖啡 17:00），所以在咖啡的訂位不會卡到三點水。
 * 只算訂位（new／confirmed／arrived），現場客不在內。桌數可用環境變數 RESV_TABLES 調整。 */
const TABLES = Number(process.env.RESV_TABLES) || 17;
const SEATS_PER_TABLE = 2;
const DINE_MINUTES = 120;
const CLOSE_MIN = { '在咖啡': 17 * 60, '三點水': 27 * 60 };
const tablesFor = n => Math.ceil(Number(n) / SEATS_PER_TABLE);
const bizMinute = time => { const m = Number(String(time).slice(0, 2)) * 60 + Number(String(time).slice(3, 5)); return m < 180 ? m + 1440 : m; };
const spanOf = (time, period) => { const s = bizMinute(time); return [s, Math.min(s + DINE_MINUTES, CLOSE_MIN[period] || s + DINE_MINUTES)]; };
/* rows：[{ reserve_date:'YYYY-MM-DD'（日曆日）, reserve_time, period, party_size }]；bizDay＝營業日。回這個時段開始的 2 小時內最少還剩幾桌 */
function tablesLeft(rows, bizDay, time, occ = null) {
  const period = SLOTS.get(time);
  if (!period) return 0;
  const booked = (rows || []).filter(x => businessDate(String(x.reserve_date).slice(0, 10), x.reserve_time) === bizDay && SLOTS.get(x.reserve_time))
    .map(x => { const [a, b] = spanOf(x.reserve_time, x.period || SLOTS.get(x.reserve_time)); return { a, b, t: tablesFor(x.party_size) }; });
  const [s, e] = spanOf(time, period);
  let worst = 0;
  /* occ＝活動／包場占用（lib/resv-occupancy.js）：公開活動扣桌、包場 Infinity＝整段 0 桌（KK 12/27） */
  for (let m = s; m < e; m += 30) worst = Math.max(worst, booked.reduce((n, x) => n + (x.a <= m && m < x.b ? x.t : 0), 0) + (occ ? require('./resv-occupancy').occTablesAt(occ, bizDay, m) : 0));
  return Math.max(0, TABLES - worst);
}

const MESSAGES = {
  zh: {
    date: '請選擇訂位日期。', pastDate: '訂位日期不能早於今天。', range: '目前僅接受 120 天內的訂位。',
    slot: '請點選一個時段。', pastSlot: '這個時段已經過了，請改選稍晚的時段或其他日期。',
    party: '請選擇正確人數。', name: '請填寫姓名或稱呼。', phone: '請填寫可聯繫的手機號碼。',
    email: '請填寫正確的 Email，確認信會寄到這裡。',
    closed: '這個時段目前不開放訂位，請改選其他時段或日期。',
    full: '這個時段訂位已滿（假日每時段 20 位），請改選其他時段。',
    tablesFull: '這個時段座位已訂滿，請改選其他時段。',
    tablesFew: '這個時段只剩 {n} 桌（每桌 2 位，最多 {p} 位），請改選其他時段或減少人數。',
    buyout: '這個時段已有包場活動，暫停訂位，請改選其他時段或日期。',
  },
  en: {
    date: 'Please choose a date.', pastDate: 'The date cannot be in the past.', range: 'We take bookings up to 120 days ahead.',
    slot: 'Please choose a time slot.', pastSlot: 'That slot has already passed. Please pick a later slot or another day.',
    party: 'Please choose the number of guests.', name: 'Please enter your name.', phone: 'Please enter a phone number we can reach you on.',
    email: 'Please enter a valid email. Your confirmation goes there.',
    closed: 'Bookings are not open for that slot. Please pick another slot or day.',
    full: 'That slot is full (20 seats per holiday seating). Please pick another time.',
    tablesFull: 'That slot is fully booked. Please pick another time.',
    tablesFew: 'Only {n} table(s) left for that slot (2 guests per table, up to {p} guests). Please pick another time or fewer guests.',
    buyout: 'This slot is reserved for a private event. Please pick another slot or day.',
  },
  ja: {
    date: '日付を選んでください。', pastDate: '過去の日付は選べません。', range: 'ご予約は120日先まで受け付けています。',
    slot: '時間枠を選んでください。', pastSlot: 'その枠は終了しています。別の枠か別の日をお選びください。',
    party: '人数を選んでください。', name: 'お名前を入力してください。', phone: '連絡のつく電話番号を入力してください。',
    email: '確認メールをお送りするため、正しいメールアドレスを入力してください。',
    closed: 'その枠は現在ご予約を受け付けていません。別の枠か別の日をお選びください。',
    full: 'その枠は満席です（休日は1枠20名）。別の時間をお選びください。',
    tablesFull: 'その枠は満席です。別の時間をお選びください。',
    tablesFew: 'その枠は残り{n}卓です（1卓2名、最大{p}名）。別の時間を選ぶか人数を減らしてください。',
    buyout: 'この時間帯は貸切イベントのためご予約を受け付けていません。別の枠か別の日をお選びください。',
  },
  ko: {
    date: '예약 날짜를 선택해 주세요.', pastDate: '지난 날짜는 선택할 수 없습니다.', range: '예약은 120일 전부터 가능합니다.',
    slot: '시간을 선택해 주세요.', pastSlot: '이미 지난 시간입니다. 다른 시간이나 날짜를 선택해 주세요.',
    party: '올바른 인원을 선택해 주세요.', name: '이름을 입력해 주세요.', phone: '연락 가능한 전화번호를 입력해 주세요.',
    email: '확인 메일을 받을 올바른 이메일 주소를 입력해 주세요.',
    closed: '현재 예약할 수 없는 시간입니다. 다른 시간이나 날짜를 선택해 주세요.',
    full: '해당 시간은 예약이 마감되었습니다 (주말 시간대별 20명). 다른 시간을 선택해 주세요.',
    tablesFull: '해당 시간은 좌석이 마감되었습니다. 다른 시간을 선택해 주세요.',
    tablesFew: '해당 시간에는 {n}테이블만 남았습니다 (테이블당 2명, 최대 {p}명). 다른 시간을 선택하거나 인원을 줄여 주세요.',
    buyout: '이 시간대는 대관 행사로 예약할 수 없습니다. 다른 시간이나 날짜를 선택해 주세요.',
  },
};

const VENUE = {
  zh: { '在咖啡': '在咖啡 at cafe', '三點水': '三點水 3AM' },
  en: { '在咖啡': 'at cafe (café)', '三點水': '3AM (bistro)' },
  ja: { '在咖啡': '在咖啡 at cafe（カフェ）', '三點水': '三點水 3AM（ビストロ）' },
  ko: { '在咖啡': '在咖啡 at cafe (카페)', '三點水': '三點水 3AM (비스트로)' },
};
const ADDRESS = {
  zh: '台北市中正區重慶南路一段 11 號（台北車站 Z10 出口斜對面）',
  en: 'No. 11, Sec. 1, Chongqing S. Rd., Zhongzheng Dist., Taipei (diagonally across from Taipei Main Station underground mall Exit Z10)',
  ja: '台北市中正区重慶南路一段11号（台北駅地下街 Z10 出口の斜め向かい）',
  ko: '타이베이시 중정구 충칭남로 1단 11호 (타이베이역 지하상가 Z10 출구 대각선 맞은편)',
};

function taipeiNowParts(now = new Date()) {
  const o = {};
  for (const p of new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now)) o[p.type] = p.value;
  return { date: `${o.year}-${o.month}-${o.day}`, minutes: Number(o.hour === '24' ? 0 : o.hour) * 60 + Number(o.minute) };
}

/* 訂位目的（客人端 /reserve、會員 App 選的「想做什麼」）：前端只送 key，伺服器換成中文標籤放進備註最前面，
 * 店內 POS、通知信、LINE 不必改就看得到。v＝建議店別（''＝兩店皆可），只給前端篩時段用，伺服器不擋。 */
const PURPOSES = {
  coffee: { zh: '咖啡・早午餐', v: 'CAFE' }, work: { zh: '工作・讀書', v: '' },
  meal: { zh: '晚餐・聚餐', v: 'BAR' }, drinks: { zh: '小酌・宵夜', v: 'BAR' },
  celebrate: { zh: '慶生・紀念日', v: '' },
};
const purposeNote = (purpose, note) => {
  const p = PURPOSES[String(purpose || '')];
  return p ? `【${p.zh}】${note ? ' ' + note : ''}`.slice(0, 500) : note;
};
/* 凌晨 00:00–02:30 的訂位屬於前一個營業日：不可訂位設定（site_content.reservation_hours）以營業日為鍵 */
const businessDate = (date, time) => String(time) < '03:00' ? new Date(Date.parse(date + 'T00:00:00Z') - 86400e3).toISOString().slice(0, 10) : date;

const pickLang = value => { const l = String(value || '').toLowerCase().slice(0, 2); return LANGS.includes(l) ? l : 'zh'; };

/* staff:true＝櫃檯替客人登記（電話訂位）：Email 可留空、不擋「30 分鐘內的時段」（客人剛打來說馬上到也能登） */
/* staff：櫃檯登記（Email 可空、不擋 30 分鐘內）；member：會員 App 訂位（已登入，Email 可空、其餘同客人端） */
function normalizeReservation(body = {}, now = new Date(), { staff = false, member = false, hours = null } = {}) {
  const lang = pickLang(body.lang);
  const t = MESSAGES[lang];
  const bad = key => Object.assign(new Error(t[key]), { status: 400, code: key });
  const date = String(body.date || '').trim();
  const time = String(body.time || '').trim();
  const partySize = Number(body.party_size);
  const name = String(body.name || '').trim().replace(/\s+/g, ' ');
  const phone = String(body.phone || '').trim().replace(/\s+/g, ' ');
  const email = String(body.email || '').trim().toLowerCase();
  const purpose = PURPOSES[String(body.purpose || '')] ? String(body.purpose) : '';
  const note = purposeNote(purpose, String(body.note || '').trim().slice(0, 500));
  const source = String(body.source || '').trim().slice(0, 200);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('date');
  const today = taipeiNowParts(now);
  const day = new Date(date + 'T00:00:00+08:00');
  if (!Number.isFinite(+day) || date < today.date) throw bad('pastDate');
  if (+day > +now + 120 * 86400e3) throw bad('range');
  const period = SLOTS.get(time);
  if (!period) throw bad('slot');
  if (period === '在咖啡' && cafeHolidayDate(date) && !CAFE_HOLIDAY_TIMES.includes(time)) throw bad('slot');
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  if (date === today.date && minutes <= today.minutes + 30 && !staff) throw bad('pastSlot');
  if (!staff && hours && !require('./reservation-hours').isOpen(hours, businessDate(date, time), time)) throw bad('closed');
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 50) throw bad('party');
  if (period === '在咖啡' && cafeHolidayDate(date) && partySize > CAFE_HOLIDAY_CAP) throw bad('party');
  if (!name || name.length > 80) throw bad('name');
  if (!/^[0-9+()\-\s]{8,32}$/.test(phone)) throw bad('phone');
  if (!((staff || member) && !email) && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) throw bad('email');
  return { date, time, period, partySize, name, phone, email, note, source, lang, purpose };
}

const holdUntil = time => hhmm((Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + HOLD_MINUTES) % 1440);

function staffMail(r, requestId, origin) {
  return `新訂位 ${requestId}（已成立）\n\n日期：${r.date}\n時間：${r.time}（${r.period}）\n人數：${r.partySize}\n姓名：${r.name}\n手機：${r.phone}\nEmail：${r.email}\n語言：${r.lang || 'zh'}\n備註：${r.note || '—'}\n來源：${r.source || 'direct'}\n座位保留至：${holdUntil(r.time)}\n\n此信由 ${origin}/reserve 送出。`;
}

function guestSubject(r) {
  const lang = pickLang(r.lang);
  if (lang === 'en') return `[emoji] Booking confirmed ${r.date} ${r.time} · ${r.partySize} guest${r.partySize === 1 ? '' : 's'}`;
  if (lang === 'ja') return `[言文字] ご予約確認 ${r.date} ${r.time}｜${r.partySize}名`;
  if (lang === 'ko') return `[言文字] 예약 확인 ${r.date} ${r.time}｜${r.partySize}명`;
  return `[言文字] 訂位確認 ${r.date} ${r.time}｜${r.partySize} 位`;
}

function guestMail(r, requestId) {
  const lang = pickLang(r.lang);
  const venue = VENUE[lang][r.period] || r.period;
  const hold = holdUntil(r.time);
  if (lang === 'en') {
    return `Hi ${r.name},\n\nYour table is booked.\n\nBooking no.: ${requestId}\nDate: ${r.date}\nTime: ${r.time}\nVenue: ${venue} — 言文字 Taiwan Talent Hub\nGuests: ${r.partySize}\nAddress: ${ADDRESS.en}\nMap: ${MAP_URL}\n\nWe hold your table until ${hold} (${HOLD_MINUTES} minutes after your booking time); after that it may be released to walk-in guests. Running late or need to cancel? Call ${PHONE_DISPLAY}.\n\n言文字｜Taiwan Talent Hub`;
  }
  if (lang === 'ja') {
    return `${r.name} 様\n\nご予約が確定しました。\n\n予約番号：${requestId}\n日付：${r.date}\n時間：${r.time}\n店舗：${venue}｜言文字 台湾タレントハブ\n人数：${r.partySize}名\n住所：${ADDRESS.ja}\n地図：${MAP_URL}\n\nお席は ${hold}（予約時間の${HOLD_MINUTES}分後）まで確保します。それ以降は当日のお客様にご案内する場合があります。遅れる場合やキャンセルは ${PHONE_DISPLAY} までお電話ください。\n\n言文字｜台湾タレントハブ`;
  }
  if (lang === 'ko') {
    return `${r.name}님, 안녕하세요.\n\n예약이 확정되었습니다.\n\n예약 번호: ${requestId}\n날짜: ${r.date}\n시간: ${r.time}\n매장: ${venue}｜言文字 Taiwan Talent Hub\n인원: ${r.partySize}명\n주소: ${ADDRESS.ko}\n지도: ${MAP_URL}\n\n좌석은 ${hold} (예약 시간 ${HOLD_MINUTES}분 후)까지 보관되며, 이후 현장 방문 고객에게 배정될 수 있습니다. 늦거나 취소하실 경우 ${PHONE_DISPLAY}로 전화해 주세요.\n\n言文字｜Taiwan Talent Hub`;
  }
  return `${r.name} 您好，\n\n您的訂位已成立。\n\n訂位編號：${requestId}\n日期：${r.date}\n時間：${r.time}\n店別：${venue}\n人數：${r.partySize} 位\n地點：${ADDRESS.zh}\n地圖：${MAP_URL}\n\n座位保留至 ${hold}（預約時間後 ${HOLD_MINUTES} 分鐘），逾時將釋出給現場客人。若會遲到或需取消，請直接來電 ${PHONE_DISPLAY}。\n\n言文字｜台灣人才聚落`;
}

/* 訂位編號：MMDD-NN（台北時間的當天第 NN 筆），舊編號 R261015-51FC 不動 */
function requestIdPrefix(now = new Date()) {
  const p = new Date(now.getTime() + 8 * 3600000).toISOString();
  return p.slice(5, 7) + p.slice(8, 10);
}
function requestId(now, seq) {
  return requestIdPrefix(now) + '-' + String(Math.max(1, Number(seq) || 1)).padStart(2, '0');
}

module.exports = { TABLES, SEATS_PER_TABLE, DINE_MINUTES, tablesFor, tablesLeft, requestIdPrefix, requestId, HOLD_MINUTES, LANGS, SLOTS, CAFE_HOLIDAY_TIMES, CAFE_HOLIDAY_CAP, cafeHolidayDate, applyCafeHolidaySlots, MESSAGES, PURPOSES, purposeNote, businessDate, taipeiNowParts, pickLang, normalizeReservation, holdUntil, staffMail, guestSubject, guestMail };
