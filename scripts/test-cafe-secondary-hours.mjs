import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const pages = ['', 'en/', 'ja/'].flatMap(lang =>
  ['access', 'at-cafe', 'space', 'system'].map(page => `public/${lang}${page}.html`));
const files = [...pages, ...['zh', 'en', 'ja'].map(lang => `views/partials/footer-${lang}.html`),
  'public/space-dir.js', 'public/ai/faq.json', 'public/ai/service.json', 'public/ai/summary.json'];

test('secondary pages and data show the corrected cafe hours', () => {
  for (const file of files) {
    const text = read(file);
    assert.ok(text.includes('09:00–17:30'), `${file}: missing cafe hours`);
    assert.ok(!text.includes('09:00–18:00'), `${file}: stale cafe hours`);
  }
});

test('AI service and summary retain valid JSON', () => {
  for (const file of ['public/ai/faq.json', 'public/ai/service.json', 'public/ai/summary.json']) {
    assert.doesNotThrow(() => JSON.parse(read(file)), file);
  }
});
