import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../lib/pos-space.js');

test('等等空間預設固定位 S1–S10；舊設定空席位會換成預設，存過新版（seat_v 2）的空陣列保留', () => {
  const d = S.normalizeSettings('', 'STAY');
  assert.deepEqual(d.seats, ['S1','S2','S3','S4','S5','S6','S7','S8','S9','S10']);
  assert.deepEqual(S.normalizeSettings(JSON.stringify({ mode: 'space', seats: [], seat_cats: [] }), 'STAY').seats.length, 10);
  assert.deepEqual(S.normalizeSettings(JSON.stringify({ mode: 'space', seats: [], seat_v: 2 }), 'STAY').seats, []);
  assert.deepEqual(S.normalizeSettings(JSON.stringify({ seats: [] }), 'REST').seats, []);
  assert.equal(S.mergeSettings(d, { seats: 'S1, S2' }, 'STAY').seat_v, 2);
});

test('seatRequired：等等空間二樓專屬區 Private Zone 要選固定位，三樓開放區 Public Zone、床墊不用；約書旅照 seat_cats', () => {
  const cfg = S.normalizeSettings('', 'STAY');
  assert.equal(S.seatRequired(cfg, 'STAY', { id: 'm_stay_space_assigned_6_hours', cat: 'SPACE' }), true);
  assert.equal(S.seatRequired(cfg, 'STAY', { id: 'm_stay_space_assigned_month', cat: 'SPACE' }), true);
  assert.equal(S.seatRequired(cfg, 'STAY', { id: 'm_stay_space_assigned_mattress', cat: 'SPACE' }), false);
  assert.equal(S.seatRequired(cfg, 'STAY', { id: 'm_stay_space_entry_4_hours', cat: 'SPACE' }), false);
  const rest = S.normalizeSettings('', 'REST');
  assert.equal(S.seatRequired(rest, 'REST', { id: 'm_rest_space_quiet_room_1_hour', cat: 'QUIET' }), true);
  assert.equal(S.seatRequired(rest, 'REST', { id: 'm_rest_space_lounge_entry_1_hour', cat: 'LOUNGE' }), false);
});

test('moveCheck：入場單換位只能換到空的固定位；公共位不能換進固定位；不併單、不轉外帶', () => {
  const cfg = S.normalizeSettings('', 'STAY');
  const line = id => ({ line: 'l1', item_id: id, cat: 'SPACE', venue: 'STAY', space_role: 'plan', space_minutes: 360, qty: 1, price: 500 });
  const fixed = { table_no: 'S1', items: [line('m_stay_space_assigned_6_hours')], space: { seat: 'S1' } };
  const pub = { table_no: 'E01', items: [line('m_stay_space_entry_4_hours')], space: { seat: '' } };
  const member = { table_no: 'S3', items: [{ ...line('m_stay_space_member_entry'), space_minutes: 0, price: 0 }], space: { seat: 'S3', assigned: true } };
  assert.equal(S.moveCheck(fixed, 'S2', { cfg, venue: 'STAY' }), null);
  assert.match(S.moveCheck(fixed, 'A1', { cfg, venue: 'STAY' }), /固定位/);
  assert.match(S.moveCheck(fixed, 'S2', { cfg, venue: 'STAY', dst: { id: 'x' } }), /不能併單/);
  assert.match(S.moveCheck(fixed, '', { cfg, venue: 'STAY', toTakeout: true }), /外帶/);
  assert.match(S.moveCheck(pub, 'S2', { cfg, venue: 'STAY' }), /三樓開放區 Public Zone.*二樓專屬區 Private Zone/);
  assert.match(S.moveCheck(pub, 'E05', { cfg, venue: 'STAY' }), /三樓開放區 Public Zone 不需換位/);
  assert.equal(S.moveCheck(member, 'S4', { cfg, venue: 'STAY' }), null);
});

test('二樓專屬區 Private Zone 會籍掃碼入場：算二樓專屬區 Private Zone、不佔公共位、也不重複算進二樓專屬區 Private Zone 現場數（已由會籍計入）', () => {
  const s = { status: 'open', table_no: 'S3', items: [{ item_id: 'm_stay_space_member_entry', space_role: 'plan', qty: 1 }], space: { seat: 'S3', headcount: 1, in_at: '2026-12-28T05:00:00Z', assigned: true } };
  assert.equal(S.isAssignedSession(s), true);
  assert.equal(S.occupancyOpen([s]), 0);
  assert.equal(S.occupancyAssigned([s]), 0);
});

test('等等空間 POS 有「其他」現場輸入金額品項', () => {
  const o = S.STAY_ITEMS.find(x => x.id === 'm_stay_other');
  assert.ok(o && o.custom_price === true && o.pos_only === true && o.cat === 'OTHER' && o.venue === 'STAY');
});

test('接線：入場／報到／掃碼用 seatRequired；換桌路由空間分支用 moveCheck；前端換位只列席位', () => {
  const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.equal((server.match(/posSpace\.seatRequired\(/g) || []).length, 3);
  assert.match(server, /posSpace\.isSpaceSession\(src\)\)\{[^]*?posSpace\.moveCheck\(src,table,/);
  assert.match(server, /menu_stay_other_v1/);
  const ui = fs.readFileSync(new URL('../public/pos-space.js', import.meta.url), 'utf8');
  assert.match(ui, /function spaceMove\(cur, reload\)/);
  assert.match(ui, /三樓開放區 Public Zone <small>/);
  const ops = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
  assert.match(ops, /if\(SPACE_ON&&cur\.space&&typeof spaceMove==='function'\)return spaceMove\(cur,reload\);/);
});
