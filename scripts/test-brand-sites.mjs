// 子品牌獨立站（atcafe／3am／staysquare.emoji.tw）：網域分流、三語、CIS 規則（cis.emoji.tw/brands）
// 原則（KK 2026-11-03）：每站只介紹自己的品牌：不放姊妹品牌區塊、不互導其他子網域；母品牌只在頁尾法律行出現。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { renderSpace } = require('../lib/public-render.js');

const SITES = { 'at-cafe': ['atcafe.emoji.tw', '#984C37', 'CAFE'], '3am': ['3am.emoji.tw', '#0C1016', 'BAR'], 'stay-square': ['staysquare.emoji.tw', '#2B4064', null], 'rest-book': ['restbook.emoji.tw', '#5A4632', null] };
const LANGS = { zh: ['', 'zh-Hant', 'zh_TW'], en: ['en/', 'en', 'en_US'], ja: ['ja/', 'ja', 'ja_JP'] };
const floors = /[一二三四五]樓|樓上|樓下|樓層|[1-5]F\b|\bfloor\b|階/i;
const stay = /住宿|過夜|入住|旅館|床位|hotel|hostel|overnight|accommodation|宿泊|ホテル|ベッド/i;
const server = fs.readFileSync('server.js', 'utf8');
const text = html => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]*>/g, ' ');
const read = (lang, slug) => fs.readFileSync(`public/brand-sites/${LANGS[lang][0]}${slug}.html`, 'utf8');
const SQ_SECTIONS = ['about', 'spaces', 'membership', 'venue', 'access'];

test('server 依 host 分流三個子品牌站，三語路徑，模板原檔不在官網直接提供', () => {
  for (const [slug, [host]] of Object.entries(SITES)) assert.match(server, new RegExp(`'${host.replace(/\./g, '\\.')}': '${slug}'`));
  assert.match(server, /const file = brands\.homeFile\(slug, lang\)/);
  assert.match(server, /publicRender\.renderSpace\(html, snapshot, lang, slug\)/);
  assert.match(server, /\^\\\/brand-sites\\\/\(at-cafe\|3am\|stay-square\|rest-book\)/);
});

for (const [slug, [host, color, venue]] of Object.entries(SITES)) {
  for (const [lang, [, htmlLang, ogLocale]] of Object.entries(LANGS)) {
    const others = Object.entries(SITES).filter(([s]) => s !== slug).map(([, [h]]) => h);
    test(`${slug}/${lang}：三語、CIS 與單一品牌規則`, () => {
      const html = read(lang, slug);
      const body = text(html);
      const url = `https://${host}/${lang === 'zh' ? '' : lang}`;
      assert.ok(html.includes(`<html lang="${htmlLang}">`));
      assert.ok(html.includes(`<link rel="canonical" href="${url}">`), 'canonical');
      for (const [l, [, hl]] of Object.entries(LANGS)) assert.ok(html.includes(`hreflang="${hl}" href="https://${host}/${l === 'zh' ? '' : l}"`), 'hreflang ' + l);
      assert.ok(html.includes(`hreflang="x-default" href="https://${host}/"`));
      assert.ok(html.includes(`og:locale" content="${ogLocale}"`));
      assert.equal((html.match(/class="lang-switch bs-lang/g) || []).length, 2, '頁首與頁尾各一個語言切換');
      assert.ok(html.includes(`hreflang="${htmlLang}" lang="${htmlLang}" aria-current="page"`), '目前語系標 aria-current');
      assert.ok(html.includes(`content="${color}"`), 'theme-color 對齊頁面底色');
      assert.ok(!/FFDE34/i.test(html), '黃屬母品牌');
      assert.ok(!html.includes('/cis/assets/emoji-h.svg'), '不放母品牌標誌');
      assert.ok(/言文字股份有限公司|emoji Co\., Ltd\./.test(body), '公司名稱');
      const parent = { zh: '言文字｜台灣人才聚落', en: 'emoji — Taiwan Talent Hub', ja: '言文字｜台湾タレントハブ' }[lang];
      assert.equal(body.split(parent).length - 1, 1, '母品牌名稱只在頁尾法律行出現一次');
      for (const h of others) assert.ok(!html.includes(h), `不連到其他子品牌 ${h}`);
      // 頁首與頁尾都要能回言文字官網（KK 12/1）
      const wwwHref = `href="https://www.emoji.tw${{ zh: '', en: '/en', ja: '/ja' }[lang]}"`;
      const headEnd = html.search(/<\/header>/), footStart = html.search(/<footer/);
      assert.ok(headEnd > 0 && html.slice(0, headEnd).includes(wwwHref), '頁首有 emoji.tw 連結');
      assert.ok(footStart > 0 && html.slice(footStart).includes(wwwHref), '頁尾有 emoji.tw 連結');
      assert.ok(!html.includes('bs-sisters'), '沒有姊妹品牌區塊');
      // Stay Square uses floor-specific check-in and ticket names.
      const otherCopy = slug === 'stay-square' ? body.replace(/三樓自助機|三樓開放區|二樓專屬區|3F kiosk|3F Public Area|2F Private Area|3階のセルフ端末|3階開放エリア|2階専用エリア/g, '') : body;
      assert.doesNotMatch(otherCopy, floors, '不寫樓層');
      assert.doesNotMatch(body.replace(/不提供住宿|not accommodation|宿泊施設ではありません|過夜或住宿|stay overnight|宿泊はできますか/g, ''), stay, '不寫住宿');
      if (slug === 'stay-square') assert.doesNotMatch(body, /膠囊|休憩席|capsule|カプセル|約書旅|Rest Book/i, '品牌服務不混用');
      assert.ok(!/style="/.test(html));
      if (venue) assert.ok(html.includes(`<div data-menu="${venue}"></div>`));
      if (slug === '3am') assert.ok(/未滿十八歲|under 18|18 歳未満/.test(body), '三點水必附飲酒警語');
      if (lang === 'en') {
        const han = body.replace(/在咖啡|三點水|等等空間|約書旅|言文字股份有限公司|統一編號|台北市中正區重慶南路一段 11 號|言文字 App|中文|日本語/g, '').match(/[\u4e00-\u9fff]{3,}/g) || [];
        assert.deepEqual(han, [], '英文頁殘留中文：' + han.join('、'));
      }
    });
  }
}

test('等等空間主色只用 CIS 品牌深藍 #2B4064，不得出現參照站的青綠／橘（KK 2026-11-09）', () => {
  const css = fs.readFileSync('public/brand-sites/stay-square.css', 'utf8');
  assert.match(css, /#2b4064/i);
  assert.doesNotMatch(css, /#02343c|#03343c|#ef7d22|#b45309|#ffad68|rgba\(2,\s*52,\s*60/i, '不得用 CIC 青綠或橘');
});

// 等等空間一頁式（KK 2026-11-17）：五個區塊都在首頁、導覽走錨點、不再有子頁檔
for (const [lang, [dir]] of Object.entries(LANGS)) {
  test(`stay-square/${lang}：一頁式錨點導覽`, () => {
    const html = fs.readFileSync(`public/brand-sites/${dir}stay-square.html`, 'utf8');
    for (const id of SQ_SECTIONS) {
      assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, id + ' 區塊');
      assert.ok(html.includes(`href="#${id}"`), id + ' 導覽錨點');
    }
    assert.equal((html.match(/<h1[ >]/g) || []).length, 1, '只有一個 h1');
    assert.doesNotMatch(html, /href="(?:\/(?:en|ja))?\/(?:about|spaces|membership|access)"/, '不連舊子頁');
    for (const id of SQ_SECTIONS.filter(x => x !== 'venue')) assert.ok(!fs.existsSync(`public/brand-sites/${dir}stay-square-${id}.html`), id + ' 子頁檔已移除');
    assert.ok(html.includes(`href="${dir ? '/' + dir.slice(0, -1) : ''}/venue"`), '首頁連到包場獨立頁（KK 11/29）');
  });
}

test('菜單由 renderSpace 伺服器端依語系填入，只放該店品項', () => {
  const menu = JSON.stringify({ items: [
    { id: 'c1', venue: 'CAFE', cat: 'COFFEE', zh: '美式咖啡', en: 'Americano', price: 100, published: true },
    { id: 'b1', venue: 'BAR', cat: 'FOOD', zh: '深夜拉麵', en: 'Late ramen', price: 300, published: true },
  ] });
  const cafe = renderSpace(read('zh', 'at-cafe'), { content: { menu } }, 'zh', 'at-cafe');
  assert.ok(cafe.includes('美式咖啡') && !cafe.includes('深夜拉麵'));
  const bar = renderSpace(read('en', '3am'), { content: { menu } }, 'en', '3am');
  assert.ok(bar.includes('Late ramen') && !bar.includes('Americano'));
});

test('在咖啡站：引用的實拍照與樣式檔都存在、三語同一組照片、圖片都有 alt 與尺寸', () => {
  const sets = Object.keys(LANGS).map(lang => {
    const html = read(lang, 'at-cafe');
    assert.ok(html.includes('href="/brand-sites/at-cafe.css"'));
    const imgs = html.match(/<img [^>]*>/g) || [];
    for (const tag of imgs) {
      assert.match(tag, /alt="/, 'img 缺 alt：' + tag.slice(0, 80));
      if (tag.includes('/atcafe/')) assert.match(tag, /width="\d+" height="\d+"/, 'img 缺尺寸：' + tag.slice(0, 80));
    }
    const refs = [...new Set((html.match(/\/brand-sites\/assets\/atcafe\/[\w-]+\.webp/g) || []))].sort();
    assert.ok(refs.length >= 10, '至少 10 張在咖啡照片');
    for (const r of refs) assert.ok(fs.existsSync('public' + r), '缺檔 ' + r);
    return refs.join();
  });
  assert.ok(sets.every(x => x === sets[0]), '三語引用同一組照片');
  assert.ok(fs.existsSync('public/brand-sites/at-cafe.css'));
});

test('約書旅站不提會員方案（KK 2026-11-04）：三語頁面不出現會員字樣，頁尾不放會員 App', () => {
  for (const f of ['rest-book.html', 'en/rest-book.html', 'ja/rest-book.html']) {
    const html = fs.readFileSync(new URL(`../public/brand-sites/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /會員|会員|[Mm]ember/, f);
  }
});

test('約書旅站法遵口徑（KK 2026-11-08）：貴賓室寫「台北車站旁」、FAQ 澄清非車站設施，不用房價／休息／住宿營業字樣', () => {
  for (const f of ['rest-book.html', 'en/rest-book.html', 'ja/rest-book.html']) {
    const html = fs.readFileSync(new URL(`../public/brand-sites/${f}`, import.meta.url), 'utf8');
    const text = html.replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /房價|客房|入住|退房|休息|休憩|仮眠|宿泊プラン|room rate|check-in|[Rr]est rooms?\b/, f);
    assert.doesNotMatch(text, /在台北車站的貴賓室|車站貴賓室|official|公式ラウンジ/, f);
    assert.match(text, /台北車站旁的貴賓室|lounge by Taipei Main Station|台北駅のそばの、あなたのラウンジ/, f);
    assert.match(text, /台鐵、高鐵、捷運都沒有關係|not affiliated with TRA|台鉄・高鉄・MRT とは関係ありません/, f);
  }
});

test('約書旅價目（KK 2026-11-11）：兩層 24 小時同價，入場 150／450／720、靜讀室 250／750／1,200，淋浴內含；無夜間價、無一日上限、無月費', () => {
  for (const f of ['rest-book.html', 'en/rest-book.html', 'ja/rest-book.html']) {
    const html = fs.readFileSync(new URL(`../public/brand-sites/${f}`, import.meta.url), 'utf8');
    const text = html.replace(/<[^>]+>/g, ' ');
    for (const p of ['NT$150', 'NT$450', 'NT$720', 'NT$100', 'NT$250', 'NT$750', 'NT$1,200']) assert.ok(text.includes(p), `${f}: ${p}`);
    assert.doesNotMatch(text, /NT\$200|NT\$600|NT\$800|NT\$1,000\b|22:00–08:00|08:00–22:00|夜間|Night|Daytime|夜間料金|一日最大|day pass|1日最大|月費|monthly/, f);
    assert.doesNotMatch(text, /淋浴另計|showers are extra|シャワーは別料金|另行計費|Priced separately/, f);
    assert.match(text, /24 小時|24 hours|24時間/, f);
    assert.match(text, /滿 8 小時請離席|After eight hours straight|連続8時間/, f);
    for (const k of [/手沖咖啡|[Pp]our-over|ハンドドリップ/, /零食|snack|スナック/, /100 吋|100-inch|100インチ/, /劇院音響|theatre sound|シアター音響/, /Switch/, /桌遊|board games|ボードゲーム/, /漫畫|manga|マンガ/, /雜誌|magazines|雑誌/]) assert.match(text, k, `${f}: ${k}`);
  }
});

// 包場獨立頁（KK 2026-11-29）：/venue 三語，介紹 A–E 區＋分步預約；canonical／hreflang 指向 /venue，導覽連回首頁錨點
for (const [lang, [dir, htmlLang]] of Object.entries(LANGS)) {
  test(`stay-square/${lang}：包場獨立頁 /venue`, () => {
    const html = fs.readFileSync(`public/brand-sites/${dir}stay-square-venue.html`, 'utf8');
    const body = text(html), pre = lang === 'zh' ? '' : '/' + lang;
    assert.ok(html.includes(`<link rel="canonical" href="https://staysquare.emoji.tw${pre}/venue">`), 'canonical');
    for (const [l, [, hl]] of Object.entries(LANGS)) assert.ok(html.includes(`hreflang="${hl}" href="https://staysquare.emoji.tw${l === 'zh' ? '' : '/' + l}/venue"`), 'hreflang ' + l);
    assert.equal((html.match(/<h1[ >]/g) || []).length, 1, '只有一個 h1');
    for (const z of ['a', 'b', 'c', 'd', 'e']) assert.equal((html.match(new RegExp(`id="zone-${z}"`, 'g')) || []).length, 1, z + ' 區介紹');
    // UI 改版（KK 11/30）：每張區域卡有「選這區預約」直達表單，組合區另列；首屏有實景照
    assert.equal((html.match(/class="sq-zonecard__go" href="#book" data-sq-pickzone="[A-E]"/g) || []).length, 5, '五張卡都可直接選區');
    for (const z of ['AB', 'ABC', 'ABCD', 'ALL']) assert.ok(html.includes(`data-sq-pickzone="${z}"`), z + ' 組合可直接選');
    assert.ok(html.includes('class="sq-venuehero__img"'), '首屏實景照');
    assert.ok(html.includes(`href="${pre || '/'}#membership"`) || html.includes(`href="${pre}/#membership"`), '導覽連回首頁錨點');
    assert.ok(html.includes('id="book"') && html.includes('data-stay'), '分步預約表單');
    assert.doesNotMatch(body, floors, '不寫樓層');
    assert.doesNotMatch(body, /淋浴|交誼廳|膠囊|約書旅|Rest Book|會籍/i);
    assert.doesNotMatch(body, /9\u00a0?折|10% off/, '包場改加購餐飲免場地費，不再寫 9 折');
    assert.ok(!/style="/.test(html));
  });
}
