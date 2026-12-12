import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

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

test('isValidWebp：RIFF 長度 0 視為壞檔', () => {
  const bad = Buffer.alloc(64, 0);
  bad.write('RIFF', 0);
  bad.writeUInt32LE(0, 4);
  bad.write('WEBPVP8 ', 8);
  assert.equal(A.isValidWebp(bad), false);
  const good = Buffer.from(bad);
  good.writeUInt32LE(good.length - 8, 4);
  assert.equal(A.isValidWebp(good), true);
});

test('convert：JPG 轉 440 WebP 且小於原檔', { skip: !hasFfmpeg }, async () => {
  const src = path.join(dir, 'in.jpg');
  const made = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=800x600', '-frames:v', '1', src], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const buf = readFileSync(src);
  const out = await A.convert(buf, { key: 'assets/in.jpg', w: 440 });
  assert.equal(out.slice(8, 12).toString('latin1'), 'WEBP');
  assert.equal(out.readUInt32LE(4) + 8, out.length, 'RIFF 長度須等於檔長-8');
  assert.ok(out.length < buf.length);
  const again = await A.convert(buf, { key: 'assets/in.jpg', w: 440 });
  assert.equal(again.length, out.length);
});

test('convert：快取若是 RIFF 長度 0 的壞 WebP 要重轉', { skip: !hasFfmpeg }, async () => {
  const src = path.join(dir, 'in2.jpg');
  const made = spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=640x480', '-frames:v', '1', src], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const key = 'assets/poison.jpg';
  const w = 440;
  const h = crypto.createHash('sha1').update(`${key}|${w}`).digest('hex');
  const poison = Buffer.alloc(80, 1);
  poison.write('RIFF', 0);
  poison.writeUInt32LE(0, 4);
  poison.write('WEBPVP8 ', 8);
  writeFileSync(path.join(dir, `${h}.webp`), poison);
  const out = await A.convert(readFileSync(src), { key, w });
  assert.equal(A.isValidWebp(out), true);
  assert.ok(out.length !== poison.length);
});

test('readStream 讀完整 buffer', async () => {
  const s = Readable.from([Buffer.from('ab'), Buffer.from('cd')]);
  assert.equal((await A.readStream(s)).toString(), 'abcd');
});

test.after(() => rmSync(dir, { recursive: true, force: true }));
