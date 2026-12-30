import test from 'node:test';
import assert from 'node:assert/strict';
import { RUN, TOOLS } from '../lib/pos-store-tools.js';
import staff from '../lib/pos-staff.js';
import inventory from '../lib/pos-inventory.js';
import payments from '../lib/pos-payment-methods.js';
import hours from '../lib/reservation-hours.js';
import orders from '../lib/table-orders.js';
import pos from '../lib/pos-mcp.js';
import { staffHandler, websiteHandler } from '../lib/unified-mcp.js';

class ToolError extends Error {}
test('新門市工具可由品牌連線探索，但只有 POS OAuth 綁定者可執行', async () => {
  const calls = [];
  const venue = 'CAFE';
  const ctx = { venue, routes: () => [], call: async (method, path, body) => {
    calls.push({ method, path, body });
    return { status: 201, data: { ok: true, id: 'sh_demo' } };
  } };
  const list = { jsonrpc: '2.0', method: 'tools/list', id: 1 };
  const args = { day: '2098-06-01', start: '08:00', end: '16:00', staff_id: 'st_example' };
  const request = (extra = {}) => ({ jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'pos_shift_add', arguments: { ...args, ...extra } } });
  const bound = staffHandler({ ...ctx, grant: { venue, staff: { id: 'st_bound' } } });
  const web = websiteHandler({ member: true });
  const legacy = (await pos.handle(list, ctx)).result.tools;
  const mine = (await bound(list)).result.tools;
  for (const t of TOOLS) {
    assert.ok(legacy.some(old => old.name === t.name));
    assert.ok(mine.some(current => current.name === t.name));
  }
  assert.ok((await pos.handle(request(), ctx)).result.isError);
  assert.equal((await web(request())).error.code, -32602);
  assert.equal((await bound(request({ venue: 'BAR' }))).error.code, -32602);
  assert.equal((await bound(request({ staff_pin: '0123' }))).error.code, -32602);
  assert.ok((await bound(request({ start: '25:00' }))).result.isError);
  assert.equal(calls.length, 0);
  const reply = await bound(request());
  assert.deepEqual(reply.result.structuredContent, { venue, ok: true, id: 'sh_demo' });
  assert.deepEqual(calls, [{ method: 'POST', path: '/api/admin/shifts', body: { venue, ...args } }]);
});

const fixture = (data = {}, venue = 'CAFE') => {
  const calls = [];
  const call = async (method, path, body) => {
    calls.push({ method, path, body });
    return { status: 200, data: typeof data === 'function' ? data(method, path, body) : data };
  };
  const run = (name, args = {}) => RUN['pos_' + name]({ venue, ...args }, call, { ToolError });
  return { run, calls };
};

test('門市工具區分查詢與寫入，不接受額外欄位、操作人或憑證', async () => {
  assert.equal(TOOLS.length, 18);
  assert.equal(TOOLS.filter(t => t.annotations.readOnlyHint).length, 8);
  assert.deepEqual(Object.keys(RUN).sort(), TOOLS.map(t => t.name).sort());
  const { run, calls } = fixture();
  for (const { name, inputSchema } of TOOLS) {
    assert.equal(inputSchema.additionalProperties, false);
    assert.doesNotMatch(JSON.stringify(inputSchema.properties), /"venue"|"operator_id"|pin"/);
    await assert.rejects(run(name.slice(4), { operator_id: 'wrong' }), ToolError);
  }
  for (const field of ['manager_pin', 'staff_pin', 'pin', 'operator_id', 'headers', 'body']) {
    await assert.rejects(run('staffing', { [field]: 'unknown' }), ToolError);
  }
  await assert.rejects(run('shifts', { venue: 'OTHER' }), ToolError);
  await assert.rejects(run('shifts', { from: '2027-02-29' }), ToolError);
  await assert.rejects(run('inventory_moves', { inv_id: '../staff' }), ToolError);
  await assert.rejects(run('reservation_status', { status: 'arrived', reservation_id: 'a?venue=BAR' }), ToolError);
  assert.equal(calls.length, 0);
});

test('班表只帶本店查詢條件，新增與排休沿用 POS 欄位', async () => {
  const day = '2098-06-01', staff_id = 'st_demo';
  const { run, calls } = fixture({
    shifts: [{ venue: 'CAFE', staff_id }, { venue: 'BAR' }],
    staffing: [{ venue: 'BAR' }, { venue: 'CAFE', headcount: 2 }],
    days_off: [{ day: '2098-05-31' }, { day }],
    staff: [{ name: 'Not included' }], csv: 'Not included',
  });
  const result = await run('shifts', { from: day, staff_id });
  assert.deepEqual(result.shifts, [{ venue: 'CAFE', staff_id }]);
  assert.equal(result.csv, undefined);
  assert.equal(result.staff, undefined);
  assert.equal(calls[0].path, '/api/admin/shifts?venue=CAFE&from=2098-06-01&staff_id=st_demo');
  assert.deepEqual((await run('staffing')).staffing, [{ venue: 'CAFE', headcount: 2 }]);
  assert.deepEqual((await run('days_off', { from: day })).days_off, [{ day }]);
  await run('shift_add', { staff_id, day, start: '09:00', end: '13:00' });
  assert.equal(calls[3].method, 'POST');
  assert.equal(staff.shiftInput(calls[3].body, { own: ['CAFE'] }).venue, 'CAFE');
  await run('day_off_set', { staff_id, day, note: '排休' });
  assert.equal(calls[4].path, '/api/admin/shifts/days-off');
  assert.equal(staff.dayOffInput(calls[4].body).day, day);
});

test('補卡與打卡不允許指定其他員工', async () => {
  const { run, calls } = fixture({}, 'STAY');
  await assert.rejects(run('attendance_punch', { type: 'in', staff_id: 'someone' }), ToolError);
  await assert.rejects(run('attendance_makeup', { reason: '忘了刷卡' }), ToolError);
  await run('attendance_punch', { type: 'break_start' });
  await run('attendance_makeup', { clock_in: '2026-12-29T09:00', reason: '忘了打卡' });
  assert.deepEqual(calls, [
    { method: 'POST', path: '/api/admin/attendance/punch', body: { venue: 'STAY', type: 'break_start' } },
    { method: 'POST', path: '/api/admin/attendance/makeup', body: { venue: 'STAY', clock_in: '2026-12-29T09:00', reason: '忘了打卡' } },
  ]);
});

test('庫存品項和異動分開，品項更新不會把共用品項轉店', async () => {
  const { run, calls } = fixture({
    items: [{ id: 'milk', venue: 'TTH' }, { id: 'tea', venue: 'CAFE' }],
    moves: [{ id: 1 }, { id: 2 }], csv: 'raw',
  });
  await assert.rejects(run('inventory_item_save', { inv_id: 'milk', safety_qty: 3 }), ToolError);
  await assert.rejects(run('inventory_move', { inv_id: 'tea', type: 'waste', qty: 3 }), ToolError);
  assert.ok(calls.every(c => c.method === 'GET'));
  await run('inventory_item_save', { name: '茶葉', unit: 'g' });
  assert.equal(inventory.itemInput(calls.at(-1).body).venue, 'CAFE');
  await run('inventory_item_save', { inv_id: 'tea', safety_qty: 2 });
  assert.deepEqual(calls.at(-1), { method: 'PATCH', path: '/api/admin/inventory/items/tea', body: { venue: 'CAFE', safety_qty: 2 } });
  await run('inventory_move', { inv_id: 'tea', type: 'in', qty: 8, amount: 16 });
  assert.equal(calls.at(-1).path, '/api/admin/inventory/items/tea/moves');
  assert.equal(inventory.moveInput(calls.at(-1).body, { qty: 0 }).unit_cost, 2);
  const result = await run('inventory_moves', { inv_id: 'tea', limit: 1 });
  assert.equal(calls.at(-1).path, '/api/admin/inventory/moves?venue=CAFE&inv_id=tea');
  assert.equal(result.truncated, true);
  assert.deepEqual(result.moves, [{ id: 1 }]);
  assert.equal(result.csv, undefined);
});

test('訂位寫入拒絕錯店時段，保留欄位並預設不另發狀態通知', async () => {
  const { run, calls } = fixture();
  const input = { date: '2098-07-01', time: '10:00', name: '測試', party_size: 4, phone: '0000000000' };
  await assert.rejects(run('reservation_save', { ...input, time: '21:00' }), ToolError);
  await assert.rejects(run('reservation_save', { ...input, reservation_id: 'dr_demo' }), ToolError);
  assert.equal(calls.length, 0);
  await run('reservation_save', input);
  await run('reservation_save', { ...input, reservation_id: 'dr_demo', note: '保留備註', email: '' });
  await run('reservation_status', { reservation_id: 'dr_demo', status: 'confirmed' });
  assert.equal(calls[0].path, '/api/admin/reservations');
  assert.equal(calls[1].method, 'PATCH');
  assert.equal(calls[1].path, '/api/admin/reservations/dr_demo');
  assert.equal(calls[1].body.note, '保留備註');
  assert.equal(calls[2].body.notify, false);
  assert.equal(calls[2].body.venue, 'CAFE');
});

test('訂位時段單日及每週調整，其他日期和其他店沿用', async () => {
  const mine = t => orders.reservationVenue(t) === 'CAFE';
  const initial = { weekly: { 2: ['09:00', '20:00'] }, dates: { '2098-01-01': ['10:00', '21:00'] } };
  const view = { venue: 'CAFE', ...hours.venueView(initial, mine) };
  const { run, calls } = fixture(view);
  assert.deepEqual((await run('reservation_hours')).dates, { '2098-01-01': ['10:00'] });
  await assert.rejects(run('reservation_hours_set', { weekday: 0, slots: ['21:00'] }), ToolError);
  await assert.rejects(run('reservation_hours_set', { weekday: 0, date: '2098-01-01', slots: [] }), ToolError);
  assert.ok(calls.every(c => c.method === 'GET'));
  await run('reservation_hours_set', { weekday: 2, slots: [] });
  const change = calls.at(-1);
  assert.equal(change.method, 'PUT');
  assert.equal(change.path, '/api/admin/reservation-hours');
  const merged = hours.mergeVenue(initial, change.body, mine);
  assert.deepEqual(merged.weekly[2], ['20:00']);
  assert.deepEqual(merged.dates['2098-01-01'], ['10:00', '21:00']);
  await run('reservation_hours_set', { date: '2098-01-01', slots: ['09:00'] });
  const special = hours.mergeVenue(initial, calls.at(-1).body, mine);
  assert.deepEqual(special.dates['2098-01-01'], ['09:00', '21:00']);
  assert.deepEqual(special.weekly, initial.weekly);
});

test('收款帳戶由門市推導適用群組，無法覆寫，REST 拒絕不會自動重試', async () => {
  for (const venue of ['BAR', 'CAFE', 'STAY', 'REST']) {
    const { run, calls } = fixture({ payment_methods: [{ group: 'FNB' }, { group: 'SPACE' }, { builtin: true }] }, venue);
    const group = payments.groupOf(venue);
    await assert.rejects(run('payment_method_add', { label: '付款', group: 'FNB' }), ToolError);
    assert.deepEqual((await run('payment_methods')).payment_methods, [{ group }, { builtin: true }]);
    await run('payment_method_add', { label: '付款' });
    assert.deepEqual(calls[1], { method: 'POST', path: '/api/admin/payment-methods', body: { venue, label: '付款', group } });
  }
  let attempts = 0;
  await assert.rejects(RUN.pos_payment_method_add({ venue: 'CAFE', label: '付款' }, async () => {
    attempts++;
    throw new ToolError('需要店長');
  }, { ToolError }), /需要店長/);
  assert.equal(attempts, 1);
});

test('營收小結與紀錄限定本店並移除非必要個資', async () => {
  const row = { id: 'reg_demo', venue: 'CAFE', expected_cash: 200, sales: { amount: 100, payer: 'PII' }, online_prepaid: 'PII' };
  const { run } = fixture({ ...row, registers: [row, { venue: 'BAR' }], logs: [
    { venue: '', action: '未知門市' }, { venue: 'CAFE', action: '新增品項' }, { venue: 'BAR', action: '其他' },
  ] });
  const report = await run('register_report');
  assert.deepEqual(report.registers, [{ id: 'reg_demo', expected_cash: 200, sales: { amount: 100 }, counts: [] }]);
  assert.deepEqual(await run('register_report', { register_id: 'reg_demo' }), report);
  assert.deepEqual((await run('operation_logs')).logs, [{ action: '新增品項' }]);
});
