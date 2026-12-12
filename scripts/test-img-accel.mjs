import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const dir = mkdtempSync(path.join(os.tmpdir(), 'img-accel-'));
process.env.IMG_ACCEL_CACHE = dir;
const require = createRequire(import.meta.url);
const A = require('../lib/img-accel.js');
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

test('accelUrl：同網域 ig-media 加 ?w=，外站不動', () => {
  assert.equal(A.accelUrl('https://www.emoji.tw/ig-media/assets/a.jpg', 440), '/ig-media/assets/a.jpg?w=440');
  assert.equal(A.accelUrl('/ig-media/posts/b.png', 720), '/ig-media/posts/b.png?w=720');
  assert.equal(A.accelUrl('https://cdn.example/x.jpg'), 'https://cdn.example/x.jpg');
  assert.equal(A.params({ w: '440' }, 'jpg').w, 440);
  assert.equal(A.params({ w: '13' }, 'jpg'), null);
  assert.equal(A.params({ w: '440' }, 'mp4'), null);
});

test('convert：JPG 轉 440 WebP 且小於原檔', { skip: !hasFfmpeg }, async () => {
  const src = path.join(dir, 'in.jpg');
  const made = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=800x600', '-frames:v', '1', src], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const { readFileSync } = await import('node:fs');
  const buf = readFileSync(src);
  const out = await A.convert(buf, { key: 'assets/in.jpg', w: 440 });
  assert.equal(out.slice(8, 12).toString('latin1'), 'WEBP');
  assert.ok(out.length < buf.length);
  const again = await A.convert(buf, { key: 'assets/in.jpg', w: 440 });
  assert.equal(again.length, out.length);
});

test('readStream 讀完整 buffer', async () => {
  const s = Readable.from([Buffer.from('ab'), Buffer.from('cd')]);
  assert.equal((await A.readStream(s)).toString(), 'abcd');
});

test.after(() => rmSync(dir, { recursive: true, force: true }));
