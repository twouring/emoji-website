'use strict';

// Shared by Web, POS and kiosk. Mutations run on the caller's transaction client.
const pos = require('./pos-space');
const pass = require('./stay-pass');
const { ASSIGNED_PLANS, assignedWindow } = require('./assigned');
const HOUR = 3600000, HISTORY = 38 * HOUR + 15 * 60000;
const seatCode = /^S(?:[1-9]|10)$/;
function fail(code, message, status = 409) {
  throw Object.assign(new Error(message), { code, status });
}
function time(value) {
  const t = +new Date(value);
  if (!Number.isSafeInteger(t) || t <= 0) fail('INVALID_TIME', '時間不正確。', 400);
  return t;
}
async function lock(client) {
  for (const key of ['space:STAY', 'assigned-seats']) {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
  }
}

async function settings(db) {
  const key = pos.contentKey('STAY');
  const { rows } = await db.query('SELECT key,value FROM site_content WHERE key=ANY($1::text[])', [[key]]);
  const cfg = pos.normalizeSettings(rows.find(r => r.key === key)?.value, 'STAY');
  if (cfg.mode !== 'space') fail('SPACE_UNAVAILABLE', '目前暫停空間服務。');
  return cfg;
}

// A lease contains no account, payment or personal information. Only the website
// creates/releases it. Kiosk's read-only public-schema grants do not change.
const prefix = 'stay:pass-hold:';
async function hold(client, id, plan, entryAt, expiresAt) {
  if (!/^[a-f0-9]{32,128}$/i.test(id) || !ASSIGNED_PLANS.includes(plan)) {
    fail('INVALID_HOLD', '預約資料不正確。', 400);
  }
  const { start, end } = assignedWindow(plan, entryAt);
  const value = JSON.stringify({plan, start: start.toISOString(), end: end.toISOString(), expires: new Date(time(expiresAt)).toISOString()});
  await client.query("DELETE FROM site_content WHERE CASE WHEN key LIKE 'stay:pass-hold:%' THEN (value::jsonb->>'expires')::timestamptz <= now() ELSE false END");
  await client.query('INSERT INTO site_content(key,value) VALUES ($1,$2)', [prefix + id, value]);
}
async function release(client, id) {
  if (id) await client.query('DELETE FROM site_content WHERE key=$1', [prefix + id]);
}

// Keep expired single-use bookings linked to their checkout over the full ticket
// plus cleaning interval. Unconfirmed seats must survive even a missed cleaning.
async function sessions(db, now) {
  const result = await db.query(`
    SELECT s.id,s.table_no,s.venue,s.status,
      CASE WHEN s.space IS NOT NULL THEN jsonb_build_object(
        'in_at',s.space->'in_at','out_at',s.space->'out_at','seat',s.space->'seat',
        'kiosk_entered_at',s.space->'kiosk_entered_at','pos_entered_at',s.space->'pos_entered_at',
        'kiosk_hold_until',s.space->'kiosk_hold_until',
        'cleaned_at',s.space->'cleaned_at','cleaning_required',s.space->'cleaning_required',
        'stay_pass_v',s.space->'stay_pass_v','ends_at',s.space->'ends_at',
        'assigned',s.space->'assigned','headcount',s.space->'headcount','prepaid',s.space->'prepaid'
      ) END AS space,
      (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'venue',l->'venue','item_id',l->'item_id','space_role',l->'space_role','space_minutes',l->'space_minutes',
        'qty',l->'qty','stay_hour',l->'stay_hour','line',l->'line','part_of',l->'part_of'
      )), '[]'::jsonb) FROM jsonb_array_elements(s.items) l
        WHERE l->>'space_role' IS NOT NULL AND COALESCE(l->>'cancelled','false')='false'
          AND NULLIF(l->>'credit_of','') IS NULL) AS items,
      COALESCE(NULLIF(s.space->>'entitlement',''), (
        SELECT e.id FROM table_orders o JOIN entitlements e
          ON e.source='stripe' AND e.source_id=o.payer->>'stripe_session'
        WHERE o.session_id=s.id AND o.status<>'void' AND e.plan LIKE 'assigned_%'
        LIMIT 1
      )) AS entitlement_id
    FROM table_sessions s
    WHERE s.venue='STAY' AND (s.status='open' OR
      NULLIF(s.space->>'out_at','')::timestamptz > $1::timestamptz OR
      ((s.space->>'cleaning_required'='true' OR s.space->>'stay_pass_v'='2')
        AND s.space->>'out_at' IS NOT NULL AND NULLIF(s.space->>'cleaned_at','') IS NULL))`, [new Date(time(now) - HISTORY)]);
  for (const row of result.rows) {
    const sp = row.space;
    if (sp?.seat && row.table_no && sp.seat !== row.table_no)
      fail('SEAT_CONFLICT', '席位資料已異動，請重新確認。');
    const code = sp?.seat || row.table_no;
    if (!seatCode.test(code) && (sp?.seat || /^S/.test(code) ||
        (sp?.in_at && pos.isAssignedSession(row)))) fail('UNKNOWN_SEAT', '無法辨識二樓專屬區的座號。');
  }
  return result.rows;
}

async function reservations(db, from, until, now = Date.now()) {
  const {rows} = await db.query(`
    SELECT id,plan,starts_at,ends_at FROM (
      SELECT id,plan,COALESCE(starts_at,purchased_at) AS starts_at,
        COALESCE(ends_at,purchased_at + CASE plan
          WHEN 'assigned_month' THEN interval '1 month'
          ELSE make_interval(hours => substring(plan from '[0-9]+')::int) END) AS ends_at
      FROM entitlements WHERE plan=ANY($3::text[])
      UNION ALL
      (SELECT key,value::jsonb->>'plan',(value::jsonb->>'start')::timestamptz,(value::jsonb->>'end')::timestamptz
        from site_content WHERE CASE WHEN key LIKE 'stay:pass-hold:%'
          THEN (value::jsonb->>'expires')::timestamptz > $4 ELSE false END
        OFFSET 0)
    ) r WHERE starts_at < $2 AND ends_at > $1`,
    [new Date(time(from) - 14 * HOUR), new Date(until), ASSIGNED_PLANS, new Date(now)]);
  return rows;
}

function blockedSeats(rows, now) {
  const held = new Set();
  for (const s of rows) {
    if (s.status === 'open') held.add(s.table_no);
    const sp = s.space;
    if (sp?.out_at ? pass.cleanUntil(sp) > now : s.status === 'open') held.add(sp?.seat || s.table_no);
  }
  return [...held].filter(code => seatCode.test(code));
}

function maxOverlap(events) {
  let n = 0, peak = 0;
  // An interval ending at entry releases its place before the new one starts.
  for (const [,delta] of events.sort((a,b) => a[0] - b[0] || a[1] - b[1])) {
    n += delta;
    peak = Math.max(peak,n);
  }
  return peak;
}

function available(rows, booked, cfg, now, start, end, excludedId, hours = (end-start)/HOUR, reserved = false) {
  const capacity = cfg.seats.filter(code => seatCode.test(code)).length;
  const until = pass.nextSeatOpening(end);
  const physical = new Map(), completed = new Set(), covered = new Map();
  const daily = new Map();
  const events = [], dayEvents = [];
  function add(list, from, to, stop) {
    if (from < to && from < stop && to > start) list.push([Math.max(start,from),1],[to,-1]);
  }
  for (const s of rows) {
    const sp = s.space;
    const ticket = s.entitlement_id;
    if (sp?.in_at && sp.out_at && ticket) completed.add(ticket);
    const code = sp?.seat || s.table_no;
    if (!seatCode.test(code)) continue;
    let to;
    if (sp?.out_at) {
      to = pass.cleanUntil(sp);
      if (to <= now && s.status === 'open') to = until;
    } else if (s.status === 'open') {
      const minutes = pos.planMinutes(s.items);
      const entered = sp?.in_at ? time(sp.in_at) : now;
      const pending = sp?.kiosk_hold_until ? time(sp.kiosk_hold_until) : 0;
      const due = Math.max(entered + minutes * 60000, pending, sp?.ends_at ? time(sp.ends_at) : 0);
      to = minutes || pending ? pass.nextSeatOpening(Math.max(due,now)) : until;
      // Include an unpaid upgrade and a new kiosk checkout before payment.
      if (minutes === 1440 || (pending && (pending - entered >= 24*HOUR ||
          (s.items || []).some(i => pass.hoursOf(i.item_id) === 24)))) {
        daily.set(ticket || 'physical:'+code, Math.max(due,now+1));
      }
    }
    // All 2F visits share the 24-hour quota. Only public seats consume public inventory.
    if (cfg.seats.includes(code) && to > now && to > (physical.get(code)?.to || 0)) physical.set(code,{to,ticket});
  }
  for (const {to,ticket} of physical.values()) {
    add(events,now,to,until);
    if (ticket) covered.set(ticket, Math.max(covered.get(ticket) || 0,to));
  }
  for (const r of booked) {
    if (r.id === excludedId || (completed.has(r.id) && pass.hoursOf(r.plan))) continue;
    const from = time(r.starts_at), expiry = time(r.ends_at), to = pass.nextSeatOpening(expiry);
    const release = covered.get(r.id);
    if (!release) add(events,from,to,until);
    else {
      add(events,from,Math.min(now,to),until);
      add(events,Math.max(from,release),to,until);
    }
    if (r.plan === 'assigned_24h' && !daily.has(r.id)) add(dayEvents,from,expiry,end);
  }
  for (const expiry of daily.values()) add(dayEvents,now,expiry,end);
  // For a POS-only sale the caller checks the individual seat under the same lock.
  const free = reserved ? 1 : capacity - maxOverlap(events);
  return Math.max(0,hours === 24 ? Math.min(free,pass.DAY_CAP - maxOverlap(dayEvents)) : free);
}

async function snapshot(db, now = Date.now()) {
  const t = time(now), cfg = await settings(db);
  const rows = await sessions(db,t);
  const booked = await reservations(db,t,pass.nextSeatOpening(t + 24*HOUR),t);
  const left = Object.fromEntries(pass.HOURS.map(h => [h, !cfg.max_hours || h <= cfg.max_hours
    ? available(rows,booked,cfg,t,t,t+h*HOUR) : 0]));
  const reservedDay = cfg.reserved_seats?.length
    ? available(rows,booked,cfg,t,t,t+24*HOUR,null,24,true) : 0;
  return {rows,booked,cfg,now:t,blocked:blockedSeats(rows,t),left,reservedDay};
}

async function availability(db, plan, entryAt, now = Date.now()) {
  if (!ASSIGNED_PLANS.includes(plan)) fail('INVALID_PLAN', '不支援此方案。', 400);
  const t = time(now), start = time(entryAt);
  const end = time(assignedWindow(plan, new Date(start)).end);
  const limit = plan === 'assigned_month' ? null : pass.entryLimit(start, end - start);
  const cfg = await settings(db);
  const rows = await sessions(db,t);
  const booked = await reservations(db,start,pass.nextSeatOpening(end),t);
  const total = cfg.seats.filter(code => seatCode.test(code)).length;
  const seats = plan === 'assigned_24h' ? Math.min(total,pass.DAY_CAP) : total;
  const left = cfg.max_hours && pass.hoursOf(plan) > cfg.max_hours ? 0
    : available(rows,booked,cfg,t,start,end);
  return {left,seats,taken:seats-left,limit};
}

function requireSeat(seat, rows, cfg, now) {
  if (!seatCode.test(seat) || !cfg.seats.includes(seat)) fail('INVALID_SEAT','請選擇二樓專屬區的空位。',400);
  if (blockedSeats(rows,now).includes(seat)) fail('SEAT_UNAVAILABLE','座位使用中或待清潔，請重新選位。');
  return seat;
}

async function checkSeat(client, seat, now = Date.now(), sessionId) {
  await lock(client);
  const t = time(now);
  const rows = (await sessions(client,t)).filter(s => !sessionId || sessionId !== s.id);
  return requireSeat(seat,rows,await settings(client),t);
}

async function checkAssigned(client, {seat, now = Date.now(), start = now, end, sessionId,
    entitlementId, unlimited = false, headcount = 1, legacy = false}, reserved = false) {
  await lock(client);
  const t = time(now), begin = time(start), finish = time(end);
  if (finish <= begin || finish <= t) fail('INVALID_TIME','使用時段已失效。');
  if (headcount !== 1) fail('INVALID_HEADCOUNT','二樓專屬區每人一席。',400);
  const hours = (finish-begin)/HOUR;
  if (!unlimited && !legacy) {
    if (!(entitlementId ? pass.ALL_HOURS : pass.HOURS).includes(hours)) fail('INVALID_PLAN','請選擇有效的二樓票券時數。',400);
    if (pass.entryLimit(begin,finish-begin)) fail('CLEANING_LIMIT','配合二樓座位清潔，此時數暫不開放。');
  }
  const cfg = await settings(client);
  if (!unlimited && cfg.max_hours && hours > cfg.max_hours) fail('DURATION_LIMIT','超過可使用時數。');
  const all = await sessions(client,t);
  const rows = all.filter(s => !sessionId || s.id !== sessionId);
  // Explicit POS call only. Public inputs (including a field named "reserved")
  // cannot opt into the separate list. Recheck settings inside the transaction.
  requireSeat(seat,rows,reserved ? {seats:cfg.reserved_seats || []} : cfg,t);
  const own = entitlementId || (sessionId && all.find(s => s.id === sessionId)?.entitlement_id);
  if (own && rows.some(r => r.entitlement_id === own && r.status === 'open' &&
      r.space && !r.space.out_at && (r.space.in_at || r.space.prepaid))) {
    fail('ENTITLEMENT_IN_USE','此票已登記入場，請重新確認。');
  }
  const booked = await reservations(client,t,pass.nextSeatOpening(finish),t);
  if (own && !unlimited && rows.some(r => r.entitlement_id === own && r.space?.in_at && r.space.out_at)) {
    fail('ENTITLEMENT_USED','此票已使用。');
  }
  if (!available(rows,booked,cfg,t,t,finish,own,unlimited ? 0 : hours,reserved)) {
    fail('ASSIGNED_FULL',hours === 24 ? '24 小時票名額已滿。' : '二樓專屬區已滿，請改選其他時段。');
  }
  return seat;
}
module.exports = { sessions, reservations, available, availability, lock, hold, release,
  snapshot, checkAssigned, checkSeat, blockedSeats };
