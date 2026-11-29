// Local-only SQL acceptance（not in CI: needs PGLITE_MODULE_PATH）：等等空間包場查空檔（KK 11/29），跑真的 server.js stayBusy／availability 路由（vm 切出）＋PGlite
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import express from 'express';
const require = createRequire(new URL('../server.js', import.meta.url));
const { PGlite } = require(process.env.PGLITE_MODULE_PATH || '@electric-sql/pglite');
const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const slice = (a, b) => { const i = source.indexOf(a); assert.ok(i >= 0, a); return source.slice(i, source.indexOf(b, i)); };

test('查空檔：分區申請（含組合區展開）、待付款逾 30 分鐘不佔、未通過不佔、3F 活動佔整層', async () => {
  const db = new PGlite(); let listener;
  try {
    await db.exec(`CREATE TABLE events(id TEXT PRIMARY KEY,title TEXT DEFAULT '活動',location TEXT,starts_at TIMESTAMPTZ,ends_at TIMESTAMPTZ,status TEXT);
      CREATE TABLE event_applications(id TEXT PRIMARY KEY,event_id TEXT,user_id TEXT,title TEXT DEFAULT '讀書會',community_name TEXT DEFAULT 'sciwork',contact_name TEXT DEFAULT '王小明',zone TEXT,status TEXT,starts_at TIMESTAMPTZ,ends_at TIMESTAMPTZ,deposit_twd INT,deposit_paid_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT now());`);
    await db.exec(source.match(/ALTER TABLE event_applications ADD COLUMN IF NOT EXISTS addons JSONB/)[0]);
    await db.exec(`INSERT INTO events(id,location,starts_at,ends_at,status) VALUES ('e_paid',NULL,'2099-06-20T06:00Z','2099-06-20T08:00Z','草稿'),('e_x','等等空間 3F','2099-06-20T12:00Z','2099-06-20T14:00Z','預告'),('e_1f','在咖啡','2099-06-20T12:00Z','2099-06-20T14:00Z','預告'),('e_c','3F','2099-06-20T02:00Z','2099-06-20T04:00Z','已取消');
      INSERT INTO event_applications(id,event_id,zone,status,starts_at,ends_at,deposit_twd,deposit_paid_at,created_at) VALUES
       ('a_paid','e_paid','AB','pending','2099-06-20T06:00Z','2099-06-20T08:00Z',3000,now(),now()),
       ('a_fresh',NULL,'D','pending','2099-06-20T10:00Z','2099-06-20T12:00Z',1200,NULL,now()),
       ('a_stale',NULL,'C','pending','2099-06-20T10:00Z','2099-06-20T12:00Z',1400,NULL,now()-interval '2 hours'),
       ('a_rej',NULL,'E','rejected','2099-06-20T06:00Z','2099-06-20T08:00Z',600,now(),now()),
       ('a_lounge',NULL,'LOUNGE','approved','2099-06-20T06:00Z','2099-06-20T08:00Z',5000,now(),now());`);
    const pool = { query: (sql, args) => db.query(sql, args) };
    const app = express();
    let AUTH = null;
    const ctx = vm.createContext({ app, pool, optionalAuth: (r, s, nx) => { r.auth = AUTH; nx(); }, venueFees: require('./lib/venue-fees'), venuesOfLocation: require('./lib/event-applications').venuesOfLocation,
      requireDb: (r, s, nx) => nx(), wrap: fn => (req, res) => fn(req, res).catch(e => res.status(500).json({ error: e.message })), Date, Object, Number, String });
    vm.runInContext(slice('/* 等等空間包場佔用（KK 11/29）', '// 公開：未來 90 天已排定的場地時段'), ctx);
    listener = app.listen(0, '127.0.0.1'); await new Promise(r => listener.once('listening', r));
    const get = async q => { const r = await fetch(`http://127.0.0.1:${listener.address().port}/api/stay/availability${q}`); return { status: r.status, body: await r.json() }; };
    assert.equal((await get('?date=bad')).status, 400);
    const { status, body } = await get('?date=2099-06-20');
    assert.equal(status, 200); assert.equal(body.business_day, false, '週六');
    const got = body.busy.map(b => `${b.starts_at.slice(11, 16)} ${b.parts.join('')}`).sort();
    assert.deepEqual(got, ['06:00 AB', '10:00 D', '12:00 ABCDEP'], '已付款 AB、剛送出 D、3F 活動整層；逾時未付 C、未通過 E、2F 交誼廳、1F 活動、已取消活動不佔');
    assert.ok(body.busy.every(b => !('label' in b) && !('who' in b) && !('id' in b)), '公開不給活動名稱與申請人（KK 11/29）');
    assert.deepEqual(body.busy.map(b => b.state).sort(), ['event', 'held', 'paid']);
    AUTH = { role: 'admin', sub: 'u_admin' };
    const adm = (await get('?date=2099-06-20')).body.busy.find(b => b.zone === 'AB');
    assert.equal(adm.id, 'a_paid', '管理員看得到申請');
  } finally { listener?.close(); await db.close(); }
});
