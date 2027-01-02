'use strict';

const devMcp = require('./dev-mcp');
const posMcp = require('./pos-mcp');

// Each request receives just one adapter. Restrict direct calls and batches as well as discovery.
function scopedHandler(service, ctx, tools, initialize, validate) {
  const visible = new Set(tools.map(t => t.name));
  return async function handle(msg) {
    if (msg?.jsonrpc === '2.0' && msg.method === 'tools/call') {
      const { name, arguments: args } = msg.params || {};
      if (!visible.has(name) || (validate && !validate(name, args || {}))) {
        return msg.id == null ? null : { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unknown tool or invalid arguments' } };
      }
    }
    const reply = await service.handle(msg, ctx);
    if (reply?.result && msg.method === 'tools/list') reply.result.tools = tools;
    if (reply?.result && msg.method === 'initialize') Object.assign(reply.result, initialize);
    return reply;
  };
}

function websiteHandler(dev) {
  return scopedHandler(devMcp, dev, devMcp.TOOLS.filter(t => dev.member || !devMcp.LOGIN.has(t.name)), {
    serverInfo: { name: 'emoji', title: '言文字官網', version: '1.0.0' },
    instructions: dev.member ? devMcp.INSTRUCTIONS : '可查詢公開活動、場地時段與費用、訂位空檔。',
  });
}

const descriptions = {
  pos_call: '先用 pos_endpoints 查詢路徑，再以綁定員工身分操作本店 POS。修改資料前先確認。',
  pos_endpoints: '查詢本店 POS API 路徑。執行時會核對員工目前職務。',
  pos_menu_save: '新增或修改菜單品項，只改有提供的欄位。單筆修改帶 id，自訂選項譯文用 options_i18n。批次翻譯則只傳 translations，限 1 至 20 項。限內容管理員或店長，先確認本次變更。',
  pos_menu_photo: '以 image_url 或 image_base64 更新品項照片（JPEG、PNG、WebP，最多 5 MB）。限內容管理員或店長。',
  pos_staff_add: '新增本店員工。限店長，不能授予店長職稱。',
  pos_staff_update: '修改或停用本店員工。限店長，不能授予店長職稱。',
  pos_attendance_fix: '修正或刪除本店出勤紀錄。限店長，不可修改自己的紀錄。',
};
const privateField = /^(?:.*_)?pin$|^(?:operator_id|operator_ticket|linked_staff|operator_staff_id)$/i;
const tools = posMcp.TOOLS.map(tool => {
  const { properties, required } = tool.inputSchema;
  const visible = key => !privateField.test(key) && key !== 'venue';
  return { ...tool, description: descriptions[tool.name] || tool.description, inputSchema: {
    ...tool.inputSchema, properties: Object.fromEntries(Object.entries(properties).filter(([k]) => visible(k))),
    required: required.filter(visible),
  } };
});

function safeArgs(value, venue, depth = 0) {
  if (!value || typeof value !== 'object') return true;
  if (depth > 20) return false;
  return Object.entries(value).every(([key, v]) =>
    !privateField.test(key) && (key !== 'venue' || v === venue) && safeArgs(v, venue, depth + 1));
}
const permitted = path => /^\/api\/admin\/[a-zA-Z0-9_:/-]+$/.test(path) &&
  !/^\/api\/admin\/(?:staff\/(?:verify|pin)|pos-devices)(?:\/|$)/i.test(path);

function staffHandler(pos) {
  const ctx = { ...pos, routes: () => pos.routes().filter(r => permitted(r.path)) };
  const available = pos.admin ? tools : tools.filter(t => !t.name.startsWith('pos_admin_') || t.name === 'pos_admin_access');
  return scopedHandler(posMcp, ctx, available, {
    instructions: '已綁定「' + posMcp.LABEL[pos.venue] + '」員工。依現職操作本店。用 pos_admin_access 核對本人的官網後台授權。禁止在對話要求識別碼。變更資料前先取得使用者確認。營業日台北 03:00 換日。',
  }, (name, args) => safeArgs(args, pos.venue) && (name !== 'pos_call' ||
    (['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(args.method) && permitted(args.path))));
}

module.exports = { websiteHandler, staffHandler };
