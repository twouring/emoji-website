// POS 訂位分頁顯示包場＋活動占用：event_applications 與沒有申請單的活動依品牌列在訂位清單
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { buyoutsFor, buyoutVenue, taipeiParts, eventVenueFromLocation, occupanciesFor, mergeOccupancy } = require('../lib/reservation-buyouts.js');
const A = (o) => ({ id: 'ea_' + (o.zone || o.venue), visibility: 'private', status: 'approved', deposit_twd: 1000, deposit_paid_at: '2026-11-20T00:00:00Z', title: 'T', community_name: 'C', contact_name: '王', contact_phone: '0912', attendees: 8, starts_at: '2026-11-27T03:00:00Z', ends_at: '2026-11-27T05:00:00Z', ...o });

test('品牌歸屬：zone 優先，1F 依開始時間', () => {
  assert.equal(buyoutVenue(A({ zone: 'CAFE', venue: '1F' })), 'CAFE');
  assert.equal(buyoutVenue(A({ zone: 'BAR', venue: '1F' })), 'BAR');
  assert.equal(buyoutVenue(A({ zone: 'LOUNGE', venue: '2F' })), 'STAY');
  assert.equal(buyoutVenue(A({ zone: null, venue: '2F' })), 'STAY');
  assert.equal(buyoutVenue(A({ zone: 'D', venue: '3F' })), 'STAY');
  assert.equal(buyoutVenue(A({ zone: null, venue: '1F', starts_at: '2026-11-27T11:00:00Z' })), 'BAR');
  assert.equal(buyoutVenue(A({ zone: null, venue: '1F' })), 'CAFE');
});

test('私人包場只列已通過或已付款；未付款、婉拒不列；依品牌過濾', () => {
  const rows = [A({ zone: 'D', venue: '3F' }), A({ zone: 'A', venue: '3F', status: 'pending', deposit_paid_at: null }), A({ zone: 'B', venue: '3F', status: 'pending' }),
    A({ zone: 'C', venue: '3F', status: 'rejected' }), A({ zone: 'BAR', venue: '1F', starts_at: '2026-11-27T12:00:00Z', ends_at: '2026-11-27T14:00:00Z' })];
  const all = buyoutsFor(rows, null);
  assert.deepEqual(all.map(b => b.zone), ['D', 'B', 'BAR']);
  assert.equal(all.find(b => b.zone === 'B').status, 'pending');
  assert.deepEqual(buyoutsFor(rows, ['STAY']).map(b => b.zone), ['D', 'B']);
  assert.deepEqual(buyoutsFor(rows, ['CAFE']), []);
  const d = all[0];
  assert.equal(d.date, '2026-11-27'); assert.equal(d.start, '11:00'); assert.equal(d.end, '13:00'); assert.equal(d.place, '等等空間 等等天橋');
});

test('公開已通過的場地申請要列在對應品牌，待審公開不列', () => {
  const rows = [
    A({ zone: 'CAFE', venue: '1F', visibility: 'public', title: '公開工作坊' }),
    A({ id: 'ea_pub_pend', zone: 'D', venue: '3F', visibility: 'public', status: 'pending', deposit_twd: 0, deposit_paid_at: null }),
  ];
  const all = buyoutsFor(rows, null);
  assert.equal(all.length, 1);
  assert.equal(all[0].kind, 'event');
  assert.equal(all[0].venue, 'CAFE');
  assert.deepEqual(buyoutsFor(rows, ['STAY']), []);
});

test('沒有申請單的活動依場地字串歸品牌', () => {
  const events = [
    { id: 'e_nye', title: '跨年', location: '言文字 emoji｜Stay Square｜台北市中正區重慶南路一段 11 號', starts_at: '2026-12-31T13:00:00Z', ends_at: '2026-12-31T17:00:00Z', capacity: 100, status: '報名中' },
    { id: 'e_talk', title: 'scitalks', location: '三樓共享空間', starts_at: '2026-12-18T11:00:00Z', ends_at: '2026-12-18T13:00:00Z', capacity: 20, status: '報名中' },
    { id: 'e_lounge', title: '交換禮物', location: '約書旅交誼廳', starts_at: '2026-12-26T09:00:00Z', ends_at: '2026-12-26T13:00:00Z', capacity: 10, status: '預告' },
    { id: 'e_draft', title: '草稿', location: '等等空間', starts_at: '2026-12-20T11:00:00Z', ends_at: '2026-12-20T13:00:00Z', status: '草稿' },
    { id: 'e_addr', title: '只有地址', location: '台北市中正區重慶南路一段 11 號', starts_at: '2026-12-20T11:00:00Z', status: '報名中' },
  ];
  assert.equal(eventVenueFromLocation(events[0].location), 'STAY');
  assert.equal(eventVenueFromLocation(events[2].location), 'STAY');
  const all = occupanciesFor(events, null);
  assert.deepEqual(all.map(b => b.id), ['e_nye', 'e_talk', 'e_lounge']);
  assert.equal(all[0].kind, 'event');
  assert.equal(all[0].start, '21:00');
  assert.deepEqual(occupanciesFor(events, ['STAY']).map(b => b.id), ['e_nye', 'e_talk', 'e_lounge']);
  assert.deepEqual(occupanciesFor(events, ['REST']).map(b => b.id), []);
});

test('申請單與活動合併時以 id 去重', () => {
  const apps = buyoutsFor([A({ id: 'ea_1', zone: 'D', venue: '3F' })], null);
  const extra = occupanciesFor([{ id: 'ea_1', title: '重複', location: '等等空間', starts_at: '2026-12-18T11:00:00Z', status: '報名中' }, { id: 'e_2', title: '自辦', location: '等等空間 Stay Square', starts_at: '2026-12-18T11:00:00Z', status: '報名中' }], null);
  assert.deepEqual(mergeOccupancy(apps, extra).map(b => b.id), ['ea_1', 'e_2']);
});

test('凌晨 03:00 前算前一個營業日', () => {
  assert.deepEqual(taipeiParts('2026-11-27T17:30:00Z'), { date: '2026-11-27', time: '01:30' });
});

test('API 與 POS 接線', () => {
  const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const ops = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
  const doc = fs.readFileSync(new URL('../docs/API.md', import.meta.url), 'utf8');
  assert.match(server, /reservationBuyouts\.buyoutsFor\(/);
  assert.match(server, /reservationBuyouts\.occupanciesFor\(/);
  assert.match(server, /reservationBuyouts\.mergeOccupancy\(/);
  assert.match(server, /res\.json\(\{reservations:rows,buyouts,/);
  assert.match(ops, /resvTodayHtml\(todayRows,Date\.now\(\),todayBuyouts\)/);
  assert.match(ops, /resv-buyout-row/);
  assert.match(ops, /resvOccLabel/);
  assert.match(doc, /`buyouts\[\]`/);
});
