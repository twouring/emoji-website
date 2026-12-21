import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsonLd = html => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const hours = html => jsonLd(html)['@graph'].flatMap(n => n.openingHoursSpecification || []);
const partners = html => html.match(/<section id="our-partners"[\s\S]*?<\/section>/)[0];

test('首頁產生器保留合作夥伴並正確輸出在咖啡半小時營業時間', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-hours-'));
  try {
    fs.mkdirSync(path.join(temp, 'tools'), { recursive: true });
    fs.copyFileSync(path.join(root, 'tools/build-home-hub.py'), path.join(temp, 'tools/build-home-hub.py'));
    for (const prefix of ['', 'en', 'ja']) {
      const src = path.join(root, 'public', prefix, 'index.html');
      const dst = path.join(temp, 'public', prefix, 'index.html');
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    execFileSync('python3', [path.join(temp, 'tools/build-home-hub.py')]);
    for (const prefix of ['', 'en', 'ja']) {
      const original = fs.readFileSync(path.join(root, 'public', prefix, 'index.html'), 'utf8');
      const generated = fs.readFileSync(path.join(temp, 'public', prefix, 'index.html'), 'utf8');
      assert.equal(partners(generated), partners(original));
      assert.deepEqual(hours(generated).filter(x => !x.name?.includes('at cafe')), hours(original).filter(x => !x.name?.includes('at cafe')));
      const cafe = hours(generated).find(x => x.name?.includes('at cafe'));
      assert.deepEqual([cafe.opens, cafe.closes], ['09:00', '17:30']);
      const card = generated.match(/<article[^>]*id="brand-cafe"[\s\S]*?<\/article>/)[0];
      assert.match(card, /09:00[–〜]17:30/);
      assert.match(generated, /<li style="--brand:#984C37;--s:0;--e:8\.5">[\s\S]*?<small>09:00[–〜]17:30<\/small>/);
      assert.equal(generated, original, `${prefix || 'zh'} 首頁應與產生器一致`);
    }
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});
