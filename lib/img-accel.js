'use strict';
/** 公開頁縮圖：/ig-media 原圖常是 JPG／PNG 上 MB，依 ?w= 轉 WebP 並快取。原網址不加參數，給 IG 抓原檔。 */
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const WIDTHS = new Set([240, 440, 720, 1080]);
const CACHE = process.env.IMG_ACCEL_CACHE || path.join(os.tmpdir(), 'ig-webp');

function params(query, ext) {
  const e = String(ext || '').toLowerCase();
  if (!['jpg', 'jpeg', 'png', 'webp'].includes(e)) return null;
  const w = Number(query && query.w);
  if (!WIDTHS.has(w)) return null;
  return { w };
}

function accelUrl(url, w = 440) {
  if (!url) return '';
  const s = String(url);
  const m = s.match(/^(?:https:\/\/(?:www\.)?emoji\.tw)?(\/ig-media\/(?:assets|posts)\/[A-Za-z0-9._-]+)(?:\?.*)?$/i);
  if (!m) return s;
  const width = WIDTHS.has(Number(w)) ? Number(w) : 440;
  return `${m[1]}?w=${width}`;
}

function cacheFile(key, w) {
  const h = crypto.createHash('sha1').update(`${key}|${w}`).digest('hex');
  return path.join(CACHE, `${h}.webp`);
}

function readStream(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', c => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

function ffmpegWebp(buf, w) {
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
      '-vf', `scale='min(${w}\\,iw)':-2`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '72', '-f', 'webp', 'pipe:1'];
    const p = spawn('ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => err.push(d));
    p.on('error', reject);
    p.on('close', code => {
      const body = Buffer.concat(out);
      if (code === 0 && body.length > 32 && body.slice(8, 12).toString('latin1') === 'WEBP') resolve(body);
      else reject(new Error(Buffer.concat(err).toString() || 'ffmpeg'));
    });
    p.stdin.on('error', () => {});
    p.stdin.end(buf);
  });
}

async function convert(buf, { key, w }) {
  const dest = cacheFile(key, w);
  try {
    const hit = await fs.promises.readFile(dest);
    if (hit.length > 32) return hit;
  } catch { /* miss */ }
  const out = await ffmpegWebp(buf, w);
  await fs.promises.mkdir(CACHE, { recursive: true });
  const tmp = `${dest}.${process.pid}`;
  await fs.promises.writeFile(tmp, out);
  await fs.promises.rename(tmp, dest).catch(() => {});
  return out;
}

module.exports = { params, accelUrl, convert, readStream, WIDTHS };
