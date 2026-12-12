// 結帳頁現場操作：收款列釘在面板底、直向選桌後只看帳單、發票預設收合、找零大字。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ops = fs.readFileSync(new URL('../public/pos-ops.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/pos-ops.css', import.meta.url), 'utf8');

test('收款鍵在底部釘住列，不跟送出點餐／清桌同列', () => {
  assert.match(ops, /class="pos-dock"/);
  assert.match(ops, /<div class="pos-dock">[\s\S]*?id="pos-checkout"/);
  assert.match(ops, /id="pos-place"/);
  assert.match(ops, /id="pos-close"/);
  assert.doesNotMatch(ops, /<div class="pos-actions"><button[^>]*id="pos-checkout"/);
  assert.doesNotMatch(ops, /<div class="pos-actions">[\s\S]{0,400}id="pos-checkout"/);
  assert.match(css, /\.pos-dock\{[^}]*flex:none/);
  assert.match(css, /\.pos-panel-scroll\{[^}]*overflow:auto/);
  assert.match(css, /\.pos-dock #pos-checkout\{[^}]*min-height:64px/);
  assert.match(css, /\.pos-layout\.has-panel \.pos-panel\{[^}]*height:calc\(100dvh/);
});

test('直向選桌後桌況格收起來，帳單標題有「← 桌況」', () => {
  assert.match(ops, /id="pos-back"/);
  assert.match(ops, /#pos-back'\)\.onclick=/);
  assert.match(css, /@media\(max-width:999px\)\{\.pos-layout\.has-panel \.pos-tables\{display:none\}/);
  assert.match(css, /\.btn\.pos-back\{display:none/);
});

test('發票區塊不可折疊；找零字級跟應收同級', () => {
  assert.doesNotMatch(ops, /<details class="pos-invoice/);
  assert.match(ops, /class="pos-invoice-head"/);
  assert.match(css, /\.pos-sum \.pos-change b\{font-size:2rem/);
  assert.match(css, /\.pos-dock-change b,\.pos-dock-due b\{font-size:1.75rem/);
});

test('收款只保留「餐點到齊」確認，不再跳出第二道金額確認', () => {
  assert.match(ops, /餐點都到齊了嗎/);
  assert.doesNotMatch(ops, /向\$\{cur\.takeout\?'外帶':'桌號'\} \$\{cur\.table\} 收 NT\$/);
});

test('桌況區高度固定：桌號格自己捲，外帶／開桌釘在底部', () => {
  assert.match(css, /@media\(min-width:1000px\)\{\.pos-layout \.pos-tables\{display:flex;flex-direction:column;height:calc\(100dvh/);
  assert.match(css, /\.pos-layout \.pos-tables \.pos-grid\{[^}]*overflow:auto/);
});

test('固定高度兩欄外距歸零：整頁不再多出 .a-sec margin-bottom 的可捲餘量', () => {
  assert.match(css, /\.pos-layout\.has-panel \.pos-panel\{[^}]*height:calc\(100dvh[^}]*margin-bottom:0/);
  assert.match(css, /\.pos-layout \.pos-tables\{[^}]*height:calc\(100dvh[^}]*margin-bottom:0/);
});

test('平板滑動操作：收款鈕向右滑收款、品項列左滑展開更多，垂直捲動不受影響', () => {
  assert.match(ops, /function bindSwipe\(/);
  assert.match(ops, /touchAction='pan-y'/);
  assert.match(ops, /bindSwipe\(host\.querySelector\('#pos-checkout'\),\{dir:'right'/);
  assert.match(ops, /bindSwipe\(tr,\{dir:'both'/);
  assert.match(ops, /el\._prog=1;try\{el\.click\(\)/);
});

test('POS 不可用左右滑切換分頁', () => {
  const html = fs.readFileSync(new URL('../public/pos.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /app\.addEventListener\('pointerup'/);
  assert.doesNotMatch(html, /p-slide-[lr]/);
});

test('信用卡結帳：應收金額放大給刷卡機手 key', () => {
  assert.match(ops, /const cardKey=POS_METHOD==='ctbc'/);
  assert.match(ops, /class=\"pos-card-key\"/);
  assert.match(ops, /請在刷卡機輸入/);
  assert.match(ops, /pos-dock-due\$\{cardKey\?' is-card':''\}/);
  assert.match(css, /\.pos-card-key b\{font-size:3\.6rem/);
  assert.match(css, /\.pos-dock-due\.is-card b/);
});

test('在咖啡桌況顯示當班營收（已結＋未結）', () => {
  assert.match(ops, /function cafeLiveSalesHtml\(\)/);
  assert.match(ops, /SCOPE!=='CAFE'\)return '';/);
  assert.match(ops, /<h2>櫃檯結帳<\/h2>\$\{opsHelp/);
  assert.match(ops, /\$\{cafeLiveSalesHtml\(\)\}/);
  assert.match(ops, /class="pos-live-sales"/);
  assert.match(css, /\.pos-live-sales\{/);
});
