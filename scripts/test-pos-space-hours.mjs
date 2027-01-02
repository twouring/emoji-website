import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {parseDocument, DomUtils} from 'htmlparser2';

const require = createRequire(import.meta.url);
const pos = require('../lib/pos-space');
const pass = require('../lib/stay-pass');
const script = readFileSync(new URL('../public/pos-space.js', import.meta.url), 'utf8');
const at = time => Date.parse('2027-01-02T' + time + '+08:00');
const cfg = pos.normalizeSettings({seats:['S1','S2'], reserved_seats:['S10']}, 'STAY');
const catalog = (time, left = 1, reservedDay = true) => pos.stayCatalog({
  cfg, now:at(time), rows:[], blocked:[], reservedDay, left:Object.fromEntries(pass.HOURS.map(h => [h,left])),
});

function grid(data, reserved = false, lang = 'zh-TW') {
  const ctx = vm.createContext({esc:String,num:String});
  vm.runInContext(script, ctx);
  const tickets = reserved ? data.reserved_plans : data.plans;
  const html = ctx.stayTicketGrid(tickets, pos.STAY_ITEMS, '', data.now, lang);
  const doc = parseDocument(html);
  assert.equal(DomUtils.getElementsByTagName('details', doc.children).length, 0);
  const buttons = DomUtils.getElementsByTagName('button', doc.children);
  assert.equal(buttons.length, 9);
  return buttons.map((b,i) => {
    assert.equal(b.attribs['data-plan'],tickets[i].id);
    assert.equal('disabled' in b.attribs, !!tickets[i].reason);
    return DomUtils.textContent(b).replace(/\s+/g,' ').trim();
  });
}

test('二樓公開席與保留位都直接列九種時數，使用下次開放票價與台灣日期', () => {
  for (const reserved of [false,true]) {
    const rows = grid(catalog('12:53'), reserved);
    assert.deepEqual(rows.map(row=>Number.parseInt(row)), [2,4,6,8,10,12,16,20,24]);
    assert.match(rows[0], /2 小時NT\$30016:00 開放/);
    assert.match(rows[2], /6 小時NT\$500可購買/);
    assert.match(rows[3], /8 小時NT\$600可購買/);
    assert.match(rows[4], /10 小時NT\$105020:00 開放/);
    assert.match(rows[5], /12 小時NT\$120018:00 開放/);
    assert.match(grid(catalog('23:59'), reserved)[0], /NT\$400明日 04:00 開放/);
    assert.match(grid(catalog('00:00'), reserved)[0], /NT\$40004:00 開放/);
    assert.match(grid(catalog('04:00'), reserved)[0], /NT\$400可購買/);
    assert.match(grid(catalog('16:00'), reserved)[0], /NT\$300可購買/);
  }
});

test('五語時數表顯示可售、下次開放及售完，跨時段以實際下次入場時間計價', () => {
  for (const [lang,unit,buy,opening,tomorrow,sold] of [
    ['zh-TW',' 小時','可購買','18:00 開放','明日 02:00 開放','售完'],
    ['zh-CN',' 小时','可购买','18:00 开放','明天 02:00 开放','售罄'],
    ['en',' hrs','Available','Opens 18:00','Opens tomorrow 02:00','Sold out'],
    ['ja','時間','購入可','18:00から入場可','明日 02:00から入場可','完売'],
    ['ko','시간','구매 가능','18:00 입장 가능','내일 02:00 입장 가능','매진'],
  ]) {
    for (const reserved of [false,true]) {
      const before = grid(catalog('17:59'),reserved,lang);
      const after = grid(catalog('18:01'),reserved,lang);
      assert.equal(before[0], '2' + unit + 'NT$300' + buy);
      assert.equal(before[5], '12' + unit + 'NT$1200' + opening);
      assert.equal(before[1], '4' + unit + 'NT$400' + buy);
      assert.equal(after[0], '2' + unit + 'NT$400' + buy);
      assert.equal(after[1], '4' + unit + 'NT$500' + tomorrow);
      assert.equal(after[5], '12' + unit + 'NT$1200' + buy);
      assert.equal(grid(catalog('20:00',0,false),reserved,lang)[8], '24' + unit + 'NT$1800' + sold);
    }
  }
});

test('滿位只標售完，不推測開放時間，保留位的可售狀態獨立判斷', () => {
  const data = catalog('20:00', 0, false);
  assert.match(grid(data)[4], /售完$/);
  const reserved = grid(data, true);
  assert.match(reserved[4], /可購買$/);
  assert.match(reserved[8], /售完$/);
  assert.doesNotMatch(reserved[8], /開放/);
});

test('保留位選票視窗跨尖峰整點會重查，停售的原票不會被直接改成新票', async () => {
  let run, delay;
  const controls = {'.sp-dialog':{},'[data-ok]':{},'[data-cancel]':{}};
  const overlay = {
    classList:{add(){}}, isConnected:true, remove(){this.isConnected=false;},
    querySelector:s=>controls[s], querySelectorAll:()=>[],
    set innerHTML(html) {
      this.html=html;
      controls['[data-ok]']={disabled:/data-ok disabled/.test(html)};
    },
  };
  const document = {body:{appendChild(){}}, createElement:()=>overlay, querySelectorAll:()=>[overlay]};
  const settings = {...cfg, stay_passes:catalog('17:59')};
  const ctx = vm.createContext({document, SCOPE:'STAY', MENU_DOC:{items:pos.STAY_ITEMS},
    POS_DATA:{sessions:[], space_settings:settings}, esc:String, num:String,
    setTimeout(fn,ms){run=fn;delay=ms;return 1;},clearTimeout(){run=null;}});
  vm.runInContext(script,ctx);
  vm.runInContext('Date.now = () => ' + at('17:59:59'),ctx);
  const answer = ctx.pickSpacePlan({seat:'S10', reserved:true, reload(){
    settings.stay_passes=catalog('18:00');
    ctx.bindSpaceBoard({querySelector:()=>null,querySelectorAll:()=>[]});
  }});
  assert.ok(delay > 0 && delay < 2000);
  assert.match(overlay.html,/assigned_2_hours" aria-pressed="true"/);
  assert.equal(controls['[data-ok]'].disabled,false);
  await run();
  assert.match(overlay.html,/2_hours_peak" aria-pressed="false"/);
  assert.doesNotMatch(overlay.html,/aria-pressed="true"/);
  assert.equal(controls['[data-ok]'].disabled,true);
  controls['[data-cancel]'].onclick();
  assert.equal(await answer,null);
  assert.equal(run,null);
});
