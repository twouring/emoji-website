import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
// 出餐單分兩張：廚房單（黑底橫幅＋實心邊條）與吧台單（斜線橫幅＋虛線邊條）
const src=readFileSync(new URL('../public/pos-ops.js',import.meta.url),'utf8');
const menuLib=readFileSync(new URL('../public/menu-lib.js',import.meta.url),'utf8');
function ctx(){
 const texts=[],sent=[],rects=[];
 const g={save(){},restore(){},rect(){},clip(){},fillRect(...a){rects.push(a);},strokeRect(){},fillText(t){texts.push(t);},measureText(t){return {width:[...String(t)].length*20};},drawImage(){},beginPath(){},setLineDash(){},moveTo(){},lineTo(){},stroke(){}};
 const c=vm.createContext({console,setTimeout,clearTimeout,document:{createElement:()=>({getContext:()=>g})},BRAND_LABEL:{cafe:'在咖啡'},SCOPE:'cafe',num:String,applicationTime:String,navigator:{userAgent:'StarWebPRNTBrowser'},toast(){}});
 vm.runInContext(menuLib,c);vm.runInContext(src,c);
 c.sent=sent;vm.runInContext('StarWebPrintBuilder=function(){};StarWebPrintTrader=function(){};starSend=async job=>{sent.push(job);return true;}',c);
 return {c,texts,sent,rects};
}
const order={id:'o9',table_no:'A3',paid_at:'now',items:[
 {zh:'拿鐵',qty:2,price:90,cat:'COFFEE',note:'冰塊：去冰'},
 {zh:'咖哩飯',qty:1,price:200,cat:'MAIN'},
 {zh:'清酒',qty:1,price:300,cat:'SAKE'},
 {zh:'午餐套餐',qty:1,price:320,cat:'COMBO',parts:[{slot:'主餐',zh:'咖哩飯',cat:'MAIN'},{slot:'飲品',zh:'紅茶',cat:'TEA'}]},
 {zh:'已退',qty:1,price:80,cat:'BEER',cancelled:true},
]};
test('mixed order prints two tickets: food first, then drinks',async()=>{
 const {c,texts,sent}=ctx();c.o=order;
 assert.equal(await vm.runInContext('printOrder(o)',c),true);
 assert.equal(sent.length,2,'餐點與飲品各一張');
 const parts=vm.runInContext('ticketParts(o).map(t=>[t.kind,t.order.items.map(l=>l.zh+"|"+(l.parts||[]).map(p=>p.zh).join(","))])',c);
 assert.deepEqual(JSON.parse(JSON.stringify(parts)),[
  ['food',['午餐套餐|咖哩飯','咖哩飯|']],
  ['drink',['午餐套餐|紅茶','拿鐵|','清酒|']],
 ]);
 assert.ok(texts.includes('廚 房')&&texts.includes('吧 台'),'兩種橫幅字');
 assert.ok(texts.includes('廚房單 共 2 件')&&texts.includes('吧台單 共 4 件'));
 assert.ok(texts.includes('同單另有吧台單')&&texts.includes('同單另有廚房單'));
 assert.ok(!texts.includes('已退'));
});
test('drink-only order prints one ticket without cross reference',async()=>{
 const {c,texts,sent}=ctx();c.o={id:'o1',table_no:'B1',items:[{zh:'拿鐵',qty:1,price:90,cat:'COFFEE'}]};
 await vm.runInContext('printOrder(o)',c);
 assert.equal(sent.length,1);assert.ok(texts.includes('吧 台'));assert.ok(!texts.includes('廚 房'));
 assert.ok(!texts.some(t=>String(t).startsWith('同單另有')));
});
test('food and drink tickets render visibly different marks',()=>{
 const {c}=ctx();
 const food=vm.runInContext("kitchenTicketSpec({table_no:'A1',items:[{zh:'吐司',qty:1,cat:'BREAD'}]},'food',2)",c);
 const drink=vm.runInContext("kitchenTicketSpec({table_no:'A1',items:[{zh:'拿鐵',qty:1,cat:'COFFEE'}]},'drink',2)",c);
 const style=s=>JSON.parse(JSON.stringify(s)).filter(x=>x.kind==='banner'||x.kind==='edge').map(x=>x.style);
 assert.ok(style(food).every(s=>s==='solid')&&style(food).length===3);
 assert.ok(style(drink).every(s=>s==='hatch')&&style(drink).length===3);
});
test('a print failure on the second ticket reports failure (auto queue pauses)',async()=>{
 const {c}=ctx();c.o=order;let n=0;c.starSendStub=async()=>++n<2;
 vm.runInContext('starSend=starSendStub',c);
 assert.equal(await vm.runInContext('printOrder(o)',c),false);
});
test('browser fallback prints both tickets with page break and distinct banners',async()=>{
 const html=[];const c=vm.createContext({console,setTimeout,clearTimeout,navigator:{userAgent:'Safari'},window:{open:()=>({document:{write:h=>html.push(h),close(){}},focus(){},print(){}})},esc:String,applicationTime:String,toast(){}});
 vm.runInContext(menuLib,c);vm.runInContext(src,c);c.o=order;
 await vm.runInContext('printOrder(o)',c);
 assert.equal(html.length,1);assert.match(html[0],/tk-food[\s\S]*tk-drink/);assert.match(html[0],/page-break-after:always/);
 assert.match(html[0],/bn-food\{background:#000/);assert.match(html[0],/bn-drink\{background:repeating-linear-gradient/);
});
test('combo-level customer note prints on both food and drink tickets (KK 11/2)',()=>{
 const {c}=ctx();c.o={id:'o7',table_no:'A5',items:[{zh:'貝果套餐',qty:1,price:250,cat:'COMBO',note:'No coffee. Cocoa instead',parts:[{slot:'貝果',zh:'原味貝果',cat:'BREAD'},{slot:'飲品',zh:'美式咖啡',cat:'COFFEE',note:'溫度：冰'}]}]};
 const notes=JSON.parse(JSON.stringify(vm.runInContext('ticketParts(o).map(t=>[t.kind,t.order.items[0].note])',c)));
 assert.deepEqual(notes,[['food','No coffee. Cocoa instead'],['drink','No coffee. Cocoa instead']]);
});

test('dessert goes to the bar ticket, including dessert inside a set (KK 11/2)',()=>{
 const {c}=ctx();
 c.o={id:'o5',table_no:'A2',items:[
  {zh:'可麗露',qty:1,price:90,cat:'DESSERT'},
  {zh:'咖哩飯',qty:1,price:200,cat:'MAIN'},
  {zh:'下午茶套餐',qty:1,price:280,cat:'COMBO',parts:[{zh:'檸檬塔',cat:'DESSERT'},{zh:'拿鐵',cat:'COFFEE'}]},
 ]};
 const parts=vm.runInContext('ticketParts(o).map(t=>[t.kind,t.order.items.map(l=>l.zh+"|"+(l.parts||[]).map(p=>p.zh).join(","))])',c);
 assert.deepEqual(JSON.parse(JSON.stringify(parts)),[
  ['food',['咖哩飯|']],
  ['drink',['下午茶套餐|檸檬塔,拿鐵','可麗露|']],
 ]);
 assert.equal(vm.runInContext("MenuLib.stationOf({cat:'DESSERT'})",c),'bar');
 assert.ok(!vm.runInContext("MenuLib.BAR_CATS.includes('DESSERT')",c),'點餐時段的飲品清單不含甜點');
});

test('one row per portion, one ticket per submit; set name small, set items big (KK 11/9)',()=>{
 const {c}=ctx();
 c.o={id:'o8',table_no:'A1',items:[
  {zh:'拿鐵',qty:3,price:90,cat:'COFFEE',note:'溫度：熱'},
  {zh:'午餐套餐',qty:2,price:320,cat:'COMBO',parts:[{slot:'主餐',zh:'咖哩飯',cat:'MAIN'},{slot:'湯品',zh:'味噌湯',cat:'SOUP'}]},
 ]};
 const t=JSON.parse(JSON.stringify(vm.runInContext('ticketParts(o).map(t=>[t.kind,kitchenTicketSpec(t.order,t.kind,t.total)])',c)));
 assert.equal(t.length,2,'廚房／吧台各一張，不是每份一張');
 const food=t[0][1],drink=t[1][1];
 const rows=s=>s.filter(x=>(x.kind==='row'||x.kind==='wrap')&&String(x.left??x.text).startsWith('□ '));
 assert.deepEqual(rows(drink).map(x=>[x.left,x.right]),[['□ 拿鐵','1/3'],['□ 拿鐵','2/3'],['□ 拿鐵','3/3']]);
 assert.equal(drink.filter(x=>x.kind==='tags').length,3,'每份各自印冰熱標籤');
 assert.deepEqual(rows(food).map(x=>x.text),['□ 咖哩飯','□ 味噌湯','□ 咖哩飯','□ 味噌湯']);
 const setRows=food.filter(x=>x.kind==='row'&&x.left==='午餐套餐');
 assert.equal(setRows.length,2);assert.ok(setRows.every(x=>x.size<=22&&!x.bold),'套餐字樣小字');
 assert.ok(rows(food).every(x=>x.size>=40&&x.bold),'品項大字');
 assert.ok(food.some(x=>x.text==='廚房單 共 4 件')&&drink.some(x=>x.text==='吧台單 共 3 件'));
 assert.ok(!food.concat(drink).some(x=>String(x.right||'').startsWith('×')),'不再印 ×N');
});
test('在咖啡出餐單：加購／規格放大加粗加框（11/30）；三點水維持原字級',()=>{
 const {c}=ctx();
 const spec=(venue,extra={})=>JSON.parse(JSON.stringify(vm.runInContext(`kitchenTicketSpec(${JSON.stringify({table_no:'A1',items:[{zh:'原味貝果',qty:1,cat:'BREAD',venue,note:'醬料：奶油起司＋草莓果醬 +$20；配料：酪梨 +$40',...extra}]})},'food',1)`,c)));
 const cafe=spec('CAFE').filter(x=>x.kind==='box');
 assert.ok(cafe.length&&cafe.every(x=>x.size>=34&&x.bold),JSON.stringify(cafe));
 assert.ok(cafe.some(x=>x.texts.join('').includes('酪梨')));
 assert.ok(cafe.some(x=>x.texts.join('').includes('附贈草莓醬')),'單點原味貝果要印附贈');
 const bar=spec('BAR').filter(x=>x.kind==='box');
 assert.ok(bar.every(x=>x.size===24),'三點水不變');
 assert.ok(!bar.some(x=>String(x.texts||[]).includes('附贈草莓醬')),'其他店別不印');
});
test('在咖啡出餐單：原味貝果單點與套餐內都印附贈草莓醬',()=>{
 const {c}=ctx();
 const boxes=o=>JSON.parse(JSON.stringify(vm.runInContext(`kitchenTicketSpec(${JSON.stringify(o)},'food',1)`,c))).filter(x=>x.kind==='box').flatMap(x=>x.texts||[]);
 assert.ok(boxes({table_no:'A1',items:[{zh:'原味貝果',qty:1,cat:'BREAD',venue:'CAFE'}]}).includes('附贈草莓醬'));
 assert.ok(boxes({table_no:'A1',items:[{zh:'晨光貝果套餐',qty:1,cat:'COMBO',venue:'CAFE',parts:[{slot:'貝果',zh:'原味貝果',cat:'BREAD'},{slot:'飲品',zh:'美式咖啡',cat:'COFFEE'}]}]}).includes('附贈草莓醬'));
 assert.ok(!boxes({table_no:'A1',items:[{zh:'無花果核桃蜂蜜奶油貝果',qty:1,cat:'BREAD',venue:'CAFE'}]}).includes('附贈草莓醬'));
 // 12/20 燻鮭魚三明治附蒔蘿醬：單點與慢享早午餐套餐內都印，其他三明治不印
 assert.ok(boxes({table_no:'A1',items:[{zh:'燻鮭魚蒔蘿奶油開放式三明治',qty:1,cat:'BREAD',venue:'CAFE'}]}).includes('附蒔蘿醬'));
 assert.ok(boxes({table_no:'A1',items:[{zh:'慢享早午餐套餐',qty:1,cat:'COMBO',venue:'CAFE',parts:[{slot:'主餐',zh:'燻鮭魚蒔蘿奶油開放式三明治',cat:'BREAD'},{slot:'飲品',zh:'美式咖啡',cat:'COFFEE'}]}]}).includes('附蒔蘿醬'));
 assert.ok(!boxes({table_no:'A1',items:[{zh:'奶油松露野菇炒蛋開放式三明治',qty:1,cat:'BREAD',venue:'CAFE'}]}).includes('附蒔蘿醬'));
});
