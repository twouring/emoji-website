import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import puppeteer from 'puppeteer';

const script = readFileSync(new URL('../public/brand-sites/at-cafe-cis-motion.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/brand-sites/at-cafe.css', import.meta.url), 'utf8');

async function withPage(lang, home, check) {
  const executablePath = [process.env.PUPPETEER_EXECUTABLE_PATH, process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/opt/gstack/browsers/chromium-1255/chrome-linux64/chrome'].find(p => p && existsSync(p));
  const browser = await puppeteer.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html lang="${lang}"><head><style>${css}</style></head><body class="bs--at-cafe"><header class="bs-head"><nav class="bs-head__nav"><a href="#room">Room</a></nav></header>${home ? '<main><div class="atc-hero"></div><div id="brunch"></div><section class="atc-day"><ol class="atc-day__list"><li><p></p></li></ol></section></main>' : '<main><div class="bk-hero"><div class="wrap"></div></div></main>'}<nav class="bs-dock"></nav></body></html>`);
    await page.addScriptTag({ content: script });
    await check(page);
  } finally { await browser.close(); }
}

test('韓文首頁動態內容、手機導覽及舊版時間軸為韓文', async () => {
  await withPage('ko', true, async page => {
    const result = await page.evaluate(() => ({
      dock: [...document.querySelectorAll('.atc-game-dock a')].map(a => [a.textContent, a.getAttribute('href')]),
      dockLabel: document.querySelector('.atc-game-dock').getAttribute('aria-label'),
      collab: document.querySelector('.atc-collab').textContent,
      jump: document.querySelector('.bs-head__nav a[href="#collab"]')?.textContent,
      marquee: document.querySelector('.atc-marquee').textContent,
      marqueeLabel: document.querySelector('.atc-marquee').getAttribute('aria-label'),
      day: document.querySelector('.atc-day__list p').textContent,
      font: getComputedStyle(document.querySelector('.atc-collab h2')).fontFamily,
    }));
    assert.deepEqual(result.dock.map(x => x[0]), ['브런치', '커피', '공간', '지도', '예약']);
    assert.match(result.dock[4][1], /\/ko\/book#table$/);
    for (const text of [result.dockLabel, result.collab, result.jump, result.marquee, result.marqueeLabel, result.day]) assert.match(text, /[가-힣]/);
    assert.match(result.font, /Noto Sans KR|Malgun Gothic|Apple SD Gothic Neo/i);
  });
});

test('韓文訂位頁連至韓文首頁及訂位頁，不新增無目標聯名導覽', async () => {
  await withPage('ko', false, async page => {
    const result = await page.evaluate(() => ({
      hrefs: [...document.querySelectorAll('.atc-game-dock a')].map(a => a.getAttribute('href')),
      jump: !!document.querySelector('.bs-head__nav a[href="#collab"]'),
      hud: document.querySelector('.atc-book-hud').textContent,
    }));
    assert.match(result.hrefs[0], /\/ko\/#brunch$/);
    assert.match(result.hrefs[4], /\/ko\/book#table$/);
    assert.equal(result.jump, false);
    assert.match(result.hud, /[가-힣]/);
  });
});

test('其他語系首頁仍有聯名導覽，訂位頁不插入無目標導覽', async () => {
  for (const lang of ['zh', 'en', 'ja']) {
    for (const home of [true, false]) await withPage(lang, home, async page => {
      assert.equal(await page.$eval('.bs-head__nav', nav => !!nav.querySelector('a[href="#collab"]')), home);
    });
  }
});
