'use strict';

const space = require('./pos-space');
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

// 補登已用畢的三樓單次票。補登時間不是到離場時間，不改訂單、發票、門禁或會員權益。
async function completePrepaid(pool, { entries, reason, actor }) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 50 ||
      typeof reason !== 'string' || !reason.trim() || reason.length > 200 || !actor ||
      !entries.every(e => e && typeof e.id === 'string' && /^ts_[a-z0-9]+$/.test(e.id) &&
        typeof e.order_id === 'string' && /^to_[a-z0-9]+$/.test(e.order_id) &&
        typeof e.updated_at === 'string' && Number.isFinite(Date.parse(e.updated_at))) ||
      new Set(entries.map(e => e.id)).size !== entries.length ||
      new Set(entries.map(e => e.order_id)).size !== entries.length) {
    fail(400, '請逐筆指定入場單、原訂單及更新時間，並填寫補登原因。');
  }
  const expected = new Map(entries.map(e => [e.id, e]));
  const ids = [...expected.keys()];
  const conflict = () => fail(409, '單據狀態或付款明細已變更，整批未補登，請重新核對。');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const sessions = (await client.query(
      `SELECT id,table_no,items,space,updated_at FROM table_sessions
       WHERE id=ANY($1) AND venue='STAY' AND status='open' ORDER BY id FOR UPDATE`, [ids])).rows;
    if (sessions.length !== ids.length) conflict();
    const orders = (await client.query(
      `SELECT id,session_id,table_no,items,payer,amount,status,paid_at FROM table_orders
       WHERE session_id=ANY($1) ORDER BY id FOR UPDATE`, [ids])).rows;
    if (orders.length !== ids.length) conflict();
    const bySession = new Map(orders.map(o => [o.session_id, o]));
    for (const s of sessions) {
      const e = expected.get(s.id), sp = s.space, o = bySession.get(s.id);
      if (+new Date(s.updated_at) !== Date.parse(e.updated_at) ||
          sp?.prepaid !== true || sp.online !== true || sp.in_at || sp.out_at || sp.completed_used ||
          sp.seat || sp.pos_reserved || space.isAssignedSession(s) ||
          !o || o.id !== e.order_id || o.table_no !== s.table_no || o.status !== 'done' ||
          !o.paid_at || !(o.amount > 0) || o.payer?.online !== true ||
          o.payer.method !== 'stripe' || o.payer.online_refund) conflict();
      // 舊票明細的票面單價可能與實收不同。只比對原付款明細，不依現行價重算。
      for (const lines of [s.items, o.items]) {
        const item = lines?.[0];
        if (lines?.length !== 1 || !item || item.cancelled || item.venue !== 'STAY' ||
            item.space_role !== 'plan' || item.item_id !== space.STAY_PLAN_ITEMS.day_4h ||
            item.order_id !== o.id || item.qty !== 1 || !item.line || item.line !== s.items[0].line) conflict();
      }
    }
    const completed = { at: new Date().toISOString(), by: actor, reason: reason.trim() };
    const result = await client.query(
      `UPDATE table_sessions SET status='closed', updated_at=now(), space=space || $2::jsonb
       WHERE id=ANY($1) AND venue='STAY' AND status='open'`,
      [ids, JSON.stringify({ prepaid: false, completed_used: completed })]);
    if (result.rowCount !== ids.length) conflict();
    await client.query('COMMIT');
    return { count: ids.length, amount: orders.reduce((n, o) => n + Number(o.amount), 0) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { completePrepaid };
