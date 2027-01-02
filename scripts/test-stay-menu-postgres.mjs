import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';

const require = createRequire(import.meta.url);
const { Pool } = require('pg');
const menuBrands = require('../lib/menu-per-brand.js');
const posSpace = require('../lib/pos-space.js');
const url = process.env.TEST_POSTGRES_URL;

// 只載入正式菜單交易函式，避免啟動 HTTP、排程和其他資料遷移。
const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
function service(pool, calls, warnings) {
  const start = source.indexOf('const MENU_ROWS');
  const end = source.indexOf('async function migrateMenuPerBrand(', start);
  assert.ok(start >= 0 && end > start);
  return vm.runInNewContext(source.slice(start, end) + '\nalignStayMenuOnce', {
    pool, menuBrands, snapshotCache: { at: 1 },
    posSpace: { ...posSpace, alignStayMenu(items) {
      calls.push(pool);
      return posSpace.alignStayMenu(items);
    } },
    console: { log() {}, warn: (...args) => warnings.push(args.join(' ')) },
  });
}

test('等等空間菜單遷移可回滾重試，兩服務並行只套用一次，保留人工調整和歷史訂單',
  { skip: !url, timeout: 15000 }, async () => {
  const schema = 'stay_test_' + randomBytes(8).toString('hex');
  const admin = new Pool({ connectionString: url, max: 1 });
  const pools = Array.from({ length: 2 }, () => new Pool({
    connectionString: url, max: 1, connectionTimeoutMillis: 2000,
    options: `-c search_path=${schema} -c statement_timeout=5000`,
  }));
  const query = pools[0].query.bind(pools[0]);
  const content = async () => (await query('SELECT * FROM site_content ORDER BY key')).rows;
  const orders = async () => (await query('SELECT * FROM table_orders ORDER BY id')).rows;
  const mark = 'menu_stay_site_v1';
  const half = 'm_stay_space_entry_4_hours', full = 'm_stay_space_entry_12_hours';
  const oldSeat = (id, hours, price) => ({
    id, venue: 'STAY', cat: 'SPACE', zh: `空間使用費｜等等空間 ${hours} 小時`,
    price, space_role: 'plan', space_minutes: hours * 60, pos_only: true, published: true,
  });
  const old = { version: 1, items: [oldSeat(half, 4, 200), oldSeat(full, 12, 500)] };
  const rest = { version: 1, items: [{ id: 'rest', venue: 'REST', cat: 'SPACE', price: 200 }] };
  const calls = [], warnings = [];
  const [website, pos] = pools.map(pool => service(pool, calls, warnings));
  let created = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    for (const pool of pools) {
      assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name, schema);
    }
    await query(`CREATE TABLE site_content(key text PRIMARY KEY, value text, updated_at timestamptz DEFAULT now());
      CREATE TABLE table_orders(id text PRIMARY KEY, items jsonb, amount int, status text);
      INSERT INTO table_orders VALUES ('paid', '[{"item_id":"m_stay_space_entry_4_hours","venue":"STAY","price":200,"qty":1}]', 200, 'paid')`);
    await query("INSERT INTO site_content(key,value) VALUES ('menu:STAY',$1),('menu:REST',$2)", [old, rest]);
    const before = await content(), paid = await orders();

    // 強制最後的版本標記寫入失敗，菜單更新也必須一起回滾。
    await query(`ALTER TABLE site_content ADD CONSTRAINT reject_mark CHECK (key <> '${mark}')`);
    await website();
    assert.equal(calls.length, 1);
    assert.match(warnings.join(' '), /reject_mark/);
    assert.deepEqual(await content(), before);
    await query('ALTER TABLE site_content DROP CONSTRAINT reject_mark');

    calls.length = warnings.length = 0;
    await Promise.all([website(), pos()]);
    assert.deepEqual(warnings, []);
    assert.equal(calls.length, 1);
    const after = await content();
    const value = key => JSON.parse(after.find(row => row.key === key).value);
    const changes = value(mark);
    const doc = value('menu:STAY');
    assert.deepEqual(after.filter(r => r.key !== 'menu:STAY' && r.key !== mark), before.filter(r => r.key !== 'menu:STAY'));
    assert.deepEqual(await orders(), paid);
    const ids = new Set(doc.items.map(it => it.id));
    assert.equal(ids.size, doc.items.length);
    for (const { id } of posSpace.STAY_ITEMS) assert.ok(ids.has(id), id);
    for (const [id, price, minutes, label] of [[half, 250, 360, '三樓開放區半日 6 小時'], [full, 400, 720, '三樓開放區全日 12 小時']]) {
      const seat = doc.items.find(it => it.id === id);
      assert.ok(changes.includes(id));
      assert.deepEqual([seat.price, seat.space_minutes, seat.zh], [price, minutes, '空間使用費｜' + label]);
    }

    // 刻意改回可觸發舊價升級的數值，確認下次開機尊重門市手動設定。
    Object.assign(doc.items.find(it => it.id === half), { price: 200, space_minutes: 240, zh: '門市限定' });
    await query("UPDATE site_content SET value=$1, updated_at=now() WHERE key='menu:STAY'", [doc]);
    const edited = await content();
    await Promise.all([website(), pos()]);
    assert.deepEqual(warnings, []);
    assert.equal(calls.length, 1);
    assert.deepEqual(await content(), edited);
    assert.deepEqual(await orders(), paid);

    // 已執行官網同步的門市，獨立補上超時品項，重啟不覆寫現場設定。
    const hourlyMark = 'menu_stay_hourly_v1';
    const open = 'm_stay_space_overtime_1_hour';
    doc.items = doc.items.filter(i => !posSpace.isStayHour(i.id) || i.id === open);
    doc.items.find(i => i.id === open).zh = '空間使用費｜等等空間超時 1 小時';
    await query("UPDATE site_content SET value=$1 WHERE key='menu:STAY'", [doc]);
    const hourly = () => Promise.all([website, pos].map(run => run(hourlyMark, posSpace.alignStayOvertime)));
    await hourly();
    const migrated = await content();
    const updated = JSON.parse(migrated.find(row => row.key === 'menu:STAY').value);
    assert.equal(updated.items.find(i => i.id === half).price, 200);
    assert.deepEqual(updated.items.filter(i => posSpace.isStayHour(i.id)).map(i => [i.zh, i.price]), [
      ['空間使用費｜三樓開放區超時 1 小時', 50], ['空間使用費｜二樓專屬區一般超時 1 小時', 100], ['空間使用費｜二樓專屬區尖峰超時 1 小時', 150],
    ]);
    await hourly();
    assert.deepEqual(warnings, []);
    assert.deepEqual(await content(), migrated);
    assert.deepEqual(await orders(), paid);

    // Both earlier upgrade markers already exist. Names still need to migrate.
    const pass = updated.items.find(i => i.id === half);
    Object.assign(pass, {zh:'門市自由席半日', en:'Stay Square open seat · 6 hours', note:'請到櫃台報到'});
    await query("UPDATE site_content SET value=$1 WHERE key='menu:STAY'", [updated]);
    const zones = () => Promise.all([website, pos].map(run => run('menu_stay_zones_v1', posSpace.alignStayZones)));
    await zones();
    const renamed = await content();
    const row = key => renamed.find(r => r.key === key);
    const item = JSON.parse(row('menu:STAY').value).items.find(i => i.id === half);
    assert.deepEqual(item, {...pass, zh:'門市三樓開放區半日', en:'Public Area · 6 hours'});
    assert.deepEqual(JSON.parse(row('menu_stay_zones_v1').value), [half]);
    assert.deepEqual(row('menu:REST'), before.find(r => r.key === 'menu:REST'));
    await zones();
    assert.deepEqual(await content(), renamed);

    // 已有 v1 標記的雙語品項，官網與 POS 同時啟動只轉換一次。
    Object.assign(pass, {zh:'門市三樓開放區 Public Zone 半日', en:'3F Public Zone · 6 hours',
      ja:'3階開放エリア Public Zone・半日6時間', ko:'3층 개방 구역 Public Zone · 6시간'});
    await query("UPDATE site_content SET value=$1 WHERE key='menu:STAY'", [updated]);
    const marker = 'menu_stay_localized_areas_v2';
    const localize = () => Promise.all([website, pos].map(run => run(marker, posSpace.alignStayZones)));
    await localize();
    const localized = await content();
    const menu = JSON.parse(localized.find(r => r.key === 'menu:STAY').value);
    assert.deepEqual(menu.items.find(i => i.id === half), {...pass, zh:'門市三樓開放區半日',
      en:'Public Area · 6 hours', ja:'3階開放エリア・半日6時間', ko:'3층 개방 구역 · 6시간'});
    assert.deepEqual(JSON.parse(localized.find(r => r.key === marker).value), [half]);
    await localize();
    assert.deepEqual(await content(), localized);
    assert.deepEqual(await orders(), paid);
    assert.deepEqual(warnings, []);
  } finally {
    await Promise.all(pools.map(pool => pool.end()));
    try { if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
    finally { await admin.end(); }
  }
});
