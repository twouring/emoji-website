import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');

test('在咖啡桌況可長按桌號切換處理中，並以紅色顯示', () => {
  const ops = read('public/pos-ops.js');
  const css = read('public/pos-ops.css');
  assert.match(ops, /function bindHandlingLongPress\(host,reload\)/);
  assert.match(ops, /setTimeout\([\s\S]{0,300}650\)/, '長按 650ms，短按不誤觸');
  assert.match(ops, /handling',\{method:'POST'/);
  assert.match(ops, /SCOPE==='CAFE'&&!s\.takeout&&s\.handling/);
  assert.match(ops, /pos-handling-tag/);
  assert.match(css, /\.pos-table\.handling\{border:2px solid var\(--danger\);background:var\(--danger-soft\)\}/);
});

test('後端持久化處理中人員，桌況讀回並限制在咖啡', () => {
  const server = read('server.js');
  assert.match(server, /handling_staff_id TEXT, ADD COLUMN IF NOT EXISTS handling_staff_name TEXT/);
  assert.match(server, /app\.post\('\/api\/admin\/orders\/sessions\/:id\/handling',auth,adminOnly,requireDb/);
  assert.match(server, /if\(s\.venue!=='CAFE'\)return res\.status\(403\)/);
  assert.match(server, /resolveOperator\(req,req\.body\?\.operator_id\)/);
  assert.match(server, /UPDATE table_sessions SET handling_staff_id=\$2,handling_staff_name=\$3,updated_at=now\(\)/);
  assert.match(server, /handling:s\.handling_staff_id\?\{id:s\.handling_staff_id,name:s\.handling_staff_name\|\|''\}:null/);
});
