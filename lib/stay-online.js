'use strict';

const { randomBytes } = require('node:crypto');
const { ASSIGNED_PLANS, ASSIGNED_SEATS, assignedWindow, assignedPrice, isPeakEntry, firstEntryClosed, taipeiParts } = require('./assigned');
const { HOURS, DAY_CAP, planOf, hoursOf, entryLimit } = require('./stay-pass');
const capacity = require('./stay-capacity');

// Web bookings have a chosen start. Walk-in check-in rules are enforced separately.
function nextOnlineStart(t, plan) {
  if (firstEntryClosed(t)) {
    t = (Math.floor(t / 3600000) + 8 - taipeiParts(t).hour) * 3600000;
    t = entryLimit(t, hoursOf(plan) * 3600000)?.nextOpen ?? t;
  }
  return new Date(t).toISOString();
}

async function quote(db, plan, at, mattress, all = false) {
  const peak = plan !== 'assigned_month' && isPeakEntry(at);
  const closed = plan !== 'assigned_month' && firstEntryClosed(at);
  const now = Date.now();
  async function priceFor(id) {
    const { start, end } = assignedWindow(id, at);
    const limit = id === 'assigned_month' ? null : entryLimit(+start, end - start);
    const status = closed || limit ? null : await capacity.availability(db, id, at, now);
    const reason = closed ? 'ENTRY_CLOSED' : limit ? 'CLEANING_LIMIT' : status.left === 0 ? 'SOLD_OUT' : null;
    const next = closed || limit ? nextOnlineStart(limit?.nextOpen ?? +start, id) : null;
    return {
      plan: id, starts_at: start.toISOString(), ends_at: end.toISOString(), peak,
      price: assignedPrice(id, at), mattress_twd: mattress,
      seats: status?.seats ?? (id === 'assigned_24h' ? DAY_CAP : ASSIGNED_SEATS),
      taken: status?.taken ?? null, left: status?.left ?? 0,
      allowed: !reason, reason, next_open: next,
      next_price: next ? assignedPrice(id, next) : null, next_peak: next ? isPeakEntry(next) : null
    };
  }
  if (!all || plan === 'assigned_month') return priceFor(plan);
  // Only open options need a database round-trip. Keep closed options for the next-time list.
  const options = await Promise.all(HOURS.map(hours => priceFor(planOf(hours))));
  return { ...options.find(p => p.plan === plan), options };
}

async function transaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await capacity.lock(client);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally { client.release(); }
}

// Keep the random capacity token in provider metadata only. A separate single-purpose
// reference on the return URL never grants permission to cancel another user's session.
const cancelKey = ref => 'stay_cancel:' + ref;
async function reserve(pool, plan, at) {
  return transaction(pool, async client => {
    const status = await capacity.availability(client, plan, at);
    if (status.limit || status.left <= 0) return { error: status.limit ? 'CLEANING_LIMIT' : 'SOLD_OUT' };
    const expires = Math.floor(Date.now() / 1000) + 31 * 60;
    const id = randomBytes(24).toString('hex');
    await capacity.hold(client, id, plan, at, expires * 1000);
    return { id, expires, ref: randomBytes(20).toString('hex') };
  });
}

async function release(client, meta) {
  if (!meta.stay_hold) return;
  await capacity.release(client, meta.stay_hold);
  if (meta.cancel_ref) await client.query('DELETE FROM site_content WHERE key=$1', [cancelKey(meta.cancel_ref)]);
}

async function expire(pool, meta) {
  if (meta?.kind !== 'plan' || !meta.stay_hold) return;
  return transaction(pool, client => release(client, meta));
}

async function createCheckout(pool, stripe, options, reservation) {
  if (!reservation) return stripe.checkout.sessions.create(options);
  const metadata = { ...options.metadata, stay_hold: reservation.id, cancel_ref: reservation.ref, stay_pass_v: '2' };
  let session;
  try {
    session = await stripe.checkout.sessions.create({
      ...options, metadata, expires_at: reservation.expires,
      cancel_url: options.cancel_url + '&cancel_ref=' + reservation.ref
    });
    await pool.query('INSERT INTO site_content(key,value,updated_at) VALUES($1,$2,now())',
      [cancelKey(reservation.ref), session.id]);
    return session;
  } catch (error) {
    if (session) await stripe.checkout.sessions.expire(session.id).catch(() => {});
    await expire(pool, metadata);
    throw error;
  }
}

async function cancel(pool, stripe, userId, ref) {
  if (!userId || typeof ref !== 'string' || !/^[a-f0-9]{40}$/.test(ref)) return false;
  const sid = (await pool.query('SELECT value FROM site_content WHERE key=$1', [cancelKey(ref)])).rows[0]?.value;
  if (!sid) return false;
  const session = await stripe.checkout.sessions.retrieve(sid);
  const meta = session.metadata;
  if (meta?.kind !== 'plan' || meta.user_id !== userId || !ASSIGNED_PLANS.includes(meta.plan) ||
      meta.cancel_ref !== ref || !meta.stay_hold || session.payment_status !== 'unpaid') return false;
  // Only a provider-confirmed expiry releases capacity. Payment may win the race.
  const final = session.status === 'open' ? await stripe.checkout.sessions.expire(sid) : session;
  if (final.status !== 'expired' || final.payment_status !== 'unpaid') return false;
  await expire(pool, meta);
  return true;
}

const refundKey = sid => 'stay_rejected:' + sid;

// Must run in the transaction that writes the entitlement and POS order.
// Check idempotency BEFORE inventory. Otherwise the last seat can refund itself on a retry.
async function checkPaid(client, session, at) {
  await capacity.lock(client);
  const { id, metadata: meta } = session;
  const existing = await client.query("SELECT id FROM entitlements WHERE source='stripe' AND source_id=$1", [id]);
  if (existing.rows.length) return 'already';
  const rejected = (await client.query('SELECT value FROM site_content WHERE key=$1', [refundKey(id)])).rows[0];
  if (rejected) return rejected.value;
  await release(client, meta);
  const status = await capacity.availability(client, meta.plan, at);
  // Previously issued 6/12-hour Stripe links keep their original cleaning and price terms.
  const oldLink = !meta.stay_pass_v && ['assigned_6h', 'assigned_12h'].includes(meta.plan);
  if ((oldLink || !status.limit) && status.left > 0) return 'ok';
  // Persist the decision across webhook/return retries, even if a seat becomes free later.
  await client.query("INSERT INTO site_content(key,value,updated_at) VALUES($1,'refund',now())", [refundKey(id)]);
  return 'refund';
}

async function refundRejected(pool, stripe, session) {
  const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
  if (!intent || !stripe) throw new Error('Missing payment for rejected booking');
  await stripe.refunds.create({ payment_intent: intent, metadata: { reason: 'assigned-seats-full' } },
    { idempotencyKey: 'stay-rejected-' + session.id });
  await pool.query("UPDATE site_content SET value='refunded',updated_at=now() WHERE key=$1", [refundKey(session.id)]);
}

module.exports = { quote, reserve, createCheckout, expire, cancel, checkPaid, refundRejected };
