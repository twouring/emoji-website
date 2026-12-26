import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { buildNotices, pushStages, pushMessage } = require('../lib/venue-notices.js');

const at = s => new Date(s);
const NOW = at('2026-12-19T02:00:00Z'); // 台北 12/19 10:00
const app = o => ({ id: 'a1', venue: '3F', zone: '', visibility: 'private', status: 'approved', title: '某公司尾牙', starts_at: '2026-12-19T10:00:00Z', ends_at: '2026-12-19T14:00:00Z', deposit_twd: 0, deposit_paid_at: null, ...o });

test('三點水包場＝整個品牌暫停營業，且不露私人包場名稱', () => {
  const [n] = buildNotices([app({ zone: 'BAR', venue: '1F' })], [], { now: NOW });
  assert.equal(n.venue, 'BAR'); assert.equal(n.level, 'closed'); assert.equal(n.today, true);
  assert.equal(n.start, '18:00'); assert.equal(n.end, '22:00');
  assert.match(n.text, /三點水包場，暫停對外營業/); assert.doesNotMatch(JSON.stringify(n), /某公司/);
});
test('等等空間分區包場＝部分區域；全站＝不開放；約書旅交誼廳另寫', () => {
  const ns = buildNotices([app({ id: 'z', zone: 'AB' }), app({ id: 'all', zone: 'ALL' }), app({ id: 'l', zone: 'LOUNGE', venue: '2F' })], [], { now: NOW });
  const by = Object.fromEntries(ns.map(n => [n.id, n]));
  assert.equal(by.z.level, 'partial'); assert.match(by.z.text, /其他區域照常開放/);
  assert.equal(by.all.level, 'closed'); assert.equal(by.l.venue, 'STAY'); assert.match(by.l.text, /約書旅交誼廳/);
});
test('未付款私人包場、婉拒、已結束、超過 7 天不列；公開活動附活動頁', () => {
  const ns = buildNotices([
    app({ id: 'unpaid', deposit_twd: 5000, status: 'pending' }), app({ id: 'rej', status: 'rejected' }),
    app({ id: 'done', starts_at: '2026-12-18T10:00:00Z', ends_at: '2026-12-18T12:00:00Z' }),
    app({ id: 'far', starts_at: '2026-12-30T10:00:00Z', ends_at: '2026-12-30T12:00:00Z' }),
    app({ id: 'pub', visibility: 'public', title: 'WordPress 尾牙', event_slug: 'wp' }),
  ], [{ id: 'e1', slug: 'xmas', title: 'DIY Sweets Night', location: '等等空間 3F', starts_at: '2026-12-23T10:00:00Z', ends_at: '2026-12-23T14:30:00Z', status: '報名中', visibility: 'public', registration_mode: 'native' }], { now: NOW });
  assert.deepEqual(ns.map(n => n.id), ['pub', 'e1']);
  assert.equal(ns[0].url, '/e/wp'); assert.match(ns[0].text, /WordPress 尾牙/); assert.equal(ns[1].today, false);
});
test('跨午夜的活動歸前一營業日；英日文案', () => {
  const [n] = buildNotices([], [{ id: 'nye', slug: 'nye', title: 'REWIND', location: '等等空間 Stay Square', starts_at: '2026-12-31T13:00:00Z', ends_at: '2026-12-31T17:00:00Z', status: '報名中', visibility: 'public' }], { now: at('2026-12-31T01:00:00Z'), lang: 'en' });
  assert.equal(n.date, '2026-12-31'); assert.equal(n.end, '01:00'); assert.match(n.text, /^Event at Stay Square/);
  const [j] = buildNotices([app({ zone: 'CAFE', venue: '1F', starts_at: '2026-12-19T02:00:00Z', ends_at: '2026-12-19T06:00:00Z' })], [], { now: NOW, lang: 'ja' });
  assert.equal(j.venue, 'CAFE'); assert.match(j.text, /在咖啡は貸切/);
});
test('推播時段：08 前、22 後靜音；20 點後加推明天', () => {
  const ns = buildNotices([app({ id: 't' }), app({ id: 'm', starts_at: '2026-12-20T10:00:00Z', ends_at: '2026-12-20T12:00:00Z' })], [], { now: NOW });
  assert.deepEqual(pushStages(ns, at('2026-12-18T23:30:00Z')), []);  // 07:30
  assert.deepEqual(pushStages(ns, NOW).map(s => s.stage + s.date), ['day2026-12-19']);
  assert.deepEqual(pushStages(ns, at('2026-12-19T12:30:00Z')).map(s => s.stage + s.date), ['day2026-12-19', 'eve2026-12-20']);
  assert.deepEqual(pushStages(ns, at('2026-12-19T14:00:00Z')), []);  // 22:00
  const msg = pushMessage('eve', '2026-12-20', [ns[1]]);
  assert.equal(msg.title, '明天館內公告（12/20）'); assert.match(msg.body, /^18:00–20:00 /); assert.equal(msg.url, '/?notice=1');
});
test('App：首頁公告在會員卡之上、「我的」有通知開關、SW 處理推播並升版', () => {
  const m = fs.readFileSync(new URL('../public/m.html', import.meta.url), 'utf8');
  const home = m.slice(m.indexOf('  function home(){'), m.indexOf('  function evTile('));
  assert.ok(home.indexOf('${noticesSec()}') > 0 && home.indexOf('${noticesSec()}') < home.indexOf('class="pass"'));
  assert.match(m, /\/api\/venue\/notices\?lang=/); assert.match(m, /id="nt-push"/); assert.match(m, /noticePushSec\(\);/);
  assert.match(m, /pushManager\.subscribe\(\{userVisibleOnly:true/); assert.match(m, /\/api\/me\/venue-notices/);
  const sw = fs.readFileSync(new URL('../public/m-sw.js', import.meta.url), 'utf8');
  assert.match(sw, /addEventListener\('push'/); assert.match(sw, /addEventListener\('notificationclick'/);
  const srv = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(srv, /cronRunner\.define\('venue-notice-push'/);
  assert.match(fs.readFileSync(new URL('../lib/cron-jobs.js', import.meta.url), 'utf8'), /venue-notice-push/);
});

test('測試會員必須由伺服器明列；未設定及萬用字元均不開放', () => {
  const { testMemberIds } = require('../lib/venue-notices.js');
  assert.deepEqual(testMemberIds(), []);
  assert.deepEqual(testMemberIds(' ,*,  '), []);
  assert.deepEqual(testMemberIds('test1, test2, test1'), ['test1','test2']);
  const srv = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.ok(srv.includes('req.body.enabled && !venuePushMembers.includes(req.auth.sub)'));
  assert.ok(srv.includes('p.enabled WHERE s.user_id = ANY($1::text[])'));
  assert.ok(srv.indexOf("skipped: 'no-test-members'") < srv.indexOf('INSERT INTO venue_notice_pushes'));
});
