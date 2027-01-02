'use strict';
(function (global) {
  const VENUES = ['CAFE', 'BAR', 'STAY', 'REST'];   // STAY：等等空間空間方案（KK 11/15 空間情境）
  /* 有菜單品項的品牌（約書旅：空間方案＋書籍，KK 11/11）；與 VENUES 相同，保留別名給書冊程式用 */
  const ITEM_VENUES = VENUES;
  // 順序＝前台分組順序（餐點在前、飲品在後，依 2026-10-07 定稿菜單）；ALCOHOL／FOOD／SNACK 保留給舊資料相容
  const CATS = [
    'LUNCH', 'COMBO',   // 商業午餐（12/9）：在咖啡 11:00–13:00 午餐價品項用 display_cat 放進來，排最前
    'SALAD', 'BREAD', 'JAPANESE', 'TEATIME', 'DESSERT',   // 下午茶排在日式主食後面（12/2）
    'SERIES',   // 12/17：在咖啡 X Healing Forest 排在甜甜蛋糕後面
    'COLD_APP', 'HOT_APP', 'FRIED', 'GRILL', 'MAIN', 'SOUP',
    'COFFEE', 'TEA', 'BEVERAGE',   // 12/21：在地台灣茶排在香香咖啡下面
    'KISSA',   // 12/17：在咖啡「喫茶時光」，排在泡泡飲上面
    'SPARKLING',
    'SAKE', 'LIQUEUR', 'WINE', 'BEER', 'BOTTLE', 'ALCOHOL',
    'FOOD', 'SNACK', 'SHOP', 'LOUNGE', 'QUIET', 'SPACE', 'BOOK', 'OTHER',
  ];
  const ALCOHOL_CATS = ['ALCOHOL', 'SAKE', 'LIQUEUR', 'WINE', 'BEER', 'BOTTLE'];
  const VENUE_LABEL = {
    CAFE: { zh: '在咖啡', en: 'at cafe', ja: '在咖啡', ko: 'at cafe' },
    BAR: { zh: '三點水', en: '3AM', ja: '三點水', ko: '3AM' },
    STAY: { zh: '等等空間', en: 'Stay Square', ja: '等等空間', ko: 'Stay Square' },
    REST: { zh: '約書旅', en: 'Rest Book', ja: '約書旅', ko: 'Rest Book' },
  };
  const CAT_LABEL = {
    LUNCH: { zh: '商業午餐', en: 'Business Lunch', ja: 'ビジネスランチ', ko: '비즈니스 런치' },
    COMBO: { zh: '套餐', en: 'Set', ja: 'セット', ko: '세트' },
    SERIES: { zh: '在咖啡 X Healing Forest', en: 'at cafe X Healing Forest', ja: '在咖啡 X Healing Forest', ko: 'at cafe X Healing Forest' },
    KISSA: { zh: '喫茶時光', en: 'Kissa Time', ja: '喫茶タイム', ko: '킷사 타임' },   // 12/17 在咖啡新分類
    TEATIME: { zh: '下午茶', en: 'Afternoon Tea', ja: 'アフタヌーンティー', ko: '애프터눈 티' },   // 12/2 在咖啡新分類：甜點與和風蜂蜜乳酪厚吐司用 display_cat 放進來
    COFFEE: { zh: '咖啡', en: 'Coffee', ja: 'コーヒー', ko: '커피' },
    TEA: { zh: '台灣茶', en: 'Taiwan Tea', ja: '台湾茶', ko: '대만차' },
    BEVERAGE: { zh: '哞哞鮮乳', en: 'Moo-Moo Milk', ja: 'モーモーミルク', ko: '음메 우유' },   // 12/6 在咖啡改名（原「非咖啡」；只有在咖啡有此分類）
    SPARKLING: { zh: '氣泡飲', en: 'Sparkling', ja: 'スパークリング', ko: '스파클링' },
    SAKE: { zh: '清酒', en: 'Sake', ja: '日本酒', ko: '사케' },
    LIQUEUR: { zh: '果實酒', en: 'Fruit Liqueur', ja: '果実酒', ko: '과실주' },
    WINE: { zh: '甜白葡萄酒', en: 'Sweet White Wine', ja: '甘口白ワイン', ko: '스위트 화이트 와인' },
    BEER: { zh: '啤酒', en: 'Beer', ja: 'ビール', ko: '맥주' },
    BOTTLE: { zh: '整瓶', en: 'Bottle', ja: 'ボトル', ko: '보틀' },
    ALCOHOL: { zh: '酒精飲品', en: 'Alcohol', ja: 'アルコール', ko: '주류' },
    SALAD: { zh: '沙拉／優格', en: 'Salad & Yogurt', ja: 'サラダ・ヨーグルト', ko: '샐러드·요거트' },
    BREAD: { zh: '麵包主食', en: 'Bread', ja: 'パン', ko: '빵' },
    JAPANESE: { zh: '日式主食', en: 'Japanese', ja: '和食', ko: '일식' },
    DESSERT: { zh: '甜點', en: 'Dessert', ja: 'デザート', ko: '디저트' },
    COLD_APP: { zh: '冷前菜', en: 'Cold Starters', ja: '冷前菜', ko: '차가운 전채' },
    HOT_APP: { zh: '熱前菜', en: 'Hot Starters', ja: '温前菜', ko: '따뜻한 전채' },
    FRIED: { zh: '炸物', en: 'Fried', ja: '揚げ物', ko: '튀김' },
    GRILL: { zh: '烤物', en: 'Grilled', ja: '焼き物', ko: '구이' },
    MAIN: { zh: '主食', en: 'Mains', ja: '主食', ko: '식사' },
    SOUP: { zh: '湯品', en: 'Soup', ja: 'スープ', ko: '수프' },
    FOOD: { zh: '餐點', en: 'Food', ja: 'フード', ko: '음식' },
    SNACK: { zh: '點心', en: 'Snack', ja: 'おやつ', ko: '간식' },
    SHOP: { zh: '商店', en: 'Shop', ja: 'ショップ', ko: '숍' },
    LOUNGE: { zh: '交誼廳', en: 'Lounge', ja: '交誼廳', ko: '라운지' },
    QUIET: { zh: '靜讀室', en: 'Quiet room', ja: '静読室', ko: '정독실' },
    SPACE: { zh: '空間方案', en: 'Space plans', ja: '空間プラン', ko: '공간 플랜' },
    BOOK: { zh: '書籍', en: 'Books', ja: '書籍', ko: '도서' },
    OTHER: { zh: '其他', en: 'Other', ja: 'その他', ko: '기타' },
  };
  /* 店別專屬分類名（12/6）：在咖啡把「咖啡」叫「香香咖啡」、「氣泡飲」叫「泡泡飲」；
   * 12/17：「甜點」叫「甜甜蛋糕」。其他店別同代碼維持 CAT_LABEL 原名。
   * 顯示分類標題一律走 catLabelOf(cat, venue)，沒有覆寫就回 CAT_LABEL。 */
  const CAT_LABEL_VENUE = {
    CAFE: {
      COFFEE: { zh: '香香咖啡', en: 'Fragrant Coffee', ja: '香りのコーヒー', ko: '향긋한 커피' },
      SPARKLING: { zh: '泡泡飲', en: 'Bubbly Drinks', ja: 'シュワシュワドリンク', ko: '뽀글뽀글 음료' },
      DESSERT: { zh: '甜甜蛋糕', en: 'Sweet Cakes', ja: '甘いケーキ', ko: '달달한 케이크' },
      TEA: { zh: '在地台灣茶', en: 'Local Taiwanese Tea', ja: '地元の台湾茶', ko: '현지 대만차' },   // 12/21
    },
  };
  function catLabelOf(cat, venue) {
    const v = venue && CAT_LABEL_VENUE[String(venue).toUpperCase()];
    return (v && v[cat]) || CAT_LABEL[cat] || null;
  }
  /* POS 班別以台北時間整點切換。桌邊點餐與店內服務另依下方分鐘時段判斷。 */
  function activeVenue(now) {
    const h = (new Date(now ?? Date.now()).getUTCHours() + 8) % 24;
    return h >= 9 && h < 18 ? 'CAFE' : (h >= 18 || h < 3) ? 'BAR' : null;
  }
  /* 掃碼點餐與截止提醒共用台北時間。飲品／酒水依 BAR_CATS，其餘（含套餐）算餐點。 */
  const CAFE_LAST_ORDER = Object.freeze({ food: 16 * 60 + 45, drink: 17 * 60 });
  function taipeiMinutes(now) {
    const d = new Date(now ?? Date.now());
    return ((d.getUTCHours() + 8) % 24) * 60 + d.getUTCMinutes();
  }
  function orderWindow(now) {
    const m = taipeiMinutes(now);
    if (m >= 9 * 60 && m < CAFE_LAST_ORDER.drink) return { venue: 'CAFE', food: m < CAFE_LAST_ORDER.food, drink: true };
    if (m >= 1080 || m < 120) return { venue: 'BAR', food: true, drink: true };
    if (m < 150) return { venue: 'BAR', food: false, drink: true };
    return { venue: null, food: false, drink: false };
  }
  /* 在咖啡停止點餐後仍營業至 17:30。保留桌邊點歌、打賞和用餐須知。 */
  function guestVenue(now = Date.now()) {
    const m = taipeiMinutes(now);
    return m >= CAFE_LAST_ORDER.drink && m < 17 * 60 + 30 ? 'CAFE' : orderWindow(now).venue;
  }
  function orderableInWindow(item, w) {
    if (!item || !w || !w.venue || !inVenue(item, w.venue)) return false;
    return BAR_CATS.includes(item.cat) ? w.drink : w.food;
  }
  /* 營業日：三點水營業到翌日 03:00，凌晨的單算前一天；以台北時間減 3 小時取日期（估清、日結都用這個） */
  function businessDay(now) {
    return new Date((now == null ? Date.now() : +new Date(now)) + (8 - 3) * 3600e3).toISOString().slice(0, 10);
  }
  /* 內用服務費與低消。POS 畫面與伺服器結帳共用這一份。
   * - 服務費：各店別自生效日後，內用品項外加 10%，以折扣後金額按比例計、四捨五入到元；外帶不收。
   * - 低消：三點水每人平日 300、週五、週六（以營業日計）600；POS 只提醒差額，不自動補收。
   * 生效日看營業日（凌晨 03:00 前的單算前一天）。 */
  const BAR_POLICY_FROM = '2026-11-01';
  const CAFE_POLICY_FROM = '2026-11-07';
  const CAFE_SERVICE_FROM = '2026-11-28';
  const CAFE_SERVICE_UNTIL = '2026-11-30';   // 在咖啡服務費暫停（12/1–12/7 不收）；11/28–11/30 已收的單照舊
  const CAFE_SERVICE_RESUME = '2026-12-08';  // 12/7 使用者：在咖啡內用 10% 服務費 12/8（營業日）起恢復
  const SERVICE_RATE = 0.1;
  const MIN_SPEND = { weekday: 300, weekend: 600 };
  const CAFE_MIN_SPEND = 300;
  /* 在咖啡額外假日（KK 12/25：12/25 視同假日）：營業日在清單內＝比照週六日（低消每人 NT$300、內用限時 2 小時） */
  const CAFE_EXTRA_HOLIDAYS = ['2026-12-25'];
  function cafeHoliday(now) { const d = businessDay(now); if (CAFE_EXTRA_HOLIDAYS.includes(d)) return true; const w = new Date(d + 'T12:00:00Z').getUTCDay(); return w === 0 || w === 6; }
  function barPolicyActive(now) { return businessDay(now) >= BAR_POLICY_FROM; }
  function cafePolicyActive(now) { return businessDay(now) >= CAFE_POLICY_FROM; }
  function cafeServiceActive(now) { const d = businessDay(now); return d >= CAFE_SERVICE_FROM && (!CAFE_SERVICE_UNTIL || d <= CAFE_SERVICE_UNTIL || (!!CAFE_SERVICE_RESUME && d >= CAFE_SERVICE_RESUME)); }
  function minSpendOf(people, now) {
    const n = Math.floor(Number(people));
    if (!barPolicyActive(now) || !(n >= 1)) return null;
    const dow = new Date(businessDay(now) + 'T12:00:00Z').getUTCDay();
    const per = dow === 5 || dow === 6 ? MIN_SPEND.weekend : MIN_SPEND.weekday;
    return { per, people: n, total: per * n, weekend: per === MIN_SPEND.weekend };
  }
  /* 在咖啡：週一至週五每人一杯飲料；週六、日每人最低消費 NT$300。POS 只提醒、不自動補收。 */
  function cafeMinimumOf(people, now) {
    const n = Math.floor(Number(people));
    if (!cafePolicyActive(now) || !(n >= 1)) return null;
    if (cafeHoliday(now)) return { type: 'amount', people: n, per: CAFE_MIN_SPEND, total: CAFE_MIN_SPEND * n, weekend: true };
    return { type: 'drink', people: n, required: n, weekend: false };
  }
  /* lines：這次要結的行（price 已是實收單價）；discount：整單折扣金額。force＝不看生效日（作廢品項時重算已收的單） */
  function serviceCharge(lines, opts) {
    const o = opts || {};
    if (o.takeout) return null;
    const goods = (lines || []).filter(l => l && !l.credit_of && !l.prepay && !l.cancelled && !l.tip && !isRetail(l));   // 商店零售品、書籍不收服務費；打賞是代收給表演者，不算服務費
    const total = ls => ls.reduce((a, l) => a + (Number(l.price) || 0) * (Number(l.qty) || 0), 0);
    const gross = total(goods);
    const charged = total(goods.filter(l => l.venue === 'BAR' ? (o.force || barPolicyActive(o.now)) : l.venue === 'CAFE' && (o.force || cafeServiceActive(o.now))));
    if (!(charged > 0) || !(gross > 0)) return null;
    const base = Math.round(charged * Math.max(0, gross - (Number(o.discount) || 0)) / gross);
    const amount = Math.round(base * SERVICE_RATE);
    return amount > 0 ? { rate: SERVICE_RATE, base, amount } : null;
  }
  /* 飲品／酒水類別（點餐時段「只剩飲品」用這份） */
  const BAR_CATS = ['COFFEE', 'TEA', 'BEVERAGE', 'SPARKLING', 'SAKE', 'LIQUEUR', 'WINE', 'BEER', 'BOTTLE', 'ALCOHOL'];
  /* 出餐站（KK 11/2）：飲品、酒水、甜點走吧台單，其餘進廚房單。甜點只改出單站，不影響點餐時段 */
  const BAR_STATION_CATS = [...BAR_CATS, 'DESSERT'];
  function stationOf(item) { return BAR_STATION_CATS.includes(item && item.cat) ? 'bar' : 'kitchen'; }
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const dateOrEmpty = v => (DATE_RE.test(String(v || '')) ? String(v) : '');
  /* 每日供應時段（KK 11/22，台北時間 HH:MM）：hours_from 起開放、hours_to 起停售，每天自動恢復；兩個都要有才生效，跨午夜（from>to）也可 */
  const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
  const timeOrEmpty = v => (TIME_RE.test(String(v || '').trim()) ? String(v).trim() : '');
  const hm = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  /* 顯示分類（KK 11/23）：只影響菜單分組與排序（官網、點餐頁、App、POS 一致），計價、選項、出餐站、低消、會員價仍看 cat。
     例：商業午餐 cat=JAPANESE、display_cat=COMBO＝排在套餐區 */
  function shownCat(item) { return (item && item.display_cat) || (item && item.cat) || ''; }
  function hasServiceHours(item) { return !!item && !!item.hours_from && !!item.hours_to && item.hours_from !== item.hours_to; }
  function inServiceHours(item, now) {
    if (!hasServiceHours(item)) return true;
    const d = new Date(now == null ? Date.now() : +new Date(now)), m = ((d.getUTCHours() + 8) % 24) * 60 + d.getUTCMinutes();
    const a = hm(item.hours_from), b = hm(item.hours_to);
    return a < b ? m >= a && m < b : m >= a || m < b;
  }
  const serviceHoursText = item => (hasServiceHours(item) ? item.hours_from + '–' + item.hours_to : '');
  const uid = () => 'm_' + Math.random().toString(36).slice(2, 10);
  const STOCK_MAX = 9999;
  const stockOrNull = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(STOCK_MAX, Math.floor(Number(v)))));

  // 會員價：品項有填 emo（>0）就用它；空白／0＝原價九折（四捨五入）。現場輸入金額的品項（custom_price）不打折。
  const MEMBER_RATE = 0.9;
  // 聚落價總開關（KK 2026-11-23 暫時移除聚落價）：false＝結帳不套、POS／點餐頁／官網／後台都不顯示；品項 emo 資料保留，恢復時改回 true
  const HUB_PRICE_ON = false;
  function memberPrice(item, base) {
    if (!item) return 0;
    const price = Number.isFinite(Number(base)) && base !== undefined && base !== null ? Number(base) : Number(item.price);
    if (item.custom_price === true) return price;
    const emo = Number(item.emo);
    if (Number.isFinite(emo) && emo > 0) return emo;
    return Math.round(price * MEMBER_RATE);
  }

  function coerceAlcohol(item) {
    if (ALCOHOL_CATS.includes(item.cat)) return true;
    if (item.note && String(item.note).includes('含酒精')) return true;
    return !!item.alcohol;
  }

  /* 套餐內容：[{key,label,choices:[{zh,add}]}]；choices 以菜單品名（zh）對應同店品項，add＝該選項加價。
   * 例：[{key:'main',label:'主餐',choices:[{zh:'原味貝果',add:0}]},{key:'drink',label:'飲品',choices:[{zh:'美式咖啡',add:0}]}] */
  /* 套餐每欄最多幾個選項（12→16，12/2：加宇治抹茶草莓牛乳；16→20，12/17：加皇家鮮奶茶） */
  const COMBO_CHOICES_MAX = 20;
  function normalizeCombo(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 6).map((s, i) => {
      const choices = (Array.isArray(s && s.choices) ? s.choices : []).slice(0, COMBO_CHOICES_MAX).map(c => {
        const zh = String(typeof c === 'string' ? c : (c && c.zh) || '').trim();
        const add = Math.max(0, Math.min(1000, Math.round(Number(c && c.add)) || 0));
        if (isNoneChoice({ zh })) return { zh: NONE_CHOICE, add: 0, none: true };   // 「不加購」：這欄可以不選（KK 11/24 商業午餐飲品）
        const id = String((c && c.id) || '').trim().slice(0, 40);
        return zh || id ? (id ? { id, zh, add } : { zh, add }) : null;
      }).filter(Boolean);
      const label = String((s && s.label) || '').trim().slice(0, 12);
      return label && choices.length ? { key: String((s && s.key) || 's' + (i + 1)).replace(/[^a-z0-9_]/gi, '').slice(0, 12) || 's' + (i + 1), label, choices } : null;
    }).filter(Boolean);
  }

  /* 套餐選擇欄的「不加購」（KK 11/24）：選了就不出這欄的品項、不加價；不對應任何菜單品項，不影響估清 */
  const NONE_CHOICE = '不加購';
  function isNoneChoice(c) { return !!c && (c.none === true || String(c.zh || '').trim() === NONE_CHOICE); }
  /* 套餐選項對應菜單品項：有 id 先用 id（品項改名也不脫鉤），沒有才用品名；只找同店、非套餐的品項 */
  function comboTarget(choice, items, venue) {
    if (isNoneChoice(choice)) return null;
    const pool = (items || []).filter(x => x.venue === venue && x.cat !== 'COMBO');
    return (choice.id && pool.find(x => x.id === choice.id)) || pool.find(x => x.zh === choice.zh) || null;
  }
  /* 把選項的 id 補齊、品名同步成菜單現名（後台存檔、開機回填時用）；回傳是否有改 */
  function linkCombo(item, items) {
    let changed = false;
    for (const s of item.combo || []) for (const c of s.choices) {
      if (isNoneChoice(c)) continue;
      const m = comboTarget(c, items, item.venue);
      if (m && (c.id !== m.id || c.zh !== m.zh)) { c.id = m.id; c.zh = m.zh; changed = true; }
    }
    return changed;
  }

  /* 後台用文字編輯套餐：每行一個選擇欄「主餐：原味貝果、無花果半半奶油蜂蜜核桃貝果+70」（+數字＝加價） */
  function comboToText(combo) {
    return normalizeCombo(combo).map(s => s.label + '：' + s.choices.map(c => c.zh + (c.add ? '+' + c.add : '')).join('、')).join('\n');
  }
  function comboFromText(text) {
    return normalizeCombo(String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map((l, i) => {
      const k = l.search(/[：:]/);
      const choices = (k < 0 ? '' : l.slice(k + 1)).split(/[、,，]/).map(x => x.trim()).filter(Boolean).map(x => {
        const m = x.match(/^(.*?)\s*\+\s*(\d+)$/);
        return m ? { zh: m[1].trim(), add: Number(m[2]) } : { zh: x, add: 0 };
      });
      return { key: ['main', 'drink', 'side', 's4', 's5', 's6'][i], label: k < 0 ? l : l.slice(0, k).trim(), choices };
    }));
  }

  // 翻譯只供顯示。選項比對、出單與計價一律沿用 label、zh 和 add。
  function translationText(value, max = 80) {
    if (typeof value !== 'string' || /[<>\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/u.test(value)) return '';
    const text = value.trim();
    return text.length <= max && /[^\s\p{Cf}]/u.test(text) ? text : '';
  }
  function optionLanguages(row) {
    const result = {};
    for (const lang of ['en', 'ja', 'ko']) {
      const text = translationText(row && row[lang]);
      if (text) result[lang] = text;
    }
    return result;
  }

  /* 品項自訂選項（KK 11/18，子租戶可改）：[{label,choices:[{zh,add}]}]，單選、第一個為預設；add＝加價（伺服器依 note 計算，不信前端）。
   * 文字格式同套餐：每行一組「辣度：不辣、小辣、大辣」「加蛋：不加、加蛋+20」。標籤最多 6 字（POS 規格膠囊辨識上限） */
  function normalizeOptions(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    return raw.slice(0, 6).map(g => {
      const label = String((g && g.label) || '').replace(/[：:；;]/g, '').trim().slice(0, 6);
      const names = new Set();
      const choices = (Array.isArray(g && g.choices) ? g.choices : []).slice(0, 12).map(c => {
        const zh = String(typeof c === 'string' ? c : (c && c.zh) || '').replace(/[：:；;、,，]/g, '').trim().slice(0, 20);
        const add = Math.max(0, Math.min(1000, Math.round(Number(c && c.add)) || 0));
        if (!zh || names.has(zh)) return null; names.add(zh);
        return { zh, add, ...optionLanguages(c) };
      }).filter(Boolean);
      if (!label || choices.length < 2 || seen.has(label)) return null;
      seen.add(label);
      return { label, choices, ...optionLanguages(g) };
    }).filter(Boolean);
  }
  // 舊編輯表單只懂中文與加價。依兩層中文鍵沿用伺服器譯文，不能依索引猜測改名的選項。
  function preserveOptionTranslations(previousOptions, nextOptions) {
    const previous = normalizeOptions(previousOptions);
    return normalizeOptions(nextOptions).map(group => {
      const old = previous.find(g => g.label === group.label);
      const choices = group.choices.map(({ zh, add }) => {
        const match = old && old.choices.find(c => c.zh === zh);
        return { zh, add, ...optionLanguages(match) };
      });
      return { label: group.label, choices, ...optionLanguages(old) };
    });
  }
  function optionsToText(options) {
    return normalizeOptions(options).map(g => g.label + '：' + g.choices.map(c => c.zh + (c.add ? '+' + c.add : '')).join('、')).join('\n');
  }
  function optionsFromText(text) {
    return normalizeOptions(String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const k = l.search(/[：:]/);
      const choices = (k < 0 ? '' : l.slice(k + 1)).split(/[、,，]/).map(x => x.trim()).filter(Boolean).map(x => {
        const m = x.match(/^(.*?)\s*\+\s*(\d+)$/);
        return m ? { zh: m[1].trim(), add: Number(m[2]) } : { zh: x, add: 0 };
      });
      return { label: k < 0 ? '' : l.slice(0, k).trim(), choices };
    }));
  }
  /* 畫面上的選項文字：「加蛋 +$20」；回寫 note 也是這串，optionPick 會去掉加價尾巴再比對 */
  const optionChoiceText = c => c.zh + (c.add ? ' +$' + c.add : '');
  /* 加購選項 ↔ 庫存品名（12/12）：原物料估清時隱藏對應加購，不把整道餐估清。名稱對庫存表，不是 id。 */
  const OPTION_INV_NAME = {
    '美式炒蛋': ['美式炒蛋'], '綜合炒菇': ['綜合炒菇'],
    '鹽烤雞腿丁': ['醃製雞腿', '去骨雞腿丁'], '馬告豬肉': ['馬告時雨煮豬肉'],
    '燻鮭魚': ['冷凍燻鮭魚'], '生火腿': ['百樂得-生火腿'],
    '奶油起司': ['費城奶油起司'], '無花果醬': ['無花果起司抹醬', '無花果醬'],
    '柚子胡椒': ['柚子胡椒起司抹醬'], '蒔蘿奶油': ['蒔蘿奶油起司抹醬'], '明太子美乃滋': ['明太子美乃滋'],
    '酸種': ['酸種麵包'], '酸種麵包': ['酸種麵包'], '貝果': ['貝果'], '改貝果': ['貝果'], '可頌': ['大可頌'],
    '白飯': ['白飯'],
    '白飯1碗': ['白飯'], '白飯2碗': ['白飯'], '白飯3碗': ['白飯'],
  };
  const optionInvNames = zh => OPTION_INV_NAME[String(zh || '').trim()] || [];
  const optionChoiceOff = (zh, offNames) => {
    if (!offNames || !offNames.size || String(zh || '').trim() === '不加') return false;
    return optionInvNames(zh).some(n => offNames.has(n));
  };
  function assertOptionSoldOut(item, note, offNames) {
    if (!offNames || !offNames.size) return;
    const segs = String(note || '').split(/[；;]/).map(x => x.trim());
    for (const g of normalizeOptions(item && item.options)) {
      const seg = segs.find(x => x.startsWith(g.label + '：') || x.startsWith(g.label + ':'));
      const val = seg ? seg.slice(g.label.length + 1).replace(/\s*\+\s*\$?\d+$/, '').trim() : (g.choices[0] && g.choices[0].zh) || '';
      if (optionChoiceOff(val, offNames)) throw Object.assign(Error(`「${val}」今日估清，請改選其他選項。`), { status: 409 });
    }
  }
  function optionAddonUsages(menuItems, invName) {
    const out = [];
    for (const it of menuItems || []) {
      if (!it || !it.published) continue;
      for (const g of normalizeOptions(it.options)) {
        for (const c of g.choices) {
          if (c.zh === '不加') continue;
          if (optionInvNames(c.zh).includes(invName)) out.push({ id: it.id, zh: it.zh, choice: c.zh, label: g.label });
        }
      }
    }
    return out;
  }
  /* 從備註（「辣度：小辣；加蛋：加蛋 +$20；不要蔥」）算出自訂選項加價；沒選或對不上＝預設（第一個） */
  function optionAdd(item, note) {
    const segs = String(note || '').split(/[；;]/).map(x => x.trim());
    let add = 0;
    for (const g of normalizeOptions(item && item.options)) {
      const seg = segs.find(x => x.startsWith(g.label + '：') || x.startsWith(g.label + ':'));
      const val = seg ? seg.slice(g.label.length + 1).replace(/\s*\+\s*\$?\d+$/, '').trim() : '';
      const c = g.choices.find(x => x.zh === val) || g.choices[0];
      add += c.add;
    }
    return add;
  }

  /* 空間情境計時方案（KK 11/15，lib/pos-space.js）：space_role 'plan'＝入場／延長方案（space_minutes 分鐘，0＝不限時）、'overtime'＝超時每單位；只有空間分類才保留 */
  const SPACE_ROLES = ['plan', 'overtime'];
  function spaceFields(raw, cat) {
    if (!SPACE_CATS.includes(cat) || !SPACE_ROLES.includes(raw.space_role)) return {};
    const m = Math.floor(Number(raw.space_minutes));
    return raw.space_role === 'plan' ? { space_role: 'plan', space_minutes: Number.isFinite(m) ? Math.max(0, Math.min(1440, m)) : 0 } : { space_role: 'overtime' };
  }
  function normalizeItem(raw) {
    const cat = CATS.includes(raw.cat) ? raw.cat : 'FOOD';
    const venue = ITEM_VENUES.includes(raw.venue) ? raw.venue : 'CAFE';
    const price = Number(raw.price); const emo = Number(raw.emo);
    return {
      id: raw.id || uid(),
      venue,
      cat,
      zh: String(raw.zh || '').trim(),
      en: String(raw.en || '').trim(),
      ja: String(raw.ja || '').trim(),
      ko: String(raw.ko || '').trim(),
      price: Number.isFinite(price) ? price : 0,
      emo: Number.isFinite(emo) ? emo : 0,
      points: Math.max(0, Math.min(100000, Math.floor(Number(raw.points)) || 0)),   // 兌換所需點數；0＝不開放點數兌換（餐飲或服務品項都可設）
      note: String(raw.note || '').trim(),
      note_ja: String(raw.note_ja || '').trim(),
      note_en: String(raw.note_en || '').trim(),
      note_ko: String(raw.note_ko || '').trim(),
      ...(venue === 'STAY' && {
        zh_cn: String(raw.zh_cn || '').trim(),
        note_zh_cn: String(raw.note_zh_cn || '').trim(),
      }),
      series: String(raw.series || '').trim().slice(0, 80),
      image: String(raw.image || '').trim(),
      combo: cat === 'COMBO' ? normalizeCombo(raw.combo) : [],   // 套餐內容（只有 COMBO 類別有效）
      options: cat === 'COMBO' ? [] : normalizeOptions(raw.options),   // 自訂選項（辣度、加料…）
      ...(raw.auto_options === false && cat !== 'COMBO' ? { auto_options: false } : {}),   // false＝不套系統預設選項（冰熱、冰塊、飯量、麵量、甜點上餐時間）
      alcohol: coerceAlcohol({ ...raw, cat }),
      published: raw.published === true,
      custom_price: raw.custom_price === true,   // 現場輸入金額（例：其他／客製需求），POS 加點時另外問價
      // 只在 POS／後台加點看得到，不會出現在客人掃碼點餐的菜單；custom_price 一律強制視為 pos_only，
      // 避免客人端 /api/orders/:id/items 的 price 欄位被塞進一個本該由伺服器端信任的覆寫價。
      pos_only: raw.custom_price === true || raw.pos_only === true,
      ...(raw.combo_only === true && cat !== 'COMBO' ? { combo_only: true } : {}),   // 只當套餐內容（KK 11/24）：不單獨出現在任何菜單、POS 加點格，套餐照樣選得到
      sort: Number.isFinite(Number(raw.sort)) ? Number(raw.sort) : 0,
      sold_out: dateOrEmpty(raw.sold_out),               // 估清：記營業日，隔天自動恢復
      // 原物料估清（KK 11/15）：因為哪些原物料（庫存品項 id）缺貨而估清；空陣列＝手動估清。恢復原物料只恢復因它而估清的品項
      sold_out_by: dateOrEmpty(raw.sold_out) && Array.isArray(raw.sold_out_by) ? [...new Set(raw.sold_out_by.map(x => String(x || '').trim().slice(0, 40)).filter(Boolean))].slice(0, 20) : [],
      stock_day: dateOrEmpty(raw.stock_day),             // 剩餘份數：只在這個營業日有效（隔天 03:00 自動失效＝不限量）
      stock_left: stockOrNull(raw.stock_left),           // 剩幾份（null＝不限量）；送單扣、扣到 0＝售完
      available_from: dateOrEmpty(raw.available_from),   // 特餐排程：只在這段營業日可點（含）
      available_to: dateOrEmpty(raw.available_to),
      ...(raw.display_cat && CATS.includes(raw.display_cat) && raw.display_cat !== cat && cat !== 'COMBO' && !['SHOP', 'BOOK', 'LOUNGE', 'QUIET', 'SPACE'].includes(cat) ? { display_cat: raw.display_cat } : {}),   // 顯示分類（只影響分組排序）
      ...(timeOrEmpty(raw.hours_from) && timeOrEmpty(raw.hours_to) && timeOrEmpty(raw.hours_from) !== timeOrEmpty(raw.hours_to) ? { hours_from: timeOrEmpty(raw.hours_from), hours_to: timeOrEmpty(raw.hours_to) } : {}),   // 每日供應時段（沒設＝整個營業時段）
      ...(cat === 'BOOK' ? bookFields(raw) : {}),
      ...spaceFields(raw, cat),
    };
  }
  /* 可點：已發布、今天沒估清、在供應期間內（給 /order 與櫃檯用；官網菜單仍用 publishedOnly） */
  /* 今天剩幾份：有設且是今天營業日才算，否則 null（不限量） */
  function stockLeft(item, now) {
    if (isBook(item)) return Number.isInteger(item.stock_left) ? item.stock_left : null;   // 書籍是實體庫存：不隨營業日歸零
    return item && item.stock_day && item.stock_day === businessDay(now) && Number.isInteger(item.stock_left) ? item.stock_left : null;
  }
  function soldOutToday(item, now) { return (!!item.sold_out && item.sold_out === businessDay(now)) || stockLeft(item, now) === 0; }
  /* ctx.posOnly=true 時才把 pos_only 品項算進可點範圍（POS／後台代客加點用）；
   * 客人掃碼點餐（/order）與任何沒傳 ctx 的呼叫，一律看不到 pos_only 品項。 */
  /* 約書旅空間方案（交誼廳／靜讀室；SPACE 為舊資料相容）與商店零售品都不出餐、不收餐飲服務費。 */
  const SPACE_CATS = ['LOUNGE', 'QUIET', 'SPACE'];
  function isShop(item) { return !!item && (item.cat === 'SHOP' || SPACE_CATS.includes(item.cat)); }
  /* 書籍（BOOK，KK 11/11）：約書旅後台掃 ISBN 造冊，自動成為約書旅 POS 品項。零售品：不上出餐單、不收服務費、不套會員價；
     只在 POS（ctx.posOnly）出現，不進桌邊點餐與官網菜單。庫存（stock_left）是永久本數，賣出扣、作廢回補，不隨營業日歸零 */
  function isBook(item) { return !!item && item.cat === 'BOOK'; }
  /* 零售品（不是餐點）：商店＋書籍。出餐單、服務費、會員價、低消一律排除 */
  function isRetail(item) { return isShop(item) || isBook(item); }
  const ISBN13_RE = /^97[89]\d{10}$/;
  /* ISBN 正規化：去掉連字號／空白，ISBN-10 轉 13 碼；檢查碼錯回 '' */
  function normalizeIsbn(raw) {
    const s = String(raw || '').replace(/[\s-]/g, '').toUpperCase();
    const sum13 = d => [...d.slice(0, 12)].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
    if (/^\d{13}$/.test(s)) return ISBN13_RE.test(s) && (10 - sum13(s) % 10) % 10 === Number(s[12]) ? s : '';
    if (/^\d{9}[\dX]$/.test(s)) {
      const ok = [...s].reduce((a, c, i) => a + (c === 'X' ? 10 : Number(c)) * (10 - i), 0) % 11 === 0;
      if (!ok) return '';
      const b = '978' + s.slice(0, 9);
      return b + (10 - sum13(b) % 10) % 10;
    }
    return '';
  }
  function bookFields(raw) {
    const isbn = normalizeIsbn(raw.isbn);
    return {
      isbn,
      // 書冊條碼（t_96b973b8）：非 ISBN 的 EAN／UPC／Code 128／39／ITF／QR 也能造冊；barcode 是書冊唯一索引（ISBN 書＝ISBN-13，舊資料沒有就用 isbn）
      barcode: String(raw.barcode || isbn || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 200),
      barcode_format: /^[a-z0-9]{1,12}$/.test(String(raw.barcode_format || '')) ? raw.barcode_format : (isbn ? 'isbn13' : ''),
      author: String(raw.author || '').trim().slice(0, 200),
      publisher: String(raw.publisher || '').trim().slice(0, 120),
      list_price: Math.max(0, Math.floor(Number(raw.list_price)) || 0),   // 書上定價（國圖書號中心）；售價 price 可另打折
      pub_date: String(raw.pub_date || '').trim().slice(0, 20),
    };
  }
  /* 菜單依品牌分開（KK 11/11）：取消共用品項。甜點各品牌一份、各自估清；商店零售品（cat SHOP）屬言文字聚落，
     只在會員 App 線上 Stripe 購買，任何品牌 POS／桌邊點餐都看不到。isShared 保留給舊呼叫端，一律 false。
     「這家店的菜單有沒有這項」唯一判斷（KK 11/5：資料來源要統一）：點餐、兌換、POS、App 菜單、預約取餐、官網菜單都走這裡。 */
  const SHARED_CATS = [];
  function isShared() { return false; }
  function isStoreItem(item) { return !!item && item.cat === 'SHOP'; }
  function inVenue(item, venue) { return !!item && !isStoreItem(item) && (!venue || item.venue === venue); }
  function forVenue(items, venue) { return (items || []).filter(it => inVenue(it, venue)); }
  function isOrderable(item, now, ctx) {
    if (!item.published || soldOutToday(item, now)) return false;
    if (isStoreItem(item) && !(ctx && ctx.shop)) return false;   // 商店品只給 App 線上購買（KK 11/11 D4），POS 也不行
    if (isShop(item) && !isStoreItem(item) && !(ctx && (ctx.shop || ctx.posOnly))) return false;   // 空間方案：POS 與線上方案
    if (isBook(item) && !(ctx && ctx.posOnly)) return false;
    if (item.pos_only && !(ctx && ctx.posOnly)) return false;
    if (item.combo_only && !(ctx && ctx.combo)) return false;   // 套餐元件：只在算套餐內容時算可點（menuIndex 帶 combo:true）
    const day = businessDay(now);
    if (item.available_from && day < item.available_from) return false;
    if (item.available_to && day > item.available_to) return false;
    if (!inServiceHours(item, now)) return false;   // 每日供應時段（KK 11/22）
    return true;
  }
  /* 套餐選項跟著單品估清（KK 11/15）：選項對應的單品估清／下架就不能選；任一選擇欄一個都選不了＝套餐整個售完 */
  function comboChoiceOk(choice, items, venue, now) {
    if (isNoneChoice(choice)) return true;
    const m = comboTarget(choice, items, venue);
    return !!m && m.published && !soldOutToday(m, now);
  }
  function comboOffChoices(item, items, now) {
    const out = [];
    for (const s of (item && item.combo) || []) for (const c of s.choices) if (!isNoneChoice(c) && !comboChoiceOk(c, items, item.venue, now)) out.push(c);
    return out;
  }
  function comboAvailable(item, items, now) {
    if (!item || item.cat !== 'COMBO') return true;
    return (item.combo || []).every(s => s.choices.some(c => comboChoiceOk(c, items, item.venue, now)));   // 有「不加購」的欄永遠選得到
  }
  function orderableOnly(doc, now, ctx) {
    const all = doc.items || [];
    return all.filter(it => isOrderable(it, now, ctx) && comboAvailable(it, all, now));
  }

  function parseMenuDoc(value) {
    if (!value || !String(value).trim()) return { version: 1, updated_at: null, items: [] };
    try {
      const j = JSON.parse(value);
      const items = Array.isArray(j.items) ? j.items.map(normalizeItem) : [];
      return { version: Number(j.version) || 1, updated_at: j.updated_at || null, items };
    } catch {
      return { version: 1, updated_at: null, items: [] };
    }
  }

  function validateDoc(doc) {
    if (!doc || !Array.isArray(doc.items)) return { ok: false, error: '格式錯誤' };
    if (JSON.stringify(doc).length > 500000) return { ok: false, error: '菜單資料過大' };
    for (const it of doc.items) {
      if (!it.zh) return { ok: false, error: '品名（中）必填' };
      if (!ITEM_VENUES.includes(it.venue)) return { ok: false, error: '店別無效' };
      if (it.cat === 'BOOK' && it.venue !== 'REST') return { ok: false, error: '書籍只能放在約書旅：' + it.zh };
      if (!CATS.includes(it.cat)) return { ok: false, error: '分類無效' };
      if (!(it.price >= 0) || !(it.emo >= 0)) return { ok: false, error: '價格無效' };
      if (it.cat === 'COMBO' && !(Array.isArray(it.combo) && it.combo.length)) return { ok: false, error: '套餐要有內容（至少一個選擇欄）：' + it.zh };
      // /assets/ 是專案隨站部署的既有靜態圖片（例如約書旅空間方案）；其餘圖片仍只允許上傳檔或 HTTPS。
      if (it.image && !/^(\/uploads\/|\/assets\/|https:\/\/)/.test(it.image)) return { ok: false, error: '圖片網址須為 /uploads/、/assets/ 路徑或 https URL：' + it.zh };
    }
    return { ok: true };
  }

  function touch(doc) {
    return { ...doc, version: doc.version || 1, updated_at: new Date().toISOString(), items: doc.items.slice() };
  }

  function upsertItem(doc, raw) {
    const item = normalizeItem(raw);
    const next = touch(doc);
    const i = next.items.findIndex(x => x.id === item.id);
    if (i >= 0) next.items[i] = item; else next.items.push(item);
    return next;
  }

  function removeItem(doc, id) {
    const next = touch(doc);
    next.items = next.items.filter(x => x.id !== id);
    return next;
  }

  /* 對外可見（官網菜單頁、IG）：已發布且非 POS 限定；pos_only 品項（例：其他）只在 POS／後台加點出現 */
  function publishedOnly(doc) {
    return (doc.items || []).filter(x => x.published && !x.pos_only && !x.combo_only && !isRetail(x));
  }

  function fromSeedRows(rows) {
    const items = (rows || []).map((r, i) => normalizeItem({
      ...r,
      published: false,
      sort: (i + 1) * 10,
      alcohol: r.alcohol === true || ALCOHOL_CATS.includes(r.cat) || (r.note && String(r.note).includes('含酒精')),
    }));
    return touch({ version: 1, items });
  }

  function stringifyDoc(doc) {
    return JSON.stringify(doc);
  }

  function sortItems(items) {
    return items.slice().sort((a, b) => {
      const va = ITEM_VENUES.indexOf(a.venue) - ITEM_VENUES.indexOf(b.venue);
      if (va !== 0) return va;
      const ca = CATS.indexOf(shownCat(a)) - CATS.indexOf(shownCat(b));
      if (ca !== 0) return ca;
      return (a.sort - b.sort) || a.zh.localeCompare(b.zh, 'zh-Hant');
    });
  }

  /* ---- 前台 HTML（space 頁三語共用） ---- */
  const esc = s => (s == null ? '' : String(s)).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = n => 'NT$' + Number(n || 0).toLocaleString('zh-TW');
  const REGULAR_LABEL = { zh: '一般價', en: 'Regular', ja: '一般価格' };
  const MEMBER_LABEL = { zh: '聚落價', en: 'Hub rate', ja: 'ハブ価格' };
  const pick = (label, lang) => label[lang] || label.zh;
  // 公開菜單暫不顯示聚落價的店別（KK 2026-11-04：在咖啡官網先不放聚落價）；POS／App 結帳照常套用
  const HIDE_MEMBER_PRICE_VENUES = ['CAFE', 'BAR'];
  const showMemberPrice = it => HUB_PRICE_ON && !HIDE_MEMBER_PRICE_VENUES.includes(it.venue) && memberPrice(it) > 0 && memberPrice(it) < it.price;

  function groupBy(items, key) {
    const map = {}; const order = [];
    items.forEach(it => { if (!map[it[key]]) { map[it[key]] = []; order.push(it[key]); } map[it[key]].push(it); });
    return order.map(k => [k, map[k]]);
  }

  /* 套餐內容（前台菜單）：欄位名與選項依語系顯示，選項名從同一份菜單找對應品項的 en/ja，找不到才退回中文 */
  const COMBO_SLOT = {
    en: { 主餐: 'Main', 飲品: 'Drink', 貝果: 'Bagel', 飯糰: 'Onigiri', 甜點: 'Dessert', 麵: 'Noodles' },
    ja: { 主餐: 'メイン', 飲品: 'ドリンク', 貝果: 'ベーグル', 飯糰: 'おにぎり', 甜點: 'デザート', 麵: '麺' },
    ko: { 主餐: '메인', 飲品: '음료', 貝果: '베이글', 飯糰: '주먹밥', 甜點: '디저트', 麵: '면' },
  };
  const comboSlotLabel = (zh, lang) => (COMBO_SLOT[lang] && COMBO_SLOT[lang][zh]) || zh;
  function comboChoiceName(c, lang, items) {
    if (isNoneChoice(c)) return lang === 'en' ? 'None' : lang === 'ja' ? 'なし' : lang === 'ko' ? '선택 안 함' : NONE_CHOICE;
    if (lang !== 'en' && lang !== 'ja' && lang !== 'ko') return c.zh;
    const m = (items || []).find(x => (c.id && x.id === c.id) || x.zh === c.zh);
    return (m && m[lang]) || (lang === 'ja' && m && m.en) || c.zh;
  }
  let ctxItems = [];

  /* 官網縮圖：同網域 /ig-media 加 ?w=，原檔給 IG；外站網址不改 */
  function accelImage(url, w) {
    if (!url) return '';
    const s = String(url);
    const m = s.match(/^(?:https:\/\/(?:www\.)?emoji\.tw)?(\/ig-media\/(?:assets|posts)\/[A-Za-z0-9._-]+)(?:\?.*)?$/i);
    if (!m) return s;
    const n = Number(w);
    const width = n === 240 || n === 440 || n === 720 || n === 1080 ? n : 440;
    return m[1] + '?w=' + width;
  }

  function renderItem(item, lang) {
    const mp = memberPrice(item);
    const showOrig = showMemberPrice(item);
    const priceHtml = showOrig
      ? '<span class="now">' + pick(MEMBER_LABEL, lang) + ' ' + money(mp) + '</span><span class="orig">' + pick(REGULAR_LABEL, lang) + ' ' + money(item.price) + '</span>'
      : '<span class="now">' + money(item.price) + '</span>';
    return '<li class="menu-item' + (item.image ? ' menu-item--img' : '') + '">' +
      (item.image ? '<img class="menu-item__img" src="' + esc(accelImage(item.image, 440)) + '" alt="' + esc(item.zh) + '" loading="lazy" decoding="async">' : '') +
      '<div class="menu-item__names">' +
      (item.series ? '<span class="menu-item__series">' + esc(item.series) + '</span>' : '') +
      '<span class="menu-item__zh">' + esc((lang !== 'zh' && item[lang]) || item.zh) + '</span>' +
      (lang !== 'zh' ? (item[lang] ? '<span class="menu-item__en">' + esc(item.zh) + '</span>' : '') : (item.en ? '<span class="menu-item__en">' + esc(item.en) + '</span>' : '')) +
      (function (n) { return n ? '<div class="menu-item__note">' + esc(n) + '</div>' : ''; })((lang !== 'zh' && item['note_' + lang]) || item.note) +
      (item.cat === 'COMBO' && item.combo && item.combo.length ? '<div class="menu-item__note">' + item.combo.map(function (s) { return esc(comboSlotLabel(s.label, lang) + (lang === 'en' ? ': ' : '：') + s.choices.map(function (c) { var n = comboChoiceName(c, lang, ctxItems); return n + (c.add ? (lang === 'en' ? ' (+' + c.add + ')' : '（+' + c.add + '）') : ''); }).join(' / ')); }).join('<br>') + '</div>' : '') +
      '</div><div class="menu-item__price">' + priceHtml + '</div></li>';
  }

  function renderGroup(cat, items, lang, labels) {
    const label = (labels && labels[cat]) || catLabelOf(cat, items[0] && items[0].venue) || { zh: cat, en: '', ja: cat };
    const sub = lang === 'zh' && !labels ? label.en : '';
    return '<section class="menu-group"><div class="menu-group__head">' +
      '<h3 class="menu-group__zh">' + esc(pick(label, lang)) + '</h3>' +
      (sub ? '<span class="menu-group__en">' + esc(sub) + '</span>' : '') +
      '</div>' + (labels && items.some(it => it._webSubCat)
        ? groupBy(items, '_webSubCat').map(([subcat, subitems]) => {
          const sublabel = catLabelOf(subcat, subitems[0].venue) || { zh: subcat };
          return '<div class="menu-subgroup"><h4>' + esc(pick(sublabel, lang)) + '</h4><ul class="menu-list">' + subitems.map(it => renderItem(it, lang)).join('') + '</ul></div>';
        }).join('')
        : '<ul class="menu-list">' + items.map(it => renderItem(it, lang)).join('') + '</ul>') + '</section>';
  }

  // items 須已 sortItems；依店別（在咖啡／三點水）再依分類分組
  function renderMenuHtml(items, lang, emptyText, labels, policy) {
    lang = lang || 'zh'; ctxItems = items || [];
    if (!items || !items.length) return '<p class="menu-empty">' + esc(emptyText || '') + '</p>';
    let html = groupBy(items, 'venue').map(([venue, list]) => {
      const label = VENUE_LABEL[venue] || { zh: venue, en: '' };
      const title = lang === 'en' || lang === 'ko' ? (label[lang] || label.zh) : label.zh;
      const sub = lang === 'en' || lang === 'ko' ? label.zh : label.en;
      return '<section class="menu-venue" id="menu-' + venue.toLowerCase() + '"><h2 class="menu-venue__title">' +
        esc(title) + '<span class="menu-venue__sub">' + esc(sub) + '</span></h2>' +
        groupBy(list.map(it => ({ ...it, _shown: shownCat(it) })), '_shown').map(([cat, l]) => renderGroup(cat, l, lang, labels)).join('') + '</section>';
    }).join('');
    if (items.some(showMemberPrice)) {
      const N = {
        zh: '聚落價限已加入聚落者享有。加入方式：購買等等空間會員方案或單日會員。',
        en: 'Hub rates are for Hub members only. Join by buying a Stay Square membership plan or a day pass.',
        ja: 'ハブ価格は、ハブに参加された方のみ。等等空間の会員プランまたは1日会員の購入で参加できます。',
      };
      html += '<p class="menu-notice">' + esc(pick(N, lang)) + '</p>';
    }
    // The official websites and member menu use the same localized dining rules.
    if (policy) {
      for (const row of policy) html += '<p class="menu-notice">' + esc(row.label) + ' · ' + esc(row.value) + '</p>';
    }
    if (!policy && items.some(it => it.venue === 'CAFE') && cafePolicyActive()) {
      const C = {
        zh: cafeServiceActive() ? '在咖啡內用：平日每人低消一杯飲料；週六日每人低消 NT$300；平日不限時、假日限時 2 小時；另加 10% 服務費（外帶不收）。' : '在咖啡內用：平日每人低消一杯飲料；週六日每人低消 NT$300。平日不限時、假日限時 2 小時。外帶不適用。',
        en: cafeServiceActive() ? 'For dine-in at cafe: one drink per person on weekdays; NT$300 minimum spend per person on Saturday and Sunday; no time limit on weekdays, 2 hours on Sat–Sun; plus a 10% service charge (not for takeaway).' : 'For dine-in at cafe: one drink per person on weekdays; NT$300 minimum spend per person on Saturday and Sunday. No time limit on weekdays; 2 hours on Sat–Sun. Not applicable to takeaway.',
        ja: cafeServiceActive() ? '在咖啡の店内利用は、平日お一人様1ドリンク、土日はお一人様 NT$300 の最低利用額。平日は時間制限なし、土日は2時間。サービス料 10% を別途頂戴します（お持ち帰りは除く）。' : '在咖啡の店内利用は、平日お一人様1ドリンク、土日はお一人様 NT$300 の最低利用額。平日は時間制限なし、土日は2時間。テイクアウトは対象外です。',
        ko: cafeServiceActive() ? '매장 이용 시 평일에는 1인 1음료, 토·일요일에는 1인 최소 NT$300 주문이 필요합니다. 평일에는 시간제한이 없으며 주말에는 2시간으로 제한됩니다. 서비스 요금 10%가 추가됩니다 (포장 제외).' : '매장 이용 시 평일에는 1인 1음료, 토·일요일에는 1인 최소 NT$300 주문이 필요합니다. 평일에는 시간제한이 없으며 주말에는 2시간으로 제한됩니다. 포장에는 적용되지 않습니다.',
      };
      html += '<p class="menu-notice">' + esc(pick(C, lang)) + '</p>';
    }
    if (!policy && items.some(it => it.venue === 'BAR') && barPolicyActive()) {
      const B = {
        zh: '三點水低消每人週日至週四 NT$300、週五週六 NT$600，另加 10% 服務費（外帶不收）。',
        en: '3AM minimum spend: NT$300 per person Sun–Thu, NT$600 on Fri–Sat, plus a 10% service charge (not for takeout).',
        ja: '三點水（3AM）は最低ご利用額 お一人様 日〜木 NT$300・金土 NT$600、別途サービス料 10%（お持ち帰りは除く）。',
      };
      html += '<p class="menu-notice">' + esc(pick(B, lang)) + '</p>';
    }
    if (items.some(it => it.alcohol)) {
      html += '<p class="menu-notice">未滿十八歲禁止飲酒。禁止酒駕。 / No alcohol under 18. Don\'t drink and drive.</p>';
    }
    return html;
  }

  global.MenuLib = {
    translationText, preserveOptionTranslations,
    CATS, VENUES, ITEM_VENUES, CAT_LABEL, CAT_LABEL_VENUE, catLabelOf, VENUE_LABEL, BAR_CATS, BAR_STATION_CATS, MEMBER_RATE, HUB_PRICE_ON, BAR_POLICY_FROM, CAFE_POLICY_FROM, CAFE_SERVICE_FROM, CAFE_SERVICE_UNTIL, CAFE_SERVICE_RESUME, SERVICE_RATE, MIN_SPEND, CAFE_MIN_SPEND, CAFE_EXTRA_HOLIDAYS, cafeHoliday, barPolicyActive, cafePolicyActive, cafeServiceActive, minSpendOf, cafeMinimumOf, serviceCharge, memberPrice, activeVenue, CAFE_LAST_ORDER, orderWindow, guestVenue, orderableInWindow, businessDay, stationOf, uid, normalizeItem, parseMenuDoc, validateDoc,
    normalizeCombo, comboTarget, linkCombo, NONE_CHOICE, isNoneChoice, comboToText, comboFromText, normalizeOptions, optionsToText, optionsFromText, optionChoiceText, optionInvNames, optionChoiceOff, assertOptionSoldOut, optionAddonUsages, optionAdd, upsertItem, removeItem, publishedOnly, orderableOnly, isOrderable, comboChoiceOk, comboOffChoices, comboAvailable, isShop, SPACE_CATS, isBook, isRetail, normalizeIsbn, ISBN13_RE, isShared, isStoreItem, inVenue, forVenue, SHARED_CATS, soldOutToday, stockLeft, shownCat, hasServiceHours, inServiceHours, serviceHoursText, STOCK_MAX, fromSeedRows, stringifyDoc, sortItems, touch, renderMenuHtml, accelImage,
  };
})(typeof window !== 'undefined' ? window : globalThis);
