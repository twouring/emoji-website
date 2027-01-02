import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import puppeteer from 'puppeteer';

const read = file => readFileSync(new URL('../public/brand-sites/' + file, import.meta.url), 'utf8');
const script = read('stay-area-gallery.js');
const css = read('stay-area-gallery.css');

test('正式相簿依樓層收錄實景，每張都有三語圖說，WebP 不含 EXIF 或 XMP', () => {
  const window = {};
  vm.runInNewContext(read('stay-area-photos.js'), { window });
  const photos = window.StayAreaPhotos;
  const required = { 2: ['books', 'shower', 'tv'], 3: ['loft', 'booths', 'cat-corner'] };
  const seen = new Set();

  for (const [floor, names] of Object.entries(required)) {
    const items = photos[floor];
    assert.ok(Array.isArray(items), floor + 'F');
    for (const name of names) {
      assert.ok(items.some(p => p.file === 'stay-' + name + '.webp'), floor + 'F ' + name);
    }
    for (const { file, zh, en, ja } of items) {
      assert.match(file, /^stay-[\w-]+\.webp$/);
      assert.ok(!seen.has(file), '照片重複 ' + file);
      seen.add(file);
      assert.match(zh, /\p{Script=Han}/u, file + ' zh');
      assert.match(en, /[A-Za-z]/, file + ' en');
      assert.doesNotMatch(en, /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u, file + ' en');
      assert.match(ja, /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u, file + ' ja');
      assert.notEqual(zh, ja, file + ' zh/ja');

      const bytes = readFileSync(new URL('../public/brand-sites/assets/stay/gallery/' + file, import.meta.url));
      assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', file);
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', file);
      assert.equal(bytes.readUInt32LE(4) + 8, bytes.length, file);
      // 只查 RIFF 區塊名稱，避免將影像壓縮資料中的任意位元組誤判為中繼資料。
      const chunks = [];
      for (let offset = 12; offset < bytes.length;) {
        assert.ok(offset + 8 <= bytes.length, file);
        chunks.push(bytes.toString('ascii', offset, offset + 4));
        const length = bytes.readUInt32LE(offset + 4);
        offset += 8 + length + (length % 2);
        assert.ok(offset <= bytes.length, file);
      }
      assert.ok(chunks.includes('VP8 ') || chunks.includes('VP8L'), file);
      assert.ok(!chunks.includes('EXIF') && !chunks.includes('XMP '), file);
    }
  }
});

test('Stay Square area photos in small panels and nested dialogs', async t => {
  const executablePath = [process.env.PUPPETEER_EXECUTABLE_PATH, process.env.CHROME_BIN, '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/opt/gstack/browsers/chromium-1255/chrome-linux64/chrome']
    .find(path => path && existsSync(path));
  const browser = await puppeteer.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 320, height: 568, hasTouch: true });
  const requests = [], errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    requests.push(url.pathname);
    if (!url.pathname.startsWith('/brand-sites/assets/stay/gallery/')) return request.abort();
    if (url.pathname.endsWith('/missing.webp') && requests.filter(p => p === url.pathname).length === 1) return request.abort();
    return request.respond({ status: 200, contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="900"><rect width="400" height="900" fill="#369"/></svg>' });
  });
  await page.setContent(`<!doctype html><html><head><base href="https://gallery.invalid/">
    <style>dialog.panel{width:280px;padding:0;border:0}.panel button{width:100%}</style></head>
    <body><dialog class="panel"><form><div id="slot"></div><button type="submit">Pay</button></form></dialog>
    <div id="second"></div></body></html>`);
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: script });
  await page.evaluate(() => {
    window.submits = 0;
    document.querySelector('form').onsubmit = e => { e.preventDefault(); window.submits++; };
    document.querySelector('.panel').showModal();
    window.StayAreaPhotos = {
      2: [{ file: 'private.webp', zh: '交誼廳', en: 'Lounge', ja: 'ラウンジ' }],
      3: Array.from({ length: 40 }, (_, i) => ({ file: 'public-' + i + '.webp', zh: '閣樓' + i, en: 'Loft ' + i, ja: 'ロフト' + i }))
    };
    const slot = document.querySelector('#slot');
    StayAreaGallery.mount(slot, 3, 'en');
    StayAreaGallery.mount(slot, 3, 'en');
  });
  const text = selector => page.$eval(selector, el => el.textContent.trim());
  const count = () => text('#slot .sg-count');
  const photo = '#slot .sg-photo';
  const loaded = () => page.waitForFunction(() => document.querySelector('#slot img')?.naturalHeight > 0);
  await loaded();
  assert.deepEqual(requests, ['/brand-sites/assets/stay/gallery/public-0.webp']);
  assert.equal(await page.$$eval('#slot .stay-gallery', els => els.length), 1);
  assert.equal(await page.$eval('#slot img', el => getComputedStyle(el).objectFit), 'contain');
  assert.equal(await page.$eval('#slot .sg-view', el => el.scrollWidth <= el.clientWidth && el.offsetWidth === 280), true);
  assert.equal(await count(), '1 / 40');
  assert.equal(await text('#slot .sg-caption'), 'Loft 0');
  await page.click('#slot .sg-prev');
  assert.equal(await count(), '40 / 40');
  await page.click('#slot .sg-next');
  await page.keyboard.press('ArrowRight');
  assert.equal(await count(), '2 / 40');
  await page.keyboard.press('Home');
  assert.equal(await count(), '1 / 40');
  await page.keyboard.press('End');
  assert.equal(await count(), '40 / 40');

  const box = await (await page.$(photo)).boundingBox();
  await page.touchscreen.touchStart(box.x + 200, box.y + 70);
  await page.touchscreen.touchMove(box.x + 90, box.y + 72);
  await page.touchscreen.touchEnd();
  assert.equal(await count(), '1 / 40');
  assert.equal(await page.$('dialog.sg-dialog[open]'), null);
  await page.click(photo);
  await page.waitForSelector('.sg-dialog[open]');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await count(), '40 / 40');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement.matches('#slot > .stay-gallery > .sg-view > .sg-photo'));
  assert.equal(await page.$eval('.panel', el => el.open), true);
  await page.click(photo);
  await page.click(photo);
  await page.waitForSelector('.stay-gallery > .sg-view');
  assert.equal(await page.evaluate(() => window.submits), 0);
  assert.equal(await count(), '40 / 40');

  await page.evaluate(() => {
    StayAreaGallery.mount(document.querySelector('#slot'), 2, 'ja');
    StayAreaGallery.mount(document.querySelector('#second'), 2, 'zh');
  });
  assert.equal(await text('#slot .sg-caption'), 'ラウンジ');
  assert.equal(await text('#second .sg-caption'), '交誼廳');
  assert.equal(await page.$eval('#slot .sg-next', el => el.hidden), true);
  assert.equal(await page.$eval(photo, el => el.getAttribute('aria-label')), '写真を拡大 · ラウンジ');
  await page.evaluate(() => {
    StayAreaPhotos[3] = [{ file: 'missing.webp', zh: '<b>電話亭</b>' }, { file: '../outside.webp', zh: 'invalid' }];
    StayAreaGallery.mount(document.querySelector('#slot'), 3, 'zh');
  });
  await page.waitForSelector('.sg-error');
  assert.equal(await count(), '1 / 1');
  assert.equal(await text('#slot .sg-caption'), '<b>電話亭</b>');
  assert.equal(await page.$('#slot b'), null);
  assert.match(await page.$eval(photo, el => el.getAttribute('aria-label')), /^重新載入照片/);
  await page.click(photo);
  await loaded();
  assert.equal(await page.$('.sg-error'), null);
  assert.match(await page.$eval(photo, el => el.getAttribute('aria-label')), /^放大照片/);
  assert.equal(await page.evaluate(() => window.submits), 0);
  assert.deepEqual(errors, []);
});
