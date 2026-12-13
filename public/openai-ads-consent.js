(function(){
  'use strict';
  var KEY='emoji_openai_ads_oppref_v1', TTL=15*60*1000;
  function remove(){try{sessionStorage.removeItem(KEY);}catch(_){}}
  function valid(v){return typeof v==='string'&&v.length>0&&v.length<=1024&&!/[\u0000-\u001f\u007f]/.test(v);}
  function read(){try{var v=JSON.parse(sessionStorage.getItem(KEY)||'');if(!v||!valid(v.oppref)||!Number.isFinite(v.expiresAt)||v.expiresAt<=Date.now()){remove();return null;}return v;}catch(_){remove();return null;}}
  /* 僅接受 ChatGPT 廣告落地頁的原始 oppref。其他廣告／缺值／失效值都撤回舊資料，避免跨廣告誤送。 */
  try{
    var q=new URLSearchParams(location.search), source=q.get('utm_source'), oppref=q.get('oppref'), hasOppref=q.has('oppref');
    if(source==='chatgpt'&&valid(oppref)){
      try{sessionStorage.setItem(KEY,JSON.stringify({oppref:oppref,expiresAt:Date.now()+TTL}));}catch(_){remove();}
    }else if(source||hasOppref)remove();
    /* 寫入被瀏覽器封鎖也必須清除網址，以免 oppref 從 Referer 外流。 */
    if(hasOppref){q.delete('oppref');try{history.replaceState(null,'',location.pathname+(q.toString()?'?'+q.toString():'')+location.hash);}catch(_){}}
  }catch(_){}
  window.OpenAIAdsConsent={readOppref:function(){var v=read();return v&&v.oppref;},clear:remove};
})();
