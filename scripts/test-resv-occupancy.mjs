import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const O = require('../lib/resv-occupancy.js');
const R = require('../lib/reservations.js');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const D = '2026-12-30';
const at = t => `${D}T${t}:00+08:00`;

test('一樓私人包場（已通過或已付款）＝整段不能訂', () => {
  const occ = O.occupancies([{ id: 'a1', venue: '1F', zone: 'BAR', visibility: 'private', status: 'approved', starts_at: at('19:00'), ends_at: at('22:00') }], []);
  assert.equal(occ.length, 1); assert.equal(occ[0].kind, 'buyout');
  assert.equal(R.tablesLeft([], D, '19:00', occ), 0);
  assert.equal(R.tablesLeft([], D, '17:30', occ), 0, '17:30 用餐到 19:30，撞到包場');
  assert.equal(R.tablesLeft([], D, '22:00', occ), R.TABLES, '包場結束後恢復');
  assert.ok(O.buyoutIn(occ, D, 18 * 60, 20 * 60));
  assert.equal(O.buyoutIn(occ, D, 22 * 60, 24 * 60), null);
});

test('未付款待審、婉拒、活動已取消、非一樓都不占', () => {
  const base = { venue: '1F', zone: 'BAR', visibility: 'private', starts_at: at('19:00'), ends_at: at('22:00') };
  assert.equal(O.fromApplication({ ...base, status: 'pending', deposit_twd: 30000 }), null);
  assert.equal(O.fromApplication({ ...base, status: 'rejected' }), null);
  assert.equal(O.fromApplication({ ...base, status: 'approved', event_status: '已取消' }), null);
  assert.equal(O.fromApplication({ ...base, zone: 'A', venue: '3F', status: 'approved' }), null);
  assert.ok(O.fromApplication({ ...base, status: 'pending', deposit_twd: 30000, deposit_paid_at: at('10:00') }));
});

test('公開活動依人數扣桌，不整段關', () => {
  const occ = O.occupancies([], [{ id: 'e1', title: '講座', location: '三點水', status: '報名中', visibility: 'public', capacity: 10, starts_at: at('19:00'), ends_at: at('21:00') }]);
  assert.equal(occ[0].kind, 'event'); assert.equal(occ[0].tables, 5);
  assert.equal(R.tablesLeft([], D, '19:00', occ), R.TABLES - 5);
  assert.equal(O.buyoutIn(occ, D, 19 * 60, 21 * 60), null);
  assert.equal(O.tablesOf(0), Math.ceil(O.EVENT_DEFAULT_SEATS / 2), '人數不明以預設人數計');
  const pub = O.fromApplication({ id: 'a2', venue: '1F', visibility: 'public', status: 'approved', attendees: 7, starts_at: at('19:00'), ends_at: at('21:00') });
  assert.equal(pub.tables, 4);
});

test('沒有申請單的活動：草稿／已取消／地點非一樓不算；私人＝包場', () => {
  const e = { location: '在咖啡', status: '報名中', visibility: 'public', capacity: 4, starts_at: at('10:00'), ends_at: at('12:00') };
  assert.equal(O.fromEvent({ ...e, status: '草稿' }), null);
  assert.equal(O.fromEvent({ ...e, status: '已取消' }), null);
  assert.equal(O.fromEvent({ ...e, location: '等等空間 3F' }), null);
  assert.equal(O.fromEvent({ ...e, visibility: 'private' }).kind, 'buyout');
});

test('凌晨時段算前一營業日', () => {
  const occ = O.occupancies([{ id: 'a', venue: '1F', zone: 'BAR', visibility: 'private', status: 'approved', starts_at: '2026-12-31T00:00:00+08:00', ends_at: '2026-12-31T02:00:00+08:00' }], []);
  assert.equal(R.tablesLeft([], D, '00:30', occ), 0);
  assert.equal(R.tablesLeft([], D, '21:00', occ), R.TABLES);
});

test('審核用：找出包場時段內的成立訂位（用餐 2 小時）', () => {
  const rows = [{ reserve_date: D, reserve_time: '17:30' }, { reserve_date: D, reserve_time: '16:30' }, { reserve_date: D, reserve_time: '22:00' }];
  const hit = O.reservationsDuring(rows, at('19:00'), at('22:00'), 120);
  assert.deepEqual(hit.map(r => r.reserve_time), ['17:30']);
});

test('接線：三條訂位路徑、時段 API、審核擋衝突、送件擋撞期；不再寫不可訂位設定', () => {
  assert.match(server, /const occ = await loadOccupancy\(day\)/);
  assert.match(server, /resvOccupancy\.buyoutIn\(occ, day,/);
  assert.match(server, /reservations\.tablesLeft\(booked, date, t, occ\)/);
  assert.match(server, /包場時段內已有 \$\{hit\.length\} 筆訂位/);
  assert.match(server, /這個時段一樓已有包場/);
  assert.doesNotMatch(server, /reservationHours\.closeRange\(current/);
  assert.equal((server.match(/await assertCapacity\(r\)/g) || []).length, 3);
  assert.match(server, /assertTableCap\(r,cur\.id\)/);
});
