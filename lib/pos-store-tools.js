'use strict';

// These calls go through the authenticated POS REST adapter. The server supplies
// venue and operator, including when the target is a different employee.
const { VENUES } = require('./entities');
const { groupOf } = require('./pos-payment-methods');
const { MANUAL_TYPES } = require('./pos-inventory');
const { reservationVenue } = require('./table-orders');

const TOOLS = [];
const RUN = Object.create(null);
const id = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,80}$' };
const day = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: '日期 YYYY-MM-DD' };
const time = { type: 'string', pattern: '^(?:[01]\\d|2[0-3]):[0-5]\\d$', description: '台北時間 HH:MM' };
const at = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}T(?:[01]\\d|2[0-3]):[0-5]\\d$', description: '台北時間 YYYY-MM-DDTHH:MM' };
const range = { from: day, to: day };
const str = maxLength => ({ type: 'string', maxLength });
const flag = { type: 'boolean' };
const choice = (...values) => ({ type: 'string', enum: values });
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const pick = (obj, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(obj, k)).map(k => [k, obj[k]]));
const inStore = (rows, venue) => rows.filter(r => r.venue === venue);

// JSON-RPC callers can skip client-side schema validation. Reject unknown fields,
// non-scalar query values and malformed path segments before making a REST call.
function valid(schema, value) {
  if (schema.type === 'array')
    return Array.isArray(value) && value.length <= schema.maxItems && value.every(v => valid(schema.items, v));
  if (schema.type === 'string') {
    if (typeof value !== 'string' || value.length > schema.maxLength ||
        (schema.enum && !schema.enum.includes(value)) || (schema.pattern && !new RegExp(schema.pattern).test(value))) return false;
    if (schema === day || schema === at) {
      const date = value.slice(0, 10);
      const d = new Date(date + 'T00:00:00Z');
      return Number.isFinite(+d) && d.toISOString().startsWith(date + 'T');
    }
    return true;
  }
  if (schema.type === 'boolean') return typeof value === 'boolean';
  return Number.isFinite(value) && (schema.type !== 'integer' || Number.isInteger(value)) &&
    value >= schema.minimum && value <= schema.maximum;
}

function define(name, title, description, readOnlyHint, properties, required, run) {
  const inputSchema = { type: 'object', properties, required, additionalProperties: false };
  TOOLS.push({ name, title, description, inputSchema, annotations: { readOnlyHint, openWorldHint: name.startsWith('pos_reservation_') && !readOnlyHint } });
  RUN[name] = async ({ venue, ...args }, call, ctx) => {
    const fail = message => { throw new ctx.ToolError(message); };
    if (!VENUES.includes(venue)) fail('請先綁定這家門市。');
    for (const k of required) {
      if (!Object.hasOwn(args, k) || (typeof args[k] === 'string' && !args[k].trim())) fail('缺少必填欄位 ' + k);
    }
    for (const [k, v] of Object.entries(args)) {
      if (!Object.hasOwn(properties, k) || !valid(properties[k], v)) fail('請核對工具欄位 ' + k);
    }
    if (args.from && args.to && args.from > args.to) fail('結束日期不可早於開始日期。');
    const request = async (method, path, body) => {
      const response = await call(method, '/api/admin/' + path, body);
      if (!response.data || response.status >= 400 || (response.data.venue && response.data.venue !== venue))
        fail('POS 未確認本店資料，請先查核結果。');
      return response.data;
    };
    const get = (path, params = {}) => request('GET', path + '?' + new URLSearchParams({ venue, ...params }));
    const write = (path, body, method = 'POST') => request(method, path, { ...body, venue });
    const result = await run(args, { venue, get, write, fail });
    return { ...result, venue };
  };
}

define('pos_shifts', '查詢班表', '查詢本店排班，預設本週，可用 staff_id 篩選員工。', true,
  { ...range, staff_id: id }, [], async (a, { venue, get }) => {
    const { from, to, shifts } = await get('shifts', a);
    return { from, to, shifts: inStore(shifts, venue) };
  });

define('pos_shift_add', '新增班次', '先查班表及排休，再確認本店員工、營業日與起迄時間。結束早於開始視為跨日。', false,
  { staff_id: id, day, start: time, end: time, note: str(120) }, ['staff_id', 'day', 'start', 'end'],
  (a, { write }) => write('shifts', a));

define('pos_days_off', '查詢排休', '查詢本店員工排休，預設從本週一開始。', true, range, [],
  async (a, { get }) => {
    const { from, to, days_off } = await get('shifts/days-off', a);
    return { from: a.from || from, to, days_off: days_off.filter(row => !a.from || row.day >= a.from) };
  });

define('pos_day_off_set', '登記排休', '登記一位員工的排休日期。若已有排休會更新備註，請先核對。', false,
  { staff_id: id, day, note: str(120) }, ['staff_id', 'day'], (a, { write }) => write('shifts/days-off', a));

define('pos_staffing', '查詢人力需求', '查看本店各時段的目標值班人數。', true, {}, [],
  async (_, { get, venue }) => ({ staffing: inStore((await get('shifts/staffing')).staffing, venue) }));

define('pos_attendance_punch', '本人打卡', '只為綁定員工本人打卡。in 上班、out 下班、break_start 開始休息、break_end 結束休息。', false,
  { type: choice('in', 'out', 'break_start', 'break_end') }, ['type'], (a, { write }) => write('attendance/punch', a));

define('pos_attendance_makeup', '本人補打卡', '補登本人最近七天的出勤，請確認時間及原因。只填下班時間會補上現有上班紀錄。', false,
  { clock_in: at, clock_out: at, break_minutes: integer(0, 1440), reason: str(80) }, ['reason'],
  (a, { write, fail }) => {
    if (!a.clock_in && !a.clock_out) fail('請填寫上班或下班時間。');
    return write('attendance/makeup', a);
  });

define('pos_inventory_moves', '庫存異動明細', '按營業日或品項查詢庫存異動。可用 limit 限制筆數，預設最新 100 筆。', true,
  { ...range, inv_id: id, limit: integer(1, 500) }, [], async ({ limit = 100, ...query }, { get }) => {
    const { from, to, moves } = await get('inventory/moves', query);
    return { from, to, truncated: moves.length > limit, moves: moves.slice(0, limit) };
  });

define('pos_inventory_item_save', '新增或修改庫存品項', '新增時請提供品名與單位。編輯時帶 inv_id，只修改指定欄位。異動數量請用 pos_inventory_move。', false,
  { inv_id: id, name: str(40), unit: str(10), kind: choice('raw', 'prep'), category: str(20),
    safety_qty: { type: 'number', minimum: 0, maximum: 1e7 }, supplier: str(30), note: str(120), active: flag }, [],
  async ({ inv_id, ...fields }, { get, venue, write, fail }) => {
    if (!inv_id) {
      if (!fields.name?.trim() || !fields.unit?.trim() || fields.active === false) fail('新增品項請提供品名、單位，不可直接停用。');
      return write('inventory/items', fields);
    }
    if (!Object.keys(fields).length) fail('請提供要修改的品項欄位。');
    // PATCH also accepts reassignment. Never take ownership of shared stock.
    const item = (await get('inventory')).items.find(i => i.id === inv_id);
    if (item?.venue !== venue) fail('只能修改本店專屬的庫存品項。');
    return write('inventory/items/' + inv_id, fields, 'PATCH');
  });

define('pos_inventory_move', '登記庫存異動', '以庫存單位填 qty。in 進貨、use 耗用、waste 報廢、count 盤點後總量、make 製作備料。報廢需填原因，進貨可填總金額。', false,
  { inv_id: id, type: choice(...MANUAL_TYPES), qty: { type: 'number', minimum: 0, maximum: 1e7 },
    amount: { type: 'number', minimum: 0, maximum: 1e8 }, note: str(120) }, ['inv_id', 'type', 'qty'],
  ({ inv_id, ...fields }, { write, fail }) => {
    if (fields.type !== 'count' && !fields.qty) fail('異動數量必須大於零。');
    if (fields.type === 'waste' && !fields.note?.trim()) fail('請說明報廢原因。');
    if (fields.type !== 'in' && fields.amount !== undefined) fail('只有進貨可以輸入金額。');
    return write('inventory/items/' + inv_id + '/moves', fields);
  });

define('pos_reservation_save', '新增或修改訂位', '核對本店日期、時間、人數、姓名、電話。指定 reservation_id 時修改訂位，請一併填入原 Email 與備註以保留。新增時若填 Email 會寄出確認信。', false,
  { reservation_id: id, date: day, time, party_size: integer(1, 50), name: str(80), phone: str(32),
    email: str(254), note: str(500), internal_note: str(200) }, ['date', 'time', 'party_size', 'name', 'phone'],
  ({ reservation_id, ...fields }, { venue, write, fail }) => {
    if (reservationVenue(fields.time) !== venue) fail('請選擇本店時段。');
    if (reservation_id && (fields.email === undefined || fields.note === undefined))
      fail('修改時請一併提供 Email 與備註，確認要清空時可填空字串。');
    return reservation_id ? write('reservations/' + reservation_id, fields, 'PATCH') : write('reservations', fields);
  });

define('pos_reservation_status', '變更訂位狀態', '確認訂位、到店、未到或取消。只有 notify=true 才會請 POS 寄送通知。', false,
  { reservation_id: id, status: choice('confirmed', 'arrived', 'no_show', 'cancelled'),
    table_no: str(8), staff_note: str(200), notify: flag }, ['reservation_id', 'status'],
  ({ reservation_id, notify = false, ...fields }, { write }) => write('reservations/' + reservation_id + '/status', { ...fields, notify }));

define('pos_reservation_hours', '查詢可訂位時段', '查看本店所有時段、每週限制與特定日期例外。星期 0 是週日。', true,
  {}, [], (_, { get }) => get('reservation-hours'));

define('pos_reservation_hours_set', '設定指定日期或星期的訂位時段', '先查 pos_reservation_hours，指定 date 或 weekday（0＝週日），確認當天完整開放時段 slots，空陣列代表當天停止自助訂位。', false,
  { date: day, weekday: integer(0, 6), slots: { type: 'array', items: time, maxItems: 48 } }, ['slots'],
  async ({ date, weekday, slots }, { venue, get, write, fail }) => {
    if (Boolean(date) === (weekday !== undefined)) fail('指定日期和指定星期請擇一。');
    if (date && date < new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' })) fail('無法變更過去日期的訂位時段。');
    const view = await get('reservation-hours');
    if (view.venue !== venue || !view.weekly || !view.dates || !view.all?.length ||
        slots.some(slot => !view.all.includes(slot) || reservationVenue(slot) !== venue))
      fail('請先核對本店可設定的時段。');
    const weekly = { ...view.weekly }, dates = { ...view.dates };
    if (date) dates[date] = slots;
    else weekly[weekday] = slots;
    return write('reservation-hours', { weekly, dates }, 'PUT');
  });

define('pos_payment_methods', '查詢收款帳戶', '列出本店適用的內建與自訂收款方式和啟用狀態。', true, {}, [],
  async (_, { venue, get }) => {
    const group = groupOf(venue);
    const { payment_methods } = await get('payment-methods');
    return { group, payment_methods: payment_methods.filter(m => m.builtin || m.group === group) };
  });

define('pos_payment_method_add', '新增收款帳戶（店長）', '限店長。依店別新增共用收款方式，餐飲組為在咖啡與三點水，空間組為等等空間與約書旅。請確認名稱及共用範圍。', false,
  { label: str(20) }, ['label'], (a, { venue, write }) => write('payment-methods', { ...a, group: groupOf(venue) }));

define('pos_register_report', '帳本與營收小結', '用 day 查當日各帳本，或依 register_id 查單本明細。包含營收、收款方式、現金與盤點差額，不會關帳。', true,
  { day, register_id: id }, [], async ({ register_id, ...query }, { venue, get, fail }) => {
    if (register_id && query.day) fail('日期與帳本編號請擇一。');
    const result = await get(register_id ? 'registers/' + register_id : 'registers', query);
    const rows = register_id ? [result] : result.registers;
    return { day: result.day, registers: inStore(rows, venue).map(r => ({
      ...pick(r, ['id', 'day', 'opened_at', 'closed_at', 'opening_cash', 'cash_sales', 'expected_cash', 'counted_cash', 'diff', 'keep_cash', 'petty_balance']),
      sales: pick(r.sales || {}, ['orders', 'amount', 'collected', 'tip_amount', 'by_method', 'voided', 'void_amount']),
      counts: (r.counts || []).map(c => pick(c, ['counted_cash', 'expected_cash', 'diff', 'created_at'])),
    })) };
  });

define('pos_operation_logs', '查看門市操作紀錄（店長）', '限店長，按營業日與關鍵字 q 查詢本店操作紀錄。', true,
  { day, q: str(60), limit: integer(1, 200) }, [], async (a, { venue, get }) => {
    const { day, logs } = await get('pos-logs', { limit: 50, ...a });
    return { day, logs: inStore(logs, venue).map(log => pick(log, ['created_at', 'operator_name', 'action', 'detail'])) };
  });

module.exports = { TOOLS, RUN };
