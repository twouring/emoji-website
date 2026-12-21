(function(){
  'use strict';
  /* 線上訂位（/reserve、/en/reserve、/ja/reserve）：照客人腦中的順序——想做什麼（目的）→ 哪天 → 幾點 → 幾位。
     目的決定店別（白天在咖啡／晚上三點水）；日期列只亮「這個目的在那天還訂得到」的日子；時段依時間帶分組。
     日期一律是「營業日」：選 11/7 的深夜 01:00＝11/8 凌晨，送出時日期自動換成 11/8（資料庫存日曆日）。
     DOM 一律用 createElement＋textContent 組。 */
  var form=document.getElementById('reserveForm');
  if(!form)return;
  var status=document.getElementById('reserveStatus');
  var done=document.getElementById('reserveDone');
  var summary=document.getElementById('reserveSummary');
  var slotHost=document.getElementById('slotGroups');
  var purposeHost=document.getElementById('purposeChips');
  var dateHost=document.getElementById('dateChips');
  var venueInfo=document.getElementById('venueInfo');
  var submit=form.querySelector('button[type="submit"]');
  var date=form.elements.date;
  var HOLD_MINUTES=10;
  var DAYS_AHEAD=7;

  // 語系跟著頁面 <html lang>：/reserve＝zh-Hant、/en/reserve＝en、/ja/reserve＝ja
  var htmlLang=String(document.documentElement.lang||'zh').toLowerCase();
  var LANG=htmlLang.indexOf('zh')===0?'zh':htmlLang.slice(0,2);
  var DICT={
    zh:{cafe:'在咖啡',bar:'三點水',closedDay:'這天沒有可訂的時段，請改選其他日期。',jumped:'今天已沒有可訂時段，已幫你換到最近可訂的日期。',noneAll:'接下來 7 天都沒有可訂時段，請用日曆選更後面的日期，或來電詢問。',wd:['日','一','二','三','四','五','六'],today:'今天',tomorrow:'明天',pick:'請點選一個時段。',sending:'送出中，請稍候…',fail:'送出失敗，請稍後再試。',id:'訂位編號：',time:'時間：',guests:'人數：',purpose:'目的：',unit:' 位',hold:'座位保留至：',mail:'確認信：',po:'（',pc:'）',
      p:{coffee:'咖啡・早午餐',work:'工作・讀書',meal:'晚餐・聚餐',drinks:'小酌・宵夜',celebrate:'慶生・紀念日',any:'都可以'},
      parts:{morning:'早上',noon:'中午',afternoon:'下午',evening:'晚餐',night:'晚上',late:'深夜'},
      lateOf:function(d){return '（'+d+' 凌晨）';},
      cafeRule:'在咖啡：平日每人一杯飲料／週六日每人 NT$300。平日不限時；假日客滿時限時 2 小時。',wkDay:'平日',wkEnd:'假日',
      ads:'我同意將本次「訂位成功」的廣告成效資料提供給 OpenAI，用於衡量 ChatGPT 廣告成效。事件包含事件類型、品牌與固定訂位頁、去重碼、成功時間及未修改的廣告點擊識別碼（oppref）；不包含姓名、電話、Email、訂位內容或訂位編號。可不勾選，不影響訂位。',
      barRule:function(per,d){return '三點水：'+d+'低消每人 NT$'+per+'，另收 10% 服務費。';},
      submitWith:function(s){return '確認訂位・'+s;},guestsN:function(n){return n+' 位';},ics:'加入行事曆',icsTitle:'言文字訂位'},
    en:{cafe:'at cafe',bar:'3AM',closedDay:'No bookable slots on this day. Please pick another date.',jumped:'No slots left today. We moved you to the next available date.',noneAll:'No slots in the next 7 days. Pick a later date from the calendar, or call us.',wd:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],today:'Today',tomorrow:'Tmrw',pick:'Please choose a time slot.',sending:'Sending…',fail:'Something went wrong. Please try again.',id:'Booking no.: ',time:'Time: ',guests:'Guests: ',purpose:'Occasion: ',unit:'',hold:'Table held until: ',mail:'Confirmation sent to: ',po:' (',pc:')',
      p:{coffee:'Coffee & brunch',work:'Work & study',meal:'Dinner & groups',drinks:'Drinks & late bites',celebrate:'Celebration',any:'Anything'},
      parts:{morning:'Morning',noon:'Lunch',afternoon:'Afternoon',evening:'Dinner',night:'Evening',late:'Late night'},
      lateOf:function(d){return ' (early hours of '+d+')';},
      cafeRule:'at cafe: weekdays, one drink per person / Sat–Sun, NT$300 per person. No time limit on weekdays; on weekends, dine-in is limited to 2 hours when the café is full.',wkDay:'Weekday',wkEnd:'Weekend',
      ads:'I agree to share a successful-booking advertising measurement event with OpenAI to measure ChatGPT ad performance. The event contains its type, the brand and fixed booking page, a deduplication ID, success time, and the unmodified ad click reference (oppref) — never my name, phone, email, booking details, or booking number. Optional; booking is not affected.',
      barRule:function(per,d){return '3AM: '+d+' minimum spend NT$'+per+' per person, plus 10% service charge.';},
      submitWith:function(s){return 'Book · '+s;},guestsN:function(n){return n+(n===1?' guest':' guests');},ics:'Add to calendar',icsTitle:'Table at emoji'},
    ja:{cafe:'在咖啡 at cafe',bar:'三點水 3AM',closedDay:'この日はご予約枠がありません。別の日をお選びください。',jumped:'本日は予約枠がないため、直近の予約可能日に切り替えました。',noneAll:'今後7日間は予約枠がありません。カレンダーで先の日付を選ぶか、お電話ください。',wd:['日','月','火','水','木','金','土'],today:'今日',tomorrow:'明日',pick:'時間枠を選んでください。',sending:'送信中…',fail:'送信に失敗しました。しばらくしてからもう一度お試しください。',id:'予約番号：',time:'日時：',guests:'人数：',purpose:'ご利用目的：',unit:' 名',hold:'お席の確保：',mail:'確認メール：',po:'（',pc:'）',
      p:{coffee:'コーヒー・ブランチ',work:'作業・読書',meal:'ディナー・会食',drinks:'一杯・夜食',celebrate:'お祝い・記念日',any:'指定なし'},
      parts:{morning:'朝',noon:'昼',afternoon:'午後',evening:'ディナー',night:'夜',late:'深夜'},
      lateOf:function(d){return '（'+d+' 未明）';},
      cafeRule:'在咖啡：平日はお一人様1ドリンク／土日はお一人様 NT$300。平日は時間制限なし。土日は満席時、2時間制です。',wkDay:'平日',wkEnd:'週末',
      ads:'ChatGPT 広告の効果測定のため、予約成立時の広告計測イベントを OpenAI に送ることに同意します。イベントには種類、ブランドと固定の予約ページ、重複排除 ID、成立時刻、改変しない広告クリック参照（oppref）が含まれ、氏名、電話、メール、予約内容、予約番号は含まれません。任意であり、同意しなくても予約できます。',
      barRule:function(per,d){return '三點水：'+d+'の最低利用額はお一人様 NT$'+per+'、別途サービス料10%。';},
      submitWith:function(s){return '予約する・'+s;},guestsN:function(n){return n+' 名';},ics:'カレンダーに追加',icsTitle:'言文字 ご予約'},
    ko:{cafe:'在咖啡 at cafe',bar:'三點水 3AM',closedDay:'이 날짜에는 예약 가능한 시간이 없습니다. 다른 날짜를 선택해 주세요.',jumped:'오늘 예약 가능한 시간이 없어 가장 가까운 날짜로 변경했습니다.',noneAll:'앞으로 7일 동안 예약 가능한 시간이 없습니다. 달력에서 이후 날짜를 선택하거나 전화해 주세요.',wd:['일','월','화','수','목','금','토'],today:'오늘',tomorrow:'내일',pick:'시간을 선택해 주세요.',sending:'전송 중…',fail:'전송하지 못했습니다. 잠시 후 다시 시도해 주세요.',id:'예약 번호: ',time:'시간: ',guests:'인원: ',purpose:'방문 목적: ',unit:'명',hold:'좌석 보관 시간: ',mail:'확인 메일: ',po:' (',pc:')',
      p:{coffee:'커피・브런치',work:'작업・공부',meal:'저녁・모임',drinks:'술・야식',celebrate:'생일・기념일',any:'상관없음'},
      parts:{morning:'오전',noon:'점심',afternoon:'오후',evening:'저녁 식사',night:'저녁',late:'심야'},
      lateOf:function(d){return ' ('+d+' 새벽)';},
      cafeRule:'在咖啡: 평일 1인 1음료 / 토・일요일 1인 NT$300. 평일에는 시간 제한이 없으며, 주말 만석 시 이용 시간은 2시간입니다.',wkDay:'평일',wkEnd:'주말',
      ads:'ChatGPT 광고 효과 측정을 위해 예약 성공 광고 측정 정보를 OpenAI에 제공하는 데 동의합니다. 이벤트에는 유형, 브랜드와 고정 예약 페이지, 중복 제거 ID, 성공 시각 및 변경하지 않은 광고 클릭 참조(oppref)가 포함됩니다. 이름, 전화번호, 이메일, 예약 내용과 예약 번호는 포함되지 않습니다. 선택 사항이며 동의하지 않아도 예약할 수 있습니다.',
      barRule:function(per,d){return '三點水: '+d+' 1인 최소 주문 금액 NT$'+per+', 서비스 요금 10% 별도.';},
      submitWith:function(s){return '예약 확인・'+s;},guestsN:function(n){return n+'명';},ics:'캘린더에 추가',icsTitle:'言文字 예약'}
  };
  var T=DICT[LANG]||DICT.zh;
  /* 只有廣告落地頁暫存有效 oppref 時才顯示自願同意；未勾選不會送出任何 OpenAI 欄位。 */
  var openAiAds=window.OpenAIAdsConsent,openAiOppref=openAiAds&&openAiAds.readOppref&&openAiAds.readOppref(),openAiConsent;
  function addOpenAiConsent(){
    if(!openAiOppref)return;
    var label=document.createElement('label'),input=document.createElement('input'),text=document.createElement('span');
    label.className='field ad-measurement-consent';input.type='checkbox';input.name='openai_ads_consent';text.textContent=T.ads;
    label.appendChild(input);label.appendChild(text);form.querySelector('.grid').appendChild(label);openAiConsent=input;
    input.addEventListener('change',function(){if(!input.checked&&openAiAds&&openAiAds.clear)openAiAds.clear();});
  }
  addOpenAiConsent();

  /* 線稿 icon（24 格、currentColor、1.6 線寬）：只輔助辨識，文字一律保留；aria-hidden。用 DOMParser 組 */
  var ICONS={
    compass:'<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    calendar:'<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    people:'<circle cx="9" cy="8" r="3"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2A4.5 4.5 0 0 1 21 18.5"/>',
    coffee:'<path d="M4 10h12v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3.5c-.8 1 .8 2 0 3M12 3.5c-.8 1 .8 2 0 3M3 21h15"/>',
    work:'<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20M9 9.5h6M9 12h4"/>',
    meal:'<path d="M7 3v5a2 2 0 0 0 4 0V3M9 3v18M17 21V3c-2 1.5-3 4-3 7v3h3"/>',
    drinks:'<path d="M7 3h10l-1 6a4 4 0 0 1-8 0z"/><path d="M7.6 6.5h8.8M12 13v7M8.5 21h7"/>',
    celebrate:'<path d="M4 21h16M5 21v-6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6"/><path d="M5 16.5c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0M12 13v-3"/><path d="M12 7.5c-.9-.8-.9-2 0-3.5.9 1.5.9 2.7 0 3.5z"/>',
    any:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
    morning:'<path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 6v3M5.6 10.6l1.6 1.6M18.4 10.6l-1.6 1.6M7 21h10"/>',
    noon:'<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    afternoon:'<path d="M8.5 8.5a3.5 3.5 0 0 1 6.4-1M9 3v1.5M4 8.5h1.5M5.5 5l1 1"/><path d="M7 19h10a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 8 13.5 3 3 0 0 0 7 19z"/>',
    evening:'<path d="M3 15h18M6 19h12M8 15a4 4 0 0 1 8 0M12 4v4M9.5 6.5L12 9l2.5-2.5"/>',
    night:'<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    late:'<path d="M16 15.5A6.5 6.5 0 1 1 8.5 6a5.2 5.2 0 0 0 7.5 9.5z"/><path d="M18 3l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>',
    check:'<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8 5.7-5.8"/>',
    pin:'<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    phone:'<path d="M5 4h3.5l1.5 4-2 1.3a10 10 0 0 0 5.7 5.7L15 13l4 1.5V18a2 2 0 0 1-2 2A14 14 0 0 1 3 6a2 2 0 0 1 2-2z"/>'
  };
  // 頁首插圖：白天的咖啡、工作的筆電、晚上的酒杯，太陽到月亮一條虛線——一張桌子從早用到晚
  var HERO='<path d="M10 78h200M40 78v14M180 78v14"/><path d="M30 58h24v8a10 10 0 0 1-10 10h-4a10 10 0 0 1-10-10z"/><path d="M54 61h3a4 4 0 0 1 0 8h-3M38 46c-2 3 2 5 0 8M46 46c-2 3 2 5 0 8"/><path d="M92 50h36a2 2 0 0 1 2 2v22H90V52a2 2 0 0 1 2-2zM84 74h52l-3 4H87zM100 58h20M100 64h13"/><path d="M164 46h22l-2 12a9 9 0 0 1-18 0zM165.5 52h19M175 67v10M168 78h14"/><circle cx="30" cy="18" r="6"/><path d="M30 6v3M30 27v3M18 18h3M39 18h3M21.5 9.5l2 2M36.5 24.5l2 2M21.5 26.5l2-2M36.5 11.5l2-2"/><path d="M196 25a9 9 0 1 1-8-15 7 7 0 0 0 8 15z"/><path d="M44 16Q110 -6 176 16" stroke-dasharray="2 6"/>';
  function svg(body,cls,vb){
    var d=new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+(vb||'0 0 24 24')+'">'+body+'</svg>','image/svg+xml');
    var n=document.importNode(d.documentElement,true);
    n.setAttribute('class',cls||'ico');n.setAttribute('aria-hidden','true');n.setAttribute('focusable','false');
    return n;
  }
  function ico(name){return svg(ICONS[name]||'');}
  function prependIco(node,name){if(node&&!node.querySelector('.ico'))node.insertBefore(ico(name),node.firstChild);}

  // 目的 → 店別（''＝兩店都可）。key 送到伺服器，伺服器把中文標籤寫進備註給店內看（lib/reservations.js PURPOSES）
  var PURPOSES=[{k:'coffee',v:'CAFE'},{k:'work',v:'',noLate:true},{k:'meal',v:'BAR'},{k:'drinks',v:'BAR'},{k:'celebrate',v:''},{k:'any',v:''}];

  // 時段：每 30 分鐘一格，依時間帶分組。在咖啡 09:00–17:00（12/9 起）；三點水 18:00–03:00（00:00–02:30＝所選營業日的隔天凌晨）
  function pad(n){return (n<10?'0':'')+n;}
  function slots(startMin,endMin){var out=[];for(var m=startMin;m<endMin;m+=30)out.push(pad(Math.floor(m/60))+':'+pad(m%60));return out;}
  var PARTS=[
    {k:'morning',v:'CAFE',times:slots(9*60,11*60)},   // 12/9 在咖啡 09:00 開門
    {k:'noon',v:'CAFE',times:slots(11*60,14*60)},
    {k:'afternoon',v:'CAFE',times:slots(14*60,17*60)},
    {k:'evening',v:'BAR',times:slots(18*60,21*60)},
    {k:'night',v:'BAR',times:slots(21*60,24*60)},
    {k:'late',v:'BAR',times:slots(0,3*60)}
  ];
  var VENUE_NAME={CAFE:T.cafe,BAR:T.bar};

  // 以台北時間判斷「今天」與「現在」，避免手機時區不同。凌晨 03:00 前仍算前一個營業日
  function taipeiNow(){var p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date()),o={};p.forEach(function(x){o[x.type]=x.value;});return {date:o.year+'-'+o.month+'-'+o.day,minutes:Number(o.hour==='24'?0:o.hour)*60+Number(o.minute)};}
  function addDays(iso,n){var t=new Date(iso+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);}
  var cal=taipeiNow();
  // 在咖啡鎖定頁的「今天」必須是台北曆日；跨午夜營業日僅保留給未鎖定的共用訂位頁與三點水凌晨時段。
  var now=(form.getAttribute('data-venue')==='CAFE'||cal.minutes>=180)?cal:{date:addDays(cal.date,-1),minutes:cal.minutes+1440};
  function dow(iso){return new Date(iso+'T12:00:00Z').getUTCDay();}
  function md(iso){var t=new Date(iso+'T12:00:00Z');return (t.getUTCMonth()+1)+'/'+t.getUTCDate();}
  function dayLabel(iso){return md(iso)+(LANG==='en'?' ('+T.wd[dow(iso)]+')':'（'+T.wd[dow(iso)]+'）');}
  function mins(t){return Number(t.slice(0,2))*60+Number(t.slice(3));}
  function absMins(t){var m=mins(t);return m<180?m+1440:m;}   // 凌晨時段排在營業日最後
  function isLate(t){return mins(t)<180;}

  var params=new URLSearchParams(location.search);
  var P='',V='';     // 目的 key、店別篩選（''｜CAFE｜BAR）
  // 子品牌站預約頁（atcafe／3am.emoji.tw/book，KK 12/8）：表單帶 data-venue 鎖定店別，只列該店的目的與時段
  var LOCK=/^(CAFE|BAR)$/.test(form.getAttribute('data-venue')||'')?form.getAttribute('data-venue'):'';
  if(LOCK)PURPOSES=PURPOSES.filter(function(x){return !x.v||x.v===LOCK;});
  (function(){
    var pp=params.get('purpose'),vv=String(params.get('venue')||'').toLowerCase();
    PURPOSES.forEach(function(x){if(x.k===pp){P=x.k;V=x.v;}});
    if(!P&&(vv==='cafe'||vv==='atcafe'))V='CAFE';
    if(!P&&(vv==='bar'||vv==='3am'))V='BAR';
    if(LOCK)V=LOCK;
  })();
  date.min=now.date;
  date.max=addDays(now.date,119);
  var qd=params.get('date');
  date.value=qd&&/^\d{4}-\d{2}-\d{2}$/.test(qd)&&qd>=now.date?qd:now.date;

  // 店家「不可訂位設定」：date（營業日）→ 開放時段；undefined＝還沒抓、null＝抓不到（當全開，送出時伺服器把關）
  var OPEN={};
  function fetchSlots(d){
    if(OPEN[d]!==undefined)return Promise.resolve(OPEN[d]);
    return fetch('/api/reservations/slots?date='+encodeURIComponent(d),{cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).then(function(j){var s=j&&Array.isArray(j.slots)?j.slots:null;OPEN[d]=s;return s;}).catch(function(){OPEN[d]=null;return null;});
  }
  function partsFor(d){
    var open=OPEN[d],isToday=d===now.date;
    return PARTS.filter(function(g){return (!V||g.v===V)&&!(g.k==='late'&&P==='work');}).map(function(g){
      return {k:g.k,v:g.v,times:g.times.filter(function(t){
        if(Array.isArray(open)&&open.indexOf(t)<0)return false;
        if(isToday&&absMins(t)<=now.minutes+30)return false;   // 今天已過（含 30 分鐘準備）的不列
        return true;
      })};
    }).filter(function(g){return g.times.length;});
  }
  function hasSlots(d){return partsFor(d).length>0;}

  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function chip(name,value,text,checked,disabled,sub){
    var label=el('label','chip');
    var input=el('input');input.type='radio';input.name=name;input.value=value;input.checked=!!checked;
    if(disabled)input.disabled=true;
    var span=el('span',null,text);
    if(sub)span.appendChild(el('small',null,sub));
    label.appendChild(input);label.appendChild(span);return label;
  }

  function renderPurposes(){
    purposeHost.textContent='';
    PURPOSES.forEach(function(x){var c=chip('purpose',x.k,T.p[x.k],P===x.k,false);prependIco(c.querySelector('span'),x.k);purposeHost.appendChild(c);});
  }
  function renderVenueInfo(){
    venueInfo.textContent='';
    // 此區只說明消費方式；可訂的日期與時段由訂位選項本身呈現。
    var lines=[];
    if(V!=='BAR')lines.push(T.cafeRule);
    // 三點水低消依所選營業日的星期，週五、週六較高（數字取自 MenuLib，與 POS 同一份）
    var ML=window.MenuLib;
    if(V!=='CAFE'&&ML&&ML.MIN_SPEND){var w=dow(date.value),wk=w===5||w===6;lines.push(T.barRule(wk?ML.MIN_SPEND.weekend:ML.MIN_SPEND.weekday,wk?T.wkEnd:T.wkDay));}
    lines.forEach(function(s,i){if(i)venueInfo.appendChild(document.createElement('br'));venueInfo.appendChild(document.createTextNode(s));});
  }
  function renderDates(){
    dateHost.textContent='';
    for(var i=0;i<DAYS_AHEAD;i++){
      var d=addDays(now.date,i);
      var head=i===0?T.today:i===1?T.tomorrow:(LANG==='zh'?'週'+T.wd[dow(d)]:T.wd[dow(d)]);
      dateHost.appendChild(chip('date_pick',d,head,date.value===d,OPEN[d]!==undefined&&!hasSlots(d),md(d)));
    }
  }
  function renderSlots(){
    var keep=(form.querySelector('input[name="time"]:checked')||{}).value;
    slotHost.textContent='';
    var any=false;
    partsFor(date.value).forEach(function(g){
      var sec=el('div','slot-group');
      var h=el('h3',null,T.parts[g.k]+(g.k==='late'?T.lateOf(md(addDays(date.value,1))):''));
      if(!V)h.appendChild(el('small',null,VENUE_NAME[g.v]));
      prependIco(h,g.k);
      sec.appendChild(h);
      var grid=el('div','chips');
      g.times.forEach(function(t){
        var c=chip('time',t,t,keep===t,false),input=c.querySelector('input');
        input.required=true;input.dataset.label=VENUE_NAME[g.v];input.dataset.venue=g.v;
        grid.appendChild(c);any=true;
      });
      sec.appendChild(grid);slotHost.appendChild(sec);
    });
    if(!any)slotHost.appendChild(el('p','hint',T.closedDay));
    updateSubmit();
    return any;
  }
  function updateSubmit(){
    var t=form.querySelector('input[name="time"]:checked'),n=Number((form.querySelector('input[name="party_size"]:checked')||{}).value||0);
    var base=submit.dataset.base||(submit.dataset.base=submit.textContent);
    submit.textContent=t?T.submitWith(dayLabel(isLate(t.value)?addDays(date.value,1):date.value)+' '+t.value+(n?' · '+T.guestsN(n):'')):base;
  }
  function note(text){if(text)slotHost.insertBefore(el('p','hint',text),slotHost.firstChild);}
  // 選的日期在目前目的下沒位子：只有「今天」會自動跳到最近可訂日（避免客人以為整個系統壞了）
  function autoJump(){
    if(hasSlots(date.value)||date.value!==now.date)return '';
    for(var i=1;i<DAYS_AHEAD;i++){var d=addDays(now.date,i);if(hasSlots(d)){date.value=d;return T.jumped;}}
    return T.noneAll;
  }
  function refresh(jump){renderVenueInfo();var n=jump?autoJump():'';renderVenueInfo();renderDates();renderSlots();note(n);}

  purposeHost.addEventListener('change',function(e){
    var x=PURPOSES.filter(function(p){return p.k===e.target.value;})[0];if(!x)return;
    P=x.k;V=LOCK||x.v;refresh(true);
  });
  dateHost.addEventListener('change',function(e){if(e.target.name==='date_pick'){date.value=e.target.value;refresh(false);}});
  date.addEventListener('change',function(){if(!date.value)return;refresh(false);fetchSlots(date.value).then(function(){refresh(false);});});
  slotHost.addEventListener('change',updateSubmit);
  form.addEventListener('change',function(e){if(e.target.name==='party_size')updateSubmit();});

  [['purposeChips','compass'],['dateChips','calendar'],['slotGroups','clock'],['partyChips','people']].forEach(function(x){var host=document.getElementById(x[0])||(x[0]==='partyChips'&&form.querySelector('.chips--party'));if(host)prependIco(host.closest('.field').querySelector('.legend'),x[1]);});
  var heroWrap=document.querySelector('.reserve-hero .wrap');
  if(heroWrap&&!heroWrap.querySelector('.hero-art'))heroWrap.appendChild(svg(HERO,'hero-art','0 0 220 96'));
  renderPurposes();refresh(false);
  // 先抓 7 天的開放時段，日期列才知道哪天能訂
  var ds=[];for(var i=0;i<DAYS_AHEAD;i++)ds.push(addDays(now.date,i));
  if(ds.indexOf(date.value)<0)ds.push(date.value);
  Promise.all(ds.map(fetchSlots)).then(function(){refresh(true);});

  function msg(text,kind){status.textContent=text;status.className='status '+kind;}
  function val(name){return String(form.elements[name]&&form.elements[name].value||'').trim();}
  function holdUntil(t){var m=(mins(t)+HOLD_MINUTES)%1440;return pad(Math.floor(m/60))+':'+pad(m%60);}
  function addLine(label,value){
    var line=el('div'),b=el('strong',null,label);
    line.appendChild(b);line.appendChild(document.createTextNode(String(value||'')));
    summary.appendChild(line);
  }
  // 行事曆檔（.ics）：台北時間換成 UTC，預留 90 分鐘
  function icsLink(calDate,time,venue,party,requestId){
    var start=new Date(calDate+'T'+time+':00+08:00'),end=new Date(start.getTime()+90*60000);
    var f=function(x){return x.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');};
    var ics=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//emoji.tw//reserve//'+LANG,'BEGIN:VEVENT','UID:'+(requestId||Date.now())+'@emoji.tw','DTSTAMP:'+f(new Date()),'DTSTART:'+f(start),'DTEND:'+f(end),'SUMMARY:'+T.icsTitle+' '+venue+' · '+T.guestsN(party),'LOCATION:No. 11, Sec. 1, Chongqing S. Rd., Zhongzheng Dist., Taipei','DESCRIPTION:'+T.id+(requestId||''),'END:VEVENT','END:VCALENDAR'].join('\r\n');
    var a=el('a','btn btn-ghost',T.ics);prependIco(a,'calendar');
    a.href=URL.createObjectURL(new Blob([ics],{type:'text/calendar'}));
    a.download='emoji-reservation.ics';
    return a;
  }
  form.addEventListener('submit',async function(e){
    e.preventDefault();
    var picked=form.querySelector('input[name="time"]:checked');
    if(!picked){msg(T.pick,'err');slotHost.scrollIntoView({behavior:'smooth',block:'center'});return;}
    if(!form.reportValidity())return;
    var bizDate=val('date'),calDate=isLate(picked.value)?addDays(bizDate,1):bizDate;
    var data={lang:LANG,purpose:P&&P!=='any'?P:'',date:calDate,time:picked.value,party_size:Number(val('party_size')),name:val('name'),phone:val('phone'),email:val('email'),note:val('note'),source:params.get('utm_source')||document.referrer||'direct',event_id:window.EmojiTrack?EmojiTrack.id('resv'):'resv-'+Date.now().toString(36)+Math.random().toString(36).slice(2,10)};
    var currentOppref=openAiAds&&openAiAds.readOppref&&openAiAds.readOppref();
    if(openAiConsent&&openAiConsent.checked&&currentOppref&&currentOppref===openAiOppref){data.openai_ads_consent=true;data.openai_ads_oppref=currentOppref;}else if(openAiAds&&openAiAds.clear)openAiAds.clear();
    submit.disabled=true;msg(T.sending,'ok');
    try{
      var res=await fetch('/api/reservations',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
      var body=await res.json().catch(function(){return {};});
      if(!res.ok)throw new Error(body.error||T.fail);
      if(openAiAds&&openAiAds.clear)openAiAds.clear();
      /* Meta Pixel；伺服器端 CAPI 用同一個 event_id 去重 */
      var brand=(picked.dataset.venue||'')||(LOCK||'');
      if(window.EmojiTrack)EmojiTrack.schedule({num_guests:data.party_size,brand:brand},data.event_id);
      else if(window.fbq)try{fbq('track','Schedule',{num_guests:data.party_size},{eventID:data.event_id});}catch(_){}
      form.style.display='none';done.style.display='block';
      summary.textContent='';
      addLine(T.id,body.request_id||'');
      addLine(T.time,dayLabel(calDate)+' '+data.time+T.po+picked.dataset.label+T.pc);
      addLine(T.guests,T.guestsN(data.party_size));
      if(data.purpose)addLine(T.purpose,T.p[data.purpose]);
      addLine(T.hold,body.hold_until||holdUntil(data.time));
      addLine(T.mail,data.email);
      prependIco(done.querySelector('h2'),'check');
      var acts=done.querySelector('.actions');
      if(acts)[].forEach.call(acts.querySelectorAll('a'),function(x){prependIco(x,/^tel:/.test(x.getAttribute('href')||'')?'phone':'pin');});
      if(acts)acts.appendChild(icsLink(calDate,data.time,picked.dataset.label,data.party_size,body.request_id));
      if(body.line_url){
        var L={zh:'用 LINE 收通知（前一天提醒、可直接取消）',en:'Get reminders on LINE (cancel in one tap)',ja:'LINEでリマインドを受け取る',ko:'LINE으로 알림 받기 (전날 알림 및 예약 취소)'}[LANG]||'';
        var a=el('a','btn btn-primary',L);a.href=body.line_url;a.style.marginTop='12px';a.style.display='inline-block';
        summary.appendChild(a);
      }
      window.scrollTo({top:0,behavior:'smooth'});
    }catch(error){msg(error.message||T.fail,'err');submit.disabled=false;}
  });
})();
