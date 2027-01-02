# API 目錄

言文字｜台灣人才聚落 — 後台與前台 REST API 全清單。供 AI agent 管理資料使用。

> **本檔由 `scripts/test-api-docs.mjs` 強制與 `server.js` 同步。**
> 新增或刪除 `/api/*` 端點卻沒更新本檔，`npm test` 會失敗。請勿手動放寬該測試。

Base URL：`https://www.emoji.tw`（本地：`http://localhost:8080`）
所有請求與回應皆為 JSON（檔案上傳除外，用 `multipart/form-data`）。

## LINE 會員票券與用餐回饋

### POST /api/me/line-link

會員 Bearer session 啟動 LINE 帳號綁定；body 無欄位，不接受客戶端指定會員 ID。回 `{url}`，指向 www 的 `/auth/line/bind?t=<5 分鐘票券>`（不在這支 API 種 cookie：App 在 app.emoji.tw 呼叫，cookie 會落在 app 網域，LINE 回跳 www 讀不到而顯示「連結已失效」）。前端轉往 `url`。callback 只綁定經驗證 session 的會員，已綁定他人時回 409，不自動解除既有綁定。未登入 401，LINE Login 未設定 503。成功後會員可接收尚有效活動的 Flex 票券；會員頁有三語綁定按鈕。此端點不是付款 API。

### GET /api/line/qr/:token.png

LINE Flex 票券圖片（image/png），使用現有活動 `event-ticket` HMAC token；不含姓名／Email／電話。無效／過期 400，報名未成立、退款、取消、舊版本或無效加購票 404。每次產圖前查實際 `event_regs` / `event_attendees` / `event_ticket_orders` 狀態；`Cache-Control: no-store`、`Referrer-Policy: no-referrer`。QR 內容直接是既有核銷 token，沿用既有管理員核銷端點，不新增公開核銷。圖片 URL 是 bearer credential，不應記錄完整路徑／分享給他人。部署與排程規則見 [LINE 完整整合](LINE-COMPLETION.md)。

## POS 出餐單列印時機

### GET /api/admin/orders/kitchen-print-jobs

管理員／餐飲操作人員取得尚未領取的出餐單工作（支援 `venue`；整張單須屬於可操作品牌）。送單工作身分固定；領取前依最新桌號、品項、數量與備註刷新，移除已取消／已出餐／已結束內容。未先送單的線上先付款品項於付款入帳時建工作；POS 櫃檯加點須按「送出點餐／列印出餐單」，收款端點不建立出餐工作。不回補新版部署前的舊單，避免重新出單；新版已持久化的未領取工作即使清桌仍保留。回 `{jobs:[{id,table_no,items,amount,placed_at,status}]}`。同一 `ticket` 即使分帳、付款或換桌仍只建立一次；未送單購物車不列印。

### POST /api/admin/orders/kitchen-print-jobs/:id/claim

領取一張工作，body `{operator_id?}`。伺服器驗證品牌所有權並以原子 `UPDATE ... WHERE claimed_at IS NULL` 跨裝置／重新整理去重，記錄 actor、操作人員與時間。回 `{ok:true,claimed:true,job}` 或 `{ok:true,claimed:false}`，無權限／不存在回 404。遇到硬體失敗會暫停本機後續領取；結帳頁狀態列顯示「自動出單運行中」／「這台未自動出單」／「自動出單已暫停」；只在暫停時顯示「恢復自動出單」，按下需再確認已檢查紙張並補印，恢復不重印結果不明的那張。領取只代表嘗試列印，不是實體紙張成功；不自動釋放或重試，逾時／失敗須檢查紙張後用既有出餐／查單按鈕明確補印。只有連接印表機的 Star webPRNT Browser 自動輪詢（每 5 秒，與分頁無關）；一般瀏覽器不領取。Star Browser 必須保持開啟、前景且網路可用，背景休眠無法保證即時。

## POS 遠端列印（沒接 mPOP 的裝置 → 櫃台列印站）

Star mPOP POP10CI 只有 USB、不支援 CloudPRNT，伺服器無法直接送到 mPOP。品牌 POS 上沒接 mPOP 的裝置（手機、一般瀏覽器、另一台 iPad）列印或開錢櫃時，前端把 384 點寬點陣圖（PNG data URL）排進佇列；接 mPOP 的 Star webPRNT Browser（列印站）每 5 秒領取並列印。工作存在 `pos_kitchen_print_jobs`（id 前綴 `rp_`），出餐單佇列不會領到。全部路由需品牌範圍（`venue`），只看得到自己品牌的工作；10 分鐘內沒被領取的工作失效。

### POST /api/admin/orders/remote-print

排一張遠端列印工作，body `{image?, drawer?, label?}`：`image` 為 `data:image/png;base64,…`（≤240,000 字元），`drawer:true` 為開錢櫃（開錢櫃稽核仍走 `/api/admin/pos/drawer-events`）。兩者至少一項。回 `{ok:true,id,state:'queued'}`；沒指定品牌回 400。

### GET /api/admin/orders/remote-print

列印站取本品牌待印工作（10 分鐘內、未領取），回 `{jobs:[{id,label,drawer,from}]}`，不含圖檔。

### GET /api/admin/orders/remote-print/:id

送出端查詢結果，回 `{id,state,label,error}`，`state` 為 `queued`／`claimed`／`printed`／`failed`／`cancelled`。

### GET /api/admin/orders/print-station

本品牌目前的列印站（同時只有一台接 mPOP 的裝置），所有裝置與瀏覽器都可查。回 `{station:{device,name,since,by,at,online,link,reason}|null}`；`online`＝20 秒內有心跳，`link`＝列印站回報 mPOP 已連接。

### POST /api/admin/orders/print-station

列印站心跳／接手，body `{device_id,name?,link,reason?,force?}`。目前列印站本身每 5 秒回報（更新 `link`／`reason`）；還沒有列印站時，第一台回報 `link:true` 的裝置自動成為列印站（條件式寫入，兩台同時只有一台成功）；其他裝置不帶 `force` 不會改到列印站，列印站離線也不自動換人。`force:true`（POS 的「改由這台列印」）明確換台。存在 `site_content` 的 `print_station:<VENUE>`。回 `{ok:true,station,mine}`。

### POST /api/admin/orders/remote-print/:id/claim

列印站領取，body `{device_id}`；不是目前列印站回 409。原子 `UPDATE … WHERE claimed_at IS NULL`，跨裝置去重），回 `{ok:true,claimed:true,job:{id,image,drawer,label,from}}` 或 `{ok:true,claimed:false}`。

### POST /api/admin/orders/remote-print/:id/result

列印站回報結果，body `{ok:boolean,error?}`；只能回報一次，回報後清掉圖檔。回 `{ok:boolean}`。

### POST /api/admin/orders/remote-print/:id/cancel

送出端取消尚未被領取的工作（前端等 20 秒沒人領就取消，避免列印站之後上線突然出紙）。回 `{ok:true,cancelled:boolean}`。

### POST /api/admin/orders/sessions/:id/place

櫃檯點餐完成後送出整桌尚未送出的未付款品項（body `{}`），建立 ticket 與列印工作但不收款；混合品牌須完整管理權限。回共用 session 格式；無待送品項回 400。結帳回呼只列印發票與收據明細，不重印出餐單；未先送單而直接付款的先結後做訂單仍由工作佇列補印一次。

## 開發者 API（會員個人金鑰＋開發者 MCP）

公開文件：`https://www.emoji.tw/developers`（英文 `/en/developers`，OpenAPI `/developers/openapi.json`），由本檔以 `tools/build-dev-docs.mjs` 產生，只收外部開發者用得到的端點。會員在 App「我的 → 開發者 API 金鑰」自助產生 `emk_…` 金鑰，權限＝該會員本人但沒有任何後台權限（管理員帳號的金鑰也一樣），只能打 `lib/dev-keys.js` `allowed()` 放行的路徑，其餘 403。資料表 `member_api_keys` 只存 SHA-256。

### GET /api/me/api-keys
列出自己的有效個人 API 金鑰（不含完整金鑰）。只接受會員 App 登入 token，用金鑰本身呼叫回 403。回 `{ keys:[{id,name,prefix,created_at,last_used_at}], max:5 }`。

### POST /api/me/api-keys
產生一把個人 API 金鑰。body `{ name? }`（60 字內）。回 `201 { ok, key:"emk_…", item }`，完整金鑰只在這次回應出現。每人最多 5 把有效金鑰，超過回 409。只接受會員 App 登入 token。

### DELETE /api/me/api-keys/:id
撤銷自己的一把金鑰，立即失效。找不到回 404。只接受會員 App 登入 token。

### POST /mcp
言文字官網 MCP 位於 `https://emoji.tw/mcp`，提供公開與會員工具。支援無狀態 Streamable HTTP 與 JSON-RPC 2.0，可送出單筆或批次請求。方法包括 `initialize`、`ping`、`tools/list`、`tools/call`。僅含通知時回 202。

不帶金鑰可查詢活動、場地與訂位時段，共 6 項公開工具。用 `Authorization: Bearer emk_…` 帶入個人開發者金鑰，可使用含公開查詢在內的 19 項會員工具。付款時會提供 Stripe 網址，請由本人開啟付款。

門市員工請另外連線到 `https://pos.emoji.tw/mcp`，以 OAuth 授權 39 項 POS 工具。獲授權的總公司管理員可再使用 8 項官網後台工具。在言文字登入畫面選擇或確認門市，輸入本人四位數員工識別碼完成綁定。每次操作依當下的門市和職務核對權限。識別碼只在綁定畫面輸入，請勿傳到聊天、工具參數或用戶端設定。兩個入口各自驗證憑證，請勿將個人金鑰放入共用設定。

### GET /mcp
只接受 POST 傳送 MCP 請求。GET 回 405，不提供 SSE。

### DELETE /mcp
用戶端結束連線時回 204。

## 舊版會員 MCP 相容路由

### POST /api/dev/mcp
開發者 MCP 伺服器（Streamable HTTP 無狀態、JSON-RPC 2.0，單筆或批次；通知回 202）。`Authorization: Bearer emk_…` 時權限＝該會員；不帶憑證只能用公開工具（`events_list`、`event_get`、`venue_schedule`、`stay_availability`、`venue_fee_quote`、`reservation_slots`）。方法：`initialize`、`ping`、`tools/list`、`tools/call`。工具：活動列表／詳情／報名、我的報名、我主辦的活動、更新活動、設定票種、報名名單、簽到、場地已排定時段、等等空間空檔、場地費試算、申請場地、場地費付款網址、可訂位時段、訂位、我的訂位、取消訂位。付款類工具只回 Stripe 網址。工具結果放 `content[0].text` 與 `structuredContent`；失敗 `isError:true`。

### GET /api/dev/mcp
回 405（只接受 POST，無 SSE）。

### DELETE /api/dev/mcp
無狀態，固定回 204。

## 認證

三種身分，都走 `Authorization: Bearer <token>`：

| 身分 | 憑證 | 用途 |
|---|---|---|
| AI agent | `ADMIN_API_KEY` 環境變數的值 | 管理全部後台資料（等同超級管理員） |
| 會員／管理員 | Google 登入後簽發的 token | 網站前台與後台 UI |
| 門禁裝置 | `ACCESS_DOOR_SECRET` 的值 | 只能打 `/api/access/scan` |

AI agent 用法：

```bash
curl -H "Authorization: Bearer $ADMIN_API_KEY" https://www.emoji.tw/api/state
```

金鑰產生：`openssl rand -hex 32`，設在 Zeabur 環境變數 `ADMIN_API_KEY`。
少於 24 字元會被忽略（視同未設定）。要撤銷就換一組新的並重啟。

**注意事項**

- 金鑰＝超級管理員，可指派管理員、改所有內容。只存在環境變數，絕不可寫進前端或 commit。
- agent 身分沒有綁定會員（`sub` 為 null），因此所有 `/api/me/*` 與報名類端點會回 403。這是刻意的。
- 會員 token 有效七天；每次請求以資料庫目前的管理員權限為準。部署本次修正後，舊版無期限 token 須重新登入。
- OAuth state 有效十分鐘，使用 HttpOnly、SameSite=Lax cookie 綁定發起登入的瀏覽器，不能作為 API token。

## 慣例

- **Upsert**：`events`、`updates`、`social/posts` 的 POST 帶 `id` 就是更新，不帶就是新增。沒有 PATCH 動詞。
- **時間**：社群貼文的排程時間以台北時間（UTC+8）讀寫，格式 `YYYY-MM-DDTHH:mm`。
- **錯誤**：非 2xx 一律回 `{ "error": "中文訊息" }`。DB 未就緒回 503。

## 公開端點（免認證）

### GET /pixel.js
三品牌的 ChatGPT 付費廣告及未標付費的 AI 轉介另記錄 Google Maps 連結點擊，僅送至官網的 `POST /api/attribution/map`。與 Meta 設定無關。

Meta Pixel 載入腳本（KK 12/7）。`META_PIXEL_ID` 有設時回 `fbq('init',…)`＋`PageView`，沒設回空殼；官網訂位頁與四個子品牌站固定引用。訂位成功時前端送 `Schedule`（帶 `event_id`），`POST /api/reservations` 伺服器端以 Conversions API 送同一個 `event_id`（需 `META_CAPI_TOKEN`，只送 SHA-256 雜湊後的 Email／手機），Meta 自動去重。

### POST /api/auth/admin/password
後台 Email／密碼登入（`admin.emoji.tw` 與官網 API 皆可用），免 Bearer。body：`{ email, password }`。Email 會去除前後空白並轉小寫；密碼保留原樣。僅 `users.is_admin=true` 且已設定密碼的唯一帳號可登入；不依特定 Email 自動授權。成功回 `{ token }`（七天 session，`Cache-Control: no-store`），每次請求仍由 `sessionAuth` 重查 DB 的管理員與品牌權限。帳號不存在、密碼錯誤、非管理員、重複 Email 一律 `401 { error: "Email 或密碼錯誤。" }`。Postgres 共用固定 15 分鐘視窗：每 Email 10 次（跨服務與副本共用），超過回 429 `{ error: "密碼錯誤次數過多，請 15 分鐘後再試。" }` 與 `Retry-After: 900`；不做 IP 限流。登入不會建立帳號、不寄信、不記錄密碼。

### POST /api/admin/users/password
**僅超級管理員**（含 `ADMIN_API_KEY`）可建立／更新管理員密碼。後台 UI：admin.emoji.tw「權限管理」最上方的「新增帳號」表單（超管才看得到）即呼叫本端點，填 Email、密碼（至少 8 字）、選填姓名與品牌勾選；對方不必先用 Google 登入過，Email 已存在時表單會先確認再重設密碼與品牌範圍。body：`{ email, password, admin: true, brands: [], name?: string }`。`admin:true` 與 `brands` 必須明確提供；`brands:[]` 表示不限制品牌（DB `is_admin=true, admin_brand=NULL`），也可指定 `["CAFE"]`／`["BAR"]`／兩者。這是一般管理員，不授予 `super`，不修改 `SUPER_ADMIN_EMAIL`；本端點拒絕替既有超級管理員 Email 設密碼。密碼至少 8 個字元且至多 1024 UTF-8 bytes；使用 Node crypto 非同步 scrypt（N=32768,r=8,p=1、16-byte 隨機 salt、64-byte key）儲存 `users.admin_password_hash`，不存明文、不回傳 hash。既有 Email 更新密碼；新 Email 建立 users；交易與 Email advisory lock 防重複建立，重複舊資料回 409。成功 `{ ok:true, user:{ id,email,admin:true,brands } }`；錯誤參數 400、未登入 401、非超管 403。每程序 IP 每分鐘 10 次。重設密碼不會撤銷已發出的 session；撤銷管理員須移除 DB 的 is_admin。

操作範例（密碼只從隱藏輸入讀入，不放 shell history、命令列參數、檔案或 git；`ADMIN_API_KEY` 由既有授權環境提供）：
```bash
python3 - <<'PY'
import getpass, json, os, urllib.request
payload = {'email':'us@emoji.tw', 'password':getpass.getpass('新管理員密碼：'), 'admin':True, 'brands':[], 'name':'言文字管理員'}
request = urllib.request.Request('https://admin.emoji.tw/api/admin/users/password',
    data=json.dumps(payload).encode(), method='POST',
    headers={'Content-Type':'application/json','Authorization':'Bearer '+os.environ['ADMIN_API_KEY']})
with urllib.request.urlopen(request) as response:
    print(response.read().decode())
PY
```
建立後以 `/api/auth/admin/password` 取得 token，再讀 `/api/state` 確認 `role:"admin"`、`super:false`、`brands:null`。實際帳號與密碼由操作者另行設定，部署本身不會建立任何預設帳密。

### GET /api/version
回目前部署的版本號 `{ version }`，格式為台北日期＋當日流水號（如 `20261018-03`）；由 CI 部署時寫入 `VERSION`，本機開發為 `dev`。POS 左上角「POS」下方顯示同一個值。

## 門市 POS MCP

員工連線使用 `https://pos.emoji.tw/mcp`。支援無狀態 Streamable HTTP，提供 39 項門市工具，另有 8 項官網後台工具供已授權的總公司管理員使用。透過 `tools/list` 取得工具清單。僅接受 POS OAuth 存取憑證，官網會員登入及開發者金鑰無法授權門市操作。每次請求都會再核對配對、店別與現職，員工權限以門市為準。改菜單內容須為內容管理員或店長，員工管理及出勤修正須為店長，操作紀錄保留實際經手人。

### 連線與授權

1. 從 `https://pos.emoji.tw/.well-known/oauth-protected-resource/mcp` 取得受保護資源資訊。授權伺服器為 `https://sso.emoji.tw`，探索網址為 `https://sso.emoji.tw/.well-known/oauth-authorization-server`。
2. 遠端公開用戶端可向授權伺服器 `POST /oauth/pos/register` 登記完整 HTTPS 回調網址。授權請求使用 `GET /oauth/pos/authorize`、`response_type=code`、`scope=pos`、`resource=https://pos.emoji.tw/mcp` 和 PKCE S256。可用 `venue` 預選 CAFE、BAR、STAY 或 REST。
3. 在言文字登入後，確認應用程式及門市。每次綁定都須在授權頁輸入本人四位數員工識別碼。用戶端只收到授權碼及原始 state。
4. 在 `POST /oauth/pos/token` 以授權碼、登記的回調網址、用戶端 ID 和 `code_verifier` 換取存取與更新憑證。存取憑證有效一小時，後續用 `grant_type=refresh_token` 和同一用戶端 ID 更新，須一併保存新核發的兩個憑證。撤銷個別應用程式授權請使用 `POST /oauth/pos/revoke`，送出 `client_id` 和 `token`。

### 門市與官網後台

- 既有門市授權可直接使用班表和排休（`pos_shifts`、`pos_shift_add`、`pos_days_off`、`pos_day_off_set`、`pos_staffing`）、本人打卡與補登（`pos_attendance_punch`、`pos_attendance_makeup`）。員工管理與出勤修正仍依現職驗證。
- 庫存異動、編輯品項和進貨使用 `pos_inventory_moves`、`pos_inventory_item_save`、`pos_inventory_move`。訂位修改與狀態、訂位時段查詢與調整使用 `pos_reservation_save`、`pos_reservation_status`、`pos_reservation_hours`、`pos_reservation_hours_set`。
- 收款方式、帳本、店長操作紀錄使用 `pos_payment_methods`、`pos_payment_method_add`、`pos_register_report`、`pos_operation_logs`。收款方式按餐飲或空間組別共用。查詢權限用 `pos_admin_access`。
- 官網管理需用 Hermes 正式連線，登入具總公司後台權限的本人帳號，於 POS 綁定頁勾選「同時授權官網後台」。舊授權預設維持門市範圍。品牌帳號、未授權者與動態註冊的其他用戶端無法取得這八項工具。撤銷管理員身分即停止官網後台存取。
- `pos_admin_events`、`pos_admin_event_save` 查詢及建立、修改活動，新增預設私人草稿。活動異動可能通知報名者。`pos_admin_announcements`、`pos_admin_announcement_save` 查詢及更新公告，新增後立即顯示。修改既有活動或公告必須帶 `id`。
- `pos_admin_members`、`pos_admin_member_info` 以姓名、電話、Email 或編號尋找會員並核對使用權。`pos_admin_member_grant` 發放一次指定方案。`pos_admin_member_tag` 改折扣標籤另需超管或店長職務。異動前請核對對象及內容，逾時請先查詢再決定是否重送。

### POST /api/mcp
門市主機以既有品牌金鑰連線 `https://pos.emoji.tw/api/mcp`，用於初始化與探索工具。品牌金鑰不代表操作員身分。員工使用上方 POS OAuth 入口執行操作。

### POST /api/mcp/staff-link
在 `https://pos.emoji.tw/api/mcp/staff-link` 帶入 `Authorization: Bearer <POS 存取憑證>`。JSON 內容包含該店 `venue` 與下列其中一個 `action`。

- `status` 查詢本店配對及目前菜單編輯權限。
- `unlink` 解除本會員在本店的配對，同時撤銷依賴此配對的授權。停用員工、變更識別碼或調整所屬門市時也會清除配對。

回傳 `{linked,id,can_edit,venue}`。新增配對請走 POS OAuth。此端點不接受識別碼。

### GET /api/mcp
固定回 405（本伺服器不提供 SSE 串流，只收 POST）。

### DELETE /api/mcp
MCP 用戶端結束連線時呼叫；伺服器無狀態，固定回 204。

### GET /api/health
服務健康檢查。回 `{ ok, db, dbConfigured }`。

### POST /api/reservations
1F 訂位（各品牌 `/book` 頁面送出；官網 `/reserve` 只導向品牌站。免登入，Google Maps／官方 LINE 仍開 `/reserve`）。body：`{ lang?: 'zh'|'en'|'ja', purpose?: 'coffee'|'work'|'meal'|'drinks'|'celebrate', date: 'YYYY-MM-DD', time: 'HH:MM', party_size, name, phone, email, note?, source? }`；`purpose`（客人選的用餐目的，KK 11/7）由伺服器換成中文標籤放在 `note` 最前面（如「【慶生・紀念日】 蛋糕自帶」），店內 POS／通知信／LINE 直接看得到，不認得的值忽略；`POST /api/me/reservations` 同樣接受。`date` 是日曆日：凌晨 `00:00`–`02:30` 屬前一個營業日，前端選「11/7 深夜 01:00」會送 `date: 11/8`；不可訂位設定以營業日比對（11/7 整晚不開＝11/8 凌晨也不開）。`lang` 決定錯誤訊息與客人確認信的語言（預設 `zh`；店家通知信一律中文）。`time` 只接受固定 30 分鐘時段：在咖啡 `08:00`–`16:30`、三點水 `17:00`–`23:30` 與 `00:00`–`02:30`（視為該日清晨），店別由時段推得、不由前端傳入。日期須為台北今天起 120 天內；當天已過（含 30 分鐘緩衝）的時段拒絕。`party_size` 1–50，`phone` 8–32 字元數字／符號，`email` 必填（確認信收件），`note` 截 500 字。送出即成立訂位：寫入 `dining_reservations`（狀態 `confirmed`，含 `lang`），寄確認信給訂位人（座位保留至預約時間後 10 分鐘，逾時釋出）並通知 `NOTIFY_EMAIL`（信末附後台「訂位」分頁連結）；寄信失敗只記 log，不影響訂位成立。成功回 `201 { ok, request_id, period, hold_until, hold_minutes }`（`period` 為「在咖啡」或「三點水」）。每 IP 每小時 30 次。店內後續（排桌、取消並寄婉拒信、已到／未到）見 `GET/POST /api/admin/reservations`。

### GET /api/auth/methods
公開。回 `{line:boolean}`，表示 LINE 登入是否已設定；登入頁據此決定是否顯示「使用 LINE 登入」。

### POST /api/sso/session
單一登入（sso.emoji.tw）專用。登入完成頁把剛拿到的 session token（`{token}`）交給伺服器，換成 sso.emoji.tw 自己的 HttpOnly cookie `emoji_sso`（30 天，只記 `sub`）。只接受 `Origin: https://sso.emoji.tw` 的請求（其他來源 403，防 login CSRF）；token 無效、POS 操作人員 token 或帳號不存在回 401。

### GET /api/sso/me
單一登入帳號頁用。只在 sso.emoji.tw 回應：依 `emoji_sso` cookie 回 `{authenticated:true,user:{name,email}}` 或 `{authenticated:false}`。

### GET /api/oauth/authorize
言文字會員 OAuth（KK 11/16），只在 sso.emoji.tw。給遊遊愛馬仕（hermes.twouring.com）把成員的言文字帳號綁成服務帳號。授權碼＋PKCE：query `client_id`、`redirect_uri`（須與 `OAUTH_CLIENTS` 登記的完全相同，目前只有 `twouring-hermes` → `https://hermes.twouring.com/portal-api/oauth/callback`）、`response_type=code`、`state`、`code_challenge`、`code_challenge_method=S256`。有 SSO cookie 就核發 10 分鐘的簽章授權碼，導回 `redirect_uri?code=…&state=…`；沒登入先轉 `/login` 再回來。未登記的 client／網址回 400，缺 PKCE 導回 `error=invalid_request`。

### POST /api/oauth/token
`application/x-www-form-urlencoded`。`grant_type=authorization_code`（`client_id`、`redirect_uri`、`code`、`code_verifier`）或 `grant_type=refresh_token`（`client_id`、`refresh_token`）。成功回 `{ access_token, token_type:'Bearer', expires_in:604800, refresh_token, user:{name,email} }`：`access_token` 就是該會員的 7 天 session token（權限依 DB 角色重新判斷，同 `/api/auth/renew`），`refresh_token` 與它相同。授權碼只能用一次（記在各執行個體記憶體）；POS 操作人員 token 不能 refresh。錯誤 `invalid_client` 401、`invalid_grant`／`unsupported_grant_type` 400。

### GET /authorize
sso.emoji.tw 專用（非 /api），參數 `redirect=<網址>`、選填 `prompt=none`。有 SSO cookie 就重查 DB、核發一張 7 天 session token，以 `#token=` 導回 redirect（只接受 `https://*.emoji.tw` 且在白名單內）；沒登入時 `prompt=none` 導回 `#sso=none`，否則轉 `/login`。`GET /logout?redirect=` 清 cookie 後導回 `#sso=none`。各站前端共用 `public/sso-client.js`（`EmojiSSO.silent／wrap／logout`）。

### GET /api/public
公開唯讀資料，無個資：`{ raised, updates, events, content }`。活動只含「報名中」且公開的項目。
`content` 僅回首頁公告、菜單及空間文案／圖片白名單；IG token 與內部排程資料不會傳至瀏覽器。
官網首頁與空間／子品牌頁（`/`、`/space`、`/at-cafe`、`/3am`、`/stay-square` 三語）已改由伺服器端用同一份資料渲染（`lib/public-render.js`，記憶體快取 60 秒，回應 `Cache-Control: public, max-age=60`；帶 `utm_source` 時 `no-store`），不再於瀏覽器端呼叫此端點；本端點保留給桌邊點餐（`/order`）等其他用途。`/sitemap.xml` 亦為動態：靜態清單加上公開活動頁三語網址。

### GET /api/orders/config
桌邊點餐前端設定：`{ tappay: { app_id, app_key, env } | null, vapid_public_key, review_urls }`。TapPay 未設定時 `tappay` 為 null，前端顯示「請至櫃檯結帳」。
`review_urls`＝各品牌 Google 評論連結 `{ DEFAULT, CAFE, BAR, STAY, REST }`（`lib/review-links.js` 內建各品牌 Google 商家「撰寫評論」網址，系統設定 `GOOGLE_REVIEW_URL_<VENUE>` 可覆蓋、存檔即生效）；點餐頁依這一場的 `venue`（無則分店網域、再無則點餐時段）選用，查不到用 `DEFAULT`（言文字總店）。場次回應（`/api/orders/table`、`/api/orders/:id`、即時串流）多帶 `venue`。

### GET /api/orders/pause
客人端輪詢用：`{ venue, paused }`。`paused` 為 null（可點）或店家在後台設定的暫停文案（例「今日最後點餐 22:30」）。設定存於 `site_content.ordering_pause`，依店別分開。

### GET /api/orders/table
掃帳本夾裡的本桌點餐 QR 進入（2026-10-26 起為單次 QR）：query `s`（場次 id）、`k`（簽章，`HMAC(APP_SECRET,'session:'+s)` 前 16 碼）。QR 只在外場於 POS 開桌（`POST /api/admin/orders/sessions`）時產生，綁這一場；回這一場 `{ id, table, status, items[], orders[], total_unpaid }`，已結帳清桌的場 `status:'closed'`（前端顯示感謝頁，不能再加點）。三點水時段客人端**不能自己開桌**。簽章錯誤 403、場次不存在 404。

**在咖啡桌邊固定 QR（2026-11-03 起）**：query 改帶 `t`（桌號）、`k`（`HMAC(APP_SECRET,'table:'+t)` 前 16 碼），不帶 `s`。只在在咖啡點餐時段（`MenuLib.orderWindow().venue==='CAFE'`，08:00–16:30）可用，其他時段 403。這桌有開著的場就併入；沒有、或上一組已全部結清出餐就開新的一場（客人自開的場 30 分鐘沒點東西，`GET /api/admin/orders` 會收掉）；4 小時沒動靜但仍有未付回 409。回應同上，另帶 `k`（本場簽章）與 `fixed:true`，之後點歌、呼叫、回饋、會員、兌換一律用 `s=id`＋這個 `k`。

### POST /api/orders/party
客人自開的桌（在咖啡桌邊固定 QR，沒有開桌人員）填來客人數，KK 11/3。body `{ s, k, adults, kids }`（大人 ≥1、小孩 0–5，總數 ≤20）。`GET /api/orders/table` 回 `need_party:true` 時前端先出人數畫面；POS 開的桌或已填過回 `{ ok, already:true }` 不覆寫，之後改人數走 POS。簽章錯 403、桌已結束 409。

### GET /api/orders/:id
同桌購物車現況（供輪詢）。query `g`＝自己的 guest 識別碼，回應以 `mine` 標記自己的行（不外露他人識別碼）。`items[]` 每行含 `line, zh, price, qty, by, mine, order_id`；`order_id` 非空＝已付款。`orders[]` 為出餐單 `{ id, amount, status: paid|ready|done, lines[] }`。

### GET /api/orders/:id/live
同桌購物車即時同步（Server-Sent Events）。query `g` 同上。連上先推一則 `event: session`（內容同 `GET /api/orders/:id`），之後同桌任何異動（別人加點／移除、送單、出餐、櫃檯收款、作廢、清桌）由 Postgres 觸發器 `pg_notify` → server `LISTEN` 即刻再推一則；每 25 秒送註解行當心跳，斷線由瀏覽器依 `retry: 2000` 自動重連。沒有 EventSource 的環境請改輪詢 `GET /api/orders/:id`。

### POST /api/orders/:id/items
加菜。body：`{ item_id, qty(1–20), by(稱呼), guest(前端隨機識別碼), note? }`。價格以菜單當下售價快照，不信任前端金額。回更新後的場。只接受目前營業品牌、已發布、未估清且在供應期間內的品項（否則 400）；店家暫停點餐時回 `423` 並帶暫停文案。

### POST /api/orders/:id/items/:line/edit
修改自己加的、還沒送出的品項（KK 11/9）。body：`{ guest, qty, note, combo }`（同加點）。行號不變，價格依目前菜單重算；他人品項 403，已送出／已付款／點數兌換／點歌／打賞回 409，品項已不供應 409，超過剩餘份數 409，暫停點餐 423。回更新後的場。

### DELETE /api/orders/:id/items/:line
移除自己加的未付款品項。body：`{ guest }`。他人品項回 403，已付款或已送出的回 409（送出後請洽櫃檯作廢）。

### POST /api/orders/:id/place
送出點餐：把這桌購物車裡還沒送出的品項一起送進出餐看板（**不結帳**，用餐完再到櫃檯結）。body：`{ guest }`。同一次送出的品項共用一個 `ticket`，並標 `placed_at`；看板按「已出餐」後標 `served_at`。沒有待送出的品項回 400；店家暫停點餐時回 423。回更新後的場（`items[]` 多 `ticket, placed_at, served_at`）。

### POST /api/orders/:id/pay-request
客人手機按「通知櫃檯我要結帳」：body `{ guest, name, scope: all|mine|split, people?, lines?[] }`。`all`＝全部付款（`lines` 空＝全桌未付品項）；`mine`＝各付各的（`lines` 指定只付那些）；`split`＝平均分攤，須帶 `people`（2–20 人），POS 一點就進入平均分攤模式依人數分次收款（前 N−1 人各開一張「平均分攤 第 k／N 人」預收單，最後一人收剩餘；全桌結清即自動清桌）。所有品項都須已「送出點餐」（否則 409）。每個 `guest` 只留最新一筆（再送＝覆蓋），每桌最多 20 筆。存在 `table_sessions.pay_requests`；POS 桌況（`GET /api/admin/orders` 的 `sessions[].pay_requests`，`split` 另回 `people`、`each`）會列出來，櫃檯一點就把那幾項勾好收款；品項結掉後自動從需求裡剔除、空了整筆消失。回更新後的場，多 `pay_request: { scope, lines, people?, at } | null`（只回自己那筆）。每分鐘 20 次限流。

### DELETE /api/orders/:id/pay-request
客人取消自己的結帳需求。body `{ guest }`。回更新後的場。

### POST /api/orders/:id/pay
TapPay Pay by Prime 結帳。body：`{ prime, lines?[], name, phone?, email? }`。`lines` 空＝付全桌未付品項，指定＝只付那些（例如只付自己的）。伺服器重算金額；成功後建立出餐單並鎖定品項，回 `{ ok, order_id, amount, session }`。TapPay 拒絕回 402。每分鐘 10 次限流。

### POST /api/orders/:id/push
付款後訂閱取餐推播（不登入）。body：`{ order_id, subscription }`（Push API `PushSubscription.toJSON()`）。每張出餐單最多 5 個裝置。

### GET /api/partners
官網顯示中的合作夥伴，回 `{ partners: [{ id, name, slug, logo_url, url, description }] }`（不含所屬信箱），依排序與名稱。快取 60 秒。

### GET /api/events
可用 `?lang=zh|en|ja` 取得名稱、說明與地點的對應語系；未填翻譯沿用中文。公開列表包含預告與報名中。
公開活動列表。未登入只回 `visibility=public`；有效會員帶 Bearer token 時另回 `visibility=members`，皆限「預告／報名中」並包含已成立報名數。

### GET /api/events/calendar.ics
整站公開活動的訂閱日曆（`text/calendar`，多個 `VEVENT`，`X-WR-CALNAME`），供 Google／Apple 行事曆「以 URL 訂閱」。只含 `visibility=public`、非私人時段（`registration_mode<>'closed'`）的預告／報名中活動；沒有開始時間的活動略過。支援 `?lang=zh|en|ja`。快取 5 分鐘。

### GET /api/events/:slug
支援同樣的 `?lang=zh|en|ja`；回傳包含 `translations`。
活動詳情。公開、私人與會員限定活動皆可由直接連結讀取；私人活動不列入清單，會員限定活動只列入有效會員的清單。帶有效 Bearer token 時一併回自己的報名、付款與簽到狀態，以及只屬於目前帳號的 `viewer: {name,email}`，供報名表預填。公開活動的有效報名另回 `referral_token`；帶有效 `ref` 查詢參數時回 `referred_by`，前台可顯示邀請人。私人與會員限定活動不啟用個人轉介追蹤。

### GET /api/venue/schedule
未來 90 天已排定的場地時段與公開活動，回 `{ bookings: [{ venue, kind, starts_at, ends_at }], events: [{ title, slug, location, starts_at, ends_at, venues }] }`。`venues` 為該活動佔用的空間代碼（`1F`／`2F`／`3F`／`4F`）：由場地申請轉成的活動用申請的空間，其餘由 `location` 文字推斷，寫不出樓層視為全棟。`bookings` 只含審核通過的申請時段，不含申請人資料；供申請表與行事曆顯示「已排定」。快取 5 分鐘。

### GET /api/venue/notices
館內公告（KK 12/19，App 首頁「今日館內公告」）：今天（03:00 換日）起 7 天內、尚未結束的包場與活動。query `lang=zh|en|ja`。回 `{ notices: [{ id, venue, date, start, end, ends_at, level, text, url, today }] }`；`venue`＝`CAFE`／`BAR`／`STAY`（二、三樓都算等等空間），`level`＝`closed`（在咖啡／三點水包場、等等全站包場：整個品牌不開放）或 `partial`（部分區域）。私人包場只寫「包場」，不露活動名稱與主辦；公開活動附 `/e/<slug>`。來源同 `GET /api/admin/reservations` 的 `buyouts[]`（未付款私人包場、婉拒、草稿不列）。快取 60 秒。

### GET /api/me/venue-notices
試行期間由伺服器 VENUE_NOTICE_TEST_USER_IDS 指定測試會員 ID（逗號分隔）。預設無人，僅白名單可開啟，並須主動同意。一般會員收到 eligible=false。關閉偏好不受限制。此限制不影響公開館內公告。

登入會員的館內公告推播設定，回 `{ enabled, push_subscribed, vapid_public_key }`。沒有設定紀錄時 `enabled` 為 false：只推給在 App 明確開啟的會員；官網活動頁的推播訂閱只同意收自己報名的活動通知，不會收到館內公告。

### POST /api/me/venue-notices
開關館內公告推播，body `{ enabled: boolean, lang? }`；`lang` 決定推播語言。訂閱本身走 `POST /api/me/push-subscriptions`。排程 `venue-notice-push`（每 10 分鐘）：台北 08:00–22:00 推「今天」的公告、20:00–22:00 另預告「明天」；每則公告每階段只推一次（表 `venue_notice_pushes`），當天新增的包場在下一輪補推；22:00–08:00 不推。

### GET /api/stay/availability
等等空間包場查空檔（staysquare.emoji.tw/venue 用，公開、不快取）。query：`date=YYYY-MM-DD`（台灣日期，涵蓋當天 08:00 至隔天 08:00）、`days`（1–14，預設 1；行事曆一次取 7 天）。可帶 Bearer token（選填）。回 `{ date, days, business_day, business_days: {YYYY-MM-DD: boolean}, busy: [{ starts_at, ends_at, parts, zone, state, mine?, label?, who?, id? }] }`。`state`：`confirmed`（已通過）、`paid`（已付款待審）、`held`（剛送出待付款，保留 30 分鐘）、`event`（管理員建立的 3F 活動）。行事曆隱私（KK 11/29）：公開只給時段與狀態；登入者自己的申請另回 `mine:true`＋`label`（活動名稱）；管理員另回 `label`、`who`（團體或聯絡人）與申請 `id`：`parts` 為佔用的實體區塊（`A`–`E`，`P`＝電話亭；組合區展開，如 `AB`→`["A","B"]`、`ALL`→全部）。佔用來源：分區申請中已通過、已付款、免費待審，或 30 分鐘內剛送出待付款者；以及管理員直接建立、地點在 3F 的未取消活動（視為整層）。`business_day`＝台灣上班日，前台據此在平日 09:00–18:00 停用三區以上與整體空間。不含申請人資料。日期格式錯誤回 400。

### GET /api/brand-catalog
會員卡與品牌官網共用的公開資訊。`lang` 支援 `zh`、`en`、`ja`，預設 `zh`。回 `{ cafe, bar, stay }`，含官網連結、名稱、地址與營業／入場說明。餐飲品牌另含營業起訖、最後點餐及消費規則。`stay.areas` 和 `stay.groups` 使用等等空間首頁的區域介紹及可購方案，每個方案含 `id`、`label`、`action`、`price` 和選填的 `until`（申購截止時間，不含該時刻）。約書旅公開入口與官網同樣指向等等空間，既有貴賓室票券仍在 `GET /api/me/lounge` 查詢。不需登入，不快取。

### GET /api/brand-menu
會員卡唯讀菜單和官網共用同一份公開資料及渲染函式。`venue` 必填，限 `CAFE` 或 `BAR`。`lang` 同上。回 `{ html }`，只含該品牌已公開的菜單片段。來源暫時不可用時回 503。不需登入，不快取。

### GET /api/stay/assigned
等等空間二樓專屬區公開報價，不快取。指定 `plan` 為 `assigned_2h`、`assigned_4h`、`assigned_6h`（預設）、`assigned_8h`、`assigned_10h`、`assigned_12h`、`assigned_16h`、`assigned_20h`、`assigned_24h` 或 `assigned_month`。單次票全天皆可首次入場，以 ISO 時間 `entry_at` 指定入場時間，未指定時以現在起算。時間無效或早於現在超過 15 分鐘時回 400。月票一律以現在起算。`lang` 可選 zh、en、ja。

回傳 `{ plan, seats, taken, left, starts_at, ends_at, price, peak, mattress_twd, allowed, reason, next_open, next_price, next_peak }`。單次票另帶 `all=1` 時，`options` 一併回傳全部九種時數的報價。

二樓單次票以預計離場時間 `ends_at` 判斷，跨日也適用。台北時間每日 06:00–12:00、18:00–22:00 可結束租借（含起點、不含終點）。清潔時間仍為 10:00–12:00、20:00–22:00。租借可在清潔開始前兩小時內或清潔期間結束，早上 06:00–08:00 離場另列為例外。座位須確認清潔完成後才能重售。

`CLEANING_LIMIT` 表示預計離場時間不符合上述規則，`taken` 為 null。`next_open` 是該票種下次符合規則的**入場**時間，`next_price` 和 `next_peak` 是該時段的票價與尖峰標記。其餘情況這三個欄位為 null。`SOLD_OUT` 表示此票種名額用盡。官網、會員 App、POS 和自助機共用 10 席，24 小時票同時最多 2 席。`left` 是該票種可購數，實際席位以結帳為準。每週五、週六各自 18:00 至隔日 06:00 前入場適用尖峰價，跨時段不變價。

### POST /api/me/entitlements/:id/transfer
會員把自己名下的二樓專屬區轉讓給另一位會員（KK 12/26：二樓專屬區全額付款、可轉讓、不可退費）。body：`{ to }`（受讓人的會員 Email 或台灣手機；對方須已有帳號）。只限 `assigned_*`；已過期、已入場使用（有 `access_scans`、POS 入場單已 `in_at`，或單次票已啟用）回 409；找不到受讓人回 404；不能轉給自己。成功時改 `entitlements.user_id`，記 `transferred_from`／`transferred_at`，線上已付、尚未入場的 POS 入場單一併改到受讓人名下（發票仍屬原購買人），寄信給雙方並通知店內 LINE。回 `{ ok: true, to }`。

### Stripe 帳號
所有結帳、活動付款、退款與 webhook 都必須使用 Stripe「Emoji 言文字」帳號 `acct_1Ts2y95NXMKDsl40`。

### POST /api/access/verify
驗證會員卡 QR token 是否有效（KK 11/17 起進出一律用會員卡，不再有獨立進出 QR）。body：`{ token }`。回 `{ ok, claims }`。

### POST /api/stripe/webhook
Stripe 活動與會籍付款 webhook。只接受 `STRIPE_WEBHOOK_SECRET` 驗證成功的原始 request body；處理 `checkout.session.completed`、`checkout.session.async_payment_succeeded` 與 `checkout.session.expired`。活動與會籍皆驗證訂單、帳號、session、TWD 幣別及金額快照；重送不會重複核銷。

## 登入

### GET /auth/google
導向 Google OAuth。query：`redirect`（須為白名單來源；未帶時導回會員 App `https://app.emoji.tw/`）。

### GET /auth/google/callback
Google 授權回呼，簽發會員 token 並導回。

## 主要讀取端點

### GET /api/state
**agent 讀取後台資料的主要入口。** 需認證。管理員身分回傳全部：

```
{ role: 'admin', super, me, bond: { target_amount, raised },
  users[], commitments[], entitlements[], events[], content{}, updates[], payment_methods[] }
```

`payment_methods[]`（管理員皆可見，POS 結帳與系統設定管理共用）：`[{ code, label, group?, active, builtin }]`（`/api/state` 回全部組；POS 的 `GET /api/admin/orders` 只回該品牌所屬組的自訂帳戶，結帳與日結也只認該組），現金／刷卡／LINE Pay／轉帳為 `builtin:true` 固定在前（恆 `active:true`），之後接自訂收款帳戶（`builtin:false`，見 `POST/PATCH /api/admin/payment-methods`）。結帳付款方式選項只取 `active:true` 的；停用的自訂帳戶仍會列出（`active:false`）供系統設定頁重新啟用。

`users[]` 每筆含 `access_active`、`access_summary`。
會員身分則只回自己的資料（`me`、`commitments`、`access`、報名中活動、`updates`）；query `lang=en|ja` 時活動標題／說明回對應語系（會員 App 用）。
綁定會員的管理員另有本人 `access`。

## 後台管理（需管理員或 agent 金鑰）

### GET /api/admin/event-applications
讀取場地申請（含 `kind` 社群／企業與 `venue` 二樓／三樓）及聯絡資料，回 `{ applications }`。僅管理員可讀，不會加入公開活動清單。
每筆另含 `updates`：依時間排序的進度紀錄 `[{ id, kind, message, actor, created_at, mail_state, mail_sent_at, mail_attempts, mail_error }]`。`kind` 為 `submitted`（送出）／`approved`／`rejected`／`update`（其他進度）；`mail_state` 為 `queued`（待寄）／`retry`（寄失敗、排程重試）／`sent`／`failed`（重試 10 次仍失敗）。

### POST /api/admin/event-applications/:id/zone
更正包場區域（總公司管理員；品牌子帳號 403）。body `{ zone }`（`venue-fees` 的 `HIRE_ZONES`：A–E、AB、ABC、ABCD、ALL＝等等空間，LOUNGE＝約書旅交誼廳，CAFE、BAR）。只限 `visibility='private'`；同步改 `venue` 與活動 `location`，不重算／補收場地費、不寄信。回 `{ ok, application, location }`。

### POST /api/admin/event-applications/:id/review
審核待審申請。body：`{ status: "approved" | "rejected", review_note, expected_status: "pending", publish_public? }`，回 `{ ok, application, event? }`。回覆必填、最多 2000 字，申請人可見。活動在送件時已建立；審核只更新該活動的 `review_status`，通過時依 `visibility`、`registration_mode` 同一交易把它由草稿翻成對外狀態：公開 `native` 為 `報名中`、`external` 為外部連結預告、私人 `closed` 僅顯示占用時段且 API 禁止報名。舊申請未填 `visibility` 時才使用 `publish_public`：true 公開為預告，false 維持草稿由主辦人自行發布。未通過一律維持草稿不公開。回應的 `event` 只在本次有公開時回傳。私人活動場地費未付（`deposit_twd>0` 且無 `deposit_paid_at`）不可通過，回 409。公開外部售票通過時同一交易把 `deposit_twd` 設為 150×預估人數，通知信附付款說明。一樓私人包場通過前，同一交易檢查包場時段內（用餐 2 小時重疊）有無成立的訂位（new／confirmed／arrived），有就回 409 `{ error, conflicts:[訂位] }`，須先聯絡客人改期或取消；通過時回應含 `reservations_blocked: true` 並寄信給 `NOTIFY_EMAIL` 請店長排班。包場時段的訂位封鎖不寫入「不可訂位設定」，而是由訂位 API 即時依占用判斷（`lib/resv-occupancy.js`），活動取消或改時間自動重開。不存在回 404；已審核或其他管理員先完成時回 409，不覆蓋既有結果。保存審核者與時間。審核通過仍不代表場地已保留或完成收費；檔期、費用與合作條件仍須書面確認。
審核結果通知與狀態變更在同一交易寫入進度紀錄，之後立即寄給申請人；寄失敗自動退避重試，回應的 `application.updates` 可看寄送狀態。

### POST /api/admin/event-applications/:id/updates
對申請人寄送其他進度更新（補件、檔期／費用確認、場地安排等），任何審核狀態皆可。body：`{ message }`（必填、2000 字以內），回 `{ ok, update, application }`（201）。內容會記入該申請的 `updates`，申請人登入後可見並收到 Email；不存在回 404。

### POST /api/admin/event-applications/:id/updates/:updateId/resend
重寄某一筆進度通知（`mail_state` 為 `sent`、`failed` 或 `retry` 時）。回 `{ ok, update }`；找不到或正在寄送中回 404。重寄使用新的冪等金鑰，不會被寄信服務去重；只限管理員明確操作，寄送結果不明時請先確認供應商紀錄，避免收件人收到重複信件。

申請者通知採交易式佇列、原子領取與 5 分鐘租約；過期工作者不得覆寫較新的領取或重寄結果。未設定寄信服務時保留佇列，失敗退避重試，最多呼叫供應商 10 次（工作者中斷也計入次數），超過後標為 `failed` 待人工確認。`mail_error` 僅保存 HTTP 狀態或通用錯誤，不保存供應商回應本文；申請者回應不含管理員身分與錯誤細節。`sent` 僅代表供應商接受，**不保證送達收件匣**；冪等去重受供應商保留期限限制，長時間中斷或明確重寄無法保證 exactly-once。既有進度訊息建立端點沒有請求冪等鍵，管理員送出結果不明時請先重新載入紀錄，不要直接再次送出。

### GET /api/admin/system-settings
僅超級管理員可讀。回傳可由後台管理的付款、電子發票／LINE Pay 對帳、寄信、登入／會議、訊息、電子票券、社群／AI、儲存與活動設定。機敏值只回「已設定／未設定」及來源，不回明文；每項另有 `live`（true＝儲存後免重啟）。另列出只能在部署環境管理的根設定。

### POST /api/admin/system-settings
僅超級管理員可寫。body：`{ key, value }` 儲存加密覆寫，或 `{ key, clear: true }` 清除覆寫並改回部署環境值。只接受白名單鍵值，機敏內容不寫入操作紀錄。回 `{ ok, restart_required }`：ezPay 電子發票（`EZPAY_INVOICE_*`）與 LINE Pay 對帳（`LINEPAY_*`）為即時設定，儲存後本服務立刻套用、另一個服務（官網／POS 與後台各一）一分鐘內重載，`restart_required:false`；其餘設定於服務重新啟動後套用。ezPay HashKey 必須 32 碼、HashIV 必須 16 碼，存檔時即驗證。

### GET /api/admin/logs
後台操作紀錄，`?limit=`（預設 200、最多 500），回 `{ logs: [{ id, actor, method, path, summary, status, created_at }] }`。所有 `/api/admin/*` 的成功寫入（POST／DELETE）由中介層自動記錄，`summary` 為請求欄位摘要（略過含 token／secret／password／key 的欄位）。

### GET /api/admin/pos-logs
POS「紀錄」分頁：現場操作紀錄，`?day=YYYY-MM-DD`（營業日，凌晨 3 點為界，預設今天）、`?venue=`、`?q=`（搜尋人員／動作／內容）、`?limit=`（預設 500、最多 1000），回 `{ day, logs: [{ id, created_at, venue, actor, operator_id, operator_name, action, detail }] }`。涵蓋開桌、加點、送單、結帳、作廢、更正付款、補開發票、開錢櫃、估清、暫停點餐、開關帳、訂位、手動會籍／給點、打卡、排班與 POS 登入，由 `/api/admin/*` 寫入中介層自動寫入 `pos_logs`；`detail` 略過 PIN／token／secret 等敏感欄位。現場人員只看自己品牌。**限店長**：每次請求須帶 header `X-Manager-Pin: <4 位數識別碼>`，該員工須在職且職稱含「店長」（不限店別），否則回 403 `{ error, need_manager_pin: true }`（ADMIN_API_KEY 免帶）；每 IP 每分鐘 30 次。

### POST /api/admin/updates
新增或更新最新消息。body：`{ id?, title, content, type, date }`。
`type` 限：`月報`｜`季報`｜`重大事項`｜`活動通知`｜`財務摘要`（不合法則存為 `重大事項`）。
帶 `id` 為更新，找不到回 404。回 `{ ok, id }`。

### DELETE /api/admin/updates/:id
刪除最新消息。

### POST /api/admin/events
新增或更新活動。body：`{ id?, slug?, title, description, location, starts_at, ends_at, capacity, price_twd, visibility, status, translations?, registration_url? }`。
`registration_url`（僅平台管理員、更新時有效）：不含帳密的 HTTP(S) 網址＝改外部報名；空字串＝改回站內報名；私人 `closed` 活動不受影響；格式錯誤回 400。
`visibility` 限 `public`｜`private`｜`members`；`status` 限 `草稿`｜`預告`｜`報名中`｜`已結束`；票價與名額為 0 以上整數。帶 `id` 為更新；若活動名稱、開始／結束時間或地點有變更，只為目前 `registered` 的來賓排入三語 Email 與瀏覽器推播，Email 附更新後 ICS。回應另含 `notice`、`critical_changes`、`notification_recipients` 與 `notification_deliveries`，未設定任何通知服務時明示尚未寄出。

網址代稱變更時保存舊網址；舊活動頁、行事曆與嵌入網址都會以 302 導向新網址並保留語言及 query。若舊代稱日後被其他活動正式使用，當前活動網址優先。

`translations` 為 `zh/en/ja` 物件；一般欄位為 `title/description/location`，專屬頁純文字欄位見 `public/event-fields.js`。每欄最多 10000 字，不接受 HTML 執行；未傳 translations 的舊 API 更新會保留既有翻譯。中文基本欄位以頂層值為準。預告可公開但不能報名；百鬼夜行首次 migration 以預告建立，後續啟動不覆寫後台編輯。

### DELETE /api/admin/events/:id
百鬼夜行專屬活動禁止刪除，請改為草稿或已結束。其他活動可刪除沒有任何報名紀錄的活動。已有報名時回 409，應改為「已結束」以保留付款與簽到稽核。

### GET /api/admin/events/:id/regs
該場活動的報名名單，含聯絡、票券狀態、應付／已付、付款與簽到時間。回 `{ regs }`。

### GET /api/admin/events/:id/check-in
本活動負責人、共同管理者、平台管理員或已授權的簽到人員讀取現場工作台。回活動名稱與狀態、預設掃描模式、鎖定狀態、可接受票種及來賓資料；簽到人員不能以此端點下載 CSV、編輯活動、傳送通知或變更報名狀態。受限票種在每位來賓的 `can_checkin` 明示，實際寫入仍由後端再次驗證。

### GET /api/admin/events/:id/check-in/lookup

活動負責人、共同管理者、平台管理員或已授權的簽到人員以 query `token=<QR 票券內容>` 唯讀查驗一張票，回傳來賓、票種、報名狀態與簽到時間，不會完成簽到。簽章、活動、票券版本、加購狀態及簽到人員票種範圍均由後端驗證；無效票回 400，舊票或未成立票回 409。活動管理名單另可匯出逐票驗票 CSV，每列含同一種 token，供外部驗票系統與預印識別證使用。

### GET /api/admin/events/:id/integration

活動管理者讀取 API 整合啟用狀態、金鑰前綴與可用端點，不回傳完整金鑰。

### GET /api/admin/partners
管理員列出全部合作夥伴（含 `emails` 所屬信箱、`visible`、`sort`、`event_count` 已標註活動數），另回徽章等級門檻 `levels`。

### POST /api/admin/partners
管理員新增或更新合作夥伴（帶 `id` 即更新）。body：`name`（必填，≤80 字）、`url`、`logo_url`（`/uploads/…` 或 https）、`emails`（陣列或換行分隔字串；完整 Email 或 `@網域`，最多 200 筆）、`description`（≤300 字）、`visible`、`sort`。

### DELETE /api/admin/partners/:id
管理員刪除合作夥伴；已標註的活動自動取消標註（`events.partner_id` 設為 NULL），參加者該夥伴的徽章隨之消失。

### POST /api/admin/events/:id/partner
標註／取消標註活動所屬合作夥伴，body `{ partner_id }`（空值＝取消）。平台管理員可選任何夥伴；活動主辦人只能選自己或活動負責人信箱符合夥伴 `emails` 的夥伴，否則 403。`/api/organizer/state` 回 `partners` 為目前帳號可選的夥伴；活動資料含 `partner_id` 與 `partner: {id,name,slug,logo_url,url}`。

### GET /api/me/badges
會員的合作夥伴徽章：每參加一場夥伴活動（報名有效，且已簽到或活動已結束）累積一次。回 `{ badges: [{ partner_id, partner_name, logo_url, count, level, name:{zh,en,ja}, next_level, to_next }], levels }`。`GET /api/state`（會員）同時回 `badges`。

### POST /api/admin/events/:id/integration/key

建立或更換本活動金鑰。完整 `evk_…` 金鑰只在這次回應出現；資料庫只保存 SHA-256。更換後舊金鑰立即失效。

### DELETE /api/admin/events/:id/integration/key

立即停用本活動金鑰。

### GET /api/admin/events/:id/webhooks

活動管理者讀取最多 10 個 Webhook 端點與最近 50 筆投遞結果。簽章密鑰不會回傳。

### POST /api/admin/events/:id/webhooks

新增活動 Webhook。body：`{ url, events }`；正式環境只接受 HTTPS 公開網址，事件可選 `event.created`、`event.updated`、`event.canceled`、`guest.registered`、`guest.updated`、`guest.refunded`。回應只會顯示一次 `whsec_...` 簽章密鑰。

### PATCH /api/admin/events/:id/webhooks/:webhookId

更新 Webhook URL、事件或 `active`／`paused` 狀態。接收端回覆 HTTP 410 時也會自動暫停。

### DELETE /api/admin/events/:id/webhooks/:webhookId

刪除活動 Webhook 與其投遞紀錄。

### POST /api/admin/events/:id/webhooks/:webhookId/test

排入一筆 `webhook.test` 測試投遞。每次請求帶 `Webhook-Id`、`Webhook-Timestamp` 及 `Webhook-Signature: t=時間戳,v1=HMAC-SHA256`；接收端應驗證 `時間戳.JSON原文` 並在 5 秒內回覆 2xx。非 2xx 會在 1、2、4 分鐘後重試，最多四次投遞。

### GET /api/integrations/events/:id

以 `Authorization: Bearer evk_…` 讀取金鑰所屬活動的內容、設定、有效報名與簽到人數。

### GET /api/integrations/events/:id/check-in

以活動金鑰讀取本活動驗票名單；回應與活動簽到工作台相同，但不提供管理頁連結。

### GET /api/integrations/events/:id/check-in/lookup

以 query `token=<QR 票券內容>` 查票，不變更簽到狀態。活動、票券版本、報名與加購狀態仍由後端核對。

### POST /api/integrations/events/:id/check-in

以活動金鑰及 body `{ token }` 或 `{ registration_id, attendee_id? }` 完成簽到，沿用既有冪等與票券驗證。

### DELETE /api/integrations/events/:id/check-in/:registrationId

以活動金鑰撤銷簽到；可用 query `attendee_id` 只撤銷團體報名中的一張票。金鑰只能操作其所屬活動。

### POST /api/admin/events/:id/check-in
掃描或人工簽到。body 擇一：`{ token }`（活動票 QR 內容）或 `{ registration_id, attendee_id? }`。只接受已成立且未退款的票券；重掃回 `duplicate: true`。簽到人員若被限制票種，其他票種回 403。

### DELETE /api/admin/events/:id/check-in/:registrationId
取消一筆活動簽到，保留報名與付款紀錄。

### POST /api/admin/events/:id/regs/:registrationId/refund
對已成立的付費票執行 Stripe 全額退款並立即使票券失效。以 registration id 作 Stripe idempotency key，重送不會重複退款。

### GET /api/admin/orders/live
POS／KDS 即時同步（Server-Sent Events，需後台登入，`Authorization: Bearer`；品牌子帳號可用）。任何一桌 `table_sessions`／`table_orders` 異動（客人掃碼加點、送單、出餐、收款、作廢、清桌）即推 `event: changed`、`data: {"id":"<session id>"}`，只帶場次 id，前端收到後重拉 `GET /api/admin/orders`。每 25 秒送註解行當心跳；Cloud Run 逾時斷線後前端自動重連（2 秒起、指數退避到 30 秒）。EventSource 無法帶 Authorization，前端用 `fetch` 讀串流（`public/pos-live.js`）；連線正常時原輪詢放慢為 60 秒，斷線退回 10／15 秒。

### GET /api/admin/orders
出餐看板＋桌況：`{ orders[], tickets[], sessions[], reservations{}, pause, active_venue, payment_methods[] }`。`reservations` 為今天營業日（三點水到翌日 03:00，凌晨時段算前一營業日）已排桌號、狀態 `new`／`confirmed` 的訂位，依桌號分組：`{ "A3": [{ id, time:'19:00', name, party_size, status }] }`，只給桌況格標「預約」提示用，不會自動開桌；品牌子帳號只看自己時段的。`payment_methods` 格式同 `GET /api/state`（見「收款帳戶」），POS 畫面每 15 秒輪詢這支 API 順便帶回，後台新增／改名／停用自訂收款帳戶後，已開著的 POS 不用重新整理頁面即可在下一次輪詢看到。`tickets` 為桌邊送單（客人按「送出點餐」、尚未結帳也還沒出餐）：`{ id, ticket, session_id, table_no, status:'placed', placed_at, items[], amount, stations }`，形狀比照出餐單，從桌的 `items` 現算、不另存表。`orders` 預設只回 `paid`／`ready`；`?all=1` 回最近一天全部（含 `void`）；每張單附 `stations: { bar[], kitchen[] }`（飲品酒水／餐點分站）。`sessions` 為使用中的桌：`{ id, table, unpaid, unpaid_amount, lines[](未結帳品項明細，不含 guest), mixed(含其他品牌品項), other_lines[], state: open|preparing|ready|idle, updated_at, pay_requests[] }`。`other_lines` 為混桌裡別的品牌未結帳的品項 `{ line, zh, qty, venue, placed_at, served_at }`（不含價格），POS 只以灰色唯讀顯示，不列入本店小計；後端照舊拒絕品牌子帳號修改／作廢／結帳對方品項（403）。`occupied[]` 為共用座位中別的品牌開著的內用桌 `{ table, venue, since }`（不含外帶與未指定桌號；不限品牌的管理員回空陣列），品牌 POS 桌位圖標「<品牌>使用中」，不能開桌、帶位或換桌過去。`pay_requests` 為客人手機送出的結帳需求 `{ id, name, scope: all|mine, lines[], count, amount, at }`（只含本店別可見且仍未付的品項；見 `POST /api/orders/:id/pay-request`）。`pause` 為各店別暫停點餐設定。`?venue=` 只看單一店別；品牌子帳號只回自己品牌的單與品項。`pickups_other` 為**其他店別**還沒送單的會員 App 預約取餐摘要 `[{ table, pickup_at, venue, venue_label, qty }]`（依取餐時間排序；不含品項、會員、備註，不能操作），只在有指定店別（`?venue=` 或品牌子帳號）時回，不指定店別回 `[]`；POS 外帶欄顯示「其他店的預約取餐 N 張」提醒現場轉告。本店看得到的預約單仍在 `sessions`，桌況的店別隔離不變。 空間情境的 `sessions[].space` 另帶 `paid_at`（方案款最近一次付款時間，入場單印「付款時間」用；沒有付款為 null）；入場相關路由回的 `space_started` 也帶 `paid_at`（線上已付另帶 `online:true`，會員 0 元入場帶 `member_entry:true`）。

### POST /api/admin/orders/:id/status
body `{ status: 'ready' | 'done' }`。`ready`＝出餐並推播給客人「請至櫃檯取餐」（回 `notified` 裝置數）；`done`＝已取餐。狀態不符回 409；已作廢的單回 409。

### GET /api/admin/orders/company-lookup/:ubn

POS 結帳輸入統編時查抬頭。`:ubn` 為 8 碼數字（否則 400）。後端查經濟部商工公開資料（公司登記，再查商業登記），回 `{ found:true, name, status }`；查無回 `{ found:false }`，上游逾時或異常回 `{ found:false, error:true }`。查不到不影響開立：前端只顯示提示，`invoice.buyer_name` 有值才帶入 ezPay。結果快取 6 小時。

### POST /api/admin/pos/drawer-events
記錄「要求開錢櫃」並取得一次性發送資格；需要登入、管理員權限及可用資料庫。body：

```json
{ "event_key": "checkout:to_example", "kind": "checkout", "order_id": "to_example", "reason": "現金結帳", "operator_id": "st_example" }
```

- `kind` 為 `checkout | refund | manual | register`；`event_key` 必填、最長 200 字元；`reason` 必填（最多保存 200 字元）。有帶 `operator_id` 時須為在職且目前帳號看得到的操作人員；`manual` 必須選擇有效操作人員。
- `checkout`：`order_id` 必填，事件代碼固定 `checkout:<order_id>`，不得帶 `line`。訂單須屬於目前帳號可操作的品牌、未作廢、金額大於 0，而且 `payer.method === 'cash'` 或資料庫已存的 `payer.payments[]` 有正數現金分攤（`{method:'cash',amount}`）。現金金額一律以資料庫已存的 `payer` 判定（整單現金＝全額，混合付款＝現金那幾筆），不會從用戶端傳入的付款資料推定有現金。
- `refund`：整單固定 `refund:<order_id>`，訂單須已作廢；單項固定 `refund:<order_id>:<line>` 並帶 `line`，該行須已取消。原收款方式須為現金，且作廢交易內已保存該事件的正數現金退還意圖；僅作帳務調整的取消不能事後補送此端點來開櫃。用戶端 `cash_refund` 不作為驗證依據。
- `manual`：事件代碼用 `manual:<uuid>`（前綴後允許 8–128 個英數字、`_`、`-`），每次明確的手動操作產生新代碼；不可帶訂單或品項。
- `register`：POS 開帳成功後自動開錢櫃放零用金。帶 `register_id`（`rg_` 帳本 id），事件代碼固定 `register:<register_id>`，不可帶訂單或品項；帳本須存在、屬於目前帳號可見品牌（否則 404）且尚未關帳（否則 409）。一本帳只會領到一次資格。

回 `{ ok:true, claimed:true|false, event_id }`。資料庫 `pos_drawer_events.event_key` 有唯一限制；只有首筆成功寫入回 `claimed:true`，重送回 `claimed:false` 與相同 `event_id`。保存登入身分 `actor`、伺服器時間、原因及操作人員 id／姓名。輸入錯誤回 400、無此訂單或跨品牌回 404、沒有合格現金交易／退還意圖回 409；資料庫失敗不會回成功資格。

**前端只能在 `claimed === true` 後送出一次硬體指令**；任何錯誤或 `claimed:false` 都不能送。稽核只代表請求曾被領取，不表示錢櫃實際開啟，也不表示已交付退款。領取後若硬體失敗，不可換交易代碼重送；檢查錢櫃後改走附原因與人員的手動開櫃。不提供自動重試，以避免重複開櫃。

### POST /api/admin/orders/:id/void
作廢已結帳的出餐單。body `{ reason, refund_cash?:boolean, operator_id? }`（`reason` 必填）。作廢資格只看原訂單所屬品牌帳本是否仍開著（KK 12/19「還沒關帳之前都要可以作廢」）：不分營業日、不分付款方式；原帳本已關帳、找不到帳本、品項品牌不明或多本帳重疊回 409。路由與關帳共用該帳本列鎖。線上刷卡的單會自動全額退款（KK 11/17，`lib/online-refund.js`）：桌邊 TapPay（`tappay.rec_trade_id`）打 TapPay Refund API，櫃檯線上刷卡 QR／App 商店（`payer.method='stripe'`）用 Stripe refunds（idempotencyKey `pos-void-<單號>`）；退款成功才作廢，失敗回 502、單不作廢。之前取消過品項已部分退款時只退剩下的 `amount`。退款紀錄存 `payer.online_refund {provider,ref,refund_id,amount,status,at,by}` 並回在 `online_refund`；已退款但後續（如 ezPay 發票作廢）失敗時先存紀錄、回錯誤，重按作廢不會再退一次。若該單已透過 ezPay 開立電子發票，會先呼叫 ezPay 作廢成功後才把 POS 訂單標成 void（已開立但沒記到號碼時，先用 `invoice_search` 查回號碼再作廢；ezPay 端已是作廢狀態就直接同步）；未設定 ezPay 環境變數或 ezPay 作廢失敗時回 503/502，不會先作廢本地訂單。作廢後該單不計營收，品項退回這桌「未結帳」（可重結或清桌作廢）。這桌已清桌時，body 帶 `reopen: true` 會把同一場重新打開、品項回到未結帳可重結（部分付款單不適用；同桌號已開了新的一桌回 409、整筆不作廢）；不帶則只作廢、品項不回桌。記 `void_reason / voided_by / voided_at`。會員錢包付的部分（`payer.wallet_paid`）同一交易自動退回錢包（扣掉先前取消品項已退的），回 `wallet_refund`；不開錢櫃、不算現金退款。會員點數同一交易沖回：這張單的累點收回、櫃檯兌換的點數退回（含取消品項後重算的 `<單號>#n` 列），回 `yan_refund {earn,redeem}`；App 掃碼兌換的品項（送單時已扣點）在品項不回桌時退點，回到桌上則維持扣點，之後清桌或重結由既有流程處理。客人已把點數用掉時餘額不會變負數，只能收回尚未使用的部分。

預設只作帳務調整，不表示現金已交付。僅 `refund_cash === true` 且這張單有收現金（`payer.method === 'cash'` 全額，或混合付款 `payer.payments[]` 的現金部分；`cash_refund` 不超過實收現金）、剩餘訂單金額大於 0，才在同一筆交易保存 `payer.drawer_refunds[event_key]` 並回正數 `cash_refund`；否則為 0、不回 `event_key`。回 `{ ok:true, reason, method, cash_refund, event_key?, reopened, returned, table_no }`（`reopened`＝這次重新開桌；`returned`＝品項已回到桌上未結帳），事件代碼為 `refund:<order_id>`。請在送出前明確詢問是否退還現金，再透過 drawer-events 取得開櫃資格；此回應不是退款成功的證明。交易先鎖定訂單再檢查與變更（包含 ezPay 作廢），重複／同時作廢回 409，避免重複退款意圖。

### POST /api/admin/orders/:id/refund-done
作廢單登記「已完成退款」（KK 11/17）：系統不會自動退的付款方式（中信刷卡機、LINE Pay、轉帳，或作廢時選「只更正帳務」的現金），現場人員手動退完後登記。body `{ method, amount?, note?, operator_id? }`；`method` ∈ `card`（刷卡機退刷）、`linepay`、`transfer`、`cash`、`stripe`、`tappay`、`other`（`other` 必填 `note`）；`amount` 省略＝整張金額，須 1～單據金額的整數；`note` 最長 80 字。只能登記作廢單（否則 409）；系統已自動退款（`payer.online_refund`）或已登記過回 409。寫入 `payer.manual_refund {method,label,amount,note,at,by,operator}`，不動金額、帳本、錢櫃；回 `{ ok, manual_refund }`。登錯請言文字管理員處理。

### POST /api/admin/orders/:id/member
查單補入會員：結帳時忘了帶會員，事後把會員綁到這張已結帳單並補累點。body `{ member_id?, phone?, token?, name?, operator_id? }`：`member_id`＝POS 從會員列表（`GET /api/admin/yan/members` 搜尋，預設先列這桌登入過的會員）點選的會員；`token`＝會員 App 會員卡 QR；否則用台灣手機，查無會員會自動新增。`GET /api/admin/orders/history` 每張單附 `table_members:[{id,name}]` 供點選，以及 `session_open`（那一桌是否還開著，作廢時決定要不要問「回到桌上」）。依 `amount − 打賞` 補累點（每 NT$100 一點，冪等），寫 `user_id`、`payer.member_id／member_phone／yan_earned／member_added`；不改金額、品項、發票，也不回溯套會員價。限制：已作廢、部分付款（預收）、已有會員回 409；只能補 7 天內的單。依 `venue` 只能改自己品牌的單。作廢這張單時點數照常沖回。回 `{ ok, member:{id,name,phone}, earned, balance, created }`。

### POST /api/admin/orders/:id/pay-method
更正已結帳單的付款方式（現場人員點錯時用）。body `{ method, operator_id? }`；`method` 為內建（`cash`／`ctbc`／`linepay`／`transfer`；歷史 `card`／`taishin` 仍接受）或已啟用的自訂收款帳戶代碼。整張單改成單一付款方式（混合付款會被取代），只動 `payer`，不動金額、品項、發票。現金改其他方式會清掉 `received／change`；改成現金視為實收等於應收。每次更正附加到 `payer.method_changes[]`（`from／to／at／by／operator`，保留最近 10 筆）。限制：只能改當個營業日的單；已作廢、線上刷卡（TapPay）、部分付款（預收）、會員錢包付款（含混合付款含錢包；要改請作廢重收）單回 409，也不能改成 `wallet`；新舊方式相同回 400。回 `{ ok, payer }`。此操作不開錢櫃；日結以更正後的付款方式計算。限原品牌帳本尚未關帳（營業日依開帳日，KK 12/19；付款時沒有任何帳開著的單才以 03:00 同營業日判斷），否則 409。

### POST /api/admin/orders/:id/items/:line/void
取消已結帳單裡的「單一品項」（做不出來／客人退菜），不必作廢整張單。線上刷卡（TapPay／Stripe）的單會自動部分退款這項的扣減金額（含重算的服務費差額），成功才取消，紀錄存 `payer.online_refunds['line-<單號>-<行號>']`，回應多 `online_refund`。body `{ reason, refund_cash?:boolean, operator_id? }`（`reason` 必填）。比照贈送把該行單價歸零（原價留在 `regular_price`）、`cancelled: true`、`cancel_reason`、`cancelled_at`，並從整張單 `amount` 扣掉這項小計，回 `{ ok, reason, refund, amount, method, cash_refund, wallet_refund?, yan_adjust?, event_key? }`；`refund` 不超過此次訂單實際扣減金額。會員點數（KK 1/2）：累點依剩餘實收（扣打賞）重算，原累點沖回、以 `<單號>#n` 重新累點（效期沿用原累點），`yan_adjust.earn` 為淨變動；被取消的品項若是 App 掃碼兌換就退回該品項點數，若是櫃檯兌換就退回其點數並重扣其餘仍兌換品項的點數，`yan_adjust.redeem` 為退回點數。沒會員或沒累點的單不動。限制：只能取消當個營業日的單；線上刷卡（TapPay）或已開立 ezPay 電子發票的單無法只動一項（金額對不起來），須整張作廢；這張單只剩最後一項未取消時也不行，請改用「作廢整張單」。取消後的品項仍留在單上（出餐看板顯示劃線＋取消原因），日結熱銷統計與 CSV 不再計入，但仍留下稽核紀錄。會員錢包付的單：錢包優先退該品項應退額，其餘依原付款來源分攤（總退款不超過品項應退額、各來源不超過實付），記 `payer.payment_refunds` 各來源累計淨額供日結對帳；現金部分必須勾 `refund_cash:true` 才能取消，否則 400、整筆不變。錢包的退款記 `payer.wallet_refunds['line:<行號>']`，回 `wallet_refund`。限原品牌帳本尚未關帳（營業日依開帳日，KK 12/19；付款時沒有任何帳開著的單才以 03:00 同營業日判斷），否則 409。

現金退還 opt-in 規則與整單作廢相同；`cash_refund` 為此次實際扣減金額（不超過剩餘訂單金額，混合付款時也不超過實收現金），只有明確 `refund_cash:true`、這張單有收現金且金額大於 0 才回 `event_key: refund:<order_id>:<line>` 並在同一交易保存退還意圖。預設 `cash_refund:0`，純帳務調整不開櫃。整單與單項取消均使用訂單列鎖，避免同時取消覆蓋金額；已取消的品項重送回 409。

### GET /api/admin/yan/members
POS `/pos/members` 會員名單（`auth`＋`adminOnly`，餐飲品牌子帳號可用）。query `{ q?, limit?:25, offset?:0 }`；姓名／手機子字串搜尋，q 最長 80 字，limit 1–50、offset 0–100000 整數，非法回 400。回 `{ members:[{id,name,phone}], next_offset:number|null }`，新會員優先；只讀既有帳號、不建立會員、不回 email／登入資訊，`Cache-Control:no-store`。

### GET /api/admin/yan/members/:id
同上權限。query `{ limit?:25, offset?:0 }` 分頁點數紀錄，限制同名單。不存在回 404。回 `{ member:{id,name,phone}, active:boolean, balance:number, ledger:[{id,kind,delta,brand,reason,operator_id,operator_name,created_at,expires_at}], next_offset:number|null }`。餘額依完整 `yan_ledger` 計算（含到期與作廢）；紀錄依時間新到舊，保留給點原因／伺服器解析的經手人／時間，不回內部 `actor`。不建立帳號。

POS「會員」瀏覽身分與「結帳」本次帳單身分獨立：選會員不套入帳單；給點／空間兌換每次掃同一位會員的卡、確認、輸入經手人識別碼。結帳保留手機累點、掃卡套價／兌換餐飲，切桌、換店或桌次結束清除綁定；舊查詢結果不帶到別桌。

### POST /api/admin/yan/members/:id/tag
設定會員身分標籤（KK 11/19），`auth`＋`adminOnly`＋店長識別碼（`X-Manager-Pin`，超管／ADMIN_API_KEY 免），每分鐘 30 次。body `{ tag }`：`staff`（員工 8 折）｜`shareholder`（股東 7 折）｜`partner`（特約商家 9 折）｜`''`（清除＝一般會員）；其他值 400，找不到會員 404。存 `users.member_tag`，改前改後記進 POS 操作紀錄。回 `{ ok, tag:{key,label,percent}|null }`。標籤與折數定義在 `lib/member-tags.js`。會員名單與明細回 `tag`，明細另回可選 `tags`。

結帳套用：`POST /api/admin/yan/lookup` 只在已驗證身分（`token`／`member_id`）時回 `tag`；POS 帶入後自動送 `discount:{tag}`，`/sessions/:id/checkout` 依該會員目前標籤換成整單折扣（`percent`、原因「<標籤>身分」、`payer.discount.tag`），前端數值不採用；沒驗證身分或沒標籤 400、標籤已變 409。身分折扣不疊會籍價（`member:false`）。

### POST /api/admin/yan/lookup
POS 查／建會員。body `{ phone }`（台灣手機）、`{ token }`（會員卡 QR），或 `{ member_id, session_id }`（桌邊點餐已登入的會員；只認該場開著且 `members` 含此人，否則 404，視同已驗證身分）。另回 `carrier`：已驗證身分（`token`／`member_id`）時為該會員上一次結帳用的載具 `{ mode:'mobile'|'citizen', carrier_num }`，沒有或只報手機為 `null`；POS 在發票仍是預設紙本時自動帶入。回 `{ ok, member:{id,name,phone}, balance }`；以 `token` 驗證時另回 `member_ticket`（POS 會員驗證票，body 帶 `session_id` 時綁該桌次；選好會員後到這桌結帳前都有效，不受會員卡 QR 120 秒限制）。沒有帳號就用手機建立，回 `created:true`（POS 顯示「已新增會員」）。品牌子帳號可用。回傳多 `active`（是否有效會籍）與 `verified`（是否以會員條碼確認身分）。POS 流程：掃會員條碼（`token`）→ 確認身分；有效會籍才套**會籍價**；點數不看會籍，掃碼確認身分後即可兌換品項與服務、兌換空間時數；只輸入手機＝只累點。會籍價＝菜單 `emo`（>0 時）否則原價九折（四捨五入），「現場輸入金額」品項不打折。註冊會員（沒有有效會籍）也能累點、兌換，只是沒有會籍價。點數**不折抵金額**。

### GET /api/admin/yan/merge-preview
POS 會員分頁「合併會員」預覽，`auth`＋`adminOnly`（CAFE／BAR 子帳號可用）、`no-store`、只讀。query `keep_id`、`drop_id`。回 `{ keep, drop, result, blocker }`：兩邊各自的姓名、手機、Email、是否綁 LINE、點數、有效會籍、消費／會籍／活動／訂位筆數；`result` 為合併後的姓名、手機、Email（保留方有值優先，空的用刪除方補；保留方姓名只是手機號碼時改用另一方姓名）；`blocker` 不為 null 時不能合併（管理員帳號、兩邊 Email／LINE／手機各不相同）。

### POST /api/admin/yan/merge
執行合併，每分鐘限制 12 次。body `{ keep_id, drop_id, operator_id, operator_pin }`；`operator_pin` 必須是職稱含「店長」的在職人員（`ADMIN_API_KEY` 免）。同一交易內：鎖兩個帳號 → 檢查 `blocker`（409）→ 兩邊報名同一場活動回 409 → 以 (event_id／provider) 為唯一鍵的偏好表刪除方重複列捨棄 → 所有指向 `users` 的外鍵欄位（執行時由 `pg_constraint` 查）與 `table_orders/table_sessions/dining_reservations/pos_membership_grants/event_registration_history.user_id`、`table_orders.payer.member_id`、未結桌 `items[].redeem_user` 改成保留方 → 更新保留方個人資料 → 刪除刪除方 → 寫 `pos_member_merges`（刪除方快照、搬移筆數、經手店長）。回 `{ ok, id, keep_id, balance, moved, operator }`。

### GET /api/admin/yan/membership-plans
POS 手動開通可選的一般會籍，`auth`＋`adminOnly`（CAFE／BAR 子帳號可用）、`no-store`。回 `{ plans:[{plan,label,duration}], activation:'immediate' }`，只含 `day_4h/day_12h/month/quarter/year`；不含創始、活動票與開幕優惠 `year_promo`。

### POST /api/admin/yan/activate-membership
POS `/pos/members`「手動開通會籍」，同上權限，每分鐘限制 12 次。body `{ user_id, plan, reason, member_token, operator_id, operator_pin, request_id }`：
- `member_token` 必須是尚未過期且 sub 完全等於 `user_id` 的 `yan-card` 簽章；只輸入手機或偽造目標不接受。
- `reason` 必填 1–80 字，不含控制字元。`operator_id` 經既有 `resolveOperator` 驗證在職與品牌權限，**每次 mutation 另外驗證 `operator_pin`（4 碼）**，不可只傳已知員工 id。PIN 只在單次操作記憶體／HTTPS request 中使用，不寫入紀錄與儲存空間。經手人名稱與 actor 由伺服器解析。
- `request_id` 為 UUID v4。同會員、方案、原因、actor、operator 重送同鍵回原紀錄 `duplicate:true`；同鍵不同內容 409。UI 網路失敗重試保留相同鍵。會員 advisory lock＋users 列鎖在交易內序列化，另一新鍵遇有效／待啟用／未來會籍回 409；不延長、不覆寫、不疊加原權益。
- **立即啟用**，`purchased_at=activated_at=starts_at=伺服器開通時間`，`ends_at=endsAtAfterActivation(plan, starts_at)`（4／12 小時，或 1／3／12 曆月，UTC 月底 clamp）；有效區間 `[starts_at,ends_at)`。不是購買後等首次進場，也不等待 7 天自動啟用。客戶端起迄時間不採用。
- 同一交易 INSERT `entitlements(source='pos-manual', source_id=request_id)` 與 append-only `pos_membership_grants`；audit 保存 entitlement、會員、方案、actor、經手人、原因、開通時間、起迄；DB trigger 禁止 UPDATE／DELETE，刪除帳號也不連帶刪稽核。audit 寫入失敗整筆 rollback。
- **只授予會籍權益**，不收款、不建立任何訂單、發票、現金、Stripe 付款或付款完成狀態。會籍價仍經原本 `memberAccessFor().active` 判定，不新增獨立資格旗標。
回 `{ok:true,duplicate:boolean,grant:{request_id,entitlement_id,user_id,plan,reason,operator_id,operator_name,actor,created_at,starts_at,ends_at}}`；不合法輸入 400，找不到會員 404，重複權益／鍵衝突 409。會員 detail 的 `manual_grants` 回最新 100 筆（不回 actor／PIN），供 POS 顯示原因、經手人、時間與實際起迄。

### POST /api/admin/yan/grant
POS 手動給點。body `{ user_id, points (1–1000 整數), reason (必填 2–200 字), operator_id (必填，4 位數識別碼驗證後的員工) }`。帳本新增 `kind='grant'`、`ref_type='manual'`，記錄 `reason`、`operator_id`、`operator_name`、`actor`（登入帳號），效期同消費累積。缺原因或經手人回 400。回 `{ ok, granted, balance, operator }`。 帶 `kind: 'google_review'` 時為 Google 地圖評論獎勵：忽略 `points`／`reason`，固定 5 點、原因「Google 地圖評論」、`ref_type='review'`；同一會員已領過回 409。

### GET /api/admin/yan/members/:id/wallet
會員錢包（現金點數，KK 12/10；`lib/wallet.js`，表 `wallet_ledger`，與消費點數 `yan_ledger` 完全分開）。`auth`＋`adminOnly`、`no-store`。1 點＝NT$1、無到期日、四品牌通用，不可兌現或轉讓。query `{ limit?:50 }`（1–200）。回 `{ ok, member:{id,name}, balance, ledger:[{id,kind,delta,brand,ref_type,ref_id,reason,operator_name,created_at}] }`，新到舊；`kind`＝`topup` 入金｜`adjust` 調整｜`spend` 結帳折抵｜`void_spend` 作廢退回｜`refund` 取消品項退回；`ref_id` 只在結帳類回單號，`reason` 只在手動入金／調整。找不到 404。

### POST /api/admin/yan/wallet
錢包入金／調整。`auth`＋`adminOnly`＋店長識別碼（`X-Manager-Pin`，超管／`ADMIN_API_KEY` 免；POS MCP 依已綁定員工的店長職務驗證），每分鐘 30 次。body `{ user_id, kind?: topup|adjust, amount, reason, member_token, operator_id, request_key? }`：一般管理員的 `member_token` 必須是未過期且 sub＝`user_id` 的會員卡 QR；超管或 `ADMIN_API_KEY` 免卡時僅可 `topup`，仍須提供有效在職員工的 `operator_id`，並必填 `request_key`（8–100 字元，英數、底線或減號）。同一會員同鍵重送且金額、原因、經手人相同回 `duplicate:true` 且不重複入帳；內容不同回 409。每次不同的業務入帳必須使用不同鍵；跨會員不共用去重範圍。`topup` 金額 1–100000 整數，`adjust` 可正可負（±1–100000，扣減不得超過餘額）；`reason` 必填 2–200 字。帳本記 `operator_id`／`operator_name` 與 `actor`，並寫進 POS 操作紀錄「錢包入金／調整」。回 `{ ok, kind, delta, balance, operator }`；找不到會員 404。一般店員不可呼叫（403 `need_manager_pin`）。

結帳折抵：`POST /api/admin/orders/sessions/:id/checkout` 傳 `wallet_amount`（非負整數，不得超過折扣與服務費後應付總額）；錢包不是付款方式，餘額另選付款方式，全額折抵不傳 `method`；須掃會員卡／桌邊登入驗證身分（只報手機 400），金額由伺服器依 payer 算、餘額不足 400 整筆不成立；同一交易寫 `wallet_ledger` `spend`（`ref_id`＝單號，冪等）、`payer.wallet_paid`，回 `wallet:{debited,balance}`。預收（部分付款／平均分攤前幾人）不能用錢包。整單作廢（含空間預付退單）自動退回剩餘實扣（`void_spend`）；取消品項退該品項金額、不超過實扣（`refund`，`ref_id`＝單號:行號，`payer.wallet_refunds`）。錢包付款的單不能用「更正付款方式」（409，請作廢重收）。日結：`by_method.wallet` 另列為 `summary.wallet_paid`，不開錢櫃、不進帳戶核對、關帳收款總額扣除。

### POST /api/admin/yan/redeem-space
POS 用點數兌換空間時數。body `{ plan: day_4h|day_12h, user_id, operator_id }`（必填有效經手人，由伺服器解析；缺少回 400）。扣點（所需點數由後台設定，存在 `site_content.yan_rewards = {day_4h,day_12h}`，經 `POST /api/admin/content` 寫入、言文字管理員在後台「菜單」頁設定；0 或沒設＝不開放，回 400）並在同一交易發一張單日會籍（`entitlements.source='yan'`，啟用規則同購買）。點數不足回 400。回 `{ ok, plan, cost, entitlement_id, balance }`。

### POST /api/admin/orders/:id/invoice/issue
補開 ezPay 電子發票。用於結帳時 ezPay 暫時失敗或當下未設定憑證的單。body 可帶 `{ invoice }`，未帶時使用訂單內已保存的發票要求；`invoice` 格式同櫃檯結帳的 `invoice` 欄位。作廢單不能補開；已開立且有號碼則直接回原發票資料。若狀態是已開立但 `number` 空白（ezPay 回應沒解析到號碼），不會重開，而是以 `invoice_search`（自訂編號＋金額）向 ezPay 查回號碼並更新訂單，回 `{ ok, invoice, synced: true }`；查不到回 404。回 `{ ok, invoice }`。

### POST /api/admin/orders/:id/invoice/reissue
改開發票：已開立 ezPay 發票的單（例如客人結完帳才說要統編），先作廢原發票，再以同金額開新發票，類型可換（紙本／統編／手機載具／自然人憑證／捐贈）。body `{ invoice, reason?, operator_id? }`，`invoice` 格式同結帳。不動付款、品項、會員點數與報表營收。新發票的自訂編號為原編號加 `R<次數>`（ezPay 不允許重複），被作廢的舊票記在 `invoice.replaced[]`（號碼、作廢時間、原因、經手人，最多 10 筆）。原發票作廢失敗回 502、整筆不動；原發票已作廢但新發票開立失敗時，`invoice.status='failed'` 並回 502，之後用 `invoice/issue` 補開（沿用同一新編號）。限制：已作廢的單、尚未開立發票的單回 409；原發票與今天不同發票期別（每兩個月一期）回 409，請改到 ezPay 後台開折讓；0 元單回 400。回 `{ ok, invoice, voided }`（`voided`＝被作廢的原發票號碼）。

### POST /api/admin/orders/waitlist
在咖啡 POS 現場候位登記；不開桌、不產生點餐帳。body `{ venue:'CAFE', name, party_size, phone?, note?, operator_id }`；姓名必填（40 字內）、人數為 1–20，電話／備註選填。`operator_id` 必須是已用 `POST /api/admin/staff/verify` 認出的有效員工，缺少或無效回 400。回 `{ ok, waiter }`（201）。候位清單依登記時間排序，會隨 `GET /api/admin/orders` 的 `waitlist[]` 回傳，登記後即時更新所有在咖啡 POS。

### DELETE /api/admin/orders/waitlist/:id
移除尚在等候中的在咖啡候位登記。body `{ venue:'CAFE', operator_id }`；同樣須有效操作人員。回 `{ ok, name }`；找不到或已移除回 404。

### POST /api/admin/orders/sessions
櫃檯開桌／外帶：開桌只能由外場在 POS 操作（客人進門 → 選桌開桌 → 自動印本桌點餐 QR → 夾進帳本帶位）。body `{ table_no }` 開內用桌（英數字與 -，8 字內；該桌已開著就直接回那一桌，`created:false`），或 `{ takeout: true }` 開外帶單（自動取 `W01`–`W99` 最小空號；用完回 409）。`W01`–`W99` 保留給外帶，不能當內用桌號。`table_no` 送 `未指定桌號` 或 `聚落桌` 時每次開新場，由伺服器依品牌配號（首組原名，之後 `-2`～`-99`，用完 409）；不可直接送流水號（400）。「聚落桌」給聚落合作的客人用，`GET /api/admin/accounting` 另列其營收供拆帳。可選 `operator_id`（`POST /api/admin/staff/verify` 認出的員工 id，記這桌是誰開的，查不到就忽略不擋）。回 `{ ok, id, table, created, takeout, operator?, qr_url }`（新開 201）；`qr_url` 為這一場的單次點餐 QR（外帶不回），POS 收到後自動列印。大組分桌就逐桌呼叫，各印一張。外帶單結完帳且取餐完成後，由 `GET /api/admin/orders` 自動收掉並釋出號碼；內用桌採離場前結帳，POS 整桌結清且具整桌權限時自動清桌；`GET /api/admin/orders` 回的 `sessions[].operator` 就是開桌的員工姓名。

### POST /api/admin/orders/sessions/:id/handling
在咖啡 POS 的桌況標記「處理中」。body `{ operator_id }`；須為有效的現場操作人員。第一次呼叫會把桌卡標紅、記下處理人；再呼叫同一桌會清除標記。只限仍開著的在咖啡內用桌，外帶或其他店別回 403／404。回 `{ ok, table, handling }`，其中 `handling` 為 `{id,name}` 或 `null`；桌況 `GET /api/admin/orders` 的 `sessions[].handling` 與所有 POS 即時同步。

### POST /api/admin/orders/sessions/:id/items
櫃檯代客加菜。body `{ item_id, qty, note?, price? }`；`by` 固定「櫃檯」。可加任何已發布品項（含估清、非營業時段、僅供 POS 的 `pos_only` 品項如「其他」），但品牌子帳號不得加其他店別的品項（403）。`price` 只在該品項 `custom_price:true` 時才採信（店員現場輸入金額，0–100000 的整數；超出範圍或缺漏回 400），其餘品項一律用菜單定價、忽略 `price`。回更新後的場。

### DELETE /api/admin/orders/sessions/:id/items/:line
櫃檯逐項作廢未結帳品項。body `{ reason }`（必填）。已結帳品項回 409（請改作廢整張單）。

### PATCH /api/admin/orders/sessions/:id/items/:line
櫃檯改未結帳品項。body `{ qty? }` 改數量（1–20），或 `{ free: true, reason }` 標記贈送（單價變 0、原價留在 `regular_price`、記 `comp_reason`，日結另列贈送件數）、`{ free: false }` 取消贈送，或 `{ note }`（160 字內，空字串＝清空）補／改這個品項的特別需求備註——任何品項（不只加點當下）都能補或改備註，可與 `qty`/`free` 同時送。已結帳品項回 409；品牌子帳號只能改自己店別的品項（403）。回更新後的場。

### POST /api/admin/orders/sessions/:id/move
換桌／併桌。body `{ table_no }`。把這桌的未結帳品項與已結帳的單全部搬到目標桌：目標桌沒開就直接改桌號（換桌），已開著就接到目標桌後面並關掉來源桌（併桌）。`W01`–`W99` 外帶單號不能直接當 `table_no`（400）；要把內用單移到外帶區改送 `{ takeout: true }`，伺服器自動取最小空號 W01–W99（不併單；已是外帶單回 400、號碼用完回 409）。反過來外帶單（W 號）也能當來源送 `{ table_no }` 轉內用：空桌改桌號，已開的桌併進去。來源或目標含其他品牌品項時品牌子帳號回 403。空間情境入場單（`space` 不為空，KK 12/28）只能換到「營業情境」設定的空席位（等等空間＝固定位 S1–S10）：需要席位的方案（二樓專屬區、靜讀室）才能換、公共位（三樓開放區）不能換進固定位、目標使用中不併單、不能轉外帶，皆回 409；換位同步改 `space.seat`。回 `{ ok, from, table, merged, takeout, id }`。

### POST /api/admin/orders/sessions/:id/party
POS 改來客人數。body `{ party_size, kids?, foreign? }`（1–20；`kids` 小孩數、`foreign` 外國人數（含小孩，0–總人數），不帶就保留原值）。存在 `table_sessions.party_votes.__pos`／`__kids`／`__foreign`；開桌 `POST /api/admin/orders/sessions` 也收同樣三個欄位。客人端不填人數，桌況 `sessions[].party_size`／`kids`／`foreign` 只來自這裡（未設定為 `null`）。回 `{ ok, party_size, kids, foreign }`；超出範圍 400，桌不存在或已結束 404。

### POST /api/admin/orders/sessions/:id/notice
POS 通知這桌客人（KK 11/7）。body `{ kind, minutes?, text? }`：`kind`＝`wait`（餐點要等，需 `minutes` 1–120）｜`delay`（出餐較慢）｜`soldout`（餐點售完）｜`pickup`（請來取餐）｜`last_order`（最後點餐）｜`closing`（即將打烊）｜`custom`（自訂，需 `text`，80 字內）。存 `table_sessions.notices`（每桌留最近 20 則），客人點餐頁經 SSE 即時跳出，常用訊息依客人語系（中英日韓）顯示，自訂照原文；`GET /api/orders/table` 與 `/api/orders/:id` 回 `notices`（3 小時內，不含店員名）。桌況 `sessions[].last_notice` 為最近一則 `{kind,at,text,by}`。回 `{ ok, table, notice, text }`；內容不合法 400，桌不存在、已結束或不是本品牌 404。

### DELETE /api/admin/orders/sessions/:id/pay-requests/:rid
POS 關掉某筆客人的結帳需求（客人改口或已另外處理）；品項不動。回 `{ ok, pay_requests[] }`。

### POST /api/admin/orders/sessions/:id/linepay/prepare
建立 LINE Pay Offline v2 收款意圖，不扣款。需要餐飲管理員及整桌品牌權限，body 僅 `{operator_id, invoice?}`；金額由伺服器以目前未付品項重算，忽略前端 `amount`，不接受會員價／點數／折扣／分帳／預收／混合付款參數。回 `{id,state,amount,mode}`。同桌未完成意圖重送回同一筆。未啟用、缺 API 憑證、未確認商家 v2 權限／OA 關聯或 sandbox 模式回 503。持久意圖與 DB trigger 鎖住帳單變更；舊手動結帳及 TapPay 也拒絕收款（423）。`GET /api/admin/orders` 額外回 `linepay:{enabled,mode,blockers[]}` 與完整品牌授權桌次的 `sessions[].linepay:{id,state,amount,mode}`，讓重整／其他平板恢復原交易。詳見 [LINEPAY-ADDFRIENDS.md](LINEPAY-ADDFRIENDS.md)。

### POST /api/admin/orders/sessions/:id/linepay/pay
明確送出實際扣款，body `{attempt_id,oneTimeKey}`（台灣付款碼為 18 碼數字）；必須是該桌已準備的意圖。只發一次 `POST /v2/payments/oneTimeKeys/pay`，`capture:true`、`currency:TWD`、`extras.addFriends:[{type:'LINE_AT',idList:['@338ymhys']}]`。付款碼不持久化、不記入日誌。成功必須核對 orderId、完整交易 ID、實付總額；DB 原子完成結帳，回 `state:'settled', result, order`，只由首次完成者觸發發票開立，重送不重開。拒絕回 `state:'failed',code`；timeout／不明回 `state:'unknown'` 保持帳單鎖定，不能再扣款。金額或識別不一致回 `review`，需管理員對帳／退款。加好友為客人選擇，不代表已加入好友。

### POST /api/admin/orders/sessions/:id/card-qr
線上刷卡 QR（KK 11/17，`lib/pos-card-qr.js`）：只開放等等空間、約書旅 POS（`venue` 為 STAY／REST）。伺服器以這桌未付品項原價重算金額（不收折扣／會員價／分帳），品牌今天要開帳；建 Stripe Checkout（30 分鐘有效，metadata `kind:'pos_card'`），付款意圖存 `site_content` `card_qr:<桌次 id>`。body `{operator_id, invoice?, source?}`。回 `{id,url,amount,venue,table,expires_at,state:'open'}`；同金額同品項未過期重送回同一筆（`reused:true`），品項變動會讓舊連結失效再開新的。付款中櫃檯一般結帳回 423。`GET /api/admin/orders` 的 `sessions[].card_qr` 帶進行中的 `{id,url,amount,expires_at}`。

### POST /api/admin/orders/sessions/:id/card-qr/check
查付款結果（POS 每 3 秒輪詢）。已付款→入帳（與 Stripe webhook 共用 `fulfillPosCardCheckout`，以 `payer.stripe_session` 冪等；付款方式 `stripe`、`payer.card_qr:true`），回 `{state:'settled',order,closed,space_started?}`；空間入場單收到方案款開始計時。過期回 `expired`；桌次已變動回 `review`（不入帳，LINE 通知員工到 Stripe 退款）；沒有進行中的回 `none`；其他回 `open`。

### POST /api/admin/orders/sessions/:id/card-qr/complete

POS 線上刷卡 QR 已確認付款後，由櫃檯按「收款」完成入帳。Stripe webhook／查詢只把付款標為已確認，**不改變結帳頁應收金額，也不自動清桌**；這支才建立訂單、開發票、扣庫存與依情況清桌。僅等等空間／約書旅 POS。

### POST /api/admin/orders/sessions/:id/card-qr/cancel
讓 Stripe 付款頁立即失效並清掉付款意圖，回 `{state:'cancelled'}`。客人已付款則改為入帳並回 409 `{state:'settled'}`。

### POST /api/admin/orders/sessions/:id/linepay/check
body `{attempt_id}`。只查詢原 `orderId`，不重送付款。未知結果呼叫官方 `GET /v2/payments/orders/{orderId}/check`；`COMPLETE` 且金額／交易 ID 正確才原子入帳，明確 `FAIL` 且 `orderId` 與原交易相符才解除鎖定；其他結果／無識別／查無／逾時保持 `unknown`。即使新收款開關已停用仍可用原環境／Channel 憑證查詢；憑證帳號或環境變更則 409。已完成直接回原結果，不重開發票。`review` 不自動解除。

### POST /api/admin/orders/sessions/:id/linepay/cancel
body `{attempt_id}`。只取消 `prepared`（尚未送出）意圖；已送出／結果不明／已實收都回 409，不能用取消功能假裝退款。取消後帳單解除鎖定。API 實收訂單另有資料庫與業務邏輯保護，不能走手動作廢或退單；須由管理員先辦理 LINE Pay 退款及帳務／發票核對。

### POST /api/admin/orders/sessions/:id/checkout
櫃檯收款（POS）。body `{ method?: cash|card|linepay|transfer, wallet_amount?: 非負整數, payments?: [{ method, amount }], prepay?: 金額, split?: { people, index }, member?: boolean, member_phone?, member_token?, yan_points?, lines?: [], quantities?: { 行號: 份數 }, discount?, received?, name?, note?, invoice?, operator_id?, source? }`。`source`（選填，KK 11/8 來源調查「怎麼知道我們店」）：`walk` 路過｜`friend` 朋友｜`ig` IG｜`threads`｜`google` Google｜`event` 活動｜`regular` 回頭客｜`other`，存 `payer.source`，白名單外忽略、預收不記；`GET /api/admin/analytics` 回 `sources:{<key|none>:{orders,amount}}`。`member_phone` 為台灣手機（09 開頭），沒有帳號就建立；`member_token` 為 `/api/me/card` 的會員卡 QR（120 秒有效）；`member_ticket` 為 `/api/admin/yan/lookup` 掃卡後回的驗證票（綁桌次、結帳前有效；別桌的票拒絕），兩者都算已驗證身分，可錢包折抵。有綁會員時該筆消費每滿 NT$100 累積 1 點數（預收不算），回 `yan:{earned,redeemed,balance}`。`wallet_amount`＝會員錢包折抵額；須驗證身分、餘額不足 400；其餘付款金額依折抵後應收計算，回 `wallet:{debited,balance}`、`wallet_paid`、`payment_due`。`redeem_lines` 為要用點數兌換的行號陣列（須先掃會員條碼確認身分）：該行單價變 0（原價留 `regular_price`、記 `redeem_points`），扣點＝菜單 `points`（每份）×數量，由伺服器依菜單計算、前端數字不採信；品項 `points` 為 0 回 400、餘額不足回 400。點數**只換品項與服務，不折抵金額**，應收只因該行變 0 而減少。作廢整張單會沖回該單累點與兌換扣的點。**混合付款**：`payments` 給兩筆以上（最多 6）`{ method, amount }`（每筆為已啟用的付款方式、正整數金額），合計須等於錢包折抵後應收否則 400；此時 `payer.method='mixed'`、`payer.payments[]` 存各筆，`received`／`change` 只對現金那幾筆算，日結 `by_method` 依各筆拆到各付款方式，開錢櫃與退現金只看現金部分。只給一筆就視同該付款方式。**先收部分金額**：`prepay: n`（正整數、須小於這桌目前未結金額，否則 400）不綁品項，另開一張「部分付款」單（`payer.prepay=true`、品項一行 `prepay:true` 的「部分付款」），並在桌上留一行負數「已預收」（`credit_of`＝那張單號、不能改／作廢），下次結帳時一併勾選就自動抵扣；要取消預收請作廢那張部分付款單（會把抵扣行一起拿掉；抵扣已用在後面的結帳單時回 409，要先作廢後面那張）。預收不套會員價、不折扣。`operator_id` 是 `POST /api/admin/staff/verify` 認出的員工 id，記這筆是誰收的款（存進 `payer.operator_id/operator_name`），查不到就忽略不擋收款。`lines` 空＝全桌未結帳品項，指定＝只結那些（分帳）。`quantities` 部分結帳：指定行只結其中幾份（1 到該行數量的整數，否則 400），原行扣掉份數留在桌上，已結的份數以新行（`part_of`＝原行號）記在這張單。`member` 由伺服器依會籍判定、前端送的值不採信：只有帶 `member_token`／`member_id`（掃會員條碼確認身分）且該會員有效會籍時，才以會籍價重算。`discount` 為整單折扣：`{ type:'percent', value:1–100, reason }` 或 `{ type:'amount', value, reason }`（金額不得超過小計、原因必填），金額順序為 會員價 → 小計 → 折扣 → 應收。`received` 只在現金時用：客人給的現金（整數、不少於應收），伺服器算 `change` 找零並一起記在 `payer`。`invoice` 為 ezPay 電子發票要求，可不帶或 `{ mode:'' }` 表示不開；可帶 `{ mode:'paper' }` 紙本、`{ mode:'company', buyer_ubn, buyer_name?, buyer_email? }` 統編、`{ mode:'mobile', carrier_num }` 手機載具、`{ mode:'citizen', carrier_num }` 自然人憑證、`{ mode:'donate', love_code }` 捐贈；有折扣時發票明細會多一列負數「折扣」讓品項加總＝總額。金額由伺服器重算；成功建立出餐單（進出餐看板）並鎖定品項，回 `{ ok, order_id, amount, subtotal, discount, received, change, method, payments?, prepay, member, closed, remaining, invoice }`。內用桌整桌結清（包含零元未付品項都已結帳）且目前帳號具整桌清桌權限時，在同一交易自動關閉桌位，並將該場未取餐訂單標記 `done`；`closed:true` 表示已自動清桌。分帳仍有未付品項、混桌其他品牌還有未結帳品項時不自動清桌（其他品牌都已結帳時，最後結帳的品牌會自動清桌）；外帶維持結清且取餐完成後釋出號碼。若 ezPay 尚未設定或暫時失敗，收款訂單仍成立，`invoice.status='failed'`，可用補開端點重試。品牌子帳號只能結自己店別的品項（403）。
櫃檯點的視同已送單（KK 11/7）：這次結帳的品項若還沒送單（櫃檯直接加、直接收款），在同一交易補上 `ticket`／`placed_at` 並排進出單佇列，列印站照常印出餐單；內用另印帳本夾點餐明細。平均分攤預收（`prepay`）不送單。

### POST /api/admin/orders/sessions/:id/tickets/:ticket/serve
看板出餐（品項層級）。body `{ lines?: [] }`：給了只把那幾行標 `served_at`（部分出餐，送單留在看板、已出的行劃線），沒給＝「整筆出餐」把這張送單全部標完。全部出完的送單才從看板消失（仍未結帳，留在這桌的帳上）。沒有任何一行可標（都出過、或行不在這張送單）回 404；品牌子帳號只能出自己店別的（403）。回更新後的場。`GET /api/admin/orders` 的 `tickets[]` 多 `served`（已出幾行）、`partial`。客人手機端輪詢到自己這桌有品項新標 `served_at` 時會跳頁內通知＋提示音。結帳時若勾選的品項都已出餐，出餐單直接以 `done` 建立，不再回到看板。

### POST /api/admin/orders/sessions/:id/close
清桌：未取餐的單標記已取餐、這桌下一次掃碼開新場。**有未結帳品項時回 409**（請先結帳或逐項作廢，避免漏收）；言文字管理員可帶 body `{ force: true }` 強制清桌並作廢未結品項。混桌（同桌含其他品牌品項，KK 11/16）：其他品牌的品項都已結帳時，品牌子帳號可直接清桌；其他品牌還有未結帳品項時回 403，請等對方結帳或由言文字管理員清桌。櫃檯結帳／LINE Pay 收款若讓整桌（含其他品牌）都結清，也會在同一交易自動清桌。

### GET /api/admin/orders/space/settings
POS 營業情境（KK 11/15，`lib/pos-space.js`）：讀取品牌的情境設定（`site_content` `pos_mode:<VENUE>`）。帶 `venue=` 或品牌帳號。回 `{venue,settings:{mode:'dining'|'space',grace_min,unit_min,max_hours,warn_min,capacity,seats,seat_cats,wifi_ssid,wifi_pass},modes}`。預設：在咖啡、三點水＝餐飲；等等空間、約書旅＝空間（約書旅 10 席 Q1–Q10 給靜讀室、連續上限 8 小時）。`GET /api/admin/orders?venue=` 也會回 `space_settings` 與今日 `space_summary`（入場單數、人次、在場人數、平均停留分鐘、方案與超時收入）。

### POST /api/admin/orders/space/settings
等等空間可用 `reserved_seats` 陣列指定僅由店員開單的二樓席號（S1–S10）。`seats` 是公開席，兩者重複時以公開席為準。未列入任一清單的席位維持停用。
修改營業情境設定（需店長識別碼 `X-Manager-Pin`，超管免）。Body 任選：`mode`、`grace_min`（寬限分，0–120，預設 15）、`unit_min`（超時計費單位分，預設 60）、`max_hours`（連續使用上限，0＝不限）、`warn_min`（到時前提醒分）、`capacity`（在場人數上限，0＝不限）、`seats`（可選席號清單，陣列或以逗號分隔）、`seat_cats`（要選擇席號的方案分類，例 `["QUIET"]`）、`wifi_ssid`／`wifi_pass`（印在入場單上的 Wi-Fi，預設 emoji／meetfriends；名稱留白＝不印）。從空間切回餐飲時，還有未離場的入場單回 409。

### POST /api/admin/orders/space/cleaned
等等空間 POS 在確認二樓座位實際清潔完成後送出 `{venue:'STAY', id, seat, out_at, operator_id}`。以入場單 ID、席號與離場時間核對，重送或資料已變動回 409。工作人員未確認清潔前不得重售。查詢 `GET /api/admin/orders?venue=STAY` 的 `space_settings.stay_passes.cleaning` 取得待清潔記錄，`blocked` 包含全部使用中與待清潔席號。

### POST /api/admin/orders/space/entries
等等空間店員點選「保留位」開二樓單次票時帶 `reserved:true`，`seat` 必須是 `space_settings.stay_passes.reserved` 中的 POS 席號，方案依 `reserved_plans`。保留位不可換至公開席。仍需確認操作員、收款、清潔及全店 24 小時票上限。退場清潔後仍只供 POS 開單。
二樓單次票從 `GET /api/admin/orders?venue=STAY` 的 `space_settings.stay_passes.plans` 選擇 `reason` 為空的品項。固定 2、4、6、8、10、12、16、20、24 小時，週五、週六各 18:00 至次日 06:00 前採尖峰費率。配合清潔暫不開放回 `reason=cleaning` 及 `next`（毫秒時間戳）。售完回 `sold`。售票時持鎖重檢預約空位，24 小時票同時最多兩席。
空間情境開入場單：Body `{venue,item_id,headcount,seat?,operator_id}`。`item_id` 必須是 `space_role:'plan'` 的方案品項；`seat_cats` 內的分類，以及等等空間二樓專屬區方案（`m_stay_space_assigned_*`，坐固定位 S1–S10，KK 12/28）要帶 `seat`（一席一人，使用中 409）。沒有席號自動編 E01–E99。會加上方案品項（數量＝人數、未付），回 `{id,table,seat,headcount,item,amount}`。**收款（checkout）當下開始計時**（寫 `space.in_at`，checkout 回應附 `space_started:{in_at,due_at,seat,headcount,plan}` 供印入場單）；客人按離場前結清也不清單。超過 `capacity` 409。

### POST /api/admin/orders/sessions/:id/space/extend
二樓專屬區僅可使用該筆入場單的 `space.upgrade_id` 補差額。從原入場時間起算，依原票一般／尖峰價計費，最長 24 小時。不得使用按小時計費或其他入場票取代升級。已有預約衝突、清潔或名額限制回 409。
延長：在入場單加一個計時方案（每人一份，未付），預計離場時間往後推。延長後方案總時數超過 `max_hours` 回 400（請先離場再重新入場）。已離場 409。

### POST /api/admin/orders/sessions/:id/space/leave
離場：記離場時間、依 `grace_min`／`unit_min` 算超時（超過寬限才收；每單位以寬限為界，4h 方案 4:14 不收、4:16 收 1、5:16 收 2），有超時自動加上同品牌同分類的 `space_role:'overtime'` 品項（數量＝單位 × 人數，`device_name:'離場計時'`）待補收；沒有未付就直接清單。不限時方案（`space_minutes:0`，例：會員入場）不算超時。Body 可帶 `out_at`（ISO）補登實際離場時間，需店長識別碼。回 `{in_at,out_at,used_minutes,plan_minutes,overtime_units,headcount,due,closed}`。未收款（未開始計時）409。

### POST /api/admin/orders/sessions/:id/space/resume
取消離場（按錯時）：移除離場自動加且未收款的超時品項、清掉離場時間，繼續計時。


### POST /api/admin/orders/space/scan
掃碼進出查詢（空間情境品牌 POS）。Body `{ token, venue? }`，token＝會員 App「會員卡」QR（`yan-card`，120 秒有效）。本支只查不寫入。回 `action`：`inside`（已在場內，`{id,table,member,in_at,plan}`，前端確認後接 `/space/leave`）；`checkin`（線上已付還沒入場，`{id,table,member,need_seat,plan}`，前端確認後接 `/space/checkin`）；`enter`（等等空間有效或待啟用會籍，`{member,plan,plan_label,pending,need_seat}`，`need_seat`＝二樓專屬區會籍要選固定位，前端確認後接 `/space/enter`）。無效 QR 400、沒有方案 403／404、餐飲情境 409。

### POST /api/admin/orders/space/enter
掃碼確認入場（等等空間）。Body `{ token, venue?, seat?, operator_id? }`。開 0 元「會員入場」單並開始計時；二樓專屬區會籍（`assigned_*`）要帶 `seat`＝空的固定位（入場單號＝席號、`space.assigned=true`、不佔公共位容量，缺席號 400、使用中 409），其餘編 E01 起；待首次進場的會籍同時啟用、寫 `access_scans`。201 回 `{action:'entered',id,table,member,plan,activated,space_started}`。已在場內或有線上已付未入場 409、沒有會籍 403、容量滿 409。約書旅請走 `/space/checkin`。

### POST /api/admin/orders/space/complete-prepaid

限超級管理員。官網後台由管理日誌記錄登入帳號，現場 POS 仍須驗證操作人員，管理 API 金鑰沿用系統操作紀錄。僅在店家確認三樓半日票已用畢、漏刷進出時補登。適用等等空間舊版 4 小時與新版 6 小時的同一品項。
提交 `{venue:"STAY", confirm_used:true, reason, entries:[{id,order_id,updated_at}]}`。原因限 200 字。逐筆提供未到場入場單 ID、對應原付款訂單 ID 和入場單的更新時間，每次 1 至 50 筆。須為線上已付、未退且無其他品項。重複或缺漏資料回 400，已處理、狀態或關聯有變動回 409，整批不寫入。
成功回 `{ok:true,count,amount}`，金額為原實收合計。關閉指定入場單，記錄補登時間、操作人及原因。原始進出時間、會員權益、款項和發票均維持原狀。

### POST /api/admin/orders/sessions/:id/space/checkin
等等空間二樓網路預約票採原購買時段，須早於到期且最多提早 15 分鐘到場。掃碼確認時重檢原單、權益、空位、預約與清潔狀態。
會員 App 線上已付（`space.prepaid`）的入場單到場入場：開始計時（`in_at`＝現在）。靜讀室等需選擇席號的分類要帶 `{ seat }`，入場單號改成席號（訂單同步改桌號）。回 `{ ok, id, table, space_started }`；不是線上已付未入場的單 404、席位使用中 409。

### POST /api/admin/orders/sessions/:id/space/refund
線上預付、還沒入場的入場單退單（等等空間會籍／約書旅入場，會員 App Stripe 付款）。需店長識別碼（`X-Manager-Pin`，超管免）。Body `{ reason }`。依序：Stripe 退剩餘款項（已在 Stripe 後台退過就沿用、不重複退）→ 作廢 ezPay 發票 → 沖回累點 → 訂單作廢、入場單收掉 → 刪除未啟用的對應會籍。回 `{ ok, table, amount, online_refund, entitlement_removed, invoice_status }`。已入場、不是線上預付、會籍已啟用（含購買滿 7 天自動啟用）409；退款成功但發票作廢失敗時先存退款紀錄並回錯誤，重按只補完帳務。

### GET /api/admin/orders/space/members
等等空間會員清單（KK 11/17：App 線上購買的會籍 POS 要看得到）。回 `{ venue, members:[{ id, name, phone(遮罩), plan, plan_label, source(stripe|pos-manual|yan), purchased_at, ends_at, state(pending|active|expired), inside }] }`，含待啟用、有效、近 1 天到期與 30 天內購買的會籍，最多 200 筆。其他品牌回空陣列。

### POST /api/admin/orders/table-layout
儲存 POS 桌況平面圖（各品牌一份，KK 11/10：帶 `venue` 或品牌帳號存 `pos_table_layout:<VENUE>`，該品牌沒存過沿用舊的共用設定；`GET /api/admin/orders?venue=` 回該品牌的 `table_layout`）：每桌在畫布上的位置，百分比座標。Body：`{pos:{"A1":[x,y],...}}`，空物件＝還原成預設格子。`GET /api/admin/orders` 會回傳 `table_layout:{order,pos}`（`order` 保留舊版排序資料）。可另帶 `tables:["A1",...]`＝現場桌號清單（編輯桌位加減桌，整份取代，1–200 桌、不可重複；沒帶沿用目前的，沒存過＝前端預設 16 桌），一併回傳於 `table_layout.tables`。仍接受舊版 `{order:[...]}`；座標必須為 0–100 的有限數字、桌號沿用 1–8 碼英數／連字號，最多 200 桌。

### GET /api/admin/orders/pause
讀取各店別暫停點餐狀態（估清頁的「暫停點餐」按鈕用）。query `venue=` 可只看單一店別；品牌子帳號只看自己店別。回 `{ pause: { CAFE:{paused,message}, BAR:{...} } }`。

### POST /api/admin/orders/pause
暫停點餐開關（依店別）。body `{ venue: CAFE|BAR, paused: boolean, message? }`（文案 80 字內，客人掃碼會看到）。存 `site_content.ordering_pause`。回 `{ ok, pause }`。

### GET /api/songs
點歌（客人端）。query `s`、`k`（桌邊單次 QR 的場次與簽章）。回 `{ enabled, price, max_per_table, max_minutes, now, queue, pending }`（`pending`＝這桌已購買還沒選歌的首數）；`queue[].mine` 標示是不是本桌點的。點歌預設關閉（`enabled:false`），POS「點歌」分頁開啟後菜單才會出現點歌卡片。QR 無效 403、已清桌 409。

### POST /api/songs/buy
購買點歌（客人端，桌邊單次 QR，KK 11/6）。body `{ s, k, n, guest, by }`，`n` 為 1 到 `max_per_table` 首。這桌加 n 行 `cat:'SONG'`、`song:{pending:true}` 的品項（單價取 KTV 設定，記在這桌帳上，用餐完一起結帳），還不能選歌：店員在 KTV 控台發 6 位數兌換碼（`POST /api/admin/orders/songs/tickets`），客人掃電視上的播放裝置 QR（`app.emoji.tw/ktv?d=`，會員 App 內）輸入兌換碼選歌。待選歌超過 20 首 409、點歌關閉或非營業時段 423。回 201 `{ bought, pending, price }`。桌邊 QR 不再能搜尋或直接選歌（舊的 `/api/songs/request`、`/api/songs/search`、`/api/songs/discover` 已移除）。

### GET /api/admin/orders/songs/tickets
KTV 控台的點歌兌換碼狀態：`tables`（已購買點歌、還沒發碼的桌：`session_id, table, unissued`）、`tickets`（還能用的兌換碼：`id, code, table, left, total, at, expires_at`）。`GET /api/admin/orders/songs` 也帶同一份 `song_tickets`，以及 `device_url`（目前播放裝置的固定 QR 網址 `https://app.emoji.tw/ktv?d=<代號>`（KK 11/6 整合進會員 App；舊的 `ktv.emoji.tw/s?d=` 302 到這裡），電視畫面 /tv 顯示這個 QR）。

### POST /api/admin/orders/songs/tickets
發點歌兌換碼。body `{ session_id }`；把這桌所有還沒發過碼的待選歌品項綁進一組 6 位數兌換碼（6 小時有效，與效期內的碼不重複）。這桌沒有待發的點歌或已結束 409。招待：body `{ comp:true, n, label }`（1–20 首，`label` 桌號或備註選填），不用先購買、不綁桌、不記帳（點的歌 0 元、播放失敗或移除不退款）。回 201 `{ ticket:{ id, code, comp, table, left, total, at, expires_at }, tables, tickets }`；`tickets[].comp` 標示招待碼。

### GET /api/ktv/device
播放裝置 QR 的客人點歌頁（`app.emoji.tw/ktv?d=`）首屏。query `d`（裝置代號＝播放裝置 id 的 HMAC，只認目前登記的播放裝置；換裝置後舊 QR 失效 403）。回 `{ enabled, price, max_minutes, now, queue }`；點歌關閉 423。`/api/ktv/*` 都可選擇帶會員 `Authorization: Bearer`（App 的 `tth_token`）：有帶時多回 `me:{ name }`。

### GET /api/ktv/ticket
輸入兌換碼。query `d`、`code`（6 位數）。回 `{ comp, table, left, total, expires_at, own, live, enabled, price, max_minutes, now, queue, me?, joined }`。帶會員登入且不是招待碼時，把會員掛到這桌（`table_sessions.members`，POS 結帳自動帶入累點；已掛過不重寫），第一次掛上回 `joined:true`。裝置代號錯 403、碼錯或過期 404、這桌已結帳 410；每 IP 每分鐘 20 次（擋猜碼）。

### POST /api/ktv/remote
客人遙控（KK 11/6）。body `{ d, code, cmd, arg }`；兌換碼效期內都能用（點完歌也可以）。所有人：`vol_up`／`vol_down`（±10）、`mute`、`unmute`、`sfx`（`arg`＝applause／cheer／wow／laugh／drumroll）。只有正在播放的是這組兌換碼點的歌（`GET /api/ktv/ticket` 的 `own:true`）才能：`restart`、`pause`、`play`、`skip`（切歌，換下一首）；否則 403。指令經播放裝置心跳約 2 秒內執行。回 `{ live:{ online, state, vol, muted } }`；`skip` 回 `{ skipped:true, now, queue, own:false }`。不支援升降調（YouTube 內嵌播放器無法變調）。每 IP 每分鐘 40 次。

### GET /api/ktv/search
客人點歌頁搜尋 YouTube。query `d`、`code`、`q`，回 `{ items }`（只回可嵌入、長度在上限內的影片）。

### GET /api/ktv/discover
客人點歌頁的熱門／最近點過／排行榜（query `d`、`code`），格式同控台 `GET /api/admin/orders/songs/discover`（篩長度上限）。

### POST /api/ktv/pick
用兌換碼選一首。body `{ d, code, video_id }`。用掉一格：把那行待選歌品項換成正式點歌（品名帶歌名、`song:{request_id, video_id}`），排進待播；帶會員登入時待播顯示會員名字、並把會員掛到這桌（招待碼除外）。格數用完 409、碼失效 404/410、裝置 QR 失效 403、影片不能播放 400、點歌關閉 423。回 201 `{ request_id, left, total, table, now, queue, … }`。

### GET /api/admin/orders/songs
KTV（ktv.emoji.tw，言文字系統、不分品牌，KK 11/6）控台狀態；全公司一份（site_content `ktv_settings`／`ktv_state`，第一次使用時合併舊的分品牌 `song_settings:<VENUE>`），query `venue` 不再有作用。`settings`（`enabled` 預設 false、`price`、`max_per_table`、`max_minutes`、`shuffle`、`playlist` 預設歌單、`player_device`）、`now`（正在播放，`kind` 為 `request` 或 `playlist`）、`queue`、`upcoming`（接下來完整播放順序：`items` 先列待播、再接預設歌單從下一首起的整份順序，每首帶 `pos`、`kind`；預設歌單為隨機時列出這一輪已洗好的順序（存在 `song_state.shuffle_bag`，每首各播一次，播完再洗）並回 `shuffle:true`）、`history`、`youtube`（是否已綁定、頻道名稱、OAuth 是否可用、是否有 API Key）。

### POST /api/admin/orders/songs/settings
修改點歌設定。body 可帶 `enabled`、`shuffle`（boolean）、`price`（0–1000）、`max_per_table`（1–20）、`max_minutes`（1–60）、`playlist`（預設歌單整份取代，最多 300 首）、`schedules`（時段歌單整份取代，最多 20 個；每個 `{ name, days:[0–6], start, end, playlist }`，格式不符或歌單為空的時段會被略過）。範圍外 400。KTV「歌單」頁的查看／編輯（改名稱、星期、時間，歌曲上下移、移除、搜尋加入）都走這支。

### POST /api/admin/orders/songs/player
指定播放裝置。body `{ device }`（POS 平板的裝置代碼）或 `{ release:true }` 取消。只有播放裝置會自動播放與換歌。

### POST /api/admin/orders/songs/next
換下一首。body `{ result, current, device }`；`result` 為 `ended`（播完）、`error`（影片無法播放）、`preempt`（有人點歌時切掉預設歌單）、`skip`（店員按下一首）。`skip` 以外只接受播放裝置；`current` 與伺服器正在播放的不同時回 `stale:true` 不動作（避免重複換歌）。有人點歌先播最早那首，沒有就播預設歌單（依序或隨機）。客人點的歌因 `error` 被跳過時，尚未結帳的點歌品項自動從這桌帳上拿掉（`refunded:true`）。

### GET /api/admin/orders/songs/discover
POS 點歌分頁的熱門／最近點過／排行榜，格式同 `GET /api/songs/discover`（不篩長度）。

### GET /api/admin/orders/songs/search
POS 搜尋 YouTube。query `q`。回同客人端搜尋（不篩長度）。

### POST /api/admin/orders/songs/queue
櫃檯代點（不收費）。body `{ video_id, front }`；`front:true` 為插播，排在待播最前面（下一首）。

### DELETE /api/admin/orders/songs/queue/:id
從待播移除。客人點的歌若還沒結帳，一併從桌上帳單拿掉（`refunded:true`）。

### POST /api/admin/orders/songs/queue/:id/top
把待播中的歌移到最前面。

### POST /api/admin/orders/songs/queue/:id/move
調整待播順序。body `{ to }`，0 起算（0＝下一首），超出範圍夾到頭尾。

### GET /api/admin/orders/songs/live
KTV 播放裝置狀態（給控台／遙控）：`{ online, seq, device, name, mode, state, pos, dur, vol, muted, video_id, at }`。15 秒沒心跳 `online:false`、`state:'offline'`；播放中的 `pos` 依心跳後經過時間推算。

### POST /api/admin/orders/songs/remote
KTV 遙控。body `{ cmd, arg }`，`cmd` 為 `play`、`pause`、`volume`（`arg` 0–100）、`mute`、`unmute`、`restart`（重唱）、`sfx`（`arg` 為 `applause|cheer|wow|laugh|drumroll`）、`sfx_stop`。指令存 `site_content.ktv_live`（最近 20 筆、30 秒有效），播放裝置下次心跳執行。回同 `GET …/songs/live`。不支援的指令 400。

### POST /api/admin/orders/songs/beat
KTV 播放裝置心跳（約每 2 秒）。body `{ device, name, mode, state, pos, dur, vol, muted, video_id, ack }`；`device` 不是目前指定的播放裝置回 409。回 `{ cmds, seq }`：`ack` 之後尚未執行的遙控指令。

### GET /api/admin/orders/songs/stats
KTV 統計。query `from`、`to`（營業日，預設近 7 天，最多 93 天）。回 `{ from, to, count, amount, days:[{day,count,amount}], tables:[{table,count,amount}], songs:[{video_id,title,count}], popular }`：只算已結帳、未作廢訂單中的點歌品項（`cat:'SONG'`）；`popular` 為店內累計點播排行。

### POST /api/admin/orders/songs/playlist/import
匯入預設歌單。body `{ playlist, mode }`；`playlist` 為 YouTube 播放清單網址或 ID，`mode:'append'` 接在現有歌單後，否則整份取代；帶 `schedule:{ name, days, start, end }` 則改為新增一個時段歌單（格式錯 400）。只匯入可嵌入的影片，回 `imported` 筆數。

### GET /api/admin/orders/songs/youtube/playlists
列出已綁定 YouTube 帳號的播放清單 `{ playlists:[{ id, title, count }] }`。未綁定 409。

### POST /api/admin/orders/songs/youtube/connect
綁定 YouTube 帳號。body `{ redirect }`（授權後回到的 POS 網址）。回 `{ url }`（`/auth/youtube?state=…`），瀏覽器前往後走 Google OAuth（scope `youtube.readonly`、離線存取）。沒有 `GOOGLE_CLIENT_ID`／`SECRET` 回 503。

### DELETE /api/admin/orders/songs/youtube
解除綁定 YouTube 帳號（刪除伺服器端加密保存的 token）。

### GET /auth/youtube
綁定 YouTube 的起點：驗 state、設 `youtube_oauth_state` cookie，轉到 Google 授權頁。

### GET /auth/youtube/callback
Google 授權完成：以授權碼換 token，access／refresh token 以 PII 金鑰加密存 `site_content.song_youtube`（不在公開內容白名單），導回 POS 並帶 `?youtube=connected|cancelled|failed`。redirect URI `https://www.emoji.tw/auth/youtube/callback` 須在 Google Cloud Console 的 OAuth client 登記，並啟用 YouTube Data API v3。

### GET /api/service-calls
呼叫服務（客人端）。query `s`、`k`（桌邊單次 QR）。回 `{ kinds:[{id,zh,en,ja}], open:[{id,kind,note,at}], recent_done:[{id,kind,done_at}], cooldown }`：只含本桌；`recent_done` 為 10 分鐘內處理完的，`cooldown` 為還要等幾秒才能再呼叫。項目：`water` 加水、`utensils` 餐具、`pack` 打包、`clear` 收桌、`other` 其他。狀態存 `site_content.service_calls`。QR 無效 403、桌已結束 409。

### POST /api/service-calls
送出呼叫（客人端，不進購物車、不計價）。body `{ s, k, kind, note?, name? }`；`note` 只在 `kind:'other'` 時保留（40 字內）。同一桌 60 秒內只能呼叫一次，冷卻中回 429 `{ error, wait }`。成功 201 `{ ok, call:{id,kind,at} }`。每 IP 每分鐘 10 次。

### GET /api/admin/orders/service-calls
POS 輪詢未處理的呼叫（每 5 秒）。回 `{ pending:[{id,session_id,table,kind,note,by,at}], kinds }`，依呼叫時間舊到新。已清桌（`table_sessions.status!='open'`）的桌，未處理呼叫在這裡自動結案（`done_by:'清桌'`）。已處理的保留 12 小時。

### POST /api/admin/orders/service-calls/:id/done
店員按「處理」結案，記 `done_at`／`done_by`（登入者或 PIN 員工）。已處理過的重複按回原資料（兩台同時按不報錯）；找不到 404。記入 POS 操作紀錄「處理客人呼叫服務」。

### POST /api/admin/orders/ctbc-alerts/sync

停用（2026-11-06）：一律回 `{ ok:true, skipped:'server-loop' }`，只為相容尚未重新整理的舊版 POS 頁。收款同步改由官網服務的伺服器端單一迴圈（`payWatchLoop`）負責：同步今天（營業日）的中信行動刷卡交易進 `ctbc_transactions`，做完等 1 秒再做下一輪；用常駐登入的中信 mPOS 後台分頁；只在有開帳（任一品牌有未關的帳，前一營業日以前的舊帳不算）時跑，沒開帳就關掉常駐瀏覽器、每 10 秒再檢查，關帳後的交易由排程 `ctbc-recent` 補上；排程同步中跳過；登入失敗退避 60 秒、帳密錯誤退避 10 分鐘；不改日結的同步狀態。後台服務（SERVICE_ROLE=admin）與 Railway 不跑。

### GET /api/admin/orders/ctbc-alerts

POS 中信刷卡收款通知：回最近 `lookback` 分鐘（預設 60、上限 720）同步進來的中信交易 `{ alerts:[{ id, type, type_label, amount, paid_at, day, time, card_last4, auth_code, terminal_id, device_user, note, venue, venue_label }], recent:[同欄位], synced_at }`；`recent`＝最近 `hours` 小時（預設 8、1–24）的交易，新到舊、最多 50 筆，給彈窗輪播。失敗／拒絕的交易不列；店別依交易時間＋當天開關帳歸屬，品牌 POS 只看自己的（`venue`）。

### POST /api/admin/orders/linepay-alerts/sync
停用（2026-11-06）：一律回 `{ ok:true, skipped:'server-loop' }`，只為相容尚未重新整理的舊版 POS 頁。收款同步改由官網服務的伺服器端單一迴圈（`payWatchLoop`）負責：同步今天（營業日）的 LINE Pay 後台交易進 `linepay_transactions`，做完等 1 秒再做下一輪；用常駐登入的後台分頁；只在有開帳時跑，沒開帳就關掉常駐瀏覽器、每 10 秒再檢查，關帳後的交易由排程 `linepay-recent` 補上；排程同步中跳過；失敗退避 60 秒；不改日結的同步狀態。

### GET /api/admin/orders/linepay-alerts
POS 收款通知（背景讀取，讀完等 1 秒再讀；只讀資料庫，不觸發同步）。query `lookback`（分鐘，預設 60、5–720）、`hours`（預設 8、1–24）、`venue`（POS 自動帶）。回 `{ alerts:[{id,type,type_label,amount,paid_at,time,day,method,method_label,card_last4,confirm_no,order_no,origin_id,venue,venue_label,synced_at}], recent:[同欄位], synced_at }`（`recent`＝最近 hours 小時的交易，新到舊、最多 50 筆，彈窗輪播用）：最近 lookback 分鐘內從 LINE Pay 商家後台同步進來的實收（退款金額為負），店別依交易時間與當天開關帳歸屬，品牌 POS 只回自己的。資料由伺服器端收款同步迴圈（同步完等 1 秒）產生。POS 以 `public/pos-linepay-alert.js` 跳出彈窗，店員按「我知道了」才關閉（每台裝置各自記錄已讀）。

### POST /api/order-feedback
桌邊點餐意見回饋（客人端）。body `{ s, k, kind, text, rating?, name?, lang? }`；`kind` 為 `app` 點餐操作、`food` 餐點飲品、`service` 服務、`space` 環境、`other` 其他；`text` 2–500 字；`rating` 1–5 或省略。存 `order_feedback` 表，不進帳、不通知 POS。不限筆數。QR 無效 403、桌已結束 409。成功 201 `{ ok, id }`。

### POST /api/me/feedback
會員 App 意見回饋。需以個人會員登入；body `{ kind, text, rating?, lang? }`，欄位規則同桌邊點餐回饋：`kind` 為 `app`、`food`、`service`、`space`、`other`，`text` 2–500 字，`rating` 為 1–5 或省略。不限筆數。成功 201 `{ ok:true }`；資料存 `member_feedback`，由 POS「設定 → 回饋」以來源「會員 App」一併查看。

### POST /api/me/feedback
會員 App 意見回饋。需以個人會員登入；body `{ kind, text, rating?, lang? }`，欄位規則同桌邊點餐回饋：`kind` 為 `app`、`food`、`service`、`space`、`other`，`text` 2–500 字，`rating` 為 1–5 或省略。每帳號每小時最多 5 筆。成功 201 `{ ok:true }`；資料存 `member_feedback`，由 POS「設定 → 回饋」以來源「會員 App」一併查看。

### GET /api/admin/orders/feedback
POS「設定 → 回饋」。query `from`、`to`（YYYY-MM-DD，台北時間，皆可省略）。回 `{ feedback:[{id,source,table_no,kind,rating,text,name,lang,created_at}], kinds, count, avg_rating }`，包含桌邊點餐與會員 App 回饋，新到舊最多 500 筆。

### GET /api/me/bug-reports
大家來找碴（會員 App）。回登入會員自己的回報 `{ reports:[{id,kind,location,text,photos,status,review_note,created_at,reviewed_at}], points, pending, kinds }`，新到舊最多 100 筆。`points`＝認可件數；每認可一件已加 1 點到會員點數（`yan_ledger` grant，`ref_type=bug`），取消認可會沖回。非會員身分 403。

### POST /api/me/bug-reports
送出回報（multipart/form-data）。欄位 `kind`（`unfinished` 還沒完成、`ux` 體驗不好、`better` 可以更好）、`location`（必填，60 字內）、`text`（500 字內）、`lang`，檔案欄位 `photos` 0–4 張（JPEG／PNG／WebP，每張 8 MB 內，以檔頭驗證）。照片或說明（≥2 字）至少要有一項。照片存物件儲存（`igPublisher.uploadAsset`，失敗才落 `uploads/bugs/`）。每位會員 24 小時內最多 40 筆（429），每 IP 每分鐘 20 次。成功 201 `{ ok, id, photos }`。

### GET /api/admin/bug-reports
POS「設定 → 找碴」。query `from`、`to`（YYYY-MM-DD，台北時間，皆可省略）。回 `{ reports:[…含 user_id,user_name,reviewed_by], kinds, statuses, counts, count, leaderboard:[{user_id,name,points}] }`，新到舊最多 500 筆；排行依認可件數，同分先達成者在前。

### POST /api/admin/bug-reports/:id/review
審核一筆回報。body `{ status, note? }`，`status` 為 `pending` 待審核、`accepted` 認可（＝會員點數 +1，寫 `yan_ledger` grant `ref_type=bug`；改回其他狀態會以 `void_earn` 沖回，再認可重新給點）、`rejected` 不認可、`duplicate` 重複；`note` 200 字內，會顯示在會員 App。可重複改判，狀態沒變不會重複給點。回 `{ ok, report, user_points, balance }`（`user_points`＝認可件數，`balance`＝會員點數可用餘額）。找不到 404。

### GET /api/tips
打賞（客人端）設定。query `s`、`k`（桌邊單次 QR）。回 `{ enabled, performer, presets:[金額], max, sounds:[{id,zh,en,ja}] }`。設定存 `site_content.tip_settings`（預設關閉）。QR 無效 403、桌已結束 409。

### POST /api/tips
客人送出打賞（**待店員確認**，還沒掛帳、不播音效）。body `{ s, k, guest, by?, amount, sfx }`；`amount` 為 1–`max` 的整數（預設上限 10,000），`sfx` 不在白名單時用 `applause`。建立 `site_content.tip_events` 一筆 `status:'pending'`；同桌同時最多 3 筆待確認（429）。成功 201 `{ ok, id, status, amount, sfx, performer }`。`GET /api/tips` 另回 `requests:[{id,status,amount,sfx,at}]`（本桌最近 5 筆）。未開放／非營業時段 423；每 IP 每分鐘 20 次。

### GET /api/admin/orders/tips/events
POS 每 5 秒輪詢。回 `{ pending:[{id,session_id,table,by,amount,sfx,performer,at}], events:[已確認…] }`。`pending` 顯示在 POS 右上角「打賞待確認」（新的一筆響鈴）；已清桌的待確認自動結案（`rejected`，`decided_by:'清桌'`）。新出現的已確認事件：各台跳通知，只有點歌播放裝置那台播 `/sfx/<sfx>.mp3`（沒指定播放裝置就不出聲）。

### POST /api/admin/orders/tips/:id/confirm
店員確認：在這桌加一行 `cat:'TIP'`、`item_id:'tip'`、`tip:{id,sfx,performer}`（已送出、已完成：不上出餐看板與出餐單、客人不能刪），狀態改 `confirmed`。已清桌 409；已處理過的重複按回原狀態；找不到 404。

### POST /api/admin/orders/tips/:id/reject
店員不收：狀態改 `rejected`，不掛帳、不播音效。

**打賞是代收轉付**：結帳時 `payer.tip_amount` 記打賞金額，`amount` 為實收（含打賞）；日結 `amount`（營收）與分析營收扣除打賞，另回 `tip_amount`／`tip_count` 與 `collected`（收款總額，關帳對帳用）；ezPay 發票排除打賞行並扣除金額（整張只有打賞則不開）；整單折扣、服務費、低消、會員點數都不計打賞。

### GET /api/admin/orders/tips
打賞設定與統計。query `from`、`to`（營業日，依開帳日認列，預設近 7 天，最多 93 天）。回 `{ settings, sounds, pay_methods, pending_unpaid_bills, total, count, paid, unpaid, by_performer:[{performer,amount,count,paid,unpaid}], tips:[…], payouts:[…] }`：`total` 為期間已結帳的打賞（作廢單、已取消品項不算），`paid` 為期間支付給表演者，`unpaid`／`by_performer[].unpaid` 為全部期間已收減已付；`pending_unpaid_bills` 為還掛在開著的桌上、尚未結帳的打賞。

### POST /api/admin/orders/tips/settings
改打賞設定。body 可含 `enabled`（boolean）、`performer`（30 字）、`presets`（陣列或逗號分隔，1–max 的整數，最多 6 個）、`max`（1–10000）。記入 POS 操作紀錄。

### POST /api/admin/orders/tips/payouts
登記支付給表演者（超管直接過，其餘帶 `X-Manager-Pin` 店長識別碼）。body `{ performer, amount, method:'cash'|'transfer'|'other', note? }`。`cash` 會同時在目前開著的帳本記一筆 `pos_cash_moves` 臨時支出（沒開帳回 409）。紀錄存 `site_content.tip_payouts`。成功 201 `{ ok, payout:{id,performer,amount,method,note,by,cash_move,at} }`。

### GET /api/admin/menu/items
菜單內容（編輯用，KK 11/15）。回 `{ can_edit, cats, venues, items:[{ id, venue, cat, zh, en, ja, ko, price, emo, member_price, points, note, note_en, note_ja, note_ko, image, published, pos_only, custom_price, alcohol, sort, available_from, available_to, hours_from, hours_to, display_cat, combo_only, combo_text, options_text, options_i18n, auto_options, sold_out, stock_left, shared }] }`。`options_text`＝自訂選項（每行「名稱：選項、選項+加價」）。`options_i18n` 包含各組的中文 `label`、各選項的中文 `choices[].zh` 和已填寫的 `en`、`ja`、`ko`。加價保留在 `options_text`。`auto_options`＝是否套系統預設選項（冰熱／冰塊／飯量／麵量／甜點上餐時間）。品牌帳號只看自己品牌，可帶 `?venue=`；書籍預設不列（`?books=1` 才列）。`can_edit`＝目前登入者能不能改：Email 管理員／品牌帳號為 true；POS 用 4 位數識別碼登入的員工，職稱含「內容管理員」或「店長」才是 true。

內容管理員 Email（系統設定 `CONTENT_MANAGER_EMAILS`，逗號分隔，KK 11/22）：該 Email 的會員登入 token（含遊遊愛馬仕 OAuth 服務帳號換到的 token）可呼叫 `/api/admin/menu/items*`（查詢、新增、修改、照片），範圍四品牌，其他後台 API 仍回 403。

### POST /api/admin/menu/items
新增菜單品項（內容管理員）。body `{ zh（必填）, cat, price, emo, points, en, ja, ko, note, note_en, note_ja, note_ko, published, sort, available_from, available_to, hours_from, hours_to, display_cat, combo_only, alcohol, pos_only, custom_price, combo_text, options_text, auto_options, venue }`。`hours_from`／`hours_to`＝每日供應時段（台北時間 HH:MM，KK 11/22）：`hours_from` 起開放、`hours_to` 起停售、隔天自動恢復；兩個要同時給、不可相同，都給空字串＝不限，可跨午夜。`display_cat`＝顯示分類（KK 11/23）：只改官網、點餐頁、App、POS 的菜單分組與排序（例：`COMBO` 排進套餐區），計價、選項、出餐站、低消、會員價仍依 `cat`；空字串＝同 `cat`，套餐／商店／書籍／空間方案不適用。時段外客人掃碼點餐看不到、加點／送單／線上付款與 POS 加點／送單都回 409。`options_text`＝自訂選項（KK 11/18）：每行一組「辣度：不辣、小辣、大辣」「加料：不加、加蛋+20」，第一個為預設；名稱最多 6 字、每組 2–12 個選項、最多 6 組，看不懂的行回 400；客人與 POS 點餐時單選，加價由伺服器依備註計算（會員價只折本價），套餐不適用。`auto_options:false`＝不套系統預設選項。品牌帳號固定新增到自己品牌（`venue` 只有言文字管理員要帶）；新增預設不上架。不能新增書籍（走約書旅書冊）。POS 識別碼登入的員工職稱要含「內容管理員」或「店長」，否則 403 `need_content_role`；POS MCP 依已綁定員工的現職判斷。回 `{ ok, created:true, item }`，官網快取立即失效，記入 POS 操作紀錄。 `combo_only:true`＝只當套餐內容（不單獨出現在菜單與 POS 加點格，套餐照樣選得到）；`combo_text` 的選擇欄可寫「不加購」（不出品項、不加價，例「飲品：不加購、美式咖啡+80」）。

### PATCH /api/admin/menu/items/:id
修改菜單品項（內容管理員，部分更新：只改有帶的欄位）。欄位同新增；估清、剩餘份數不會被這支改到（用 `/menu/sold-out`、`/menu/stock`）。只能改自己品牌的品項。權限同新增。回 `{ ok, created:false, item }`。

更新既有自訂選項的外文可傳 `{"options_i18n":[{"label":"加料","en":"Extras","choices":[{"zh":"加蛋","en":"Add egg","ja":"卵を追加","ko":"달걀 추가"}]}]}`。依原中文群組名稱和選項名稱核對。只更新所填的譯文，保留中文、加價、順序與其他選項。使用 `options_i18n` 時只能同時更新品名與說明的外文欄位。客人點餐透過 `GET /api/public` 讀取 `content.menu`，每個品項的 `options` 群組和 `choices` 保留已填寫的 `en`、`ja`、`ko`。

### POST /api/admin/menu/items/translations
一次更新同品牌 1 至 20 款既有品項的外文，權限同修改單筆品項。店長與內容管理員先用 `pos_menu_items` 查詢，再以 `pos_menu_save` 只傳 `translations`。個人 MCP 沿用本人的門市授權，不必提供識別碼。可管理多個品牌的 API 帳號需另指定 `venue`。

```json
{"translations":[{"id":"tea","source_zh":"蜂蜜紅茶","en":"Honey Black Tea","ja":"はちみつ紅茶","ko":"꿀 홍차"},{"id":"toast","source_zh":"吐司","options_i18n":[{"label":"加料","en":"Extras","choices":[{"zh":"加蛋","en":"Add egg"}]}]}]}
```

每項必填 `id` 與目前的中文品名 `source_zh`。只可修改 `en`、`ja`、`ko`、`note_en`、`note_ja`、`note_ko` 與 `options_i18n`，不可混用單筆欄位。每項至少提供一個非空白譯文。品名、選項和群組上限 80 字，介紹上限 600 字。若中文品名、群組或選項與現況不符，請重新讀取。任何一項失敗則整批不變，成功時回 `{ ok:true, count, items }`，包含每個品項更新後的欄位。

### POST /api/admin/menu/items/:id/photo
更新菜單照片（內容管理員）。三擇一：multipart `file`、JSON `{ image_base64 }`（可含 `data:image/...;base64,` 前綴）、JSON `{ image_url }`（https，伺服器下載；擋內部網路、最多轉址 3 次、10 秒）。只收 JPEG／PNG／WebP、5MB 以下，以檔頭判斷格式。存到物件儲存（`/ig-media/assets/menu-*`）後寫回品項 `image`，回 `{ ok, item }`。權限同新增。

### POST /api/admin/menu/sold-out
估清快速鍵。body `{ item_id, sold_out: boolean }`。只改該品項的 `sold_out`（記營業日），不覆蓋其他欄位；當個營業日結束（翌日 03:00）自動恢復。估清或恢復供應都會一併清除剩餘份數。品牌子帳號只能估清自己店別（403）。

### GET /api/admin/menu/materials
原物料估清清單。回 `{ business_day, materials:[{ id, name, kind, venue, category, sold_out, menu:[{id,zh}] }] }`：只列配方（含備料 bom 遞迴）有用到、且對應已發布品項的庫存品項；`sold_out` 為今天（營業日）是否估清中。品牌子帳號只看自己店別（可帶 `?venue=`）。

### POST /api/admin/menu/material-sold-out
原物料估清。body `{ inv_id, sold_out: boolean }`。估清時把配方用到這個原物料的已發布品項設為今日估清，品項記 `sold_out_by`（原物料 id 陣列）；已手動估清的品項不動。恢復時只拿掉這個原物料，沒有其他原因才恢復供應。套餐選項對應的單品估清後，該選項不能選；任一選擇欄都沒得選時整個套餐視同售完。狀態存 `site_content.material_sold_out`，翌日 03:00 失效。品牌子帳號只能改自己店別的品項。回 `{ ok, inv_id, name, sold_out, changed:[品項 id] }`。

### POST /api/admin/menu/stock
剩餘份數。body `{ item_id, left: 0–9999 | null }`。設定今天（營業日）還能賣幾份，存在品項的 `stock_day`／`stock_left`，同時解除今日估清；`left:null` 取消限量。客人送單（含套餐選項）與櫃檯先結後做的結帳時自動扣，扣到 0 即視同今日估清；已送單、尚未出餐的品項被作廢會回補。客人端加點超過剩餘份數回 409；櫃檯加點不擋、最少扣到 0。翌日 03:00 自動失效回到不限量。後台整份菜單存檔（`POST /api/admin/content` key=menu）一律沿用資料庫現值的 `sold_out`／`stock_day`／`stock_left`。品牌子帳號只能設定自己店別（403）。回 `{ ok, item_id, stock_day, stock_left }`。

### GET /api/admin/menu/books
約書旅書冊（KK 11/11）：列出菜單裡所有書籍品項（`venue:'REST'`、`cat:'BOOK'`，含 `isbn`／`author`／`publisher`／`list_price`／`price`／`stock_left`）。回 `{ books[], count, copies, csv }`。只有超管與約書旅帳號可用（其他品牌 403）。

### GET /api/admin/menu/books/lookup
用 ISBN 查書目與八家書店的詳細資料。query `isbn=`（13 碼 978／979 或 10 碼，自動轉 13 碼、驗檢查碼）。已在書冊回 `existing`；否則依序查國家圖書館 ISBN 書號中心（臺灣出版品，含定價）→ openBD（日本出版流通書誌，常含日圓定價）→ 日本國立國會圖書館 NDL Search → Google Books（跨國補查）。同一次請求附帶 `retail`（與 `/api/admin/menu/books/stores` 相同格式），供後台直接顯示各書店售價／庫存／商品連結；查不到書目時以有紙本版本的書店資料補書名、作者、出版社與紙本定價，註明 `source:'store'` 與 `source_name`，不從電子書／二手書帶入定價。書目有資料但沒有臺幣定價時可用書店紙本定價補值（`price_source:'stores'`），外幣參考價不自動換算。回 `{ isbn, existing, book, retail }`，完全查不到時 `book.found=false`，單一書店失敗不阻斷查書。

### GET /api/admin/menu/books/stores
約書旅書店比價（KK 11/12）：同一個 ISBN 到臺灣八家書店查「現在賣多少、有沒有貨」，統一格式回來。query `isbn=`（同 lookup 的格式規則）、`title=`（書名，Yahoo 購物中心搜不到 ISBN，要用書名搜再以商品的 ISBN 標籤比對）。回 `{ isbn, title, stores:[{ key, name, url, status:'ok'|'none'|'blocked'|'error', note, error, ms, offers:[{ title, format:'paper'|'ebook'|'used', list_price, price, in_stock:true|false|null, url, author, publisher, pub_date, binding, seller }] }], best:{ store, key, price, in_stock, url }|null, list_price, checked_at, cached }`。`stores` 依後台顯示順序：博客來、金石堂、誠品、讀冊 TAAZE、三民、讀墨 Readmoo、樂天 Kobo、Yahoo 購物中心；金石堂／誠品／讀冊／三民／Yahoo 由伺服器讀公開搜尋結果（每家一個請求、10 秒逾時、並行），博客來／讀墨／Kobo 以 WAF 阻擋程式查詢，回 `status:'blocked'` 並給站內搜尋連結由店員另開分頁。每家每種版本只留最便宜 2 筆；`best` 是各家有貨（或不確定）紙本中最低售價，`list_price` 是各家回報的最高定價。同一本 10 分鐘內重查回快取（`cached:true`）。只有超管與約書旅帳號可用。

### POST /api/admin/menu/books
造冊／補本數／修改。body `{ isbn, title, author, publisher, list_price, price, qty, published, mode:'add'|'set' }`。同 ISBN 已在冊：`mode:'add'`（預設）把本數加上 `qty`，`'set'` 直接改成 `qty`；否則新增約書旅書籍品項。寫進同一份菜單（鎖 menu 列），約書旅 POS 立即可加點結帳；售出時 `stock_left` 自動扣、作廢回補，不隨營業日歸零，扣到 0 視同售完。回 `{ ok, created, book }`。

### DELETE /api/admin/menu/books/:id
從書冊刪除一本書（POS 同步下架；已結帳紀錄不受影響）。回 `{ ok }`。

### GET /api/admin/orders/history
查單：某營業日全部的單（含作廢），最新在前。營業日依開帳日認列（KK 12/19）：付款時間落在該品牌某本帳的開帳～關帳之間就算那本帳的 `day`，不在任何帳內才用 03:00 換日，與日結同口徑。query `day=YYYY-MM-DD`（預設＝該品牌開著的帳本日；全品牌或沒開帳時用 03:00 營業日）、`q=`（桌號／金額／發票號碼／單號尾碼，不分大小寫）、`venue=`。每張單附 `stations`（分站明細）供重印出餐單。回 `{ day, orders[], count }`。品牌子帳號只看自己店別的單。 每張單另附 `can_void`（可作廢）與 `can_edit`（原帳本未關，可改付款方式）。

### GET /api/admin/exec
高管總覽（admin 首頁）。不分品牌，一次回所有品牌今天的營運狀態與挑出的問題；只給言文字管理員（品牌子帳號 403）。回 `{ generated_at, day, brands[]{venue,label,active,hours_open,today,yesterday,last_week（各 {amount,orders,collected,voided,void_amount,by_method}；last_week＝上週同一天同時段）,register{state:none|open|closed,opened_at,closed_at,diff,count},tables{open,unpaid_amount},staff[]{name,start,end,in},reservations{count,people},sold_out[]}, issues[]{level:high|mid|low,area,brand,brand_label,title,detail,href}, counts{high,mid,low}, checks[]{area,label}（沒發現問題的檢查項目）, events[], on_duty[] }`。判斷規則與門檻在 `lib/exec-board.js`：前幾天的帳沒關、關帳短溢、打烊未關帳、有營收沒開帳、LINE Pay／中信對帳差額或同步失敗、出餐單卡在佇列、等出餐 20／40 分鐘、開桌過久未結、呼叫服務沒人處理、點餐暫停、忘記下班打卡、班表開始未打卡、庫存負數或低於安全量、訂位未確認、場地申請待審、近期活動仍是草稿、IG 發佈失敗或排程過期、低分回饋、找碴待審。任一資料來源讀取失敗會以 low 等級列出，不會靜默略過。

### GET /api/admin/sales
日結報表。query `day=YYYY-MM-DD`（營業日，依開帳日認列：訂單與 LINE Pay／中信實收都看交易時間落在哪本帳；預設＝該品牌開著的帳本日）、`venue=`。回 `{ day, orders, amount, by_method{}, by_hour{}, items[]{zh,venue,qty,amount}, voided, void_amount, discount_amount, discount_count, comp_count, redeem_points, redeem_count, redeem_value, csv[][], linepay }`；`redeem_points / redeem_count / redeem_value` 為點數兌換的點數合計、單數與折抵原價合計（像折扣一樣另列，CSV 該品項標「點數兌換 N 點，折抵 NT$X」）；`amount` 為折扣後實收，`discount_amount / discount_count` 為整單折扣合計與單數，`comp_count` 為贈送件數。現金對帳走開關帳（見 `/api/admin/registers`），舊的交班結算已移除。`csv` 為每品項一列的明細（表頭：營業日、付款時間、桌號、品項、數量、單價、小計、付款方式、會員價、發票狀態、發票號碼、狀態、作廢原因），整單折扣另列一列負數讓小計欄加總＝營收，贈送品項名稱後綴「（贈送：原因）」。作廢的單不計營收。
`linepay` 為 LINE Pay 對帳：`{ configured, synced_at, pos:{count,amount}（POS 登記為 LINE Pay 的成立單）, linepay:{count,amount,refunds,refund_amount,by_method{}}（LINE Pay 商家後台同日實收，退款已扣）, diff（實收－POS 登記；>0 漏登或登成其他方式，<0 登了但沒收到）, by_venue{CAFE,BAR}（各店 `{label,pos:{count,amount},linepay:{count,amount},diff}`）, rows[]（當日每筆實收：id,type,amount,paid_at,method,card_last4,confirm_no,order_no,venue,venue_label）, csv[][] }`。LINE Pay 商家後台只有一個商店 ID、交易沒有店別欄位，所以依交易時間歸屬：以當天 `pos_registers` 的開帳～關帳時間判斷是哪一店開著（關帳後一律算下一本帳——客人提早在開帳前付款；最後一本帳關帳後算輪到的另一店：在咖啡→三點水、三點水→在咖啡）；當天沒有開關帳紀錄才退回固定時段：台北 08:00–17:00 為在咖啡（CAFE），17:00 起到隔天凌晨為三點水（BAR）；`?venue=` 與品牌帳號的店別範圍會同時限制 POS 側與 LINE Pay 側。
`ctbc` 為信用卡（中信行動刷卡）對帳：`{ configured, synced_at, sync_error, sync_failed_at, pos:{count,amount}（POS 登記為信用卡的成立單：`ctbc`，含歷史 `taishin`／`card`）, ctbc:{count,amount,refunds,refund_amount}（中信 mPOS 商店管理平台實收，銷售取消／退貨記負數；交易進度為失敗者不計）, diff（中信－POS）, by_venue{CAFE,BAR}（店別依開關帳時間歸屬，同 LINE Pay）, rows[]{id,type,amount,paid_at,card_no,card_last4,auth_code,progress,settle,pay_date,terminal_id,device_user,venue,venue_label,type_label}, csv }`。2026-10-29 起取代台新手機付手填對帳。

### GET /api/admin/accounting
會計對帳報表（admin「會計對帳」分頁，KK 11/15）。只給言文字管理員（品牌子帳號 403）。query `from`、`to`（營業日 YYYY-MM-DD，含頭尾；預設本月 1 日～今天，最多 93 天，超過回 400）。單的營業日依開帳日認列（同 `/api/admin/sales` 的 `ordersOfDay`，跨區間版 `ordersOfLedgerRange`），LINE Pay／中信交易依 03:00 換日並以當日開關帳歸屬店別（同日結）。營收不含打賞（代收轉付）、作廢不計；稅額以含稅金額 ÷1.05 拆（同 `ezpay-invoice.taxIncluded`）。法人：`FNB`＝言文字股份有限公司（CAFE＋BAR）、`SPACE`＝遊遊股份有限公司（STAY＋REST），沿用 `pos-payment-methods.GROUP_OF`。回 `{ from, to, days, rows[]{day,venue,venue_label,entity,entity_label,orders,amount,collected,service,discount,tip,voided,void_amount,by_method{},invoice_count,invoice_amount,invoice_tax,uninvoiced,invoice_failed,invoice_pending,register（closed|open|none）,registers,cash_diff,linepay_pos,linepay_actual,ctbc_pos,ctbc_actual,hub_orders,hub_amount（聚落桌單數／營收）}, by_venue{}, by_entity{FNB|SPACE:{…,label,venues[]}}, total, methods[], method_labels{}, issues[]{level,day,venue,text}, csv:{ daily[][]（逐日＋品牌小計＋法人合計）, invoices[][]（逐筆單：桌號、是否聚落桌、實收、打賞、營收、未稅、稅額、付款方式、發票狀態／號碼／金額／買方統編）, linepay[][], ctbc[][] } }`。`issues` 列出：有單無帳本、帳本未關帳（暫計）、現金短溢、LINE Pay／中信與 POS 差額、發票開立失敗／待補開。

### GET /api/admin/analytics
銷量／客群分析（POS「銷量」「客群」分頁；不改動既有日結帳務）。query `from=YYYY-MM-DD`、`to=YYYY-MM-DD`（營業日區間，含頭尾，營業日依開帳日認列；預設 `to`＝該品牌開著的帳本日、`from`＝6 天前，最長 93 天）、`venue=`。作廢單不計。回 `{ from, to, orders, amount, qty, avg_ticket, avg_items, by_day[]{day,orders,amount}, by_hour{HH:{orders,amount}}（依開桌時間 `table_sessions.created_at`，後結帳；對不到桌次才用付款時間）, by_weekday{0–6:{orders,amount,days,by_hour{HH:{orders,amount}}}}（以營業日算星期，0＝日；`days`＝該星期有付款單的營業日數，日均＝amount÷days）, by_method{code:{orders,amount}}, items[]{id,zh,cat,venue,qty,amount,orders}（依數量排序）, categories[]{cat,qty,amount}, customers:{ member:{orders,amount}, guest:{…}, takeout:{…}, dinein:{…}, qr:{…}（桌邊 QR 自助點餐的單）, counter:{…}, unique_members, repeat_members（區間內 ≥2 單）, new_members（第一張成立單落在區間內）, member_avg_ticket, guest_avg_ticket } }`。會員單＝結帳有帶會員或套聚落價；外帶＝桌號 W01–W99。另回 `visitors:{ tables, guests, kids, foreign, recorded_tables, recorded_guests, foreign_rate, by_venue:{CAFE|BAR:{…}}, by_day:[{day,…}] }`：依區間內開桌場次（內用、有 POS 人數）統計來客受眾，店別依開桌時間；`foreign_rate`（%）只用有記外國人數的桌次當分母，沒有則 `null`；`visitors.by_weekday{0–6:{…}}` 同欄位依星期分。另回 `foreign:{ recorded_tables, unrecorded_tables, foreign_tables, foreign_guests, foreign_table_rate, groups:{foreign|local:{tables,guests,foreign,orders,amount,avg_table,avg_guest}}, by_weekday{0–6:{tables,foreign_tables,guests,foreign}}, by_hour{HH:{tables,foreign_tables,foreign}}, by_venue{…}, sources{<key|none>:{orders,amount}}, items[]{id,zh,cat,qty,amount}, local_items[] }`（KK 11/15 外國客分析）：只看有記外國人數的內用桌次，`foreign`＝至少一位外國人的桌、`local`＝0 位；付款單以 `session_id` 對到桌次，營收不含打賞；`sources` 只算外國客桌；`items` 為外國客桌熱銷前 15（依數量）。POS 分析分頁 `/pos/analytics/weekday`（星期）、`/pos/analytics/foreign`（外國客）。品牌子帳號只看自己店別。

### GET /api/admin/registers
開關帳（帳本）。在咖啡（CAFE）與三點水（BAR）共用同一台 POS 與**同一個抽屜帳**：帳本仍以「品牌 × 營業日」記（營收分品牌），但同一營業日同一時間只能有一本開著——在咖啡關帳後三點水才能開帳（反之亦然）。query `day=YYYY-MM-DD`（預設今天的營業日）、`venue=`。回 `{ day, registers[], current:{CAFE, BAR}, active_venue, open_venue, handover, can_open:{CAFE,BAR}, wait:{CAFE,BAR} }`；`open_venue` 為現在開著的品牌（`null`＝沒有）、`handover` 為當日最後一本已關帳的帳 `{ id, venue, keep_cash, closed_at }`（下一本開帳預設承接其留存金）、`wait[venue]` 為該品牌要等誰關帳（空字串＝可以開）——這四個欄位看全店，不受子帳號品牌範圍過濾；`current[venue]` 為該品牌當日最後一本帳（`null`＝還沒開帳），每本含 `opening_cash, cash_sales, cash_in, cash_out, expected`（應有現金＝零用金＋現金營收＋臨時收入－臨時支出）、`moves[]`（臨時收支）、`sales{orders,amount,by_method,voided,void_amount}`、關帳後另有 `counted_cash, diff, keep_cash, take_cash, denominations, close_note, closed_at, closed_by`，以及 `report`（小結單／關帳單資料）。還開著的帳另有 `pending`（當班未結帳，KK 11/7）：`{ tables, amount, service, list:[{ table_no, amount, service, items, unsent, opened_at }] }`＝該品牌開著的桌（規則同關帳擋桌）上還沒結的品項金額，不含取消與打賞、已扣預收抵扣，`service` 為三點水預估服務費（折扣、免收以結帳為準）；已關帳為 `null`。POS 日結帳本卡顯示「已結帳＋未結帳＝當班合計」。另回 `petty_fund`（零用金袋應有底數：在咖啡／三點水 10,000、等等空間／約書旅 3,000，KK 12/1）、`petty_balance`（各品牌零用金袋餘額＝11/17 起始金額＋之後零用金收入－支出；起始在咖啡／三點水 5,000、等等空間／約書旅 KK 代墊 5,000）與 `drawer_float`（錢盒開班現金：在咖啡／三點水 10,000、等等空間／約書旅 1,000），POS 開帳預設帶 `drawer_float`。

### POST /api/admin/registers/open
開帳。body `{ venue:'CAFE'|'BAR', opening_cash?, denominations?:{ "1000":張數, "500":…, "100","50","10","5","1" }, note?, day? }`。零用金可直接填總額或按面額填張數（有填面額就以面額合計為準，並存成 `opening_denominations`）；0 以上整數；都沒填時承接同品牌上一本已關帳的留存金 `keep_cash`（不限營業日，KK 12/19）（沒有上一本就 400）。當日**任何品牌**還有開著的帳就回 409（共用抽屜帳：同品牌→請先關帳；另一品牌→請先把它關帳）；DB 另有部分唯一索引 `pos_registers_open_day_idx (day) WHERE closed_at IS NULL` 兜底。品牌子帳號只能開自己店別（403）。回 `{ ok, id, day, venue, opening_cash, denominations }`（201）。**結帳規則**：`POST /api/admin/orders/sessions/:id/checkout` 會檢查品項所屬品牌當日的帳——已關帳一律 409；未開帳時品牌子帳號 409、言文字管理員放行但回 `warning`。

### GET /api/admin/registers/:id
小結：不關帳，回這本帳目前的現金摘要、營收摘要、臨時收支、`counts[]`（歷次小結點驗，新到舊）、`last_count` 與 `report`（印小結單；還沒關帳時 `counted_cash/diff/counted_at` 取最近一次點驗，沒點驗過為 `null`）。

### POST /api/admin/registers/:id/count
小結點驗：核對目前抽屜現金，**不關帳**、可多次記錄。body `{ counted_cash?, denominations?:{ "1000":3, … }, note? }`，點鈔可填總額或按面額填張數；`diff = counted − expected`，差額非 0 不擋、`note` 選填；關帳後 409。回 `{ ok, id, counted_cash, expected_cash, diff, denominations, note, counted_by, report }`（201），`report` 為帶上這次點驗的小結單。

### POST /api/admin/registers/:id/cash
臨時收支需 `multipart/form-data`：`type:'in'|'out'`, `amount`（正整數）, `reason`（必填）, `receipt`（必拍 JPEG／PNG／WebP，至多 8 MB）。另可帶 `drawer:true`（補錢櫃／開班現金，算進錢櫃應有、不算零用金袋；KK 12/1）；不帶＝零用金袋。先將照片存入媒體儲存，成功才記帳；未附、格式錯誤或儲存失敗均不記帳。關帳後 409。回 `{ ok, id, type, amount, reason, receipt_photo, staff, created_at, venue, day, expected_cash }`（201）；`GET /api/admin/registers` 的 `moves[]` 也含 `receipt_photo`。錢櫃選「臨時收入／支出」會在成功記帳後印憑單並開櫃。列印失敗不重送記帳。

### PATCH /api/admin/registers/:id/cash/:moveId
修改既有收支，`multipart/form-data`：`type`, `amount`, `reason`, `receipt?`；舊紀錄沒有照片時修改必須補拍，已有照片可沿用或替換。只限開帳中、打賞現金支出不得改。回 `{ ok, id, type, amount, reason, receipt_photo, before, staff, created_at, venue, day, expected_cash }`，操作前後寫 POS 紀錄。

### DELETE /api/admin/registers/:id/cash/:moveId
刪除一筆臨時收支（KK 11/7）。限制同修改。回 `{ ok, id, deleted:{type,amount,reason}, expected_cash }`；刪除內容寫入 POS 操作紀錄「刪除臨時收支」。

### POST /api/admin/registers/:id/close
關帳改為逐項日結確認。body `{ counted_cash?, denominations?:{ "1000":3, "500":1, … }, cash_confirmed:true, keep_cash?, note?, accounts:{ code:{actual,confirmed:true,reason?} }, total_reason?, reconciliation_version }`。

- **關帳前要清桌（KK 11/4）**：還有開著的桌（內用、外帶）回 409 `{error, open_tables:[桌號]}`；未到時間的預約取餐與 App 商店未付款單不擋。**只看自家品牌（KK 11/16）**：桌上有未結品項時，只擋有自家未結品項的品牌（共用場域混桌，另一品牌的未結品項不擋本店）；沒有未結品項的空桌／待清桌擋開桌品牌（`posRegister.blockingTables`／`sessionBlocks`）。`GET /api/admin/registers` 另回 `open_tables`，POS 關帳表單據此停用「確認關帳」並列出桌號。
- 先讀 `GET /api/admin/registers`：每本帳的 `reconciliation_accounts` 是伺服器依**該品牌、該營業日**計算的 POS 帳戶金額（歷史 `card`／`taishin` 併入 `ctbc`）；固定 LINE Pay、信用卡（中信）、轉帳，另含啟用的自訂帳戶與當日曾收款的已停用帳戶。即使 POS 為 0，也必須明確填 `actual:0` 並確認；不接受缺漏、未知帳戶、空白、null、布林或非整數金額。
- `reconciliation_version = JSON.stringify([expected,opening_cash,cash_in,cash_out,sales.amount,reconciliation_accounts])`；送出前營收／帳戶變更回 409，須重新載入並確認。舊版只送現金的客戶端不再允許關帳。
- 現金可按面額或總額點鈔；`cash_confirmed:true` 必填。現金差額非 0 時 `note` 必填；每個非現金帳戶 `actual − POS` 非 0 時各自 `reason` 必填，即使差額互抵也不能省略。
- `cash_actual = counted_cash − opening_cash − cash_in + cash_out`。`total_pos` 取伺服器訂單營收原值；`total_actual = cash_actual + 各非現金帳戶實收`。總額不同也可關帳，`total_reason` 選填（各帳戶原因已在逐項核對填寫）。
- 零用金＝開帳金額＋臨時收入－臨時支出；日結須取出所有零用金，`keep_cash` 必須是 0（未傳也預設 0），點鈔不足零用金拒絕關帳。關帳單列營收現金與零用金各自應取額；關帳後獨立印零用金單，連同發票憑證放錢櫃，營收現金與關帳單封袋放保險箱。回傳原現金欄位加 `cash_confirmed, accounts, cash_actual, total_pos, total_actual, total_diff, total_reason, report`。所有核對金額、標籤、原因與總額凍結在 `report` JSON，重印沿用原紀錄，不需新增資料表。舊關帳單仍可重印。

LINE Pay 與中信刷卡同步都依開關帳時間歸屬店別，保留品牌篩選、分店明細與 CSV。兩者保留為參考與原操作，不自動當作逐項已確認實收。關帳後該品牌當日不可再結帳與記臨時收支。

### POST /api/admin/registers/:id/reopen
重開補單：超級管理員，或帶店長識別碼（`X-Manager-Pin`；POS MCP 須綁定店長身分）。關帳紀錄保留，以留存金為零用金另開一本新帳接著記；當日任何品牌還有開著的帳回 409（另一品牌開著時訊息會說要先關誰）。回 `{ ok, id, day, venue, opening_cash }`（201）。

### GET /api/admin/payment-methods
收款帳戶清單（管理員與品牌子帳號皆可讀）。query `venue=`（品牌 POS 自動帶）→ 只回該品牌所屬組的自訂帳戶；不帶＝全部。回 `{ groups:{FNB,SPACE}, payment_methods[]{ code, label, group?, active, builtin } }`。自訂帳戶分兩組共用（KK 11/5）：`FNB`＝在咖啡＋三點水、`SPACE`＝等等空間＋約書旅；內建付款方式（`builtin:true`）全部品牌共用、沒有 `group`。

### POST /api/admin/payment-methods
新增收款帳戶（超級管理員；其他帳號——品牌子帳號、平板員工——須帶 header `X-Manager-Pin`＝在職店長的 4 位數識別碼，錯碼 403 `need_manager_pin:true`，操作紀錄記該店長）。現金／刷卡／LINE Pay／轉帳為內建付款方式，不經這支 API 管理；這裡新增的是額外的自訂收款帳戶（例如街口支付、另一組轉帳帳號），結帳時會一併出現在付款方式選項。body `{ label, group }`（名稱 1–20 字必填；`group` 為 `FNB`｜`SPACE`，必填）；`code` 由系統隨機產生，不可自訂。回 `{ ok, code, label, group, active:true, builtin:false }`（201）。品牌子帳號沒帶店長識別碼時只能讀。

### PATCH /api/admin/payment-methods/:code
改名或停用／恢復一個自訂收款帳戶（權限同 POST：超級管理員，或帶 `X-Manager-Pin` 店長識別碼）；內建付款方式沒有對應的 `:code` 可改。body `{ label? , active? }`，兩者都可選填；`group` 不能改（歷史單據以 code 關聯，要換組就停用後另建）。停用後既有歷史單據的付款方式標籤仍可正常顯示，只是結帳時不再能選它。回 `{ ok, code, label, group, active, builtin:false }`。

### POST /api/admin/cctv/unlock
POS 監視器解鎖（只有店長或管理員能看，KK 11/29）。超級管理員直接通過；其他帳號（品牌子帳號、平板員工）須帶 header `X-Manager-Pin`＝在職店長的 4 位數識別碼，錯碼 403 `need_manager_pin:true`。body `{ venue? }`。通過後寫一筆 POS 操作紀錄「開啟監視器」（記是哪位店長或管理員），回 `{ ok:true, by }`。影像本身由店內 bridge 提供，不經過此 API；前端通過狀態只留在記憶體，離開監視器分頁即失效。限流每分鐘 20 次。

### GET /api/admin/staff
員工名單（排班與打卡用）。員工不綁登入帳號，每位一組不重複的 4 位數識別碼，在共用平板打卡時輸入。query `venue=`。回 `{ staff[]{ id, name, venues（null＝在咖啡與三點水都可）, role, note, active, pin? }, count }`；`pin` 只有言文字管理員看得到，品牌子帳號只看到店別含自己品牌（或不限店別）的員工。停用（`active:false`）的員工排在後面。

### POST /api/admin/staff
新增員工。body `{ name, pin?, venues?:['CAFE'|'BAR'], role?, note? }`。識別碼不填由系統抽一組沒人用的（避開 0000／1234 之類）；自填須 4 位數且未被使用中的員工占用（409）。品牌子帳號只能建自己店別的員工（403）。Email 登入的管理員；員工身分（平板登入或 POS MCP 授權）只有職稱含「店長」可新增，店別鎖自己品牌，且不能新增「店長」職稱（403，店長人事由後台管理員處理）；非店長 403 `need_manager_pin`（KK 12/1）。回 `{ ok, id, name, pin, venues, role, active }`（201）。

### PATCH /api/admin/staff/:id
編輯員工（部分更新）。body `{ name?, pin?, venues?, role?, note?, active? }`；`active:false`＝停用（離職），識別碼釋出可給新人；重新啟用時若原識別碼已被占用回 409，請同時指定新識別碼。店長（識別碼身分）只能改只屬於自己品牌的員工，跨品牌／不限店別的員工、店長本人、改成店長職稱回 403（KK 12/1）。回 `{ ok, id, name, pin?, venues, role, note, active }`。

### POST /api/admin/staff/verify
認人（不是登入）：平板已用品牌管理員帳號登入，這支只是疊一層「現在是誰在操作」，供開桌／結帳記錄經手人，記在 `table_sessions.opened_by_staff_*` 與結帳的 `payer.operator_id/operator_name`。body `{ pin }`。識別碼找不到或停用一律回 404「識別碼不正確」（不透露是否存在），子帳號只認得到自己店別的員工。每台裝置每分鐘最多 12 次（防猜碼，同打卡）。回 `{ ok, id, name }`。

### GET /api/admin/shifts
排班表。query `from=YYYY-MM-DD`（營業日，預設本週一）、`to=`（預設 from＋6 天，最多 93 天）、`venue=`、`staff_id=`。回 `{ from, to, days[], shifts[]{ id, staff_id, name, day, venue, start_time, end_time, minutes, note }, staff[]（在職員工）, csv[][] }`。三點水 18:00–03:00 這種跨日班屬開始那天的營業日。

### POST /api/admin/shifts
排一班。body `{ staff_id, day, venue:'CAFE'|'BAR', start:'HH:MM', end:'HH:MM', note? }`；`end ≤ start` 視為跨日，一班最多 16 小時；同一位員工時間重疊回 409；員工店別不含該店回 400。回 `{ ok, id, staff_id, name, day, venue, start_time, end_time, minutes, note, warnings[] }`（201）。`warnings` 是勞基法提醒（不擋，管理者自行負責）：同一天已有班、與前後班間隔不足 11 小時（第 34 條）、這週已排 5 天（第 36 條）、週正常工時超過 40 小時（第 30 條）、日工時超過 12 小時或月加班超過 46 小時（第 32 條）、這天有排休。

### POST /api/admin/shifts/auto
自動排班。body `{ from?（該週任一天，預設本週）, venue? }`。以週一起 7 天、依「人力需求」（`GET /api/admin/shifts/staffing`）把在職、店別相符、沒排休、加進去不會違反任何上述勞基法規則的員工排進去；人選先挑這週班數少的、再挑總時數少的。既有班保留並算進覆蓋人數，不會重排。回 `{ ok, from, to, added[]{ id, staff_id, name, day, venue, start_time, end_time, minutes, note:'自動排班' }, warnings[]{ day, venue, start, end, needed, filled, message } }`；`warnings` 是排不滿的時段，由管理者手動補人。

### GET /api/admin/shifts/days-off
排休清單。query `from=`（預設本週一）、`to=`（預設 from＋34 天）。回 `{ from, to, days_off[]{ id, staff_id, name, day, note } }`。

### POST /api/admin/shifts/days-off
員工填排休（不能上班的日子）。body `{ staff_id, day, note? }`；日期不可早於今天；同人同日重複填只更新備註。回 `{ ok, id, staff_id, name, day, note, warnings[] }`（201）；那天已有班時 `warnings` 提醒管理者調整。

### DELETE /api/admin/shifts/days-off/:id
取消一筆排休。回 `{ ok, id }`。

### GET /api/admin/shifts/staffing
人力需求（自動排班目標）：各店各時段要幾個人。沒設過回預設（在咖啡 08:00–17:00 一人、三點水 18:00–03:00 一人）。回 `{ staffing[]{ venue, start, end, headcount } }`。

### PUT /api/admin/shifts/staffing
整組覆寫人力需求。body `{ staffing[]{ venue, start, end, headcount:0–9 } }`，最多 20 列；品牌子帳號只能改自己店別的列（其他店別的保留）。回 `{ ok, staffing[] }`。

### DELETE /api/admin/shifts/:id
刪一班；已配對這班的出勤只解除配對、不刪。回 `{ ok, id }`。

### POST /api/admin/attendance/punch
打卡。body `{ pin, type:'in'|'out'|'break_start'|'break_end', venue? }`；品牌 POS 自動鎖登入品牌，總管理員須指定品牌。出勤記實際品牌（`CAFE`／`BAR`／`STAY`／`REST`），上班中不可在另一品牌再打上班卡，須回原品牌打下班卡。以識別碼找人（錯誤一律回 404「識別碼不正確」，不透露是否存在）；`in` 開一筆出勤（同一人已在上班中且未超過 16 小時回 409；超過視為忘了打下班卡，照常開新的一筆並回 `forgot_out:true`），並配對當日最接近的排班算 `late_minutes`；`break_start`／`break_end` 開始／結束休息（要在班上，否則 409；重複開始或不在休息中也 409），休息段存在該筆出勤的 `breaks[]{start,end}`，結束休息未滿 30 分鐘訊息會提醒（勞基法第 35 條：連續工作 4 小時至少休息 30 分鐘）；`out` 補最近一筆未下班的 `clock_out`、算 `minutes`（＝下班－上班－休息）、`break_minutes` 與 `early_minutes`（沒上班卡回 409；休息中直接下班，休息算到下班那一刻）；整班超過 4 小時而休息未滿 30 分鐘回 `break_short:true` 並在訊息提醒管理員確認。每台裝置每分鐘最多 12 次（防猜碼）。回 `{ ok, id, action, name, day, venue:'CAFE'|'BAR'|'STAY'|'REST', at, shift{start,end}|null, late_minutes|early_minutes, minutes?, hours?, break_minutes?, break_short?, message }`（上班 201、其餘 200）。

### POST /api/admin/attendance/makeup
補打卡：現場人員忘了打卡，用自己的識別碼補登（和 `punch` 一樣以識別碼辨識人、錯碼回 404、每台每分鐘 12 次）。body `{ pin, venue?, clock_in?, clock_out?, break_minutes?, reason }`；品牌 POS 自動鎖登入品牌，總管理員須指定品牌。時間是 `YYYY-MM-DDTHH:MM`（一律視為台北時間，也收帶時區的 ISO）。三種：同時給 `clock_in`＋`clock_out`＝補整班（新增一筆已下班出勤，201）；只給 `clock_in`＝補上班卡（目前還在班上，201）；只給 `clock_out`＝替最近一筆沒下班的出勤補下班（沒有未下班的回 409，200）。限制：`reason` 必填（至少 2 字）；只能補已經發生（不可是未來）且 7 天內的時間；單班最長 16 小時；不能和自己既有的出勤重疊（409）；`break_minutes` 為 0 以上整數，工時＝下班－上班－休息。紀錄 `note` 為「補打卡：原因」、`edited_by` 為「補打卡：姓名」，並配對當日最近的排班算 `late_minutes`／`early_minutes`；管理員仍可在 admin 用 PATCH／DELETE 修正。四位數密碼登入的現場人員可用（比照打卡，只能動自己的紀錄）。回 `{ ok, id, mode:'both'|'in'|'out', name, day, venue:'CAFE'|'BAR'|'STAY'|'REST', clock_in?, clock_out, minutes, hours, break_minutes, break_short, message }`。

### GET /api/admin/attendance
出勤紀錄依品牌過濾；品牌帳號只能看本品牌，言文字管理員可看全部。query `from=`／`to=`（營業日，預設最近 7 天，最多 93 天）、`staff_id=`。回 `{ from, to, rows[]{ id, staff_id, name, day, venue:'TTH'|'CAFE'|'BAR'|'STAY'|'REST', shift_id, shift_start, shift_end, clock_in, clock_out, minutes, breaks[], break_minutes, on_break, break_since, continuous_minutes, needs_break, late_minutes, early_minutes, note, edited_by }, working[]（目前還在上班中的，不限區間）, summary[]{ staff_id, name, shifts, minutes, hours, break_minutes, late, open, days }, csv[][] }`；`minutes`／`hours` 已扣休息；上班中的 `continuous_minutes` 是從上班（或上次休息結束）起連續工作幾分鐘，滿 240 分鐘 `needs_break:true`（平板「上班中」名單標紅）。`csv` 為每筆出勤一列（含休息分鐘）＋每人合計（總工時、遲到次數、未打下班卡），直接交會計算時薪。`PATCH /api/admin/attendance/:id` 另可帶 `break_minutes` 修正休息分鐘，工時跟著重算。

### PATCH /api/admin/attendance/:id
修正出勤（補打卡／忘了下班）。body `{ clock_in?, clock_out?（null＝清掉）, note? }`，ISO 時間；下班須晚於上班且一班不超過 24 小時。營業日依新的上班時間重算，記修改人。員工身分（平板登入或 POS MCP 授權）只有職稱含「店長」可修正自己品牌的出勤，且不能改自己的（403）；非店長 403 `need_manager_pin`（KK 12/1）。回 `{ ok, id, day, clock_in, clock_out, minutes, hours, note }`。

### DELETE /api/admin/attendance/:id
刪一筆誤打的出勤。權限同 PATCH（店長可刪自己品牌、不能刪自己的）。回 `{ ok, id }`。

### POST /api/admin/sales/linepay/sync
從 LINE Pay 商家後台抓實收明細寫入 `linepay_transactions`（以交易號碼 upsert）。body 可帶 `{ start, end }`（YYYY-MM-DD，最多 400 天），預設最近 7 天（退款會回補到幾天前的交易）。伺服器背景每 5 分鐘自動抓昨天～今天營業日（正在同步就跳過），每日 04:30（台北）另抓最近 7 天；未設定 `LINEPAY_MERCHANT_ID` / `LINEPAY_MERCHANT_PW` 回 503，正在同步中回 409。回 `{ ok, start, end, count }`。

### POST /api/admin/sales/linepay/import
歷史匯入（僅超級管理員／`ADMIN_API_KEY`）。body `{ rows: [] }`，1–500 筆，每筆為 LINE Pay 後台原始交易物件（含 `transactionSequence`）或已正規化的列（`{ id, type, amount, paid_at, method, ... }`）。回 `{ ok, count, skipped }`。

### POST /api/admin/sales/ctbc/sync
從中信 mPOS 商店管理平台（`mpos.ctbcbank.com:8443`，無查詢 API，以無頭瀏覽器登入、驗證碼由 `lib/ctbc-captcha.js` 辨識）抓交易資料寫入 `ctbc_transactions`（以交易序號 upsert）。body 可帶 `{ start, end }`（YYYY-MM-DD，最多 400 天，依自然月切段查詢），預設最近 7 天。伺服器背景每 15 分鐘抓昨天～今天營業日、每日 04:40 抓最近 7 天；失敗錯誤記在 `ctbc_sync_state`，日結報表 `ctbc.sync_error` 顯示。帳密 `CTBC_MPOS_MERCHANT_ID`／`CTBC_MPOS_USER`／`CTBC_MPOS_PASSWORD`（系統設定可填）；未設定回 503，同步中回 409，中信端錯誤回 502。回 `{ ok, start, end, count }`。


### POST /api/admin/sales/linepay/claim

營業時間外收款歸到本店（KK 11/15）。LINE Pay／中信只有一個商店帳號，交易本身沒有店別；交易當下沒有任何一本帳開著（任一品牌）時，依時間歸屬會猜錯，品牌 POS 可把這筆交易歸到自己店別。店別取自 `posScope`（品牌 POS 自動帶 `venue`），必須是單一店別，否則 400。body `{ id, release? }`：`id`＝交易序號；`release:true`＝本店撤回認領（回到依時間歸屬）。寫入交易表 `claim_venue`／`claimed_by`／`claimed_at`，之後 `/api/admin/sales` 的對帳、`by_venue`、帳戶確認自動帶入、收款彈窗與 CSV 都以 `claim_venue` 為準。body 可帶 `reason`（≤80 字）。交易發生時只有本店開著帳回 409（本來就算本店；只限在咖啡／三點水，等等空間／約書旅不在自動歸屬內，本店開著帳時仍可直接認領）；發生時是別店開著帳（KK 11/15：別店已開帳才發現是本店的）可以改歸，但必填 `reason`，否則 400，原因存 `claim_reason`；在咖啡與三點水帳時段重疊（兩店同時開帳，2026-11-15）時歸屬不確定，任一開著帳的店都可認領，同樣必填 `reason`（規則在 `lib/linepay.claimRule`）。重疊時段未認領的交易在 `/api/admin/sales` 的 `rows[]`／`others[]` 與收款彈窗列帶 `ambiguous:true`、`candidates:['CAFE','BAR']`（`venue` 暫為先開帳的店），兩店品牌頁的 `others` 都會列出、另回 `linepay.ambiguous`／`ctbc.ambiguous`（品牌頁只列本店是候選的，全店頁全列），兩店的收款彈窗都會跳；認領後以 `claim_venue` 為準、`ambiguous` 回 false。已被別店認領回 409；找不到 404。品牌頁另回 `linepay.others`／`ctbc.others`：別店開帳時段、尚未認領的交易。`/api/admin/sales` 的 `linepay.outside`／`ctbc.outside` 列出該營業日營業時間外、尚未認領的交易（不分店別），`rows[].claimed` 標示已認領。寫入 POS 操作紀錄「營業時間外收款歸到本店」。回 `{ ok, id, claim_venue }`。

### POST /api/admin/sales/ctbc/claim

同 `POST /api/admin/sales/linepay/claim`，對象是中信刷卡交易（`ctbc_transactions`）。body `{ id, release?, reason? }`；規則同 LINE Pay：只有本店開帳的時段 409、別店開帳時段或兩店重疊時段必填 reason、已被別店認領 409。回 `{ ok, id, claim_venue }`。
### GET /api/reservations/slots
客人端某天可訂的時段（`/reserve` 與會員 App 換日期時呼叫；免登入）。query `date=YYYY-MM-DD`。回 `{ ok, date, slots[] }`（`'HH:MM'`，沒設定＝全部 30 分鐘時段）。依 `GET /api/admin/reservation-hours` 的設定：特定日期優先於每週設定，空陣列＝該日公休。客席上限：全店 17 桌、每桌 2 人，每筆訂位佔 ceil(人數/2) 桌、用餐 2 小時（在咖啡截到 17:00）；前後兩小時內已無空桌的時段不列，另回 `tables_left:{'HH:MM':剩餘桌數}` 與 `seats_per_table`。`POST /api/reservations`、`/api/me/reservations`、`/api/admin/reservations`（含 PATCH 改時段／人數）桌數不足回 409。活動與包場（KK 12/27，`lib/resv-occupancy.js`）：一樓公開活動依人數扣桌（ceil(人數/2)，人數不明以 20 人計）；一樓私人包場（已通過或已付款）整段不能訂，上述四條訂位路徑（含櫃檯登記）回 409 包場訊息。`Cache-Control: no-store`；每 IP 每小時 300 次。

### GET /api/admin/reservation-hours
可訂位時間設定：`{ ok, all[], weekly:{ "0".."6": slots[] }, dates:{ "YYYY-MM-DD": slots[] } }`（`0`＝週日）。沒列出的星期／日期＝全天開放。

### GET /api/admin/inventory
POS 庫存（`/pos/inventory`）。query `venue=`。回 `{ items[], recipes{菜單品項id:[{inv_id,qty}]}, low }`。`items` 每筆 `{ id, name, kind:'raw'|'prep', unit, venue:'TTH'|'CAFE'|'BAR', category, safety_qty, batch_yield, bom[{inv_id,qty}], qty, avg_cost, note, active, updated_at }`；`kind='prep'` 是備料（醬料、糖漿、高湯等店內做好的半成品），`bom` 是做一批（`batch_yield` 單位）用掉的原物料。`venue='TTH'` 為兩店共用，品牌子帳號看得到共用＋自己店別。低於安全量（`qty<=safety_qty` 且 `safety_qty>0`）的排前面，`low` 為件數。庫存可為負數。

### POST /api/admin/inventory/items
新增庫存品項。body `{ name, kind, unit, venue?, category?, safety_qty?, batch_yield?（備料必填，>0）, bom?（備料每批配方 [{inv_id,qty}]）, note?, operator_id }`。`operator_id` 必填（4 位數識別碼認人後的員工 id，否則 400）。同店別同名 409；子帳號只能建共用或自己店別（403）。回 201 `{ ok, item }`。

### PATCH /api/admin/inventory/items/:id
修改庫存品項，欄位同新增（沒帶的沿用），另可帶 `active:false` 停用／`true` 恢復（紀錄保留）。`operator_id` 必填。數量不能在這裡改，請用異動端點。

### POST /api/admin/inventory/items/:id/convert
換算庫存單位（例如斤→g）。body `{ unit, factor, operator_id }`，`factor`＝1 個舊單位等於幾個新單位（斤→g 填 600）。庫存量、安全量、每批產出量、進貨包裝 ×factor，均價 ÷factor；所有引用它的菜單配方（`pos_menu_recipes`）與備料每批配方（`bom`）用量 ×factor；記一筆 `type='convert'` 異動。已有庫存的品項不能用 PATCH 直接改 `unit`（409），要走這支。

品項欄位（POST／PATCH `/api/admin/inventory/items`，2026-10-20 起）另有：`pack_unit`（進貨單位，如「斤」「盒」「瓶」）＋`pack_size`（每一進貨單位＝幾個庫存單位，`pack_unit` 有填時必填）、`yield_rate`（使用率／可食率 0.05–1，預設 1；出餐與製作備料依配方淨用量 ÷ 使用率扣毛重）、`supplier`、`storage`（`chill`／`freeze`／`dry`）、`shelf_life`（文字，如「D+3」「5 天」）、`ref_cost`（參考成本，元／庫存單位；還沒有進貨均價時配方成本用它，有均價後以均價為準）。進貨（`type='in'`）可改帶 `packs`（幾個進貨單位），伺服器換成庫存單位；單位成本存到小數 4 位。`GET /api/admin/inventory` 另回 `costs{菜單品項id:{cost,ratio,missing[]}}`（每份食材成本、成本率、缺均價的品項）與每個品項的 `unit_cost`（原物料＝均價；備料＝每批配方成本 ÷ 產出量）。

### POST /api/admin/inventory/items/:id/moves
手動庫存異動。body `{ type, qty?, counted?, amount?, unit_cost?, note?, operator_id }`：
- `in` 進貨（入倉）：`qty>0`，可帶這批總金額 `amount` 或 `unit_cost`，用加權平均更新 `avg_cost`。
- `make` 製作備料（只限 `kind='prep'`）：`qty`＝這次產出量；依 `bom × qty / batch_yield` 扣各原物料（`prep_use` 異動），再加備料；原物料都有均價時備料成本＝用料成本 ÷ 產出量。沒設配方 400。
- `use` 耗用、`waste` 報廢（`note` 必填）：`qty>0`，扣庫存。
- `count` 盤點：`counted`＝實點數量，直接改成該數，`delta` 記盤差。
回 `{ ok, type, delta, qty（異動後結存）, used[]（製作時扣掉的原物料）}`。

### GET /api/admin/inventory/moves
庫存異動紀錄。query `from`、`to`（營業日 YYYY-MM-DD，台北 03:00 起算，預設今天）、`inv_id=`、`venue=`。最新在前、最多 2000 筆。回 `{ from, to, moves[]{id,inv_id,type,delta,qty_after,unit_cost,amount,note,ref_key,ref_id,actor,operator_name,created_at}, csv[][] }`。`type` 另有系統產生的 `sale`（出餐扣庫存，`ref_key=line:<品項行號>`，同一行只扣一次）、`void_back`（送單後出餐前作廢的回補，`ref_key=void:<行號>`）、`prep_use`（製作備料用掉的原物料）。

### PUT /api/admin/inventory/recipes/:item_id
設定菜單品項的每份用量。body `{ lines:[{inv_id,qty}], operator_id }`，`lines` 可用原物料或備料，空陣列＝清除（這道不扣）。出餐自動扣的時機：客人或櫃檯「送出點餐」（`/place`，含預約取餐排程送單）時扣已送出的品項；櫃檯沒送單直接結帳（先結後做）的品項在結帳時扣。套餐依組成品項（`parts`）各自的配方扣，套餐本身的配方只放額外耗材。扣庫存失敗只記 log，不影響點餐與收款；作廢已出餐或已結帳的品項不回補，差異以盤點調整。

### PUT /api/admin/reservation-hours
整份覆寫可訂位時間。body `{ weekly, dates }`，格式同上；不認得的時段丟棄、過去的日期例外與「全開」的星期自動清掉、特定日期上限 400 筆。只限制客人自助訂位（`POST /api/reservations`、`POST /api/me/reservations` 回 400「這個時段目前不開放訂位」），櫃檯登記與編修不受限。存在 `site_content.reservation_hours`。

### GET /api/admin/reservations
訂位列表。query `from=YYYY-MM-DD`（預設台北今天）、`days`（1–60，預設 7）、`venue=`。回 `{ reservations[], buyouts[], from, days, pending, labels }`；`buyouts[]`＝同期間占用該品牌的包場與活動（每筆 `{ id, kind: buyout|event, venue, date, start, end, zone, place, title, org, contact, phone, email, attendees, requirements, status: approved|pending, paid, fee }`）。`kind=buyout`＝品牌站線上付費包場 `event_applications`（只含已通過或已付款待審的私人場）；`kind=event`＝公開已通過的場地申請，以及沒有申請單、依 `location` 歸到 CAFE／BAR／STAY 的活動（二樓／三樓／等等空間／Stay Square／約書旅／交誼廳／共享空間→STAY，在咖啡→CAFE，三點水→BAR；對不上場地字串的略過）。`venue` 依包場區域或活動場地歸品牌、03:00 前算前一營業日。品牌 POS 只看自己品牌的，唯讀（審核在 admin 活動申請）；每筆附 `venue`（08:00–16:59 歸 CAFE，其餘 BAR）與 `internal_note`（內部備註），品牌子帳號只看自己時段的。狀態：`new` 待確認、`confirmed` 已確認、`arrived` 已到、`no_show` 未到、`cancelled` 已取消。

### POST /api/attribution/map
三品牌與主站首頁的 Google Maps 點擊。限同站來源，按首次來源分開統計 ChatGPT 付費廣告與未標付費的 AI 轉介。無請求內容，回 204。僅按台北日期、品牌、活動累計點擊，不保存點擊者資料，不代表完成導航或到店。

### GET /api/agent/reservation-attribution
廣告歸因唯讀統計（KK 12/7，給廣告日報排程）。認證：`Authorization: Bearer <ATTRIBUTION_API_KEY>`（唯讀金鑰，只開這支）或 `ADMIN_API_KEY`；其他一律 401。query `from`、`to`（`YYYY-MM-DD`，以訂位**送出時間**（台北）篩選，預設近 30 天）。回 `{ from, to, total, by_source[], visits[] }`：`by_source[]` 每筆 `{ source, medium, campaign, venue: CAFE|BAR, bookings, guests, arrived, no_show, cancelled }`，來源取自訂位 `source` 欄開頭的 `src:<source>|<medium>|<campaign>`（首次來源 cookie），沒有的歸 `direct`；`visits[]`＝同期間 `utm_hits` 帶 UTM 到訪數 `{ source, medium, campaign, hits }`。不回姓名、電話、Email。 另回 `bookings[]`（KK 12/8，四品牌全部預約，來自 `booking_attribution` 表）：每筆 `{ kind: table|hire|plan|lounge, brand: CAFE|BAR|STAY|REST|EMOJI, source, medium, campaign, bookings, paid, value_twd }`；`table`＝訂位（官網、品牌站 /book、App）、`hire`＝包場申請、`plan`＝等等空間方案結帳、`lounge`＝約書旅入場結帳，`paid`／`value_twd` 為已付款筆數與實收金額。

「ai_crawlers」按 brand、bot、page、lang、tagged（有網址參數）、status 提供 hits、last_day（台北日期）。search-ip 需符合 OAI-SearchBot 及 https://openai.com/searchbot.json 的來源網段，其餘 oai-searchbot、chatgpt-user、gptbot 只看標記。IP 依既有 Express trust proxy 跳數解析，只用於比對。部署快照取自 2026-12-22，各執行個體有搜尋請求時每日最多更新一次。只統計主站及三品牌公開頁、指南、book、venue、photos、robots.txt、llms.txt、sitemap.xml 的 GET。未回填歷史。後台 IG 狀態另回傳近 30 天 aiCrawlers。

`ai_referrals[]` 按品牌及平台統計未標付費的轉介。以落地頁成功回應當天計 visits，地圖點擊當天計 map_clicks，訂位及日票依建立日與首次來源計 bookings、arrived、day_passes_paid、day_passes_used、paid_twd。重複瀏覽可能重複計次，從主站進站後的訂位依實際品牌歸類。`ai_latest[]` 另列最近可辨識的 AI 轉介帶來的訂單摘要，後續其他 UTM 會清除此歸因。兩種觀點可能重疊，不相加。無來源時沿用 direct。現場自述另見 POS 來源統計。

另回 `chatgpt.maps[]`（brand、campaign、map_clicks，按點擊日期）與 `chatgpt.day_passes[]`（campaign、day_passes_paid、paid_twd、day_passes_used，按建立結帳日期）。日票限定首次來源 chatgpt／paid、已付款且仍有有效權益與未作廢訂單的單次票。櫃檯入場時間與會員卡掃碼合併計算，每張票至多一次。餐飲請查 `by_source[].arrived`，單位為訂位筆數。這些內部來源統計與廣告平台歸因期間不同，不可相加。

### POST /api/admin/reservations
櫃檯登記訂位（電話／現場）。body 同 `POST /api/reservations`（`date`、`time`、`party_size`、`name`、`phone`、`email?`、`note?`）另可帶 `table_no?`、`internal_note?`（內部備註，200 字內，如招待、股東；只給店內看，不寄給客人、不回會員 App）；與客人自助訂位同一套時段與驗證，但 `email` 可留空、當天 30 分鐘內的時段也可登（客人剛打來說馬上到）。`lang` 固定 `zh`、`source` 固定 `pos`，狀態直接 `confirmed`，記 `handled_by`。有留 Email 才寄確認信。品牌子帳號只能登記自己店別時段（403）。回 `{ ok, id, request_id, venue, mailed }`（201）。

### POST /api/admin/reservations/:id/status
改訂位狀態。body `{ status, table_no?, staff_note?, notify?: boolean }`。允許的轉換：new→confirmed/cancelled；confirmed→arrived/no_show/cancelled；arrived/no_show/cancelled→confirmed（其餘 409）。改成 `confirmed` 或 `cancelled` 且客人有留 Email 時寄回覆信（含桌號與店內留言；`notify:false` 不寄）。回 `{ ok, status, mailed }`。

### PATCH /api/admin/reservations/:id
修改訂位資訊（客人來電更改日期、時間、人數、姓名、電話、Email 或備註；桌號／店內留言／狀態仍走上面的 `/status`）。body `{ date, time, party_size, name, phone, email?, note?, internal_note? }`（`internal_note` 沒帶＝不改），驗證規則同 `POST /api/admin/reservations`（`staff:true`：Email 可留空、不擋 30 分鐘內的時段），語言與來源沿用原紀錄。品牌子帳號只能改自己店別時段的訂位、也不能把時段改到別的店別（403）。**不會自動寄信通知客人**，需要時請自行電話聯繫，或改完用 `/status` 的「確認並通知」補寄。回 `{ ok, id, venue }`。

### GET /api/pos-devices/:id
公開（免登入）。POS 開機時查這台裝置是否已綁定且已有名稱，決定登入畫面要顯示四位數密碼鍵盤還是 Gmail 登入。回 `{ bound }`。

### POST /api/admin/pos-devices/bind
裝置綁定：僅 POS 專用帳號用 Gmail／Email 登入後呼叫一次，把這台裝置記成「已綁定」，之後本裝置才能用四位數密碼登入。body `{ device_id, label }`；`label` 為必填、40 字以內的現場可辨識名稱（例如「在咖啡吧台 iPad」）。同一 `device_id` 重複綁定＝覆蓋名稱、綁定人與時間。PIN 登入權杖會綁定此裝置，櫃檯加點僅採用該權杖對應的資料庫名稱，不能從請求冒充其他裝置。回 `{ ok }`。

### GET /api/admin/pos-devices
超管專用：列出所有已綁定裝置（`device_id`、綁定人 email、標籤、綁定時間），供「裝置遺失/更換時解除綁定」使用。

### DELETE /api/admin/pos-devices/:id
超管專用：清除該裝置的綁定（iPad 遺失或更換時用）。清除後該裝置的四位數密碼登入立即失效，須重新用 Gmail 登入綁定。

### POST /api/pos-devices/:id/pin-login
公開（免登入，防猜碼：每台每分鐘 12 次）。操作人員四位數密碼登入：裝置須已綁定（管理員登入時自動綁定，不需選品牌），否則與密碼錯誤回同一則訊息（不洩漏原因）。員工須在職且已設定所屬品牌（`venues`），否則 403。品牌跟著登入的人走：單一品牌員工直接成功；雙品牌員工第一次不帶 `venue` 會回 `{ choose:true, name, brands }`（不發 token），再帶 `venue` 重送才發 token；`venue` 不在員工品牌內回 403。成功回 `{ token, name, brands }`，`brands` 永遠只有本次登入的單一品牌，token 內的 `pos_venue` 鎖定該品牌，續期亦保留。每次請求重新檢查員工在職與品牌權限；舊 token 未帶品牌時，單品牌員工沿用、雙品牌員工須重新登入。要換品牌必須登出後重登，沒有畫面切換。

### DELETE /api/admin/reservations/:id
刪除訂位（含已取消的，讓畫面不再雜亂）。軟刪除（`deleted_at`），`GET /api/admin/reservations` 一律過濾掉，保留紀錄供日後查帳；無法復原畫面（資料庫仍有紀錄）。品牌子帳號只能刪自己店別時段的訂位（404）。回 `{ ok }`。

### GET /api/admin/tables/qr
補印本桌點餐 QR。query `tables=A1,A2`（最多 100 桌，英數字與 -，8 字內）。只給開著的桌，回 `{ tables: [{ table, session_id, url }] }`，`url` 綁該桌目前這一場（結帳清桌後失效）；有桌尚未開桌回 409。加 `fixed=1` 改回在咖啡桌邊固定 QR `{ tables: [{ table, fixed:true, url }] }`（`url`＝`/order?t=&k=`，不綁場次、不需開桌）。

### POST /api/admin/content
寫入網站內容（key-value，含菜單 `menu` 與空間文案）。body：`{ key, value }`。
永遠是 upsert。讀取請走 `/api/state` 或 `/api/public` 的 `content`。

### GET /api/admin/social/posts
全部 IG／X 貼文規劃。回 `{ posts }`。

### POST /api/admin/social/posts
新增或更新社群貼文。帶 `id` 為更新。body 主要欄位：

- `platform`：`ig`｜`x`
- `post_type`：IG 限 `carousel`｜`image`；X 限 `text`｜`image`
- `status`：`draft`｜`ready`｜`scheduled`｜`published`｜`archived`
- `title`（必填）、`caption`、`caption_en`、`caption_ja`、`hashtags`
- `pages[]`（X 平台會強制清空）、`images[]`、`metrics{}`
- `scheduled_at`、`published_at`：台北時間 `YYYY-MM-DDTHH:mm`
- `external_url`（限 http/https）、`series`、`phase`、`cta`、`audience`、`notes`

### DELETE /api/admin/social/posts/:id
刪除貼文。刪除種子貼文（`sp_seed_*`）會寫入墓碑，避免下次部署復活。

### POST /api/admin/social/:id/publish-ig
立即發布單篇 IG 貼文（不等排程）。成功回 `{ ok, url, images, duplicate }`；IG 最近 5 則已有同文時不重發、直接標記已發（`duplicate:true`）；`media_id` 存進 `metrics`。失敗把錯誤寫回貼文 `notes` 並回 502。自動排程發佈失敗會寄信到 `NOTIFY_EMAIL`。

### GET /api/admin/ig/status
IG 自動發文系統狀態：token 有無、AI key 有無、未來排程、錯誤與逾期清單、素材庫統計、近 30 天官網導流 `utm:[{source,medium,hits}]`。

導流歸因：AI 轉介以指定網域的來源標記或 HTTPS Referer 辨識，排除廣告點擊識別碼與非自然媒介。首次來源用 `平台|ai_referral|`，另存 30 天 `latest_ai` 平台代碼，不存對話連結。其餘帶 `utm_source` 的 GET 到訪按日計入 `utm_hits`，並寫首次來源 cookie `src`（30 天，只存 `source|medium|campaign` 字串）；創始會員、會籍結帳把它帶進 Stripe metadata `src`。子品牌站（atcafe／3am／staysquare／restbook.emoji.tw）同樣記錄，cookie 設在 `.emoji.tw` 跨子網域共用；`POST /api/reservations` 與 `POST /api/me/reservations` 有此 cookie 時，`source` 前綴 `src:<source|medium|campaign>`。

### GET /api/admin/ig/storage
列 MinIO 物件（預設 `prefix=assets/`，可帶 `?prefix=posts/`）。回 `{ objects:[{key,size,lastModified,url}] }`，用來找未登記進 ig_assets 的原始素材。

### GET /api/admin/ig/insights
拉 IG 帳號概況（追蹤數、貼文數）與每篇已發佈貼文的成效（likes/comments/reach/saved/shares/views/total_interactions/follows/profile_visits），並寫回 `social_posts.metrics`。回 `{ account, posts }`；有 `metrics.media_id` 的貼文直查，其餘以 permalink 比對 `/me/media` 最新 50 則；`matched:false` 表示兩者都對不到（多半已從 IG 下架）。

### GET /api/admin/ig/assets
素材庫清單（最新 100 筆）。回 `{ assets }`。

### POST /api/admin/ig/assets
登記素材：body `{ url, note }`。`url` 限 `/uploads/social/` 路徑或 https；`note` 必填（AI 產文要呼應照片內容）。

### POST /api/admin/x/compose
X 貼文 AI 起草：body `{ topic }`，回 `{ ok, draft: { title, caption, caption_ja } }`。
沿用 IG 補產的品牌鐵律與禁用字守門；需 `ANTHROPIC_API_KEY`，未設回 502。

## 資料中樞（KK 2026-11-19，lib/hub.js）

admin.emoji.tw 是五個品牌（TTH 言文字／CAFE 在咖啡／BAR 三點水／STAY 等等空間／REST 約書旅）社群、廣告、商務開發、KOC 資料的唯一來源。所有自動化由 Hermes 執行，只透過以下 API 讀寫（agent 金鑰）。帳號對品牌：`emoji0701`→TTH、`emoji.atcafe`→CAFE、`emoji.3am`→BAR、`emoji.staysquare`→STAY、`emoji.restbook`→REST。

`social_posts` 另有 `brand`、`account` 欄：`account` 空白或 `emoji0701` 的 IG 貼文由官網 `ig-publish` 發；門市帳號與 `platform=threads` 由 Hermes 發佈器發（讀 `GET /api/admin/social/posts`、以 `PATCH /api/admin/hub/posts/:id` 搶單與回寫）。`post_type` 另接受 `reels`。

排程觸發：系統設定 `CRON_DRIVER=hermes`（live）時官網程序內排程全部停用，改由 Hermes 每分鐘 `POST /internal/cron/tick`（header `X-Cron-Secret`＝系統設定 `CRON_SECRET`）；同一分鐘只分派一次（`cron_ticks`），重送回 `duplicate:true`。每次執行結果寫入 `automation_jobs`（`website:<job>`）。改回 `app` 即恢復程序內排程。收款即時同步（`payWatchLoop`，每秒）不受影響。

### POST /api/admin/hub/media
multipart `file`（JPEG／PNG／WebP／MP4，以檔頭判斷，上限 30MB）→ 存物件儲存，回 `{ ok, url, mime, size }`；`url` 為 `/ig-media/assets/hub-*` 公開網址，可直接給 IG Graph API 抓。

### PATCH /api/admin/hub/posts/:id
貼文局部更新（發佈器用）：`status`、`external_url`、`published_at`、`scheduled_at`（台北時間）、`images[]`、`metrics{}`（合併）、`note`（前置到 notes）。帶 `expect_status` 時只有現值相符才更新，否則 409（搶單用：`{status:'publishing', expect_status:'scheduled'}`）。

### GET /api/admin/hub/interactions
互動紀錄（私訊、Threads 回覆、留言）。query：`days`（預設 7，最多 90）、`platform`、`account`、`brand`、`status`、`kind`。回 `{ interactions }`。

### POST /api/admin/hub/interactions
新增互動紀錄，body 單筆或陣列（或 `{items:[]}`，最多 500）：`platform`（ig／threads）、`account`、`kind`（dm／reply／comment）、`external_id`（必填，去重鍵）、`counterpart`、`inbound`、`reply`、`status`（replied／skipped／human／failed／draft）、`url`、`note`、`at`。同 `(platform,account,external_id)` 重送只更新狀態與回覆。

### GET /api/admin/hub/metrics
每日成效快照，query `days`（預設 30）。回 `{ metrics:[{day,platform,account,brand,followers,media_count,reach,views,data}] }`。

### POST /api/admin/hub/metrics
寫入每日快照（單筆或陣列）：`day`（YYYY-MM-DD）、`platform`、`account`、`followers`、`media_count`、`reach`、`views`、`data{}`；同日同帳號覆寫。

### POST /api/admin/hub/ads
Meta 廣告投放紀錄（單筆或陣列），以 `external_id`（廣告 id）upsert：`brand`、`status`、`layer`、`start_date`、`end_date`、`budget`、`spent`、`metrics{}`（合併）、`notes`。

### GET /api/admin/hub/leads
商務開發與 KOC 名單，query `brand`、`pipeline`（coupon／bd／koc）、`stage`。

### POST /api/admin/hub/leads
名單 upsert（單筆或陣列），鍵＝`(brand, pipeline, ext_key)`（ext_key 用 Email 或 IG 帳號，轉小寫）：`name`、`email`、`category`、`stage`、`phone`、`website`、`contact_person`、`next_action`、`next_action_date`、`source`、`note`。

### GET /api/admin/hub/automation
自動化總表：Hermes 回報的排程與官網排程（`website:*`）最後執行狀態，以及最後一次 tick 時間。回 `{ jobs, last_tick }`。

### POST /api/admin/hub/automation
Hermes 回報排程狀態（單筆或陣列）：`name`、`label`、`schedule`、`enabled`、`last_run_at`、`last_status`、`last_error`、`next_run_at`、`meta{}`。帶 `replace:true` 時，已不在清單的 Hermes 任務會被移除。`website:` 開頭的名稱保留給官網。

### GET /api/admin/hub/overview
五品牌總覽：每個品牌的排程／近 7 天已發／錯誤貼文數、近 7 天私訊回覆與轉人工數、廣告投放數與花費、名單進行中／已合作數、各帳號最新粉絲數。

### GET /api/admin/ads/campaigns
廣告投放紀錄列表。回 `{ campaigns }`（日期為 `YYYY-MM-DD` 字串）。

### POST /api/admin/ads/campaigns
新增或更新投放紀錄。帶 `id` 為更新。body 欄位：

- `layer`：`awareness`｜`retarget`｜`action`（三層廣告結構）
- `status`：`planned`｜`running`｜`done`
- `start_date`、`end_date`：`YYYY-MM-DD`；結束日不可早於開始日
- `budget`、`spent`：NT 整數（負值歸零）
- `post_id`：關聯的 social_posts id（選填，須存在）
- `metrics{}`（如 `reach`、`clicks`）、`notes`

### DELETE /api/admin/ads/campaigns/:id
刪除投放紀錄。

### POST /api/admin/upload/social
上傳貼文圖片。`multipart/form-data`，欄位名 `file`，限 5MB 影像。回 `{ url }`。

### POST /api/admin/upload/space
上傳空間介紹圖片。同上限制。回 `{ url }`。

### POST /api/admin/ig/assets/upload
素材檔案直傳：multipart `file`＋`note`（素材說明必填）→ MinIO `assets/`（未設 S3 則落 `/uploads/social/`）→ 登記 `ig_assets`。回 `{ ok, id, url }`。

### POST /api/admin/upload/menu
上傳菜單品項圖片（multipart `file`，≤5MB，jpeg/png/webp）。有設 S3 時存 MinIO `assets/menu-*`，否則落 `/uploads/menu/`。回 `{ url }`。

### POST /api/admin/commitments/:id/confirm
確認參與款項入帳：`payment_status` → 已付款、`membership_status` → 已啟用、
使用者 `status` → 已參與，並建立創始會員權益。

### POST /api/admin/entitlements
建立會員權益。body：`{ user_id, plan, ... }`。

### POST /api/admin/users/:id/admin
指派或取消管理員，並設定後台範圍。body：`{ admin: boolean, brand?: 'CAFE'|'BAR'|'SPACE'|null }`。**限超級管理員或 agent 金鑰。**

品牌子帳號（`users.admin_brand`，逗號分隔、可同時多個品牌，如 `CAFE,BAR`；`/api/admin/state` 回 `brands` 陣列；指派用 `POST /api/admin/users/:id/admin` 的 `brands` 陣列）：空＝言文字管理員，可用全部後台；多品牌帳號的權限為各品牌聯集。後台前端分四個工作區（言文字／在咖啡／三點水／等等空間，頂欄品牌列一鍵切換）：言文字管理員全部都能進，子帳號只看得到自己的品牌工作區；`GET /api/admin/orders?venue=CAFE` 只回該店別的單（子帳號不得超出自己的品牌）。出餐單只回「整張都是自己品牌」的單；`POST /api/admin/orders/:id/status` 對別的品牌或混牌單回 404；`POST /api/admin/orders/sessions/:id/close` 遇到同桌含其他品牌**未結帳**品項時回 403（其他品牌都已結帳的混桌，品牌子帳號可清桌）。`CAFE`（在咖啡）／`BAR`（三點水）只能呼叫 `/api/admin/orders*`、`/api/admin/tables/qr`、`/api/admin/content`（僅 `menu`，且只能變更自己店別的品項），出餐看板只回自己店別的單；`SPACE`（等等空間）只能呼叫 `/api/admin/events*`、`/api/admin/event-applications*`、`/api/admin/entitlements`、`/api/admin/points*`、`/api/admin/upload*`。其餘後台端點回 403「此功能由言文字根帳號管理。」。`GET /api/state` 會回 `brand`，餐飲子帳號不帶會員、參與紀錄與活動資料。超級管理員不受 `admin_brand` 限制。

## 會員端點（agent 一律 403）

以下需綁定會員身分，agent 金鑰打會得到 403。

### GET /api/me/yan
登入會員的點數餘額。回 `{ ok, balance, phone }`。消費每滿 NT$100 累積 1 點，隔年 4/30 到期；作廢出餐單會沖回。agent 金鑰 403。

### GET /api/me/wallet
登入會員的錢包（現金點數，KK 12/10）餘額與明細，`no-store`。回 `{ ok, balance, entries:[{ id, at, type(topup|adjust|spend|void_spend|refund), delta, brand, reason, ref }] }`，新到舊最多 200 筆；`reason` 只在店家手動入金／調整，`ref` 為結帳單號。與點數（`/api/me/yan`）分開，1 點＝NT$1，結帳時出示會員卡折抵。agent 金鑰 403。

### POST /api/me/reservations
會員 App 訂位（已登入）。body 同 `POST /api/reservations`（`date`、`time`、`party_size`、`note?`、`name?`、`phone?`、`email?`），姓名／電話／Email 沒帶就用會員資料，Email 可空（空則不寄確認信）；寫入 `dining_reservations.user_id`，`source='member-app'`。同一會員最多 5 筆未到訂位（409）。回 `{ ok, id, request_id, period, hold_until, hold_minutes }`。限 20 次／小時。agent 金鑰 403。

### GET /api/me/reservations
我的訂位（昨天起）。回 `{ ok, reservations:[{ id, request_id, reserve_date, reserve_time, period, party_size, name, phone, note, status, label, table_no, venue, can_cancel }] }`。agent 金鑰 403。

### DELETE /api/me/reservations/:id
客人自行取消自己的訂位（只限 `new`／`confirmed` 且日期未過），通知員工 LINE 群組。回 `{ ok }`；找不到或不可取消 404。agent 金鑰 403。

### GET /api/me/registrations
我的報名：已成立（`registered`）或待付款（`pending_payment`）的活動，活動結束一天內仍列出。回 `{ ok, registrations:[{ id, slug, title, location, starts_at, event_status, registration_id, status, quantity, amount_paid, checked_in_at, ticket }] }`；`ticket:true` 表示可用 `GET /api/events/:id/ticket` 取 QR。agent 金鑰 403。

### GET /api/me/history
會員 App「歷史紀錄」：消費紀錄＋點數明細（只讀）。消費＝結帳時有帶會員的單（`table_orders.user_id`，最近 100 筆，含作廢）；點數＝`yan_ledger` 全部（新的在前，最多 200 筆）。回 `{ ok, balance, orders:[{ id, at, venue, venue_zh, amount, void, online, items:[{ zh, en, ja, ko, qty, price }], earned, redeemed }], points:[{ id, at, type(earn|redeem|grant|review|void), delta, brand, brand_zh, reason, expires_at, ref }] }`。品項不含點歌、打賞、取消行；`reason` 只回櫃檯手動贈點的原因。agent 金鑰 403。

### GET /api/me/pickups
預約取餐：我的預約（開著的＋一天內結束的，最多 10 筆）與可選時段。回 `{ ok, pickups:[{ id, table, venue, pickup_at, pickup_time, note, placed, status, state, items, amount, paid }], dates:[今天,明天,後天], slots:{ 日期:[{ time, venue }] }, prep_min }`。取餐時段以品牌官網的營業時間為限，在咖啡最後一格 16:45，三點水不含凌晨，每 15 分鐘一格，今天只列「現在 + 20 分鐘」之後；`state` 同 POS 桌況（open／ordered／preparing／ready）。agent 金鑰 403。

### POST /api/me/pickups
建立預約取餐。body `{ date, time, items:[{ item_id, qty(1–20), note? }], note? }`。只能三天內（今天、明天、後天）、取餐時間至少 20 分鐘後、最多 20 種 40 件；菜單依 GET /api/me/pickups 回傳時段的品牌取可點品項（估清、供應期間、`pos_only` 規則同桌邊點餐），該品牌暫停點餐回 423。開一張外帶單（`table_sessions` W01–W99，`user_id`、`pickup_at`、`pickup_note`，`venue`＝取餐時段的品牌），品項先放購物車**不送單**；排程每分鐘檢查，取餐前 20 分鐘自動送單（進出餐看板、出餐單列印、`pickup_placed_at`）；到店掃會員卡結帳。同一會員最多 3 張未取（409）、號碼用完 409。通知員工 LINE 群組（第一行寫取餐店名，例如「🥡 新預約取餐 W03【在咖啡】」）；這張單只會出現在取餐那家店的 POS 桌況，另一家店的 POS 外帶欄會看到 `pickups_other` 提醒。回 `{ ok, pickup }`。限 20 次／小時。agent 金鑰 403。

### DELETE /api/me/pickups/:id
取消預約取餐：只限還沒自動送單（`pickup_placed_at` 空）且沒結帳的，否則 409 請聯絡店家。回 `{ ok }`。agent 金鑰 403。

### GET /api/me/shop
會員 App 商店：我的商店訂單（開著的＋三天內結束的，最多 10 筆）。回 `{ ok, orders:[{ id, table, status, created_at, note, items, amount, paid }], stripe }`（`stripe`＝線上付款可用）。商品清單不在這裡，前台讀 `/api/public` 的菜單、只取分類 `SHOP`。agent 金鑰 403。

### POST /api/me/shop
商店下單。body `{ items:[{ item_id, qty(1–20) }], note? }`，最多 20 種 40 件、同商品不可重複列。只收菜單分類 `SHOP`、已發布、未估清、在供應期間內的品項（不受營業時段限制；剩餘份數不足 409）。開一張外帶單（`table_sessions` W01–W99，`user_id`、`shop_at`、`pickup_note`），行的 `venue` 記當下營業品牌（03–08 記 CAFE），一加入就 `served_at`（不進出餐看板、不印出餐單）；客人到櫃檯付款取貨，POS 照外帶單結帳。不收服務費、不算低消、不套會員價。同一會員最多 3 張未取貨（409）、號碼用完 409。通知員工 LINE 群組。下單 48 小時未結帳由 `pickup` 排程自動取消。回 `{ ok, order }`。限 20 次／小時。agent 金鑰 403。

### POST /api/me/shop/:id/checkout
商店訂單線上付款（Stripe Checkout，與會籍購買同一個 Emoji 言文字帳號）。只限自己的、還開著且有未付品項的單；品項與金額由伺服器依單上未付行建立，30 分鐘逾期。metadata `{ kind:'shop', session_id, user_id, table, lines }`；成功回 App `/?shop_paid=1&s=…`、取消回 `/?shop_canceled=1`（訂單保留，可改到櫃檯付）。Stripe 未設定 503。回 `{ url }`。agent 金鑰 403。

### POST /api/me/shop/verify
App 付款回跳確認。body `{ session_id }`；與 webhook（`checkout.session.completed`）共用 `fulfillShopCheckout`，以 Checkout Session id 去重（唯一索引 `payer->>'stripe_session'`）。入帳＝開 `table_orders`（`payer.method='stripe'`、`status='ready'`），會員累點、扣剩餘份數與庫存，通知員工；POS 出餐看板顯示「可取餐」，交貨按「已取餐」外帶單自動收掉。訂單已在櫃檯結帳／取消或金額不符時不入帳，回 409 並 LINE 通知員工到 Stripe 退款。未付款 402。回 `{ ok, already, table }`。agent 金鑰 403。

### DELETE /api/me/shop/:id
取消商店訂單：只限自己的、還開著且沒結帳的，否則 409。回 `{ ok }`。agent 金鑰 403。

### GET /api/me/rewards
會員卡「可以兌換」清單（只讀）。回 `{ ok, items:[{id,venue,zh,en,ja,points,image}], space:[{plan,zh,points}] }`：`items` 為菜單中已發布、非 POS 專用、今天未估清且 `points>0` 的品項（點數由低到高）；`space` 為後台 `yan_rewards` 設定的空間時數。餐飲品項由 App 掃桌碼兌換（`POST /api/me/redeem`），空間時數仍在櫃檯掃會員碼。agent 金鑰 403。

### POST /api/me/redeem
會員用點數兌換餐飲品項（1 點＝NT$10，點數由菜單 `points` 決定）。App 點「兌換」後開相機掃本桌點餐 QR（`/order?s=場次&k=驗證碼`），body：`{ s, k, item_id }`。伺服器驗場次簽章（該場須未結束，否則 409；桌上舊 QR 帶 `t` 回 403）、檢查品項開放兌換且未估清／暫停點餐、點數足夠，在同一交易扣點（ledger `redeem`，`ref_id='rl_'+行號`）並把一行 0 元兌換品項（`app_redeem`、`regular_price`、`redeem_points`，備註「點數兌換」）加進該桌點菜清單。回 `{ ok, table, item, points, balance }`。該行在送出前被移除、清桌或作廢時自動退點。桌碼無效 403、點數不足／不開放 400、暫停點餐 423。agent 金鑰 403。

### POST /api/orders/table/member
桌邊點餐整合會員。客人在 `/order` 頁用 Google／LINE 登入（token 由網址 `#token=` 帶回、存 `localStorage.tth_token`）後呼叫，`auth`（會員 token），每小時限 30 次。body：`{ s, k }`（本桌單次 QR）。把自己加進該場 `table_sessions.members`（`[{id,name,at}]`，同一人只留最新一筆，一條 SQL 原子更新）。回 `{ ok, table, member:{id,name}, balance, active }`。QR 無效 403、該場已結束 409。POS 結帳畫面的「會員」面板列出這桌已登入的會員，一點即以 `POST /api/admin/yan/lookup {member_id, session_id}` 帶入。桌邊頁登入後也可直接以 `POST /api/me/redeem` 兌換（不用另開 App 掃碼）；有效會籍時菜單卡片另顯示會員價（實際金額仍由櫃檯結帳計算）。

### GET /api/me/card
數位會員卡 QR（120 秒）。回 `{ token, exp, name, phone }`。現場 POS 掃描或報手機即可累點。agent 金鑰 403。

### POST /api/me/profile
更新自己的姓名與電話。body：`{ name, phone? }`（姓名 1–80 字、電話 40 字以內），回 `{ ok, me }`。Email 由 Google 登入決定，不可改。

### GET /api/me/summary
子品牌站（staysquare.emoji.tw）登入後的會員摘要。回 `{ name, email, active, plans: [{ plan, ends_at }], pending: [{ plan, ends_at }], promo_open }`；不含點數、活動與個資以外欄位。未登入 401，agent 金鑰 403。

### POST /api/me/plans/checkout
等等空間單次票可自願勾選廣告衡量。僅同站、正式付款流程接受 `openai_ads_consent: true` 與原始 `openai_ads_oppref`。伺服器加密暫存點擊參照，有效 24 小時。每分鐘檢查付款、票券及未作廢訂單，成功送出後清除，逾期清除。失敗時隔五分鐘沿用同一去重碼及付款時間。金額以 TWD 最小單位傳給 OpenAI，不傳會員、聯絡資料、訂單、地圖或入場資訊。

會員以 `{ plan, lang?, return_host?, entry_at?, mattress?, amount? }` 購買目前可售方案。二樓單次票應傳預約入場時間，可加購床墊。`amount` 為核對用台幣總額，由後端依入場時段計價，金額或票況改變回 409。二樓於建立 Stripe Checkout 前鎖定並保留一席，付款連結有效期 31 分鐘。建立失敗、完成取消或到期後釋出。回傳 `{ url }`。付款成功回會員 App，取消回原品牌白名單網址或會員 App。

付款成功時，webhook 或驗證 API 核對金額，再鎖定席位檢查庫存，依 Stripe session 去重，寫入權益及 POS 訂單。二樓單次票依預約時段使用，不自動改期。若逾時付款已無席位，拒絕發券並發起退款。

### POST /api/me/plans/cancel
會員由取消付款頁傳送 `{ cancel_ref, lang? }`。伺服器驗證會員身分及訂單歸屬，確認 Stripe 端已取消未付款的結帳後，釋出二樓預留席位，回傳 `{ ok: true }`。參考值不符、已付款或無法取消回 409。此 API 不取消已購票券。

### POST /api/me/plans/verify
結帳導回時驗證並開通。body：`{ session_id }`，回 `{ ok, already, plan, table? }`；session 不屬於本人回 404、未付款回 402。與 webhook 重複執行不會重複開通。


### GET /api/lounge/plans
公開：會員 App「貴賓室」可線上購買的約書旅方案（菜單 `venue:'REST'`、`space_role:'plan'`、有價格且限時；超時與包場不賣）。回 `{ plans:[{ id, cat, zh, en, ja, price, minutes }] }`，快取 60 秒。

### GET /api/me/lounge
會員自己的貴賓室方案與可購買清單。回 `{ ok, passes:[{ id, table, name, minutes, state(ready|inside|left|done), in_at, due_at, out_at, seat, paid }], plans, stripe }`。

### POST /api/me/lounge/checkout
線上購買貴賓室方案（Stripe Checkout，同會籍的 Emoji 言文字帳號）。Body `{ item_id, lang?, return_host? }`；價格以伺服器菜單為準，30 分鐘逾期；同人最多 3 張還沒入場的方案（409）。metadata `{ kind:'lounge', item_id, price, user_id }`；成功／取消回 `return_host`（`restbook.emoji.tw`）或會員 App `/?lounge_paid=1&s=…`。Stripe 未設定 503。回 `{ url }`。

### POST /api/me/lounge/verify
App 付款回跳確認。Body `{ session_id }`；與 webhook 共用 `fulfillLoungeCheckout`，以 Checkout Session id 去重。入帳＝在約書旅開一張「線上已付・未入場」入場單（E 號，`space.prepaid/online/member_id`）＋已付訂單（`payer.method='stripe'`）＋會員累點，LINE 通知員工；POS 入場管理顯示「線上已付」，客人到場掃 App 會員卡入場才開始計時。方案已下架／改價時不入帳，回 409 並通知員工到 Stripe 退款。未付款 402。回 `{ ok, already, table }`。

### POST /api/me/event-import
會員 App 從其他平台預填建立活動表單。body：`{ url }`，只接受 `https://`、標準 443 連接埠且不可含帳密；伺服器每一跳 DNS 解析後拒絕 loopback、私網、link-local、metadata（含 `169.254.169.254`）與 IPv6 私網，連線釘選已驗證 IP，手動處理最多 3 次轉址、5 秒逾時、最大 2MB。每個會員每小時最多 20 次。依序讀 schema.org Event JSON-LD、Open Graph、`<title>`，回 `{ title, description, starts_at, ends_at, location, image_url, organizer, source_url, fields_found }`；不下載圖片。無法自動讀取時仍回 200 與空 `fields_found`，前端改讓主辦手填；內網／非 HTTPS 回 400。

### POST /api/commitments
送出參與（創始會籍）申請。Email 必須為目前已驗證的 Google 登入信箱，此表單不會更動登入身分。

### POST /api/event-applications
登入帳號提出場地申請（社群活動或企業包場），不需付費會籍；agent 金鑰沒有申請人身分，回 403。申請即活動：同一交易建立一場 `草稿` 活動（`events.review_status='pending'`、申請人為 `owner_id` 並加入主辦團隊），`application.event_id` 即該活動；申請人可立刻在 `/organizer/events` 準備內容，但審核通過前不能公開、改時間地點或刪除（409）。聯絡資料只存在 `event_applications`，不進 `events`。

body：`{ request_id, visibility, registration_mode, registration_url?, refund_policy?, source_url?, kind?, venue?, zone?, community_name, contact_name, contact_email, contact_phone?, title, description, starts_at, ends_at, attendees, requirements?, consent: true }`。

- `visibility`：`public` 或 `private`。僅為重試舊草稿相容，允許省略 visibility。
- `zone`（等等空間分區包場，staysquare.emoji.tw 使用）：`A` `B` `C` `D` `E` `AB` `ABC` `ABCD` `ALL`，只限 `venue:'3F'`＋`visibility:'private'`。開始須整點、長度為 2 小時倍數（最多 6 時段），人數不得超過該區有桌椅上限（A–C 15、D 10、E 4、AB 30、ABC 45、ABCD 55、ALL 59）。場地費＝每時段單價（A 1,800／B、C 1,400／D 1,200／E 600／AB 3,000／ABC 4,200／ABCD 5,200／ALL 6,400）× 時段數；E 會議室送出時有有效會籍免費（`deposit_twd=0`）。場地費付款 `POST /api/event-applications/:id/deposit/checkout` 帶 `return_host` 時回該站 `?deposit_paid=<session>`。
- 等等空間加購（KK 2026-11-29，只限 `zone` 為 A–E／組合）：`catering`（`''`、`buffet`、`set`）、`alcohol`（boolean，只在有 catering 時有效）、`outside_food`（boolean）、`equipment`（`screen`、`hdmi`、`mic`、`whiteboard`、`power` 的陣列，免費、只記錄需求）。存在 `application.addons`。應付金額 `deposit_twd`＝場地費（有加購餐飲則為 0）＋餐飲（buffet 無酒精 500／有酒精 750、套餐 無酒精 750／有酒精 1,000，× 人數）＋自帶外食清潔費（100 × 人數）。平日（台灣上班日）09:00–18:00 只收單區與 `AB`，其餘回 400。所選區塊與既有佔用（定義同 `GET /api/stay/availability`）重疊回 409。付款取消帶 `return_path:'venue'` 時回 `/venue?deposit_canceled=1`。
- 公開活動 `registration_mode`：一律 `native`（透過言文字報名，不存外部網址；審核通過後活動為 `報名中`，每張票自動加收場地茶飲費 NT$150 由參加者付）。送 `external` 回 400。私人強制 `closed`、清除連結。未指定時視為 `native`。
- `refund_policy`：言文字售票的參加者退票政策，`accept`（預設，活動開始前 8 日前可自行退票，扣票價 10%）或 `none`（不可退、可轉票），寫入活動 `registration_settings.refund_policy`。`source_url`：從其他平台匯入時的原網址（選填，HTTP(S)）。
- `deposit_twd`（主辦人應付場地費）：私人活動送件時依品牌價目定額（一樓包場 30,000；等等空間分區見 `zone`；約書旅交誼廳見品牌站），付款後才可審核通過。公開活動送件時為 0，參加者從言文字報名時付 150。舊外部售票申請在審核通過時仍可能設定為 150×預估人數。回應另含 `venue_fee`（同 `GET /api/venue-fee/quote` 的試算，含三樓 >60 人的 `warning`）。
- `kind`：`community`（社群活動，預設）或 `business`（企業／團隊／客戶包場）。`venue`：`1F`（一樓在咖啡／三點水包場，至多 50 人）、`2F`（二樓交誼廳，至多 10 人）或 `3F`（三樓等等空間共享活動區，不設硬上限）；`4F` 不開放會員申請（400）。社群活動未填預設 `3F`，企業包場必填。超過空間人數上限回 400。

- `request_id`：前端產生的 UUID；相同帳號與識別碼重試只會保存一次。同內容回原申請（200），不同內容回 409；新申請回 201。回應為 `{ ok, application }`。
- 名稱長度上限：社群 120、聯絡人 80、Email 254、電話 40、活動名稱 160；活動內容 5000、需求 2000 字。電話與需求可留空，其餘必填；Email 必須有效。
- `starts_at`／`ends_at`：台灣時間 `YYYY-MM-DDTHH:mm`，必須是真實日期、開始晚於現在、結束晚於開始。回應日期為 ISO 8601。
- `attendees`：1–10000 整數，僅是預估人數，不代表場地容納量或核准人數。
- 需明確同意須知，保存同意時間；伺服器固定初始狀態為 `pending`，忽略自訂審核與申請人欄位。
- 申請成立時在同一交易寫入 `submitted` 進度紀錄並寄收件確認給 `contact_email`；同時通知後台 `NOTIFY_EMAIL`。之後審核結果與每次進度更新都會再寄信給申請人。
- 每帳號每小時最多新增 10 筆，超過回 429；同筆重試不佔額度。資料庫未就緒回 503，不回報成功。

### GET /api/venue-fee/quote
場地費試算（公開、免登入），供建立活動表單即時顯示。query：`venue`（`1F`／`2F`／`3F`）、`visibility`（`public`／`private`）、`attendees`（1–10000）、`registration_mode`（公開活動 `native`／`external`）。回 `{ venue, visibility, attendees, registration_mode, fee_twd, per_person_twd, overtime_per_hour_twd, slot_hours, tier, payer, due, warning? }`：`fee_twd` 為主辦人應付金額（公開言文字售票為 0、`per_person_twd=150` 由參加者每張票付，`payer='attendee'`；外部售票 `fee_twd=150×人數`、`due='approval'`）；私人活動 `overtime_per_hour_twd` 為超時每小時費用（三樓 2,000／3,000／4,000／5,000／6,000 對應五個人數級距、二樓 3,000、一樓 10,000），1 時段＝2 小時。不合法輸入、四樓、二樓 >10 人、一樓 >50 人回 400 `{ error }`；三樓 >60 人回 200 並帶 `warning`。快取 5 分鐘。

### POST /api/event-applications/:id/deposit/checkout
主辦人場地費（私人活動場地費、公開外部售票審核通過後的場地茶飲費；舊稱訂金）。申請人本人對尚未付款、未被退件且 `deposit_twd>0` 的申請建立 Stripe Checkout，body：`{ lang? }`，回 `{ url }`。非本人 404；不需付款、已付或已退件 409；未設定 Stripe 回 503。付款由 webhook（`metadata.kind='application-deposit'`）入帳，寫入 `deposit_paid_at`；金額、幣別與申請不符不入帳。退款於 Stripe 後台人工處理。

### POST /api/event-applications/deposit/verify
付款導回頁補入帳用。body：`{ session_id }`；session 須屬於目前帳號且已付款，與 webhook 同一個冪等入帳，回 `{ ok }`。未付款 402。

### GET /api/me/payout-account
主辦人讀取自己的撥款帳戶，回 `{ account: null | { account_name, bank_code, account_number_masked, account_last4, updated_at } }`；帳號只回末 4 碼（`******1234`）。agent 金鑰回 403。

### PUT /api/me/payout-account
設定或更新撥款帳戶。body：`{ account_name（60 字內）, bank_code（3 碼數字）, account_number（10–16 碼數字，可含空白或 -） }`，回 `{ ok, account }`（遮罩）。帳號以 AES-GCM 加密保存。格式錯誤回 400。

### GET /api/admin/users/:id/payout-account
僅平台管理員：讀取指定會員的完整撥款帳戶（含 `account_number`），供人工匯款。

### GET /api/me/event-applications
讀取登入帳號自己的申請，回 `{ applications }`，包含申請內容、`id`、`status`（`pending`／`approved`／`rejected`）、`review_note`、`created_at`、`reviewed_at`，以及進度紀錄 `updates: [{ id, kind, message, created_at, mail_state, mail_sent_at }]`（不含審核者與寄信錯誤細節）。不接受指定其他使用者，agent 金鑰回 403；不在公開 API 提供申請或聯絡資料。

### POST /api/events/:id/register
報名活動。會員申請建立的活動（`review_status` 非 NULL）若為公開且言文字售票，每張票自動加收場地茶飲費 NT$150（不打折、不課稅），`amount_due` 含茶飲費、報名記 `venue_fee_twd`；Stripe Checkout 明細分兩行（票價、場地茶飲費 × 張數），免費票也要付 150 因此走 Stripe。平台自建活動（`review_status` NULL）不加收。新來賓不需先登入，body 需傳 `{ name,email,lang? }`；啟用姓名拆分時改傳 `{ first_name,last_name,email,lang? }`。有效 Bearer token 會綁定目前帳號並忽略 body 的 Email。受邀者可改傳邀請連結中的 `invite_token`，後端從已鎖定的受邀紀錄取得身分、略過活動／票種審核，並在成功回覆後使同一連結失效；仍須通過問題、名額、票價、錢包與付款檢查。團體報名可傳 `quantity`（1–1000，且不得超過活動／票種剩餘名額）與 `additional_attendees`（不含第一位購買者）；未提供的參加者先沿用購買者資料，之後可逐張轉票。舊版等長 `attendees` 仍相容。啟用錢包收集時另傳 `ethereum_wallet_proof`／`solana_wallet_proof`；ERC-721 票種另傳十進位 `nft_token_id`。免費票立即成立；付費票建立或沿用未過期的 Stripe Checkout，回 `{ url }`。付費活動未設定 `STRIPE_WEBHOOK_SECRET` 時 fail closed 回 503。

### POST /api/events/:id/invitation
使用邀請連結中的短期簽章 token 預覽受邀姓名與 Email，body 為 `{ token,action:'preview' }`；婉拒時傳 `action:'decline'`。只接受綁定本活動及受邀紀錄的 token，不接受草稿或已取消活動。婉拒可安全重試，其他已完成回覆的邀請不能再次改寫。

### DELETE /api/events/:id/register
取消免費且尚未簽到的報名。會員活動的已付款票：活動 `registration_settings.refund_policy` 不是 `none`、活動未取消、距活動日（台北日曆日，不含當日）≥ 8 日時，參加者可自行退票：退款＝票價 × 90% ＋ 場地茶飲費（例：300＋150 退 420），扣下的 10% 記在 `refund_fee_twd` 歸言文字、不計入撥款。以 `event-refund-<payment_intent>:self-<ticket_version>` 冪等金鑰呼叫 Stripe，退款成功為 `refunded` 並釋出名額，處理中為 `refund_pending`；回 `{ ok, status, refund_twd, fee_twd }`。Stripe 未設定回 503，Stripe 回失敗回 502（票券維持有效）；已有退款紀錄回 409。其他付費票（平台活動、不接受退票、7 日內）維持 409「付費票請聯絡主辦單位辦理退款」。

### POST /api/events/checkout/verify
付款回站補查。body：`{ session_id }`；登入結帳須符合目前帳號，免登入結帳須由 Stripe Session metadata 明確標記為訪客報名，才會呼叫同一個冪等核銷流程。webhook 仍是可靠核銷主路徑。

### GET /api/events/:id/ticket
取得自己的活動票券簽章 token。只對已成立且未退款的報名簽發；簽到時仍會查資料庫狀態。

現場／混合活動在對應憑證完整時另回傳 `wallet.google`／`wallet.apple=true`，前台才顯示加入錢包操作。

### GET /api/events/:id/wallet/google

有效報名者將自己的現場／混合活動票券加入 Google Wallet。可用 `attendee` 指定本人可存取的逐張票券，`lang` 選擇活動語言；回傳由服務帳號 RS256 簽署的 Google Save URL。票券包含活動、日期、地點、姓名、票種及與站內驗票規則相同的 QR token。簽發後會記錄票券；活動、票種、參加者或報名狀態異動時，背景工作以 Wallet Objects API 更新或停用已加入的票券。缺 issuer／服務帳號時回 503，線上活動或無效票不產生票券。

### GET /api/events/:id/wallet/apple

有效報名者下載簽署的 Apple Wallet `.pkpass`。可用 `attendee` 與 `lang` 指定逐張票券與語言；內容與 Google Wallet 相同，回應 MIME 為 `application/vnd.apple.pkpass`。票券含 Apple 更新服務 URL 與每張票的 HMAC 認證 token。缺 Pass Type ID、Team ID、WWDR、簽署憑證或私鑰時回 503，簽署失敗回 502，不回傳未簽署檔案。

### POST /api/wallet/apple/v1/devices/:deviceId/registrations/:passTypeIdentifier/:serial

Apple Wallet 裝置登錄票券更新。以票券內的 `ApplePass {authenticationToken}` 認證，body 傳 `{ pushToken }`；首次登錄回 201，重複登錄回 200。

### DELETE /api/wallet/apple/v1/devices/:deviceId/registrations/:passTypeIdentifier/:serial

Apple Wallet 裝置取消票券更新登錄。使用同一個 `ApplePass` 認證，成功回 200。

### GET /api/wallet/apple/v1/devices/:deviceId/registrations/:passTypeIdentifier

Apple Wallet 裝置查詢 `passesUpdatedSince` 之後異動的票券序號。無異動回 204；有異動回 `{ serialNumbers, lastUpdated }`。裝置識別碼只用於查詢該裝置自行登錄的票券。

### GET /api/wallet/apple/v1/passes/:passTypeIdentifier/:serial

Apple Wallet 以 `ApplePass` 認證下載重新簽署的最新票券。支援 `If-Modified-Since`；未變更回 304，報名失效或活動取消回 410。活動異動後，背景工作以 APNs 靜默通知已登錄裝置回來取票。

### POST /api/wallet/apple/v1/log

接收 Apple Wallet 裝置診斷訊息，每分鐘最多 30 次；單次最多記錄 20 行、每行 500 字。

### POST /api/me/email/start
會員（多為 LINE 登入、LINE 沒給信箱的帳號）補綁 Email：寄 6 位數驗證碼到 `email`，回 `{ok, ticket}`。`ticket` 是 15 分鐘有效的簽章票券（只含驗證碼雜湊），驗證時要一起送回。帳號已有 Email 回 409；每小時 5 次。body：`{email, lang?}`。

### POST /api/me/email/verify
送 `{ticket, code}` 完成綁定。信箱沒人用就寫進目前帳號；信箱已屬另一個會員帳號時，保留那個帳號並把目前帳號（LINE、點數、訂位、活動等）合併過去，留紀錄在 `pos_member_merges`（actor `member-email-verify`），兩邊資料衝突（如不同 LINE／手機、管理員帳號）回 409。成功回 `{ok, email, merged, token}`，前端要以新 token 取代舊 token。

### POST /api/me/phone/verify/start

登入會員以 E.164 電話（例如 `+886912345678`）與 `sms`／`whatsapp` 通路向 Twilio Verify 申請驗證碼。每小時最多 5 次；未設定 Twilio 時回 503。

### POST /api/me/phone/verify/confirm

登入會員傳入同一組 `phone`、`channel` 與 4–10 位數 `code`。Twilio Verify 確認後才將電話標為已驗證並可接收活動通知。

### DELETE /api/me/phone

登入會員移除已綁定電話與驗證狀態；後續不再排入簡訊或 WhatsApp 活動通知。

### POST /api/me/push-subscriptions

登入會員登錄瀏覽器 Push API subscription。只接受 HTTPS endpoint 與完整 `auth`／`p256dh` 金鑰；未設定 VAPID 時回 503。

### DELETE /api/me/push-subscriptions

登入會員移除自己的瀏覽器推播訂閱；傳入 `{ endpoint }` 時只移除該瀏覽器，未帶 endpoint 時清除帳號的全部瀏覽器訂閱。

### POST /api/twilio/events/status

Twilio 訊息狀態 callback。以 `X-Twilio-Signature` 驗證請求，將 accepted、delivered、read、failed 或 undelivered 狀態寫回活動通知紀錄；不接受前台會員或活動主直接呼叫。

### POST /api/events/:id/crypto/challenge

已開放且啟用錢包地址收集或 Token 持有驗證時，傳入 `{chain:"ethereum"|"solana",address}` 取得 10 分鐘有效的限時簽名訊息與 token。Ethereum 使用 EIP-191 `personal_sign`；Solana 使用 Ed25519 `signMessage`。報名 body 以 `ethereum_wallet_proof`／`solana_wallet_proof` 傳入 `{token,signature}`，後端驗證後才保存公開地址。Token 票種另以 `ETHEREUM_RPC_URL` 呼叫 ERC-20 `balanceOf(address)` 或 ERC-721 `ownerOf(tokenId)`；未達門檻回 403，RPC 無法確認時停止報名。同一鏈上地址及同一 NFT 每場活動只能建立一筆報名。

## 門禁端點

### POST /api/access/scan
掃描會員卡 QR（`plan:'yan-card'`），由伺服器查會員目前有效或待啟用的方案，開門並啟用待啟用方案。需 `ACCESS_DOOR_SECRET`。沒有方案 403。
以 `(entitlement_id, token_iat)` 冪等，重掃回 `duplicate: true`。

## 目前沒有 API 的操作

刻意不提供，不是遺漏：

- **改 `users.status` / `can_view`**：`status` 由 `/api/admin/commitments/:id/confirm` 流程驅動，手改會與 commitment 狀態不一致；`can_view` 目前沒有任何邏輯讀取。
- **改／刪 entitlements**：後台 UI 也沒有，需要時再開。
- **刪 users、刪 commitments**：涉及金流與權益，一律走人工。

## 外部活動主與主辦團隊（2026-09-07）

活動主入口 `/organizer/events` 沿用活動編輯器，可用 Google 或 Email（`/event-login.html`）登入；活動管理放在官網（`www.emoji.tw`），不在後台網域：前後台拆開後 `www` 只把 `/admin` 轉到 `admin.emoji.tw`，`/organizer` 留在 `www`，後台服務上的 `/organizer` 反向轉回 `www`；主辦人若從 `/admin` 進入，前端確認 `GET /api/organizer/state` 可用後自動轉到 `/organizer` 同一路徑。沒有全域「活動主」角色：平台管理員在單場活動指定負責人（`owner_id`）或於「主辦團隊」加入可管理的 Email，該帳號即可進入並只管理那幾場；平台管理員可直接建立活動；其他人以場地申請建立（送件即建立待審草稿活動並成為負責人）。可管理者可複製自己管理的活動：非平台管理員的副本視為新的場地申請（`review_status='pending'`，同時寫入一筆申請與收件通知），須再審核才能公開。`GET /api/organizer/state` 另回本人 `applications`（含審核回覆與進度紀錄）。每次請求重新查核資料庫權限，不能靠舊 token 保留撤銷後的權限。

### GET /api/organizer/state
僅回自己的／受邀共同管理的活動、本人姓名與 Email，以及 `can_create_events`。不包含其他會員、金流、設定或其他主辦人的活動。未授權回 403。

### GET /api/admin/events/:id/hosts
平台管理員／本活動負責人／共同管理者可讀主辦團隊。回 `{ owner, hosts, tickets, checkin }`；owner 為平台指定的主要負責人；hosts 有 `name,email,is_visible,can_manage,can_checkin,checkin_ticket_ids`，checkin 為預設掃描模式與鎖定狀態。

### POST /api/admin/events/:id/hosts
同上權限。body `{ name,email,is_visible,can_manage,can_checkin,checkin_ticket_ids? }`，依 Email 新增或更新；姓名最多 120 字，Email 最多 254 字。公開列名、共同管理與僅簽到權限分開設定；`checkin_ticket_ids` 只能引用本活動票種，空陣列代表全部票種。可預先加入尚未登入者，對方使用相同 Google 已驗證 Email 登入後取得權限。首次新增且已設定 Resend 時會排入三語邀請與 ICS 行事曆附件；未設定時仍保存權限，回應以 `invitation_queued` 與 `notice` 明示未寄出。不建立會員，也不授予建立其他活動的資格。

### POST /api/admin/events/:id/check-in/settings
活動管理者設定現場預設模式。body `{ mode: "standard"|"express", locked: boolean }`；locked 僅限制簽到人員切換模式，活動負責人與共同管理者仍可切換自己的工作台模式。

### DELETE /api/admin/events/:id/hosts
同上權限。body `{ email }` 移除共同主辦人；不能藉此移除主要負責人。移除後同一個 token 下次請求即失去該場權限。

既有建立／更新、刪除、讀名單、簽到及取消簽到端點，均允許本活動負責人／共同管理者；他場 ID 回 404。退款仍限平台管理員。管理員建立／更新活動可傳 `owner_id` 指定任一既有使用者為負責人，外部請求不能變更主要負責人。公開 API 僅含公開主辦人名稱 `host_names`，不包含團隊 Email 或管理權設定。

### POST /api/admin/events/:id/duplicate

活動管理者且具建立權限可將可管理活動複製為草稿。可傳 `visibility: public|private|members` 與 `times: [{starts_at,ends_at}]`，一次建立 1–30 場；省略 `times` 時保留單場舊介面。回傳 `{ok,id,slug,events}`。

活動名稱、多語內容、票種及售票期間、報名表、頁面、主辦團隊、簽到模式與設定都會複製；新活動一律為草稿，優惠碼到期日會清空。來賓、付款、通知及操作紀錄不複製。

### POST /api/admin/events/:id/registration-settings

活動管理者設定 `requires_approval`、`waitlist`、`group_registration`、`split_name` 布林值、`payment_approval`（`after_approval`／`authorize`）、`wallet_collection:{ethereum,solana}` 及可空白的 `opens_at`、`closes_at` ISO 時間。`split_name=true` 時，單人報名必須分開填寫名與姓，並以來賓語系的姓名順序保存於該場票券。錢包收集要求參加者簽署限時訊息，驗證後的公開地址可在活動名單及 CSV 查看。免費及付費票支援待審核與候補；付費票可選核准後 24 小時內付款，或先做信用卡預授權、核准後才請款。

`email_templates` 可設定 `confirmation`、`pending`、`declined` 三類通知，各含最多 160 字的 `subject` 與最多 5000 字的 `body`。留白時依收件人的中／英／日語系使用系統預設；初次待審核或候補會自動建立狀態通知，核准與拒絕沿用同一組模板。

平台管理員可一併設定 `tax: {enabled,name,rate_bps}`；`rate_bps` 為整數基點（500 代表 5%）。因活動款項由言文字統一收取，外部活動主不可修改稅金。稅額於優惠折抵後以 TWD 四捨五入，報名與加購訂單各自保存當次稅名、稅率、未稅金額、稅額與含稅總額快照。

### POST /api/admin/events/:id/regs/:registrationId/status

活動管理者核准或拒絕待審核／候補報名，`status` 為 `registered` 或 `declined`。核准時交易鎖定活動並重新驗證名額，未核准不能取得票券。

### GET /api/admin/events/:id/activity

活動管理者讀取最近 500 筆報名審核／候補操作紀錄。

### GET /api/admin/events/:id/payments

平台管理員或該活動管理者可取得該活動付費報名、已收款、Stripe 付款與退款識別碼，以及結算摘要與結算台帳。`collector` 為言文字；每筆含稅交易回傳成交當下的 `tax_snapshot`，`settlement_summary` 分開列出累計已收、成功退款、待結算、已結算、淨收與尚可安排金額。系統不代替法定報稅或發票流程。會員活動（`review_status` 非 NULL）另回：`fee_rate: 0.1`（代收金流手續費）、`ticket_ledger`（`ticket_gross_twd` 票價實收、`ticket_refunded_twd` 已退票價、`venue_fee_twd` 場地茶飲費、`tax_twd`、`refund_fee_kept_twd` 退票手續費、`settlement_twd`）、`estimated_payout_twd`＝（票價實收−已退款）×90%（不含場地茶飲費與稅金）、`expected_payout_on`（活動結束日隔天起算第 10 個台灣工作日，依人事總處 2026–2027 辦公日曆表）、`payout_account_set`、`host_charges`（主辦人手續費扣款）。

會員活動結束後，排程 `event-settlements`（每小時 15 分；Cloud Scheduler 模式由 `/internal/cron/tick` 分派）自動建立一筆 `kind='auto'` 的待撥款（`scheduled`，`created_by='system'`，每場活動只建一次），金額扣除管理員已排定／已撥金額，並扣抵同一主辦人尚未扣款的取消手續費；有退款處理中的報名時延後。實際匯款仍由管理員執行後以 PATCH 登錄。

### GET /api/admin/events/:id/revenue-share
活動票款分潤設定（KK 2026-12-28，`lib/revenue-share.js`）。活動管理者可讀。回 `{ set, revenue_share:{host_pct,deduct_dining_credit,payout,invoice_required,note}, fee_rate:0.1, examples:[{ticket_id,name,price_twd,dining_credit_twd,host_per_ticket_twd}] }`。沒設定時 `host_pct=100`、不扣餐飲額度、`payout='bank'`，等同既有公式（票價實收−退款）×90%。

### POST /api/admin/events/:id/revenue-share
只限言文字平台管理員（品牌子帳號 403）。body `{ host_pct (0–100，最多兩位小數), deduct_dining_credit?, payout?: 'bank'|'wallet', invoice_required?, note? }`，傳 `null` 清除。撥款＝Σ（票價實收−已退票價−餐飲額度〔`deduct_dining_credit` 且未退款才扣〕）×90%×`host_pct`%，無條件捨去到元。例：379 元票、附 200 元額度、50% →（379−200）×0.9×0.5＝80.55／人。設定後活動結束由排程 `event-settlements` 自動建立待撥款（平台自辦活動也適用）；`payout='wallet'` 時管理員把結算標記已撥款，金額同步入活動負責人會員錢包（`wallet_ledger` kind `topup`、`ref_type='settlement'`、冪等）。`GET /payments` 另回 `revenue_share` 與 `ticket_ledger.dining_credit_twd`／`shareable_twd`／`fee_twd`。

### POST /api/admin/events/:id/batch-table
活動統一點餐桌（KK 2026-12-28）。活動管理者可用。body `{ table?: 英數 1–8 字（預設 EV+活動月日）, venue?: 'CAFE'|'BAR'（預設依活動開始時段） }`。同桌號已開就沿用並轉成統一點餐。回 `{ ok, session_id, table, venue, qr_url }`。這桌（`table_sessions.batch_hold=true`）的客人在點餐頁按「送出」只標記 `held_at`（已確認，不進廚房、不能自行修改刪除）；POS 這桌按「出餐」才把所有已確認品項整批送單、印成一張出餐單，未確認的購物車不送。POS 桌況卡顯示「統一點餐・已確認 N 項／M 人」，並 LINE 通知員工。

#### 票種當日餐飲額度（`tickets[].dining_credit_twd`）
`POST /api/admin/events/:id/tickets` 每張票可帶 `dining_credit_twd`（0–10000 整數，預設 0）。報名成立（`registered`）的參加者，由排程 `event-credits`（每 5 分鐘，`lib/event-credits.js`）在活動開始前 3 小時把「額度×張數」存入買票人的會員錢包（`wallet_ledger` kind `event_credit`、`ref_id=報名id:v票券版本`、`expires_at`），可在 POS 以「會員錢包」付款；結帳先扣活動額度再扣一般餘額。可用至活動當天台北 23:59（活動結束較晚則至結束後 1 小時），到期收回剩餘（`event_credit_expire`）；退票／取消／活動取消收回剩餘（`event_credit_void`），收回不會讓錢包變負數。以報名當下的票種快照為準。

### POST /api/admin/events/:id/settlements

僅平台管理員可建立待結算紀錄。body：`{ amount_twd, due_on, note? }`。金額為正整數 TWD，且不可超過扣除成功退款、待結算及已結算後的尚可安排金額；`due_on` 為有效的 `YYYY-MM-DD`。建立紀錄不代表款項已撥出。

### PATCH /api/admin/events/:id/settlements/:settlementId

僅平台管理員可將待結算紀錄更新為 `{ status: "paid", reference }` 或 `{ status: "cancelled" }`。已撥款必須填可追溯的交易參考；已撥款與已取消紀錄不可再次修改，並保留在活動操作紀錄中。

### POST /api/admin/events/:id/questions

活動管理者設定 `questions` 陣列（最多 30 題）。問題含 id、type、label、required、options（選擇題）、translations（en/ja 題目）。`terms` 類型可設定內嵌三語安全富文字或 HTTPS 外部連結、閱讀後才能同意，以及同意時要求文字簽名。報名送出 `answers` 物件，以問題 id 為鍵；後端驗證必填、選項、條款閱讀及簽名並保存題目快照，名單 API 的 answers 可讀取歷史答案。

### POST /api/admin/events/:id/tickets

活動管理者設定 tickets 陣列（最多 30 種）。主辦人（organizer）在會員活動設定任何 `price_twd>0` 的票種時，活動負責人須先設定撥款帳戶（`PUT /api/me/payout-account`），否則回 409 `{ code: 'PAYOUT_ACCOUNT_REQUIRED' }`；免費票與平台管理員不受影響。欄位：id、name、description、price_twd、capacity、active、opens_at、closes_at。可選的 `token_gate` 支援 ERC-20 `{enabled,type,contract,name,minimum,decimals}` 與 ERC-721 `{enabled,type,contract,name}`。自訂票種活動報名須送 ticket_id；後端依票種計價並鎖定活動驗證票種、Token 資格及全場名額，報名保存票種快照與已驗證錢包地址。

現場簽到權限：主辦團隊可設定 `can_checkin`，不授予名單、金流或活動編輯權。簽到人員使用 `/event-checkin.html?event=<活動 id>`；驗票與取消簽到端點每次查驗該活動權限，移除後立即失效。

### GET /api/events/:slug/calendar.ics

非草稿活動可下載 RFC 5545 行事曆；時間為 UTC，文字跳脫與 UTF-8 折行。可帶 `lang=zh|en|ja`，隱藏地點不寫入檔案。

### GET /api/events/:slug/calendar/google

非草稿且未取消、有有效起訖時間的活動，重新導向 Google Calendar 預填表單，由參加者自行確認儲存。支援 `lang=zh|en|ja`，使用 UTC 時間與台灣時區；隱藏地點與私密會議連結不公開。取消或無有效時間回傳 409。

### POST /api/events/:id/view

紀錄一次活動詳情頁瀏覽，body 可含 source、campaign，各最多 120 字；依台灣日期彙總，不收集 IP。

### GET /api/admin/events/:id/insights

活動管理者查詢 `days=1|7|30|90`（1 為台灣日期的今天，其餘包含今天） 的每日來源瀏覽次數與目前報名／簽到累計；不代表不重複訪客。

### GET /api/admin/events/:id/messages

查看本活動通知草稿與逐收件人、逐通路處理紀錄。`configured` 分別指出 Email、簡訊／WhatsApp 與瀏覽器推播是否已設定。

### POST /api/admin/events/:id/messages

儲存草稿：subject、body、audience（registered／pending_approval／waitlisted／approved／checked_in）。

### POST /api/admin/events/:id/messages/:messageId/schedule

確認寄送：可傳 send_at，未傳為立即。至少須設定 Resend、Twilio 或 Web Push 之一；快照當下分眾與每位來賓已驗證、已啟用的通路，背景工作每分鐘發送。服務接受不等於送達，重試超過 23 小時轉人工核對。

### POST /api/admin/events/:id/messages/:messageId/cancel

取消尚未處理的通知；已處理或服務已接受的郵件不能撤回。

### GET /api/admin/events/:id/regs/:registrationId/history

查閱取消／退款／逾期後重新報名之前的完整快照。票款查詢亦包含歷史付款，避免重新報名覆蓋帳務。重新報名會更換 QR 票券版本，舊 QR 永久失效。

### POST /api/admin/events/:id/details

設定 mode（offline／online／hybrid）、cover_url、online_url、contact_email、hide_location。只更新這些頁面欄位，保留已建立的外部會議識別碼。公開 API、HTML metadata 與 ICS 不提供受保護地點／會議網址；有效報名者才可取得。

### GET /api/admin/events/:id/meeting

活動管理者查看自己的 Google Meet／Zoom 連接狀態，以及本活動是否已有會議、類型、建立中狀態與受保護加入網址；不回傳 OAuth token。

### POST /api/admin/events/:id/meeting/connect

以個人管理帳號取得 Google Calendar 或 Zoom OAuth 授權網址。`provider` 可為 `google-meet` 或 `zoom`，預設 Google Meet。伺服器以 HttpOnly、SameSite cookie 與限時簽章 state 保護 callback，access／refresh token 加密保存。Google 要求 `calendar.events` 與離線更新授權；Zoom scope 由 OAuth app 設定。須設定對應的 `GOOGLE_MEET_CLIENT_ID`／`GOOGLE_MEET_CLIENT_SECRET` 或 `ZOOM_CLIENT_ID`／`ZOOM_CLIENT_SECRET`，callback 分別為 `<服務自己的網址>/integrations/google-meet/callback` 與 `<服務自己的網址>/integrations/zoom/callback`（官網服務＝`PUBLIC_ORIGIN`；後台服務 `SERVICE_ROLE=admin` 時＝`ADMIN_ORIGIN`，預設 `https://admin.emoji.tw`，因為連接是從後台發起、state cookie 在後台網域）；缺設定時回 503。

### POST /api/admin/events/:id/meeting/create

建立或同步本活動的線上會議。`provider=google-meet` 時在目前管理者的 Google 主要行事曆建立專屬 Meet；以活動 ID 衍生 Calendar event ID，重試時讀回同一筆，非同步建立時回 `pending: true`。`provider=zoom` 時另傳 `kind=meeting|webinar`，建立後重試會讀回已保存的同一筆；Webinar 需 Zoom 方案與權限。完成後都將加入網址寫入受保護 `online_url`。

### DELETE /api/admin/events/:id/meeting/connection

刪除目前管理者保存的 OAuth token；query `provider` 可為 `google-meet` 或 `zoom`，預設 Google Meet。不刪除供應商端既有會議或本活動已保存的加入網址。

### POST /api/admin/events/:id/cancel

傳入公開 reason，關閉 Stripe 待付款結帳並解除預授權後取消活動；可傳 `notify` 排入取消通知。平台管理員可傳 `refund_paid: true`，從言文字統一收款帳戶將原始票與加購票的剩餘可退款金額逐筆原路退回，沿用退款台帳與冪等鍵；外部活動主無權啟動統一收款退款。取消後禁止報名與票券簽到。

會員活動（`review_status` 非 NULL）另依規格 §4.8：主辦人取消且有已付款報名時，不直接退款，改記活動紀錄 `refund_requested:<筆數>` 並寄信 `NOTIFY_EMAIL`，由管理員到票款紀錄全額退款（含場地茶飲費）；回 `pending_platform_refunds`。公開活動在活動前 7 日內（台北日曆日）取消，於 `event_host_charges` 記一筆 `cancellation` 手續費扣款＝已售票款（不含茶飲費與稅金）× 10%，從主辦人之後的自動撥款扣抵；回 `host_charge_twd`。私人活動已付場地費時回 `venue_fee_refund: { paid_twd, refund_twd, days_before }`（14 日前全退、8–13 日退 50%、7 日內不退），由管理員到 Stripe 退回原卡。平台管理員可傳 `force_majeure: true`（颱風停班停課、言文字因素）免收手續費並全退場地費。參加者已自行退票的票不再重退。

### POST /api/events/:id/ticket-options

提供 unlock_code 取得可選票種。公開回應不含解鎖碼；隱藏票種報名需同時送 ticket_id、unlock_code。票種可設定 flexible_price 與 minimum_twd，報名送 amount_twd；後端驗證最低金額，固定票價忽略自訂金額。

### POST /api/admin/events/:id/guests/import

匯入 guests（name、email），每批 1–500 位；status 可為 invited、registered（僅免費票）、pending_approval、waitlisted。可指定 ticket_id 及 unlock_code。使用交易鎖檢查名額，不足時整批回滾；重複報名預設跳過。傳入 `update_existing: true` 且指定票種時，只更新既有報名的原始票種，不覆寫姓名、報名狀態、票款、退款或加購／贈票。

`reinvite_expired: true`（只能搭配 `status: invited` 與 `send_invites: true`）：Email 已有一筆「已逾期」或「已取消」的報名時，不再略過；舊紀錄存進報名歷史，改回受邀並遞增 `ticket_version`，以新版本重新寄出邀請（`invite_<報名 id>_v<版本>`），已付款或其他狀態仍略過。受邀匯入時若指定 `ticket_id`（隱藏票再帶 `unlock_code`），邀請連結會加上 `?tt=…&unlock_code=…`，來賓點開即預選該票種。

新增受邀來賓時可傳 `send_invites: true`、`language: zh|en|ja` 與最多 1000 字的 `message`。邀請只排給本次新增者；重複 Email 會略過且不重寄。通知依已設定的 Email、收件者已驗證的 SMS／WhatsApp 與瀏覽器推播通路排入；每則都包含不放在伺服器查詢紀錄中的簽章 fragment 連結。沒有任何可用通路時整批回滾。受邀者可由連結直接確認身分、婉拒或完成報名；報名免除活動或票種審核，但仍須完成必填問題、名額檢查與付費。

### PATCH /api/admin/events/:id/regs/:registrationId/ticket

傳入 `ticket_id` 變更一筆報名的原始票種；原始團體票一起變更，加購／贈票不變。已收／已退金額與付款紀錄不變，不觸發收款；變更後提升票券版本，使舊 QR 失效。活動取消、報名失效、已簽到、票款／退款處理中或目標票種名額不足時拒絕變更。

### GET /api/admin/events/:id/coupons
### POST /api/admin/events/:id/coupons

活動管理者查看／儲存 coupons 陣列（最多 100）：code、type（percent／fixed）、value、max_uses（0 不限）、active、expires_at、per_ticket（選填布林，僅 fixed 有效）。per_ticket=true 時固定折抵按入場人數計：折抵＝value ×（張數 × 票種每組入場人數），例如每張折 50，三人同行票一組折 150；折後最低 0。預設 false＝整筆訂單折一次。

### POST /api/events/:id/quote

依 `ticket_id`、`unlock_code`、`amount_twd`、`coupon_code`、`quantity` 試算。回傳 `base_twd`、`discount_twd`、`tax_twd`、`tax_name` 與含稅 `price_twd`；稅額在優惠折抵後計算。報價不保留名額；實際報名重新鎖定活動驗證優惠次數，保存折扣與稅金快照，核准後付款沿用已核准金額。

### POST /api/events/:id/feedback

已結束活動的有效報名者可送出 rating（1–5）與 comment（最多 5000 字）；每人一份，可更新。

### GET /api/admin/events/:id/feedback

活動管理者查看評分與文字回饋；不向公眾提供來賓回饋。

多人購票：報名可傳 quantity（1–1000，且不得超過活動／票種剩餘名額）及 `additional_attendees` 陣列（name、email，不含第一位購買者），第一張票使用報名人的姓名與 Email；未提供的參加者先沿用購買者資料，之後可逐張轉票。舊版等長 attendees 仍相容。所有票屬同一票種，容量依票數扣除；優惠碼固定折抵以整筆報名計算。每位參加者有獨立 QR，ticket API 同時回傳 tickets 陣列，購買者可查看各人票券。簽到可傳 attendee_id 或掃描個人 QR；取消簽到以 attendee_id 查詢參數指定。部分人已簽到時不能自行取消整筆報名。

### PATCH /api/events/:id/attendees/:attendeeId

已登入購買者修改自己有效報名、尚未簽到的個人票，body `{name,email}`。活動需仍開放。每次修改會更換該票識別碼，舊 QR 立即失效，其他同訂單票不變。付款與取消權仍屬購買者，不會自動寄信。不存在／他人票回 404，已簽到或活動關閉回 409。

部分與分次退款：`POST /api/admin/events/:id/regs/:registrationId/refund` 可傳 `{amount_twd,request_id}`，金額為整數 TWD，request_id 為 16–80 字元唯一識別碼。同一次重試必須沿用識別碼及金額。僅平台管理員可執行，待處理退款也占用可退額度；部分退款保留票券，全額待處理暫停票券，全額成功後失效。逐筆 `event_refunds` 保存金額與服務商狀態，webhook 向 Stripe 回讀最新狀態以處理亂序通知。

活動操作紀錄支援 `?before=<id>` 游標，每頁最多 100 筆，回傳 `next`。包含活動資訊、票種、優惠碼、報名設定、題目、團隊、簽到、轉票與退款異動；歷史未記錄的操作不會回填。

### POST /api/auth/email/start

一次性 Email 登入。body `{name,email,redirect,lang}`，redirect 限允許官網來源。驗證姓名／Email；每 IP 每分鐘 10 次、每信箱每分鐘 1 次及每小時 6 次。登入碼只有 SHA-256 雜湊存入資料庫，有效 20 分鐘。缺寄信服務回 503，絕不假裝已寄出。

### POST /api/auth/handoff/confirm

LINE 登入帶回主畫面 App（KK 11/4，`lib/auth-handoff.js`）。主畫面 App 按 LINE 登入時帶 `handoff`（32 碼亂數，只存在 App 本機）給 `/auth/line`；LINE 回跳若落在另一個瀏覽器（沒有 `line_state` cookie），callback 不直接帶 token 轉址，而是把 token 加密暫存 10 分鐘並顯示核對號碼頁。body `{h,c}`，`c` 只出現在該頁，按「號碼相同」才標記可取回。錯誤或逾時回 400。

### POST /api/auth/handoff

主畫面 App 回前景時輪詢。body `{h}`，已確認回 `{token}`（只能取一次，取完即刪），否則回 `{pending:true}`；格式錯誤 400。暫存在 `site_content.auth_handoffs`（不在公開鍵），最多 300 筆。

### POST /api/auth/email/verify

body `{code}`，原子消耗一次性登入碼，回傳 `{token,redirect}`。已使用／過期／無效回 400。連結以 fragment 攜帶登入碼，確認按鈕才兌換，避免郵件預覽機器人消耗。帳號依已驗證信箱沿用，不接受請求指定角色；每次 API 授權仍以資料庫角色為準。測試以隔離資料庫建立一次性碼，未寄送真實郵件。

### POST /api/email/webhook

Resend／Svix 簽章端點，需 `RESEND_WEBHOOK_SECRET`。以原始 body、`svix-id`、`svix-timestamp` 驗證 HMAC-SHA256，時間容忍 5 分鐘，事件 ID 去重。保存寄出／送達／延遲／退信／申訴／失敗／開啟／點擊事件，透過寄信服務 ID 關聯活動通知，亂序到達不會被本機「已接受」狀態覆蓋。未設定回 503，簽章錯誤回 400。開啟／點擊追蹤仍須服務商啟用。

### GET /api/events/:id/receipt

僅付款購買者取得自己目前報名的付款明細。query `lang=zh|en|ja` 會依活動翻譯回傳名稱與地點。回傳 `receipt`，包含活動、購買者、票種、數量、未稅金額、成交稅金快照、含稅總額、付款時間與言文字收款方；若 Stripe 可取得服務商收據，另回 `url`，否則為 `null`，不阻擋本機列印或另存 PDF。無付款回 404，受讓者無法取得購買者收據。購買者可在前台補上帳單抬頭、地址、稅務資料與備註後列印；此付款明細不代表台灣統一發票或已開立稅務憑證。

### GET /api/events/:id/guests

主辦人啟用公開名單時，回傳最多 100 個已同意公開的有效參加者姓名，不含 Email 或票券。未開啟或草稿回 404。

### PATCH /api/events/:id/profile

body `{visible:boolean}`，已登入者僅能修改符合自己已驗證 Email 的有效票券公開姓名設定。轉票會重設為不公開，避免沿用原參加者同意。

### POST /api/admin/events/:id/cover

活動擁有者／共同管理者上傳封面，multipart `file`，PNG／JPEG／WebP，最多 5 MB；驗證檔頭及副檔名、使用伺服器生成檔名。沿用既有 S3 儲存，未設定時存 `uploads/events/`。成功後同步寫入 event_details.cover_url 與活動操作紀錄。跨活動拒絕，不開放一般參加者上傳。

### GET /api/events/:id/orders

購買者讀取目前報名版本的加購訂單，不含解鎖碼。每筆保留自己的票種、數量、含稅價格、`tax_snapshot` 與付款狀態。

### POST /api/events/:id/additional-tickets

有效報名購買者加購 1–1000 張票，且不得超過活動／票種剩餘名額；body `{ticket_id,quantity,unlock_code,amount_twd,lang}`。不接受需審核票種或優惠碼。原始票與加購訂單分開保存，容量同時包含有效票與保留中的加購；若活動已設定稅金，加購總額與訂單稅金快照使用相同稅率。免費直接成立，付費由 Stripe 回站／webhook 冪等核銷後才新增個人 QR。未完成加購可續付，不會覆蓋原票。

### POST /api/admin/events/:id/orders/:orderId/refund

僅平台管理員退款加購訂單，body `{amount_twd,request_id}`；支援部分／分次及冪等重試。全額成功只刪除這筆加購的有效票並釋出相同人數，原始票保留。原票退款前須先處理付費加購，避免付款仍有效卻失去整組票。

`GET /api/events/:id/receipt?order=<orderId>` 可取得自己特定加購訂單的相同付款明細與選配 Stripe 收據網址。

### DELETE /api/events/:id/orders/:orderId
購買者取消自己的免費加購訂單。交易內鎖定活動、報名與訂單；拒絕已簽到或付費票。僅撤銷該加購 QR、釋出該筆人數，原票券保留。重複取消回傳成功，不重複扣人數。

### GET /api/admin/events/:id/regs/:registrationId/timeline
活動管理者查詢單一來賓操作及郵件歷程。返回 registration、最多 200 筆 activity 與 100 筆 mail（含服務商事件）；跨活動與跨主辦人隔離。不把 accepted 當作已送達。

報名設定新增 `group_registration` 布林值，關閉後禁止多人初次報名與加購；既有票券保留。來賓 status 更新支援 registered、pending_approval、waitlisted、declined，並可設定 `notify` 與最多 5000 字的 `message`。通知與狀態寫入同一交易；未設定寄信服務時 notify=true 返回 503。已簽到、付款處理中或待退款的報名須先處理原流程。

### POST /api/admin/events/:id/regs/:registrationId/tickets
活動管理者免費贈票，body: ticket_id、quantity（1–10）。有效報名及剩餘名額檢查、鎖定容量、獨立 0 元贈票訂單與操作紀錄。不請款、不更改來賓帳號資料。

### DELETE /api/admin/events/:id/regs/:registrationId/tickets/:attendeeId
活動管理者移除單張未簽到的有效票券，至少保留一張。只減少有效票數及撤銷 QR，不退款；既有付款／退款紀錄保留。加購訂單保留原金額，quantity 表示剩餘有效張數。

### PATCH /api/admin/events/:id/messages/:messageId
編輯未發布的活動通知草稿。body: subject、body、audiences（registered、pending_approval、waitlisted、approved、checked_in、invited 可複選）、ticket_ids（空陣列表示全部票種）。受邀者不能限制票種。保留舊版 audience 單一狀態輸入相容性。

### GET /api/admin/events/:id/messages/:messageId/preview
預覽目前符合狀態與票種的購買者收件名單及總數，與排程使用同一篩選規則；不寄信。

### POST /api/admin/events/:id/messages/:messageId/publish
只發布草稿至活動頁，不寄信。僅符合目前狀態及票種的登入來賓可見，草稿／未到排程時間／取消的公告不可見。

### GET /api/events/:id/messages
登入來賓取得當前可見的最近 100 則活動公告。轉票受讓人只能讀取自己票種適用的公告；狀態切換後立即重新判斷，不沿用過往收件資格。

報名設定另支援 `feedback: {enabled, delay_hours, subject, body}`。delay_hours 為活動結束後 0–168 小時；自訂主旨或內容留白時使用來賓中／英／日語系預設。需有結束時間與寄信服務。每筆有效報名最多建立一封邀請；寄送前再次檢查啟用狀態、報名及是否已填回饋。活動提醒停用後，尚未送出的提醒也會取消。

### GET /api/events/:id/notification-settings
登入參加者或轉票受讓人讀取自己對此活動的通知偏好。返回 `settings` 的 blasts、reminders、feedback，以及各類型的 email、text、push 通路；另回已驗證電話、推播訂閱及目前可用供應商。不允許其他主辦人代查。

### PUT /api/events/:id/notification-settings
儲存自己的活動公告、活動前提醒及活動後回饋邀請開關；`channels` 可分別控制 Email、簡訊／WhatsApp、瀏覽器推播。回饋邀請只使用 Email。寄送 worker 在發送前重新檢查偏好；尚未寄出的通知會取消。報名／付款／票券狀態通知不受影響，已送交供應商的訊息無法撤回，前台公告保持可讀。

### POST /api/events/unsubscribe
免登入退訂單一活動的單一非必要通知類型。body: token、action（preview 或 unsubscribe）。token 以服務端 HMAC 綁定既有郵件識別碼，不含明文 Email，不接受任意活動／帳號指定；preview 僅回傳活動名與類型，不修改偏好。unsubscribe 只關閉該類型，重試冪等，不允許重新訂閱或取消必要票券通知。網頁連結把 token 放在 fragment，開啟後移除，需使用者明確按下確認才寫入，避免郵件掃描預覽誤退訂。

### 活動富文字內容
### GET /api/admin/events/:id/content

活動管理者讀取三語富文字與純文字內容。
### POST /api/admin/events/:id/content/preview

活動管理者傳入 `{html}`，取得伺服器清理後的 HTML，不儲存。貼上操作可另外傳入 `pasted_text`（字串、最多 100000 字）；若全文為單一支援的 HTTPS 影片網址，沿用影片白名單轉為嵌入。其他內容保留原 HTML 並清理，不會自動嵌入任意網站。
### PUT /api/admin/events/:id/content

活動管理者傳入 `{lang,html,text}`（zh/en/ja），儲存該語言並同步純文字摘要。HTML 上限 100000 字，純文字上限 10000 字；僅容許指定格式與 HTTPS 媒體，影片限 YouTube privacy-enhanced、Vimeo、Loom 嵌入網址。一般活動編輯若改變說明，會移除該語言舊富文字，避免內容不同步。

### POST /api/admin/events/:id/content/upload

活動管理者以 multipart `file` 上傳一個檔案。圖片限 PNG/JPEG/WebP 且最多 5 MB；PDF 最多 10 MB，驗證宣告格式與檔頭／結尾。回傳 `{url,type,name,size}`，主辦人插入內容並儲存後才會出現在活動頁。沿用 S3，未設定時使用本機 uploads/events；PDF 強制下載。檔案連結為公開素材，不可用於私密參加者文件。此格式檢查不是防毒掃描。

活動通知新增／修改可傳入 `body_html`（最多 100000 字）。伺服器白名單清理後保存，預覽與活動公告 API 均回傳此欄位。省略 HTML 且純文字未變時保留原格式；純文字改變時清除舊 HTML，明確傳入空字串則改回純文字。排程將 HTML 一併複製至每份寄送紀錄，郵件將上傳相對路徑轉成網站絕對網址、影片轉成連結，並保留純文字替代內容與退訂連結。

活動報名連結支援 `tt`（或 `ticket_id`）、`coupon`（或 `coupon_code`）、`unlock_code`：只預填與查價，不會自動送出報名。指定票種不存在或未開賣時選第一個可用票種，隱藏票仍須通過伺服器解鎖驗證。報名 `attribution` 支援 source/campaign/referral/medium/content/term/gclid/fbclid/li_fat_id，僅保存字串且各欄上限 256 字；核准後付款保留原報名來源。

### GET /api/admin/events/:id/embed

活動管理者讀取嵌入網站來源 `{origins:[]}`。

### PUT /api/admin/events/:id/embed

活動管理者傳入 `{origins:["https://example.com"]}`。最多 10 個精確來源，不接受萬用字元、路徑、帳密或非 HTTPS；本機測試站額外允許 HTTP loopback。空陣列停用嵌入。僅 `/embed/events/:slug` 與對應 en/ja 路徑以 CSP frame-ancestors 允許這些來源，其餘網站頁面保持 SAMEORIGIN。草稿與未啟用嵌入的活動回 404。

### GET /api/auth/session

以現有 Bearer session 驗證登入，回傳 `{authenticated:true,user_id}`，不回傳 session token 或完整帳號資料。供嵌入登入分頁與 iframe 驗證回傳的登入狀態。

### POST /api/auth/renew

以現有（仍有效的）Bearer session 換一張新的 7 天 token，回 `{ token }`。給長期開著的現場平板（POS）在到期前背景續期用；身分與管理員旗標由伺服器重新查 DB 決定，被移除管理員的帳號換到的 token 不再有後台權限。agent 金鑰與已過期的 token 不能續（403／401）。

活動／加購付費報名回應新增 `session_id`，加購另回傳 `order_id`。`POST /api/events/checkout/verify` 額外回傳 `status` 與 `order_status`；登入付款限定 Checkout 所屬帳號，免登入付款限定該 Stripe Session 自己的不可猜識別碼與訪客 metadata。嵌入頁在付款連結建立後，每 15 秒確認一次、最多 10 分鐘，並保留手動更新；不因外部網站 postMessage 就宣告付款成功。

活動公開姓名名單：`GET /api/events/:id/guests?after=<上一頁 next>` 回傳 `{guests:[{name}],next:string|null}`，每頁最多 100 個不同公開姓名。僅活動已開啟名單、有效報名且票券選擇公開姓名才列出；不提供 Email 或票券識別碼。`next:null` 表示沒有下一頁。

### POST /api/events/:id/join-online

已登入且有效報名的購買者或有效票券受讓人取得主辦人設定的 HTTPS 線上活動連結，回傳 `{url}`。草稿、預告、取消或無有效報名回傳 404；無有效連結回傳 409。按使用者累計點擊次數與首次／最近點擊時間，不記錄 IP。

活動數據 `GET /api/admin/events/:id/insights` 新增 `online: {participants, clicks}`，為全活動累計點擊連結的帳號數與次數，不受瀏覽期間篩選，不代表實際會議出席。

### POST /api/events/:id/contact-host

登入使用者透過活動專屬入口聯絡活動建立者。body：`{ message }`，訊息 1–5000 字；收件 Email 不回傳前端，寄信的 Reply-To 為來賓帳號 Email，方便建立者直接回覆。同一使用者、活動與內容使用固定 idempotency key，每個 IP 每小時最多 5 次；寄信服務未設定或未接受訊息時不顯示成功。

取消活動端點另接受 `notify: boolean`，預設 false。選擇通知但未設定寄信服務時回傳 503，不更動活動。啟用時，取消與取消通知佇列在同一筆交易提交，收件人為已報名／待付款／待審核／核准待付款／候補／請款處理中的購買者，以及有效已報名票券受讓人；依 Email 去重。回傳 `notifications_queued` 不代表已送達。取消通知屬必要狀態通知，不受公告退訂影響；不會自動退款。

取消活動可附 `reason_translations: {en, ja}`，兩欄選填、各最多 1000 字。活動頁與取消郵件依語系套用，空白翻譯沿用 `reason`。

活動數據另回傳 `registrations: [{day, bookings, self_service_bookings, registered, self_service_registered, self_service_checked_in}]`：以台灣日期依目前報名紀錄建立日彙總。`bookings` 包含後台匯入，`self_service_*` 只計前台自行報名；有效與簽到人數採查詢當下狀態，不是當日歷史快照，也不另計獨立加購筆數。範圍沿用 `days`。

## LINE 官方帳號（@338ymhys）

金鑰由後台「系統設定 → LINE 官方帳號」填，存檔一分鐘內生效；沒設定時所有 LINE 功能靜默退化，不影響訂位、結帳。

### POST /api/line/webhook
LINE Messaging API webhook（原始 body 驗 `X-Line-Signature`；未設定 503、驗章失敗 401，其餘一律 200）。處理：加好友歡迎、關鍵字自動回應（Reply，免費）、訂位提醒按鈕（會到／取消）、員工群組輸入「群組ID」回報 ID。`webhookEventId` 寫入 `line_events` 去重。

### GET /auth/line
LINE Login 入口（`?resv=<簽名 token>` 為訂位完成頁帶來的綁定；`?redirect=` 為登入後導回）。帶 `bot_prompt=aggressive` 順勢加好友。

### GET /auth/line/bind
LINE 綁定起點（只接受 `/api/me/line-link` 發的 `t`，用途 `line-bind-start`，5 分鐘內有效）：在 www 種 HttpOnly `line_state` cookie（10 分鐘、Path `/auth/line`）後轉 LINE 授權。票券無效或逾時 400，LINE Login 未設定 503。

### POST /auth/line/bind/confirm
LINE 授權改在 LINE App 完成、回跳落在另一個瀏覽器（沒有 `line_state` cookie）時，callback 不直接綁定，而是顯示確認頁（會員名稱＋遮罩信箱），本人按「確認綁定」才呼叫這支。body `{t}`（用途 `line-bind-confirm`，含會員 ID 與 LINE ID，10 分鐘內有效）。成功 `{ok:true}`；票券無效或逾時 400；LINE 已綁其他帳號 409。

### GET /auth/line/callback
LINE Login 回呼：驗 state 與 nonce、驗 id_token，完成後綁定 `users.line_user_id`；帶 `resv` 時把 LINE 掛到該筆訂位並推確認卡，導向 `/line-linked.html`。

**POST /api/reservations 新增回應欄位**：`line_url`：已設定 LINE Login 時回傳「用 LINE 收通知」連結，否則為空字串。

### GET /api/admin/line/status
超管限定。`{ configured, login, oa_id, staff_group, webhook_url, linked, segments[], survey, webhook, bot, quota, followers }`。`webhook`＝LINE 端登記的 `{ endpoint, active }`（active=false 代表 LINE Developers 沒開「Use webhook」，自動回覆與問卷都不會觸發）。`survey`＝好友問卷統計 `{ profiles, answered, opted_out, unfollowed, by_source[], by_interest[], invites_30d[] }`（`line_profiles`／`line_invites`）。`segments` 含問卷分眾 `surveyed`、`want_<cafe|bar|work|rest|events|host>`（只列未封鎖、未選「先不用通知」的好友，不必是會員）。

**好友問卷與不定時邀請**（webhook，無 API）：加好友時回歡迎＋聚落輪播（依台北時間標示四品牌營業中）＋「怎麼認識言文字」quick reply（key 同 POS 結帳調查 `source`）；接著問「想做什麼」（複選，或「先不用通知」）。舊好友在第一次觸發關鍵字時附問一次，30 天內不重問；輸入「喜好」重填。排程 `line-invites` 於台北 11:05／14:05／18:05 依標籤 multicast 一則（11 點 活動→在咖啡、14 點 活動→等等空間→約書旅、18 點 活動→三點水；活動只取 3 小時後到 7 天內的公開活動），每人間隔 7–10 天，只用當月推播額度的 80%；系統設定 `LINE_INVITES_ENABLED=0` 即停。

### POST /api/admin/line/broadcast
超管限定。body `{ segment, text, url?, preview? }`。`preview:true` 只回 `{ count }`；否則 multicast 並寫入 `line_broadcasts`，回 `{ sent }`。每小時 10 次。

### POST /api/admin/line/webhook
超管限定。把 LINE Developers 的 webhook URL 設成 `<PUBLIC_ORIGIN>/api/line/webhook` 並呼叫 LINE 的測試端點，回 `{ endpoint, test:{ success, statusCode, reason }, info:{ endpoint, active } }`。`active` 的「Use webhook」開關只能在 LINE 後台手動開。

### POST /api/admin/line/richmenu
超管限定。截圖 `/line-richmenu.html`，建立並設為預設圖文選單，回 `{ rich_menu_id }`。每小時 5 次。

排程：每天 18:00（台北）推「明天訂位」提醒卡（只掃已綁定 LINE 且尚未提醒者）。
