'use strict';

// All calls which modify seats run inside the caller's sale transaction.
const pos = require('./pos-space');
const pass = require('./stay-pass');
const capacity = require('./stay-capacity');
const HOUR = 3600000;
const fail = message => { throw Object.assign(new Error(message), { status: 409 }); };

function validateTicket(ticket, now) {
  const id = ticket?.item_id || ticket?.id;
  const hours = pass.hoursOf(id), peak = pass.isPeakEntry(now);
  if (!pass.HOURS.includes(hours) || id !== pass.itemId(hours,peak) || ticket.space_minutes !== hours*60 ||
      ticket.venue !== 'STAY' || ticket.space_role !== 'plan' || ticket.custom_price ||
      ticket.price !== pass.price(hours,peak) || ticket.published === false)
    fail('時段或票價已變動，請重新選擇二樓票種。');
  if (pass.entryLimit(now,hours*HOUR)) fail('配合二樓清潔，這個時數目前不開放，請重新選擇。');
  return hours;
}

async function checkSale(client, session, lines, now) {
  if (session.venue !== 'STAY' || !session.space || !pos.isAssignedSession(session) ||
      !pos.planLines(lines).length || session.space.out_at) return;
  if (session.space.kiosk_hold) fail('自助機有付款進行中，請先完成或取消。');
  const s = session.space, first = pos.planLines(session.items)[0];
  const seat = s.seat || session.table_no;
  if (!first || s.prepaid || pos.headcountOf(s,session.items)!==1 || first.qty!==1)
    fail('請重新確認二樓入場單及席位。');
  if (!s.in_at && first.item_id !== pos.STAY_PLAN_ITEMS.assigned_month) validateTicket(first,now);
  const start = s.in_at ? Date.parse(s.in_at) : now;
  const hours = pos.planMinutes(session.items)/60;
  await capacity.checkAssigned(client,{seat,now,start,sessionId:session.id,entitlementId:s.entitlement,
    end:start+(hours || 24)*HOUR, unlimited:!hours},s.pos_reserved === true);
}

async function reserveExtension(client, s, next, now) {
  if (s.space.kiosk_hold) fail('自助機有付款進行中，請先完成或取消。');
  const start = Date.parse(s.space.in_at), hours = pos.planMinutes(next)/60;
  if (!s.space.in_at || !pass.HOURS.includes(hours) || pass.entryLimit(start,hours*HOUR))
    fail('配合二樓清潔，無法延長至此時段。');
  await capacity.checkAssigned(client,{seat:s.space.seat || s.table_no,now,start,end:start+hours*HOUR,
    sessionId:s.id,entitlementId:s.space.entitlement},s.space.pos_reserved === true);
}

async function move(client, session, to, moveId) {
  if (session.space.out_at || session.space.kiosk_hold) fail('離場或付款中不能換位。');
  await capacity.lock(client);
  const now = Date.now();
  await capacity.checkSeat(client,to,now,session.id);
  if (!session.space.in_at) return;
  const seat = session.space.seat || session.table_no;
  const record = {seat,move_only:true,cleaning_required:true,out_at:new Date(now).toISOString()};
  await client.query("INSERT INTO table_sessions (id,table_no,status,venue,space,items) VALUES ($1,$2,'closed','STAY',$3,'[]')",
    [moveId,seat,JSON.stringify(record)]);
}

// Bind confirmation to the exact departure visible to the operator. A stale tablet must
// never mark a later occupant's seat as clean, even when the same seat is reused.
async function cleaned(client, { id, seat, out_at }, operator) {
  await capacity.lock(client);
  const row = (await client.query("SELECT table_no,space FROM table_sessions WHERE id=$1 AND venue='STAY' FOR UPDATE NOWAIT",[id])).rows[0];
  const s = row?.space;
  if (!s?.out_at || s.out_at !== out_at || (s.seat || row.table_no) !== seat ||
      pass.cleanUntil(s) !== Infinity || Date.parse(s.out_at) > Date.now()) fail('清潔或退場紀錄已變動，請重新整理。');
  const cleaned_at = new Date().toISOString();
  await client.query('UPDATE table_sessions SET space=$2,updated_at=now() WHERE id=$1',
    [id,JSON.stringify({...s,cleaned_at,cleaned_by:operator})]);
  return {ok:true,seat,cleaned_at};
}

async function prepaid(client, session, seat, now) {
  const s = session.space, first = pos.planLines(session.items)[0];
  const hours = pass.hoursOf(first?.item_id);
  if (!hours || !first.order_id || first.qty!==1 || first.space_minutes!==hours*60) fail('二樓票券資料不符，請重新確認。');
  await capacity.lock(client);
  // Older website sessions link the original entitlement through the paid Stripe order.
  const {rows} = await client.query(`
    SELECT e.id,e.user_id,e.plan,e.starts_at,e.ends_at FROM entitlements e
    JOIN table_orders o ON o.session_id=$1 AND o.id=$2 AND o.status<>'void'
    WHERE e.user_id=$3 AND
      ((e.source='stripe' AND e.source_id=o.payer->>'stripe_session') OR e.id=$4)
    FOR UPDATE OF e`,[session.id,first.order_id,s.member_id,s.entitlement || null]);
  const grant=rows[0];
  if (rows.length!==1 || grant.plan!==pass.planOf(hours) || (s.entitlement && s.entitlement!==grant.id))
    fail('票券已更動，請重新掃描。');
  const start=+new Date(grant.starts_at), end=+new Date(grant.ends_at);
  if (!start || end-start!==hours*HOUR || now<start-15*60000 || now>=end)
    fail('請於預約開始前 15 分鐘至票券到期前報到。');
  const legacy=s.stay_pass_v!==2 && [6,12].includes(hours);
  await capacity.checkAssigned(client,{seat,now,start,end,sessionId:session.id,entitlementId:grant.id,legacy});
  await client.query('UPDATE entitlements SET activated_at=COALESCE(activated_at,$2) WHERE id=$1',[grant.id,new Date(now)]);
  return {...s,assigned:true,entitlement:grant.id,seat,prepaid:false,
    in_at:new Date(start).toISOString(),pos_entered_at:new Date(now).toISOString()};
}

module.exports={validateTicket,checkSale,reserveExtension,move,cleaned,prepaid};
