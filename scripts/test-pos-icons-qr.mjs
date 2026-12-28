import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const ops=read('public/pos-ops.js');
function qrContext({ready=true,success=true,qrError=false,enc=true,venue}={}){
  const calls=[], texts=[], canvases=[];
  const context={console,STAR_DOTS:384,...(venue!==undefined?{BRAND_LABEL:{CAFE:'在咖啡',BAR:'三點水'},MenuLib:{orderWindow:()=>({venue})}}:{}),QR_CLIP_TOP:200,QR_BODY_MAX:720,...(enc?{PosEncouragement:{pick:()=>({zh:'測試鼓勵語',en:'Keep going.',m:'coffee/dot'})},PosMoji:{ratio:0.875,draw:(...a)=>{calls.push(['moji',...a.slice(1)]);return true;}}}:{}),toast:m=>calls.push(['toast',m]),starReady:()=>ready,canPrint:()=>ready,starOpenHere:async()=>calls.push(['setup']),starSend:async job=>{calls.push(['send',job]);return success;},QRCode:{toCanvas:(c,url,options,cb)=>{calls.push(['qr',url,options]);cb(qrError?Error('qr'):null);}},document:{createElement:()=>{const c={getContext:()=>({fillRect(){},fillText:t=>texts.push(t),drawImage:(...a)=>calls.push(['image',...a])})};canvases.push(c);return c;}}};
  vm.createContext(context);
  const match=ops.match(/async function printTableQr\(table,url,info=\{\}\)\{[\s\S]*?\n\}/);
  assert.ok(match,'單桌 QR 列印 helper 必須存在');
  vm.runInContext(match[0],context);
  return {context,calls,texts,canvases};
}
test('單桌 QR 直接走 384-dot mPOP 並保留 QR 留白，不開錢櫃或重送交易',async()=>{
  const {context,calls,texts,canvases}=qrContext();
  assert.equal(await context.printTableQr('A1','https://example.test/order?t=A1'),true);
  const qr=calls.find(c=>c[0]==='qr');assert.equal(qr[1],'https://example.test/order?t=A1');assert.ok(qr[2].margin>=4);
  assert.equal(calls.filter(c=>c[0]==='send').length,1);
  assert.equal(canvases.at(-1).width,384);assert.ok(!texts.includes('A1'),'QR 單不印桌號（KK 11/14）');assert.ok(texts.includes('在咖啡、三點水'));assert.ok(!texts.includes('言文字'),'桌號 QR 不印母公司名');
  const fn=ops.match(/async function printTableQr\(table,url,info=\{\}\)\{[\s\S]*?\n\}/)[0];
  assert.doesNotMatch(fn,/drawer|checkout|window\.open|api\(/);
});
test('桌號 QR 店名依點餐時段：在咖啡／三點水，非時段印兩店名，都不印言文字',async()=>{
  for(const [venue,want] of [['CAFE','在咖啡・17:30 打烊 / Closes 17:30'],['BAR','三點水'],[null,'在咖啡、三點水']]){
    const {context,texts}=qrContext({venue});
    assert.equal(await context.printTableQr('A1','https://example.test/order?t=A1'),true);
    assert.equal(texts[0],want);assert.ok(!texts.includes('言文字'));
  }
});
test('開桌 QR 單中英雙語，並印鼓勵小語與吉祥物插圖',async()=>{
  const {context,texts,calls}=qrContext();
  assert.equal(await context.printTableQr('A1','https://example.test/order?s=1&k=x'),true);
  for(const t of ['掃碼點餐 Scan to order','測試鼓勵語','Keep going.'])assert.ok(texts.includes(t),'缺少：'+t);
  assert.ok(!texts.some(t=>t.includes('櫃檯結帳')||/pay at the counter/i.test(t)),'QR 單不印櫃檯結帳（KK 10/27）');
  assert.ok(texts.includes('用餐完結帳')&&texts.includes('Pay after your meal'),'要印「用餐完結帳」（KK 11/2）');assert.ok(!texts.some(t=>t.includes('送出點餐')),'不再印送出點餐步驟');
  assert.ok(texts.some(t=>/開桌 \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/.test(t)),'要印開桌時間');
  const moji=calls.find(c=>c[0]==='moji');assert.ok(moji,'要畫 moji 插圖');assert.equal(moji[1],'coffee/dot');assert.equal(moji[4],80);
  const {context:c2,texts:t2}=qrContext({enc:false});
  assert.equal(await c2.printTableQr('A1','url'),true,'沒載入鼓勵小語也要能印');assert.ok(t2.includes('掃碼點餐 Scan to order'));
});
test('未連接 Star、QR 失敗及列印失敗均不宣稱實體出紙成功',async()=>{
  for(const scenario of [{ready:false},{qrError:true},{success:false}]){
    const {context,calls}=qrContext(scenario);assert.equal(await context.printTableQr('A1','url'),false);
    assert.equal(calls.filter(c=>c[0]==='send').length,scenario.success===false?1:0);
  }
});
test('桌位專屬 QR 自動查詢該桌，保留批次入口；查單一單一列、點開看詳情與操作',()=>{
  assert.match(ops,/function openTableQr\(table\)\{return openOneTableQr\(String\(table\)\);\}/);
  assert.match(ops,/async function openOneTableQr\(table\)/);
  assert.match(ops,/api\('\/admin\/tables\/qr\?tables='\+encodeURIComponent\(table\)\+\(SCOPE\?'&venue='\+SCOPE:''\)\)/);
  assert.match(ops,/await printTableQr\(t.table,t.url,t\)/);
  assert.match(ops,/pb.disabled=true/);assert.match(ops,/finally\{pb.disabled=false/);
  assert.ok(ops.includes('class="hist-list"'));assert.ok(ops.includes('<table class="hist-sheet">'));assert.match(ops,/data-hist-row=/);assert.match(ops,/data-hist-detail=/);
});
test('POS 圖示 script 與導覽圖示接線，未知名稱不能注入 SVG',()=>{
  const html=read('public/pos.html');assert.match(html,/<script src="\/pos-icons.js"><\/script>/);
  const source=read('public/pos-icons.js');
  const ctx={window:{},document:{readyState:'loading',addEventListener(){} }};vm.createContext(ctx);vm.runInContext(source,ctx);
  for(const name of ['wallet','utensils','ban','calendar','search','chart','clock','users','qr','refresh']){
    assert.match(ctx.window.POSIcon(name),/<svg/);assert.match(ctx.window.POSIcon(name),/aria-hidden="true"/);
  }
  assert.equal(ctx.window.POSIcon('<img onerror=alert(1)>'),'');
  assert.equal(ctx.window.POSIcon('toString'),'');
  assert.match(html,/POSIcon\(t.icon\)/);assert.match(html,/POSIcon\('calendar'\)/);
});
test('桌號 QR 單上方留白給帳本夾（10mm），標題從留白下方開始',()=>{
  const m=ops.match(/const QR_CLIP_TOP=(\d+);/);assert.ok(m,'要有 QR_CLIP_TOP');assert.equal(Number(m[1]),80,'留白 10mm（80 點）');
  const fn=ops.match(/async function printTableQr\(table,url,info=\{\}\)\{[\s\S]*?\n\}/)[0];assert.match(fn,/let y=QR_CLIP_TOP;/);
});
test('桌號 QR 單留白以下壓在 90mm 內（QR_BODY_MAX=720 點），插圖與小語左右並排',async()=>{
  assert.match(ops,/const QR_BODY_MAX=720;/);
  const {context,canvases}=qrContext();
  await context.printTableQr('A12','https://example.test/order?s=1&k=x');
  const out=canvases.at(-1);assert.ok(out.height-200<=720,'留白以下 '+(out.height-200)+' 點超過 90mm');
});

test('桌號 QR 單：不印桌號（KK 11/14）；印人數、單號、開桌時間；三點水印低消與服務費、各店印停止點餐時間',async()=>{
  const mk=(venue,active=true)=>{const r=qrContext({venue});r.context.MenuLib={orderWindow:()=>({venue}),barPolicyActive:()=>active,MIN_SPEND:{weekday:300,weekend:600},SERVICE_RATE:0.1,minSpendOf:n=>({per:600,people:n,total:600*n,weekend:true}),cafePolicyActive:()=>active,cafeServiceActive:()=>false,CAFE_MIN_SPEND:300,cafeMinimumOf:n=>({type:'drink',people:n,required:n,weekend:false})};return r;};
  {const {context,texts,calls}=mk('BAR');
    assert.equal(await context.printTableQr('B2','url',{party_size:4,kids:1,no:'ABC123',opened_at:'2026-11-01T10:06:47Z'}),true);
    assert.ok(!texts.includes('B2')&&!texts.includes('桌號 Table'),'QR 單不印桌號（KK 11/14）');
    assert.ok(calls.findIndex(c=>c[0]==='image')>=0);
    assert.ok(texts.includes('大人 3　・　小孩 1'),texts.join('|'));
    assert.ok(texts.includes('桌次 ABC123　・　開桌 2026/11/01 18:06'),'桌次＋開桌時間（台北時間）放最底');
    assert.ok(texts.includes('低消每人 600・服務費 10%'),texts.join('|'));
    assert.ok(texts.includes('最後點餐 餐點 02:00／酒水 02:30'));}
  {const {context,texts}=mk('BAR',false);await context.printTableQr('B2','url',{});
    assert.ok(!texts.some(t=>t.includes('低消')||t.includes('服務費')),'11/1 前不印低消、服務費');}
  {const {context,texts}=mk('CAFE');await context.printTableQr('A1','url',{party_size:2});
    assert.ok(texts.includes('用餐時間 平日不限時／假日 2 小時'),texts.join('|'));
    assert.ok(texts.includes('最後點餐 餐點 16:45／飲品 17:00'));assert.ok(texts.includes('低消每人一杯飲料・餐具水自取'),texts.join('|'));assert.ok(!texts.some(t=>t.includes('服務費')),'在咖啡服務費暫停（12/1 起）不印');assert.ok(!texts.some(t=>t.includes('自助回收')),'自助回收已拔（12/8）');
    assert.ok(texts.includes('禁止攜帶外食'));assert.ok(texts.includes('大人 2　・　小孩 0'));}
});

test('桌號 QR 單印 Wi-Fi 名稱與密碼（KK 11/1），字級最小 16 點、QR 至少 224 點（28mm）',async()=>{
  const {context,texts}=qrContext();await context.printTableQr('A1','url');
  assert.ok(texts.includes('emoji'),'Wi-Fi 名稱');assert.ok(texts.includes('meetfriends'),'Wi-Fi 密碼');
  const fn=ops.match(/async function printTableQr\(table,url,info=\{\}\)\{[\s\S]*?\n\}/)[0];
  assert.match(fn,/const QS=(\d+);/);assert.ok(Number(fn.match(/const QS=(\d+);/)[1])>=224,'QR 至少 28mm');
  for(const m of fn.matchAll(/(?:line|wrap)\([^;]*?,(\d+),(?:true|false)/g))assert.ok(Number(m[1])>=16,'字太小：'+m[0]);
});

test('在咖啡 QR 單印自助規則：餐具、水自取；不印自助回收（KK 11/2、12/8）',()=>{
  const src=fs.readFileSync(new URL('../public/pos-ops.js',import.meta.url),'utf8');
  assert.match(src,/else if\(qv==='CAFE'\)notes\.push\(\['餐具、水自取'/,'低消未生效時照舊');
  assert.match(src,/notes\.push\(\[cafeMinNote\[0\]\+'・餐具水自取'/,'在咖啡低消與餐具水自取併一條');
  assert.ok(!src.includes('用餐完請自助回收'),'自助回收已拔（12/8）');
});

test('在咖啡 QR 單（低消生效＋鼓勵小語）：整張仍壓在 90mm 內',async()=>{
  const r=qrContext({venue:'CAFE'});
  r.context.MenuLib={orderWindow:()=>({venue:'CAFE'}),barPolicyActive:()=>false,cafePolicyActive:()=>true,cafeServiceActive:()=>true,CAFE_MIN_SPEND:300,SERVICE_RATE:0.1,cafeMinimumOf:n=>({type:'amount',people:n,per:300,total:300*n,weekend:true})};
  await r.context.printTableQr('A12','https://example.test/order?s=1&k=x',{party_size:4,opened_at:'2026-12-27T03:00:00Z'});
  assert.ok(!r.texts.some(t=>t.includes('自助回收')));
  assert.ok(r.texts.includes('禁止攜帶外食・加收 10% 服務費'));
  assert.ok(r.texts.includes('No outside food · 10% service charge'));
  assert.ok(r.texts.includes('Last order 16:45 food · 17:00 drinks'));
  assert.ok(r.texts.some(t=>t.includes('17:30 打烊')));
  const out=r.canvases.at(-1);assert.ok(out.height-200<=720,'留白以下 '+(out.height-200)+' 點超過 90mm');
});

test('在咖啡用餐時間：平日不限時、假日限時 2 小時，印在 QR 單與帳單',()=>{
  assert.match(ops,/const cafeDineHint=iso=>cafeWeekend\(iso\)\?'假日限時 2 小時':'平日不限時'/);
  assert.match(ops,/用餐時間 平日不限時／假日 2 小時/);
  assert.match(ops,/SCOPE==='CAFE'\?`用餐時間 \$\{elapsedText/);
});
