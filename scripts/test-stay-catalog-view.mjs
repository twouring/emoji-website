import test from 'node:test';
import assert from 'node:assert/strict';
import { userInfo } from 'node:os';
import { realpathSync } from 'node:fs';
import { Client } from 'pg';
import view from '../lib/stay-catalog-view.js';
import pos from '../lib/pos-space.js';

const old = ['m_stay_space_entry_4_hours', 'm_stay_space_entry_12_hours',
  'm_stay_space_assigned_6_hours', 'm_stay_space_assigned_12_hours',
  'm_stay_space_assigned_6_hours_peak', 'm_stay_space_assigned_12_hours_peak'];
const ids = old.map(id => "'" + id + "'::text").join(', ');
const select = `SELECT key, CASE key WHEN 'pos_mode:STAY' THEN '{}'::jsonb
  WHEN 'menu:STAY' THEN jsonb_build_object('items', (
    SELECT jsonb_agg(jsonb_build_object('id', item->>'id', 'price', item->'price'))
    FROM jsonb_array_elements(value::jsonb->'items') item
    WHERE item->>'venue'='STAY' AND item->>'cat'='SPACE' AND item->>'space_role'='plan'
      AND item->>'id'=ANY(ARRAY[${ids}]))) END AS value
  FROM public.site_content WHERE key=ANY(ARRAY['menu:STAY','pos_mode:STAY'])`;

test('only expand the known kiosk list and preserve the view security options', () => {
  assert.equal(view.expandView(null), null);
  assert.throws(() => view.expandView(select.replace('6_hours','5_hours')));
  assert.throws(() => view.expandView(select, ['unknown=yes']));
  const expanded = view.expandView(select, ['security_barrier=true']);
  assert.ok(expanded.includes('WITH (security_barrier=true)'));
  assert.equal((expanded.match(/m_stay_space_assigned_/g) || []).length, 18);
  assert.equal(view.expandView(expanded), null);
  const previous = expanded.slice(expanded.indexOf('SELECT key'))
    .replaceAll('_16_hours','_14_hours').replace(/'m_stay_space_assigned_20_hours(?:_peak)?'::text, /g,'');
  assert.equal(view.expandView(previous, ['security_barrier=true']),expanded);
});

const host = process.env.STAY_BAGS_TEST_SOCKET;
test('PostgreSQL projection exposes both rates for all nine passes, no other rows or fields', {skip:!host}, async () => {
  assert.ok(host.startsWith(realpathSync('/tmp') + '/') && realpathSync(host) === host);
  const db = new Client({host,port:Number(process.env.STAY_BAGS_TEST_PORT),user:userInfo().username,database:'stay_bags_test'});
  await db.connect();
  const q = db.query.bind(db);
  try {
    await q('BEGIN');
    await q('CREATE SCHEMA kiosk_catalog');
    await q('CREATE TABLE public.site_content(key text primary key,value text)');
    await q("INSERT INTO public.site_content VALUES ('menu:STAY',$1),('menu:REST',$1),('unrelated','hidden')", [
      JSON.stringify({items:pos.STAY_ITEMS.map(x=>({...x,private_field:'hidden'}))})]);
    assert.equal(await view.alignCatalogView(q),false);
    await q('CREATE VIEW kiosk_catalog.site_content WITH (security_barrier=true) AS '+select);
    const read = async () => (await q('SELECT * FROM kiosk_catalog.site_content')).rows;
    assert.equal((await read())[0].value.items.length,6);
    assert.equal(await view.alignCatalogView(q),true);
    assert.equal(await view.alignCatalogView(q),false);
    const rows = await read();
    assert.equal(rows.length,1);
    const items = rows[0].value.items;
    assert.equal(items.length,20);
    assert.ok(items.every(x=>Object.keys(x).length===2 && x.id && x.price));
    for (const id of old) assert.ok(items.some(x=>x.id===id));
    assert.deepEqual(items.filter(x=>x.id.includes('assigned')).map(x=>x.price).sort((a,b)=>a-b),
      [300,400,400,500,500,600,700,700,800,900,1000,1050,1200,1200,1400,1400,1600,1800]);
    const rel = await q("SELECT reloptions FROM pg_class WHERE oid='kiosk_catalog.site_content'::regclass");
    assert.deepEqual(rel.rows[0].reloptions,['security_barrier=true']);
  } finally {
    await q('ROLLBACK');
    await db.end();
  }
});
