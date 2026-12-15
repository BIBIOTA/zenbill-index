# Debugging Report: debug-invoice-sync-post-0718

Date: 2026-07-27
Debugger: Claude (system-debugging skill)

> **本檔已去識別化。** 手機號碼、手機條碼、email、user_id 以代稱取代。完整版放在私有的 API repo：`docs/plans/2026-07-27-debug-invoice-sync-post-0718.md`。

## Symptom
- Reported behavior: 使用者反映發票同步排程自 2026/07/18 之後就沒有更新新發票。
- Expected behavior: `zenbill_worker_prod` 每天 19:00 (`0 19 * * *`) 應自動同步過去 7 天內的財政部電子發票並寫入 `invoices` 表。
- Impact: 自 2026-07-19 起，每日排程執行皆失敗，使用者帳號完全沒有新發票被同步進來，且 `sync_status` 卡在 `error`。

## Reproduction
- Status: reproduced（由 production 排程本身連續 8 天重現，非一次性偶發）
- Steps:
  1. `docker logs zenbill_worker_prod` 檢視 2026-07-20 ~ 2026-07-26 每天 19:00 的 invoice sync job 記錄。
  2. 觀察到每天流程一致：
     - `開始同步發票` → `session expired during batch, attempting re-login`（第一次呼叫 `downloadMonthInvoices` 時 session 已過期）
     - `starting login process` → `already on login page, skipping navigation` → 驗證碼辨識（`captcha_ocr`）→ `login successful` → `re-login successful, retrying batch`
     - 重新呼叫 `downloadMonthInvoices` 後，約 30~40 秒後失敗：
       `failed to fetch invoices for batch 1 after re-login (...): failed to select date range: date picker not found after trying 6 selectors`
- Environment: Production (`zenbill_worker_prod`，容器持續執行，中間僅因 2026-07-24 資料庫短暫未就緒重啟過一次；此重啟與本次 bug 無關，因為 bug 在重啟前後皆持續發生)。
- Test data / record IDs: `user_id = <user-id>`（目前唯一有效的電子發票憑證）。

## Observation Plan
| Layer | Observation method | Evidence captured |
|---|---|---|
| Worker/Cron | `docker logs zenbill_worker_prod`（structured JSON log，含 `invoice sync job started` / `processing sync job` / `sync job failed`） | 確認 cron 本身每天都有準時觸發並嘗試同步，排程本身沒有故障 |
| Playwright scraper | 同一份 log 中 `component:"playwright_scraper"` 的訊息（login 流程、captcha、re-login、date picker 選擇器嘗試） | 確認每天都進入「session 過期 → 重新登入 → 重新查詢」的分支，且登入本身回報成功 (`login successful`) |
| Browser screenshot | `docker exec zenbill_worker_prod` 讀取 `/tmp/datepicker_not_found.png`（`selectDateRange` 找不到任何日期選擇器時自動截圖），並用 Read 工具檢視 | **截圖顯示的並非搜尋頁面，而是財政部電子發票平台的「會員登入」頁面**（麵包屑：首頁 > 會員服務 > 會員登入），證明重新登入後再次導向 `SearchURL` 時，實際上又被導回登入頁 |
| Database | `docker exec zenbill_postgres psql ... invoices` / `user_einvoice_credentials` | `max(invoice_date) = 2026-07-18`，`last_synced_at = 2026-07-18 19:01:43`；`sync_status = 'error'`，`sync_error` 與 log 中最後一次失敗訊息一致 |
| Codebase history | `git log --since=2026-07-01 -- pkg/einvoice/` | 過去一個月內 `pkg/einvoice/` 完全沒有程式碼變更，排除「我們自己改壞爬蟲」的可能性，指向財政部平台端 UI/流程在 7/18~7/19 間有變動 |

## Evidence

```text
# 每天 19:00 排程都有觸發並嘗試 enqueue（排程/cron 本身正常）
{"time":"2026-07-26T19:00:00.424084301Z","level":"INFO","msg":"invoice sync job started","schedule":"0 19 * * *"}
{"time":"2026-07-26T19:00:00.439844803Z","level":"INFO","msg":"processing sync job","user_id":"<user-id>","start_date":"2026-07-19","end_date":"2026-07-26"}

# 第一次抓取即遇到 session 過期，觸發自動重新登入
{"time":"2026-07-26T19:00:07.802515138Z","level":"INFO","msg":"session expired during batch, attempting re-login","batch":1}
{"time":"2026-07-26T19:00:07.802685138Z","level":"INFO","msg":"starting login process","phone_number":"09xxxxxxxx"}
{"time":"2026-07-26T19:00:07.802698971Z","level":"INFO","msg":"already on login page, skipping navigation"}
{"time":"2026-07-26T19:01:11.045377709Z","level":"ERROR","msg":"login navigation timeout/failed","current_url":"https://www.einvoice.nat.gov.tw/accounts/login/mw?login_challenge=<redacted>","expected_pattern":"**/portal/**","error":"timeout:Timeout 60000.00ms exceeded."}
{"time":"2026-07-26T19:01:11.140057584Z","level":"WARN","msg":"captcha verification failed, still on login page","attempt":1}
{"time":"2026-07-26T19:01:14.154169793Z","level":"INFO","msg":"login successful"}
{"time":"2026-07-26T19:01:14.154180252Z","level":"INFO","msg":"re-login successful, retrying batch","batch":1}

# 重新登入「成功」後，重新查詢卻找不到日期選擇器 —— 而截圖證實此時頁面其實是登入頁
{"time":"2026-07-26T19:01:47.878282962Z","level":"ERROR","msg":"sync job failed","error":"failed to fetch invoices: failed to fetch invoices for batch 1 after re-login (2026-07-19 ~ 2026-07-26): failed to select date range: date picker not found after trying 6 selectors (screenshot saved to /tmp/datepicker_not_found.png)"}

# 此模式從 2026-07-20 到 2026-07-26 每天完全相同（僅日期區間遞增），連續 7 天無一成功

# 資料庫最後一筆成功同步時間，精準對應使用者回報的「7/18 之後沒更新」
$ psql ... -c "select max(created_at), max(invoice_date), count(*) from invoices where user_id=...;"
 2026-07-18 19:01:43.508931+00 | 2026-07-18 00:00:00 | 173

$ psql ... -c "select sync_status, sync_error, last_synced_at from user_einvoice_credentials;"
 error | failed to fetch invoices for batch 1 after re-login (2026-07-19 ~ 2026-07-26): ... date picker not found ... | 2026-07-18 19:01:43
```

Screenshot evidence（已存至 scratchpad，非 repo 一部分）：
`/tmp/datepicker_not_found.png`（容器內，2026-07-26 19:01 產生）— 明確顯示「會員登入」頁面而非搜尋頁面。

## Data Flow Trace
- Symptom observed at: `internal/usecase/invoice_sync_service.go` → `SyncInvoices` 呼叫 `scraper.GetAllInvoices` 失敗，`sync_status` 被設為 `error`，因此每天沒有新發票寫入 `invoices` 表。
- First incorrect state found at: `pkg/einvoice/playwright_impl.go` 的 `searchInvoices()`（約 line 771-823）。重新登入成功後，第二次呼叫 `downloadMonthInvoices → searchInvoices` 導向 `SearchURL`，但此時頁面實際上已被導回「會員登入」頁；`IsLoginPage(currentURL)`（`scraper.go:151`，僅用 `strings.HasPrefix(url, LoginURL)` 比對 `https://www.einvoice.nat.gov.tw/accounts/login` 這個前綴）未能偵測到這是登入頁，因此程式繼續往下嘗試 `selectDateRange()`，最終才在找不到任何日期選擇器時報錯。
- Boundary where expected became actual: **re-login 之後的 session 並未真的對 `SearchURL` 生效**（可能是財政部平台在 7/18 前後調整了登入後的 session/cookie 有效性，或針對短時間內重複自動登入的行為加上了額外的驗證/攔截），導致重新查詢時被導回一個「會員登入」頁面，但其 URL 與最初 OAuth 式登入頁（`/accounts/login/mw?login_challenge=...`）不同，才會被 `IsLoginPage()` 前綴比對漏掉。

## Working Reference
- Reference: 2026-07-18 19:01:43 之前的同步紀錄（173 筆發票成功寫入，`sync_status` 曾是 `idle`）。
- Meaningful differences: 7/18 之前的成功執行中，`session expired → re-login → retry` 這條分支要嘛沒被觸發，要嘛觸發後 retry 真的成功抓到搜尋頁；7/19 起，同一分支穩定重現「重新登入回報成功，但緊接著的查詢頁面又被導回登入頁」的狀況。程式碼本身（`pkg/einvoice/`）在此期間沒有任何 commit，可排除自身回歸，指向平台端行為變化。

## Hypothesis
我認為根本原因是：**財政部電子發票平台在 7/18 前後調整了登入後的 session 有效性或對自動化重新登入的處理方式，使得 `re-login` 流程雖然回報「login successful」，但緊接著導航到查詢頁（`SearchURL`）時，session 並未真正生效、又被導回登入頁；而 `IsLoginPage()` 只用 `strings.HasPrefix` 比對單一已知的 OAuth 登入 URL 前綴，未能涵蓋這個「二次被導回登入」情境下的實際 URL/頁面，導致程式誤判為『找不到日期選擇器』，而非正確地識別為『session 又過期了』。** 證據：(1) 排程本身每天準時觸發且無誤 (2) 登入流程本身回報成功 (3) 錯誤截圖清楚顯示登入頁而非搜尋頁 (4) 過去一個月 `pkg/einvoice/` 無任何程式碼變更 (5) 資料庫最後成功時間精準卡在 7/18。

## 修正（2026-07-27）

已直接修正 `pkg/einvoice/playwright_impl.go`（bugfix，未變更規格）：

1. **`searchInvoices()`**：偵測是否被導回登入頁時，除了原本的 `IsLoginPage(currentURL)`（URL 前綴比對）外，新增 `s.isLoginFormVisible()`——檢查頁面上是否存在手機號碼登入表單（`#mobile_phone`）。財政部平台在 session 失效時，有時會導向一個不符合 `LoginURL` 前綴的「會員登入」頁面，純靠 URL 前綴會誤判為已登入。
2. **`selectDateRange()`**：當 6 個日期選擇器都找不到時，先用 `isLoginFormVisible()` 二次確認是否其實落在登入頁；若是，回傳 `ErrSessionExpired`（而非泛用的「日期選擇器找不到」錯誤），讓上層可以正確識別為 session 問題並重試，而不是被當成永久性爬蟲錯誤直接放棄。
3. **`GetAllInvoices()`**：重新登入次數限制由「整次同步只能重登一次」改為「每個月份批次最多重登 2 次」（`maxReLoginAttemptsPerBatch = 2`）。原本的全域旗標會讓第一個批次用掉唯一的重登機會後，後續批次遇到 session 再次過期就直接失敗；現在允許同一批次在重新登入後若又被導回登入頁，可以再嘗試一次。

**驗證：**
- `go build ./...` 通過
- `go test ./pkg/einvoice/...` 全數通過
- `go vet ./pkg/einvoice/...` 無警告
- `go test ./internal/usecase/...` 有 1 個既有失敗（`TestSharedExpenseService_Delete_WithExpenseTransaction`，mock 設定問題），經確認在 stash 掉本次修改後於未修改的程式碼上同樣會失敗，與本次修正無關

## 測試環境實際驗證（2026-07-27）

在 `zenbill_api_dev` 容器內（volume 掛載修改後的原始碼，`zenbill_dev` 資料庫與 production 完全隔離，但使用同一組真實電子發票憑證）以 `cmd/manual_sync --email owner@example.com` 實際跑了 3 次：

1. **第 1 次**（`--days 3`）：**完整重現了 production 一模一樣的失敗模式**——session 過期 → 觸發 `reLoginFunc` → captcha 辨識成功 → `login successful` → 重試該批次 → 仍然「找不到日期選擇器」。截圖（`/tmp/datepicker_not_found.png` 拉出來看）證實當下確實落在「會員登入」頁面，但這次是**舊版樣式**的會員中心登入頁（有吉祥物、`手機條碼(全通用)` / `自然人憑證登入` 兩欄），**不是**先前截圖看到的新版 SPA 登入頁；本次修正新增的 `isLoginFormVisible()`（比對 `#mobile_phone` 選擇器）對這個舊版頁面沒有命中，所以這一次仍被歸類為「找不到日期選擇器」而非「session 過期」，重試次數因此提早用完、該次同步仍以失敗收場。
   - 這證實了原本的診斷方向（重新登入後落在一個偵測不到的登入頁）是對的，但財政部平台在這個情境下導向的實際上是**第三種**登入頁樣式（跟一開始的 OAuth 登入頁、跟先前截圖看到的頁面都不同），`isLoginFormVisible()` 目前用的選擇器沒有涵蓋到它。
   - 不過，`reLoginFunc` 執行到一半時已經呼叫過 `SaveSession()`，所以雖然這次同步整體回報失敗，容器裡的 session 檔案已經被更新成有效的新 session。
2. **第 2 次**（`--days 3`，緊接著跑）：因為 session 已經是新的、有效的，**完全同步成功**——`發票同步完成`，`total_invoices=13`、`new_invoices=13`、`success_rate_percent=100`，`sync_status` 變回 `idle`，`last_synced_at` 更新為當下時間。
3. **第 3 次**（`--days 10`）：同樣成功，`new_invoices=6`、`skipped_invoices=17`（重複跳過），確認冪等性正常。

**資料庫驗證（`zenbill_dev`）：**
```
測試前：count=173, max(invoice_date)=2026-07-18, sync_status='error'
測試後：count=192, max(invoice_date)=2026-07-27, sync_status='idle', sync_error=NULL
```
`invoice_date` 從卡住的 `2026-07-18` 前進到了測試當天 `2026-07-27`，新增 19 筆發票，**確認資料確實更新了**。

**誠實評估這次修正的效果：**
- ✅ 已證實有效的部分：把「整次同步只能重登一次」放寬為「每個批次最多重登 2 次」+ `IsSessionValid()` 同步補強偵測——這讓同步不再永久卡死，即使某一次同步不幸失敗，下一次執行（不論是隔天排程或手動重跑）都能利用已更新的 session 恢復正常同步。這點在測試中被直接證實。
- ⚠️ 尚未完全證實的部分：`isLoginFormVisible()` 這個「用頁面表單內容補強 URL 前綴比對」的偵測，在測試中遇到的實際登入頁態樣它沒有命中（因為那是第三種、選擇器不同的舊版頁面）。也就是說，**目前的偵測邏輯還沒有精準涵蓋所有財政部平台可能導回的登入頁樣式**，這部分是這次修正裡效果較弱、未來若再卡住需要進一步調整選擇器的地方。已加上的 `/tmp/datepicker_page.html` debug dump（`ZENBILL_APP_DEBUG=true` 時才寫檔）可在下次重現時直接抓到該頁面的完整 HTML，據以補上正確選擇器。

**結論：** 這次修正讓同步具備了「即使某次撞到這個問題也能在下一次執行時自行恢復」的韌性，並在測試環境中實際觀察到資料恢復更新；但登入頁偵測本身仍有改進空間，不是 100% 根治，建議部署後持續觀察，若再次卡住可利用新加的 HTML dump 快速定位。

**尚未完成 / 建議後續：**
- 尚未在 production 實際跑一次完整同步驗證（爬蟲需要真實憑證與即時驗證碼，無法在本機無帳密的情況下重現完整流程），建議下次 19:00 排程觸發後檢查 `docker logs zenbill_worker_prod` 與 `invoices` 表確認是否恢復同步。
- 若未來再次卡住，可考慮開啟 `ZENBILL_APP_DEBUG=true` 取得 `/tmp/search_page_before_datepicker.png` 與 HTML dump，以精確找出被導回的登入頁實際 URL/路徑。

---

# 第二輪調查（2026-08-01）：真正的根本原因

## Symptom（複查）
- 07-27 的修正已部署（`zenbill_worker_prod` 於 2026-07-27 19:28:41 重建，緊接 commit `50cb2a3` 之後），但 production 排程於 **07-28 ~ 07-31 連續 4 天以完全相同的方式失敗**，`invoices` 表仍停在 `count=173, max(invoice_date)=2026-07-18`，`sync_status='error'`。
- 關鍵訊號：每天的 log 都只有 `attempt:1`，**從未出現 attempt 2**。代表 07-27 新增的 per-batch 重試根本沒被觸發——`selectDateRange` 的失敗沒有被歸類為 `ErrSessionExpired`。

## 推翻第一輪的假設
第一輪假設「re-login 後被導回一個偵測不到的登入頁」。**這個假設是錯的。**

從 production 容器取出 `/tmp/datepicker_not_found.png`（2026-07-31 19:00 產生）檢視後發現：該頁面**是已登入狀態**——右上角有「登出」按鈕，並顯示手機號碼 `09xxxxxxxx`、手機條碼 `/XXXXXXX`、E-mail `other-user@example.com`、上次登入時間。**完全不是登入頁**。因此 `IsLoginPage()` 與新增的 `isLoginFormVisible()` 回傳 false 是**正確的**，並非偵測失靈。

真正的狀況是：session 有效，但**落在了錯誤的頁面**。

## 新增的觀測手段
原本 `selectDateRange` 失敗時只截圖、不記錄 URL，導致只能靠截圖猜頁面（且容器缺 CJK 字型，中文全是豆腐字，這正是第一輪誤判的來源）。因此在 `playwright_impl.go:1351` 新增了失敗時記錄 `current_url` 與 `page_title` 的診斷 log。

## Reproduction（dev 容器，已重現）
```bash
docker exec -e ZENBILL_APP_DEBUG=true zenbill_api_dev \
  go run ./cmd/manual_sync --email owner@example.com --days 3
```

新診斷 log 直接指出落點：
```json
{"level":"ERROR","msg":"all date picker selectors failed","tried_count":6,
 "current_url":"https://www.einvoice.nat.gov.tw/portal/btc/mobile/btc508w/main",
 "page_title":"手機條碼專區-資料設定-電子發票整合服務平台"}
```

爬蟲導航到 `btc502w/search`，卻**落在 `btc508w/main`（手機條碼專區 > 資料設定）**。

從 `/tmp/datepicker_page.html` 抽出左側選單的實際連結，證實平台的路由已改變：
```
/portal/btc/mobile/btc502w   |  發票查詢及捐贈    ← 現在沒有 /search 子路徑
/portal/btc/mobile/btc503w   |  中獎發票查詢
/portal/btc/mobile/btc508w   |  資料設定          ← 實際落點
```
該頁面沒有任何「密碼過期請變更」之類的強制攔截橫幅，就只是 SPA router 對不存在的路由做的預設導向。

## Hypothesis（已驗證）
根本原因是：**財政部平台在 2026-07 移除了發票查詢頁的 `/search` 子路徑，查詢頁改為直接掛在 `/portal/btc/mobile/btc502w`。** 程式仍使用寫死的舊路徑 `.../btc502w/search`，該路由已不存在，SPA router 因而將其導向預設頁 `btc508w/main`（資料設定）。資料設定頁上自然沒有任何日期選擇器，六個 selector 全部落空，最終以「date picker not found」這個**症狀層級**的錯誤收場，完全掩蓋了「走錯頁面」這個真因。

這也解釋了為什麼 07-27 的修正沒有效果：那次修的是「登入頁偵測」與「重試次數」，但問題從頭到尾都跟 session 無關。

## 修正
`pkg/einvoice/types.go`：
```go
SearchURL = "https://www.einvoice.nat.gov.tw/portal/btc/mobile/btc502w"  // 移除 /search
```
併同保留新增的失敗診斷 log（`current_url` / `page_title`），避免未來再次只能靠截圖猜頁面。

## 驗證（dev 容器，同一組真實憑證）
只改動 URL 常數後重跑同一條指令，**由 100% 失敗轉為完全成功**：
```
batch 1、batch 2 皆成功 → CSV 下載 → 解析
發票同步完成 total_invoices=4, new_invoices=4, failed_invoices=0, success_rate_percent=100
```
新增的 4 筆發票（全家 CK55485030 / 印華 DR50856204 / 珍煮丹 DP66532019 / 琳瑯滿目 DN90539886）皆正確寫入。

其他檢查：
- `go build ./...` 通過
- `go vet ./pkg/einvoice/...` 無警告
- `go test ./pkg/einvoice/... -count=1` 通過
- 全 repo grep 確認 `btc502w` 僅出現在 `types.go`；`InvoiceListAPI` 用的是 API 網域端點，不受此路由變更影響（搜尋 API 攔截在驗證中正常觸發）

## Production 部署與補抓（2026-08-01，已完成）

1. Commit `26a116e`（backend repo，master）。
2. 重建並重啟 production：
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml build api-prod worker-prod
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d api-prod worker-prod
   ```
   兩個容器皆正常啟動，worker 重新排定 5 個 job（invoice sync `0 19 * * *`，回溯 7 天）。
3. 補抓：由於每日排程只回溯 7 天，單靠排程會漏掉 07-19 ~ 07-25，故手動補抓 14 天。
   `cmd/manual_sync` 未包含在 prod 映像中（`Dockerfile.prod` 只 build api/worker/migrate），
   且 `.env.prod` 與 `.env.dev` 的 `ZENBILL_CREDENTIAL_ENCRYPTION_KEY` 相同，
   因此改由 dev 容器（掛載同一份修正後原始碼）指向 prod DB 執行，走的仍是 app 正常寫入路徑：
   ```bash
   docker exec -e ZENBILL_DB_NAME=zenbill_prod zenbill_api_dev \
     go run ./cmd/manual_sync --email owner@example.com --days 14
   ```
   結果：`total_invoices=30, new_invoices=26, skipped_invoices=4, failed_invoices=0, success_rate_percent=100`

**Production 驗證：**
```
invoices:  count=199 (原 173，+26), newest=2026-08-01 (原卡在 2026-07-18)
逐日確認 07-19 ~ 08-01 皆有資料（07-23 無發票為當日確實無消費，不是缺口）
user_einvoice_credentials: sync_status='idle', sync_error=NULL,
                           last_synced_at=2026-08-01 09:30:50
```

**後續觀察：** 下一次自動排程為 2026-08-01 19:00 (UTC)，屆時可確認排程路徑本身也已恢復。

## Next Action
- Route to: `spec-driven-dev:test-driven-development`（或直接修 bug，因為這是既有功能的缺陷，非規格變更）。
- Minimal fix/test direction:
  1. 強化「是否仍在登入頁」的判斷：不要只比對 `LoginURL` 前綴，改為同時檢查頁面內容特徵（例如是否存在「會員登入」文字、登入表單元素、或麵包屑 `會員服務 > 會員登入`），避免因平台改變第二個登入入口的 URL 而漏判。
  2. 在 `GetAllInvoices` 的 re-login 重試邏輯中，`downloadMonthInvoices` 重試前應該重新驗證 session 是否真的有效（例如重新檢查目前 URL/頁面狀態），而不是假設 `reLoginFunc` 回傳 nil 就代表後續請求一定會成功。
  3. 若二次被導回登入頁，應該允許至少一次「偵測到又是登入頁 → 再次重新登入」的重試（目前 `reLoginUsed` 旗標限制整個 sync 只能重新登入一次，若平台真的要求每次查詢都重新驗證，這個上限可能需要調整或改為對「同一 batch」的重試次數限制，而非整個 sync 只能一次）。
  4. 建議先用 `ZENBILL_APP_DEBUG=true` 在測試環境重跑一次，開啟 `/tmp/search_page_before_datepicker.png` 除錯截圖與 HTML dump，確認被導回的登入頁實際 URL，以便精確調整 `IsLoginPage()` 或新增偵測條件。
