# 台灣人才聚落官網 · emoji-website

單一 Node/Express 伺服器，同源提供三部分：

| 路徑 | 內容 |
|------|------|
| `/`、`/en/`、`/ja/` | 靜態官網（中／英／日三語系） |
| `/cis/`、`/en/cis/`、`/ja/cis/` | 企業識別 CIS（公開 Brand Guidelines） |
| `/api/*`、`/auth/google/*` | 後端 REST API 與 Google 登入；資料存 Postgres |
| `/member`（三語） | 302 → 會員 App `https://app.emoji.tw/`（會員卡、點數、會籍與進出 QR、活動、資料、LINE 綁定全在 App；`public/m.html`） |
| `/admin`、`/admin/*` | 後台（會籍、活動、內容、社群、廣告）；每個分頁為一般路徑（`/admin/members`、`/admin/social/edit/:id`…），伺服器對 `/admin/*` 皆回同一頁；舊 `/admin#tab` 書籤自動轉為路徑 |
| `/ig-media/*` | 物件儲存（Railway bucket／MinIO，皆不公開）的同網域代理：社群素材、貼文圖、活動圖的公開網址一律是 `PUBLIC_ORIGIN/ig-media/<key>` |
| `/order?t=桌號&k=簽章` | 桌邊 QR 點餐（不登入）：同桌共用購物車、TapPay 刷卡、取餐推播；QR 由後台「點餐出餐」分頁產生 |
| `/pos`、`/pos/*`（`pos.emoji.tw`） | 平板 POS（純瀏覽器，用 Star webPRNT Browser 開）：結帳、出餐、估清、訂位、日結五個分頁，與 `/admin` 同一組帳號與 API；畫面程式 `public/pos-ops.js`／`pos-ops.css` 與後台共用。`pos.emoji.tw` 指向同一服務（`POS_HOSTS`），首頁與 `/admin` 轉到 `/pos`；Google 登入固定由 `www` 發起再導回 |
| `/events`、`/en/events`、`/ja/events` | 公開活動列表；私人活動以不列出的直接連結分享 |
| `/events?apply=1#ev-apply`（三語同） | 場地／活動申請表嵌在活動頁（`event-application.js` module，按需載入）；查詢自己的申請與審核回覆。舊 `/event-application` 301 轉入 |

前端靜態檔全部在 `public/`（`public/fellow/` 為 fellow 前端），伺服器源碼（`server.js`、`package.json`）不外露。

正式標準網址唯一 `https://www.emoji.tw`；`emoji.tw` 以 HTTP 308 永久跳轉至標準網址，保留路徑與查詢參數（2026-09-17）。原 `fellow.emoji.tw` 子網域已退役。

## 本地開發

```bash
npm install                        # 或直接沿用既有 node_modules
npm run dev                        # 讀取上層 ../.env
```

`npm run dev` 會以 `--env-file=../.env` 啟動，預設 port 8080。需連本地 DB 時額外帶入：

```bash
PORT=8080 DATABASE_URL="postgres://USER@localhost:5432/fellow_test" \
  PUBLIC_ORIGIN="http://localhost:8080" npm run dev
```

DB 未設定時伺服器優雅降級：靜態頁照常，`/api/*` 回 503。

## 環境變數

| 變數 | 用途 |
|------|------|
| `DATABASE_URL`（或 `POSTGRES_*`） | Postgres 連線 |
| `APP_SECRET` | token 簽章金鑰（務必設定） |
| `SUPER_ADMIN_EMAIL` | 超級管理員 Google 帳號（預設 `us@twouring.com`），可於後台指派其他管理員 |
| `ADMIN_API_KEY` | AI agent 管理 API 金鑰（`openssl rand -hex 32`）；等同超管權限，未設＝停用，詳見 [docs/API.md](docs/API.md) |
| `ATTRIBUTION_API_KEY` | 廣告歸因唯讀金鑰（`openssl rand -hex 32`，≥24 字元）：只能打 `GET /api/agent/reservation-attribution`，回各來源／活動的訂位數與人數（不含個資），給廣告日報排程用；未設＝只接受 `ADMIN_API_KEY` |
| `META_PIXEL_ID` | Meta Pixel ID（言文字廣告帳號：`1643272883590523`）；官網訂位頁與四個子品牌站載入 `/pixel.js`，未設＝不載入 |
| `META_CAPI_TOKEN` | Meta Conversions API 存取權杖（Events Manager → 該 Pixel → 設定 → 產生存取權杖）；訂位成功由伺服器回傳 `Schedule` 事件（只送雜湊後 Email／手機），未設＝只靠瀏覽器 Pixel |
| `META_CAPI_TEST_CODE` | 選填：Events Manager「測試事件」代碼，驗收時暫設，驗完移除 |
| `RESEND_API_KEY` | Resend 交易通知信金鑰。設定後：場地活動申請送出時自動寄「[後台] 新申請」通知到 `NOTIFY_EMAIL`、寄收件確認給申請人，審核結果、會籍購買／到期、活動異動等信件亦由此寄出；未設時只記 log、不寄信，流程照常。寄件網域 `emoji.tw` 須先在 Resend 完成 DNS 驗證 |
| `NOTIFY_EMAIL` | 後台通知信收件人（預設 `contact@emoji.tw`），也是申請人回信的 Reply-To |
| `MAIL_FROM` | 寄件人（預設 `言文字｜台灣人才聚落 <contact@emoji.tw>`），網域須與 Resend 已驗證網域相同 |
| `RESEND_WEBHOOK_SECRET` | Resend 送達／退信事件簽章（`whsec_...`），送至 `/api/email/webhook`；未設時該端點回 503 |
| `STRIPE_SECRET_KEY` | Stripe 結帳；只使用 Emoji 言文字帳號 `acct_1Ts2y95NXMKDsl40`；未設時 `/api/checkout` 回 503 |
| `TAPPAY_APP_ID` / `TAPPAY_APP_KEY` / `TAPPAY_PARTNER_KEY` / `TAPPAY_MERCHANT_ID` / `TAPPAY_ENV` | 桌邊 QR 點餐刷卡（TapPay Pay by Prime）；`TAPPAY_ENV` 為 `sandbox`（預設）或 `production`。缺任一項時 `/order` 顯示「請至櫃檯結帳」 |
| `STRIPE_WEBHOOK_SECRET` | 同帳號送至 `/api/stripe/webhook` 的簽章；未設時付費活動 fail closed |
| `EVENT_QR_SECRET` | 活動票券 QR 簽章；留空時沿用 `ACCESS_QR_SECRET` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 會員 App Google 登入 |
| `GOOGLE_MEET_CLIENT_ID` / `GOOGLE_MEET_CLIENT_SECRET` | 活動主連接 Google Calendar 並建立 Meet；OAuth callback 為 `${PUBLIC_ORIGIN}/integrations/google-meet/callback` |
| `ZOOM_CLIENT_ID` / `ZOOM_CLIENT_SECRET` | 活動主連接 Zoom 並建立 Meeting／Webinar；OAuth callback 為 `${PUBLIC_ORIGIN}/integrations/zoom/callback` |
| `GOOGLE_WALLET_ISSUER_ID` / `GOOGLE_WALLET_SERVICE_ACCOUNT_B64` | Google Wallet issuer 與 base64 服務帳號 JSON；簽發後由 Wallet Objects API 同步活動異動，缺任一項不顯示按鈕 |
| `APPLE_WALLET_*` | Apple Pass Type ID、Team ID，以及 base64 的 WWDR／簽署憑證／私鑰；同一 Pass 憑證用於 APNs 更新，缺任一項不顯示按鈕 |
| `TWILIO_*` | Twilio Verify 與 Messaging 設定；電話驗證後可依來賓偏好發送 SMS／WhatsApp，狀態 callback 為 `${PUBLIC_ORIGIN}/api/twilio/events/status` |
| `WEB_PUSH_*` | 瀏覽器 Push API 的 VAPID 公私鑰與 subject；缺任一項不顯示啟用操作 |
| `ETHEREUM_RPC_URL` | ERC-20／ERC-721 票種的 Ethereum JSON-RPC HTTPS 端點；未設定時驗證失敗並停止報名 |
| `S3_ENDPOINT` / `S3_ACCESS_KEY` / `S3_SECRET_KEY` / `S3_BUCKET` / `S3_REGION` | S3 相容物件儲存（正式：Railway bucket；舊為 Zeabur MinIO）。物件不公開，對外由 `/ig-media/*` 代理讀出；未設時素材落本機 `uploads/` |
| `PUBLIC_ORIGIN` | 站台對外網址（正式：`https://www.emoji.tw`），供 Stripe 導回與 Google callback |
| `WEB_ORIGINS` | 允許的 CORS／導回白名單（逗號分隔；預設含 `https://pos.emoji.tw`） |
| `POS_HOSTS` | 視為平板 POS 子站的 host（逗號分隔，預設 `pos.emoji.tw`）：首頁與 `/admin` 轉到 `/pos`。DNS 把 `pos.emoji.tw` CNAME 到與 `www` 相同的服務即可 |
| `SERVICE_ROLE` | 設 `admin` ＝ 後台獨立服務（`admin.emoji.tw`，Cloud Run `emoji-admin`）：同一個 image／DB，首頁轉 `/admin`，Google／Email 登入與 Meet／Zoom callback 綁在 `ADMIN_ORIGIN`，**不跑任何排程**（排程只在官網服務）。未設定＝官網服務，正式網域上的 `/admin` 一律 302 到 `ADMIN_ORIGIN`（`/api/admin/*` 不轉）。活動管理（活動主入口 `/organizer`）留在官網：後台服務上的 `/organizer` 反向 302 回 `PUBLIC_ORIGIN` |
| `ADMIN_ORIGIN` | 後台對外網址（預設 `https://admin.emoji.tw`）：官網轉後台、寄給員工的後台連結、後台服務自己的 OAuth callback 都用它；會自動納入 `WEB_ORIGINS` |

## API

全部端點清單與 AI agent 認證方式見 **[docs/API.md](docs/API.md)**。
該檔由 `scripts/test-api-docs.mjs` 強制與 `server.js` 同步——新增 `/api/*` 端點沒寫文件，`npm test` 會失敗。

## 部署提醒

- 超級管理員可於 `/admin/system` 管理第三方服務憑證與系統參數；機敏值以 `APP_SECRET` 衍生金鑰加密、後台不讀回明文，重新啟動服務後生效。`DATABASE_URL`、`APP_SECRET`、`PII_KEY`、`ADMIN_API_KEY`、`SUPER_ADMIN_EMAIL` 與網路信任邊界仍只可在部署環境設定。

- 社群場地申請沿用 Google 登入及 Postgres，無需付費會籍；啟動時自動建立 `event_applications`。申請即活動：送件當下建立一場待審草稿活動（`events.review_status`），後台在同一張活動清單以「待審」顯示，點進該場的「場地申請」審核；通過時原地依申請設定公開（舊申請沿用選擇公開預告），啟動時會為舊申請補建活動；並可隨時寄送其他進度更新。送出、審核結果與每次進度更新都寫入 `event_application_updates` 並以 Email 通知申請人（寄失敗自動重試、可於後台重寄），申請人登入後可看完整進度紀錄。送出或審核通過仍不代表完成檔期預訂。

- Google OAuth：Console 的授權導回 URI 需設為 `https://www.emoji.tw/auth/google/callback`。
- Google Meet OAuth：另設可要求 `calendar.events` 的 OAuth client，授權導回 URI 為 `https://www.emoji.tw/integrations/google-meet/callback`。
- Zoom OAuth app 的導回 URI 設為 `https://www.emoji.tw/integrations/zoom/callback`；建立 Webinar 另需可用方案與 scope。
- Google Wallet 需先在 Business Console 核准 issuer 並授權服務帳號；Apple Wallet 需有效 Pass Type ID 憑證與 WWDR 憑證。
- Token 持有票種需設定可靠的 Ethereum JSON-RPC 端點；報名時即時查詢合約 `balanceOf`，不保存私鑰或要求鏈上交易。
- 一般 Ethereum／Solana 錢包地址收集以限時簽名證明地址控制權；網站只保存公開地址與簽名驗證結果。
- Stripe 結帳成功／取消導回同站的會籍或活動詳情頁。
- Stripe Dashboard 需將 `checkout.session.completed`、`checkout.session.async_payment_succeeded`、`checkout.session.expired` 送至 `https://www.emoji.tw/api/stripe/webhook`。


## 社群場地申請驗證

2026-09-06：本機完成三語申請、草稿與重送保護、查詢及後台審核。以隔離 PostgreSQL 實測儲存、權限隔離、併發重送與審核衝突，並用 Chrome 走完送件 → 審核 → 申請人查看回覆；390px 手機頁面無水平溢出。

正式版本 `8fa5ee24f6cfa25a511f6f7989e36a363627f661` 已於 Zeabur 運行（RUNNING）。正式容器的後端、申請驗證模組、申請頁及管理頁 SHA-256 與發行版一致；健康檢查 `db=true`，管理申請清單唯讀查詢回應 200、`Cache-Control: no-store`，查核時共 0 筆。完整送件及審核流程僅在上述隔離環境實測，未對正式環境執行送件或審核寫入。

`npm test` 包含輸入驗證及前台錯誤恢復測試。另設 `EVENT_APPLICATION_TEST_DATABASE_URL` 為本機 PostgreSQL URL 可執行資料庫整合測試；測試會建立及清除自己的隨機 schema，不載入正式環境設定。2026-09-06 本次隔離發行版本 `8fa5ee24` 完整測試結果：220 通過、0 失敗、0 略過。

## 會員設備（無點數制）

- 2026-10-15 起移除點數制（購點／贈點／兌換／退款一律下架）；持有效會籍的會員可自由使用 2F／3F／頂樓所有設備（淋浴、洗脫烘、膠囊休憩席、交誼廳），不另收費。
- 資料庫的 `point_*` 表保留舊資料，不再建立、不再讀寫（移除時皆為 0 筆有效點數）。

## 百鬼夜行活動頁（2026-09-07，待完成報名流程）

三語頁面為 `/halloween-2026`、`/en/halloween-2026`、`/ja/halloween-2026`，沿用全站導覽及語系切換，首頁、活動列表及 sitemap 已加入入口。來源提案的票務尚待確認，目前為預告與洽詢頁，尚未部署；不得視為已可售票。

活動票款由言文字平台 Stripe 統一收取（2026-09-07 確認）。活動主可在活動後台查看自己活動的票款紀錄並匯出；退款由平台處理。主辦人分潤、扣費及結算週期尚未設定，不代表已自動撥款。

## 前端 Stylebook

- 視覺與互動展示：`/stylebook/`。
- [完整規範與既有元件接軌表](docs/design/stylebook.md)。新元件以此為準；既有頁面尚未全部遷移。
- 在 `/style.css` 後載入 `/stylebook/components.css`，以 `.ui-scope` 包住 `ui-*` 元件。
- 檢查：`node scripts/check-stylebook.mjs`、`node --test scripts/test-public-typography.mjs`。

### 場地與活動整併（2026-09-17，本地更新）

申請時填活動資訊、公開／私人及報名方式。審核通過後以同一交易建立關聯活動：公開活動使用站內報名或外部連結；私人活動僅公開場地與時段，顯示不可預約。申請清單可直接管理活動，場地時段跟隨活動改期／取消，避免重複列出。舊申請保留原審核行為；新增欄位由啟動 migration 建立，無既有資料自動發布。API 規格見 docs/API.md。

驗證：隔離 PostgreSQL 全套測試 377 通過、1 略過；Chrome 實測三種申請送件與審核、三語 390px／1440px、站內報名入口、外部連結及私人活動保護。母檔一致性 0 筆殘留。尚未部署。
