import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs';
import vm from 'node:vm';
const require=createRequire(import.meta.url),T=require('../lib/table-orders');
const row=(id,day,venue='CAFE',payer={})=>({id,paid_at:new Date(day),status:'paid',table_no:'A1',amount:100,payer,items:[{item_id:'i',zh:'茶',venue,qty:1,price:100,guest:'g'}]});
test('analytics filters business-day range, void and venue; pg Dates and first member visit',()=>{
 const rows=[row('1','2026-10-15T18:00:00Z','CAFE',{member_id:'old'}),row('2','2026-10-16T04:00:00Z','CAFE',{member_id:'new'}),row('3','2026-10-16T04:00:00Z','BAR'),row('4','2026-10-17T04:00:00Z'),{...row('5','2026-10-16T04:00:00Z'),status:'void'}];
 const d=T.analyticsSummary(rows,{from:'2026-10-16',to:'2026-10-16',venues:['CAFE'],firstPaid:{old:new Date('2026-10-01T04:00Z'),new:new Date('2026-10-16T04:00Z')}});
 assert.equal(d.orders,1);assert.equal(d.amount,100);assert.equal(d.qty,1);assert.equal(d.customers.new_members,1);assert.equal(d.customers.qr.orders,1);
});
test('analytics includes combo selections in product quantities without double-counting revenue',()=>{
 const order={id:'combo-1',paid_at:new Date('2026-10-16T04:00:00Z'),status:'paid',table_no:'A1',amount:300,items:[{item_id:'set',zh:'早午餐套餐',venue:'CAFE',qty:2,price:150,cat:'COMBO',parts:[{item_id:'coffee',zh:'美式咖啡',venue:'CAFE',cat:'COFFEE'},{item_id:'tea',zh:'紅茶',venue:'CAFE',cat:'TEA'}]}]};
 const d=T.analyticsSummary([order],{venues:['CAFE']});
 const coffee=d.items.find(x=>x.id==='coffee'),tea=d.items.find(x=>x.id==='tea'),set=d.items.find(x=>x.id==='set');
 assert.deepEqual({qty:coffee.qty,solo:coffee.solo_qty,combo:coffee.combo_qty,amount:coffee.amount,orders:coffee.orders},{qty:2,solo:0,combo:2,amount:0,orders:1});
 assert.deepEqual({qty:tea.qty,solo:tea.solo_qty,combo:tea.combo_qty,amount:tea.amount},{qty:2,solo:0,combo:2,amount:0});
 const coffeeCategory=d.categories.find(x=>x.cat==='COFFEE'), teaCategory=d.categories.find(x=>x.cat==='TEA');
 assert.deepEqual({qty:coffeeCategory.qty,solo:coffeeCategory.solo_qty,combo:coffeeCategory.combo_qty,amount:coffeeCategory.amount},{qty:2,solo:0,combo:2,amount:0});
 assert.deepEqual({qty:teaCategory.qty,solo:teaCategory.solo_qty,combo:teaCategory.combo_qty,amount:teaCategory.amount},{qty:2,solo:0,combo:2,amount:0});
 assert.deepEqual({qty:set.qty,solo:set.solo_qty,combo:set.combo_qty,amount:set.amount},{qty:2,solo:2,combo:0,amount:300});
 assert.equal(d.amount,300);assert.equal(d.qty,2);
});
test('analytics range accepts calendar dates only and defaults to exactly seven business days',()=>{
 const r=T.analyticsRange({},new Date('2026-10-17T04:00:00Z'));
 assert.equal(r.from,'2026-10-11');assert.equal(r.to,'2026-10-17');
 assert.throws(()=>T.analyticsRange({to:'2026-02-30'}),/日期/);
 assert.throws(()=>T.analyticsRange({from:'2026-10-18',to:'2026-10-17'}),/日期/);
 assert.equal(T.analyticsRange({from:'2020-01-01',to:'2026-10-17'}).from,'2026-07-17');
});
test('analytics HTTP handler binds business-day edges and applies brand ownership',async()=>{
 const source=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8'),queries=[];let handler,result;
 const ctx={tableOrders:T,Date,Object,String,auth(){},adminOnly(){},requireDb(){},wrap:f=>f,app:{get:(...args)=>handler=args.at(-1)},posRegister:require('../lib/pos-register.js'),regDay:r=>r,q:async(sql,args)=>{queries.push({sql,args});if(sql.includes('FROM pos_registers'))return {rows:[]};return {rows:sql.includes('GROUP BY 1')?[{mid:'new',at:new Date('2026-10-16T04:00Z')}]:[row('1','2026-10-16T04:00Z','CAFE',{member_id:'new'}),row('2','2026-10-16T04:00Z','BAR')]};}};
 const start=source.indexOf("app.get('/api/admin/analytics'"),hs=source.indexOf('/* 營業日一律依開帳日（KK 12/19）');
 vm.createContext(ctx);vm.runInContext(source.slice(hs,source.indexOf('async function ordersOfDay(',hs)),ctx);
 vm.runInContext(source.slice(start,source.indexOf('/* 查單：某營業日的全部單',start)),ctx);
 await handler({auth:{brands:['CAFE']},query:{from:'2026-10-16',to:'2026-10-16'}},{json:d=>result=d});
 const oq=queries.find(x=>x.sql.includes("FROM table_orders WHERE status<>'void'"));   /* 營業日依開帳日（KK 12/19）：撈單時間窗前後各多 2 天，再依開帳日過濾 */
 assert.equal(oq.args[0].toISOString(),'2026-10-13T19:00:00.000Z');assert.equal(oq.args[1].toISOString(),'2026-10-18T19:00:00.000Z');assert.equal(result.orders,1);assert.equal(result.customers.new_members,1);
});
test('analytics route returns HTTP 400 for invalid ranges before querying the database',async()=>{
 const source=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
 const app=require('express')();let queries=0;
 const ctx=vm.createContext({app,tableOrders:T,console:{error(){}},auth:(req,res,next)=>{req.auth={brands:['CAFE']};next();},adminOnly:(req,res,next)=>next(),requireDb:(req,res,next)=>next(),posRegister:require('../lib/pos-register.js'),regDay:r=>r,q:async()=>{queries++;throw Error('database unavailable');}});
 const wrapStart=source.indexOf('const wrap = fn =>');
 vm.runInContext(source.slice(wrapStart,source.indexOf("app.post('/api/twilio/events/status'",wrapStart)),ctx);
 const start=source.indexOf("app.get('/api/admin/analytics'"),hs=source.indexOf('/* 營業日一律依開帳日（KK 12/19）');
 vm.runInContext(source.slice(hs,source.indexOf('async function ordersOfDay(',hs)),ctx);
 vm.runInContext(source.slice(start,source.indexOf('/* 查單：某營業日的全部單',start)),ctx);
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 try{
  const base=`http://127.0.0.1:${server.address().port}/api/admin/analytics`;
  for(const query of [{from:'bad',to:'2026-10-17'},{from:'2026-02-30',to:'2026-10-17'},{from:'2026-10-18',to:'2026-10-17'}]){
   const response=await fetch(base+'?'+new URLSearchParams(query));
   assert.equal(response.status,400);
   let message;try{T.analyticsRange(query);}catch(e){message=e.message;}
   assert.deepEqual(await response.json(),{error:message});
  }
  assert.equal(queries,0);
  const response=await fetch(base+'?from=2026-10-16&to=2026-10-17');
  assert.equal(response.status,500);assert.deepEqual(await response.json(),{error:'伺服器處理失敗。'});assert.equal(queries,1);
 }finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
});

test('brand middleware admits analytics and both tabs have reachable loaders',()=>{
 const s=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
 const re=vm.runInNewContext(s.match(/const FOOD_API = ([^;]+);/)[1]);assert.equal(re.test('/api/admin/analytics'),true);
 const h=fs.readFileSync(new URL('../public/pos.html',import.meta.url),'utf8'),js=fs.readFileSync(new URL('../public/pos-ops.js',import.meta.url),'utf8');
 // POS 平板：銷量與客群合併成「分析」分頁（上方切換），/admin 仍可各自呼叫 loadProducts／loadCustomers
 assert.match(h,/analytics:tabAnalytics/);assert.match(h,/else if \(TAB === 'analytics'\) loadAnalytics\(\)/);assert.match(h,/\{ id:'analytics', icon:'chart',\s+label:'分析' \}/);
 assert.match(js,/function tabAnalytics\(\)/);assert.match(js,/data-an-kind=/);assert.match(js,/ANALYTICS_KINDS=\[\['products','銷量'\],\['customers','客群'\],\['weekday','星期'\],\['foreign','外國客'\]\]/);
 assert.match(h,/ANALYTICS_SUBS = \{ products:1, customers:1, weekday:1, foreign:1 \}/);
 for(const fn of ['Products','Customers'])assert.match(js,new RegExp('function load'+fn+'\\('));
});
test('sales charts and tables show category labels, never raw cat codes',()=>{
 const js=fs.readFileSync(new URL('../public/pos-ops.js',import.meta.url),'utf8');
 assert.match(js,/const cats=\(d\.categories\|\|\[\]\)\.slice\(0,8\)\.map\(r=>\[catLabel\(r\.cat\)/);
 assert.match(js,/const catQty=\(d\.categories\|\|\[\]\)\.slice\(0,8\)\.map\(r=>\[catLabel\(r\.cat\)/);
 assert.match(js,/BRAND_LABEL\[i\.venue\]\|\|i\.venue,catLabel\(i\.cat,i\.venue\)/);   // 12/6 依品項店別取分類名
 assert.match(js,/\(d\.categories\|\|\[\]\)\.map\(r=>\[catLabel\(r\.cat\),r\.qty/);
 assert.doesNotMatch(js,/\.map\(r=>\[r\.cat,/);
});

test('analytics shows current menu name for renamed item id so past sales stay on the new name', () => {
  const order = { id: 'r1', paid_at: new Date('2026-10-16T04:00:00Z'), status: 'paid', table_no: 'A1', amount: 150, items: [{ item_id: 'm_9tbo1gu8', zh: '無花果核桃蜂蜜奶油貝果', venue: 'CAFE', qty: 2, price: 150, cat: 'BREAD' }] };
  const d = T.analyticsSummary([order], { venues: ['CAFE'], names: { m_9tbo1gu8: '無花果半半奶油蜂蜜核桃貝果' } });
  const it = d.items.find(x => x.id === 'm_9tbo1gu8');
  assert.equal(it.zh, '無花果半半奶油蜂蜜核桃貝果');
  assert.equal(it.qty, 2);
});

test('日結熱銷與 CSV 改名後同一 id 顯示現名', () => {
  const order = { id: 'r2', paid_at: new Date('2026-10-16T04:00:00Z'), status: 'paid', table_no: 'A1', amount: 220, payer: { method: 'cash' }, items: [{ item_id: 'm_gtrjyv1o', zh: '抹茶牛乳', venue: 'CAFE', qty: 1, price: 220, cat: 'BEVERAGE' }] };
  const names = { m_gtrjyv1o: '宇治抹茶牛乳' };
  const s = T.salesSummary([order], { now: new Date('2026-10-16T04:00:00Z'), names });
  assert.equal(s.items.find(x => x.zh === '宇治抹茶牛乳').qty, 1);
  assert.ok(!s.items.some(x => x.zh === '抹茶牛乳'));
  const csv = T.salesCsvRows([order], { names });
  assert.equal(csv[1][3], '宇治抹茶牛乳');
});
