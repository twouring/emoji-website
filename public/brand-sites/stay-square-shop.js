/* 等等空間站（staysquare.emoji.tw）：言文字會員登入、購買方案、分區包場（KK 2026-11-04）；
   在咖啡、三點水、約書旅站共用本檔的付費包場表單（KK 2026-11-17）。
   登入走言文字單一登入（/sso-client.js，sso.emoji.tw）：沒 token 先靜默取；登入鈕經 SSO callback（Google／LINE／Email）帶 #token= 回本站。
   SSO 未啟用（本機、主畫面 App、連不上）時退回本站 /auth/*。token 只存在本站 localStorage。
   API 走同網域 /api（子品牌站放行 /api/）。購買方案＝/api/me/plans/checkout；包場＝/api/event-applications（zone）＋場地費結帳。 */
(function () {
  'use strict';
  var KEY = 'sq_token', PENDING = 'sq_pending';
  var html = document.documentElement.lang, L = html === 'en' ? 'en' : html === 'ja' ? 'ja' : html === 'ko' ? 'ko' : 'zh';
  var T = {
    zh: { depositNow: '今天先付 50% 訂金', hi: '已登入：', member: '有效方案：', none: '目前沒有有效方案。', pending: '待啟用：', until: '至 ', logout: '登出',
      busy: '處理中…', expired: '登入已失效，請重新登入。', fail: '暫時無法完成，請稍後再試或來信 contact+staysquare@emoji.tw。',
      paid: '付款完成。到櫃檯出示會員 App 的會員卡，掃碼入場後才開始計時。', canceled: '已取消付款，沒有扣款。',
      depPaid: '場地費已付款。團隊確認檔期後會以 Email 通知；無法安排時全額退費。', sent: '已送出申請，團隊確認後會以 Email 通知。',
      saved: '已登入，請確認內容後按「送出並付款」。', total: '場地費合計', free: '會員免費（以送出時的有效方案為準）', slot: '時段',
      pay: '送出並付款', submit: '送出申請', loginFirst: '送出前請先登入言文字帳號。', apps: '我的包場申請',
      st: { pending: '待確認', approved: '已確認', rejected: '未通過' }, unpaid: '尚未付款', payNow: '付款', paidTag: '已付款', freeTag: '免場地費', ppl: ' 人',
      venueFee: '場地費', waived: '加購餐飲折抵 1 時段', orig: '原價', catering: '餐飲', cleaning: '外食清潔費', grand: '應付合計', perP: '／人', soft: '無酒精', alc: '含酒精', buffet: 'Buffet', set: '套餐',
      availLoading: '查詢空檔中…', availOpen: '可預約', availCap: '人數超過上限', availBusy: '已有預約', availEvening: '平日 18:00 前不開放', availFail: '暫時查不到空檔，送出時仍會再檢查。', availPick: '所選時段：', overCap: '人數超過這個區域的上限，請改選較大的區域。', notOpen: '這個區域在所選時段已有預約或不開放，請改選。', endsLabel: '結束 ',
      stepOf: '步驟 ', rvTime: '時間', rvPpl: '人數', rvZone: '區域', rvEquip: '設備', rvFood: '餐飲', rvOut: '外食', none: '無', noFood: '不加購', outYes: '自帶（清潔費）', outNo: '不帶', pickDate: '請先選日期。',
      calBooked: '已預約', calHeld: '保留中', calEvent: '活動', calMine: '你的預約', calPick: '你選的', calClosed: '平日白天不開放', wd: ['日','一','二','三','四','五','六'], calMore: '後 7 天', calLess: '前 7 天',
      endsNext: '（隔天）' },
    en: { hi: 'Signed in: ', member: 'Active plan: ', none: 'No active plan.', pending: 'Not yet activated: ', until: 'until ', logout: 'Sign out',
      busy: 'Processing…', expired: 'Your sign-in has expired. Please sign in again.', fail: 'Something went wrong. Please try again or email contact+staysquare@emoji.tw.',
      paid: 'Paid. Show your member card at the counter; the clock starts when you check in.', canceled: 'Payment cancelled. You have not been charged.',
      depPaid: 'Venue fee paid. We will confirm the booking by email; if we cannot host it, you get a full refund.', sent: 'Request sent. We will confirm by email.',
      saved: 'You are signed in. Check the details and select “Submit and pay”.', total: 'Venue fee', free: 'Free for members (checked on submission)', slot: 'slot',
      pay: 'Submit and pay', submit: 'Submit request', loginFirst: 'Please sign in with your emoji account first.', apps: 'My venue bookings',
      st: { pending: 'Awaiting confirmation', approved: 'Confirmed', rejected: 'Declined' }, unpaid: 'Unpaid', payNow: 'Pay', paidTag: 'Paid', freeTag: 'No venue fee', ppl: ' people',
      venueFee: 'Venue fee', waived: '1 session waived with catering', orig: 'was', catering: 'Food', cleaning: 'Outside-food cleaning fee', grand: 'Total due', perP: ' per person', soft: 'soft drinks', alc: 'with alcohol', buffet: 'Buffet', set: 'Set meal',
      availLoading: 'Checking availability…', availOpen: 'Open', availCap: 'Too small for your group', availBusy: 'Booked', availEvening: 'Not before 18:00 on weekdays', availFail: 'Could not load availability; we check again when you submit.', availPick: 'Selected time: ', overCap: 'Too many people for this area. Please choose a larger one.', notOpen: 'This area is booked or not open at that time. Please choose another.', endsLabel: 'ends ',
      stepOf: 'Step ', rvTime: 'Time', rvPpl: 'People', rvZone: 'Area', rvEquip: 'Equipment', rvFood: 'Food', rvOut: 'Outside food', none: 'None', noFood: 'None', outYes: 'Yes (cleaning fee)', outNo: 'No', pickDate: 'Please pick a date first.',
      calBooked: 'Booked', calHeld: 'On hold', calEvent: 'Event', calMine: 'Yours', calPick: 'Selected', calClosed: 'Not on weekday daytime', wd: ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], calMore: 'Next 7 days', calLess: 'Previous 7 days',
      endsNext: ' (next day)' },
    ja: { hi: 'ログイン中：', member: '有効なプラン：', none: '有効なプランはありません。', pending: '未開始：', until: '〜', logout: 'ログアウト',
      busy: '処理中…', expired: 'ログインの有効期限が切れました。もう一度ログインしてください。', fail: '処理できませんでした。時間をおいて再度お試しいただくか、contact+staysquare@emoji.tw までご連絡ください。',
      paid: 'お支払い完了。カウンターで会員アプリの会員カードを提示し、入場スキャンから計時が始まります。', canceled: 'お支払いを取り消しました。請求は発生していません。',
      depPaid: '会場費のお支払いが完了しました。日程を確認のうえメールでご連絡します。お受けできない場合は全額返金します。', sent: '申請を送信しました。確認後メールでご連絡します。',
      saved: 'ログインしました。内容を確認して「送信して支払う」を押してください。', total: '会場費合計', free: '会員は無料（送信時の有効プランで判定）', slot: '枠',
      pay: '送信して支払う', submit: '申請を送信', loginFirst: '送信する前に言文字アカウントでログインしてください。', apps: '貸切の申請状況',
      st: { pending: '確認中', approved: '確定', rejected: '不可' }, unpaid: '未払い', payNow: '支払う', paidTag: '支払い済み', freeTag: '会場費なし', ppl: '名',
      venueFee: '会場費', waived: 'ケータリングで1時間枠を値引き', orig: '通常', catering: '飲食', cleaning: '持ち込み清掃費', grand: 'お支払い合計', perP: '／名', soft: 'ソフトドリンク', alc: 'アルコールあり', buffet: 'ビュッフェ', set: 'セットメニュー',
      availLoading: '空き状況を確認中…', availOpen: '予約可', availCap: '人数が上限超過', availBusy: '予約済み', availEvening: '平日18:00前は不可', availFail: '空き状況を取得できません。送信時に再確認します。', availPick: '選択した時間：', overCap: 'このエリアの上限人数を超えています。広いエリアをお選びください。', notOpen: 'このエリアは選んだ時間に予約済みか利用できません。別のエリアをお選びください。', endsLabel: '終了 ',
      stepOf: 'ステップ ', rvTime: '日時', rvPpl: '人数', rvZone: 'エリア', rvEquip: '機材', rvFood: '飲食', rvOut: '持ち込み', none: 'なし', noFood: '追加なし', outYes: 'あり（清掃費）', outNo: 'なし', pickDate: '先に日付を選んでください。',
      calBooked: '予約済み', calHeld: '仮押さえ', calEvent: 'イベント', calMine: 'あなたの予約', calPick: '選択中', calClosed: '平日日中は不可', wd: ['日','月','火','水','木','金','土'], calMore: '次の7日', calLess: '前の7日',
      endsNext: '（翌日）' },
    ko: { depositNow: '오늘 예약금 50% 결제', hi: '로그인 계정: ', member: '이용 중인 플랜: ', none: '없음', pending: '시작 전: ', until: '종료일 ', logout: '로그아웃',
      busy: '처리 중…', expired: '로그인이 만료되었습니다. 다시 로그인해 주세요.', fail: '처리할 수 없습니다. 잠시 후 다시 시도하거나 contact+staysquare@emoji.tw로 문의해 주세요.',
      paid: '결제가 완료되었습니다. 카운터에서 회원 카드를 제시하고 입장 시 스캔하면 이용 시간이 시작됩니다.', canceled: '결제가 취소되어 청구되지 않았습니다.',
      depPaid: '대관료 결제가 완료되었습니다. 일정 확인 후 이메일로 안내해 드립니다. 이용이 불가능하면 전액 환불해 드립니다.', sent: '신청이 접수되었습니다. 확인 후 이메일로 안내해 드립니다.',
      saved: '로그인되었습니다. 내용을 확인하고 제출 및 결제를 눌러 주세요.', total: '대관료 합계', free: '회원 무료 (제출 시 유효한 플랜 기준)', slot: '시간대',
      pay: '제출 및 결제', submit: '신청 제출', loginFirst: '제출하기 전에 言文字 계정으로 로그인해 주세요.', apps: '내 대관 신청 내역',
      st: { pending: '확인 대기', approved: '확정', rejected: '승인 거절' }, unpaid: '미결제', payNow: '결제하기', paidTag: '결제 완료', freeTag: '대관료 무료', ppl: '명',
      venueFee: '대관료', waived: '식음료 추가 시 1회차 대관료 할인', orig: '정가', catering: '식음료', cleaning: '외부 음식 청소비', grand: '총 결제 금액', perP: ' / 인', soft: '무알코올', alc: '주류 포함', buffet: '뷔페', set: '세트 메뉴',
      availLoading: '예약 가능 시간 확인 중…', availOpen: '예약 가능', availCap: '인원 초과', availBusy: '예약됨', availEvening: '평일 18:00 전 이용 불가', availFail: '예약 가능 시간을 불러올 수 없습니다. 제출할 때 다시 확인합니다.', availPick: '선택한 시간: ', overCap: '이 구역의 최대 인원을 초과했습니다. 더 큰 구역을 선택해 주세요.', notOpen: '선택한 시간에 예약되어 있거나 이용할 수 없는 구역입니다. 다시 선택해 주세요.', endsLabel: '종료 ',
      stepOf: '단계 ', rvTime: '시간', rvPpl: '인원', rvZone: '구역', rvEquip: '장비', rvFood: '식음료', rvOut: '외부 음식', noFood: '추가 안 함', outYes: '반입 (청소비 발생)', outNo: '반입 안 함', pickDate: '먼저 날짜를 선택해 주세요.',
      calBooked: '예약됨', calHeld: '임시 예약', calEvent: '행사', calMine: '내 예약', calPick: '선택함', calClosed: '평일 낮 이용 불가', wd: ['일','월','화','수','목','금','토'], calMore: '다음 7일', calLess: '이전 7일',
      endsNext: '（다음 날）' },
  }[L];
  var PLAN = {
    zh: { day_4h: '三樓開放區半日 6 小時', day_12h: '三樓開放區全日 12 小時', assigned_6h: '二樓專屬區半日 6 小時', assigned_12h: '二樓專屬區全日 12 小時', assigned_month: '二樓專屬區包月', opening_unlimited: '開幕季單日不限時', resident: '三樓開放區包月', founding_resident_month: '創始進駐方案 1 個月', founding_resident_year: '創始進駐方案 12 個月', month: '月會員', quarter: '季會員', year: '年會員', year_promo: '開幕優惠 年會員 18 個月', founding: '創始會員' },
    en: { day_4h: 'Public Area · 6 hrs', day_12h: 'Public Area · 12 hrs', assigned_6h: 'Private Area · 6 hrs', assigned_12h: 'Private Area · 12 hrs', assigned_month: 'Private Area monthly pass', opening_unlimited: 'Opening-season unlimited day pass', resident: 'Public Area monthly pass', founding_resident_month: 'Founding resident plan · 1 month', founding_resident_year: 'Founding resident plan · 12 months', month: 'Monthly', quarter: 'Quarterly', year: 'Annual', year_promo: 'Opening offer · Annual 18 months', founding: 'Founding Member' },
    ja: { day_4h: '3階開放エリア・半日6時間', day_12h: '3階開放エリア・全日12時間', assigned_6h: '2階専用エリア・半日6時間', assigned_12h: '2階専用エリア・全日12時間', assigned_month: '2階専用エリア 月額', opening_unlimited: 'オープニングシーズン・時間無制限', resident: '3階開放エリア 月額', founding_resident_month: '創始レジデントプラン・1か月', founding_resident_year: '創始レジデントプラン・12か月', month: '月会員', quarter: '四半期会員', year: '年会員', year_promo: 'オープン特典 年会員18か月', founding: '創始会員' },
  }[L] || {};
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var store = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
  var flash = $('[data-sq-flash]');
  var flashT = 0;
  function say(msg, bad, quiet) { if (!flash) return; flash.textContent = msg; flash.hidden = !msg; flash.classList.toggle('is-bad', !!bad); clearTimeout(flashT); if (quiet) { flashT = setTimeout(function () { flash.hidden = true; }, 4000); return; } if (msg) flash.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  function money(n) { return 'NT$' + Number(n).toLocaleString('en-US'); }
  function day(iso) { var d = new Date(+new Date(iso) + 8 * 3600e3); return d.getUTCFullYear() + '/' + (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); }
  function hm(iso) { var d = new Date(+new Date(iso) + 8 * 3600e3); return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }

  // 登入回跳：#token= 存起來並從網址移除
  var hash = new URLSearchParams(location.hash.slice(1)), fresh = hash.get('token');
  if (fresh) { store.set(KEY, fresh); history.replaceState(null, '', location.pathname + location.search); }
  var token = store.get(KEY);
  var SSO = window.EmojiSSO && window.EmojiSSO.enabled ? window.EmojiSSO : null, ssoOk = false;
  // 確認 sso.emoji.tw 連得上才把登入／登出交給 SSO（DNS 未生效時退回本站 /auth/*，不讓登入鈕失效）
  if (SSO) fetch(SSO.base + '/api/health', { mode: 'no-cors', cache: 'no-store' }).then(function () { ssoOk = true; }, function () {});

  function api(path, body) {
    return fetch(path, { method: body ? 'POST' : 'GET', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401) { store.set(KEY, null); token = null; render(null); }
        if (!r.ok) { var e = new Error(j.error || (r.status === 401 ? T.expired : T.fail)); e.status = r.status; throw e; }
        return j; }); });
  }

  // 區域介紹獨立於登入與購買流程，關閉後回到原本的按鈕。
  $$('.ss-area-dialog').forEach(function (panel) {
    var trigger = null;
    var buttons = $$('[data-area-info][aria-controls="' + panel.id + '"]');
    buttons.forEach(function (button) {
      button.addEventListener('click', function () {
        trigger = button;
        panel.showModal();
        var host = $('[data-stay-floor]', panel);
        if (host) window.StayAreaGallery?.mount(host, Number(host.dataset.stayFloor), L);
        $('.ss-area-dialog__body', panel).scrollTop = 0;
      });
    });
    // LINE links open only the requested information panel.
    if (location.hash === '#' + panel.id && buttons.length) {
      buttons[0].click();
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    $('[data-area-close]', panel).addEventListener('click', function () { panel.close(); });
    panel.addEventListener('click', function (event) { if (event.target === panel) panel.close(); });
    panel.addEventListener('close', function () {
      if (trigger && !panel.open) trigger.focus({ preventScroll: true });
    });
  });

  // ---- 登入對話框 ----
  var dlg = $('#sq-login'), opener = null;
  function back() { var u = location.origin + location.pathname; return SSO && ssoOk ? SSO.wrap(u) : u; }
  function openLogin(pending) {
    if (pending) store.set(PENDING, JSON.stringify(Object.assign({ at: Date.now() }, pending)));
    if (!dlg) return;
    var r = encodeURIComponent(back()), q = L === 'zh' ? '' : '&lang=' + L;
    $('[data-login=google]', dlg).href = '/auth/google?redirect=' + r;
    $('[data-login=line]', dlg).href = '/auth/line?redirect=' + r;
    $('[data-login=email]', dlg).href = '/event-login.html?redirect=' + r + q;
    opener = document.activeElement; dlg.showModal();
  }
  if (dlg) {
    fetch('/api/auth/methods').then(function (r) { return r.json(); }).then(function (j) { if (j && j.line) $('[data-login=line]', dlg).hidden = false; }).catch(function () {});
    $('[data-sq-close]', dlg).addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', function () { if (opener && opener.focus) opener.focus(); });
  }
  $$('[data-sq-login]').forEach(function (b) { b.addEventListener('click', function (e) { e.preventDefault(); openLogin(); }); });
  $$('[data-sq-logout]').forEach(function (b) { b.addEventListener('click', function () { store.set(KEY, null); token = null; if (SSO && ssoOk && SSO.logout(location.origin + location.pathname)) return; render(null); }); });

  // ---- 會員狀態 ----
  function render(me) {
    $$('[data-sq-out]').forEach(function (x) { x.hidden = !!me; });
    $$('[data-sq-in]').forEach(function (x) { x.hidden = !me; });
    var who = $('[data-sq-who]'), plan = $('[data-sq-plan]');
    if (!me) return;
    if (who) who.textContent = T.hi + (me.name || me.email);
    if (plan) {
      var act = me.plans.map(function (p) { return (PLAN[p.plan] || p.plan) + (p.ends_at ? ' ' + T.until + day(p.ends_at) : ''); });
      var pen = me.pending.map(function (p) { return PLAN[p.plan] || p.plan; });
      plan.textContent = (act.length ? T.member + act.join('、') : T.none) + (pen.length ? '　' + T.pending + pen.join('、') : '');
    }
    var f = $('#sq-book-form');
    if (f) { if (!f.contact_name.value) f.contact_name.value = me.name || ''; if (!f.contact_email.value) f.contact_email.value = me.email || ''; }
  }
  function loadMe() {
    if (!token) { render(null); return Promise.resolve(null); }
    return api('/api/me/summary').then(function (me) { render(me); loadApps(); return me; }, function () { render(null); return null; });
  }

  // ---- 購買方案 ----
  function pad(n) { return ('0' + n).slice(-2); }
  function localInputValue(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  var PEAK_EXTRA = [['2026-12-31T18:00:00+08:00', '2027-01-01T06:00:00+08:00']];  // 特定假日前夕（與 lib/assigned.js 同值）
  function isPeakLocal(d) {   // 台北時間週五 18:00（含）至週日 06:00（不含）首次入場（KK 12/31）；與 lib/assigned.js isPeakEntry 一致
    var ms = d.getTime();
    if (PEAK_EXTRA.some(function (x) { return ms >= Date.parse(x[0]) && ms < Date.parse(x[1]); })) return true;
    var t = new Date(ms + 8 * 3600e3), w = t.getUTCDay(), h = t.getUTCHours();
    return (w === 5 && h >= 18) || w === 6 || (w === 0 && h < 6);
  }
  function assignedAmt(plan, d) {
    if (plan === 'assigned_6h') return isPeakLocal(d) ? 700 : 500;
    if (plan === 'assigned_12h') return isPeakLocal(d) ? 1200 : 800;
    return ({ opening_unlimited: 200, founding_resident_month: 3000, founding_resident_year: 30000, day_4h: 250, day_12h: 400, assigned_month: 20000, resident: 5000 })[plan] || 0;
  }
  function buy(plan, btn, entryAt, mattress) {
    if (!token) return openLogin({ kind: 'plan', plan: plan, entry_at: entryAt || null, mattress: mattress || false });
    var ads = window.OpenAIAdsConsent, ref = ads && ads.readOppref();
    if (!ref || !['day_4h','day_12h','assigned_6h','assigned_12h','opening_unlimited'].includes(plan) ||
        typeof HTMLDialogElement === 'undefined') return checkout(plan, btn, entryAt, mattress);
    var copy = {
      zh: ['日票付款', '選填。我同意付款成功後將金額、幣別、付款時間、品牌頁、去重碼與廣告點擊識別碼提供給 OpenAI 衡量廣告成效。不含姓名、聯絡方式或訂單編號。點擊識別碼加密暫存，最長有效 24 小時。不勾選也能購買。', '取消', '繼續付款'],
      en: ['Day pass payment', 'Optional. I agree to share the amount, currency, payment time, brand page, deduplication ID and ad click reference with OpenAI after payment for ad measurement. No name, contact details or order number. The click reference is encrypted and valid for up to 24 hours. You can pay without opting in.', 'Cancel', 'Continue to payment'],
      ja: ['一日券のお支払い', '任意です。決済後、広告効果測定のため金額、通貨、決済時刻、ブランドページ、重複排除 ID と広告クリック参照を OpenAI に送信することに同意します。氏名、連絡先、注文番号は含みません。クリック参照は暗号化し、最長24時間有効です。未選択でも購入できます。', 'キャンセル', '支払いへ']
    }[L];
    var dlg = document.createElement('dialog');
    dlg.setAttribute('aria-label', copy[0]);
    dlg.style.maxWidth = 'min(90vw,26rem)';
    dlg.innerHTML = '<form method="dialog"><strong></strong><p><label><input type="checkbox" autocomplete="off"> <span></span></label></p><button value="cancel"></button> <button value="pay"></button></form>';
    $$('strong, span, button', dlg).forEach(function (el, i) { el.textContent = copy[i]; });
    dlg.addEventListener('close', function () {
      var allowed = $('input', dlg).checked && ref === ads.readOppref();
      dlg.remove();
      if (dlg.returnValue !== 'pay') return;
      ads.clear();
      checkout(plan, btn, entryAt, mattress, allowed ? ref : null);
    });
    document.body.appendChild(dlg);
    dlg.showModal();
  }
  function checkout(plan, btn, entryAt, mattress, ref) {
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    var body = { plan: plan, return_host: location.hostname, lang: L };
    if (ref) { body.openai_ads_consent = true; body.openai_ads_oppref = ref; }
    if (entryAt) body.entry_at = entryAt;
    if (mattress) body.mattress = true;
    if (window.EmojiTrack) EmojiTrack.checkout({ brand: 'STAY', kind: 'plan', item: plan, value: assignedAmt(plan, entryAt ? new Date(entryAt) : new Date()) + (mattress ? 300 : 0) });
    api('/api/me/plans/checkout', body).then(function (j) { location.href = j.url; }, function (e) {
      if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); if ($('[data-sq-next]')) $('[data-sq-next]').disabled = false; }
      if (e.status === 401) return openLogin({ kind: 'plan', plan: plan, entry_at: entryAt || null });
      say(e.message, true);
    });
  }
  function askEntryThenBuy(plan, btn) {
    if (plan !== 'assigned_6h' && plan !== 'assigned_12h' && plan !== 'assigned_month') return buy(plan, btn);
    var month = plan === 'assigned_month';
    var dlg = document.getElementById('sq-entry');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'sq-entry';
      dlg.innerHTML = '<form method="dialog" style="padding:1.25rem;max-width:22rem"><p data-sq-entry-h style="margin:0 0 .75rem;font-weight:700"></p><p data-sq-entry-peak style="margin:0 0 .75rem">' + (L === 'en' ? 'Peak: Fri 18:00 to Sun 06:00, plus the eve of certain holidays (e.g. Dec 31). Ten seats only.' : L === 'ja' ? 'ピークは金曜18:00〜日曜06:00と一部祝日の前夜（12/31など）。全10席のみ。' : '尖峰＝週五 18:00 至週日 06:00，及特定假日前夕（如 12/31）。目前僅開放 10 席。') + '</p><input required type="datetime-local" name="at" style="width:100%;font-size:1rem;margin:0 0 1rem;padding:.5rem"><label data-sq-mattress style="display:flex;gap:.5rem;align-items:center;margin:0 0 1rem"><input type="checkbox" name="mattress"><span>' + (L === 'en' ? 'Mattress add-on NT$300 (not lodging)' : L === 'ja' ? 'マット追加 NT$300（宿泊ではありません）' : '加購床墊 NT$300（非住宿）') + '</span></label><p data-sq-entry-left style="margin:0 0 .5rem" aria-live="polite"></p><label style="display:flex;gap:.5rem;align-items:flex-start;margin:0 0 1rem"><input type="checkbox" name="agree" required><span>' + (L === 'en' ? 'Full payment at booking. Transferable to another member; non-refundable.' : L === 'ja' ? '予約時に全額お支払い。他の会員へ譲渡できますが、返金はできません。' : '預約需全額付款；可轉讓給其他會員，不可退費。') + '</span></label><p data-sq-entry-price style="margin:0 0 1rem"></p><div style="display:flex;gap:.5rem;justify-content:flex-end"><button value="cancel" type="submit" formnovalidate>' + (L === 'en' ? 'Cancel' : L === 'ja' ? 'キャンセル' : '取消') + '</button><button value="ok" type="submit">' + (L === 'en' ? 'Pay' : L === 'ja' ? '支払う' : '付款') + '</button></div></form>';
      document.body.appendChild(dlg);
    }
    var form = dlg.querySelector('form'), inp = form.at, price = dlg.querySelector('[data-sq-entry-price]'), leftEl = dlg.querySelector('[data-sq-entry-left]'), okBtn = form.querySelector('button[value=ok]'), seq = 0;
    inp.value = localInputValue(new Date());
    inp.min = localInputValue(new Date());
    dlg.querySelector('[data-sq-entry-h]').textContent = (PLAN[plan] || plan) + (month ? '' : L === 'en' ? ' · Book a time slot' : L === 'ja' ? '・時間帯を予約' : '｜預約時段（首次入場時間）');
    inp.hidden = month; inp.required = !month; dlg.querySelector('[data-sq-mattress]').hidden = month; dlg.querySelector('[data-sq-entry-peak]').hidden = month;
    if (month) form.mattress.checked = false;
    function seats() {
      var d = new Date(inp.value), my = ++seq;
      if (isNaN(+d)) { leftEl.textContent = ''; return; }
      fetch('/api/stay/assigned?plan=' + plan + (month ? '' : '&entry_at=' + encodeURIComponent(d.toISOString()))).then(function (r) { return r.json(); }).then(function (j) {
        if (my !== seq || typeof j.left !== 'number') return;
        leftEl.textContent = j.left > 0 ? (L === 'en' ? j.left + ' of ' + j.seats + ' seats left' : L === 'ja' ? '残り ' + j.left + '／' + j.seats + ' 席' : (month ? '目前剩 ' : '此時段剩 ') + j.left + '／' + j.seats + ' 席') : (L === 'en' ? 'Fully booked for this slot. Pick another time.' : L === 'ja' ? 'この時間帯は満席です。別の時間をお選びください。' : '此時段已滿，請改選其他時間。');
        okBtn.disabled = j.left <= 0;
      }, function () {});
    }
    function paint() { var d = new Date(inp.value); price.textContent = 'NT$' + (assignedAmt(plan, d) + (form.mattress.checked ? 300 : 0)).toLocaleString('en-US') + (month ? '' : isPeakLocal(d) ? (L === 'en' ? ' peak' : L === 'ja' ? ' ピーク' : ' 尖峰') : (L === 'en' ? ' off-peak' : L === 'ja' ? ' 通常' : ' 一般')); }
    inp.oninput = function () { paint(); seats(); }; form.mattress.onchange = paint; form.agree.checked = false; paint(); seats();
    function onClose() {
      dlg.removeEventListener('close', onClose);
      if (dlg.returnValue !== 'ok' || !form.agree.checked) return;
      if (month) return buy(plan, btn);
      if (!inp.value) return;
      buy(plan, btn, new Date(inp.value).toISOString(), form.mattress.checked);
    }
    dlg.addEventListener('close', onClose);
    dlg.showModal();
  }
  $$('[data-plan]').forEach(function (b) {
    var until = b.getAttribute('data-until');
    if (until && new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10) > until) { b.closest('li').hidden = true; return; }
    b.addEventListener('click', function () {
      if (b.getAttribute('data-placeholder') === 'true') return;
      askEntryThenBuy(b.getAttribute('data-plan'), b);
    });
  });

  // ---- 包場預約 ----
  var form = $('#sq-book-form');
  function fmtLocal(ms) { var d = new Date(ms + 8 * 3600e3); return d.toISOString().slice(0, 16); }
  function slotTimes() {
    if (!form || !form.date.value || !form.start.value) return null;
    var start = Date.parse(form.date.value + 'T' + form.start.value + ':00+08:00');
    if (!isFinite(start)) return null;
    var opt = form.zone.selectedOptions[0], hrs = Number(opt && opt.getAttribute('data-hours')) || 2;
    var end = start + Number(form.slots.value) * hrs * 3600e3;
    return { starts_at: fmtLocal(start), ends_at: fmtLocal(end), nextDay: fmtLocal(end).slice(0, 10) !== form.date.value };
  }
  var stay = form && form.hasAttribute('data-stay'), avail = null;  // 等等空間分步表單（KK 11/29）：查空檔、設備、餐飲、外食、試算
  function checked(name) { return $$('input[name="' + name + '"]', form).filter(function (x) { return x.checked; }); }
  function addons() {
    var c = checked('catering')[0], cat = c ? c.value : '';
    return { catering: cat, alcohol: !!cat && (checked('alcohol')[0] || {}).value === '1', outside_food: !!form.outside_food.checked,
      equipment: checked('equipment').map(function (x) { return x.value; }) };
  }
  function bill() {
    var opt = form.zone.selectedOptions[0], n = Number(form.slots.value) || 1, ppl = Math.max(0, Number(form.attendees.value) || 0);
    var fee = (Number(opt && opt.getAttribute('data-fee')) || 0) * n, a = addons(), c = a.catering && $('input[name="catering"][value="' + a.catering + '"]', form);
    var unit = c ? Number(c.getAttribute(a.alcohol ? 'data-alcohol' : 'data-soft')) : 0, food = unit * ppl, clean = a.outside_food ? 100 * ppl : 0;
    var waived = a.catering ? Math.min(Number(opt && opt.getAttribute('data-fee')) || 0, fee) : 0, venue = fee - waived;
    return { list: fee, venue: venue, waived: waived, unit: unit, food: food, clean: clean, total: venue + food + clean, ppl: ppl, a: a };
  }
  var LP = L === 'en' ? ' (' : '（', RP = L === 'en' ? ')' : '）';
  function row(dl, k, v) { var dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; v.split('\n').forEach(function (x, i) { if (i) dd.appendChild(document.createElement('br')); dd.appendChild(document.createTextNode(x)); }); dl.appendChild(dt); dl.appendChild(dd); }
  function quote() {
    if (!form) return;
    var opt = form.zone.selectedOptions[0], out = $('[data-sq-total]'), n = Number(form.slots.value) || 1;
    var fee = Number(opt && opt.getAttribute('data-fee')) || 0, free = opt && opt.hasAttribute('data-member-free');
    var max = Number(opt && opt.getAttribute('data-max')) || 0, t = slotTimes();
    var when = t ? '　' + form.start.value + '–' + t.ends_at.slice(11) + (t.nextDay ? T.endsNext : '') : '';
    if (!stay) {
      form.attendees.max = max || '';
      if (out) out.textContent = T.total + '　' + money(fee * n) + '（' + money(fee) + ' × ' + n + ' ' + T.slot + '）' + (free ? '　' + T.free : '') + when;
      return;
    }
    if (t) { var noFood = false; for (var hh = Date.parse(t.starts_at + ':00+08:00'); hh < Date.parse(t.ends_at + ':00+08:00'); hh += 3600e3) { var hr0 = new Date(hh + 8 * 3600e3).getUTCHours(); if (hr0 >= 3 && hr0 < 9) noFood = true; }
      $$('input[name="catering"]', form).forEach(function (r) { if (r.value) { r.disabled = noFood; if (noFood && r.checked) { r.checked = false; var none = $('input[name="catering"][value=""]', form); if (none) none.checked = true; } } });
      var nf = $('[data-sq-nofood]'); if (nf) nf.hidden = !noFood; }
    var b = bill(), dl = $('[data-sq-bill]'), drink = $('[data-sq-drink]');
    if (drink) drink.hidden = !b.a.catering;
    if (dl) {
      dl.textContent = '';
      row(dl, T.venueFee, b.a.catering ? money(fee) + ' × ' + n + ' ' + T.slot + ' = ' + money(b.list) + '\n− ' + money(b.waived) + ' ' + T.waived + '\n= ' + money(b.venue) : money(fee) + ' × ' + n + ' ' + T.slot + ' = ' + money(b.list) + (free ? '　' + T.free : ''));
      if (b.a.catering) row(dl, T.catering, T[b.a.catering] + LP + (b.a.alcohol ? T.alc : T.soft) + RP + '\n' + money(b.unit) + T.perP + ' × ' + b.ppl + ' = ' + money(b.food));
      if (b.a.outside_food) row(dl, T.cleaning, money(100) + T.perP + ' × ' + b.ppl + ' = ' + money(b.clean));
    }
    var mini = $('[data-sq-mini]'); if (mini) mini.textContent = money(b.total);
    review(b, t);
    if (out) { out.textContent = T.grand + '　' + money(b.total) + '　' + (T.depositNow || '今天先付 50% 訂金') + ' ' + money(Math.ceil(b.total / 2)); if (when) { var w = document.createElement('small'); w.textContent = when.trim(); out.appendChild(w); } }
    paintAvail(); if (week) paintGrid();
  }
  // ---- 查空檔：依日期取各區佔用，標出所選時段可預約的區域 ----
  function zoneOpen(opt, t) {
    if (!avail || !t) return true;
    var s = Date.parse(t.starts_at + ':00+08:00'), e = Date.parse(t.ends_at + ':00+08:00'), parts = (opt.getAttribute('data-parts') || '').split(' ');
    if (opt.hasAttribute('data-evening') && avail.business_day) for (var h = s; h < e; h += 3600e3) { var hr = new Date(h + 8 * 3600e3).getUTCHours(); if (hr >= 9 && hr < 18) return 'evening'; }
    for (var i = 0; i < avail.busy.length; i++) { var b = avail.busy[i];
      if (Date.parse(b.starts_at) < e && Date.parse(b.ends_at) > s && b.parts.some(function (p) { return parts.indexOf(p) >= 0; })) return 'busy'; }
    return true;
  }
  function paintAvail() {
    var box = $('[data-sq-avail]'), t = slotTimes(), ppl = Number(form.attendees.value) || 0;
    if (!box || !avail || !t) return;
    var ul = document.createElement('ul'), p = document.createElement('p');
    p.textContent = T.availPick + form.date.value + ' ' + form.start.value + '–' + t.ends_at.slice(11) + (t.nextDay ? T.endsNext : '');
    $$('option', form.zone).forEach(function (o) {
      var st = zoneOpen(o, t), big = ppl > Number(o.getAttribute('data-max'));
      o.disabled = st !== true || big || o.hasAttribute('data-closed');
      var li = document.createElement('li'); li.className = st === true && !big ? 'is-open' : 'is-off';
      li.textContent = o.getAttribute('data-name') + '｜' + (st === 'busy' ? T.availBusy : st === 'evening' ? T.availEvening : big ? T.availCap : T.availOpen);
      ul.appendChild(li);
    });
    box.textContent = ''; box.appendChild(p); box.appendChild(ul);
    if (form.zone.selectedOptions[0] && form.zone.selectedOptions[0].disabled) { var ok = $$('option', form.zone).filter(function (o) { return !o.disabled; })[0]; if (ok) { form.zone.value = ok.value; quote(); } }
  }
  // ---- 行事曆（KK 11/29）：一週日期列＋當日「時間 × A–E」格子，看得出哪些時段被預約；點空格選開始時間與區域 ----
  var week = null, weekStart = '';
  var ZONES = ['A', 'B', 'C', 'D', 'E'], HOURS = []; for (var hh = 8; hh < 24; hh++) HOURS.push(hh);
  function ymd(ms) { return new Date(ms + 8 * 3600e3).toISOString().slice(0, 10); }
  function addDays(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
  function tokenHdr() { return token ? { Authorization: 'Bearer ' + token } : {}; }
  function loadWeek(start) {
    weekStart = start;
    return fetch('/api/stay/availability?date=' + start + '&days=7', { headers: tokenHdr() }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (j) { if (weekStart !== start) return; week = j; dayFilter(); paintDays(); paintGrid(); }, function () { var box = $('[data-sq-avail]'); if (box) box.textContent = T.availFail; });
  }
  function dayFilter() {
    // 從一週資料切出所選日期（08:00–隔天 08:00）給原本的區域檢查用
    var d = form.date.value; if (!week || !d) { avail = null; return; }
    var s = Date.parse(d + 'T08:00:00+08:00'), e = s + 864e5;
    avail = { date: d, business_day: week.business_days[d] !== undefined ? week.business_days[d] : week.business_day,
      busy: week.busy.filter(function (b) { return Date.parse(b.starts_at) < e && Date.parse(b.ends_at) > s; }) };
  }
  function paintDays() {
    var box = $('[data-sq-days]'); if (!box) return;
    box.textContent = '';
    var today = ymd(Date.now()), mh = $('[data-sq-month]');
    if (mh) { var a0 = new Date(weekStart + 'T00:00:00Z'), a6 = new Date(addDays(weekStart, 6) + 'T00:00:00Z');
      var fmt = function (x) { return L === 'en' ? x.toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : x.getUTCFullYear() + (L === 'ja' ? '年' : ' 年 ') + (x.getUTCMonth() + 1) + (L === 'ja' ? '月' : ' 月'); };
      mh.textContent = fmt(a0) + (a0.getUTCMonth() !== a6.getUTCMonth() ? ' – ' + fmt(a6) : ''); }
    var prev = document.createElement('button'); prev.type = 'button'; prev.className = 'sq-cal__nav'; prev.textContent = '‹'; prev.setAttribute('aria-label', T.calLess);
    prev.disabled = weekStart <= today; prev.addEventListener('click', function () { var s = addDays(weekStart, -7); if (s < today) s = today; pickDate(s, s); });
    box.appendChild(prev);
    for (var i = 0; i < 7; i++) (function (d) {
      var ds = Date.parse(d + 'T08:00:00+08:00'), b = document.createElement('button'), n = week.busy.filter(function (x) { return Date.parse(x.starts_at) < ds + 864e5 && Date.parse(x.ends_at) > ds; }).length;
      var dt = new Date(d + 'T00:00:00Z');
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(d === form.date.value));
      b.className = 'sq-cal__day' + (d === form.date.value ? ' is-on' : '') + (week.business_days[d] === false ? ' is-off' : '') + (d === today ? ' is-today' : '');
      var w = document.createElement('small'); w.textContent = T.wd[dt.getUTCDay()];
      var dd = document.createElement('b'), mo = document.createElement('u'); mo.textContent = (dt.getUTCMonth() + 1) + '/'; dd.appendChild(mo); dd.appendChild(document.createTextNode(dt.getUTCDate()));
      var c = document.createElement('i'); c.textContent = n ? n + ' ' + T.calBooked : T.availOpen;
      b.appendChild(w); b.appendChild(dd); b.appendChild(c);
      b.addEventListener('click', function () { pickDate(d); });
      box.appendChild(b);
    })(addDays(weekStart, i));
    var next = document.createElement('button'); next.type = 'button'; next.className = 'sq-cal__nav'; next.textContent = '›'; next.setAttribute('aria-label', T.calMore);
    next.addEventListener('click', function () { var s = addDays(weekStart, 7); pickDate(s, s); });
    box.appendChild(next);
  }
  function pickDate(d, newWeekStart) {
    form.date.value = d;
    if (newWeekStart || !week || d < weekStart || d > addDays(weekStart, 6)) { loadWeek(newWeekStart || d); return; }
    dayFilter(); paintDays(); paintGrid(); quote();
  }
  function cellState(d, h, z) {
    var s = Date.parse(d + 'T' + ('0' + h).slice(-2) + ':00:00+08:00'), e = s + 3600e3;
    for (var i = 0; i < week.busy.length; i++) { var b = week.busy[i];
      if (Date.parse(b.starts_at) < e && Date.parse(b.ends_at) > s && b.parts.indexOf(z) >= 0) return b; }
    return null;
  }
  function paintGrid() {
    var g = $('[data-sq-grid]'), d = form.date.value; if (!g || !week || !d) return;
    $('[data-sq-cal]').hidden = false;
    var cap = $('caption', g); g.textContent = ''; if (cap) g.appendChild(cap);
    var t = slotTimes(), opt = form.zone.selectedOptions[0], pick = (opt && opt.getAttribute('data-parts') || '').split(' ');
    var ps = t ? Date.parse(t.starts_at + ':00+08:00') : 0, pe = t ? Date.parse(t.ends_at + ':00+08:00') : 0;
    var thead = document.createElement('thead'), hr = document.createElement('tr'), th0 = document.createElement('th'); th0.scope = 'col'; hr.appendChild(th0);
    ZONES.forEach(function (z) { var th = document.createElement('th'); th.scope = 'col'; var zo = form.querySelector('option[value="' + z + '"]'); th.textContent = (zo && zo.getAttribute('data-short')) || z; hr.appendChild(th); });  // 前台顯示短名（大廳／通廊…），後台代號維持 A–E
    thead.appendChild(hr); g.appendChild(thead);
    var tb = document.createElement('tbody'), biz = week.business_days[d];
    HOURS.forEach(function (h) {
      var tr = document.createElement('tr'), th = document.createElement('th'); th.scope = 'row'; th.textContent = ('0' + h).slice(-2) + ':00'; tr.appendChild(th);
      ZONES.forEach(function (z) {
        var td = document.createElement('td'), b = cellState(d, h, z), s = Date.parse(d + 'T' + ('0' + h).slice(-2) + ':00:00+08:00');
        var chosen = t && s >= ps && s < pe && pick.indexOf(z) >= 0;
        if (!b && s < Date.now()) { td.className = 'is-past'; tr.appendChild(td); return; }
        if (b) {
          var first = Math.max(Date.parse(b.starts_at), Date.parse(d + 'T08:00:00+08:00')) === s;
          td.className = 'is-' + (b.mine ? 'mine' : b.state === 'held' ? 'held' : 'busy') + (first ? ' is-first' : '') + (chosen ? ' is-clash' : '');
          var txt = b.mine ? T.calMine : b.state === 'held' ? T.calHeld : b.state === 'event' ? T.calEvent : T.calBooked;
          var detail = (b.label ? b.label : '') + (b.who ? '｜' + b.who : '');
          if (first && ZONES.filter(function (x) { return b.parts.indexOf(x) >= 0; })[0] === z) { var sp = document.createElement('span'); sp.textContent = (b.mine ? '★ ' : '') + (detail || txt); sp.style.setProperty('--sq-span', ZONES.filter(function (x) { return b.parts.indexOf(x) >= 0; }).length); td.appendChild(sp); }  // 跨區預約只在最左欄寫一次
          td.title = txt + (detail ? '：' + detail : '') + '｜' + hm(b.starts_at) + '–' + hm(b.ends_at);
        } else {
          var bt = document.createElement('button'); bt.type = 'button';
          var zo2 = form.querySelector('option[value="' + z + '"]'); bt.setAttribute('aria-label', d + ' ' + th.textContent + ' ' + ((zo2 && zo2.getAttribute('data-short')) || z) + ' ' + T.availOpen);
          td.className = chosen ? 'is-pick' : 'is-free';
          if (chosen && s === ps) bt.textContent = T.calPick;
          bt.addEventListener('click', function () {
            var o = $('option[value="' + z + '"]', form.zone); if (o && o.hasAttribute('data-closed')) { say(T.notOpen, true, true); return; } if (o) { o.disabled = false; form.zone.value = z; }
            form.start.value = th.textContent; quote(); paintGrid();
          });
          td.appendChild(bt);
        }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    g.appendChild(tb);
  }
  function loadAvail() {
    var box = $('[data-sq-avail]');
    if (!stay || !box || !form.date.value) return;
    var d = form.date.value;
    if (week && d >= weekStart && d <= addDays(weekStart, 6)) { dayFilter(); paintDays(); paintGrid(); quote(); return; }
    avail = null; box.textContent = T.availLoading;
    loadWeek(d).then(function () { quote(); });
  }
  function draft() {
    var o = {};
    $$('input,select,textarea', form).forEach(function (x) {
      if (!x.name) return;
      if (x.type === 'radio') { if (x.checked) o[x.name] = x.value; }
      else if (x.type === 'checkbox' && x.name === 'equipment') { (o.equipment = o.equipment || []); if (x.checked) o.equipment.push(x.value); }
      else o[x.name] = x.type === 'checkbox' ? x.checked : x.value;
    });
    return o;
  }
  function restore(o) {
    Object.keys(o || {}).forEach(function (k) {
      if (k === 'equipment') { $$('input[name="equipment"]', form).forEach(function (x) { x.checked = o.equipment.indexOf(x.value) >= 0; }); return; }
      var x = form.elements[k]; if (!x) return;
      if (x.type === 'checkbox') x.checked = o[k] === true; else x.value = o[k];
    });
    if (form.outside_food) form.outside_food.checked = o.outside === '1' || o.outside_food === true;
    loadAvail(); quote();
    if (stay) { reached = STEPS; go(STEPS, false); }
  }
  // ---- 分步精靈（KK 11/29「流程感要做強」）：一次一步、進度條、上一步／下一步、底部合計；沒有 JS 時整張表單照常顯示 ----
  var cur = 1, reached = 1, STEPS = 5, nextLabel = '', nextPay = '';
  function review(b, t) {
    var dl = $('[data-sq-review]');
    if (!dl) return;
    dl.textContent = '';
    var opt = form.zone.selectedOptions[0], eq = checked('equipment').map(function (x) { return x.nextElementSibling.textContent; });
    var items = [
      [1, T.rvTime, t ? form.date.value + ' ' + form.start.value + '–' + t.ends_at.slice(11) + (t.nextDay ? T.endsNext : '') : '—'],
      [1, T.rvPpl, (form.attendees.value || '—') + T.ppl],
      [1, T.rvZone, opt ? opt.getAttribute('data-name') : '—'],
      [2, T.rvEquip, eq.length ? eq.join('、') : T.none],
      [3, T.rvFood, b.a.catering ? T[b.a.catering] + LP + (b.a.alcohol ? T.alc : T.soft) + RP : T.noFood],
      [4, T.rvOut, b.a.outside_food ? T.outYes : T.outNo]];
    items.forEach(function (it) {
      var dt = document.createElement('dt'), dd = document.createElement('dd'), s = document.createElement('span'), btn = document.createElement('button');
      dt.textContent = it[1]; s.textContent = it[2];
      btn.type = 'button'; btn.className = 'sq-linkbtn'; btn.textContent = dl.getAttribute('data-edit');
      btn.addEventListener('click', function () { go(it[0]); });
      dd.appendChild(s); dd.appendChild(btn); dl.appendChild(dt); dl.appendChild(dd);
    });
  }
  function stepOk(n) {
    var fs = $('[data-step="' + n + '"]', form);
    if (!fs) return true;
    if (n === 1) {
      if (!form.date.value) { say(T.pickDate, true, true); form.date.focus(); return false; }
      var o = form.zone.selectedOptions[0];
      if (o && o.disabled) { say(T.notOpen, true, true); form.zone.focus(); return false; }
      if (Number(form.attendees.value) > Number(o && o.getAttribute('data-max'))) { say(T.overCap, true, true); form.attendees.focus(); return false; }
    }
    var bad = $$('input,select,textarea', fs).filter(function (x) { return !x.disabled && x.willValidate && !x.checkValidity(); })[0];
    if (bad) { bad.reportValidity(); return false; }
    return true;
  }
  function stepOkQuiet(n) {
    var fs = $('[data-step="' + n + '"]', form), o = form.zone.selectedOptions[0];
    if (n === 1 && (!form.date.value || (o && o.disabled) || Number(form.attendees.value) > Number(o && o.getAttribute('data-max')))) return false;
    return !$$('input,select,textarea', fs).some(function (x) { return !x.disabled && x.willValidate && !x.checkValidity(); });
  }
  function go(n, focus) {
    cur = Math.max(1, Math.min(STEPS, n)); reached = Math.max(reached, cur);
    $$('[data-step]', form).forEach(function (fs) { fs.hidden = Number(fs.getAttribute('data-step')) !== cur; });
    $$('[data-sq-stepper] li').forEach(function (li) {
      var k = Number(li.getAttribute('data-goto')), b = $('button', li);
      li.className = k === cur ? 'is-cur' : k < cur || k <= reached ? 'is-done' : '';
      b.disabled = k > reached; if (k === cur) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    var prev = $('[data-sq-prev]'), next = $('[data-sq-next]'), cnt = $('[data-sq-count]');
    if (prev) prev.hidden = cur === 1;
    if (next) { next.textContent = cur === STEPS ? nextPay : nextLabel; next.classList.toggle('is-pay', cur === STEPS); }
    if (cnt) cnt.textContent = T.stepOf + cur + '／' + STEPS;
    if (flash && !flash.classList.contains('is-bad')) flash.hidden = true;
    if (focus !== false) { var lg = $('[data-step="' + cur + '"] legend', form); ($('[data-sq-stepper]') || $('#book')).scrollIntoView({ block: 'start', behavior: 'smooth' }); if (lg) { lg.tabIndex = -1; lg.focus({ preventScroll: true }); } }
  }
  function wizard() {
    if (!stay) return;
    form.classList.add('is-wiz'); document.body.classList.add('has-wiz');
    var bar = $('[data-sq-wizbar]'); if (bar) bar.hidden = false;
    var sum = $('.sq-wizbar__sum'); if (sum && !$('[data-sq-count]')) { var c = document.createElement('em'); c.setAttribute('data-sq-count', ''); sum.insertBefore(c, sum.firstChild); }
    var nb = $('[data-sq-next]'), sb = $('button[type=submit]', form);
    nextLabel = nb.textContent; nextPay = sb.textContent;
    if (sb) sb.classList.add('sq-wizsubmit');
    nb.addEventListener('click', function () {
      if (flash) { flash.hidden = true; flash.classList.remove('is-bad'); }
      if (cur === STEPS) { if (form.requestSubmit) form.requestSubmit(sb); else sb.click(); return; }
      if (stepOk(cur)) go(cur + 1);
    });
    $('[data-sq-prev]').addEventListener('click', function () { go(cur - 1); });
    $$('[data-sq-stepper] li').forEach(function (li) { $('button', li).addEventListener('click', function () { var k = Number(li.getAttribute('data-goto')); if (k <= reached) go(k); }); });
    $$('input[name="outside"]', form).forEach(function (x) { x.addEventListener('change', function () { form.outside_food.checked = x.value === '1' && x.checked; quote(); }); });
    go(1, false);
  }
  function payDeposit(id, btn) {
    return api('/api/event-applications/' + encodeURIComponent(id) + '/deposit/checkout', { return_host: location.hostname, lang: L, return_path: stay ? 'venue' : '' }).then(function (j) { location.href = j.url; }, function (e) { if (btn) btn.disabled = false; say(e.message, true); });
  }
  if (form) {
    var today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    form.date.min = today;
    ['zone', 'slots', 'date', 'start'].forEach(function (k) { form.elements[k].addEventListener('change', quote); });
    if (stay) {
      form.date.addEventListener('change', loadAvail);
      form.attendees.addEventListener('input', quote);
      $$('input[type=radio], input[type=checkbox]', form).forEach(function (x) { x.addEventListener('change', quote); });
    }
    quote();
    wizard();
    if (stay && $('[data-sq-cal]')) { if (!form.date.value) form.date.value = today; loadAvail(); }
    if (stay) {
      // 人數 −／＋
      $$('[data-sq-dec],[data-sq-inc]', form).forEach(function (b) { b.addEventListener('click', function () {
        var n = (Number(form.attendees.value) || 0) + (b.hasAttribute('data-sq-inc') ? 1 : -1);
        form.attendees.value = Math.max(1, Math.min(Number(form.attendees.max) || 59, n)); quote(); }); });
      // 區域卡片「選這區預約」：帶入區域、捲到預約、回到第 1 步
      $$('[data-sq-pickzone]').forEach(function (a) { a.addEventListener('click', function (ev) {
        var z = a.getAttribute('data-sq-pickzone'), o = $('option[value="' + z + '"]', form.zone);
        if (!o) return; ev.preventDefault(); o.disabled = false; form.zone.value = z;
        var mx = Number(o.getAttribute('data-max')); if (Number(form.attendees.value) > mx) form.attendees.value = mx;
        quote(); go(1, false); ($('[data-sq-stepper]') || $('#book')).scrollIntoView({ block: 'start', behavior: 'smooth' }); }); });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (stay) for (var k = 1; k < STEPS; k++) if (!stepOkQuiet(k)) { go(k); stepOk(k); return; }  // 前面步驟有缺漏就跳回該步
      if (!form.reportValidity()) return;
      if (!token) { say(T.loginFirst, true); return openLogin({ kind: 'book', draft: draft() }); }
      var t = slotTimes(), btn = $('button[type=submit]', form);
      if (!t) return;
      if (stay && form.zone.selectedOptions[0] && form.zone.selectedOptions[0].disabled) { say(T.notOpen, true); return; }
      var extra = stay ? addons() : {};
      btn.disabled = true; btn.setAttribute('aria-busy', 'true'); if ($('[data-sq-next]')) $('[data-sq-next]').disabled = true;
      var rid = form.getAttribute('data-request') || (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, function (c) { return (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16); }));
      form.setAttribute('data-request', rid);
      var evId = form.getAttribute('data-ev') || (window.EmojiTrack ? EmojiTrack.id('hire') : ''); form.setAttribute('data-ev', evId);
      api('/api/event-applications', {
        request_id: rid, kind: 'business', visibility: 'private', zone: form.zone.value, event_id: evId,
        starts_at: t.starts_at, ends_at: t.ends_at, attendees: String(form.attendees.value),
        community_name: form.community_name.value.trim() || form.contact_name.value.trim(), contact_name: form.contact_name.value, contact_email: form.contact_email.value,
        contact_phone: form.contact_phone.value, title: form.title.value, description: form.description.value, requirements: form.requirements.value, consent: form.consent.checked,
        catering: extra.catering, alcohol: extra.alcohol, outside_food: extra.outside_food, equipment: extra.equipment,
      }).then(function (j) {
        var a = j.application, brand = { CAFE: 'CAFE', BAR: 'BAR', LOUNGE: 'REST' }[a.zone] || 'STAY';
        if (window.EmojiTrack) { EmojiTrack.lead({ brand: brand, kind: 'hire', zone: a.zone, value: a.deposit_twd || 0 }, evId); if (a.deposit_twd > 0 && !a.deposit_paid_at) EmojiTrack.checkout({ brand: brand, kind: 'hire', item: a.zone, value: a.deposit_twd }); }
        form.removeAttribute('data-ev');
        if (a.deposit_twd > 0 && !a.deposit_paid_at) return payDeposit(a.id, btn);
        btn.disabled = false; btn.removeAttribute('aria-busy'); if ($('[data-sq-next]')) $('[data-sq-next]').disabled = false; form.reset(); form.removeAttribute('data-request'); avail = null; week = null; reached = 1; quote(); if (stay) go(1, false); say(T.sent); loadApps();
      }, function (e) {
        btn.disabled = false; btn.removeAttribute('aria-busy'); if ($('[data-sq-next]')) $('[data-sq-next]').disabled = false;
        if (e.status === 401) return openLogin({ kind: 'book', draft: draft() });
        if (e.status === 409) { week = null; loadAvail(); }
        say(e.message, true);
      });
    });
  }
  function loadApps() {
    var box = $('[data-sq-apps]');
    if (!box || !token) return;
    api('/api/me/event-applications').then(function (j) {
      var list = (j.applications || []).filter(function (a) { return a.zone && (!form || form.querySelector('option[value="' + a.zone + '"]')); });  // 只列本站區域
      box.hidden = !list.length;
      var ul = $('ul', box); ul.textContent = '';
      list.forEach(function (a) {
        var li = document.createElement('li'), info = document.createElement('div'), h = document.createElement('b'), p = document.createElement('span');
        h.textContent = a.title;
        p.textContent = day(a.starts_at) + ' ' + hm(a.starts_at) + '–' + hm(a.ends_at) + '｜' + (zoneName(a.zone)) + '｜' + a.attendees + T.ppl + '｜' + (T.st[a.status] || a.status) +
          (a.deposit_twd > 0 ? '｜' + money(a.deposit_twd) + ' ' + (a.deposit_paid_at ? T.paidTag : T.unpaid) : '｜' + T.freeTag);
        info.appendChild(h); info.appendChild(p); li.appendChild(info);
        if (a.deposit_twd > 0 && !a.deposit_paid_at && a.status !== 'rejected') {
          var b = document.createElement('button'); b.type = 'button'; b.className = 'sq-buy'; b.textContent = T.payNow;
          b.addEventListener('click', function () { b.disabled = true; payDeposit(a.id, b); }); li.appendChild(b);
        }
        ul.appendChild(li);
      });
    }).catch(function () {});
  }
  function zoneName(z) { var o = form && form.querySelector('option[value="' + z + '"]'); return o ? o.getAttribute('data-name') : z; }

  // ---- 付款回跳與登入後接續 ----
  var qs = new URLSearchParams(location.search), clean = false;
  // 單一登入：本站還沒 token 時先向 sso.emoji.tw 靜默取（在 App 或其他言文字網站登入過就自動帶入）；正在跳轉就先停
  // data-sq-lazy（在咖啡／三點水／約書旅包場表單）：不在進站時靜默跳 SSO，送出時才請客人登入
  var lazy = document.body.hasAttribute('data-sq-lazy');
  (token || !SSO || lazy ? Promise.resolve(false) : SSO.silent(KEY)).then(function (going) { if (!going) start(); });
  function start() { loadMe().then(function (me) {
    if (qs.get('plan_paid') && qs.get('s') && me) {
      api('/api/me/plans/verify', { session_id: qs.get('s'), lang: L }).then(function () { say(T.paid); loadMe(); }, function (e) { say(e.message, true); });
      clean = true;
    } else if (qs.get('plan_canceled') || qs.get('deposit_canceled')) { say(T.canceled); clean = true; }
    if (qs.get('deposit_paid') && me) {
      api('/api/event-applications/deposit/verify', { session_id: qs.get('deposit_paid') }).then(function () { say(T.depPaid); loadApps(); }, function (e) { say(e.message, true); });
      clean = true;
    }
    if (clean) history.replaceState(null, '', location.pathname);
    var pend = null; try { pend = JSON.parse(store.get(PENDING) || 'null'); } catch (e) {}
    if (pend && me && Date.now() - pend.at < 30 * 60e3) {
      store.set(PENDING, null);
      if (pend.kind === 'plan') askEntryThenBuy(pend.plan);
      else if (pend.kind === 'book' && form) { restore(pend.draft); $('#book').scrollIntoView(); say(T.saved); }
    } else if (pend && Date.now() - pend.at >= 30 * 60e3) store.set(PENDING, null);
  }); }
})();
