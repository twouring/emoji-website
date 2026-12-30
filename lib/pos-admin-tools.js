'use strict';

// Website administration requires both a live staff grant and the linked user's
// own head office account. The venue key and a manager title never grant this role.
const { tagOf } = require('./member-tags');
const S = (maxLength, description) => ({ type: 'string', maxLength, ...(description && { description }) });
const choice = (...values) => ({ type: 'string', enum: values });
const number = { type: 'integer', minimum: 0 };
const id = { ...S(100), pattern: '^[A-Za-z0-9_-]+$' };
const page = { q: S(80), limit: { type: 'integer', minimum: 1, maximum: 30 }, offset: { ...number, maximum: 100000 } };
const tool = (suffix, title, help, properties = {}, required = [], write = false) => ({
  name: 'pos_admin_' + suffix, title,
  description: (suffix === 'access' ? '' : '限另行授權官網後台的總公司管理員。') + help,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
  annotations: { readOnlyHint: !write, destructiveHint: write, openWorldHint: write },
});

const TOOLS = [
  tool('access', '我的 POS 與後台權限', '查詢已綁定門市、當前職務及官網後台授權狀態。不會更改權限。'),
  tool('events', '官網活動管理清單', '以活動名稱搜尋，含未公開草稿。帶 id 查單場完整文字。', { ...page, id }),
  tool('event_save', '建立或編輯官網活動', '新增需標題，預設私人草稿。修改請先查活動，再帶 id 和變更欄位。時間含時區。發布或變更可能通知報名者，必須先確認。', {
    id, title: S(250), description: S(10000), location: S(500), starts_at: S(40), ends_at: S(40),
    capacity: number, price_twd: { ...number, description: '新活動票價，既有活動請用後台票種設定' },
    visibility: choice('private','members','public'), status: choice('草稿','預告','報名中','已結束'),
  }, [], true),
  tool('announcements', '官網公告管理清單', '搜尋最新消息標題，帶 id 查單筆內容。', { ...page, id }),
  tool('announcement_save', '發布或更新官網公告', '新增需標題及內文，修改請帶 id。儲存後立即顯示，先確認標題、內文和發布日期。', {
    id, title: S(250), content: S(10000), date: { ...S(10), pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' },
    type: choice('月報','季報','重大事項','活動通知','財務摘要'),
  }, [], true),
  tool('members', '搜尋官網會員', '依姓名、電話、電子郵件或會員編號搜尋。只顯示部分聯絡資料以供核對。', page, ['q']),
  tool('member_info', '官網會員與使用權', '查詢指定會員的標籤及近期使用權。', { member_id: id }, ['member_id']),
  tool('member_tag', '設定會員折扣標籤', '另需超級管理員或本店店長權限。staff 員工、shareholder 股東、partner 特約商家、空字串清除。請確認會員和變更。', {
    member_id: id, tag: choice('staff','shareholder','partner',''),
  }, ['member_id','tag'], true),
  tool('member_grant', '發放會員使用權', '依會員編號發放指定方案一次。請先核對使用權和會員，取得明確確認，不得重送。', {
    member_id: id, plan: choice('day_4h','day_12h','month','quarter','year'),
  }, ['member_id','plan'], true),
];

async function authority(q, userId, superEmail) {
  const user = (await q('SELECT id,email,is_admin,admin_brand FROM users WHERE id=$1', [userId])).rows[0];
  if (!user) return null;
  const superUser = !!superEmail && String(user.email || '').toLowerCase() === superEmail;
  if (!superUser && (user.is_admin !== true || user.admin_brand)) return null;
  return { role: 'admin', sub: user.id, email: user.email, super: superUser, brands: null };
}

// Only these four handlers may receive the dedicated, already-validated write.
function writePath(method, path) {
  return method === 'POST' && /^\/api\/admin\/(?:events|updates|entitlements|yan\/members\/[A-Za-z0-9_-]+\/tag)$/.test(path);
}

function validate(schema, args, ErrorType) {
  const { properties, required } = schema;
  if (required.some(k => args[k] === undefined)) throw new ErrorType('請補齊必填欄位。');
  for (const [key, value] of Object.entries(args)) {
    const field = Object.hasOwn(properties, key) && properties[key];
    if (!field || (field.type === 'string' ? typeof value !== 'string' || value.length > field.maxLength
        || (field.pattern && !new RegExp(field.pattern).test(value)) || (field.enum && !field.enum.includes(value))
        : !Number.isSafeInteger(value) || value < field.minimum || value > field.maximum))
      throw new ErrorType('後台參數有誤，請核對工具欄位。');
  }
}

const eventColumns = 'id,title,description,location,starts_at,ends_at,capacity,price_twd,visibility,status';
const updateColumns = "id,title,content,type,to_char(published_at,'YYYY-MM-DD') AS date";
const memberFields = "id,name,right(COALESCE(NULLIF(phone_e164,''),phone,''),3) AS phone_last3,member_tag";
const member = row => ({ id: row.id, name: row.name, phone_last3: row.phone_last3, tag: tagOf(row.member_tag) });
const pageOf = (rows, key, limit, offset, transform = x => x) => ({
  [key]: rows.slice(0, limit).map(transform), next_offset: rows.length > limit ? offset + limit : null,
});

async function run(tool, input, ctx) {
  const { ToolError, grant, admin, q } = ctx;
  const { venue, ...a } = input;
  const access = tool.name === 'pos_admin_access';
  const hint = '需要總公司後台權限。請到服務帳號重新綁定言文字 POS MCP，並在授權頁勾選「同時授權官網後台」。';
  if (!access && !admin) throw new ToolError(hint);
  validate(tool.inputSchema, a, ToolError);
  if (access) return { venue, role: grant.staff.role, web_admin: !!admin,
    member_tag: !!admin && (admin.super || grant.staff.role?.includes('店長') === true),
    ...(admin ? {} : { note: hint }) };
  const { id, limit = 10, offset = 0, q: term = '' } = a;
  const text = term.trim();
  const listParams = [id || null, text, limit + 1, offset];
  const write = async (path, body) => {
    const result = await ctx.write(path, body);
    if (result.status >= 400) throw new ToolError(result.data?.error || '後台拒絕這項變更。');
    return result.data;
  };
  switch (tool.name) {
    case 'pos_admin_events':
      return pageOf((await q(`SELECT ${eventColumns} FROM events WHERE ($1::text IS NULL OR id=$1)
        AND strpos(lower(title),lower($2))>0 ORDER BY starts_at DESC NULLS LAST,id LIMIT $3 OFFSET $4`, listParams)).rows,
        'events',limit,offset,row => id ? row : { ...row, description: undefined });
    case 'pos_admin_announcements':
      return pageOf((await q(`SELECT ${updateColumns} FROM updates WHERE ($1::text IS NULL OR id=$1)
        AND strpos(lower(title),lower($2))>0 ORDER BY published_at DESC NULLS LAST,id LIMIT $3 OFFSET $4`,listParams)).rows,
        'announcements',limit,offset,row => id ? row : { ...row, content: undefined });
    case 'pos_admin_event_save':
    case 'pos_admin_announcement_save': {
      const event = tool.name === 'pos_admin_event_save';
      if (!id && (!a.title?.trim() || (!event && !a.content?.trim()))) throw new ToolError('請填寫完整標題與必要內容。');
      if (id && Object.keys(a).length === 1) throw new ToolError('請指定要修改的內容。');
      if (event && id && a.price_twd !== undefined) throw new ToolError('既有活動的票價請在官網票種設定修改。');
      if (a.date && (!Number.isFinite(Date.parse(a.date)) || new Date(a.date).toISOString().slice(0,10) !== a.date))
        throw new ToolError('日期無效。');
      return write(event ? '/api/admin/events' : '/api/admin/updates',
        event && !id ? { visibility: 'private', status: '草稿', ...a } : a);
    }
    case 'pos_admin_members': {
      if (!text) throw new ToolError('請指定會員姓名、電話、電子郵件或編號。');
      const rows = (await q(`SELECT ${memberFields} FROM users WHERE id=$1 OR lower(email)=lower($1)
        OR strpos(lower(name),lower($1))>0 OR phone=$1 OR phone_e164=$1 OR replace(phone_e164,'+886','0')=$1
        ORDER BY id LIMIT $2 OFFSET $3`,[text,limit+1,offset])).rows;
      return pageOf(rows,'members',limit,offset,member);
    }
    case 'pos_admin_member_info': {
      const row = (await q(`SELECT ${memberFields} FROM users WHERE id=$1`,[a.member_id])).rows[0];
      if (!row) throw new ToolError('查無會員。');
      const rights = await q('SELECT id,plan,starts_at,ends_at FROM entitlements WHERE user_id=$1 ORDER BY purchased_at DESC LIMIT 10',[a.member_id]);
      return { member: member(row), entitlements: rights.rows };
    }
    case 'pos_admin_member_tag':
      if (!admin.super && !grant.staff.role?.includes('店長')) throw new ToolError('更新會員折扣標籤需超級管理員或本店店長權限。');
      return write('/api/admin/yan/members/' + a.member_id + '/tag', { tag: a.tag, venue });
    case 'pos_admin_member_grant': {
      const result = await write('/api/admin/entitlements', { user_id: a.member_id, plan: a.plan });
      return { ok: true, id: result.entitlement.id, member_id: a.member_id, plan: a.plan };
    }
  }
  throw new ToolError('不支援的後台操作。');
}

const RUN = Object.fromEntries(TOOLS.map(t => [t.name, (args, _call, ctx) => run(t, args, ctx)]));
module.exports = { TOOLS, RUN, authority, writePath };
