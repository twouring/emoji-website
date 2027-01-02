/* 等等空間官網與會員卡共用。票名涵蓋歷史權益，可售狀態與價格由伺服器決定。 */
(function () {
  'use strict';
  const labels = {
    zh: { fallback: '權益', day_4h: '三樓開放區半日 6 小時', day_12h: '三樓開放區全日 12 小時', assigned_6h: '二樓專屬區半日 6 小時', assigned_12h: '二樓專屬區全日 12 小時', assigned_month: '二樓專屬區包月', opening_unlimited: '開幕季單日不限時', resident: '三樓開放區包月', founding_resident_month: '創始進駐方案 1 個月', founding_resident_year: '創始進駐方案 12 個月', month: '月會員', quarter: '季會員', year: '年會員', year_promo: '開幕優惠 年會員 18 個月', founding: '創始會員' },
    en: { fallback: 'Access', day_4h: 'Public Area · 6 hrs', day_12h: 'Public Area · 12 hrs', assigned_6h: 'Private Area · 6 hrs', assigned_12h: 'Private Area · 12 hrs', assigned_month: 'Private Area monthly pass', opening_unlimited: 'Opening-season unlimited day pass', resident: 'Public Area monthly pass', founding_resident_month: 'Founding resident plan · 1 month', founding_resident_year: 'Founding resident plan · 12 months', month: 'Monthly', quarter: 'Quarterly', year: 'Annual', year_promo: 'Opening offer · Annual 18 months', founding: 'Founding Member' },
    ja: { fallback: '権利', day_4h: '3階開放エリア・半日6時間', day_12h: '3階開放エリア・全日12時間', assigned_6h: '2階専用エリア・半日6時間', assigned_12h: '2階専用エリア・全日12時間', assigned_month: '2階専用エリア 月額', opening_unlimited: 'オープニングシーズン・時間無制限', resident: '3階開放エリア 月額', founding_resident_month: '創始レジデントプラン・1か月', founding_resident_year: '創始レジデントプラン・12か月', month: '月会員', quarter: '四半期会員', year: '年会員', year_promo: 'オープン特典 年会員18か月', founding: '創始会員' },
  };

  const ui = {
    zh: {
      at: '首次入場時間（台北時間）', mattress: '加購床墊（非住宿）', peak: '尖峰', regular: '一般',
      agree: '預約需全額付款，可轉讓給其他會員，不可退費。', cancel: '取消', pay: '付款',
      loading: '查詢剩餘席位與金額中…', failed: '暫時無法查詢席位與金額。', retry: '重試',
      seats: (left, total) => '剩餘 ' + left + '／' + total + ' 席', full: '已額滿'
    },
    en: {
      at: 'First check-in (Taipei time)', mattress: 'Mattress add-on (no lodging)', peak: 'Peak', regular: 'Off-peak',
      agree: 'Full payment at booking. Transferable to another member. Non-refundable.', cancel: 'Cancel', pay: 'Pay',
      loading: 'Checking seats and price…', failed: 'Unable to check seats and price.', retry: 'Retry',
      seats: (left, total) => left + ' of ' + total + ' seats left', full: 'Fully booked'
    },
    ja: {
      at: '初回入場日時（台北時間）', mattress: 'マット追加（宿泊ではありません）', peak: 'ピーク', regular: '通常',
      agree: '予約時に全額お支払い。他の会員へ譲渡できますが、返金はできません。', cancel: 'キャンセル', pay: '支払う',
      loading: '残席と料金を確認中…', failed: '残席と料金を確認できませんでした。', retry: '再試行',
      seats: (left, total) => '残り ' + left + '／' + total + ' 席', full: '満席です'
    }
  };
  const money = n => 'NT$' + n.toLocaleString('en-US');
  // datetime-local 沒有時區。輸入、顯示及送出一律採台北時間，不依裝置時區。
  const localValue = ms => new Date(ms + 8 * 3600e3).toISOString().slice(0, 16);

  function open({ plan, lang, label, pending, onConfirm }) {
    if (document.getElementById('sq-entry')) return;
    const t = ui[lang] || ui.zh;
    const month = plan === 'assigned_month';
    const dlg = document.createElement('dialog');
    dlg.id = 'sq-entry';
    dlg.setAttribute('aria-labelledby', 'sq-entry-title');
    dlg.innerHTML = `
      <style>
        #sq-entry{width:min(26rem,calc(100% - 24px));max-height:90vh;overflow:auto;overscroll-behavior:contain;margin:auto;padding:1.25rem;background:#fbfaf6;color:#1b1a17;border:0;border-radius:18px;font-size:1rem;line-height:1.5}
        #sq-entry::backdrop{background:rgba(12,27,54,.58)}
        #sq-entry form{display:grid;grid-template-columns:minmax(0,1fr);gap:1rem}
        #sq-entry strong{font-size:1.2rem;color:#2b4064}
        #sq-entry label{display:flex;align-items:flex-start;gap:.6rem}
        #sq-entry input[type=checkbox]{width:1.3rem;height:1.3rem;flex:none;accent-color:#2b4064;margin:.1rem 0}
        #sq-entry input[type=datetime-local]{display:block;width:100%;min-width:0;max-width:100%;font:inherit;margin-top:.4rem;min-height:44px;border:1px solid #a29f95;border-radius:8px;background:white;padding:.4rem}
        #sq-entry button{font:inherit;cursor:pointer;min-height:44px;border:1px solid #2b4064;border-radius:10px;background:transparent;color:#2b4064;padding:.4rem .8rem}
        #sq-entry footer{display:flex;gap:.6rem}
        #sq-entry footer button{flex:1}
        #sq-entry button[value=ok]{font-weight:700;background:#2b4064;color:white}
        #sq-entry button:disabled{opacity:.5;cursor:default}
        #sq-entry [hidden]{display:none!important}
      </style>
      <form method="dialog">
        <strong id="sq-entry-title" data-sq-entry-h></strong>
        <div><label for="sq-entry-at">${t.at}</label><input type="datetime-local" id="sq-entry-at" name="at" required></div>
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
    find('[data-sq-entry-h]').textContent = label || (labels[lang] || labels.zh)[plan];
    at.parentElement.hidden = at.disabled = month;
    const previous = Date.parse(pending?.entry_at);
    at.min = localValue(Date.now());
    at.value = previous > Date.now() ? localValue(previous) : at.min;
    mattress.checked = !month && pending?.mattress === true;
    const entryAt = () => month ? undefined : new Date(at.value + '+08:00').toISOString();
    let quote = null, sequence = 0;
    const total = () => quote.price + (!month && mattress.checked ? quote.mattress_twd : 0);
    function showTotal() {
      price.textContent = quote ? money(total()) + (month ? '' : ' · ' + (quote.peak ? t.peak : t.regular)) : '';
    }
    async function refresh() {
      const current = ++sequence;
      quote = null;
      showTotal();
      ok.disabled = retry.hidden = mattress.parentElement.hidden = true;
      agree.checked = false;
      left.textContent = '';
      if (!at.validity.valid) return;
      left.textContent = t.loading;
      const start = entryAt();
      try {
        const res = await fetch('/api/stay/assigned?plan=' + encodeURIComponent(plan) + '&lang=' + encodeURIComponent(lang)
          + (month ? '' : '&entry_at=' + encodeURIComponent(start)), { cache: 'no-store' });
        const data = await res.json();
        if (current !== sequence) return;
        if (res.status === 400 && data.error) { left.textContent = data.error; return; }
        if (!res.ok || data.plan !== plan || !Number.isInteger(data.left) || !Number.isInteger(data.seats)
            || !Number.isInteger(data.price) || data.price <= 0 || typeof data.peak !== 'boolean'
            || (!month && (data.starts_at !== start || !Number.isInteger(data.mattress_twd) || data.mattress_twd < 0))) {
          throw new Error(t.failed);
        }
        left.textContent = data.left > 0 ? t.seats(data.left, data.seats) : t.full;
        if (data.left <= 0) return;
        quote = data;
        if (!month) {
          find('[data-sq-mattress] span').textContent = t.mattress + ' +' + money(data.mattress_twd);
          mattress.parentElement.hidden = false;
        }
        showTotal();
        ok.disabled = false;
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
      onConfirm({ entry_at: entryAt(), mattress: !month && mattress.checked, amount: total() });
    };
    document.body.appendChild(dlg);
    dlg.showModal();
    refresh();
  }

  window.StayEntry = { labels, open };
})();
