// 在咖啡假日（週六日）內用限時 2 小時：桌卡超時轉紅＋鈴聲彈窗（12/11）
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
createRequire(import.meta.url)('../public/menu-lib.js');
const MenuLib = globalThis.MenuLib;

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('假日用餐超時：只限在咖啡週六日內用，滿 120 分鐘提醒', () => {
  const ops = read('public/pos-ops.js');
  const css = read('public/pos-ops.css');
  assert.match(ops, /const CAFE_DINE_LIMIT_MIN=120;/);
  assert.match(ops, /SCOPE!=='CAFE'\|\|s\.takeout\|\|!s\.created_at\|\|!cafeWeekend\(s\.created_at\)/, '平日、外帶、三點水不提醒');
  assert.match(ops, /function alertDineOver\(sessions\)/);
  assert.match(ops, /假日限時 2 小時，以下桌次已超時/);
  assert.match(ops, /let POS_DINE_ALERTED=new Set\(\);/, '每桌只提醒一次');
  assert.match(ops, /\.pos-dinewarn\[data-dine-since\]/, '時計就地更新，不等 API');
  assert.match(ops, /if\(TAB==='pos'\)alertDineOver\(POS_DATA\.sessions\);/, '收到桌況就檢查');
  assert.match(ops, /if\(TAB==='pos'&&POS_DATA\?\.sessions\)alertDineOver\(POS_DATA\.sessions\);/, '時計每 15 秒也檢查');
  assert.match(css, /\.pos-table\.dinewarn/);
});

test('dineOverMin 計算正確', () => {
  const ops = read('public/pos-ops.js');
  const src = ops.match(/const cafeWeekend=.*?;\n/s)[0] + ops.match(/const CAFE_DINE_LIMIT_MIN=120;\nconst dineOverMin=.*?\};/s)[0];
  const f = new Function('SCOPE', 'MenuLib', src + '\nreturn dineOverMin;');
  const cafe = f('CAFE', MenuLib), bar = f('BAR', MenuLib);
  const now = Date.parse('2026-12-12T07:00:00Z'); // 週六 15:00
  const at = m => new Date(now - m * 60000).toISOString();
  assert.equal(cafe({ created_at: at(119) }, now), null);
  assert.equal(cafe({ created_at: at(120) }, now), 0);
  assert.equal(cafe({ created_at: at(135) }, now), 15);
  assert.equal(cafe({ created_at: at(135), takeout: true }, now), null);
  assert.equal(bar({ created_at: at(135) }, now), null);
  const fri = Date.parse('2026-12-11T07:00:00Z');
  assert.equal(cafe({ created_at: new Date(fri - 300 * 60000).toISOString() }, fri), null, '平日不限時');
  const xmas = Date.parse('2026-12-25T07:00:00Z'); // 週五 15:00，KK 12/25 視同假日
  assert.equal(cafe({ created_at: new Date(xmas - 135 * 60000).toISOString() }, xmas), 15, '12/25 視同假日限時');
  assert.equal(MenuLib.cafeMinimumOf(2, xmas).type, 'amount', '12/25 低消每人 300');
  assert.equal(MenuLib.cafeMinimumOf(2, Date.parse('2026-12-24T07:00:00Z')).type, 'drink', '12/24 平日');
});
