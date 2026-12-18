import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{normalizeTickets,selectTicket,ticketPrice,publicTickets,normalizeCoupons,discountPrice,normalizeTax,taxPrice}=require('../lib/event-tickets');
test('ticket types reject invalid inventory, prices, dates and closed sales',()=>{
 const value={id:'t_one',name:'General',price_twd:800,capacity:10,active:true};
 const hidden=normalizeTickets([{...value,hidden:true,unlock_code:'ACCESS',flexible_price:true,minimum_twd:100}]);
 assert.equal(publicTickets(hidden).length,0);assert.equal(publicTickets(hidden,'ACCESS')[0].unlock_code,undefined);
 assert.throws(()=>selectTicket(hidden,'t_one'),/解鎖碼/);assert.equal(selectTicket(hidden,'t_one',Date.now(),'ACCESS').id,'t_one');
 assert.equal(ticketPrice(hidden[0],200),200);assert.throws(()=>ticketPrice(hidden[0],99),/最低票價/);
 const coupons=normalizeCoupons([{code:'EARLY',type:'percent',value:20,max_uses:2,active:true}]);assert.equal(discountPrice(coupons,'early',105).price,84);assert.throws(()=>discountPrice(coupons,'invalid',100),/無效/);assert.equal(discountPrice(normalizeCoupons([{code:'FREE',type:'fixed',value:1000,max_uses:0,active:true}]),'FREE',100).price,0);
 const tickets=normalizeTickets([value]);assert.equal(selectTicket(tickets,'t_one').price_twd,800);
 assert.throws(()=>normalizeTickets([{...value,price_twd:0.1}]),/整數/);
 assert.throws(()=>normalizeTickets([value,value]),/重複/);
 assert.throws(()=>selectTicket(tickets,'other'),/票種/);
 assert.throws(()=>selectTicket(normalizeTickets([{...value,opens_at:'2100-01-01T00:00:00Z'}]),'t_one'),/銷售期間/);
 assert.throws(()=>normalizeTickets([{...value,opens_at:'2100-01-01',closes_at:'2000-01-01'}]),/截止/);
});
test('ticket types persist attendees per unit and reject invalid group-size multipliers',()=>{
 const basic={id:'t_group',name:'三人同行票',price_twd:1000,capacity:20,active:true};
 assert.equal(normalizeTickets([basic])[0].attendees_per_unit,1,'既有單人票預設每組一位');
 assert.equal(normalizeTickets([{...basic,attendees_per_unit:3}])[0].attendees_per_unit,3,'同行票保存每組實際入場人數');
 assert.throws(()=>normalizeTickets([{...basic,attendees_per_unit:0}]),/每組入場人數/);
 assert.throws(()=>normalizeTickets([{...basic,attendees_per_unit:1.5}]),/每組入場人數/);
});
test('per-ticket fixed coupons discount every admitted seat',()=>{
 const c=normalizeCoupons([{code:'kol',type:'fixed',value:50,max_uses:0,active:true,per_ticket:true},{code:'ONCE',type:'fixed',value:50,max_uses:0,active:true},{code:'PCT',type:'percent',value:10,max_uses:0,active:true,per_ticket:true}]);
 assert.equal(c[0].per_ticket,true);assert.equal(c[1].per_ticket,false);assert.equal(c[2].per_ticket,false);
 assert.equal(discountPrice(c,'KOL',300,Date.now(),1).price,250);
 assert.equal(discountPrice(c,'KOL',600,Date.now(),2).price,500);
 const group=discountPrice(c,'KOL',1000,Date.now(),3);assert.equal(group.price,850);assert.equal(group.coupon.discount_twd,150);assert.equal(group.coupon.seats,3);
 assert.equal(discountPrice(c,'KOL',100,Date.now(),5).price,0);
 assert.equal(discountPrice(c,'ONCE',1000,Date.now(),3).price,950);
 assert.equal(discountPrice(c,'PCT',1000,Date.now(),3).price,900);
 assert.equal(discountPrice(c,'KOL',300).price,250);
 assert.throws(()=>normalizeCoupons([{code:'BAD',type:'fixed',value:50,max_uses:0,active:true,per_ticket:'yes'}]),/每張折抵/);
});
test('tax is added after discounts with an auditable TWD breakdown',()=>{
 const tax=normalizeTax({enabled:true,name:'營業稅',rate_bps:500}),price=discountPrice(normalizeCoupons([{code:'SAVE',type:'fixed',value:100,max_uses:0,active:true}]),'SAVE',1000).price,out=taxPrice(tax,price);
 assert.deepEqual(out,{price:945,tax:{name:'營業稅',rate_bps:500,taxable_twd:900,tax_twd:45,total_twd:945}});
 assert.deepEqual(normalizeTax({enabled:false,name:'ignored',rate_bps:999}),{enabled:false,name:'',rate_bps:0});
 assert.throws(()=>normalizeTax({enabled:true,name:'',rate_bps:500}),/稅金/);assert.throws(()=>normalizeTax({enabled:true,name:'VAT',rate_bps:10001}),/稅率/);
});
test('every event uses ticket types: default ticket, at least one ticket, single-ticket auto select',()=>{
 const {defaultTicket,lowestTicketPrice}=require('../lib/event-tickets');
 const d=normalizeTickets([defaultTicket(150)]);
 assert.equal(d[0].id,'t_default');assert.equal(d[0].name,'一般票');assert.equal(d[0].price_twd,150);assert.equal(d[0].minimum_twd,150);assert.equal(d[0].capacity,0);
 assert.equal(defaultTicket(-5).price_twd,0);assert.equal(defaultTicket('x').price_twd,0);
 assert.deepEqual(normalizeTickets([]),[],'沒有票種＝尚未開賣，允許清空');
 assert.equal(selectTicket(d,undefined).id,'t_default');
 const two=normalizeTickets([defaultTicket(150),{id:'t_vip',name:'VIP',price_twd:500,capacity:0,active:true}]);
 assert.throws(()=>selectTicket(two,undefined),/請選擇有效票種/);
 assert.equal(lowestTicketPrice(two),150);assert.equal(lowestTicketPrice([]),0);
});
test('Offer.validFrom：公開票種最早開賣時間優先，否則活動建立時間；ISO 8601 +08:00，無資料不編造',()=>{
 const {offerValidFrom}=require('../lib/event-tickets');
 const tickets=[{id:'t_a',active:true,hidden:false,opens_at:'2026-11-20T04:00:00.000Z'},{id:'t_b',active:true,hidden:false,opens_at:'2026-11-10T16:00:00.000Z'},{id:'t_h',active:true,hidden:true,opens_at:'2026-11-01T00:00:00.000Z'},{id:'t_off',active:false,hidden:false,opens_at:'2026-10-01T00:00:00.000Z'}];
 assert.equal(offerValidFrom(tickets,'2026-09-01T00:00:00Z'),'2026-11-11T00:00:00+08:00','只看啟用且公開的票種');
 assert.equal(offerValidFrom([{id:'t_default',active:true,hidden:false,opens_at:null}],new Date('2026-12-01T03:04:05Z')),'2026-12-01T11:04:05+08:00','沒有開賣時間用建立時間');
 assert.equal(offerValidFrom([{id:'t_default',active:true,opens_at:null}],'2026-12-01T03:04:05.000Z'),'2026-12-01T11:04:05+08:00','字串建立時間');
 assert.equal(offerValidFrom([{id:'t_default',active:true,opens_at:null}],undefined),'','沒有任何時間就不輸出');
 assert.match(offerValidFrom([],new Date()),/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/);
});
