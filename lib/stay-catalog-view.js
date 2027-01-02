'use strict';

const { HOURS, itemId } = require('./stay-pass');

// The anonymous kiosk reads a restricted view. Expanding menu:STAY alone
// cannot make a new ticket visible. Keep all existing field and row filters.
const open = ['m_stay_space_entry_4_hours', 'm_stay_space_entry_12_hours'];
const list = hours => [...open, ...hours.map(h => itemId(h, false)), ...hours.map(h => itemId(h, true))];
const sqlArray = ids => 'ARRAY[' + ids.map(id => {
  if (!/^m_stay_space_[a-z0-9_]+$/.test(id)) throw Error('Invalid kiosk plan id');
  return "'" + id + "'::text";
}).join(', ') + ']';
const previous = [[6, 12], [2, 4, 6, 8, 10, 12, 14, 24]].map(hours => sqlArray(list(hours)));
const current = sqlArray(list(HOURS));

function expandView(ddl, options) {
  if (!ddl || ddl.includes(current)) return null;
  // Only replace the single, reviewed legacy list. Never reconstruct a view
  // from the menu JSON or silently drop a filter added by an operator.
  const source = previous.find(x => ddl.split(x).length === 2);
  if (!source || !ddl.includes('public.site_content') ||
      !ddl.includes("'menu:STAY'") || !ddl.includes("'pos_mode:STAY'"))
    throw Error('Unexpected kiosk catalog view');
  const flags = options || [];
  if (flags.some(x => !/^(?:security_(?:barrier|invoker)=(?:true|false|on|off)|check_option=(?:local|cascaded))$/.test(x)))
    throw Error('Unexpected kiosk catalog options');
  const withOptions = flags.length ? ' WITH (' + flags.join(', ') + ')' : '';
  return 'CREATE OR REPLACE VIEW kiosk_catalog.site_content' + withOptions + ' AS ' + ddl.replace(source, current);
}

// Use the same menu lock as the POS migration. The caller owns the transaction.
// A deployment without this exact view, or without its owner, needs no DDL.
async function alignCatalogView(query) {
  await query('SET LOCAL search_path = pg_catalog');
  await query("SET LOCAL lock_timeout = '4s'");
  const { rows } = await query(`SELECT pg_get_viewdef(c.oid,true) AS ddl, c.reloptions
    FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
    WHERE n.nspname='kiosk_catalog' AND c.relname='site_content' AND c.relkind='v'
      AND c.relowner=current_user::regrole`);
  const sql = expandView(rows[0]?.ddl, rows[0]?.reloptions);
  if (!sql) return false;
  await query(sql);
  return true;
}

module.exports = { alignCatalogView, expandView };
