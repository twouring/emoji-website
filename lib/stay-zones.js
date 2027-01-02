'use strict';

// Accept both historical seat names and bilingual labels. Only the translated
// display strings change. Prices, item IDs and stored orders keep their values.
function zoneText(value, lang = 'zh') {
  if (typeof value !== 'string') return value;
  if (lang === 'ja') return value.replace(/自由席|3階開放エリア Public Zone/g, '3階開放エリア')
    .replace(/指定席|2階専用エリア Private Zone/g, '2階専用エリア')
    .replace(/エリア ?(?=月額|追加)/g, 'エリア ');
  if (lang === 'ko') return value.replace(/(?:Stay Square )?자유석|3층 개방 구역 Public Zone/g, '3층 개방 구역')
    .replace(/지정석|2층 전용 구역 Private Zone/g, '2층 전용 구역');
  if (lang === 'en') return value.replace(/\b(?:3F )?(?:Public Zone|(?:Stay Square )?open[ -]seats?)\b/gi, 'Public Area')
    .replace(/\b(?:2F )?(?:Private Zone|assigned[ -]seats?)\b/gi, 'Private Area');
  return value.replace(/自由席|三樓開放區 Public Zone/g, '三樓開放區')
    .replace(/指定席(?!號)|二樓專屬區 Private Zone/g, '二樓專屬區')
    .replace(/(三樓開放區|二樓專屬區) (?=[\u3400-\u9fff])/g, '$1');
}
// Legacy POS upgrades and add-ons had Chinese names only. Use the same
// translations for new menu items and the display of existing order lines.
function feeNames(id) {
  if (typeof id !== 'string') return null;
  if (id === 'm_stay_upgrade_open') return {
    en: 'Public Area · 6 to 12 hours', ja: '3階開放エリア・6時間から12時間に延長', ko: '3층 개방 구역 · 6시간에서 12시간으로 연장'
  };
  const peak = id.endsWith('_peak');
  const name = (en, ja, ko) => ({
    en: en + (peak ? ' (peak)' : ' (standard)'),
    ja: ja + (peak ? '（ピーク）' : '（通常）'),
    ko: ko + (peak ? ' (피크)' : ' (일반)')
  });
  const upgrade = /^m_stay_upgrade_fixed_(\d+)_(\d+)(?:_peak)?$/.exec(id);
  if (upgrade) {
    const [, a, b] = upgrade;
    return name(`Private Area · ${a} to ${b} hours`, `2階専用エリア・${a}時間から${b}時間に延長`, `2층 전용 구역 · ${a}시간에서 ${b}시간으로 연장`);
  }
  switch (id.replace(/_peak$/, '')) {
    case 'm_stay_upgrade_fixed':
      return name('Private Area · 6 to 12 hours', '2階専用エリア・6時間から12時間に延長', '2층 전용 구역 · 6시간에서 12시간으로 연장');
    case 'm_stay_personal_6h':
      return name('Personal seat add-on · 6 hours', '個人席追加・6時間', '개인 좌석 추가 · 6시간');
    case 'm_stay_personal_12h':
      return name('Personal seat add-on · 12 hours', '個人席追加・12時間', '개인 좌석 추가 · 12시간');
    case 'm_stay_personal_extend':
      return name('Personal seat add-on · 6 to 12 hours', '個人席追加・6時間から12時間に延長', '개인 좌석 추가 · 6시간에서 12시간으로 연장');
    default: return null;
  }
}
module.exports = { zoneText, feeNames };

const products = {
  en: {
    day_4h:'3F Public Area · 6 hours', day_12h:'3F Public Area · 12 hours',
    ...Object.fromEntries(require('./stay-pass').ALL_HOURS.map(h => ['assigned_' + h + 'h', '2F Private Area · ' + h + ' hours'])),
    assigned_month:'2F Private Area · Monthly pass', resident:'3F Public Area · Annual contract, 12 monthly payments',
    day:'The pass starts at your first check-in. The third floor includes a loft, a cat room, phone booths and a self-service snack bar.',
    assigned:'The second floor includes a personal seat, showers and a lounge with a TV and sound system. The 3F Public Area is included for the same period. There are 10 seats. The rate depends on your first check-in time. Pay in full to book. You may transfer the pass. No refunds.',
    monthly:'NT$20,000 paid in full for one month starting immediately. One of 10 personal seats is reserved for you. Includes showers, a lounge with a TV and sound system and access to the 3F Public Area. Transferable and non-refundable.',
    subscription:'NT$5,000 per month for 12 months, billed automatically. Access starts immediately. Includes the workspace, loft, cat room, phone booths and self-service snack bar. Meeting room rental is separate.'
  },
  ja: {
    day_4h:'3階開放エリア・6時間', day_12h:'3階開放エリア・12時間',
    ...Object.fromEntries(require('./stay-pass').ALL_HOURS.map(h => ['assigned_' + h + 'h', '2階専用エリア・' + h + '時間'])),
    assigned_month:'2階専用エリア・月額', resident:'3階開放エリア・12か月契約',
    day:'初回入場時からご利用いただけます。ロフト、猫の部屋、電話ブース、セルフサービスの軽食コーナーも利用できます。',
    assigned:'個人席、シャワー室、テレビとオーディオ付きのラウンジに加え、同じ時間帯に3階開放エリアも利用できます。全10席。初回入場時刻によって料金が変わります。予約時に全額支払い、譲渡可、返金不可です。',
    monthly:'NT$20,000を一括でお支払いいただくと、即日から1か月間、全10席のうち1席を確保します。シャワー室、テレビとオーディオ付きのラウンジ、3階開放エリアも利用できます。譲渡可、返金不可です。',
    subscription:'月額NT$5,000を12回自動決済します。お支払い後すぐに作業スペース、ロフト、猫の部屋、電話ブース、軽食コーナーを利用できます。会議室は別料金です。'
  }
};
function checkoutProduct(plan, lang, fallback) {
  const copy = (lang === 'ja' || lang === 'en') && products[lang];
  if (!copy || !Object.hasOwn(copy, plan) || !/^(day_|assigned_|resident$)/.test(plan)) return fallback;
  const description = plan === 'resident' ? copy.subscription : plan === 'assigned_month' ? copy.monthly
    : plan.startsWith('assigned_') ? copy.assigned : copy.day;
  return {name: 'Stay Square · ' + copy[plan], description};
}
module.exports.checkoutProduct = checkoutProduct;
