import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
await import('../public/order-lib.js');
const { optionZh } = globalThis.OrderLib;
test('外語規格轉回中文（KK 11/2：出餐單據統一中文）', () => {
  assert.equal(optionZh('Temperature：Iced；Ice：No ice (small crushed ice)'), '溫度：冰；冰塊：去冰（有小碎冰）');
  assert.equal(optionZh('Temperature：Hot'), '溫度：熱');
  assert.equal(optionZh('温度：ホット'), '溫度：熱');
  assert.equal(optionZh('Noodle amount：Extra noodles；no onion'), '麵量：麵多；no onion');
  assert.equal(optionZh('溫度：熱；糖度：無糖；不要蔥'), '溫度：熱；糖度：無糖；不要蔥');
  assert.equal(optionZh(''), '');
});
test('出餐單、點餐明細、店內畫面一律中文，規格只印值', () => {
  const src = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
  assert.match(src, /const parts=String\(noteZh\(l\.note\)\)/);
  const slip = src.slice(src.indexOf('function orderSlipSpec'), src.indexOf('function receiptTicketSpec'));
  assert.doesNotMatch(slip, /Order Details|Table|pax|Total|Service|Thank|Please|optEn|l\.en|p\.en/);
  assert.match(slip, /noteVals\(p\)/);
  const ticket = src.slice(src.indexOf('function kitchenTicketSpec'), src.indexOf('function orderSlipSpec'));
  assert.match(ticket, /specParts\(\{cat:p\.cat,zh:p\.zh,note:p\.note\}\)/);
  // 冰／熱（溫度、冰塊）要反白大字標籤，單品與套餐內飲品都要（KK 11/2：出單紙冰熱不明顯）
  assert.match(src, /const isIceHot=p=>p\.tone==='temperature'\|\|p\.tone==='ice'/);
  assert.equal((ticket.match(/kind:'tags'/g) || []).length, 2);
  const sizes = [...ticket.matchAll(/kind:'tags'[^}]*size:(\d+)/g)].map(m => +m[1]);
  assert.ok(sizes.every(n => n >= 40), 'tags size >= 40');
  assert.match(src, /cmd\.kind==='tags'\)tags\(/);
  const html = src.slice(src.indexOf('function kitchenTicketHtml'));
  assert.match(html.slice(0, 2000), /noteVals\(p\)/);
});
test('有冰塊選項時不再印溫度「冰」（KK 11/7：去冰又寫冰）', async () => {
  const vm = await import('node:vm');
  const src = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
  const pick = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
  const code = pick('const specTone=', '/* 規格只取值') + pick('const isIceHot=', 'const TABLE_STATE=');
  const ctx = { OrderLib: globalThis.OrderLib, String, RegExp };
  vm.runInNewContext(code + ';this.specParts=specParts;', ctx);
  const t = note => ctx.specParts({ cat: 'COFFEE', zh: '美式', note }).map(p => p.text).join('|');
  assert.equal(t('溫度：冰；冰塊：去冰（有小碎冰）'), ['去冰（有小碎冰）'].join('|'));
  assert.equal(t('Temperature：Iced；Ice：Less ice'), ['少冰'].join('|'));
  assert.equal(t('溫度：冰'), ['冰'].join('|'));
  assert.equal(t('溫度：熱；糖度：無糖'), ['熱', '無糖'].join('|'));
});

test('結帳頁左欄品項備註一律中文（KK 11/15：現場人員方便識別）', () => {
  assert.equal(optionZh('Sweetness：No sugar；Ice：Less ice'), '糖度：無糖；冰塊：少冰');
  assert.equal(optionZh('면 양：보통'), '麵量：正常麵');
  assert.equal(optionZh('Serving：Serve first'), '上餐時間：先上');
  const src = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
  const row = src.slice(src.indexOf('const rowOf=l=>l.credit_of'), src.indexOf('// 品項依點餐人分組'));
  assert.match(row, /pos-line-note">\$\{esc\(noteZh\(l\.note\)\)\}/);
  assert.match(row, /noteZh\(p\.note\)/);
  assert.doesNotMatch(row, /esc\(l\.note\)/);
});

test('12/8 在咖啡出餐單：固定甜度不印；自選盤選項分行、同組合併、不加不印', async () => {
  const vm = await import('node:vm');
  const src = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
  const pick = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
  const code = pick('const specTone=', '/* 規格只取值') + pick('const isIceHot=', 'const TABLE_STATE=') + pick('function cafeOptLines', 'function kitchenTicketSpec');
  const ctx = { OrderLib: globalThis.OrderLib, String, RegExp, Map };
  vm.runInNewContext(code + ';this.specParts=specParts;this.cafeOptLines=cafeOptLines;', ctx);
  const lines = l => ctx.cafeOptLines(ctx.specParts(l)).join('|');
  assert.equal(lines({ venue: 'CAFE', cat: 'BREAD', zh: '在咖啡輕鬆自選盤', note: '主食：可頌；醬料一：無花果醬；醬料二：明太子美乃滋；配料一：美式炒蛋；配料二：不加；配料三：燻鮭魚' }), '主食：可頌|醬料：無花果醬、明太子美乃滋|配料：美式炒蛋、燻鮭魚');
  assert.equal(lines({ venue: 'CAFE', cat: 'BREAD', zh: '在咖啡輕鬆自選盤', note: '主食：酸種；醬料一：不加；醬料二：不加；配料一：不加；配料二：不加；配料三：不加' }), '主食：酸種');
  assert.equal(ctx.specParts({ venue: 'CAFE', cat: 'COFFEE', zh: '黑糖拿鐵', note: '溫度：熱；糖度：固定甜度' }).map(p => p.text).join('|'), '熱');
  assert.equal(ctx.specParts({ venue: 'CAFE', cat: 'COFFEE', zh: '黑糖拿鐵', note: 'Temperature：Hot；Sweetness：Fixed sweetness' }).map(p => p.text).join('|'), '熱', '外語單也不印');
  assert.equal(lines({ venue: 'CAFE', cat: 'JAPANESE', zh: '鹽烤雞腿昆布飯糰', note: '飯量：少飯' }), '少飯');
  const ticket = src.slice(src.indexOf('function kitchenTicketSpec'), src.indexOf('function orderSlipSpec'));
  assert.match(ticket, /l\.venue==='CAFE'\?cafeOptLines\(parts\)/, '在咖啡單品走分行');
});
test('12/8 點餐頁：固定甜度標「固定」不標「必選」', () => {
  const html = fs.readFileSync(new URL('../public/order.html', import.meta.url), 'utf8');
  assert.match(html, /tr\(g\.fixed\?'fixed_opt':'required'\)/);
  for (const l of ['zh', 'en', 'ja', 'ko']) assert.ok(globalThis.OrderLib.text(l, 'fixed_opt') && globalThis.OrderLib.text(l, 'fixed_opt') !== 'fixed_opt', l);
});
