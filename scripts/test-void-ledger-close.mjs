import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url),tableOrders=require('../lib/table-orders');
const source=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
async function close(items,venue='BAR'){
 let route,checked=false;
 const client={async query(sql){if(sql.startsWith('SELECT * FROM pos_registers'))return {rows:[{id:'r',venue,opened_at:'2020-01-01',closed_at:null}]};if(sql.startsWith('SELECT id,items FROM table_orders'))return {rows:[{id:'o',items}]};return {rows:[]};},release(){}};
 const ctx={app:{post:(p,...h)=>route=h.at(-1)},auth:0,adminOnly:0,requireDb:0,wrap:f=>f,loadOpenRegister:async()=>({id:'r'}),pool:{connect:async()=>client},regDay:x=>x,tableOrders,openTablesBlockingClose:async()=>{checked=true;return ['A1'];}};
 const start=source.indexOf("app.post('/api/admin/registers/:id/close'");vm.runInNewContext(source.slice(start,source.indexOf('\n}));',start)+6),ctx);
 const res={status(n){this.code=n;return this},json(b){this.body=b;return this}};await route({body:{}},res);return {res,checked};
}
test('關帳與作廢以實際計入品項的品牌判斷，忽略預收抵扣與取消行',async()=>{
 const x=await close([{venue:'CAFE',credit_of:'x'},{venue:'CAFE',cancelled:true},{venue:'BAR'}]);assert.equal(x.res.code,409);assert.match(x.res.body.error,/尚未完成作廢/);assert.equal(x.checked,false);
 const y=await close([{venue:'CAFE',credit_of:'x'},{venue:'BAR'}],'CAFE');assert.equal(y.checked,true);
});
test('退款單的實際品牌不明或多品牌時保守阻擋關帳',async()=>{
 for(const items of [[{venue:'BAR'},{}],[{venue:'BAR'},{venue:'CAFE'}],[]]){const x=await close(items);assert.equal(x.checked,false);assert.match(x.res.body.error,/尚未完成作廢/);}
});
