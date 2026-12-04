'use strict';
const orders=require('./table-orders');
// Immutable submission identity follows ticket through split payments and table moves.
// Unsubmitted counter/prepaid lines become one fallback job at persisted payment.
function jobsOf(sources){
 const jobs=new Map();
 for(const s of sources){
  if(s.status==='void')continue;
  for(const l of s.items||[]){
   if(l.cancelled||l.song||l.tip||orders.MenuLib.isRetail(l))continue;   // 點歌、打賞、商店零售品、書籍、空間方案不是餐點，不上出餐單
   const id=l.ticket||(s.session_id?s.id:null);
   if(!id)continue;
   if(!jobs.has(id))jobs.set(id,{id,table_no:s.table_no,status:l.ticket?'placed':s.status,placed_at:l.placed_at||s.paid_at||new Date().toISOString(),items:[]});
   const j=jobs.get(id);if(!j.items.some(x=>x.line===l.line)){
    const {guest,...line}=l;j.items.push(line);
   }
  }
 }
 return [...jobs.values()].flatMap(j=>{
  const venues=[...new Set(j.items.map(l=>l.venue))];
  if(venues.length<2)return [{...j,amount:orders.sum(j.items)}];
  return venues.map(venue=>{const items=j.items.filter(l=>l.venue===venue);return {...j,id:j.id+'_'+venue,source_id:j.id,venue,items,amount:orders.sum(items)};});
 });
}
// 帳本夾點餐明細的整桌累計：這桌目前所有未取消品項（含已結的，不含預收抵扣行）＋三點水服務費；人數取開桌時登記
function tableTotal(session,now=Date.now()){
 if(!session||orders.isTakeout(session.table_no))return null;
 const lines=(session.items||[]).filter(l=>!l.cancelled&&l.credit_of==null&&!l.prepay&&!orders.isDraft(l));   /* 客人還沒送出的草稿不算（KK 12/4：明細沒列品項、金額卻含未送單） */
 if(!lines.length)return null;
 const amount=orders.sum(lines),sc=orders.MenuLib.serviceCharge(lines,{takeout:false,now});
 const service=sc?sc.amount:0;
 return {amount,service,total:amount+service,count:lines.reduce((a,l)=>a+(Number(l.qty)||0),0),party:orders.partySize?orders.partySize(session.party_votes):null};
}
async function enqueue(query,sources){
 for(const job of jobsOf(sources))await query('INSERT INTO pos_kitchen_print_jobs(id,job) VALUES($1,$2) ON CONFLICT (id) DO NOTHING',[job.id,JSON.stringify(job)]);
}
// 結帳即收單會把單標 done（外帶送單後馬上收款很常見），還沒認領的列印工作仍要印出來；工作只認領一次，不會重印
async function claim(query,id,venues,actor,operator){
 const row=(await query('SELECT job FROM pos_kitchen_print_jobs WHERE id=$1',[id])).rows[0];
 if(!row||!orders.orderOwnedByVenues(row.job,venues))return null;
 const sources=(await query(`SELECT s.id,NULL::text AS session_id,s.table_no,'placed'::text AS status,s.items,NULL::timestamptz AS paid_at
 FROM table_sessions s WHERE s.status='open' AND EXISTS (SELECT 1 FROM jsonb_array_elements(s.items) l WHERE l->>'ticket'=$1 AND COALESCE(l->>'order_id','')='')
 UNION ALL SELECT o.id,o.session_id,o.table_no,o.status,o.items,o.paid_at
 FROM table_orders o WHERE o.status IN ('paid','ready','done') AND (o.id=$1 OR EXISTS (SELECT 1 FROM jsonb_array_elements(o.items) l WHERE l->>'ticket'=$1))`,[row.job.source_id||id])).rows;
 const filtered=sources.map(s=>({...s,items:(s.items||[]).filter(l=>!l.served_at&&!l.cancelled&&(s.session_id||!l.order_id)&&(!row.job.venue||l.venue===row.job.venue))}));
 const found=jobsOf(filtered).find(j=>j.id===(row.job.source_id||id));
 const current=found?{...found,id,...(row.job.source_id?{source_id:row.job.source_id,venue:row.job.venue}:{})}:null;
 if(current&&!orders.orderOwnedByVenues(current,venues))return null;
 if(current&&!orders.isTakeout(current.table_no)){
  try{const jv=current.venue||(current.items||[]).map(l=>l.venue).find(Boolean)||null;
   // 在咖啡帳本夾只核對本次送出的餐點；三點水保留整桌累計與服務費。
   if(jv==='BAR'){
    const rows=(await query(`SELECT table_no,venue,items,party_votes FROM table_sessions WHERE status='open' AND table_no=$1 ORDER BY created_at DESC`,[current.table_no])).rows;
    const s=rows.find(r=>!r.venue||r.venue===jv)||null;const t=tableTotal(s);if(t)current.table_total=t;
   }
  }catch(e){/* 累計只是明細附帶資訊，查不到就只印本次 */}
 }
 const hit=(await query('UPDATE pos_kitchen_print_jobs SET claimed_at=now(),actor=$2,operator_id=$3,job=$4 WHERE id=$1 AND claimed_at IS NULL RETURNING job',[id,actor,operator||null,JSON.stringify(current||{...row.job,items:[]})])).rows[0];
 return {claimed:!!hit&&!!current,...(hit&&current?{job:current}:{})};
}
module.exports={jobsOf,enqueue,claim,tableTotal};
