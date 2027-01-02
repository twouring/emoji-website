import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import space from '../lib/pos-space.js';
import orders from '../lib/table-orders.js';
import content from '../lib/menu-content.js';
import zones from '../lib/stay-zones.js';
import menuNotes from '../lib/menu-ja.js';

const read = file => readFileSync(new URL('../public/' + file, import.meta.url), 'utf8');
const json = items => JSON.stringify({version:1,items});
const langKeys = [['zh-TW','zh','note'],['zh-CN','zh_cn','note_zh_cn'],['en','en','note_en'],['ja','ja','note_ja'],['ko','ko','note_ko']];
const copy = () => structuredClone(space.STAY_ITEMS);

test('STAY migration adds all five names and notes, persists through the POS menu and preserves prices', () => {
  const items = copy();
  assert.equal(items.length, 42);
  for (const item of items) {
    item.en = item.en.replace(/^[23]F /, '');
    for (const field of ['zh_cn','note_zh_cn','note_ja','note_en','note_ko']) delete item[field];
  }
  const other = items.find(it => it.id === 'm_stay_other');
  Object.assign(other, {note_en:menuNotes.noteEnOf('其他','STAY'),note_ja:menuNotes.noteJaOf('其他'),note_ko:menuNotes.noteKoOf('其他','STAY')});
  const before = orders.menuIndex(json(items), 'STAY', {posOnly:true});
  assert.equal(space.alignStayTranslations(items).length, 42);
  assert.deepEqual(space.alignStayTranslations(items), []);
  for (const key of ['note_en','note_ja','note_ko']) assert.match(other[key],/POS/);
  const after = orders.menuIndex(json(items), 'STAY', {posOnly:true});
  assert.equal(after.size, 42);
  assert.equal(orders.menuIndex(json(items), 'STAY').size, 0);
  for (const [id, it] of after) {
    const old = before.get(id);
    for (const k of ['price','published','space_role','space_minutes','pos_only','custom_price']) assert.equal(it[k], old[k], id);
    const view = content.view(it);
    for (const [,name,note] of langKeys) {
      assert.ok(view[name]?.trim(), id + ' ' + name);
      assert.ok(view[note]?.trim(), id + ' ' + note);
    }
    if (it.zh.includes('三樓')) assert.match(it.en, /^3F Public Area/);
    if (it.zh.includes('二樓')) assert.match(it.en, /^2F Private Area/);
    assert.doesNotMatch(it.note_en, /counter|front desk|08:00|03:00/i);
  }
});

test('custom names, notes, availability and unrelated SKUs survive migration and subsequent edits', () => {
  const rows = copy();
  const first = rows[0];
  Object.assign(first, {price:321,published:false,en:'Local pass',note_ko:'매장 설명',stock_left:2,note_en:''});
  const custom = {...rows[1],zh:'其他票',en:'Custom',note:'現場自訂',note_ja:'',note_en:''};
  const other = {...first,venue:'REST'};
  const unknown = {...first,id:'m_stay_custom'};
  const saved = structuredClone([custom,other,unknown]);
  // A branch upgrading directly from before the tariff migration also keeps local copy.
  const older = copy();
  const ticket = older.find(i => i.id === space.STAY_PLAN_ITEMS.assigned_2h);
  Object.assign(ticket,{note:'自訂說明',en:'Store label',note_zh_cn:'自定义说明'});
  assert.deepEqual(space.alignStayPasses(older), []);
  assert.deepEqual(space.alignStayTranslations(older), []);
  assert.equal(ticket.en, 'Store label');
  assert.equal(ticket.note_zh_cn, '自定义说明');
  const expected = structuredClone(first);
  assert.deepEqual(space.alignStayTranslations([first,custom,other,unknown]), [first.id]);
  assert.deepEqual([custom,other,unknown],saved);
  assert.deepEqual({...first,note_en:''},expected);
  const edited = content.editItem(json(rows), {id:first.id,zh_cn:'本店半日',note_zh_cn:'本店说明'}, {venue:'STAY'});
  const translated = content.translateItems(edited.json, [{id:first.id,source_zh:first.zh,note_en:'Local details'}], {venue:'STAY'});
  const item = orders.MenuLib.parseMenuDoc(translated.json).items.find(i => i.id === first.id);
  assert.equal(item.zh_cn, '本店半日');
  assert.equal(item.note_zh_cn, '本店说明');
  assert.equal(item.note_en, 'Local details');
  assert.equal(item.note_ko, '매장 설명');
  assert.equal(item.price, 321);
  assert.equal(item.published, false);
});

test('changing the language on the POS shows the selected ticket description without altering the sale', async () => {
  const nodes = new Map();
  const overlay = {
    classList:{add(){}}, remove(){},
    querySelectorAll: () => [],
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector,{focus(){}});
      return nodes.get(selector);
    }
  };
  const menu = copy(), item = menu[0];
  const context = vm.createContext({
    SCOPE:'STAY', MENU_DOC:{items:menu}, MenuLib:orders.MenuLib, esc:String, num:String,
    POS_DATA:{space_settings:space.normalizeSettings({},'STAY'),sessions:[]},
    document:{body:{appendChild(){}},createElement:()=>overlay}
  });
  vm.runInContext(read('pos-space.js'), context);
  const result = context.pickSpacePlan();
  const selector = nodes.get('[data-plan-lang]');
  assert.ok(selector);
  for (const [locale,name,note] of langKeys) {
    selector.value = locale;
    selector.onchange();
    assert.ok(overlay.innerHTML.includes(item[name].replace(/^空[間间]使用[費费]｜/,'')), locale);
    assert.ok(overlay.innerHTML.includes(item[note]),locale);
    assert.ok(overlay.innerHTML.includes('NT$' + item.price));
  }
  nodes.get('[data-ok]').onclick();
  assert.deepEqual({...await result}, {item_id:item.id,headcount:1,seat:''});
  const info = {plan:item.zh,plan_minutes:360,due_at:'2027-01-03T04:00:00+08:00'};
  const receipt = () => context.spaceSlipExtras({unit_min:60,grace_min:15},'SPACE',info).map(row=>row.text).join(' ');
  assert.match(receipt(),/自助退場/);
  assert.doesNotMatch(receipt(),/櫃台|counter|front desk/);
  context.SCOPE = 'REST';
  assert.match(receipt(), /帳單夾交櫃台保管/);
  assert.match(read('pos-space.js'),/24 小時自助入場/);
});

test('resident is an annual agreement with twelve monthly payments, distinct from the 2F monthly pass', () => {
  const label = vm.runInNewContext(read('pos-members.js') + '\nposMembershipLabel');
  assert.match(label('resident'),/三樓開放區年約.*每月扣款.*12 期/);
  assert.equal(label('assigned_month'),'二樓專屬區包月');
  assert.match(zones.checkoutProduct('resident','en',{}).name,/3F Public Area.*Annual contract.*12 monthly payments/);
  assert.match(zones.checkoutProduct('assigned_4h','en',{}).name,/2F Private Area/);
});
