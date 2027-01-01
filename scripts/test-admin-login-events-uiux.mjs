// 後台登入頁與活動管理頁 UI/UX（2026-12-08，依 ui-ux-pro-max 準則）：鎖住主次按鈕、欄位錯誤、狀態篩選、手機卡片、功能收合
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = fs.readFileSync(new URL('../public/admin.html', import.meta.url), 'utf8');
const login = html.slice(html.indexOf('function renderLogin('), html.indexOf('/* ---------- CSV'));

test('登入頁：密碼登入是唯一主按鈕，其他方式為次要全寬按鈕並以「或」分隔', () => {
  assert.equal((login.match(/btn btn--solid/g) || []).length, 1, '只有一顆實心主按鈕');
  assert.match(login, /class="a-login-or" role="separator"/);
  assert.match(login, /<a class="btn btn--ghost" href="\/auth\/google\?redirect=/);
  assert.match(login, /<a class="btn btn--ghost" href="\/event-login\.html\?redirect=/);
  assert.match(html, /\.a-login \.btn\{[^}]*width:100%/);
});

test('登入頁：顯示密碼切換、欄位內錯誤、送出中狀態', () => {
  assert.match(login, /id="admin-login-eye" type="button" aria-controls="admin-login-password" aria-pressed="false"/);
  assert.match(login, /aria-describedby="admin-login-email-error"/);
  assert.match(login, /aria-describedby="admin-login-error"/);
  assert.match(login, /setAttribute\('aria-invalid'/);
  assert.match(login, /setAttribute\('aria-busy','true'\)/);
  assert.match(login, /登入中…/);
  assert.match(login, /novalidate/);
});

function events(evs) {
  const ctx = { EVENT_FIELDS: [], BASE: '/admin', esc: v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), NT: v => 'NT$' + v };
  runInNewContext(html.slice(html.indexOf('function tabEvents('), html.indexOf('function openEventEditor(')), ctx);
  return { ctx, out: ctx.tabEvents({ events: evs, users: [] }) };
}

test('活動清單：狀態膠囊含數量、待審提示、搜尋無結果可清除', () => {
  const year = new Date().getFullYear();
  const { out } = events([
    { id: 'a', title: 'A', status: '報名中', starts_at: `${year}/12/31 21:00`, ends_at: `${year + 1}/01/01 01:00`, capacity: 70, reg_count: 41, checkin_count: 6, tickets: [{ active: true, price_twd: 199 }] },
    { id: 'b', title: 'B', status: '草稿', review_status: 'pending', capacity: 0, reg_count: 0 },
  ]);
  assert.match(out, /data-ev-chip="" aria-pressed="true">全部<span class="ev-chip-n">2</);
  assert.match(out, /data-ev-chip="待審" aria-pressed="false">待審<span class="ev-chip-n">1</);
  assert.match(out, /class="ev-pending-link" data-ev-chip="待審">1 場場地申請待審/);
  assert.match(out, /id="ev-list-status" hidden/, '舊下拉保留給路由 events/applications 使用');
  assert.match(out, /id="ev-list-clear"/);
  assert.match(out, /ev-pill--live/);
  assert.match(out, /ev-pill--wait/);
  assert.match(out, /ev-bar/);
  assert.ok(out.includes(`至 ${year + 1}/1/1`), '跨年至次年須顯示完整年份');
  assert.match(out, /data-label="報名"/);
  assert.match(html, /on\('ev-list-clear','click'/);
});

test('活動清單：手機改卡片、管理鈕不斷行', () => {
  assert.match(html, /@media\(max-width:860px\)\{\s*\.ev-table-wrap\{/);
  assert.match(html, /\.a-events-table tr\{display:grid/);
  assert.match(html, /\.a-events-table \.event-manage-button\{min-width:5em;max-width:none;white-space:nowrap\}/);
});

test('單場管理：返回連結、統計格、手機「切換功能」收合，自動開預設分頁不捲動', () => {
  const mgr = html.slice(html.indexOf('function showEventManager('), html.indexOf('function applicationTime('));
  assert.match(mgr, /class="ev-back" href="\$\{BASE\}\/events" data-event-manager-close>‹ 返回活動清單/);
  assert.match(mgr, /<dl class="ev-stats">/);
  assert.match(mgr, /class="event-task-toggle" aria-expanded="false" aria-controls="ev-task-panel"/);
  assert.match(mgr, /globalThis\.__evAutoTask=true/);
  assert.match(html, /const autoOpened=!!globalThis\.__evAutoTask/);
  assert.match(html, /if\(!autoOpened\) host\.scrollIntoView/);
  assert.match(html, /\.event-task-panel\{display:none\}\s*\.event-task-panel\.is-open\{display:block\}/);
});

test('單場管理：功能分類頁籤＋子項，票券子導覽在管理頁內隱藏', () => {
  const mgr = html.slice(html.indexOf('function showEventManager('), html.indexOf('function applicationTime('));
  assert.match(mgr, /class="ev-gtabs" role="tablist" aria-label="功能分類"/);
  assert.match(mgr, /data-group-tab="\$\{k\}" aria-selected="false"/);
  for (const key of ['guests', 'tickets', 'page', 'data', 'more']) assert.match(mgr, new RegExp(`'${key}'\\)`));
  assert.match(mgr, /const setGroup=key=>/);
  assert.match(html, /\.event-task-nav>\.event-task-group\{display:none\}/);
  assert.match(html, /#ev-hosts \.ticket-workspace-nav\{display:none\}/);
});

test('名單：每列主動作＋「更多」選單，退款與拒絕標為危險，批次按鈕未勾選時停用', () => {
  const regs = html.slice(html.indexOf('async function showRegs('), html.indexOf('async function showRegs(') + 30000);
  assert.match(regs, /<details class="rg-more"><summary aria-label=/);
  assert.match(regs, /class="rg-danger" data-refund=/);
  assert.match(regs, /class="rg-danger" data-guest-decline=/);
  assert.match(regs, /class="pill ev-pill ev-pill--\$\{st\[1\]\}"/);
  assert.match(regs, /\['rg-approve-selected','rg-decline-selected','rg-status-selected'\]\.forEach\(id=>\{const b=document\.getElementById\(id\);if\(b\)b\.disabled=!n;\}\)/);
  assert.doesNotMatch(regs, /id="rg-close"/, '名單是預設分頁，不再有「關閉名單」');
  assert.match(html, /\.rg-more>summary\{[^}]*white-space:nowrap/);
});
