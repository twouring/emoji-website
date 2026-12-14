import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');

test('在咖啡 POS 有獨立等候區，可登記與移除，不佔用桌號', () => {
  const ops = read('public/pos-ops.js');
  const css = read('public/pos-ops.css');
  assert.match(ops, /const waitlist=SCOPE==='CAFE'\?\(d\.waitlist\|\|\[\]\):\[\]/);
  assert.match(ops, /id="pos-wait-form"/);
  assert.match(ops, /姓名或稱呼/);
  assert.match(ops, /data-wait-remove/);
  assert.match(ops, /api\('\/admin\/orders\/waitlist',\{method:'POST'/);
  assert.match(ops, /api\('\/admin\/orders\/waitlist\/'.+\{method:'DELETE'/);
  assert.match(ops, /<details class="pos-wait-add"><summary>＋ 登記等候<\/summary>/);
  assert.match(css, /\.pos-wait-popover\{position:relative;flex:0 0 auto\}/);
  assert.match(css, /\.pos-waitlist\{position:absolute;right:0;bottom:calc\(100% \+ 8px\)/);
  assert.match(ops, /<details class="pos-wait-popover"/);
  assert.match(ops, /<summary class="pos-wait-thumb"/);
});

test('後端候位資料只在在咖啡桌況回傳，新增與移除都要求操作人員', () => {
  const server = read('server.js');
  assert.match(server, /CREATE TABLE IF NOT EXISTS pos_waitlist/);
  assert.match(server, /const waitlist=venues\?\.includes\('CAFE'\)/);
  assert.match(server, /res\.json\(\{orders,tickets,sessions,occupied,reservations,pause[\s\S]*pickups_other,waitlist\}\)/);
  assert.match(server, /app\.post\('\/api\/admin\/orders\/waitlist',auth,adminOnly,requireDb/);
  assert.match(server, /app\.delete\('\/api\/admin\/orders\/waitlist\/:id',auth,adminOnly,requireDb/);
  assert.match(server, /INSERT INTO pos_waitlist/);
  assert.match(server, /UPDATE pos_waitlist SET status='cancelled'/);
  assert.match(server, /tableLive\.notifyStaff\('waitlist'\)/);
});
