'use strict';

// One request, two independent credentials. Never pass the POS call adapter to a
// member tool (or vice versa), including inside a mixed JSON-RPC batch.
const devMcp = require('./dev-mcp');
const posMcp = require('./pos-mcp');

function createHandler(dev, pos) {
  const tools = devMcp.TOOLS.filter(t => dev.member || !devMcp.LOGIN.has(t.name));
  if (pos) tools.push(...posMcp.TOOLS);
  const visible = new Set(tools.map(t => t.name));
  const posNames = new Set(posMcp.TOOLS.map(t => t.name));

  return async function handle(msg) {
    if (msg?.jsonrpc !== '2.0') return devMcp.handle(msg, dev);
    if (msg.method === 'tools/call') {
      const name = msg.params?.name;
      if (!visible.has(name)) {
        return msg.id == null ? null : { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unknown or unavailable tool' } };
      }
      return posNames.has(name) ? posMcp.handle(msg, pos) : devMcp.handle(msg, dev);
    }

    const reply = await devMcp.handle(msg, dev);
    if (!reply?.result) return reply;
    if (msg.method === 'tools/list') reply.result.tools = tools;
    if (msg.method === 'initialize') {
      reply.result.serverInfo = { name: 'emoji', title: '言文字', version: '1.0.0' };
      const instructions = [dev.member ? devMcp.INSTRUCTIONS : '可查詢公開活動、場地時段與費用、訂位空檔。'];
      if (pos) instructions.push((await posMcp.handle(msg, pos)).result.instructions);
      reply.result.instructions = instructions.join('\n');
    }
    return reply;
  };
}

module.exports = { createHandler };
