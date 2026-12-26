/* 會員 App 活動報名頁（app.emoji.tw/e/<slug>）——規格 v2 §4.1：報名一律在 App，官網只展示。
   由 m.html 以 <script src="/m-event.js"> 載入，m.html 在 login() 之前分流到 MEvent.mount()，未登入也能瀏覽與以訪客身分報名。
   所有來自 API 的字串都經 esc() 再放進樣板；純函式另外掛在 MEvent 上方便 node 單元測試。 */
(function(root){
'use strict';
const L={
 zh:{loading:'載入中…',notFound:'找不到這個活動。',loadFail:'目前無法載入活動，請稍後再試。',back:'‹ 返回',site:'在官網看完整介紹 ↗',host:'主辦',partner:'合作夥伴',when:'時間',where:'地點',tba:'時間待定',placeTba:'地點待定',free:'免費',
  ticket:'選擇票種',onSale:d=>d+' 開賣',ended:'已截止',until:d=>'售至 '+d,approval:'需審核',unlock:'有隱藏票解鎖碼？',unlockLabel:'隱藏票解鎖碼',unlockBtn:'解鎖票種',unlocked:'已更新可選票種',flex:'自訂金額（自由定價票）',flexHint:'留白使用建議票價',
  details:'報名資料',name:'姓名',first:'名',last:'姓',email:'Email',guestHint:'送出後會用這個 Email 建立言文字會員帳號（免密碼），之後用此 Email 登入 App 就能看票券。',as:n=>'以 '+n+' 報名',qty:'票數',qtyHint:'所有票券先使用購買者資料，報名後可逐張轉票。',
  about:'報名問題',select:'請選擇',agree:'我同意上述條款',terms:'查看條款',sign:'輸入簽名',coupon:'優惠碼（選填）',couponHint:'有優惠碼請輸入後按「套用」，下方會顯示折扣後金額。',apply:'套用',applyBusy:'確認中…',applied:(c,d)=>'已套用 '+c+'，折抵 NT$'+d.toLocaleString('en-US'),couponPickTicket:'請先選擇票種再套用優惠碼。',couponNone:'這個優惠碼目前沒有折抵金額。',orig:'原價',discount:'優惠折抵',
  venue:'＋場地茶飲費 NT$150／張（附茶飲一杯）',total:'合計',req:'標示 * 的為必填。',
  legal:'報名即表示同意',lgTerms:'服務條款',lgRefund:'退費政策',lgPrivacy:'隱私權政策',register:'立即報名',pay:'前往付款',request:'申請報名',waitlist:'加入候補',resume:'繼續付款',busy:'處理中…',
  wallet:'此活動需要錢包驗證，請在官網活動頁報名',walletBtn:'前往官網報名 ↗',external:'前往報名 ↗',externalNote:'此活動由主辦方在外部網站售票',private:'包場活動，不開放報名',
  closed:'目前不開放報名',over:'活動已結束，感謝參與',notOpen:'尚未開賣',preview:'預告・報名尚未開放',full:'名額已滿',cancelled:'活動已取消',
  done:'報名完成',doneSub:'確認信與票券資訊會寄到你的 Email。',paidCheck:'付款確認中，稍後會寄出確認信。',canceledPay:'已取消付款',canceledSub:'名額會保留到結帳連結到期，可重新報名。',retry:'重新報名',
  pending_approval:'報名已送出，等待主辦人審核',waitlisted:'已加入候補；取得名額前尚未報名成功',declined:'主辦人未核准此次報名',approved:'已核准，請在 24 小時內付款完成報名',pending_payment:'等待付款',refund_pending:'退款處理中，票券暫停使用',capture_pending:'信用卡請款處理中，完成後才會核發票券',refunded:'已退款，原票券已失效',
  guestLogin:'用這個 Email 登入 App 查看票券',addMore:'加購票券',addHint:'新票先用你的姓名，之後可個別轉給同行者；需審核票種與優惠碼不適用。',addGo:'確認加購',addDone:'已加購',mine:'我的報名',show:'出示票券',cancel:'取消報名',refund:'退票',
  cancelConfirm:'確定取消報名？',refundConfirm:'確定退票？依退票規則，票價扣 10% 手續費後退回；場地茶飲費依規則處理。活動開始前 8 日內不可自助退票。',refundDone:(r,f)=>'已申請退票：退回 NT$'+r+'（手續費 NT$'+f+'）',cancelDone:'已取消報名',
  inviteBad:'這個邀請連結無效、已過期或已回覆。',invitedFor:'這封邀請是給',checked:'已完成簽到',backEvent:'回活動頁',home:'回 App 首頁',
  going:'報名',goingN:n=>n+' 人已報名',seats:(n,left)=>(n>0?n+' 人已報名 · ':'')+'剩 '+left+' 席',openMap:'開啟地圖 ↗',addCal:'加入行事曆',shareLine:'LINE 分享',copyLink:'複製連結',copied:'已複製活動連結',showMore:'展開完整介紹',siteName:'言文字'},
 en:{loading:'Loading…',notFound:'Event not found.',loadFail:'Events are temporarily unavailable.',back:'‹ Back',site:'Full details on the website ↗',host:'Hosted by',partner:'Partner',when:'When',where:'Where',tba:'Time TBA',placeTba:'Location TBA',free:'Free',
  ticket:'Ticket type',onSale:d=>'On sale '+d,ended:'Sales ended',until:d=>'Until '+d,approval:'Approval required',unlock:'Have a hidden ticket code?',unlockLabel:'Hidden ticket code',unlockBtn:'Unlock tickets',unlocked:'Available tickets updated',flex:'Your amount (flexible price)',flexHint:'Blank uses suggested price',
  details:'Your details',name:'Name',first:'First name',last:'Last name',email:'Email',guestHint:'We will create a free member account with this email (no password). Sign in to the App with it to view your ticket.',as:n=>'Registering as '+n,qty:'Number of tickets',qtyHint:'All tickets use the buyer’s details first and can be transferred after registration.',
  about:'Questions',select:'Select…',agree:'I agree to these terms',terms:'Review terms',sign:'Type your signature',coupon:'Promo code (optional)',couponHint:'Enter your code and tap Apply to see the discounted total below.',apply:'Apply',applyBusy:'Checking…',applied:(c,d)=>c+' applied: NT$'+d.toLocaleString('en-US')+' off',couponPickTicket:'Choose a ticket before applying a code.',couponNone:'This code gives no discount on this order.',orig:'Original',discount:'Discount',
  venue:'+ Venue & tea fee NT$150 per ticket (one drink included)',total:'Total',req:'Fields marked * are required.',
  legal:'By registering you agree to the',lgTerms:'Terms',lgRefund:'Refund Policy',lgPrivacy:'Privacy Policy',register:'Register',pay:'Continue to payment',request:'Request to join',waitlist:'Join waitlist',resume:'Resume payment',busy:'Processing…',
  wallet:'This event requires wallet verification. Please register on the website.',walletBtn:'Register on the website ↗',external:'Register ↗',externalNote:'Tickets are sold on an external website',private:'Buyout event — registration is not open',
  closed:'Registration is closed',over:'This event has ended. Thanks for joining!',notOpen:'Tickets are not on sale yet',preview:'Preview · Registration coming soon',full:'Sold out',cancelled:'Event cancelled',
  done:'Registration complete',doneSub:'Confirmation and ticket details will be emailed to you.',paidCheck:'Confirming payment. A confirmation email will follow.',canceledPay:'Payment canceled',canceledSub:'Your spot is held until checkout expires. You can register again.',retry:'Register again',
  pending_approval:'Request submitted. Awaiting host approval.',waitlisted:'You are on the waitlist. Your place is not confirmed yet.',declined:'The host declined this registration.',approved:'Approved. Pay within 24 hours to confirm.',pending_payment:'Payment pending',refund_pending:'Refund processing. Your ticket is inactive.',capture_pending:'Card capture is processing.',refunded:'Refunded. Your original ticket is no longer valid.',
  guestLogin:'Sign in to the App with this email to view your ticket',addMore:'Get more tickets',addHint:'New tickets use your name and can be transferred later. Approval-only tickets and coupons are not available.',addGo:'Continue',addDone:'Tickets added',mine:'Your registration',show:'Show ticket',cancel:'Cancel registration',refund:'Request refund',
  cancelConfirm:'Cancel your registration?',refundConfirm:'Request a refund? Per policy, the ticket price is refunded minus a 10% fee; the venue fee follows the policy. Self-service refunds close 8 days before the event.',refundDone:(r,f)=>'Refund requested: NT$'+r+' (fee NT$'+f+')',cancelDone:'Registration cancelled',
  inviteBad:'This invitation link is invalid, expired, or already answered.',invitedFor:'This invitation is for',checked:'Checked in',backEvent:'Back to event',home:'App home',
  going:'Going',goingN:n=>n+' registered',seats:(n,left)=>(n>0?n+' registered · ':'')+left+' seats left',openMap:'Open map ↗',addCal:'Add to calendar',shareLine:'Share on LINE',copyLink:'Copy link',copied:'Event link copied',showMore:'Read the full description',siteName:'emoji'},
 ja:{loading:'読み込み中…',notFound:'イベントが見つかりません。',loadFail:'現在イベントを読み込めません。',back:'‹ 戻る',site:'公式サイトで詳細を見る ↗',host:'主催',partner:'パートナー',when:'日時',where:'場所',tba:'日時未定',placeTba:'場所未定',free:'無料',
  ticket:'チケット種類',onSale:d=>d+' 販売開始',ended:'販売終了',until:d=>d+' まで',approval:'承認制',unlock:'非公開チケットコードをお持ちですか？',unlockLabel:'非公開チケットコード',unlockBtn:'チケットを表示',unlocked:'選択可能なチケットを更新しました',flex:'希望金額（自由料金）',flexHint:'空欄は推奨料金',
  details:'申込情報',name:'氏名',first:'名',last:'姓',email:'メール',guestHint:'このメールで会員アカウント（パスワード不要）を作成します。App にログインするとチケットを確認できます。',as:n=>n+' として申し込む',qty:'チケット枚数',qtyHint:'すべてのチケットは購入者情報で発行され、申込後に個別譲渡できます。',
  about:'質問',select:'選択してください',agree:'上記の規約に同意します',terms:'規約を確認',sign:'署名を入力',coupon:'割引コード（任意）',couponHint:'コードを入力して「適用」を押すと、割引後の金額が表示されます。',apply:'適用',applyBusy:'確認中…',applied:(c,d)=>c+' を適用：NT$'+d.toLocaleString('en-US')+' 割引',couponPickTicket:'先にチケットを選んでください。',couponNone:'このコードでは割引がありません。',orig:'通常価格',discount:'割引',
  venue:'＋会場・お茶代 NT$150／枚（ドリンク付き）',total:'合計',req:'* は必須項目です。',
  legal:'申込により次に同意したものとみなします：',lgTerms:'利用規約',lgRefund:'返金ポリシー',lgPrivacy:'プライバシーポリシー',register:'申し込む',pay:'支払いへ進む',request:'参加を申請',waitlist:'キャンセル待ちに登録',resume:'支払いを続ける',busy:'処理中…',
  wallet:'このイベントはウォレット認証が必要です。公式サイトで申し込んでください。',walletBtn:'公式サイトで申し込む ↗',external:'申し込む ↗',externalNote:'外部サイトでチケットを販売しています',private:'貸切イベントのため申込できません',
  closed:'申込受付は終了しました',over:'このイベントは終了しました',notOpen:'チケット販売開始前です',preview:'予告・申込受付前',full:'満席',cancelled:'イベント中止',
  done:'申込が完了しました',doneSub:'確認とチケット情報をメールでお送りします。',paidCheck:'支払いを確認中です。確認メールをお送りします。',canceledPay:'支払いはキャンセルされました',canceledSub:'Checkout の期限まで枠を確保します。再度お申し込みいただけます。',retry:'もう一度申し込む',
  pending_approval:'申込済み・主催者の承認待ち',waitlisted:'キャンセル待ちです。参加はまだ確定していません。',declined:'今回の申込は承認されませんでした。',approved:'承認済みです。24時間以内に支払いを完了してください。',pending_payment:'支払い待ち',refund_pending:'返金処理中のため、チケットは無効です。',capture_pending:'決済処理中です。',refunded:'返金済みです。元のチケットは無効です。',
  guestLogin:'このメールで App にログインしてチケットを確認',addMore:'チケットを追加',addHint:'追加チケットは購入者名で発行され、後で個別に譲渡できます。承認制チケットとクーポンは対象外です。',addGo:'続ける',addDone:'追加しました',mine:'申込状況',show:'チケットを表示',cancel:'申込を取り消す',refund:'払い戻し',
  cancelConfirm:'申込を取り消しますか？',refundConfirm:'払い戻しを申請しますか？規定によりチケット代から手数料10%を差し引いて返金します。開催8日前以降はセルフ払い戻しできません。',refundDone:(r,f)=>'払い戻しを申請しました：NT$'+r+'（手数料 NT$'+f+'）',cancelDone:'申込を取り消しました',
  inviteBad:'この招待リンクは無効、期限切れ、または回答済みです。',invitedFor:'この招待の宛先',checked:'チェックイン済み',backEvent:'イベントに戻る',home:'App ホーム',
  going:'申込',goingN:n=>n+' 人が申込済み',seats:(n,left)=>(n>0?n+' 人が申込済み · ':'')+'残り '+left+' 席',openMap:'地図を開く ↗',addCal:'カレンダーに追加',shareLine:'LINEで共有',copyLink:'リンクをコピー',copied:'イベントのリンクをコピーしました',showMore:'詳細をすべて表示',siteName:'言文字'}
};
const VENUE_FEE_TWD=150,INVITE_KEY='tth_event_invite';
const ATTR_KEYS=['utm_source','utm_medium','utm_campaign','utm_content','utm_term','ref','gclid','fbclid','li_fat_id'];
const BLOCKED=['pending_payment','approved','pending_approval','waitlisted','declined','refund_pending','capture_pending'];
/* ---- 純函式（node 測試用） ---- */
// /e/<slug> → slug；不是活動頁回 null
function slugFromPath(pathname){const m=/^\/e\/([^/?#]+)\/?$/.exec(pathname||'');if(!m)return null;try{return decodeURIComponent(m[1]);}catch{return null;}}
const money=(n,free)=>Number(n)>0?'NT$'+Number(n).toLocaleString('en-US'):(free||'NT$0');
const taxed=(e,p)=>e?.registration_settings?.tax?.enabled?p+Math.round(p*e.registration_settings.tax.rate_bps/10000):p;
// 會員活動（審核過的公開原生報名活動）每張票加收場地茶飲費（與 lib/venue-fees.js attendeeVenueFeePerTicket 同規則）
function venueFeePerTicket(e){return e&&e.review_status!=null&&e.visibility==='public'&&(e.registration_mode||'native')==='native'?VENUE_FEE_TWD:0;}
// 需要錢包驗證或 Token 票的活動暫不在 App 報名，導回官網
function needsWallet(e){const w=e?.registration_settings?.wallet_collection||{};return !!(w.ethereum||w.solana||(e?.tickets||[]).some(t=>t.active&&t.token_gate?.enabled));}
// 票種販售狀態：closes_at 為不含，午夜截止顯示前一天
function ticketSale(t,now,locale){const day=(iso,ex)=>new Date(Date.parse(iso)-(ex?60000:0)).toLocaleDateString(locale||'zh-TW',{month:'numeric',day:'numeric',timeZone:'Asia/Taipei'});
 if(t.opens_at&&now<Date.parse(t.opens_at))return {off:true,kind:'onSale',day:day(t.opens_at)};
 if(t.closes_at&&now>=Date.parse(t.closes_at))return {off:true,kind:'ended'};
 return {off:false,kind:t.closes_at?'until':'',day:t.closes_at?day(t.closes_at,true):''};}
// 合計：票價（含稅）× 購買組數 ＋ 場地茶飲費 × 實際入場人數
function orderTotal(e,ticket,qty,flexAmount){const units=Math.max(1,Number(qty)||1),seats=units*Math.max(1,Number(ticket?.attendees_per_unit)||1),base=ticket?(ticket.flexible_price&&flexAmount!==''&&flexAmount!=null?Number(flexAmount):ticket.price_twd):0;return taxed(e,Number(base)||0)*units+venueFeePerTicket(e)*seats;}
function attributionFrom(params,referrer){let src='direct';try{src=referrer?new URL(referrer).hostname:'direct';}catch{}const g=k=>params.get(k)||'';return {source:g('utm_source')||src,campaign:g('utm_campaign'),referral:g('ref'),medium:g('utm_medium'),content:g('utm_content'),term:g('utm_term'),gclid:g('gclid'),fbclid:g('fbclid'),li_fat_id:g('li_fat_id')};}
// 主按鈕文字（付費時帶金額）
function primaryLabel(e,t,total,T){const s=e.registration_settings||{},full=e.capacity>0&&e.reg_count>=e.capacity;if(full&&s.waitlist)return T.waitlist;if(s.requires_approval||t?.requires_approval)return T.request;if(e.registration_status==='pending_payment')return T.resume+(total>0?' · '+money(total):'');return total>0?T.pay+' · '+money(total):T.register;}
// 組 POST /api/events/:id/register 的 body（欄位同官網 register()）
function buildRegisterBody(e,get,getAll,ctx){const qs=e.registration_settings?.questions||[];const v=k=>get(k)||undefined;
 return {lang:ctx.lang,quantity:Number(get('quantity')||1),attribution:ctx.attribution,invite_token:ctx.inviteToken||undefined,name:v('name'),email:v('email'),first_name:v('first_name'),last_name:v('last_name'),ticket_id:v('ticket_id'),unlock_code:v('unlock_code'),amount_twd:v('amount_twd'),coupon_code:v('coupon_code'),
  answers:Object.fromEntries(qs.map(q=>[q.id,q.type==='multiple'?getAll(q.id):q.type==='terms'&&q.terms?{accepted:!!get(q.id),reviewed:get(q.id+'__reviewed')==='1',signature:get(q.id+'__signature')||''}:['checkbox','terms'].includes(q.type)?!!get(q.id):get(q.id)||'']))};}

/* ---- 畫面 ---- */
const CSS=`.mev{padding-bottom:110px}.mev-result{text-align:center;padding-top:24px}.mev-result .btn,.mev-result .quiet{display:block;width:100%;margin-top:12px;text-align:center}.mev-result .tile{text-align:left;margin:18px 0}.mev-result .tile p{margin:4px 0;color:var(--soft)}.mev-mark{width:72px;height:72px;border-radius:50%;margin:0 auto 12px;display:grid;place-items:center;font-size:2.25rem;background:var(--alt);color:var(--ink)}.mev-mark.ok{background:var(--accent);color:var(--ink)}.mev .cover{width:100%;border-radius:16px;margin-bottom:14px;aspect-ratio:16/9;object-fit:cover;background:var(--alt)}.mev h1{font-size:1.5rem;margin:6px 0 10px}.mev .facts{color:var(--soft)}.mev .facts p{margin:4px 0}.mev .facts a{display:inline-flex;align-items:center;min-height:44px}.mev .desc{white-space:pre-wrap;color:var(--soft)}.mev .tk{display:flex;gap:12px;align-items:flex-start;min-height:56px;border:1.5px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:8px;background:var(--card)}.mev .tk input{width:22px;height:22px;margin-top:2px}.mev .tk.off{opacity:.55}.mev .tk span{flex:1}.mev .tk small{display:block;color:var(--muted)}.mev .tk:has(input:checked){border-color:var(--ink)}.mev .field textarea,.mev .field select{display:block;width:100%;margin-top:6px;min-height:52px;padding:12px 14px;border:1.5px solid var(--line);border-radius:12px;font:inherit;font-size:1rem;background:var(--card);color:var(--ink)}.mev .field textarea{min-height:110px}.mev fieldset{border:0;padding:0;margin:14px 0 0}.mev legend{color:var(--soft);padding:0}.mev .req{color:#B3261E}.mev .note{color:var(--muted);font-size:1rem}.mev .alert{border:1.5px solid #B3261E;border-radius:12px;padding:12px 14px;color:#B3261E;background:var(--card)}.mev-ferr{margin-top:8px}.mev [aria-invalid=true],.mev [aria-invalid=true]:focus{border-color:#B3261E;outline:2px solid #B3261E;outline-offset:1px}.mev .ok{border:1.5px solid var(--ink);border-radius:16px;padding:16px;background:var(--accent)}.mev .sum{display:flex;justify-content:space-between;margin-top:8px}.mev-coupon{display:flex;gap:8px;align-items:flex-end}.mev-coupon .field{flex:1;min-width:0;margin-top:0}.mev-coupon .btn{flex:0 0 auto;width:auto;min-height:52px;margin-top:6px;padding:0 20px}.mev details{margin-top:12px}.mev summary{min-height:44px;display:flex;align-items:center;cursor:pointer}.mev-bar{position:fixed;left:0;right:0;bottom:0;z-index:40;padding:10px 18px calc(10px + env(safe-area-inset-bottom));background:var(--paper);border-top:1px solid var(--line)}.mev .facts a{text-decoration:underline;text-underline-offset:3px;color:var(--ink);white-space:nowrap}.mev-share{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.mev-share .btn{flex:1 1 30%;width:auto;min-height:44px;padding:0 10px;font-size:1rem}.mev-body{position:relative;margin-top:14px}.mev-body.is-clamped{max-height:360px;overflow:hidden}.mev-body.is-clamped::after{content:"";position:absolute;left:0;right:0;bottom:0;height:96px;background:linear-gradient(rgba(251,250,246,0),var(--paper))}.mev-more{margin-top:4px;color:var(--ink)}.mev-bar .btn{max-width:480px;margin:0 auto}`;
function mount(o){
 const {app,tabs,esc,toast}=o,lang=['en','ja'].includes(o.lang)?o.lang:'zh',T=L[lang],locale=lang==='zh'?'zh-TW':lang==='ja'?'ja-JP':'en-US',slug=o.slug;
 const query=new URLSearchParams(location.search),embedded=query.get('embed')==='1',attribution=attributionFrom(query,document.referrer);
 const hash=new URLSearchParams(location.hash.slice(1));let inviteToken=hash.get('invite')||'';
 try{if(inviteToken)sessionStorage.setItem(INVITE_KEY,inviteToken);else inviteToken=sessionStorage.getItem(INVITE_KEY)||'';}catch{}
 if(hash.has('invite'))history.replaceState(null,'',location.pathname+location.search);
 if(tabs)tabs.hidden=true;
 if(!document.getElementById('mev-css')){const s=document.createElement('style');s.id='mev-css';s.textContent=CSS;document.head.append(s);}
 const tok=()=>o.token()||'';
 async function api(path,opt={}){const h={'content-type':'application/json'};if(tok())h.authorization='Bearer '+tok();const r=await fetch('/api'+path,{method:opt.method||'GET',headers:h,body:opt.body?JSON.stringify(opt.body):undefined});let d={};try{d=await r.json();}catch{}if(!r.ok){const err=new Error(d.error||T.loadFail);err.status=r.status;throw err;}return d;}
 const siteUrl=()=>(o.site||'')+(lang==='zh'?'':'/'+lang)+'/events/'+encodeURIComponent(slug);
 const shell=(inner,bar)=>{app.innerHTML=`<div class="mev"><div class="hello"><button class="btn" id="mev-back" type="button">${esc(T.back)}</button></div>${inner}</div>${bar?`<div class="mev-bar">${bar}</div>`:''}`;const b=document.getElementById('mev-back');if(b){b.hidden=embedded;b.onclick=()=>{if(history.length>1)history.back();else location.href=o.home||'/';};}bindHead();window.scrollTo(0,0);};
 // 活動頭部互動：分享（原生分享→退回複製連結）、長介紹預設收合（超過約一屏半才收）
 function bindHead(){const c=document.getElementById('mev-copy');if(c)c.onclick=async()=>{const url=siteUrl();try{if(navigator.share){await navigator.share({title:document.title,url});return;}}catch(err){if(err&&err.name==='AbortError')return;}try{await navigator.clipboard.writeText(url);toast(T.copied);}catch{prompt(T.copyLink,url);}};
  const body=document.getElementById('mev-body'),more=document.getElementById('mev-more');if(body&&more&&body.scrollHeight>420){body.classList.add('is-clamped');more.hidden=false;more.onclick=()=>{body.classList.remove('is-clamped');more.hidden=true;};}}
 let banner='',result='';
 async function load(){
  shell(`<p class="empty">${esc(T.loading)}</p>`);
  let e;try{e=(await api('/events/'+encodeURIComponent(slug)+'?lang='+lang+(attribution.referral?'&ref='+encodeURIComponent(attribution.referral):''))).event;}catch(err){return shell(`<p class="empty">${esc(err.status===404?T.notFound:err.message)}</p>`);}
  if(!e)return shell(`<p class="empty">${esc(T.notFound)}</p>`);
  // 舊網址（slug 已改）→ 換成目前網址
  if(e.slug&&e.slug!==slug)history.replaceState(null,'','/e/'+encodeURIComponent(e.slug)+location.search);
  if(inviteToken){try{const inv=await api('/events/'+e.id+'/invitation',{method:'POST',body:{token:inviteToken,action:'preview'}});if(['invited','pending_payment'].includes(inv.status)){e.viewer=inv.viewer;e.registration_status=inv.status;e.invited_via_link=inv.status==='invited';}else if(inv.status==='registered'){e.viewer=inv.viewer;e.guest_submitted=true;e.registration_status='registered';}else throw 0;}catch{e.invite_error=T.inviteBad;inviteToken='';try{sessionStorage.removeItem(INVITE_KEY);}catch{}}}
  if(e.title)document.title=e.title+' · '+T.siteName;// 分享出去要看得到活動名，不是「言文字 會員」
  if(result)return renderResult(e,result);
  render(e);
 }
 // 活動頭部：封面 → 標題 → 時間／地點（可開地圖）／主辦／報名人數與剩餘席次 → 行事曆・LINE 分享・複製連結 → 介紹（長文收合）
 function head(e){const d=e.event_details||{},cap=e.capacity>0?Number(e.capacity):0,reg=Number(e.reg_count||0),mapUrl=e.location?'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(e.location):'',icsUrl='/api/events/'+encodeURIComponent(e.slug||slug)+'/calendar.ics?lang='+lang,lineUrl='https://line.me/R/share?text='+encodeURIComponent(e.title+' '+siteUrl());
  const going=d.hide_attendance?'':cap?T.seats(reg,Math.max(0,cap-reg)):reg>0?T.goingN(reg):'';// hide_attendance：主辦不公開已報名與剩餘席次
  const facts=`<div class="facts"><p><b>${esc(T.when)}</b> ${esc([e.starts_at,e.ends_at].filter(Boolean).join(' – ')||T.tba)}</p><p><b>${esc(T.where)}</b> ${esc(e.location||T.placeTba)}${mapUrl?` <a href="${esc(mapUrl)}" target="_blank" rel="noopener">${esc(T.openMap)}</a>`:''}</p>${e.host_names?.length?`<p><b>${esc(T.host)}</b> ${e.host_names.map(esc).join(' · ')}</p>`:''}${e.partner?.name?`<p><b>${esc(T.partner)}</b> ${esc(e.partner.name)}</p>`:''}${going?`<p><b>${esc(T.going)}</b> ${esc(going)}</p>`:''}</div>`;
  const share=`<div class="mev-share">${e.starts_at?`<a class="btn" href="${esc(icsUrl)}">${esc(T.addCal)}</a>`:''}<a class="btn" href="${esc(lineUrl)}" target="_blank" rel="noopener">${esc(T.shareLine)}</a><button class="btn" id="mev-copy" type="button">${esc(T.copyLink)}</button></div>`;
  const body=e.content_html?`<div class="event-rich-content">${e.content_html}</div>`:e.description?`<p class="desc">${esc(e.description)}</p>`:'';
  return `${d.cover_url?`<img class="cover" src="${esc(d.cover_url)}" alt="">`:''}<h1>${esc(e.title)}</h1>${facts}${share}${body?`<div class="mev-body" id="mev-body">${body}</div><button class="quiet mev-more" id="mev-more" type="button" hidden>${esc(T.showMore)}</button>`:''}`;}
 function ticketCards(e,tickets){const now=Date.now(),open=tickets.filter(t=>!ticketSale(t,now,locale).off),pre=query.get('tt')||query.get('ticket_id'),pick=(open.find(t=>t.id===pre)||(open.length===1?open[0]:null))?.id;
  return tickets.map(t=>{const s=ticketSale(t,now,locale),note=s.kind==='onSale'?T.onSale(s.day):s.kind==='ended'?T.ended:s.kind==='until'?T.until(s.day):(t.description||'');return `<label class="tk${s.off?' off':''}"><input type="radio" name="ticket_id" value="${esc(t.id)}" required ${s.off?'disabled':''}${t.id===pick?' checked':''}><span><b>${esc(t.name)}${t.requires_approval?' · '+esc(T.approval):''}</b>${note?`<small>${esc(note)}</small>`:''}</span><b>${esc(money(taxed(e,t.price_twd),T.free))}</b></label>`;}).join('');}
 function questionField(q){const label=esc(q.translations?.[lang]||q.label),name=esc(q.id),req=q.required?'required':'',mark=q.required?'<span class="req" aria-hidden="true"> *</span>':'',opt=(v,i)=>esc(q.option_translations?.[lang]?.[i]||v);
  if(q.type==='long')return `<label class="field">${label}${mark}<textarea name="${name}" maxlength="10000" ${req}></textarea></label>`;
  if(q.type==='single'&&(q.options||[]).length<=4)return `<fieldset data-q="${name}"><legend>${label}${mark}</legend>${q.options.map((v,i)=>`<label class="chk"><input type="radio" name="${name}" value="${esc(v)}" ${req}> ${opt(v,i)}</label>`).join('')}</fieldset>`;
  if(q.type==='single')return `<label class="field">${label}${mark}<select name="${name}" ${req}><option value="">${esc(T.select)}</option>${q.options.map((v,i)=>`<option value="${esc(v)}">${opt(v,i)}</option>`).join('')}</select></label>`;
  if(q.type==='multiple')return `<fieldset data-multiple="${name}" data-required="${q.required?1:''}"><legend>${label}${mark}</legend>${(q.options||[]).map((v,i)=>`<label class="chk"><input type="checkbox" name="${name}" value="${esc(v)}"> ${opt(v,i)}</label>`).join('')}</fieldset>`;
  if(q.type==='terms'&&q.terms){const t=q.terms,content=t.content?.[lang]||t.content?.zh||'',locked=t.show_before_accept;return `<fieldset data-terms="${name}"><legend>${label}${mark}</legend>${t.kind==='link'?`<p><a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer" data-terms-review="${name}">${esc(T.terms)} ↗</a></p>`:`<details data-terms-review="${name}"><summary>${esc(T.terms)}</summary><div class="desc">${content /* 條款內文為伺服器端已清洗的 rich text（與官網 events.html 同一來源），故不再 esc */}</div></details>`}<input type="hidden" name="${name}__reviewed" value="${locked?'':'1'}"><label class="chk"><input type="checkbox" name="${name}" ${req} ${locked?'disabled':''}> ${esc(T.agree)}</label>${t.require_signature?`<label class="field">${esc(T.sign)}<input name="${name}__signature" maxlength="200" ${req}></label>`:''}</fieldset>`;}
  if(['checkbox','terms'].includes(q.type))return `<label class="chk"><input type="checkbox" name="${name}" ${req}> ${label}${mark}</label>`;
  const type=q.type==='phone'?'tel':q.type==='url'||q.type==='website'?'url':q.type==='email'?'email':'text';
  return `<label class="field">${label}${mark}<input name="${name}" type="${type}" maxlength="10000" ${req}></label>`;}
 function statusView(e){
  const s=e.registration_status,ok=e.registered||s==='registered';
  if(e.guest_submitted)return `<section class="sec ok" role="status"><h2>${esc(ok?T.done:T[s]||T.done)}</h2><p>${esc(T.doneSub)}</p><a class="btn solid" href="${esc(o.home||'/')}">${esc(T.guestLogin)}</a></section>`;
  if(ok){const paid=Number(e.amount_paid||0)>0,canSelf=!e.recipient_only&&!e.checked_in_at;return `<section class="sec"><h2>${esc(T.mine)}</h2>${e.checked_in_at?`<p><span class="pill on">${esc(T.checked)}</span></p>`:''}<button class="btn solid" id="mev-ticket" type="button">${esc(T.show)}</button>${canAddMore(e)?`<button class="btn" id="mev-add" type="button">${esc(T.addMore)}</button>`:''}${canSelf?`<button class="quiet" id="mev-cancel" type="button" data-paid="${paid?1:''}">${esc(paid?T.refund:T.cancel)}</button>`:''}</section>`;}
  if(['pending_approval','waitlisted','declined','refund_pending','capture_pending','refunded'].includes(s))return `<section class="sec tile" role="status"><p>${esc(T[s])}</p>${['pending_approval','waitlisted'].includes(s)&&tok()?`<button class="quiet" id="mev-cancel" type="button">${esc(T.cancel)}</button>`:''}</section>`;
  return '';}
 function render(e){
  const s=e.registration_settings||{},mode=e.registration_mode||'native',top=head(e)+(banner||'')+(e.invite_error?`<p class="alert" role="alert">${esc(e.invite_error)}</p>`:'');
  if(mode==='closed')return shell(`<h1>${esc(T.private)}</h1>`);
  if(mode==='external'){const u=(()=>{try{const x=new URL(e.registration_url);if(!x.searchParams.has('utm_source'))x.searchParams.set('utm_source','emoji');return x.href;}catch{return '';}})();return shell(top+(e.status==='已結束'?`<p class="tile" role="status">${esc(T.over)}</p>`:`<p class="note">${esc(T.externalNote)}</p>`),u&&['預告','報名中'].includes(e.status)?`<a class="btn solid" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(T.external)}</a>`:'');}
  const sv=statusView(e);if(sv)return bindStatus(e,shell((sv.includes('class="sec ok"')?top.replace(banner,''):top)+sv));
  const notice=t=>shell(top+`<p class="tile" role="status">${esc(t)}</p>`);
  if(e.status==='已取消')return notice(T.cancelled);
  if(e.status==='已結束')return notice(T.over);
  if(e.status==='預告')return notice(T.preview);
  if(e.status!=='報名中'&&e.registration_status!=='approved')return notice(T.closed);
  if(!e.has_ticket_types&&e.registration_status!=='approved')return notice(T.notOpen);// 沒有啟用中的票種＝尚未開賣
  if(e.capacity>0&&e.reg_count>=e.capacity&&!s.waitlist&&!BLOCKED.includes(e.registration_status))return notice(T.full);
  if(needsWallet(e))return shell(top+`<section class="sec tile" role="status"><p>${esc(T.wallet)}</p><a class="btn solid" href="${esc(siteUrl())}" target="_blank" rel="noopener">${esc(T.walletBtn)}</a></section>`);
  const tickets=(e.tickets||[]).filter(t=>t.active),hasTickets=!!(e.has_ticket_types||tickets.length),viewer=e.viewer||o.me||null,req='<span class="req" aria-hidden="true"> *</span>';
  const ticketBlock=hasTickets&&e.registration_status!=='approved'?`<fieldset class="sec" id="mev-tickets"><legend><h2>${esc(T.ticket)}</h2></legend><div id="mev-ticket-list">${ticketCards(e,tickets)}</div><label class="field" id="mev-flex" hidden>${esc(T.flex)}<input name="amount_twd" type="number" min="0" step="1" inputmode="numeric" placeholder="${esc(T.flexHint)}"></label><details${query.get('unlock_code')?' open':''}><summary>${esc(T.unlock)}</summary><label class="field">${esc(T.unlockLabel)}<input name="unlock_code" maxlength="64" autocomplete="off" value="${esc((query.get('unlock_code')||'').slice(0,64))}"></label><button class="btn" type="button" id="mev-unlock">${esc(T.unlockBtn)}</button></details></fieldset>`:'';
  const qtyBlock=s.group_registration!==false&&e.registration_status!=='approved'?`<label class="field">${esc(T.qty)}<input name="quantity" id="mev-qty" type="number" inputmode="numeric" min="1" max="${e.capacity>0?Math.max(1,Math.min(1000,e.capacity-e.reg_count)):1000}" value="1" required></label><p class="note">${esc(T.qtyHint)}</p>`:'';
  const idBlock=e.invited_via_link?`<p class="tile">${esc(T.invitedFor)} <b>${esc(viewer?.name)}</b> · ${esc(viewer?.email)}</p>`:tok()&&viewer?`<p class="tile">${esc(T.as(viewer.name||viewer.email||''))}</p>`:(s.split_name?`<label class="field">${esc(T.last)}${req}<input name="last_name" maxlength="60" required autocomplete="family-name"></label><label class="field">${esc(T.first)}${req}<input name="first_name" maxlength="60" required autocomplete="given-name"></label>`:`<label class="field">${esc(T.name)}${req}<input name="name" maxlength="120" required autocomplete="name"></label>`)+`<label class="field">${esc(T.email)}${req}<input name="email" type="email" maxlength="254" required autocomplete="email" inputmode="email"></label><p class="note">${esc(T.guestHint)}</p>`;
  const qs=(s.questions||[]).map(questionField).join(''),fee=venueFeePerTicket(e);
  const coupon=(query.get('coupon')||query.get('coupon_code')||'').slice(0,64);
  const paid=e.registration_status!=='approved'&&tickets.some(t=>t.price_twd>0||t.flexible_price);
  const couponBlock=paid?`<section class="sec" id="mev-coupon"><h2>${esc(T.coupon)}</h2><div class="mev-coupon"><label class="field"><input name="coupon_code" aria-label="${esc(T.coupon)}" maxlength="64" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(coupon)}"></label><button class="btn" type="button" id="mev-apply">${esc(T.apply)}</button></div><p class="note" id="mev-coupon-msg" role="status" aria-live="polite">${esc(T.couponHint)}</p></section>`:'';
  const form=`<form id="mev-form" novalidate><p class="note">${esc(T.req)}</p>${ticketBlock}<section class="sec"><h2>${esc(T.details)}</h2>${idBlock}${qtyBlock}</section>${qs?`<section class="sec"><h2>${esc(T.about)}</h2>${qs}</section>`:''}${couponBlock}<section class="sec" id="mev-sum"></section><p class="alert" id="mev-err" role="alert" hidden></p><p class="note">${esc(T.legal)} ${[['terms',T.lgTerms],['refund',T.lgRefund],['privacy',T.lgPrivacy]].map(([p,t])=>`<a href="${esc((o.site||'')+(lang==='zh'?'':'/'+lang)+'/'+p)}" target="_blank" rel="noopener">${esc(t)}</a>`).join(' · ')}</p></form>`;
  shell(top+form,`<button class="btn solid" id="mev-go" type="submit" form="mev-form">${esc(T.register)}</button>`);
  const f=document.getElementById('mev-form'),go=document.getElementById('mev-go');
  const selected=()=>(e.tickets||[]).find(t=>t.id===f.querySelector('[name="ticket_id"]:checked')?.value)||null;
  const sync=()=>{const t=selected(),flex=document.getElementById('mev-flex');if(flex){flex.hidden=!t?.flexible_price;flex.querySelector('input').min=t?.minimum_twd||0;}
   const qty=Number(f.querySelector('[name="quantity"]')?.value||e.quantity||1)||1;let amount=e.registration_status==='approved'?Number(e.amount_due||0):orderTotal(e,hasTickets?t:null,qty,f.querySelector('[name="amount_twd"]')?.value);
   const ticketPrice=t?taxed(e,t.price_twd):null;
   const q=quote&&quote.key===quoteKey()?quote:null,off=q?Math.max(0,amount-(q.price_twd+fee*qty)):0;amount-=off;
   const offRows=off>0?`<div class="sum"><span>${esc(T.orig)}</span><span>${esc(money(amount+off))}</span></div><div class="sum"><span>${esc(T.discount)} · ${esc(q.code)}</span><span>−${esc(money(off))}</span></div>`:'';
   document.getElementById('mev-sum').innerHTML=fee&&e.registration_status!=='approved'?`<div class="sum"><span>${esc(T.ticket)}</span><span>${ticketPrice==null?'—':esc(money(ticketPrice,T.free))} × ${qty}</span></div><p class="note">${esc(T.venue)}</p>${offRows}<div class="sum"><b>${esc(T.total)}</b><b>${esc(money(amount,T.free))}</b></div>`:amount>0||off>0?`${offRows}<div class="sum"><b>${esc(T.total)}</b><b>${esc(money(amount,T.free))}</b></div>`:'';
   go.textContent=primaryLabel(e,t,hasTickets&&!t&&e.registration_status!=='approved'?0:amount,T);};
  // 優惠碼：按「套用」打 /quote 試算，合計與付款鈕顯示折扣後金額；票種／張數／金額變動就重新試算
  let quote=null;const couponIn=f.querySelector('[name="coupon_code"]'),applyBtn=document.getElementById('mev-apply'),couponMsg=document.getElementById('mev-coupon-msg');
  function quoteKey(){const d=new FormData(f);return ['ticket_id','unlock_code','amount_twd','quantity','coupon_code'].map(k=>String(d.get(k)||'').trim().toUpperCase()).join('|');}
  const setMsg=(text,bad)=>{if(!couponMsg)return;couponMsg.textContent=text;couponMsg.className=bad?'alert':'note';};
  async function applyCoupon(){const code=(couponIn?.value||'').trim();if(!code)return;if(hasTickets&&!selected()){setMsg(T.couponPickTicket,true);return;}
   const d=new FormData(f),key=quoteKey();applyBtn.disabled=true;applyBtn.textContent=T.applyBusy;
   try{const out=await api('/events/'+e.id+'/quote',{method:'POST',body:Object.fromEntries(['ticket_id','unlock_code','amount_twd','coupon_code','quantity'].map(k=>[k,d.get(k)||undefined]))});
    if(key!==quoteKey())return;quote={key,code:code.toUpperCase(),price_twd:out.price_twd};setMsg(out.discount_twd>0?T.applied(code.toUpperCase(),out.discount_twd):T.couponNone,!(out.discount_twd>0));}
   catch(err){quote=null;setMsg(err.message,true);}finally{applyBtn.disabled=false;applyBtn.textContent=T.apply;sync();}}
  applyBtn?.addEventListener('click',applyCoupon);couponIn?.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();applyCoupon();}});
  couponIn?.addEventListener('input',()=>{if(quote){quote=null;sync();}setMsg(T.couponHint,false);});
  let requote=null;f.addEventListener('change',ev=>{if(quote&&ev.target.name!=='coupon_code'){clearTimeout(requote);requote=setTimeout(applyCoupon,300);}});
  f.addEventListener('change',sync);f.addEventListener('input',ev=>{if(['quantity','amount_twd'].includes(ev.target.name))sync();});sync();
  // 條款：看過（展開或點連結）才能勾選
  f.querySelectorAll('[data-terms-review]').forEach(el=>{const n=el.dataset.termsReview,mark=()=>{f.querySelector(`[name="${n}__reviewed"]`).value='1';f.querySelector(`input[type=checkbox][name="${n}"]`).disabled=false;};el.addEventListener(el.tagName==='DETAILS'?'toggle':'click',mark);});
  const unlock=async code=>{const out=await api('/events/'+e.id+'/ticket-options',{method:'POST',body:{unlock_code:code}});e.tickets=out.tickets||[];document.getElementById('mev-ticket-list').innerHTML=ticketCards(e,e.tickets.filter(t=>t.active));sync();};
  document.getElementById('mev-unlock')?.addEventListener('click',async()=>{try{await unlock(f.querySelector('[name="unlock_code"]').value);toast(T.unlocked);}catch(err){toast(err.message);}});
  const preUnlock=(query.get('unlock_code')||coupon||'').slice(0,64);const preApply=()=>{if(coupon&&couponIn)applyCoupon();};if(preUnlock&&document.getElementById('mev-unlock'))unlock(preUnlock).catch(()=>{}).then(preApply);else preApply();
  f.onsubmit=ev=>{ev.preventDefault();submit(e,f,go);};
 }
 function firstInvalid(f){for(const el of f.querySelectorAll('input,select,textarea')){if(el.disabled&&el.type!=='checkbox')continue;if(!el.checkValidity())return el;}for(const fs of f.querySelectorAll('[data-multiple][data-required="1"]'))if(!fs.querySelector('input:checked'))return fs.querySelector('input');return null;}
 function showError(msg,el){const box=document.getElementById('mev-err');document.querySelectorAll('.mev-ferr').forEach(n=>n.remove());document.querySelectorAll('[aria-invalid="true"]').forEach(n=>n.removeAttribute('aria-invalid'));
  // 欄位錯誤：訊息放在該欄位正下方並標紅框，立即捲過去（iOS 平滑捲動會被 focus／鍵盤打斷而停在底部）
  if(el){box.hidden=true;const wrap=el.closest('fieldset,label')||el,tip=document.createElement('p');tip.className='alert mev-ferr';tip.setAttribute('role','alert');tip.textContent=msg;wrap.after(tip);el.setAttribute('aria-invalid','true');
   const clear=()=>{tip.remove();el.removeAttribute('aria-invalid');};el.addEventListener('input',clear,{once:true});el.addEventListener('change',clear,{once:true});
   const go=()=>wrap.scrollIntoView({block:'center'});go();el.focus?.({preventScroll:true});setTimeout(go,350);return;}
  box.textContent=msg;box.hidden=false;box.scrollIntoView({block:'center'});}
 async function submit(e,f,go){
  if(go.disabled)return;const bad=firstInvalid(f);if(bad)return showError(bad.validationMessage||T.req,bad);
  const data=new FormData(f),label=go.textContent;go.disabled=true;go.setAttribute('aria-busy','true');go.textContent=T.busy;document.getElementById('mev-err').hidden=true;
  const body=buildRegisterBody(e,k=>data.get(k),k=>data.getAll(k),{lang,attribution,inviteToken});
  try{const out=await api('/events/'+encodeURIComponent(e.id)+'/register',{method:'POST',body});
   if(out.url){try{if(window.EmojiTrack){const t=(e.tickets||[]).find(x=>x.id===data.get('ticket_id'));EmojiTrack.checkout({brand:'EMOJI',kind:'event',item:e.slug,value:orderTotal(e,t,Number(data.get('quantity')||1),data.get('amount_twd'))});}}catch(_){}
    if(embedded){window.open(out.url,'_blank','noopener');go.textContent=label;go.disabled=false;go.setAttribute('aria-busy','false');return;}location.href=out.url;return;}
   inviteToken='';try{sessionStorage.removeItem(INVITE_KEY);}catch{}
   if(out.guest){e.registration_status=out.status||'registered';return renderResult(e,e.registration_status,true);}
   result=out.status||'registered';await load();
  }catch(err){go.disabled=false;go.setAttribute('aria-busy','false');go.textContent=label;showError(err.message);}
 }
 // 報名結果頁（免費報名、訪客報名、Stripe 付款回傳共用）：取代活動頁，給明確下一步
 function renderResult(e,status,guest){
  const ok=status==='registered'||status==='paid',title=ok?T.done:status==='checking'?T.paidCheck:(T[status]||T.done),sub=ok?T.doneSub:'',signedIn=!guest&&!!tok();
  const when=[e.starts_at,e.ends_at].filter(Boolean).join(' – ')||T.tba;
  const primary=ok&&signedIn?`<button class="btn solid" id="mev-ticket" type="button">${esc(T.show)}</button>`:!signedIn?`<a class="btn solid" href="${esc(o.home||'/')}">${esc(T.guestLogin)}</a>`:'';
  shell(`<section class="mev-result" role="status" aria-live="polite"><div class="mev-mark${ok?' ok':''}" aria-hidden="true">${ok?'✓':'…'}</div><h1>${esc(title)}</h1>${sub?`<p class="note">${esc(sub)}</p>`:''}<div class="sec tile"><b>${esc(e.title)}</b><p>${esc(when)}</p><p>${esc(e.location||T.placeTba)}</p></div>${primary}<button class="btn" id="mev-back-event" type="button">${esc(T.backEvent)}</button>${signedIn?`<a class="quiet" href="${esc(o.home||'/')}">${esc(T.home)}</a>`:''}</section>`);
  const back=document.getElementById('mev-back');if(back)back.hidden=true;
  document.getElementById('mev-ticket')?.addEventListener('click',()=>o.openTicket&&o.openTicket(e.id));
  document.getElementById('mev-back-event').onclick=()=>{result='';banner='';if(guest){e.guest_submitted=true;e.registered=ok;render(e);}else load();};
 }
 function resultBanner(status){if(status==='registered'||status==='paid')return `<section class="sec ok" role="status"><h2>${esc(T.done)}</h2><p>${esc(T.doneSub)}</p></section>`;if(status==='canceled')return `<section class="sec tile" role="status"><h2>${esc(T.canceledPay)}</h2><p>${esc(T.canceledSub)}</p></section>`;if(status==='checking')return `<section class="sec tile" role="status"><p>${esc(T.paidCheck)}</p></section>`;return T[status]?`<section class="sec tile" role="status"><p>${esc(T[status])}</p></section>`:'';}
 function bindStatus(e){
  document.getElementById('mev-ticket')?.addEventListener('click',()=>o.openTicket&&o.openTicket(e.id));
  document.getElementById('mev-add')?.addEventListener('click',()=>renderAddMore(e));
  const c=document.getElementById('mev-cancel');if(c)c.onclick=async()=>{if(!confirm(c.dataset.paid?T.refundConfirm:T.cancelConfirm))return;c.disabled=true;try{const out=await api('/events/'+encodeURIComponent(e.id)+'/register',{method:'DELETE'});toast(out.refund_twd>0||out.fee_twd>0?T.refundDone(Number(out.refund_twd||0).toLocaleString('en-US'),Number(out.fee_twd||0).toLocaleString('en-US')):T.cancelDone);banner='';await load();}catch(err){toast(err.message);c.disabled=false;}};
 }

 // 加購票券（已報名的登入會員）：POST /api/events/:id/additional-tickets，付費走 Stripe 後回 ?result=paid
 function canAddMore(e){const s=e.registration_settings||{};return !!tok()&&!e.recipient_only&&e.status==='報名中'&&s.group_registration!==false&&!s.requires_approval&&!needsWallet(e)&&(!s.closes_at||Date.now()<Date.parse(s.closes_at));}
 function renderAddMore(e){
  const tickets=(e.tickets||[]).filter(t=>t.active&&!t.requires_approval),hasTickets=!!(e.has_ticket_types||tickets.length),fee=venueFeePerTicket(e),max=e.capacity>0?Math.max(1,Math.min(1000,e.capacity-e.reg_count)):1000;
  const form=`<form id="mev-add-form" novalidate><section class="sec"><h1>${esc(T.addMore)}</h1><p class="note">${esc(T.addHint)}</p></section>${hasTickets?`<fieldset class="sec"><legend><h2>${esc(T.ticket)}</h2></legend><div>${ticketCards(e,tickets)}</div><label class="field" id="mev-add-flex" hidden>${esc(T.flex)}<input name="amount_twd" type="number" min="0" step="1" inputmode="numeric" placeholder="${esc(T.flexHint)}"></label></fieldset>`:''}<section class="sec"><label class="field">${esc(T.qty)}<input name="quantity" type="number" inputmode="numeric" min="1" max="${max}" value="1" required></label></section><section class="sec" id="mev-add-sum"></section><p class="alert" id="mev-err" role="alert" hidden></p></form>`;
  shell(`<p><b>${esc(e.title)}</b></p>`+form,`<button class="btn solid" id="mev-add-go" type="submit" form="mev-add-form">${esc(T.addGo)}</button>`);
  const back=document.getElementById('mev-back');if(back){back.hidden=false;back.onclick=()=>render(e);}
  const f=document.getElementById('mev-add-form'),go=document.getElementById('mev-add-go');
  const selected=()=>tickets.find(t=>t.id===f.querySelector('[name="ticket_id"]:checked')?.value)||null;
  const sync=()=>{const t=selected(),flex=document.getElementById('mev-add-flex');if(flex){flex.hidden=!t?.flexible_price;flex.querySelector('input').disabled=!t?.flexible_price;flex.querySelector('input').min=t?.minimum_twd||0;}
   const qty=Math.max(1,Number(f.elements.quantity.value)||1),amount=hasTickets&&!t?0:orderTotal(e,hasTickets?t:null,qty,f.elements.amount_twd?.value);
   document.getElementById('mev-add-sum').innerHTML=(fee?`<p class="note">${esc(T.venue)}</p>`:'')+`<div class="sum"><b>${esc(T.total)}</b><b>${esc(hasTickets&&!t?'—':money(amount,T.free))}</b></div>`;
   go.textContent=amount>0?T.pay+' · '+money(amount):T.addGo;};
  f.addEventListener('change',sync);f.addEventListener('input',sync);sync();
  f.onsubmit=async ev=>{ev.preventDefault();if(go.disabled)return;const bad=firstInvalid(f);if(bad)return showError(bad.validationMessage||T.req,bad);
   const label=go.textContent,data=new FormData(f);go.disabled=true;go.setAttribute('aria-busy','true');go.textContent=T.busy;
   try{const out=await api('/events/'+encodeURIComponent(e.id)+'/additional-tickets',{method:'POST',body:{lang,quantity:Number(data.get('quantity')||1),ticket_id:data.get('ticket_id')||undefined,amount_twd:data.get('amount_twd')||undefined}});
    if(out.url){try{if(window.EmojiTrack)EmojiTrack.checkout({brand:'EMOJI',kind:'event',item:e.slug,value:orderTotal(e,selected(),Number(data.get('quantity')||1),data.get('amount_twd'))});}catch(_){}
     if(embedded){window.open(out.url,'_blank','noopener');go.disabled=false;go.setAttribute('aria-busy','false');go.textContent=label;return;}location.href=out.url;return;}
    toast(T.addDone);await load();
   }catch(err){go.disabled=false;go.setAttribute('aria-busy','false');go.textContent=label;showError(err.message);}};
 }
 // 付款回傳：?result=paid&s=<session> → 核對後顯示「報名完成」；?result=canceled → 已取消付款；其他狀態（舊結果頁轉來）直接顯示文案
 (async()=>{result=query.get('result')||'';if(result){const sid=query.get('s');if(result==='paid'&&sid){try{const v=await api('/events/checkout/verify',{method:'POST',body:{session_id:sid}});result=v.paid||v.status==='registered'?'paid':'checking';}catch{result='checking';}}else if(result==='paid')result='checking';else if(result==='canceled'||!T[result]){banner=resultBanner(result);result='';}
  const q=new URLSearchParams(location.search);q.delete('result');q.delete('s');history.replaceState(null,'',location.pathname+(q.toString()?'?'+q:''));}
  await load();})();
}
const MEvent={slugFromPath,mount,venueFeePerTicket,needsWallet,ticketSale,orderTotal,attributionFrom,primaryLabel,buildRegisterBody,money,L,VENUE_FEE_TWD};
if(typeof module!=='undefined'&&module.exports)module.exports=MEvent;else root.MEvent=MEvent;
})(typeof window!=='undefined'?window:globalThis);
