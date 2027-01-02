import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../lib/pos-space.js');

test('等等空間看板、查單、掃碼與列印使用現場座號，保留交易用的 POS 席號', async () => {
  const printed=[];
  const ctx=vm.createContext({SCOPE:'STAY',BRAND_LABEL:{STAY:'等等空間'},POS_TABLE:'',
    esc:String,num:String,canPrint:()=>true,clockText:String,applicationTime:String,toast:()=>{},
    ticketCanvas:rows=>printed.push(rows),starSend:async()=>true});
  const script=file=>fs.readFileSync(new URL('../public/'+file,import.meta.url),'utf8');
  vm.runInContext(script('pos-space.js'),ctx);
  const ops=script('pos-ops.js');
  vm.runInContext(ops.slice(ops.indexOf('function tableFromScan('), ops.indexOf('function pickTableScan(')),ctx);
  const labels=['A3','A4','A5','A6','A7','B3','B4','B5','B6','B7'];
  const codes=S.DEFAULTS.STAY.seats;
  const cfg=S.normalizeSettings({seats:codes.filter(t=>t!=='S1' && t!=='S6'),reserved_seats:['S1','S6']},'STAY');
  cfg.stay_passes=S.stayCatalog({rows:[],blocked:[],now:Date.now(),cfg,left:{}});
  ctx.POS_DATA={space_settings:cfg,sessions:[]};
  const board=ctx.spaceBoardHtml(ctx.POS_DATA);
  for (const [i,label] of labels.entries()) {
    const code=codes[i];
    assert.equal(ctx.spaceSeatLabel(code),label);
    assert.equal(ctx.spaceSeatCode(label.toLowerCase()),code);
    assert.equal(S.seatLabel(code,'STAY'),label);
    assert.deepEqual(codes.filter(t=>S.matchesTable(t,'STAY',label)),[code]);
    assert.equal(ctx.tableFromScan(label,codes.map(table=>({table}))).table,code);
    assert.ok(board.includes('>'+label+'</b>'));
    assert.ok(board.includes('data-space-'+(label.endsWith('3')?'reserved':'seat')+'="'+code+'"'));
  }
  assert.doesNotMatch(board.replace(/<[^>]+>/g,''),/\bS\d+\b/);
  assert.equal(S.matchesTable('S10','STAY','S1'),false);
  assert.equal(ctx.spaceSeatLabel('E01'),'E01');
  ctx.spaceSlipExtras=()=>[];
  await ctx.printSpaceEntry({seat:'S1'});
  await ctx.printSpaceEntry({seat:'S10'},{reprint:true});
  await ctx.printSpaceExit({table:'S6'});
  assert.deepEqual(printed.map(rows=>rows[3].text),['A3','B7','B3']);
  ctx.SCOPE='CAFE';
  assert.equal(ctx.spaceSeatLabel('S1'),'S1');
  assert.equal(ctx.spaceSeatCode('A3'),'A3');
  assert.equal(S.seatLabel('S1','REST'),'S1');
});

test('等等空間預設固定位 S1–S10；舊設定空席位會換成預設，存過新版（seat_v 2）的空陣列保留', () => {
  const d = S.normalizeSettings('', 'STAY');
  assert.deepEqual(d.seats, ['S1','S2','S3','S4','S5','S6','S7','S8','S9','S10']);
  assert.deepEqual(S.normalizeSettings(JSON.stringify({ mode: 'space', seats: [], seat_cats: [] }), 'STAY').seats.length, 10);
  assert.deepEqual(S.normalizeSettings(JSON.stringify({ mode: 'space', seats: [], seat_v: 2 }), 'STAY').seats, []);
  assert.deepEqual(S.normalizeSettings(JSON.stringify({ seats: [] }), 'REST').seats, []);
  assert.equal(S.mergeSettings(d, { seats: 'S1, S2' }, 'STAY').seat_v, 2);
});

test('seatRequired：等等空間二樓專屬區要選固定位，三樓開放區、床墊不用；約書旅照 seat_cats', () => {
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
  assert.match(S.moveCheck(pub, 'S2', { cfg, venue: 'STAY' }), /三樓開放區.*二樓專屬區/);
  assert.match(S.moveCheck(pub, 'E05', { cfg, venue: 'STAY' }), /三樓開放區不需換位/);
  assert.equal(S.moveCheck(member, 'S4', { cfg, venue: 'STAY' }), null);
});

test('二樓專屬區會籍掃碼入場：算二樓專屬區、不佔公共位、也不重複算進二樓專屬區現場數（已由會籍計入）', () => {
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
  assert.match(ui, /三樓開放區 .*spaceAreaButton\('public'\).*<small>/);
  const ops = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
  assert.match(ops, /if\(SPACE_ON&&cur\.space&&typeof spaceMove==='function'\)return spaceMove\(cur,reload\);/);
});
