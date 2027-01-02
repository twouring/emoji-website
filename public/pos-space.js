/* POS 空間情境（KK 11/15，server 規則在 lib/pos-space.js）：等等空間、約書旅以共享空間計時制營業。
   結帳頁左側桌況換成「入場看板」：席位（選擇席號）＋入場單（E01–E99），每張卡倒數剩餘時間；
   右側仍是原本的結帳面板（收方案款＝開始計時；離場有超時再補收），面板上方加入場資訊列（延長／離場／補印）。
   宿主（pos.html＋pos-ops.js）須先定義：esc、api、toast、num、SCOPE、BRAND_LABEL、MENU_DOC、POS_DATA、POS_TABLE、posSelectTable、
   ensureOperator、OPERATOR、posConfirm、ordersBeep、ticketCanvas、starSend、canPrint、starHint、clockText、applicationTime。 */
/* XSS：本檔 innerHTML 模板內所有來自資料的字串（席號、品名、時間文字）一律經 esc()，數字經 num()/Number()；其餘是程式常數。 */
const SPACE_STATE = {
  unpaid: ['sp-unpaid', '待收款'], ready: ['sp-ready', '線上已付'], ok: ['sp-ok', '使用中'], open: ['sp-ok', '不限時'], soon: ['sp-soon', '快到時'],
  grace: ['sp-grace', '寬限中'], over: ['sp-over', '超時'], stale: ['sp-stale', '待確認離場'], left: ['sp-gone', '待補收'],
};
/* 入場管理依狀態分區（KK 11/17）：要處理的排前面；每個狀態只屬於一區 */
const SPACE_GROUPS = [
  { key: 'over', label: '超時', states: ['over', 'stale'], hint: '請客人離場或補收超時費' },
  { key: 'left', label: '已離場・待補收', states: ['left'], hint: '補收超時費後結清' },
  { key: 'unpaid', label: '待收款', states: ['unpaid'], hint: '收款後開始計時' },
  { key: 'ready', label: '線上已付・未到場', states: ['ready'], hint: '掃會員卡確認入場' },
  { key: 'inside', label: '在場', states: ['soon', 'grace', 'ok', 'open'] },
];
let SPACE_ALERTED = new Set();
function posSpaceOn(){ return !!(SCOPE && POS_DATA && POS_DATA.space_settings && POS_DATA.space_settings.mode === 'space'); }
function spaceCfg(){ return (POS_DATA && POS_DATA.space_settings) || { grace_min: 15, unit_min: 60, max_hours: 0, warn_min: 10, capacity: 0, seats: [], seat_cats: [] }; }
function spacePlans(upgradeId, reserved = false){
  const passes = SCOPE === 'STAY' ? spaceCfg().stay_passes : null;
  const tickets = reserved ? passes?.reserved_plans : passes?.plans;
  return (MENU_DOC?.items || []).filter(it => {
    if (!(it.published && it.venue === SCOPE && it.space_role === 'plan')) return false;
    if (reserved && (!spaceAssignedId(it.id) || it.id === 'm_stay_space_assigned_month')) return false;
    if (String(it.id).startsWith('m_stay_upgrade_')) return it.id === upgradeId;
    if (SCOPE === 'STAY' && spaceAssignedId(it.id) && it.id !== 'm_stay_space_assigned_month') {
      return tickets?.some(p => p.id === it.id && p.price === it.price && p.hours*60 === it.space_minutes);
    }
    return true;
  }).sort((a, b) => Number(b.id === upgradeId) - Number(a.id === upgradeId) || (a.sort || 0) - (b.sort || 0));
}
function spaceOvertimeItem(cat, info = {}){
  const list = (MENU_DOC?.items || []).filter(it => it.published && it.venue === SCOPE && it.space_role === 'overtime');
  if (SCOPE !== 'STAY') return list.find(it => it.cat === cat) || list[0] || null;
  // 票價跟首次入場走。舊版沒有 hourly_id，補印時只看第一張票，忽略後續延長方案。
  let id = info.hourly_id;
  if (!id) {
    const first = String(info.plan || '').split('、')[0];
    if (/指定席|二樓專屬區|Private (?:Zone|Area)|assigned/i.test(first)) id = /尖峰|peak/i.test(first) ? 'm_stay_space_overtime_peak' : 'm_stay_space_overtime_fixed';
    else if (/自由席|三樓開放區|Public (?:Zone|Area)|等等空間|open seat|Stay Square/i.test(first)) id = 'm_stay_space_overtime_1_hour';
  }
  return list.find(it => it.id === id) || null;
}
/* 入場要不要選席號（與 lib/pos-space.js seatRequired 同規則）：設定勾選的分類，或等等空間二樓專屬區（固定位，KK 12/28） */
const spaceAssignedId = id => String(id || '').startsWith('m_stay_space_assigned_') && id !== 'm_stay_space_assigned_mattress';
function spaceNeedSeat(it){ const c = spaceCfg(); return !!it && c.seats.length > 0 && (c.seat_cats.includes(it.cat) || (SCOPE === 'STAY' && spaceAssignedId(it.id || it.item_id))); }
const spaceSeatTitle = () => SCOPE === 'STAY' ? '固定位' : '預選席位';
function spaceReservedSeats(){
  return SCOPE === 'STAY' ? (spaceCfg().stay_passes?.reserved || []) : [];
}
// S codes remain in API payloads and DOM keys. Show the same signs as the kiosk.
const STAY_SEAT_LABELS = ['A3','A4','A5','A6','A7','B3','B4','B5','B6','B7'];
function spaceSeatLabel(seat, venue = SCOPE){
  if (venue !== 'STAY' || !/^S(?:[1-9]|10)$/.test(seat)) return seat;
  return STAY_SEAT_LABELS[Number(seat.slice(1)) - 1];
}
function spaceSeatCode(label, venue = SCOPE){
  const index = venue === 'STAY' ? STAY_SEAT_LABELS.indexOf(String(label).trim().toUpperCase()) : -1;
  return index < 0 ? label : 'S' + (index + 1);
}
function spaceShortName(zh){
  let text = String(zh || '');
  if (SCOPE === 'STAY') text = text.replace(/自由席|三樓開放區 Public Zone ?/g, '三樓開放區').replace(/指定席|二樓專屬區 Private Zone ?/g, '二樓專屬區');
  return text.replace(/^空間使用費｜/, '').replace(/^(等等空間|貴賓室)/, '').trim() || text;
}
/* 補登離場時間解析（台北時間）：「HH:MM」＝入場後第一次出現的那個時刻；「M/D HH:MM」指定日期（年取入場那年）。須晚於入場、不晚於現在，否則 null */
function spaceLeaveAt(text, inIso, now = Date.now()){
  const s = String(text || '').trim(), inMs = new Date(inIso).getTime(); if (!Number.isFinite(inMs)) return null;
  const m = /^(?:(\d{1,2})\/(\d{1,2})\s+)?(\d{1,2}):(\d{2})/.exec(s); if (!m) return null;
  const h = Number(m[3]), mi = Number(m[4]); if (h > 23 || mi > 59) return null;
  const TZ = 8 * 3600e3, inTw = new Date(inMs + TZ);
  let at;
  if (m[1]) { at = Date.UTC(inTw.getUTCFullYear(), Number(m[1]) - 1, Number(m[2]), h, mi) - TZ; }
  else { at = Date.UTC(inTw.getUTCFullYear(), inTw.getUTCMonth(), inTw.getUTCDate(), h, mi) - TZ; if (at < inMs) at += 86400e3; }
  return at > inMs && at <= now ? new Date(at) : null;
}
const spaceMd = d => { const t = new Date(new Date(d).getTime() + 8 * 3600e3); return `${t.getUTCMonth() + 1}/${t.getUTCDate()}`; };
const spaceDur = m => { m = Math.max(0, Math.round(m)); return m < 60 ? `${m} 分` : `${Math.floor(m / 60)} 時${m % 60 ? ` ${m % 60} 分` : ''}`; };
/* 依現在時間重算狀態（伺服器值會落後最多 15 秒；每 30 秒就地更新卡片文字，不重畫） */
function spaceLive(sp, now = Date.now()){
  if (!sp) return null;
  const c = spaceCfg();
  if (sp.out_at) return { state: 'left', text: `離場 ${clockText(sp.out_at)}` };
  if (!sp.in_at && sp.prepaid) return { state: 'ready', text: `${sp.member || '會員'}・${sp.assigned ? '依預約時段計時' : '掃碼入場後計時'}` };
  if (!sp.in_at) return { state: 'unpaid', text: '收款後開始計時' };
  if (!sp.due_at) return { state: 'open', text: `已使用 ${spaceDur((now - Date.parse(sp.in_at)) / 60000)}` };
  const diff = (Date.parse(sp.due_at) - now) / 60000;
  const left = SCOPE === 'STAY' ? Math.ceil(diff) : diff;
  if (left > c.warn_min) return { state: 'ok', text: `剩 ${spaceDur(left)}` };
  if (left > 0) return { state: 'soon', text: `剩 ${spaceDur(left)}` };
  if (-left <= c.grace_min) return { state: 'grace', text: `已超 ${spaceDur(-left)}・寬限內不收` };
  const units = Math.ceil((-left - c.grace_min) / c.unit_min);
  return { units, state: -left > c.grace_min + 120 ? 'stale' : 'over', text: `已超 ${spaceDur(-left)}・計 ${units} 單位` };
}
/* 狀態文字以「・」分段，每段不斷行（避免「已超 1 時 30／分」這種斷法） */
const spaceTextHtml = t => { const a = String(t).split('・'); return a.map((x, i) => `<span class="sp-nw">${esc(x)}${i < a.length - 1 ? '<span aria-hidden="true">・</span>' : ''}</span>`).join(''); };   // 分隔點黏在前一段尾巴，換行時不會在行首／行尾懸著
function spaceCardHtml(s){
  const sp = s.space, live = spaceLive(sp), [cls, label] = SPACE_STATE[live.state] || SPACE_STATE.ok;
  const plan = (sp.plans || []).map(p => spaceShortName(p.zh)).join('＋') || '—';
  return `<button type="button" class="sp-card ${cls}${s.table === POS_TABLE ? ' on' : ''}" data-pos-table="${esc(s.table)}" data-space-in="${esc(sp.in_at || '')}" data-space-due="${esc(sp.due_at || '')}" data-space-out="${esc(sp.out_at || '')}" aria-label="${esc(spaceSeatLabel(s.table))}，${esc(label)}，${esc(live.text)}">
    <span class="sp-head"><b class="sp-no">${esc(spaceSeatLabel(s.table))}</b><span class="pill sp-pill" data-space-label>${esc(label)}</span>${sp.headcount > 1 ? `<span class="sp-hc">${Number(sp.headcount)} 位</span>` : ''}</span>
    <span class="sp-plan">${esc(plan)}</span>
    <span class="sp-times"><span class="sp-nw">${sp.in_at ? `入 ${esc(clockText(sp.in_at))}` : '未入場'}</span>${sp.due_at ? ` <span class="sp-nw">→ <b>離 ${esc(clockText(sp.due_at))}</b></span>` : ''}</span>
    <span class="sp-left" data-space-text>${spaceTextHtml(live.text)}</span>
    ${s.unpaid_amount ? `<span class="sp-due">待收 NT$${num(s.unpaid_amount)}</span>` : ''}
  </button>`;
}
const STAY_AREA_INFO = {
  public: {name:'三樓開放區', floor:3, details:'工作區和閱讀區可自由選位，不編席號。另有閣樓、貓咪房、電話亭、Wi-Fi、電源及自助吧。\n\n可選半日 6 小時、全日 12 小時或年約（每月扣款，共 12 期）。三樓方案不含二樓專屬區。'},
  private: {name:'二樓專屬區', floor:2, details:'入場時需選擇個人席，一席一人。設有淋浴間及交誼廳，廳內備有電視、音響等設備。\n\n固定時數票及月票都含同時段三樓開放區的使用權，可使用工作區、閱讀區、閣樓、貓咪房、電話亭及自助吧，不必再開一張入場單。'},
};
function spaceAreaButton(key){
  return SCOPE === 'STAY' ? `<button type="button" class="sp-area-info" aria-haspopup="dialog" data-area-info="${key}" aria-label="${STAY_AREA_INFO[key].name}介紹">區域介紹</button>` : '';
}
function bindSpaceAreaButtons(host){
  host.querySelectorAll('[data-area-info]').forEach(button => button.onclick = () => {
    const area = STAY_AREA_INFO[button.dataset.areaInfo];
    const dlg = document.createElement('dialog');
    // 保留 op-overlay，讓掃描槍在查看照片時不會觸發進出場。
    dlg.className = 'op-overlay sp-area-dialog';
    dlg.setAttribute('aria-label', area.name + '介紹');
    dlg.innerHTML = `<div class="sp-area-head"><h2>${esc(area.name)}</h2><button type="button" class="btn btn--solid" autofocus>關閉</button></div>
      <div data-area-photos></div>
      ${area.details.split('\n\n').map(text => `<p>${esc(text)}</p>`).join('')}
      <p>兩區皆可 24 小時自助入場。首次入場依即時可用席位及清潔時段安排。</p>`;
    dlg.querySelector('.sp-area-head button').onclick = () => dlg.close();
    dlg.onclose = () => {
      dlg.remove();
      // 入場看板可能在看圖期間因輪詢重繪。
      const trigger = button.isConnected ? button : host.querySelector(`[data-area-info="${button.dataset.areaInfo}"]`);
      trigger?.focus();
    };
    document.body.appendChild(dlg);
    dlg.showModal();
    window.StayAreaGallery?.mount(dlg.querySelector('[data-area-photos]'), area.floor, 'zh');
  });
}
function spaceSeatTaken(){
  return new Set([...(POS_DATA?.sessions || []).map(s => s.table), ...(spaceCfg().stay_passes?.blocked || [])]);
}
function spaceCleaningCard(t, record){
  const detail = record ? '確認清潔完成' : '暫不開放';
  return `<button type="button" class="sp-card sp-clean" ${record ? 'data-clean-seat="'+esc(t)+'"' : 'disabled'}><span class="sp-head"><b class="sp-no">${esc(spaceSeatLabel(t))}</b></span><span class="sp-plan">待清潔</span><span class="sp-left">${detail}</span></button>`;
}
function spaceBoardHtml(d){
  const c = spaceCfg(), sum = d.space_summary || {}, sessions = (d.sessions || []).filter(s => s.space), legacy = (d.sessions || []).filter(s => !s.space);   // 切成空間前開的一般桌，照樣列出來結帳
  const bySeat = new Map(sessions.map(s => [s.table, s]));
  const blocked = new Set(c.stay_passes?.blocked || []);
  const reserved = spaceReservedSeats();
  const seatCard = (t, staffOnly) => {
    if (bySeat.has(t)) return spaceCardHtml(bySeat.get(t));
    if (blocked.has(t)) return spaceCleaningCard(t, c.stay_passes?.cleaning?.[t]);
    if (staffOnly) return `<button type="button" class="sp-card sp-reserved" data-space-reserved="${esc(t)}"><span class="sp-head"><b class="sp-no">${esc(spaceSeatLabel(t))}</b></span><span class="sp-plan">保留位</span><span class="sp-left">＋ 現場開單</span></button>`;
    return `<button type="button" class="sp-card sp-free" data-space-seat="${esc(t)}" aria-label="${esc(spaceSeatLabel(t))} 空席，點一下入場"><span class="sp-head"><b class="sp-no">${esc(spaceSeatLabel(t))}</b></span><span class="sp-plan">空席</span><span class="sp-left">＋ 入場</span></button>`;
  };
  const seats = c.seats.map(t => seatCard(t, false)).join('');
  const others = sessions.filter(s => !c.seats.includes(s.table) && !reserved.some(r => r.seat === s.table)).sort((a, b) => String(a.table).localeCompare(String(b.table), 'zh-Hant', { numeric: true }));
  const inside = sum.inside ?? sessions.filter(s => !s.space.out_at).reduce((a, s) => a + (s.space.headcount || 1), 0);
  const stat = (k, v) => `<span class="sp-stat"><small>${esc(k)}</small><b>${v}</b></span>`;
  return `<div class="sp-board"><div class="ops-head"><h2>入場管理</h2><div class="sp-head-acts"><button type="button" class="btn btn--solid" id="sp-scan">掃碼進出</button><button type="button" class="btn btn--ghost" id="sp-enter">＋ 入場</button>${SCOPE === 'STAY' ? '<button type="button" class="btn btn--ghost" id="sp-members">會員</button>' : ''}</div></div>
    <div class="sp-stats" aria-label="今日統計">${stat('在場', `${num(inside)}${c.capacity ? `／${num(c.capacity)}` : ''} 人`)}${stat('今日人次', num(sum.people || 0))}${stat('平均停留', sum.avg_stay_min != null ? spaceDur(sum.avg_stay_min) : '—')}${stat('超時收入', 'NT$' + num(sum.overtime_amount || 0))}</div>
    ${c.seats.length ? `<h3 class="sp-sub sp-sub--seats">${SCOPE === 'STAY' ? '二樓專屬區' : spaceSeatTitle()} ${spaceAreaButton('private')} <span class="kds-count">${c.seats.filter(t => bySeat.has(t) || blocked.has(t)).length}／${c.seats.length}</span><small>${SCOPE === 'STAY' ? '固定位・點空位入場' : esc(c.seat_cats.map(x => MenuLib.CAT_LABEL[x]?.zh || x).join('、'))}</small></h3><div class="sp-grid" data-space-zone="seats">${seats}</div>` : ''}
    ${reserved.length ? `<h3 class="sp-sub sp-sub--seats">二樓保留位 <span class="kds-count">${reserved.filter(r => bySeat.has(r.seat) || blocked.has(r.seat)).length}／${reserved.length}</span><small>僅限店員開單，不對外開放</small></h3><div class="sp-grid" data-space-zone="reserved">${reserved.map(r => seatCard(r.seat, true)).join('')}</div>` : ''}
    ${SCOPE === 'STAY' ? `<h3 class="sp-sub sp-sub--public">三樓開放區 ${spaceAreaButton('public')} <small>不編號，入場單 E01 起・在場 ${num(others.filter(s => s.space.in_at && !s.space.out_at).reduce((a, s) => a + (s.space.headcount || 1), 0))} 人</small></h3>` : ''}
    ${others.length ? SPACE_GROUPS.map(g => { const l = others.filter(s => g.states.includes(spaceLive(s.space).state)); return l.length ? `<h3 class="sp-sub sp-sub--${g.key}">${esc(g.label)} <span class="kds-count">${l.length}</span>${g.hint ? `<small>${esc(g.hint)}</small>` : ''}</h3><div class="sp-grid" data-space-group="${g.key}">${l.map(spaceCardHtml).join('')}</div>` : ''; }).join('') : (SCOPE === 'STAY' ? '<p class="hint">目前沒有人入場。' : '<h3 class="sp-sub">入場單</h3><p class="hint">目前沒有入場單。') + '會員出示 App 會員卡按「掃碼進出」；現場購買按「＋ 入場」。</p>'}
    ${legacy.length ? `<h3 class="sp-sub">一般單 <small>切換情境前開的單，結清後照舊清桌</small></h3><div class="sp-grid">${legacy.map(s => `<button type="button" class="sp-card sp-unpaid${s.table === POS_TABLE ? ' on' : ''}" data-pos-table="${esc(s.table)}" aria-label="${esc(spaceSeatLabel(s.table))} 一般單"><span class="sp-head"><b class="sp-no">${esc(spaceSeatLabel(s.table))}</b><span class="pill sp-pill">一般單</span></span><span class="sp-plan">${Number(s.lines?.length || 0)} 項</span>${s.unpaid_amount ? `<span class="sp-due">待收 NT$${num(s.unpaid_amount)}</span>` : ''}</button>`).join('')}</div>` : ''}
    <p class="hint sp-rule">超時 ${Number(c.grace_min)} 分鐘內不收費，之後每 ${Number(c.unit_min)} 分鐘計 1 單位${c.max_hours ? `；連續使用上限 ${Number(c.max_hours)} 小時` : ''}。規則在「設定 → 營業情境」。</p></div>`;
}
// Change the displayed plan text only. Staff controls and order IDs stay the same.
const STAY_PLAN_LANGUAGES = [
  ['zh-TW', '繁體中文'], ['zh-CN', '简体中文'], ['en', 'English'], ['ja', '日本語'], ['ko', '한국어']
];
function spacePlanCopy(item, lang) {
  const key = lang === 'zh-CN' ? 'zh_cn' : lang;
  if (SCOPE !== 'STAY' || lang === 'zh-TW') return { name: spaceShortName(item.zh), note: item.note };
  return {
    name: (item[key] || spaceShortName(item.zh)).replace(/^空间使用费｜/, ''),
    note: item['note_' + key] || item.note,
  };
}
const STAY_TICKET_TEXT = {
  'zh-TW': {hours:' 小時', area:'二樓專屬區', tomorrow:'明日', open:'開放', buy:'可購買', paused:'暫停販售', sold:'售完', duration:'超過時數上限', total:'合計', unlimited:'不限時',
    rule:'二樓單次票預計離場時間為 06:00–11:59 或 18:00–21:59。每日 10:00–12:00、20:00–22:00 清潔。週五及週六各自 18:00 至隔日 06:00 前入場為尖峰價。'},
  'zh-CN': {hours:' 小时', area:'二楼专属区', tomorrow:'明天', open:'开放', buy:'可购买', paused:'暂停销售', sold:'售罄', duration:'超过时长上限', total:'合计', unlimited:'不限时',
    rule:'二楼单次票预计离场时间为 06:00–11:59 或 18:00–21:59。每日 10:00–12:00、20:00–22:00 清洁。周五及周六各自 18:00 至次日 06:00 前入场适用高峰价。'},
  en: {hours:' hrs', area:'2F Private Area', tomorrow:'tomorrow', open:'Opens', buy:'Available', paused:'Unavailable', sold:'Sold out', duration:'Exceeds duration limit', total:'Total', unlimited:'Unlimited',
    rule:'2F passes must end at 06:00–11:59 or 18:00–21:59. Cleaning is daily from 10:00–12:00 and 20:00–22:00. Peak rates apply from 18:00 on Fridays and Saturdays until 06:00 the next day.'},
  ja: {hours:'時間', area:'2階専用エリア', tomorrow:'明日', open:'から入場可', buy:'購入可', paused:'販売休止中', sold:'完売', duration:'利用時間の上限を超えています', total:'合計', unlimited:'時間無制限',
    rule:'2階の利用終了予定時刻は06:00～11:59または18:00～21:59です。清掃は毎日10:00～12:00、20:00～22:00です。金曜と土曜の各18:00から翌朝06:00前までの入場にはピーク料金が適用されます。'},
  ko: {hours:'시간', area:'2층 전용 구역', tomorrow:'내일', open:'입장 가능', buy:'구매 가능', paused:'판매 중지', sold:'매진', duration:'이용 시간 초과', total:'합계', unlimited:'시간 제한 없음',
    rule:'2층 1회권은 06:00–11:59 또는 18:00–21:59에 이용이 끝나야 합니다. 매일 10:00–12:00, 20:00–22:00에 청소합니다. 금요일과 토요일 각각 18:00부터 다음 날 06:00 전까지 입장 시 피크 요금이 적용됩니다.'}
};
// 入場時數一律依伺服器報價顯示。POS 裝置可能不是台灣時區。
function stayOpeningLabel(next, now, lang = 'zh-TW'){
  const text = STAY_TICKET_TEXT[lang];
  const local = ms => new Date(ms + 8 * 3600000).toISOString();
  const at = local(next), today = local(now).slice(0, 10);
  const prefix = at.startsWith(today) ? '' : at.startsWith(local(now + 86400000).slice(0, 10)) ? text.tomorrow + ' ' : spaceMd(next) + ' ';
  const time = prefix + at.slice(11, 16);
  return lang === 'en' ? text.open + ' ' + time : time + (lang === 'ja' ? '' : ' ') + text.open;
}
function stayTicketGrid(tickets, plans, pick, now, lang = 'zh-TW'){
  const text = STAY_TICKET_TEXT[lang];
  if (!tickets.length) return '';
  const buttons = tickets.map(t => {
    const available = !t.reason && plans.some(p => p.id === t.id);
    const scheduled = t.reason === 'cleaning' && Number.isFinite(t.next);
    const price = scheduled ? t.nextPrice : t.price;
    const status = available ? text.buy : scheduled ? stayOpeningLabel(t.next, now, lang)
      : t.reason === 'duration' ? text.duration : t.reason === 'sold' ? text.sold : text.paused;
    return `<button type="button" class="sp-plan-opt sp-ticket" data-plan="${esc(t.id)}" aria-pressed="${available && t.id === pick}" ${available ? '' : 'disabled'}>
      <b>${Number(t.hours)}${esc(text.hours)}</b>${Number.isFinite(price) ? `<span>NT$${num(price)}</span>` : ''}<small>${esc(status)}</small></button>`;
  });
  return `<h3 class="sp-sub" lang="${lang}">${esc(text.area)}</h3>
    <p class="hint" lang="${lang}">${esc(text.rule)}</p>
    <div class="sp-ticket-grid" lang="${lang}">${buttons.join('')}</div>`;
}
/* 入場對話框：選方案（＋人數／席號）→ 回傳 {item_id,headcount,seat} 或 null */
function pickSpacePlan({ seat = '', reserved = false, title = '入場', timedOnly = false, headcount: hc0 = 1, fixedHeadcount = false, upgradeId, space, reload } = {}){
  return new Promise(resolve => {
    let planLang = 'zh-TW';
    let pick, hc = hc0, st = seat, refreshTimer, lastQuote;
    const ov = document.createElement('div'); ov.className = 'op-overlay'; document.body.appendChild(ov);
    const done = v => { if (refreshTimer) clearTimeout(refreshTimer); ov.remove(); resolve(v); };
    const paint = () => {
      const c = spaceCfg(), used = spaceSeatTaken();
      if (reserved && (used.has(seat) || !spaceReservedSeats().some(r => r.seat === seat))) {
        toast('保留位狀態已變動，請重新選位。');
        return done(null);
      }
      const free = reserved ? [seat] : c.seats.filter(t => !used.has(t));
      if (!free.includes(st)) st = '';
      let plans = spacePlans(timedOnly ? upgradeId : null, reserved).filter(p => !timedOnly || p.space_minutes > 0);
      const fixed = timedOnly && SCOPE === 'STAY' && (space?.fixed_upgrades || space?.assigned || space?.plans?.some(line => spaceAssignedId(line.item_id)));
      const tickets = SCOPE === 'STAY' && !timedOnly ? (reserved ? c.stay_passes?.reserved_plans : c.stay_passes?.plans) || [] : [];
      if (timedOnly && SCOPE === 'STAY') plans = plans.filter(p => fixed ? p.id === upgradeId : !spaceAssignedId(p.id));
      if (fixed && space.upgrade_price) plans = plans.map(p => ({ ...p, price: space.upgrade_price }));
      plans = plans.filter(p => !tickets.some(t => t.id === p.id && t.reason));
      const stay = timedOnly && SCOPE === 'STAY' && !fixed && space?.hourly_id;
      const pending = stay && (space.hourly_pending || space.plans?.some(p => !p.paid));
      const hour = stay && !pending && spaceOvertimeItem(null, space);
      const upgrade = hour && plans.find(p => p.id === upgradeId);
      const count = space?.hourly_count || 0;
      const recommend = upgrade && count + Math.max(1, spaceLive(space).units || 0) >= 4;
      if (hour) {
        const single = { ...hour, space_minutes: 60 };
        if (upgrade) {
          const price = Math.max(0, upgrade.price - (space.hourly_credit || 0));
          const full = { ...upgrade, price, space_minutes: 720 - space.plan_minutes };
          plans = plans.filter(p => p !== upgrade);
          plans.unshift(...(recommend ? [full, single] : [single, full]));
        } else plans.unshift(single);
      }
      if (seat && !reserved) plans = plans.filter(p => spaceNeedSeat(p));   // 點空的固定位：只列要坐固定位的方案
      if (fixed && !plans.length) {
        toast('目前無符合清潔及時數限制的升級方案。');
        return done(null);
      }
      const others = plans.filter(p => !tickets.some(t => t.id === p.id));
      const groups = [...new Set(others.map(p => p.cat))];
      // 換時段或售完時不可自動改買別張票，需由店員重新選擇。
      if (pick === undefined) pick = (seat && tickets.length ? plans.find(p => tickets.some(t => t.id === p.id)) : plans[0])?.id || '';
      const it = plans.find(p => p.id === pick);
      if (!it) pick = '';
      const needSeat = !timedOnly && (reserved || !!seat || spaceNeedSeat(it));
      if (needSeat) hc = 1;
      const text = STAY_TICKET_TEXT[planLang];
      const localized = SCOPE === 'STAY' && planLang !== 'zh-TW';
      const scroll = ov.querySelector('.sp-dialog')?.scrollTop || 0;
      ov.innerHTML = `<div class="op-card sp-dialog${tickets.length ? ' sp-ticket-dialog' : ''}" role="dialog" aria-label="${esc(title)}"><h2>${esc(title)}</h2>
        ${SCOPE === 'STAY' && (plans.length || tickets.length) ? `<label class="sp-plan-language">方案語言 <select data-plan-lang>${STAY_PLAN_LANGUAGES.map(([id, name]) => `<option value="${id}" lang="${id}"${id === planLang ? ' selected' : ''}>${name}</option>`).join('')}</select></label>` : ''}
        ${reserved ? '<p class="sp-reserved-note">限現場單人入場。開單後仍不對外開放。</p>' : ''}
        ${pending ? '<p class="hint">先結清原票與加時費，即可再選超時 1 小時。</p>' : ''}
        ${upgrade ? `<p class="hint">${recommend ? '<b>建議升至 12 小時</b>，比逐時計費省。' : '從第 4 個計費小時起，建議升至 12 小時。'}${count ? `已加 ${count} 小時，每人可折抵 NT$${num(Math.min(space.hourly_credit, upgrade.price))}。` : ''}</p>` : ''}
        ${stayTicketGrid(tickets, plans, pick, c.stay_passes?.now ?? Date.now(), planLang)}
        ${others.length ? groups.map(g => `<h3 class="sp-sub">${esc(planLang === 'zh-CN' && g === 'SPACE' ? '空间方案' : MenuLib.CAT_LABEL[g]?.[planLang] || MenuLib.CAT_LABEL[g]?.zh || g)}</h3><div class="sp-plans">${others.filter(p => p.cat === g).map(p => `<button type="button" class="sp-plan-opt" data-plan="${esc(p.id)}" aria-pressed="${p.id === pick}"><b lang="${planLang}">${esc(spacePlanCopy(p, planLang).name)}</b><span>${p.price || localized ? 'NT$' + num(p.price) : '0 元'}${p.space_minutes ? '' : '・' + esc(text.unlimited)}</span></button>`).join('')}</div>`).join('') : tickets.length ? '' : '<p class="a-empty">這個品牌還沒有計時方案，請到後台菜單新增（space_role: plan）。</p>'}
        ${SCOPE === 'STAY' && it && spacePlanCopy(it, planLang).note ? `<p class="hint">${tickets.some(t => t.id === it.id) ? `<b lang="${planLang}">${esc(spacePlanCopy(it, planLang).name)}</b><br>` : ''}<span lang="${planLang}">${esc(spacePlanCopy(it, planLang).note)}</span> ${timedOnly || it.id === 'm_stay_space_member_entry' ? '' : spaceAreaButton(spaceAssignedId(it.id) ? 'private' : 'public')}</p>` : ''}
        ${needSeat && !reserved ? `<h3 class="sp-sub">席位</h3><div class="sp-plans">${free.map(t => `<button type="button" class="sp-plan-opt sp-seat-opt" data-seat="${esc(t)}" aria-pressed="${t === st}"><b>${esc(spaceSeatLabel(t))}</b></button>`).join('') || '<p class="a-empty">席位已滿</p>'}</div>` : ''}
        ${it && !needSeat && !fixedHeadcount ? `<h3 class="sp-sub">人數</h3><div class="sp-hc-row"><button type="button" class="btn btn--ghost" data-hc="-1" aria-label="減少人數">−</button><b aria-live="polite">${hc} 位</b><button type="button" class="btn btn--ghost" data-hc="1" aria-label="增加人數">＋</button></div>` : ''}
        ${it && it.id === upgradeId ? `<p class="hint">升級後從原入場時間起算 ${Number(space?.upgrade_hours || 12)} 小時，僅補原票差額。</p>` : ''}
        ${it ? `<p class="sp-total">${esc(text.total)} <b>NT$${num(it.price * hc)}</b>${it.space_minutes ? '・' + (localized ? num(it.space_minutes/60) + esc(text.hours) : spaceDur(it.space_minutes)) : '・' + esc(text.unlimited)}</p>` : ''}
        <div class="op-card-actions"><button type="button" class="btn btn--ghost" data-cancel>取消</button><button type="button" class="btn btn--solid" data-ok ${it && (!needSeat || st) ? '' : 'disabled'}>${timedOnly ? '延長' : '開入場單'}</button></div></div>`;
      ov.querySelector('.sp-dialog').scrollTop = scroll;
      bindSpaceAreaButtons(ov);
      const language = ov.querySelector('[data-plan-lang]');
      if (language) language.onchange = () => {
        if (!STAY_PLAN_LANGUAGES.some(([id]) => id === language.value)) return;
        planLang = language.value;
        paint();
        ov.querySelector('[data-plan-lang]')?.focus();
      };
      ov.querySelectorAll('[data-plan]:not(:disabled)').forEach(b => b.onclick = () => { pick = b.dataset.plan; paint(); });
      ov.querySelectorAll('[data-seat]').forEach(b => b.onclick = () => { st = b.dataset.seat; paint(); });
      ov.querySelectorAll('[data-hc]').forEach(b => b.onclick = () => { hc = Math.min(20, Math.max(1, hc + Number(b.dataset.hc))); paint(); });
      ov.querySelector('[data-cancel]').onclick = () => done(null);
      const ok = ov.querySelector('[data-ok]');
      if (it && !ok.disabled) ok.onclick = () => done({ item_id: pick, headcount: hc, seat: needSeat ? st : '', ...(reserved && {reserved:true}) });
    };
    if (SCOPE !== 'STAY' || timedOnly) return paint();
    // 看板輪詢會更新庫存及席位，原本開著的對話框也要採用同一份報價。
    ov.classList.add('sp-stay-entry');
    ov.refreshStayPlans = () => {
      const c = spaceCfg(), quote = JSON.stringify([c.stay_passes, c.seats, [...spaceSeatTaken()]]);
      if (lastQuote === quote) return;
      lastQuote = quote;
      paint();
    };
    ov.refreshStayPlans();
    // 不等下次輪詢，於整點重取價格、可售時數與「明日」標示。
    if (reload && ov.isConnected) {
      const hour = 3600000;
      const schedule = delay => {
        refreshTimer = setTimeout(async () => {
          if (!ov.isConnected) return;
          await reload();
          if (ov.isConnected) schedule(hour - Date.now() % hour + 100);
        }, delay);
      };
      const now = Date.now(), quotedAt = spaceCfg().stay_passes?.now;
      schedule(quotedAt + hour <= now ? 0 : hour - now % hour + 100);
    }
  });
}
async function spaceEnter(seat, reload, reserved = false){
  const title = reserved ? `${spaceSeatLabel(seat)} 保留位` : seat ? `${spaceSeatLabel(seat)} 入場` : '入場';
  const p = await pickSpacePlan({ seat, reserved, title, reload }); if (!p) return;
  return ensureOperator(async () => {
    try {
      const out = await api('/admin/orders/space/entries', { method: 'POST', body: { ...p, venue: SCOPE, operator_id: OPERATOR?.id } });
      toast(`已開入場單 ${spaceSeatLabel(out.table)}，請收款 NT$${num(out.amount)}${out.item.price ? '' : '（0 元直接結帳即開始計時）'}`);
      await reload(); posSelectTable(out.table);
    } catch (e) { toast(e.message); }
  });
}
function bindSpaceBoard(host, reload){
  document.querySelectorAll('.sp-stay-entry').forEach(ov => ov.refreshStayPlans());
  bindSpaceAreaButtons(host);
  const en = host.querySelector('#sp-enter'); if (en) en.onclick = () => spaceEnter('', reload);
  const sc = host.querySelector('#sp-scan'); if (sc) sc.onclick = () => spaceScan(reload);
  const mb = host.querySelector('#sp-members'); if (mb) mb.onclick = () => spaceMembers();
  host.querySelectorAll('[data-clean-seat]').forEach(b => b.onclick = () => {
    const seat = b.dataset.cleanSeat, record = spaceCfg().stay_passes?.cleaning?.[seat];
    if (!record) return reload();
    return ensureOperator(async () => {
      const question = spaceReservedSeats().some(r => r.seat === seat)
        ? spaceSeatLabel(seat) + ' 已完成清潔，可再次由店員開單？'
        : spaceSeatLabel(seat) + ' 已實際完成清潔，可以重新販售？';
      if (!await posConfirm(question, {title:'確認座位清潔',ok:'已清潔'})) return;
      try {
        await api('/admin/orders/space/cleaned',{method:'POST',body:{venue:'STAY',seat,id:record.id,out_at:record.out_at,operator_id:OPERATOR?.id}});
        toast(spaceSeatLabel(seat) + ' 已確認清潔完成');
      } catch (e) { toast(e.message); }
      await reload();
    });
  });
  host.querySelectorAll('[data-space-seat]').forEach(b => b.onclick = () => spaceEnter(b.dataset.spaceSeat, reload));
  host.querySelectorAll('[data-space-reserved]').forEach(b => b.onclick = () => spaceEnter(b.dataset.spaceReserved, reload, true));
  host.querySelectorAll('.sp-card[data-pos-table]').forEach(b => b.onclick = () => posSelectTable(b.dataset.posTable));
}
/* 結帳面板左欄上方：入場資訊卡（KK 11/19 改版）。由上到下：狀態＋剩餘／超時（主角）→ 方案與人數 → 時間格 → 主動作 → 次要動作；補印降成文字鍵 */
function spacePanelHtml(cur){
  if (!cur || !cur.space) return '';
  const sp = cur.space, live = spaceLive(sp), [cls, label] = SPACE_STATE[live.state] || SPACE_STATE.ok;
  const btn = (id, t, kind) => `<button type="button" class="btn ${kind === 'main' ? 'btn--solid sp-bar-main' : 'btn--ghost'}" id="${id}">${t}</button>`;
  const plan = (sp.plans || []).map(p => spaceShortName(p.zh)).join('＋');
  const cell = (k, v, extra = '') => `<span class="sp-bar-t${extra}"><small>${k}</small><b>${v}</b></span>`;
  const times = [sp.paid_at ? cell(sp.member_entry ? '會員入場' : sp.online ? '線上付款' : '付款', esc(spacePaidText(sp.paid_at))) : '', cell('入場', sp.in_at ? esc(clockText(sp.in_at)) : '—'), cell('預計離場', sp.due_at ? esc(clockText(sp.due_at)) : sp.in_at ? '不限時' : '—', ' sp-bar-due'), sp.out_at ? cell('實際離場', esc(clockText(sp.out_at))) : ''].filter(Boolean);
  const main = sp.prepaid && !sp.in_at ? btn('sp-checkin', sp.assigned ? '依預約時段入場' : '入場（開始計時）', 'main') : live.state === 'stale' ? btn('sp-leave-fix', '補登離場時間', 'main') : sp.in_at && !sp.out_at ? btn('sp-leave', '離場', 'main') : '';
  const fixed = SCOPE === 'STAY' && (sp.fixed_upgrades || sp.assigned || sp.plans?.some(p => spaceAssignedId(p.item_id)));
  const subs = (live.state === 'stale' && sp.in_at && !sp.out_at ? btn('sp-leave', '現在離場') : '') + (sp.in_at && !sp.out_at && (!fixed || sp.upgrade_id) ? btn('sp-extend', fixed ? '補差額升級' : '延長') : '') + (sp.out_at ? btn('sp-resume', '取消離場') : '');
  return `<section class="sp-bar ${cls}" role="group" aria-label="入場資訊">
    <div class="sp-bar-head"><span class="pill sp-pill">${esc(label)}</span>${plan ? `<span class="sp-bar-plan">${esc(plan)}</span>` : ''}${sp.headcount > 1 ? `<span class="sp-bar-hc">${Number(sp.headcount)} 位</span>` : ''}</div>
    <p class="sp-bar-left" aria-live="polite">${spaceTextHtml(live.text)}</p>
    <div class="sp-bar-times" style="--n:${times.length}">${times.join('')}</div>
    ${sp.limit_hit && !sp.out_at ? `<p class="sp-bar-warn">已連續使用滿 ${spaceCfg().max_hours} 小時，請客人離場；要繼續使用請離場後重新入場。</p>` : ''}
    ${main || subs ? `<div class="sp-bar-acts">${main}${subs ? `<div class="sp-bar-subs">${subs}</div>` : ''}</div>` : ''}
    ${sp.in_at ? `<button type="button" class="sp-bar-link" id="sp-reprint">補印入場單</button>` : ''}
    ${sp.prepaid && !sp.in_at ? `<button type="button" class="sp-bar-link" id="sp-refund">退單（退款給客人）</button>` : ''}
  </section>${cur.lines?.length ? '<h3 class="sp-lines-h">待收款項</h3>' : ''}`;
}
// 離場、補登和掃碼共用同一份伺服器報價。取消比較視窗時尚未離場。
async function submitSpaceLeave(id, body = {}, headers){
  const url = '/admin/orders/sessions/' + id + '/space/leave';
  const payload = SCOPE === 'STAY' ? { ...body, check_upgrade: true } : body;
  for (;;) {
    const out = await api(url, { method: 'POST', body: { ...payload }, headers });
    const q = out.suggest_upgrade;
    if (!q) return out;
    const decision = await pickFrom({
      title: `建議升至 12 小時，可省 NT$${num(q.hourly_due - q.upgrade_due)}`, cols: 2,
      options: [
        { value: 'upgrade', label: `升級補 NT$${num(q.upgrade_due)}`, sub: '原入場起算，已扣已付超時費' },
        { value: 'hourly', label: `逐時收 NT$${num(q.hourly_due)}`, sub: `${q.units} 小時 × ${q.headcount} 人` },
      ],
    });
    if (!decision) return null;
    Object.assign(payload, { decision, quote_id: q.quote_id });
  }
}
function spaceLeaveDue(out){
  const reason = out.upgraded ? '已升至 12 小時' : out.overtime_units ? `超時 ${out.overtime_units} 小時 × ${out.headcount} 人` : '尚有未結品項';
  return reason + (out.due ? `，請補收 NT$${num(out.due)}` : '，請完成 0 元結帳');
}
function bindSpacePanel(host, cur, reload){
  if (!cur || !cur.space) return;
  const on = (id, fn) => { const b = host.querySelector('#' + id); if (b) b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await fn(); } finally { b.disabled = false; } }; };
  on('sp-extend', async () => {
    const p = await pickSpacePlan({ title: `${spaceSeatLabel(cur.table)} 延長`, timedOnly: true, headcount: cur.space.headcount || 1, fixedHeadcount: true, upgradeId: cur.space.upgrade_id, space: cur.space }); if (!p) return;
    try { await api('/admin/orders/sessions/' + cur.id + '/space/extend', { method: 'POST', body: { item_id: p.item_id, hourly_count: cur.space.hourly_count } }); toast('已加上延長方案，請結帳'); await reload(); } catch (e) { toast(e.message); }
  });
  const leave = async outAt => {
    let headers;
    if (outAt && DATA?.super !== true) { const pin = await askManagerPin('補登離場時間需要店長確認'); if (!pin) return; headers = { 'X-Manager-Pin': pin }; }
    try {
      const out = await submitSpaceLeave(cur.id, outAt ? { out_at: outAt } : {}, headers);
      if (!out) return;
      if (out.closed) { toast(`${spaceSeatLabel(out.table)} 已離場，使用 ${spaceDur(out.used_minutes)}，沒有超時`); await printSpaceExit({ ...out, lines: cur.lines }); }
      else toast(spaceLeaveDue(out));
      await reload();
    } catch (e) { toast(e.message); }
  };
  on('sp-leave', async () => {
    const live = spaceLive(cur.space);
    if (!await posConfirm(`${spaceSeatLabel(cur.table)} 離場？\n入場 ${clockText(cur.space.in_at)}，現在 ${clockText(new Date().toISOString())}（${live.text}）。\n有超時會自動加上超時費用，再照一般流程收款。`, { title: '離場', ok: '離場' })) return;
    await leave();
  });
  on('sp-leave-fix', async () => {
    /* 補登離場（KK 11/21）：忘了按離場常是好幾天前的單；時間以「入場後第一次出現的 HH:MM」計，也可寫 M/D HH:MM。舊版當成今天，會算出幾十小時超時被擋 */
    const inAt = new Date(cur.space.in_at);
    const v = await pickReason({ title: `${spaceSeatLabel(cur.table)} 實際離場時間（入場 ${spaceMd(inAt)} ${clockText(cur.space.in_at)}）`, presets: cur.space.due_at ? [`${clockText(cur.space.due_at)}（方案到期）`] : [], placeholder: '例：18:30 或 11/18 09:00', maxlength: 16 }); if (!v) return;
    const at = spaceLeaveAt(v, cur.space.in_at);
    if (!at) return toast('請輸入 HH:MM 或 M/D HH:MM，且要晚於入場、早於現在');
    if (!await posConfirm(`${spaceSeatLabel(cur.table)} 補登離場：${spaceMd(at)} ${clockText(at.toISOString())}\n使用 ${spaceDur(Math.floor((at - inAt) / 60000))}，有超時會自動加上超時費用。`, { title: '補登離場時間', ok: '補登' })) return;
    await leave(at.toISOString());
  });
  on('sp-checkin', () => spaceCheckin({ id: cur.id, table: cur.table, member: cur.space.member, need_seat: (cur.space.plans || []).some(p => spaceNeedSeat(p)) }, reload));
  on('sp-resume', async () => { if (!await posConfirm(`取消 ${spaceSeatLabel(cur.table)} 的離場？離場自動加的超時費用會移除，繼續計時。`, { ok: '取消離場' })) return; try { await api('/admin/orders/sessions/' + cur.id + '/space/resume', { method: 'POST', body: {} }); toast('已取消離場，繼續計時'); await reload(); } catch (e) { toast(e.message); } });
  /* 線上預付還沒入場的退單（KK 11/23）：店長識別碼＋原因，Stripe 退款、作廢發票、收回點數與未啟用會籍 */
  on('sp-refund', async () => {
    const amt = Number(cur.space.paid_total) || 0;
    if (!await posConfirm(`${spaceSeatLabel(cur.table)} ${cur.space.member || '會員'} 退單？\n會把 NT$${num(amt)} 退回客人的卡（Stripe，入帳約 5–10 個工作天），作廢發票、收回累點${cur.space.plans?.length ? '與未啟用的方案' : ''}，這張入場單會收掉。`, { title: '退單', ok: '退單並退款', cancel: '先不要' })) return;
    const reason = await pickReason({ title: '退單原因（會記在操作紀錄）', presets: ['客人取消', '重複購買', '買錯方案', '無法到場'] }); if (!reason) return;
    let headers;
    if (DATA?.super !== true) { const pin = await askManagerPin('退單需要店長確認'); if (!pin) return; headers = { 'X-Manager-Pin': pin }; }
    try {
      const out = await api('/admin/orders/sessions/' + cur.id + '/space/refund', { method: 'POST', body: { reason }, headers });
      toast(`${spaceSeatLabel(out.table)} 已退單：${out.online_refund?.existing ? 'Stripe 先前已退款' : '已退款'} NT$${num(out.amount)}${out.entitlement_removed ? '，方案已收回' : ''}`);
      await reload();
    } catch (e) { toast(e.message); }
  });
  on('sp-reprint', () => printSpaceEntry({ paid_at: cur.space.paid_at, online: cur.space.online,
    in_at: cur.space.in_at, due_at: cur.space.due_at, seat: cur.table, headcount: cur.space.headcount,
    hourly_id: cur.space.hourly_id, upgrade_id: cur.space.upgrade_id, plan_minutes: cur.space.plan_minutes,
    plan: (cur.space.plans || []).map(p => p.zh).join('、') }, { reprint: true }));
}
/* 空間情境換位（KK 12/28「換桌要對應桌況」）：選項＝桌況上的固定位，使用中的停用；公共位不編號、不用換；不併單、不轉外帶。
   伺服器 /sessions/:id/move 以 posSpace.moveCheck 再擋一次。 */
function spaceMoveTargets(cur){
  const c = spaceCfg(), busy = spaceSeatTaken();
  return c.seats.filter(t => t !== cur.table).map(t => ({ table: t, busy: busy.has(t) }));
}
function spaceMove(cur, reload){
  if (spaceReservedSeats().some(r => r.seat === cur.table)) return posConfirm('保留位入場單不能換位。', { title: '換位', ok: '知道了', cancel: null });
  const need = cur.space?.assigned === true || (cur.space?.plans || []).some(p => spaceNeedSeat(p));
  if (!need) return posConfirm(`${spaceSeatLabel(cur.table)} 不需選位或換位。\n${SCOPE === 'STAY' ? '如需固定位，請先離場，再以二樓專屬區方案入場。' : '如需選位，請先離場，再以需選位的方案入場。'}`, { title: '換位', ok: '知道了', cancel: null });
  const opts = spaceMoveTargets(cur);
  const { ov, close } = pickOverlay(`<h3>${esc(spaceSeatLabel(cur.table))} 換到哪個${spaceSeatTitle()}？${tipIcon('只列桌況上的' + spaceSeatTitle() + '；使用中的不能選，入場單不能併單。')}</h3><div class="pos-move-grid">${opts.map(o => `<button type="button" class="pos-move-opt ${o.busy ? 'busy' : ''}" data-to="${esc(o.table)}"${o.busy ? ' disabled' : ''}><b>${esc(spaceSeatLabel(o.table))}</b><small>${o.busy ? '使用中' : '空位'}</small></button>`).join('') || '<p class="a-empty">沒有其他' + spaceSeatTitle() + '</p>'}</div><div class="pos-move-foot"><span></span><button type="button" class="btn btn--ghost" data-cancel>取消</button></div>`, '換位');
  ov.onclick = e => { if (e.target === ov) close(); };
  ov.querySelector('[data-cancel]').onclick = close;
  ov.querySelectorAll('[data-to]:not([disabled])').forEach(b => b.onclick = async () => {
    close();
    try { const out = await api('/admin/orders/sessions/' + cur.id + '/move', { method: 'POST', body: { table_no: b.dataset.to } }); toast(`已從 ${spaceSeatLabel(out.from)} 換到 ${spaceSeatLabel(out.table)}`); POS_TABLE = out.table; await reload(); }
    catch (e) { toast(e.message); }
  });
}
/* 掃碼進出：掃會員卡後先確認再入場／離場。相機或掃描槍都可以（pickMemberCard，QR 區分大小寫）；掃描槍在入場看板直接掃時由 posWedgeScan 帶 scanned 進來。 */
async function spaceScan(reload, scanned){
  const tok = scanned || await pickMemberCard({ title: '掃會員卡確認進出', hint: '請客人打開 App「出示會員卡」，把 QR 對準框內。掃完會請你確認入場或離場。' }); if (!tok) return;
  return ensureOperator(async () => {
    let out;
    try { out = await api('/admin/orders/space/scan', { method: 'POST', body: { token: tok, venue: SCOPE, operator_id: OPERATOR?.id } }); }
    catch (e) { toast(e.message); return; }
    if (out.action === 'enter') {
      const extra = out.pending ? '\n待首次進場，確認後會啟用方案。' : '';
      let seat = '';
      if (out.need_seat) { seat = await spacePickSeat(`${out.member || ''} 選${spaceSeatTitle()}（${out.plan_label || out.plan || '二樓專屬區'}）`); if (!seat) return; }
      else if (!await posConfirm(`${out.member} 入場？\n${out.plan_label || out.plan || '會員入場'}${extra}`, { title: '確認入場', ok: '入場' })) return;
      try { out = await api('/admin/orders/space/enter', { method: 'POST', body: { token: tok, venue: SCOPE, seat, operator_id: OPERATOR?.id } }); }
      catch (e) { toast(e.message); return; }
      toast(`${out.member} 已入場（${spaceSeatLabel(out.table)}）${out.activated ? '，方案已啟用' : ''}`);
      await printSpaceEntry(out.space_started); await reload(); posSelectTable(out.table); return;
    }
    if (out.action === 'checkin') {
      if (!out.need_seat && !await posConfirm(`${out.member} 入場開始計時？\n${out.plan || '線上已付'}`, { title: '確認入場', ok: '入場' })) return;
      return spaceCheckin(out, reload);
    }
    if (out.action === 'inside') {
      await reload(); posSelectTable(out.table);
      const cur = (POS_DATA?.sessions || []).find(s => s.id === out.id);
      const live = cur && cur.space ? spaceLive(cur.space).text : (out.plan || '在場內');
      if (!await posConfirm(`${out.member}（${spaceSeatLabel(out.table)}）離場？\n${live}\n有超時會自動加上超時費用，再照一般流程收款。`, { title: '確認離場', ok: '離場' })) return;
      try {
        const r = await submitSpaceLeave(out.id);
        if (!r) return;
        if (r.closed) { toast(`${spaceSeatLabel(r.table)} 已離場，使用 ${spaceDur(r.used_minutes)}，沒有超時`); await printSpaceExit({ ...r, lines: (cur && cur.lines) || [] }); }
        else toast(spaceLeaveDue(r));
        await reload();
      } catch (e) { toast(e.message); }
    }
  });
}
/* 選空的席位（固定位／靜讀室），回席號或 '' */
function spacePickSeat(title){
  const c = spaceCfg(), used = spaceSeatTaken();
  return new Promise(resolve => {
    const ov = document.createElement('div'); ov.className = 'op-overlay'; document.body.appendChild(ov);
    const done = v => { ov.remove(); resolve(v); };
    ov.innerHTML = `<div class="op-card sp-dialog" role="dialog" aria-label="選席位"><h2>${esc(title)}</h2><div class="sp-plans">${c.seats.map(t => `<button type="button" class="sp-plan-opt sp-seat-opt" data-seat="${esc(t)}"${used.has(t) ? ' disabled' : ''}><b>${esc(spaceSeatLabel(t))}</b>${used.has(t) ? c.stay_passes?.cleaning?.[t] ? '<span>待清潔</span>' : '<span>使用中</span>' : ''}</button>`).join('') || '<p class="a-empty">席位已滿</p>'}</div><div class="op-card-actions"><button type="button" class="btn btn--ghost" data-cancel>取消</button></div></div>`;
    ov.querySelectorAll('[data-seat]:not([disabled])').forEach(b => b.onclick = () => done(b.dataset.seat));
    ov.querySelector('[data-cancel]').onclick = () => done('');
  });
}
/* 線上已付（會員 App 貴賓室）到場：靜讀室先選席號，再開始計時並印入場單 */
async function spaceCheckin(info, reload){
  let seat = '';
  if (info.need_seat) {
    seat = await spacePickSeat(`${info.member || ''} 選${spaceSeatTitle()}`);
    if (!seat) return;
  }
  try {
    const out = await api('/admin/orders/sessions/' + info.id + '/space/checkin', { method: 'POST', body: { seat } });
    toast(`${info.member || ''} 已入場（${spaceSeatLabel(out.table)}）`);
    await printSpaceEntry(out.space_started); await reload(); posSelectTable(out.table);
  } catch (e) { toast(e.message); }
}
/* 等等空間會員清單：App 線上購買／現場開通的方案、狀態、在不在場 */
const SPACE_MEMBER_STATE = { pending: '待首次進場', active: '有效', expired: '已到期' };
const SPACE_MEMBER_SRC = { stripe: 'App 線上購買', 'pos-manual': '現場開通', yan: '點數兌換' };
async function spaceMembers(){
  let d; try { d = await api('/admin/orders/space/members'); } catch (e) { toast(e.message); return; }
  const ov = document.createElement('div'); ov.className = 'op-overlay'; document.body.appendChild(ov);
  let f = '';
  const paint = () => {
    const list = (d.members || []).filter(m => !f || (m.name + m.phone + m.plan_label).includes(f));
    ov.innerHTML = `<div class="op-card sp-dialog sp-members" role="dialog" aria-label="等等空間會員"><h2>等等空間會員 <small>${num(d.members.length)} 筆</small></h2>
      <input type="search" class="sp-mem-q" placeholder="搜尋姓名、電話末碼、方案" value="${esc(f)}" autocomplete="off">
      <div class="sp-mem-list">${list.map(m => `<div class="sp-mem"><b>${esc(m.name || '（未填姓名）')}</b><span>${esc(m.plan_label)}・${esc(SPACE_MEMBER_SRC[m.source] || m.source)}</span><span class="pill">${esc(SPACE_MEMBER_STATE[m.state] || m.state)}</span>${m.inside ? '<span class="pill sp-mem-in">在場</span>' : ''}<small>${esc(m.phone)} 購買 ${esc(applicationTime(m.purchased_at))}${m.ends_at ? `・到期 ${esc(applicationTime(m.ends_at))}` : ''}</small></div>`).join('') || '<p class="a-empty">沒有符合的會員</p>'}</div>
      <p class="hint">會員到場：按「掃碼進出」掃 App 會員卡，第一次進場會自動啟用方案。</p>
      <div class="op-card-actions"><button type="button" class="btn btn--solid" data-cancel>關閉</button></div></div>`;
    const q = ov.querySelector('.sp-mem-q'); q.oninput = () => { f = q.value.trim(); const pos = q.selectionStart; paint(); const n = ov.querySelector('.sp-mem-q'); n.focus(); n.setSelectionRange(pos, pos); };
    ov.querySelector('[data-cancel]').onclick = () => ov.remove();
  };
  paint();
}
/* 入場單／離場單（58mm 熱感紙；沒接印表機就跳提示） */
function spaceRuleText(c, ot){
  return `超時 ${c.grace_min} 分鐘內不收費，之後每${c.unit_min === 60 ? '小時' : ' ' + c.unit_min + ' 分鐘'}${ot ? ` NT$${num(ot.price)}／人` : ' 另計'}`;
}
/* 入場單下半部（KK 11/17）：Wi-Fi、使用規則（超時費用、中途離場交帳單夾、離場結算）、moji 插圖＋祝福語；中英各一行，字級 ≥18 點 */
function spaceSlipExtras(c, cat, info){
  const ot = spaceOvertimeItem(cat, info), unit = c.unit_min === 60 ? 'hour' : c.unit_min + ' min';
  const minutes = info.plan_minutes ?? (Date.parse(info.due_at) - Date.parse(info.in_at)) / 60000;
  const canUpgrade = SCOPE === 'STAY' && !/二樓專屬區|指定席/.test(info.plan || '') && info.due_at && (info.upgrade_id === undefined ? minutes === 360 : !!info.upgrade_id);
  const rule = (zh, en) => [{ kind: 'wrap', text: '・' + zh, size: 20 }, { kind: 'wrap', text: en, size: 18 }];
  const wifi = c.wifi_ssid ? [{ kind: 'box', texts: [`Wi-Fi　${c.wifi_ssid}`, ...(c.wifi_pass ? [`Password　${c.wifi_pass}`] : [])], size: 24, bold: true }] : [];
  const bless = typeof PosEncouragement !== 'undefined' ? PosEncouragement.pick() : null;
  return [...wifi, ...(wifi.length ? ['dash'] : []),
    { kind: 'left', text: '使用規則 House rules', size: 22, bold: true },
    ...(info.due_at ? rule(spaceRuleText(c, ot) + '。', `Overtime: free within ${c.grace_min} min, then ${ot ? 'NT$' + num(ot.price) + ' per person per ' + unit : 'charged per ' + unit}.`) : []),
    ...(canUpgrade ? rule('若預計加時超過 3 個計費小時，可查看是否能升級至 12 小時。', 'For more than 3 billable hours of overtime, check whether a 12-hour upgrade is available.') : []),
    ...(c.max_hours ? rule(`連續使用上限 ${c.max_hours} 小時，到時請離場後再重新入場。`, `Max ${c.max_hours} hours in a row; please check out and re-enter after that.`) : []),
    ...(SCOPE === 'STAY' ? [
      ...rule('暫時外出免辦退場，時間照常計算。', 'Stay checked in when stepping out. Your time keeps running.'),
      ...rule('離開時請辦理自助退場並結清超時費用。', 'Use self-service checkout when leaving and pay any overtime charges.'),
    ] : [
      ...rule('中途離場請將帳單夾交櫃台保管，暫離期間照常計時。', 'Stepping out? Leave this bill clip at the counter. The clock keeps running.'),
      ...rule('離開時請將帳單夾交回櫃台辦理離場，超時費用離場時結算。', 'When leaving, return the clip at the counter; overtime is settled at checkout.'),
    ]),
    ...(bless ? ['dash', { kind: 'moji', scene: bless.m, w: 104, texts: [{ text: bless.zh, size: 22, bold: true }, { text: bless.en, size: 18 }] }] : [])];
}
/* 付款時間（KK 11/17）：同一營業日只印時分，跨日（線上預付）帶月／日 */
function spacePaidText(iso){
  const d = iso ? new Date(iso) : null; if (!d || isNaN(d)) return '—';
  const day = x => MenuLib.businessDay(x);
  if (day(d) === day(new Date())) return clockText(iso);
  const md = d.toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric' });
  return `${md} ${clockText(iso)}`;
}
async function printSpaceEntry(info, { reprint = false } = {}){
  if (!canPrint()) { starHint(); return false; }
  const c = spaceCfg(), cat = SCOPE === 'STAY' ? 'SPACE' : (spacePlans().find(p => info.plan && String(info.plan).includes(p.zh)) || {}).cat;
  const sp = [{ kind: 'center', text: BRAND_LABEL[SCOPE] || SCOPE, size: 30, bold: true }, { kind: 'center', text: reprint ? '入場單（補印）' : '入場單', size: 22 }, 'rule',
    { kind: 'center', text: spaceSeatLabel(info.seat) || '入場', size: 56, bold: true },
    { kind: 'wrap', text: spaceShortName(info.plan || ''), size: 24, bold: true },
    ...(info.headcount > 1 ? [{ kind: 'left', text: `${info.headcount} 位`, size: 22 }] : []), 'dash',
    ...(info.paid_at ? [{ kind: 'row', left: info.member_entry ? '會員入場' : info.online ? '線上付款' : '付款時間', right: spacePaidText(info.paid_at), size: 22 }] : []),
    { kind: 'row', left: '入場時間', right: clockText(info.in_at), size: 26 },
    { kind: 'left', text: '預計離場', size: 22 }, { kind: 'center', text: info.due_at ? clockText(info.due_at) : '不限時', size: 60, bold: true }, 'dash',
    ...spaceSlipExtras(c, cat, info),
    { kind: 'center', text: applicationTime(new Date().toISOString()), size: 18 }];
  const ok = await starSend({ canvas: ticketCanvas(sp), label: '入場單' });
  toast(ok ? '已印出入場單' : '入場單未印出，請按「補印入場單」');
  return ok;
}
async function printSpaceExit(out){
  if (!canPrint()) return false;
  const lines = (out.lines || []).filter(l => !l.cancelled && !l.credit_of);
  const sp = [{ kind: 'center', text: BRAND_LABEL[SCOPE] || SCOPE, size: 30, bold: true }, { kind: 'center', text: '離場單', size: 22 }, 'rule',
    { kind: 'center', text: spaceSeatLabel(out.table) || '', size: 44, bold: true },
    { kind: 'row', left: '入場', right: clockText(out.in_at), size: 24 }, { kind: 'row', left: '離場', right: clockText(out.out_at), size: 24 },
    { kind: 'row', left: '使用時間', right: spaceDur(out.used_minutes), size: 24, bold: true },
    { kind: 'row', left: '方案時數', right: out.plan_minutes ? spaceDur(out.plan_minutes) : '不限時', size: 22 },
    { kind: 'row', left: '超時', right: out.overtime_units ? `${out.overtime_units} 小時 × ${out.headcount} 人` : '無', size: 22 }, 'dash',
    ...lines.map(l => ({ kind: 'row', left: `${spaceShortName(l.zh)} ×${l.qty}`, right: 'NT$' + num(l.price * l.qty), size: 22 })),
    'dash', { kind: 'row', left: '合計', right: 'NT$' + num(lines.reduce((a, l) => a + l.price * l.qty, 0)), size: 26, bold: true },
    { kind: 'center', text: '謝謝光臨', size: 20 }];
  const ok = await starSend({ canvas: ticketCanvas(sp), label: '離場單' });
  if (!ok) toast('離場單未印出');
  return ok;
}
/* 頂欄：空間情境不需要「出餐」分頁 */
function spaceHidesTab(id){ return id === 'serve' && posSpaceOn(); }
/* 每 30 秒就地更新倒數；到上限／待確認離場時響一次並彈窗 */
function spaceTick(){
  if (typeof document === 'undefined') return;
  let regroup = false;
  for (const e of document.querySelectorAll('.sp-card[data-space-in]')) {
    if (e.classList.contains('sp-ready')) continue;   // 線上已付未到：沒有倒數
    const live = spaceLive({ in_at: e.dataset.spaceIn || null, due_at: e.dataset.spaceDue || null, out_at: e.dataset.spaceOut || null }), [cls, label] = SPACE_STATE[live.state];
    const t = e.querySelector('[data-space-text]'); if (t && t.textContent !== live.text) t.innerHTML = spaceTextHtml(live.text);
    const p = e.querySelector('[data-space-label]'); if (p && p.textContent !== label) p.textContent = label;
    for (const k of Object.values(SPACE_STATE).map(x => x[0])) e.classList.toggle(k, k === cls);
    const grp = e.closest('[data-space-group]'), want = SPACE_GROUPS.find(g => g.states.includes(live.state));
    if (grp && want && grp.dataset.spaceGroup !== want.key) regroup = true;   // 狀態跨區（例：在場→超時）就整個看板重畫
  }
  if (regroup && typeof paintPos === 'function') { const pb = document.getElementById('pos-body'); if (pb) pb.dataset.sig = ''; paintPos(); }
  const bar = document.querySelector('.sp-bar-left'); const cur = (POS_DATA?.sessions || []).find(s => s.table === POS_TABLE);
  if (bar && cur?.space) { const t = spaceLive(cur.space).text; if (bar.textContent !== t) bar.innerHTML = spaceTextHtml(t); }
  if (!posSpaceOn() || typeof TAB === 'undefined' || TAB !== 'pos') return;
  const hits = (POS_DATA?.sessions || []).filter(s => s.space && !s.space.out_at && s.space.in_at && (s.space.limit_hit || ['over', 'stale'].includes(spaceLive(s.space).state)))
    .map(s => ({ s, key: s.id + ':' + (s.space.limit_hit ? 'limit' : spaceLive(s.space).state) })).filter(x => !SPACE_ALERTED.has(x.key));
  if (!hits.length) return;
  hits.forEach(x => SPACE_ALERTED.add(x.key));
  try { ordersBeep(); } catch (e) {}
  posConfirm(hits.map(({ s }) => `${spaceSeatLabel(s.table)}：${s.space.limit_hit ? `已連續使用滿 ${spaceCfg().max_hours} 小時，須離場` : spaceLive(s.space).text}`).join('\n'), { title: '入場時間提醒', ok: '知道了', cancel: null });
}
if (typeof document !== 'undefined' && typeof setInterval === 'function' && !globalThis.__posSpaceTick) globalThis.__posSpaceTick = setInterval(spaceTick, 30000);

/* 設定頁「營業情境」區塊（pos-settings.js 呼叫）：切換餐飲／空間、計時規則；寫入走 pmWrite（店長識別碼） */
let SPACE_SET = null, SPACE_SET_ERR = '';
async function refreshSpaceSettings(){
  if (!SCOPE) { SPACE_SET = null; return; }
  try { SPACE_SET = (await api('/admin/orders/space/settings?venue=' + SCOPE)).settings; SPACE_SET_ERR = ''; document.documentElement.classList.toggle('pos-space-mode', SPACE_SET.mode === 'space'); } catch (e) { SPACE_SET_ERR = e.message; }
}
function spaceSettingsSection(){
  if (!SCOPE) return '';
  if (SPACE_SET_ERR) return `<div class="set-sec"><h3>營業情境</h3><p class="a-empty">載入失敗：${esc(SPACE_SET_ERR)}</p></div>`;
  const c = SPACE_SET; if (!c) return '';
  const cats = [...new Set((MENU_DOC?.items || []).filter(it => it.venue === SCOPE && MenuLib.SPACE_CATS.includes(it.cat)).map(it => it.cat))];
  const num1 = (id, label, v, hint, min, max) => `<label class="sp-set-f">${esc(label)}<input type="number" inputmode="numeric" id="${id}" value="${Number(v)}" min="${min}" max="${max}"><small>${esc(hint)}</small></label>`;
  return `<div class="set-sec" aria-labelledby="set-mode-h"><h3 id="set-mode-h">營業情境</h3>
    <p class="hint">餐飲＝桌號點餐、出餐單（在咖啡、三點水）。空間＝共享空間計時制：客人購買時間方案，收款當下開始計時，入場單印入場與預計離場時間，離場時自動結算超時（等等空間、約書旅）。切換需要店長識別碼；還有客人未離場時不能切回餐飲。</p>
    <div class="sp-mode" role="radiogroup" aria-label="營業情境">${['dining', 'space'].map(m => `<label class="sp-mode-opt"><input type="radio" name="sp-mode" value="${m}" ${c.mode === m ? 'checked' : ''}><b>${m === 'space' ? '空間（計時入場）' : '餐飲（桌號點餐）'}</b></label>`).join('')}</div>
    <div class="sp-set-grid" ${c.mode === 'space' ? '' : 'hidden'} id="sp-set-fields">
      ${num1('sp-grace', '寬限（分鐘）', c.grace_min, '超時多少分鐘內不收費', 0, 120)}
      ${num1('sp-unit', '超時計費單位（分鐘）', c.unit_min, '超過寬限後每多少分鐘收 1 單位', 15, 240)}
      ${num1('sp-max', '連續使用上限（小時）', c.max_hours, '0＝不限；到時提醒須離場', 0, 24)}
      ${num1('sp-warn', '到時前提醒（分鐘）', c.warn_min, '卡片轉黃的時間', 0, 60)}
      ${num1('sp-cap', '在場人數上限', c.capacity, '0＝不限；滿了不能再入場', 0, 500)}
      <label class="sp-set-f">Wi-Fi 名稱<input id="sp-wifi-ssid" value="${esc(c.wifi_ssid || '')}" maxlength="32" autocomplete="off"><small>印在入場單上；留白＝不印 Wi-Fi</small></label>
      <label class="sp-set-f">Wi-Fi 密碼<input id="sp-wifi-pass" value="${esc(c.wifi_pass || '')}" maxlength="63" autocomplete="off"><small>換密碼後記得改這裡</small></label>
      <label class="sp-set-f sp-set-wide">${SCOPE === 'STAY' ? '二樓公開席位' : '可選席號'}<input id="sp-seats" value="${esc(c.seats.map(t => spaceSeatLabel(t)).join(', '))}" placeholder="${SCOPE === 'STAY' ? '例：A4, B4' : '例：Q1, Q2, Q3'}" autocomplete="off"><small>${SCOPE === 'STAY' ? '用逗號分隔。三樓開放區不編號。' + (c.reserved_seats?.length ? ' 僅限現場開單的保留位為 ' + esc(c.reserved_seats.map(t => spaceSeatLabel(t)).join('、')) + '。' : '') : '用逗號分隔；留白＝不選席號，入場單自動編 E01 起'}</small></label>
      ${cats.length ? `<fieldset class="sp-set-f sp-set-wide"><legend>這些方案入場時要選席號（一席一人）</legend>${cats.map(x => `<label class="sp-cat"><input type="checkbox" data-sp-cat="${esc(x)}" ${c.seat_cats.includes(x) ? 'checked' : ''}>${esc(MenuLib.CAT_LABEL[x]?.zh || x)}</label>`).join('')}</fieldset>` : ''}
    </div>
    <button type="button" class="btn btn--solid" id="sp-set-save">儲存營業情境</button></div>`;
}
function bindSpaceSettings(host){
  const save = host.querySelector('#sp-set-save'); if (!save) return;
  host.querySelectorAll('input[name=sp-mode]').forEach(r => r.onchange = () => { const f = host.querySelector('#sp-set-fields'); if (f) f.hidden = r.value !== 'space' || !r.checked; });
  save.onclick = async () => {
    if (save.disabled) return; save.disabled = true;
    const v = id => host.querySelector('#' + id)?.value;
    const body = { venue: SCOPE, mode: host.querySelector('input[name=sp-mode]:checked')?.value, grace_min: v('sp-grace'), unit_min: v('sp-unit'), max_hours: v('sp-max'), warn_min: v('sp-warn'), capacity: v('sp-cap'), seats: v('sp-seats') || '', wifi_ssid: v('sp-wifi-ssid') ?? '', wifi_pass: v('sp-wifi-pass') ?? '', seat_cats: [...host.querySelectorAll('[data-sp-cat]:checked')].map(x => x.dataset.spCat) };
    if (SCOPE === 'STAY') {
      body.seats = body.seats.toUpperCase().split(/[\s,，、]+/).filter(Boolean).map(t => spaceSeatCode(t));
      if (body.seats.some(t => !/^S(?:[1-9]|10)$/.test(t))) {
        save.disabled = false;
        return toast('請輸入二樓座號 A3–A7、B3–B7。');
      }
      const overlap = body.seats.filter(t => SPACE_SET.reserved_seats?.includes(t));
      if (overlap.length && !await posConfirm('將 ' + overlap.map(t => spaceSeatLabel(t)).join('、') + ' 從保留位改為公開席，官網和自助機也會開放。確定要儲存嗎？', {ok:'確認開放'})) {
        save.disabled = false;
        return;
      }
    }
    try { const out = await pmWrite('/admin/orders/space/settings', 'POST', body); if (out) { SPACE_SET = out.settings; toast(`已儲存：${out.settings.mode === 'space' ? '空間' : '餐飲'}情境`); if (POS_DATA) POS_DATA.space_settings = out.settings; document.documentElement.classList.toggle('pos-space-mode', out.settings.mode === 'space'); const pb = document.getElementById('pos-body'); if (pb) delete pb.dataset.sig; paintSettings(host); } }
    catch (e) { toast(e.message); } finally { save.disabled = false; }
  };
}
