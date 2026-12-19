import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('public/rewind-nye-2026');
const index = path.join(root, 'index.html');
const server = fs.readFileSync('server.js', 'utf8');

assert.ok(fs.existsSync(index), '活動前端必須由 /rewind-nye-2026/ 提供 index.html');
const html = fs.readFileSync(index, 'utf8');
assert.match(html, /https:\/\/app\.emoji\.tw\/e\/nye-2026/, '所有報名 CTA 必須導向正式報名系統');
assert.doesNotMatch(html, /早鳥|零食吧|點播/, '早鳥已截止、零食吧與點播台已取消（計畫書 v5.2），活動頁不得再出現');
assert.match(html, /四項內容/, '票券內容依計畫書 v5.2 為 4 項');
assert.doesNotMatch(html, /rewind-nye-2026-preview\.pages\.dev/, '正式頁不得依賴舊 Cloudflare Pages 網域');
assert.match(server, /app\.get\(\['\/rewind','\/rewind\/'\],[\s\S]{0,180}res\.redirect\(301,'\/rewind-nye-2026\/'\)/, '短網址 /rewind/ 必須永久重新導向至正式活動頁');

console.log('REWIND 活動靜態頁部署契約通過');
