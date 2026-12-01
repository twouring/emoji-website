'use strict';
/* IG 自動發佈：social_posts（platform='ig'）到期 → 版型 render JPEG → Instagram Graph API 發佈。
   API 為新版 Instagram API with Instagram Login（graph.instagram.com），免綁 FB 粉專。
   設計見 docs/superpowers/specs/2026-08-17-ig-autopublish-design.md。
   依賴注入 { q, port, siteBase, uploadDir }，不直接 require pg，便於測試。 */

const path = require('path');

const IG_GRAPH = 'https://graph.instagram.com/v23.0';
const TOKEN_KEY = 'IG_ACCESS_TOKEN';
const systemSettings = require('./system-settings');
const CONTAINER_POLL_MS = 2000;
const CONTAINER_POLL_MAX = 15;                  // 容器處理最多等 30s
const PUBLISH_TRIES = 3;                        // media_publish 遇「媒體尚未就緒」重試次數

// 禁用字：對齊母檔 07 §5（2026-09-27 補齊舊名與夜間業態）；env IG_BANNED_WORDS 逗號分隔可擴充
// 「overnight」單字不禁（"open overnight" 通宵營業是合法敘事），僅禁留宿片語
const BANNED_BASE = [
  '住宿', '入住', '過夜', '旅館', '共居', '居住', '床位', '商旅住客',
  'hotel', 'hostel', 'accommodation', 'lodging', 'dorm', 'overnight stay', 'stay overnight',
  'ホテル', '宿泊', '泊まり', '寝泊まり', 'ベッド',
  '酒吧', 'Cafe & Bar', 'Member Plaza', 'Talent Lounge',
  'yanwenzi', // 品牌鐵則（2026-08-19）：言文字英文＝emoji、IG＝@emoji0701，嚴禁 yanwenzi 字樣
];
// 子字串會誤判的字改用 regex：bar 不擋 bars／barista；バー 不擋 メンバー／カバー
const BANNED_RE = [
  [/\bbar\b/i, 'bar'],
  [/(?<![゠-ヿ])バー/, 'バー'],
];
// 母檔 07 §2 作廢營業時段（比對前去空白、各式破折號統一為 -）
const STALE_HOURS = ['08:00-17:30', '17:00-翌日03:00', '17:00-03:00', '17:00-27:00', '17:00-翌03:00', '11:00-03:00', '08:00-18:00', '11:00-23:00', '08-16:30'];

function bannedList() {
  const extra = String(process.env.IG_BANNED_WORDS || '').split(',').map(s => s.trim()).filter(Boolean);
  return BANNED_BASE.concat(extra);
}

// AI 味用語（風格守門，2026-08-17 用戶要求）；「解鎖／打造」為品牌敘事詞（空間逐步解鎖系列），勿加入。
// env IG_AI_PHRASES 逗號分隔可擴充。
const AI_PHRASES_BASE = [
  '賦能', '沉浸式', '一站式', '無縫', '極致', '快來', '別錯過', '你還在等什麼',
  '準備好了嗎', '讓我們一起', '不僅僅是', '小夥伴', '寶藏',
  'delve', 'unleash', 'elevate', 'seamless', 'vibrant', 'nestled', 'look no further', 'game-changer',
];

function aiPhraseList() {
  const extra = String(process.env.IG_AI_PHRASES || '').split(',').map(s => s.trim()).filter(Boolean);
  return AI_PHRASES_BASE.concat(extra);
}

// 風格檢查：AI 用語＋表情符號上限（預設 4，env IG_MAX_EMOJI 可調）；回 issues 陣列
function checkStyle(post) {
  const issues = [];
  const cap = [post.caption, post.caption_en, post.caption_ja, post.hashtags].map(s => String(s || '')).join('\n');
  const low = cap.toLowerCase();
  const hit = aiPhraseList().filter(w => low.includes(w.toLowerCase()));
  if (hit.length) issues.push(`AI 用語：${hit.join('、')}`);
  const maxEmoji = Number(process.env.IG_MAX_EMOJI || 4);
  const n = (cap.match(/\p{Extended_Pictographic}/gu) || []).length;
  if (n > maxEmoji) issues.push(`表情符號過多（${n} 個，上限 ${maxEmoji}）`);
  return issues;
}

// 回傳命中的禁用字陣列（caption＋hashtags＋所有 page 文字欄位）
function checkBanned(post) {
  const texts = [post.caption || '', post.caption_en || '', post.caption_ja || '', post.hashtags || ''];
  for (const pg of (post.pages || [])) {
    const flat = normalizePage(pg);
    for (const v of Object.values(flat)) if (typeof v === 'string') texts.push(v);
  }
  const raw = texts.join('\n');
  const hay = raw.toLowerCase();
  const flat = raw.replace(/\s+/g, '').replace(/[–—~～〜-]/g, '-');
  return bannedList().filter(w => hay.includes(w.toLowerCase()))
    .concat(BANNED_RE.filter(([re]) => re.test(raw)).map(([, label]) => label))
    .concat(STALE_HOURS.filter(h => flat.includes(h)).map(h => `舊時段 ${h}`));
}

// 兼容兩種 page 格式：admin 攤平 {category,variant,...}；seed {layout:'06c',fields:{...}}
function normalizePage(pg) {
  if (!pg || typeof pg !== 'object') return { category: '03', variant: 'a' };
  if (pg.category) return pg;
  const layout = String(pg.layout || '03a');
  return Object.assign(
    { category: layout.slice(0, 2), variant: layout.slice(2) || 'a', format: pg.format || 'portrait' },
    pg.fields || {},
  );
}

// ---- token：DB（refresh 後最新）優先，fallback env 初始值 ----
async function getToken(deps) {
  const row = (await deps.q(`SELECT value FROM system_settings WHERE key=$1`, [TOKEN_KEY])).rows[0];
  if (row) return systemSettings.decrypt(TOKEN_KEY,row.value,process.env.APP_SECRET);
  const legacy = (await deps.q(`SELECT value FROM site_content WHERE key='ig_access_token'`)).rows[0];
  if (legacy?.value) { await saveToken(deps,legacy.value);await deps.q(`DELETE FROM site_content WHERE key='ig_access_token'`);return legacy.value; }
  return process.env.IG_ACCESS_TOKEN || '';
}

async function saveToken(deps, token) {
  await deps.q(
    `INSERT INTO system_settings (key,value,updated_by,updated_at) VALUES ($1,$2,'ig-token-refresh',now())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_by=EXCLUDED.updated_by,updated_at=now()`,
    [TOKEN_KEY, systemSettings.encrypt(TOKEN_KEY,token,process.env.APP_SECRET)],
  );
}

// 長期 token 60 天效期；每日 cron 續期（token 須存在逾 24h 才可 refresh，失敗僅記 log 不中斷）
async function refreshToken(deps) {
  const token = await getToken(deps);
  if (!token) return null;
  const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`);
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error(`refresh 失敗：${JSON.stringify(j.error || j)}`);
  await saveToken(deps, j.access_token);
  return j.expires_in;
}

// ---- Graph API ----
async function igPost(pathname, params, token) {
  const body = new URLSearchParams(Object.assign({}, params, { access_token: token }));
  const r = await fetch(`${IG_GRAPH}/${pathname}`, { method: 'POST', body });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`IG API ${pathname}：${JSON.stringify(j.error || j)}`);
  return j;
}

async function igGet(pathname, fields, token, extra = '') {
  const r = await fetch(`${IG_GRAPH}/${pathname}?fields=${fields}${extra}&access_token=${encodeURIComponent(token)}`);
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`IG API ${pathname}：${JSON.stringify(j.error || j)}`);
  return j;
}

// 容器 FINISHED 後仍偶發 2207027「Media ID is not available」（媒體未就緒、尚未發出，2026-09-20 實例），稍候重試
async function mediaPublish(igUserId, creationId, token) {
  for (let i = 1; ; i++) {
    try { return await igPost(`${igUserId}/media_publish`, { creation_id: creationId }, token); }
    catch (e) {
      if (i >= PUBLISH_TRIES || !/2207027/.test(e.message)) throw e;
      await new Promise(res => setTimeout(res, Number(process.env.IG_PUBLISH_RETRY_MS || 10000)));
    }
  }
}

// caption 一律三語，語序中→日→英（2026-08-17 定版；空欄位自動略過）＋hashtags 收尾
function composeCaption(post) {
  return [post.caption || '', post.caption_ja || '', post.caption_en || '', post.hashtags || '']
    .map(s => String(s).trim()).filter(Boolean).join('\n\n');
}

// 防重發：IG 最近 5 則已有同文即視為已發（多環境同 token、重試皆可能雙發；2026-09-17／19 事故）
// ponytail: 只比最近 5 則，每週 3 則的頻率足夠；查詢失敗不擋發文
async function findDuplicate(igUserId, caption, token) {
  const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
  try {
    const list = (await igGet(`${igUserId}/media`, 'id,caption,permalink', token, '&limit=5')).data || [];
    const m = list.find(x => norm(x.caption) === norm(caption));
    return m ? { mediaId: m.id, externalUrl: m.permalink || '' } : null;
  } catch (e) {
    console.warn(`[ig-publish] 防重發查詢失敗，照常發佈：${e.message}`);
    return null;
  }
}

// 容器建立後 IG 端非同步抓圖處理；輪詢至 FINISHED 才可 publish
async function waitContainer(id, token) {
  for (let i = 0; i < CONTAINER_POLL_MAX; i++) {
    const j = await igGet(id, 'status_code', token);
    if (j.status_code === 'FINISHED') return;
    if (j.status_code === 'ERROR') throw new Error(`媒體容器處理失敗（container ${id}）`);
    await new Promise(res => setTimeout(res, CONTAINER_POLL_MS));
  }
  throw new Error(`媒體容器逾時未就緒（container ${id}）`);
}

// ---- MinIO（S3）：發文圖與素材統一存物件儲存（2026-08-17 用戶定版）；env 未設則 fallback uploads/ ----
// MEDIA_DIR：物件改存本機目錄（Cloud Run 上即 gcsfuse 掛載的 GCS bucket，免 HMAC 金鑰）；設了就優先於 S3
const mediaDir = () => String(process.env.MEDIA_DIR || '').trim();
const MEDIA_KEY = /^(assets|posts)\/[A-Za-z0-9._-]{1,200}$/;
function mediaPath(key) {
  if (!MEDIA_KEY.test(key)) throw new Error('非法的媒體路徑');
  return path.join(mediaDir(), key);
}
async function mediaPut(key, body) {
  const fs = require('fs');
  const file = mediaPath(key);
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await fs.promises.writeFile(file, body);
}
const s3Enabled = () => !!(mediaDir() || (process.env.S3_ENDPOINT && process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY));
const S3_BUCKET = () => process.env.S3_BUCKET || 'ig-media';
// 物件儲存不公開（Railway bucket／MinIO 皆同），對外一律走同網域 /ig-media/<key> 代理；DB 內存的網址即此形式
const publicUrl = key => `${String(process.env.PUBLIC_ORIGIN || 'https://www.emoji.tw').replace(/\/$/, '')}/ig-media/${key}`;
function s3Client() {
  const { S3Client } = require('@aws-sdk/client-s3');
  return new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION || 'us-east-1',
    forcePathStyle: true,
    // 避免非必要的 CRC32／串流 trailers，維持既有 MinIO 版本的上傳相容性。
    requestChecksumCalculation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY, secretAccessKey: process.env.S3_SECRET_KEY },
  });
}

// ---- 素材上傳：buffer → MinIO assets/（S3 未設回 null，呼叫端 fallback uploads/） ----
async function uploadAsset(buffer, filename, contentType) {
  if (!s3Enabled()) return null;
  if (mediaDir()) { await mediaPut(`assets/${filename}`, buffer); return publicUrl(`assets/${filename}`); }
  const mc = s3Client();
  try {
    const { PutObjectCommand } = require('@aws-sdk/client-s3');
    await mc.send(new PutObjectCommand({ Bucket: S3_BUCKET(), Key: `assets/${filename}`, Body: buffer, ContentType: contentType, ...(contentType==='application/pdf'?{ContentDisposition:'attachment'}:{}) }));
    return publicUrl(`assets/${filename}`);
  } finally { mc.destroy(); }
}

// 讀出物件供 /ig-media/<key> 代理；不存在回 null
async function getAsset(key) {
  if (!s3Enabled()) return null;
  if (mediaDir()) {
    const fs = require('fs');
    let st;
    try { st = await fs.promises.stat(mediaPath(key)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    if (!st.isFile()) return null;
    return { body: fs.createReadStream(mediaPath(key)), contentType: 'application/octet-stream', contentLength: st.size, disposition: '' };
  }
  const mc = s3Client();
  try {
    const { GetObjectCommand } = require('@aws-sdk/client-s3');
    const r = await mc.send(new GetObjectCommand({ Bucket: S3_BUCKET(), Key: key }));
    return { body: r.Body, contentType: r.ContentType || 'application/octet-stream', contentLength: r.ContentLength, disposition: r.ContentDisposition || '' };
  } catch (e) {
    if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null;
    throw e;
  } finally { /* body stream 仍需 client；由呼叫端讀完後 GC */ }
}

// 列舉 MinIO 物件（找未登記的原始素材用）；回 [{key,size,lastModified,url}]
async function listAssets(prefix = 'assets/', max = 1000) {
  if (!s3Enabled()) return [];
  if (mediaDir()) {
    const fs = require('fs');
    const dir = String(prefix).split('/')[0], rest = String(prefix).slice(dir.length + 1);
    if (!/^(assets|posts)$/.test(dir)) return [];
    let names = [];
    try { names = await fs.promises.readdir(path.join(mediaDir(), dir)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const out = [];
    for (const name of names.filter(n => n.startsWith(rest)).sort()) {
      if (out.length >= max) break;
      const st = await fs.promises.stat(path.join(mediaDir(), dir, name));
      if (st.isFile()) out.push({ key: `${dir}/${name}`, size: st.size, lastModified: st.mtime, url: publicUrl(`${dir}/${name}`) });
    }
    return out;
  }
  const mc = s3Client();
  try {
    const { ListObjectsV2Command } = require('@aws-sdk/client-s3');
    const out = []; let token;
    do {
      const r = await mc.send(new ListObjectsV2Command({ Bucket: S3_BUCKET(), Prefix: prefix, ContinuationToken: token, MaxKeys: Math.min(max - out.length, 1000) }));
      for (const o of r.Contents || []) out.push({ key: o.Key, size: o.Size, lastModified: o.LastModified, url: publicUrl(o.Key) });
      token = r.IsTruncated ? r.NextContinuationToken : null;
    } while (token && out.length < max);
    return out;
  } finally { mc.destroy(); }
}

// ---- render：puppeteer 開本機 ig-render.html，逐頁 screenshot JPEG ----
async function renderPostImages(post, deps) {
  const puppeteer = require('puppeteer'); // 延遲載入：未裝（本機未跑 npm i）時其他功能不受影響
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });
  const files = [];
  let mc;
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 });
    await page.goto(`http://127.0.0.1:${deps.port}/ig-render.html`, { waitUntil: 'networkidle0', timeout: 30000 });
    const safeId = String(post.id).replace(/[^a-zA-Z0-9_-]/g, '');
    const useS3 = s3Enabled(), useDir = !!mediaDir();
    mc = useS3 && !useDir ? s3Client() : null;
    for (let i = 0; i < post.pages.length; i++) {
      // 頁碼標記：多頁輪播每頁右上顯示「02 ／ 07」
      const spec = Object.assign({}, normalizePage(post.pages[i]), { __page: i + 1, __total: post.pages.length });
      const info = await page.evaluate(s => window.renderPage(s), spec);
      if (!info || !info.ok) throw new Error(`p${i + 1} render 失敗：${(info && info.error) || '未知錯誤'}`);
      const file = `ig-${safeId}-p${i + 1}.jpg`;
      const image = await page.screenshot({
        type: 'jpeg', quality: 92, path: useS3 ? undefined : path.join(deps.uploadDir, file),
        clip: { x: 0, y: 0, width: info.w, height: info.h },
      });
      if (useDir) {
        await mediaPut(`posts/${file}`, image);
        files.push(publicUrl(`posts/${file}`));
      } else if (useS3) {
        const { PutObjectCommand } = require('@aws-sdk/client-s3');
        await mc.send(new PutObjectCommand({ Bucket: S3_BUCKET(), Key: `posts/${file}`, Body: image, ContentType: 'image/jpeg' }));
        files.push(publicUrl(`posts/${file}`));
      } else {
        files.push(`/uploads/social/${file}`);
      }
    }
  } finally {
    mc?.destroy();
    await browser.close();
  }
  return files;
}

// ---- 發佈一篇：合規 → render → Graph API（單圖／輪播）→ 回 { externalUrl, images } ----
async function publishPost(post, deps) {
  if (!Array.isArray(post.pages) || !post.pages.length) throw new Error('無 pages 可 render，無法發佈');
  const hit = checkBanned(post);
  if (hit.length) throw new Error(`命中禁用字：${hit.join('、')}`);
  const style = checkStyle(post);
  if (style.length) throw new Error(`風格檢查未過：${style.join('；')}`);

  const igUserId = process.env.IG_USER_ID || 'me'; // 'me'＝token 本人（單帳號情境免設）
  const token = await getToken(deps);
  if (!token) throw new Error('未設定 IG token（env IG_ACCESS_TOKEN 或後台產生）');

  const caption = composeCaption(post);
  const dup = await findDuplicate(igUserId, caption, token);
  if (dup) return { ...dup, images: [], duplicate: true };

  const images = await renderPostImages(post, deps);
  const urls = images.map(p => (/^https?:\/\//.test(p) ? p : `${deps.siteBase}${p}`));

  let creationId;
  if (urls.length === 1) {
    const c = await igPost(`${igUserId}/media`, { image_url: urls[0], caption }, token);
    await waitContainer(c.id, token);
    creationId = c.id;
  } else {
    const children = [];
    for (const u of urls.slice(0, 10)) { // IG 輪播上限 10 頁
      const c = await igPost(`${igUserId}/media`, { image_url: u, is_carousel_item: 'true' }, token);
      await waitContainer(c.id, token);
      children.push(c.id);
    }
    const c = await igPost(`${igUserId}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption }, token);
    await waitContainer(c.id, token);
    creationId = c.id;
  }
  const pub = await mediaPublish(igUserId, creationId, token);
  let externalUrl = '';
  try { externalUrl = (await igGet(pub.id, 'permalink', token)).permalink || ''; }
  catch (_) { /* permalink 拿不到不影響已發佈事實 */ }
  return { externalUrl, images, mediaId: pub.id };
}

// 標記已發：存 media_id 供 insights 直查；防重發命中時 images 為空，保留原圖
async function markPublished(deps, id, r) {
  await deps.q(
    `UPDATE social_posts SET status='published', published_at=now(), external_url=$2,
       images=CASE WHEN $3::jsonb='[]'::jsonb THEN images ELSE $3::jsonb END,
       metrics=metrics||jsonb_build_object('media_id',$4::text), updated_at=now() WHERE id=$1`,
    [id, r.externalUrl, JSON.stringify(r.images), String(r.mediaId || '')],
  );
}

// ---- cron 掃描：到期 scheduled → 逐篇發佈；樂觀鎖防 cron 重疊重發 ----
async function publishDue(deps) {
  // 只補發 24h 內到期者：防啟用當下把整批過期舊排程連環發出（過期逾 24h 請後台改期）
  const due = (await deps.q(
    `SELECT * FROM social_posts
     WHERE platform='ig' AND status='scheduled' AND scheduled_at IS NOT NULL AND coalesce(account,'') IN ('','emoji0701')   -- 門市帳號由 Hermes 發佈器發（KK 11/19）
       AND scheduled_at <= now() AND scheduled_at > now() - interval '24 hours'
     ORDER BY scheduled_at LIMIT 5`,
  )).rows;
  const results = [];
  for (const post of due) {
    const lock = await deps.q(
      `UPDATE social_posts SET status='publishing', updated_at=now() WHERE id=$1 AND status='scheduled'`,
      [post.id],
    );
    if (!lock.rowCount) continue;
    try {
      const r = await publishPost(post, deps);
      await markPublished(deps, post.id, r);
      console.log(`[ig-publish] ${r.duplicate ? 'IG 已有同文，直接標記已發' : '已發佈'} ${post.id} → ${r.externalUrl || r.mediaId}`);
      results.push({ id: post.id, title: post.title, ok: true, url: r.externalUrl });
    } catch (e) {
      // 失敗不自動重試（防重複半發佈）；admin 改回 scheduled 才重跑
      await deps.q(
        `UPDATE social_posts SET status='error', notes=left(concat('[ig-publish] ', $2::text, E'\n', notes), 2000), updated_at=now() WHERE id=$1`,
        [post.id, e.message],
      );
      console.error(`[ig-publish] 發佈失敗 ${post.id}：${e.message}`);
      results.push({ id: post.id, title: post.title, ok: false, error: e.message });
    }
  }
  return results;
}

module.exports = { s3Enabled, uploadAsset, getAsset, publicUrl, listAssets, normalizePage, checkBanned, checkStyle, renderPostImages, publishPost, publishDue, markPublished, mediaPublish, findDuplicate, refreshToken, getToken, bannedList, aiPhraseList };
