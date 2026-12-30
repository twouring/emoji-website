'use strict';

// Both identifiers come from verified sessions. A member link carries no role or credential.
const posMcp = require('./pos-mcp');
const { canEditContent } = require('./menu-content');

async function init(q) {
  // pool.query can switch connections. Keep the transaction lock and DDL in one statement.
  await q(`DO $init$
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('pos_member_links:init'));
      CREATE TABLE IF NOT EXISTS pos_member_links (
        venue TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        staff_id TEXT NOT NULL REFERENCES pos_staff(id) ON DELETE CASCADE,
        PRIMARY KEY (user_id, venue),
        UNIQUE (staff_id, venue)
      );
      CREATE OR REPLACE FUNCTION revoke_pos_member_links() RETURNS trigger AS $fn$
        BEGIN
          DELETE FROM pos_member_links WHERE staff_id = OLD.id;
          RETURN NEW;
        END
      $fn$ LANGUAGE plpgsql;
      CREATE OR REPLACE TRIGGER revoke_pos_member_links
        AFTER UPDATE OF active, pin, venues ON pos_staff
        FOR EACH ROW WHEN (OLD.active IS DISTINCT FROM NEW.active
                        OR OLD.pin IS DISTINCT FROM NEW.pin
                        OR OLD.venues IS DISTINCT FROM NEW.venues)
        EXECUTE FUNCTION revoke_pos_member_links();
    END
  $init$`);
}

const validScope = (userId, venue) => typeof userId === 'string' && userId.trim() &&
  Object.values(posMcp.VENUES).includes(venue);

// posStaff.staffBrands treats a null or empty list as all venues.
const staffInVenue = `s.active AND (s.venues IS NULL OR s.venues = '' OR EXISTS (
  SELECT 1 FROM unnest(string_to_array(s.venues, ',')) AS v(code) WHERE upper(trim(v.code)) = $2
))`;

async function resolve(q, userId, venue) {
  if (!validScope(userId, venue)) return null;
  const { rows } = await q(`SELECT s.id, s.name, s.role
    FROM pos_member_links l JOIN pos_staff s ON s.id = l.staff_id
    WHERE l.user_id = $1 AND l.venue = $2 AND ${staffInVenue}`, [userId, venue]);
  return rows[0] || null;
}

const error = (status, message) => ({ status, data: { error: message } });
const result = (venue, staff) => ({
  status: 200,
  data: { linked: !!staff, id: staff?.id ?? null, can_edit: canEditContent(staff?.role), venue },
});

async function manage({ q, userId, venue, action, pin, staffByPin }) {
  if (!validScope(userId, venue)) return error(403, '無法確認會員或店別。');
  if (action !== 'link' && pin != null) return error(400, '只有首次配對需要員工識別碼。');
  if (action === 'status') return result(venue, await resolve(q, userId, venue));
  if (action === 'unlink') {
    await q('DELETE FROM pos_member_links WHERE user_id = $1 AND venue = $2', [userId, venue]);
    return result(venue, null);
  }
  if (action !== 'link') return error(400, '不支援此配對操作。');
  const lock = posMcp.pinLocked(venue);
  if (lock) return error(429, `員工識別碼錯誤太多次，請 ${lock} 分鐘後再試。`);
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return error(400, '請輸入本人 4 位數員工識別碼。');

  const expected = await staffByPin(pin, venue);
  const rejected = () => {
    posMcp.pinFail(venue);
    return error(403, '無法驗證這間店的員工識別碼。');
  };
  if (!expected?.id) return rejected();

  // Recheck the unique active PIN match under row lock. Concurrent staff changes
  // either invalidate this attempt or revoke its link in the update's trigger.
  const { rows } = await q(`WITH matches AS (
      SELECT s.id, s.role FROM pos_staff s
      WHERE s.pin = $3 AND ${staffInVenue} ORDER BY s.id FOR UPDATE
    ), added AS (
      INSERT INTO pos_member_links (user_id, venue, staff_id)
      SELECT $1, $2, id FROM matches WHERE id = $4 AND (SELECT count(*) FROM matches) = 1
      ON CONFLICT DO NOTHING RETURNING staff_id
    )
    SELECT m.id, m.role, a.staff_id IS NOT NULL AS inserted
    FROM matches m LEFT JOIN added a ON a.staff_id = m.id`, [userId, venue, pin, expected.id]);
  if (rows.length !== 1 || rows[0].id !== expected.id) return rejected();
  // Only an identical existing pair is idempotent. Never transfer either side implicitly.
  const staff = rows[0].inserted ? rows[0] : await resolve(q, userId, venue);
  if (staff?.id !== expected.id) return error(409, '會員或員工已有其他配對，請先解除原配對。');
  posMcp.pinOk(venue);
  return result(venue, staff);
}

module.exports = { init, resolve, manage };
