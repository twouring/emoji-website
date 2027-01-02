/* 等等空間官網與會員卡共用。票名涵蓋歷史權益，可售狀態與價格由伺服器決定。 */
(function () {
  'use strict';
  const labels = {
    zh: { fallback: '權益', day_4h: '三樓開放區半日 6 小時', day_12h: '三樓開放區全日 12 小時', assigned_month: '二樓專屬區包月', opening_unlimited: '開幕季單日不限時', resident: '三樓開放區包月', founding_resident_month: '創始進駐方案 1 個月', founding_resident_year: '創始進駐方案 12 個月', month: '月會員', quarter: '季會員', year: '年會員', year_promo: '開幕優惠 年會員 18 個月', founding: '創始會員' },
    en: { fallback: 'Access', day_4h: 'Public Area · 6 hrs', day_12h: 'Public Area · 12 hrs', assigned_month: 'Private Area monthly pass', opening_unlimited: 'Opening-season unlimited day pass', resident: 'Public Area monthly pass', founding_resident_month: 'Founding resident plan · 1 month', founding_resident_year: 'Founding resident plan · 12 months', month: 'Monthly', quarter: 'Quarterly', year: 'Annual', year_promo: 'Opening offer · Annual 18 months', founding: 'Founding Member' },
    ja: { fallback: '権利', day_4h: '3階開放エリア・半日6時間', day_12h: '3階開放エリア・全日12時間', assigned_month: '2階専用エリア 月額', opening_unlimited: 'オープニングシーズン・時間無制限', resident: '3階開放エリア 月額', founding_resident_month: '創始レジデントプラン・1か月', founding_resident_year: '創始レジデントプラン・12か月', month: '月会員', quarter: '四半期会員', year: '年会員', year_promo: 'オープン特典 年会員18か月', founding: '創始会員' },
  };

  const hourly = [2, 4, 6, 8, 10, 12, 14, 24].map(hours => {
    const id = 'assigned_' + hours + 'h';
    labels.zh[id] = '二樓專屬區 ' + hours + ' 小時';
    labels.en[id] = 'Private Area · ' + hours + ' hrs';
    labels.ja[id] = '2階専用エリア・' + hours + '時間';
    return id;
  });
  const ui = {
    zh: {
      choose: '選擇其他入場時間', area: '二樓專屬區',
      cleaning: '配合二樓座位清潔，部分時數暫不開放。每日清潔時間為 10:00–12:00、20:00–22:00。',
      tomorrow: '明日', next: time => time + ' 開放', available: '可訂', select: '請選擇可訂時數',
      closed: '首次入場時間為每日 08:00 至隔日 03:00 前，請更改入場時間。',
      slot: '已預約二樓專屬區。請依預約時段到三樓櫃台出示會員卡。',
      at: '首次入場時間（台北時間）', mattress: '加購床墊（非住宿）', peak: '尖峰', regular: '一般',
      agree: '預約需全額付款，可轉讓給其他會員，不可退費。', cancel: '取消', pay: '付款',
      loading: '查詢剩餘席位與金額中…', failed: '暫時無法查詢席位與金額。', retry: '重試',
      seats: (left, total) => '剩餘 ' + left + '／' + total + ' 席', full: '已額滿'
    },
    en: {
      choose: 'Choose another check-in time', area: 'Private Area',
      cleaning: 'Some durations are unavailable due to seat cleaning from 10:00–12:00 and 20:00–22:00 daily.',
      tomorrow: 'Tomorrow', next: time => 'Next start · ' + time, available: 'Available', select: 'Choose an available duration',
      closed: 'Please choose a check-in time from 08:00 until before 03:00 the next day.',
      slot: 'Private Area booked. Show your member card at reception on the third floor for your reserved time.',
      at: 'First check-in (Taipei time)', mattress: 'Mattress add-on (no lodging)', peak: 'Peak', regular: 'Off-peak',
      agree: 'Full payment at booking. Transferable to another member. Non-refundable.', cancel: 'Cancel', pay: 'Pay',
      loading: 'Checking seats and price…', failed: 'Unable to check seats and price.', retry: 'Retry',
      seats: (left, total) => left + ' of ' + total + ' seats left', full: 'Fully booked'
    },
    ja: {
      choose: '別の入場日時を選ぶ', area: '2階専用エリア',
      cleaning: '毎日10:00～12:00、20:00～22:00に座席を清掃するため、一部の利用時間は選択できません。',
      tomorrow: '明日', next: time => time + ' から入場可', available: '予約可', select: '予約できる利用時間をお選びください',
      closed: '初回入場は毎日08:00から翌日03:00前までです。入場日時を変更してください。',
      slot: '2階専用エリアの予約が完了しました。予約時間に3階の受付で会員証をご提示ください。',
      at: '初回入場日時（台北時間）', mattress: 'マット追加（宿泊ではありません）', peak: 'ピーク', regular: '通常',
      agree: '予約時に全額お支払い。他の会員へ譲渡できますが、返金はできません。', cancel: 'キャンセル', pay: '支払う',
      loading: '残席と料金を確認中…', failed: '残席と料金を確認できませんでした。', retry: '再試行',
      seats: (left, total) => '残り ' + left + '／' + total + ' 席', full: '満席です'
    }
  };
  const money = n => 'NT$' + n.toLocaleString('en-US');
  // datetime-local 沒有時區。輸入、顯示及送出一律採台北時間，不依裝置時區。
  const localValue = ms => new Date(ms + 8 * 3600e3).toISOString().slice(0, 16);
  const startValue = ms => {
    const at = localValue(ms);
    const hour = Number(at.slice(11, 13));
    return hour >= 3 && hour < 8 ? at.slice(0, 11) + '08:00' : at;
  };
  const duration = (id, lang) => (labels[lang] || labels.zh)[id].replace((ui[lang] || ui.zh).area, '').replace(/[·・]/,'').trim();
  function displayTime(iso, start, t) {
    const date = localValue(Date.parse(iso)), day = date.slice(0, 10);
    const ms = Date.parse(start);
    const prefix = day === localValue(ms).slice(0, 10) ? '' :
      day === localValue(ms + 86400000).slice(0, 10) ? t.tomorrow + ' ' : date.slice(5, 10) + ' ';
    return prefix + date.slice(11);
  }
  function validQuote(p, start) {
    return Number.isInteger(p.left) && Number.isInteger(p.seats) && p.left >= 0 && p.left <= p.seats &&
      Number.isInteger(p.price) && p.price > 0 && typeof p.peak === 'boolean' &&
      (!start || (p.starts_at === start && Number.isInteger(p.mattress_twd) && p.mattress_twd >= 0));
  }
  function orderedOptions(options, start) {
    if (!Array.isArray(options) || options.length !== hourly.length) throw new Error('Invalid durations');
    return hourly.map(id => {
      const p = options.find(o => o.plan === id);
      if (!p || !validQuote(p, start) || !(Date.parse(p.ends_at) > Date.parse(start)) ||
          (p.left > 0 ? p.allowed !== true || p.reason : p.allowed !== false || !['CLEANING_LIMIT','ENTRY_CLOSED','SOLD_OUT'].includes(p.reason)) ||
          (['CLEANING_LIMIT','ENTRY_CLOSED'].includes(p.reason) && (!(Date.parse(p.next_open) > Date.parse(start)) ||
            !Number.isInteger(p.next_price) || p.next_price <= 0 || typeof p.next_peak !== 'boolean'))) {
        throw new Error('Invalid availability');
      }
      return p;
    });
  }
  // The next opening can have a different price from the selected check-in.
  function paintOption(button, p, t) {
    const later = p.reason === 'CLEANING_LIMIT' || p.reason === 'ENTRY_CLOSED';
    const peak = later ? p.next_peak : p.peak;
    const rate = (peak ? t.peak : t.regular) + ' ' + money(later ? p.next_price : p.price);
    const status = p.allowed ? t.available + ' · ' + localValue(Date.parse(p.starts_at)).slice(11) + '–' + displayTime(p.ends_at, p.starts_at, t) :
      later ? t.next(displayTime(p.next_open, p.starts_at, t)) : t.full;
    button.querySelector('[data-rate]').textContent = rate;
    button.querySelector('[data-status]').textContent = status;
    button.dataset.state = p.allowed ? 'available' : later ? 'cleaning' : 'sold-out';
    button.disabled = !p.allowed || button.getAttribute('aria-busy') === 'true';
  }
  async function requestQuote(plan, lang, start) {
    const res = await fetch('/api/stay/assigned?plan=' + encodeURIComponent(plan) + '&lang=' + encodeURIComponent(lang)
      + (start ? '&all=1&entry_at=' + encodeURIComponent(start) : ''), { cache: 'no-store' });
    const data = await res.json();
    if (res.status === 400 && data.error) return { error: data.error };
    if (!res.ok || data.plan !== plan || !validQuote(data, start)) throw new Error('Invalid quote');
    return data;
  }

  // Refresh all lists on the page with one quote. A member tab may be rendered again
  // while a request is pending, so never paint a detached or superseded list.
  const bindings = new WeakMap();
  function bindHours(root, lang) {
    bindings.get(root)?.();
    const buttons = [...root.querySelectorAll('[data-hourly-list] button[data-plan]')];
    if (!buttons.length) return;
    const t = ui[lang] || ui.zh;
    let timer, sequence = 0;
    function dispose() {
      sequence++;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      bindings.delete(root);
    }
    async function refresh() {
      const current = ++sequence;
      clearTimeout(timer);
      if (!buttons.some(b => b.isConnected)) return dispose();
      if (document.hidden) return;
      const start = new Date(startValue(Date.now()) + '+08:00').toISOString();
      try {
        const data = await requestQuote(hourly[0], lang, start);
        if (sequence !== current) return;
        const options = orderedOptions(data.options, start);
        for (const b of buttons) paintOption(b, options.find(o => o.plan === b.dataset.plan), t);
      } catch {
        if (sequence !== current) return;
        for (const b of buttons) {
          b.disabled = true;
          b.dataset.state = 'error';
          b.querySelector('[data-rate]').textContent = '';
          b.querySelector('[data-status]').textContent = t.failed;
        }
      }
      timer = setTimeout(refresh, 60000 - Date.now() % 60000);
    }
    bindings.set(root, dispose);
    document.addEventListener('visibilitychange', refresh);
    return refresh();
  }

  function open({ plan, lang, label, pending, onConfirm, auto = false }) {
    if (document.getElementById('sq-entry')) return;
    const t = ui[lang] || ui.zh;
    const month = plan === 'assigned_month';
    const dlg = document.createElement('dialog');
    dlg.id = 'sq-entry';
    dlg.setAttribute('aria-labelledby', 'sq-entry-title');
    dlg.innerHTML = `
      <style>
        #sq-entry{width:min(${month ? '26rem' : '42rem'},calc(100% - 24px));max-height:94vh;max-height:94dvh;overflow:auto;overscroll-behavior:contain;margin:auto;padding:clamp(.8rem,3vw,1.25rem);background:#fbfaf6;color:#1b1a17;border:0;border-radius:18px;font-size:1rem;line-height:1.5}
        #sq-entry::backdrop{background:rgba(12,27,54,.58)}
        #sq-entry form{display:grid;grid-template-columns:minmax(0,1fr);gap:.75rem}
        #sq-entry strong{font-size:1.2rem;color:#2b4064}
        #sq-entry label{display:flex;align-items:flex-start;gap:.6rem}
        #sq-entry input[type=checkbox]{width:1.3rem;height:1.3rem;flex:none;accent-color:#2b4064;margin:.1rem 0}
        #sq-entry input[type=datetime-local]{display:block;width:100%;min-width:0;max-width:100%;font:inherit;margin-top:.4rem;min-height:44px;border:1px solid #a29f95;border-radius:8px;background:white;padding:.4rem}
        #sq-entry button{font:inherit;cursor:pointer;min-height:44px;border:1px solid #2b4064;border-radius:10px;background:transparent;color:#2b4064;padding:.4rem .8rem}
        #sq-entry [data-heading]{display:flex;justify-content:space-between;align-items:center;margin-block:-.45rem}
        #sq-entry [data-heading] button{flex:none;border:0;padding:0;width:44px;margin-right:-.5rem;font-size:1.75rem;line-height:1}
        #sq-entry footer{display:flex;gap:.6rem}
        #sq-entry footer button{flex:1}
        #sq-entry button[value=ok]{font-weight:700;background:#2b4064;color:white}
        #sq-entry button:disabled{opacity:.5;cursor:default}
        #sq-entry [data-options]{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:.4rem}
        #sq-entry [data-options] button{display:grid;grid-template-columns:auto 1fr;align-items:center;column-gap:.4rem;min-width:0;padding:.45rem .7rem;line-height:1.35;text-align:left;font-variant-numeric:tabular-nums}
        #sq-entry [data-options] button:disabled{opacity:1;color:#5a5448;border-color:#e4e0d6;background:#f4f1ea}
        #sq-entry [data-options] button:enabled:not([aria-pressed=true]){background:#fff}
        #sq-entry [data-options] button:enabled:is(:hover,:focus-visible){box-shadow:inset 0 0 0 1px #2b4064}
        #sq-entry [data-options] button[aria-pressed=true]{background:#2b4064;color:#fff}
        #sq-entry [data-options] button[aria-pressed=true] b:before{content:'✓ '}
        #sq-entry [data-rate]{text-align:right;text-wrap:balance}
        #sq-entry [data-status]{grid-column:1/-1;font-size:1rem}
        #sq-entry [data-state=sold-out] [data-status]{color:#b3261e}
        #sq-entry [data-closed]{margin:0;color:#5a5448}
        #sq-entry [hidden]{display:none!important}
      </style>
      <form method="dialog">
        <div data-heading><strong id="sq-entry-title" data-sq-entry-h></strong>
          <button type="submit" value="cancel" formnovalidate aria-label="${t.cancel}">×</button></div>
        <div><label for="sq-entry-at">${t.at}</label><input type="datetime-local" id="sq-entry-at" name="at" required></div>
        <p data-closed hidden></p>
        <div data-options hidden></div>
        <div aria-live="polite">
          <span data-sq-entry-left></span>
          <button type="button" data-retry hidden>${t.retry}</button>
        </div>
        <label data-sq-mattress hidden><input type="checkbox" name="mattress"><span></span></label>
        <label><input type="checkbox" name="agree" required><span>${t.agree}</span></label>
        <strong data-sq-entry-price aria-live="polite"></strong>
        <footer><button type="submit" value="cancel" formnovalidate>${t.cancel}</button><button type="submit" value="ok" disabled>${t.pay}</button></footer>
      </form>`;
    const find = selector => dlg.querySelector(selector);
    const { at, mattress, agree } = find('form').elements;
    const left = find('[data-sq-entry-left]'), price = find('[data-sq-entry-price]');
    const ok = find('[value=ok]'), retry = find('[data-retry]');
    find('[data-sq-entry-h]').textContent = month ? label || (labels[lang] || labels.zh)[plan] : t.area;
    at.parentElement.hidden = at.disabled = month;
    const previous = Date.parse(pending?.entry_at);
    at.min = localValue(Date.now());
    at.value = startValue(previous > Date.now() ? previous : Date.now());
    mattress.checked = !month && pending?.mattress === true;
    const entryAt = () => month ? undefined : new Date(at.value + '+08:00').toISOString();
    let quote = null, sequence = 0;
    const total = () => quote.price + (!month && mattress.checked ? quote.mattress_twd : 0);
    function showTotal() {
      price.textContent = quote ? money(total()) + (month ? '' : ' · ' + (quote.peak ? t.peak : t.regular)) : '';
    }
    const choices = find('[data-options]'), closed = find('[data-closed]');
    function select(data) {
      quote = data;
      ok.disabled = !quote;
      agree.checked = false;
      mattress.parentElement.hidden = month || !quote;
      left.textContent = quote ? t.seats(data.left, data.seats) : t.select;
      if (quote && !month) find('[data-sq-mattress] span').textContent = t.mattress + ' +' + money(data.mattress_twd);
      if (!choices.hidden) {
        find('[data-sq-entry-h]').textContent = t.area + ' · ' + (quote?.peak ? t.peak : quote ? t.regular : t.select);
        for (const b of choices.children) b.setAttribute('aria-pressed', String(b.dataset.id === quote?.plan));
      }
      showTotal();
    }
    function displayOptions(options, start) {
      options = orderedOptions(options, start);
      choices.replaceChildren();
      for (const p of options) {
        const item = document.createElement('button');
        item.type = 'button';
        item.dataset.id = p.plan;
        item.innerHTML = '<b></b><span data-rate></span><small data-status></small>';
        item.querySelector('b').textContent = duration(p.plan, lang);
        paintOption(item, p, t);
        if (p.allowed) item.onclick = () => select(p);
        choices.append(item);
      }
      choices.hidden = false;
      const entryClosed = options.some(p => p.reason === 'ENTRY_CLOSED');
      closed.hidden = !entryClosed && !options.some(p => p.reason === 'CLEANING_LIMIT');
      closed.textContent = entryClosed ? t.closed : t.cleaning;
      const selected = options.find(p => p.plan === plan && p.allowed);
      select(auto ? options.find(p => p.allowed) : selected);
      if (!options.some(p => p.allowed)) {
        left.textContent = options.some(p => p.reason === 'SOLD_OUT') ? t.full : '';
        find('[data-sq-entry-h]').textContent = t.area;
      }
    }
    async function refresh() {
      const current = ++sequence;
      quote = null;
      showTotal();
      ok.disabled = retry.hidden = mattress.parentElement.hidden = true;
      choices.hidden = closed.hidden = true;
      agree.checked = false;
      left.textContent = '';
      if (!at.validity.valid) return;
      left.textContent = t.loading;
      const start = entryAt();
      try {
        const data = await requestQuote(plan, lang, start);
        if (current !== sequence) return;
        if (data.error) { left.textContent = data.error; return; }
        if (!month && Array.isArray(data.options)) return displayOptions(data.options, start);
        if (data.left <= 0 || data.allowed === false) { left.textContent = data.reason === 'CLEANING_LIMIT' ? t.cleaning : t.full; return; }
        select(data);
      } catch {
        if (current !== sequence) return;
        left.textContent = t.failed;
        retry.hidden = false;
      }
    }
    at.oninput = retry.onclick = refresh;
    mattress.onchange = showTotal;
    dlg.onclose = () => {
      sequence++;
      dlg.remove();
      if (dlg.returnValue !== 'ok' || !quote || !agree.checked || !at.validity.valid) return;
      if (!month && quote.starts_at !== entryAt()) return;
      onConfirm({ entry_at: entryAt(), mattress: !month && mattress.checked, amount: total() }, quote.plan);
    };
    document.body.appendChild(dlg);
    dlg.showModal();
    refresh();
  }

  window.StayEntry = { labels, open, hourly, ui, duration, bindHours };
})();
