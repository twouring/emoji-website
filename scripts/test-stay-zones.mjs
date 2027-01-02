import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const space = require('../lib/pos-space');
const { publicText, publicContent } = require('../lib/public-copy');
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const open = '三樓開放區 Public Zone', privateZone = '二樓專屬區 Private Zone';

test('等等空間三語購票頁與會員 App 同時標示區名與設施', () => {
  for (const [lang, names, terms] of [
    ['', [open, privateZone], ['閣樓', '貓咪房', '電話亭', '淋浴間', '交誼廳', '電視', '音響']],
    ['en/', ['3F Public Zone', '2F Private Zone'], ['loft', 'cat room', 'phone booth', 'shower', 'lounge', 'TV', 'sound system']],
    ['ja/', ['3階開放エリア Public Zone', '2階専用エリア Private Zone'], ['ロフト', '猫', '電話ブース', 'シャワー', 'ラウンジ', 'テレビ', 'オーディオ']]
  ]) {
    for (const file of ['public/m.html', 'public/' + lang + 'system.html', ...['cis','book'].map(page => 'public/brand-sites/' + lang + 'stay-square-' + page + '.html')]) {
      const page = read(file);
      for (const word of [...names, ...terms]) assert.ok(page.includes(word), file + ' ' + word);
      assert.doesNotMatch(page, /自由席|指定席|\b(?:open|assigned)[ -]seats?\b(?!-\d)/i, file);
    }
  }
  for (const id of ['assigned_6h', 'assigned_12h', 'assigned_6h_peak', 'assigned_12h_peak', 'assigned_month']) {
    const item = space.STAY_ITEMS.find(it => it.id === space.STAY_PLAN_ITEMS[id]);
    assert.ok(item.zh.includes(privateZone));
    for (const term of [open,'淋浴間','交誼廳','電視','音響']) assert.ok(item.note.includes(term), id + ' ' + term);
  }
  assert.match(read('server.js'), /alignStayMenuOnce\('menu_stay_zones_v1', posSpace.alignStayZones\)/);
});

test('POS 的舊品名只換文字，保留自訂價格、備註、其他品牌與交易識別碼', () => {
  const ticket = {venue:'STAY',id:space.STAY_PLAN_ITEMS.assigned_12h_peak,zh:'空間使用費｜指定席全日 12 小時（尖峰）',
    en:'Assigned seat · 12 hours (peak)',ja:'指定席・全日12時間（ピーク）',ko:'지정석 · 12시간（피크）',
    space_minutes:720,price:1250,note:'店內備註',published:false};
  const day = {venue:'STAY',id:space.STAY_PLAN_ITEMS.day_4h,zh:'自由席半日 6 小時',note:'公共區座位、Wi‑Fi、電源、自助吧。指定席另計。'};
  const rest = {venue:'REST',id:'rest',zh:'指定席號'};
  const items = structuredClone([day,ticket,rest]);
  assert.deepEqual(space.alignStayZones(items), [day.id,ticket.id]);
  assert.equal(items[0].zh, open + ' 半日 6 小時');
  assert.match(items[0].note,/閣樓、貓咪房、電話亭/);
  assert.deepEqual(items[1], {...ticket,zh:'空間使用費｜' + privateZone + ' 全日 12 小時（尖峰）',
    en:'2F Private Zone · 12 hours (peak)',ja:'2階専用エリア Private Zone・全日12時間（ピーク）',ko:'2층 전용 구역 Private Zone · 12시간（피크）'});
  assert.deepEqual(items[2],rest);
  assert.deepEqual(space.alignStayZones(items), []);
});

test('POS 補印新舊票券都按原票費率，顯示新區名', () => {
  const source = read('public/pos-space.js');
  const ui = vm.runInNewContext(source.slice(0, source.indexOf('function spaceLeaveAt')) + '\n({spaceOvertimeItem,spaceShortName})',
    {SCOPE:'STAY', MENU_DOC:{items:space.STAY_ITEMS}});
  for (const [old,label,rate] of [['自由席半日',open,50],['指定席全日',privateZone,100],['指定席半日（尖峰）',privateZone,150]]) {
    const renamed = ui.spaceShortName('空間使用費｜' + old);
    assert.ok(renamed.startsWith(label));
    for (const plan of [old,renamed]) assert.equal(ui.spaceOvertimeItem('SPACE',{plan}).price, rate);
  }
});

test('CMS 保留區名、閣樓和連結，也能顯示過往公告的新區名', () => {
  const body = '<b>' + privateZone + '</b> 包含' + open + '，可使用閣樓、貓咪房和電話亭。';
  assert.equal(publicText(body), body);
  assert.equal(publicContent({space_3f_zh:body}).space_3f_zh, body);
  assert.equal(publicText('自由席半日'),open + ' 半日');
  assert.equal(publicText('2F Private Zone includes 3F Public Zone.', 'en'),'2F Private Zone includes 3F Public Zone.');
  assert.equal(publicText('指定席・半日','ja'),'2階専用エリア Private Zone・半日');
  assert.equal(publicText('<a href="/3f">指定席</a>'), '<a href="/3f">' + privateZone + '</a>');
});
