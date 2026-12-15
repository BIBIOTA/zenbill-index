---
title: 共同支出備註與圖片
labels: [ready-for-agent]
status: open
created: 2026-11-29
---

# 共同支出備註與圖片

> 詞彙依循 `CONTEXT.md`：「共同支出」「個人交易」「發票匯入」「Partner 付款方式」。本 spec 由 2026-11-29 的 grilling（Q1–Q27）和之後的設計稿確認整理而成。
> 設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp 的頁面「21 共同支出備註與圖片」，稿 1–6（每張旁邊有說明便利貼）。

## Problem Statement

共同支出現在只有一行 `description`（varchar 255），沒有地方寫補充說明，也不能附收據或轉帳截圖：

1. 一筆支出的細節（含服務費、某個品項另算、尾款誰付的）只能另外用訊息講，事後對帳找不到。
2. 收據、訂房確認信、轉帳截圖沒有地方放；還款紀錄尤其需要附轉帳截圖。
3. 發票匯入並記入共同帳本時，發票明細只進個人交易的備註，對方看不到。而且現在記入共同帳本時，個人備註會被後端用「共同記帳: 說明」蓋掉：App 乾脆把欄位藏起來，Web 填了也會被丟掉（bug）。

## Solution

1. 共同支出新增**一個兩人共用的備註**（純文字、可換行、上限 1000 字），兩人都能改。
2. 共同支出可以附**最多 5 張圖片**，兩人都能新增、刪除；每張記錄上傳者。
3. 圖片存在 prod 主機的磁碟（bind mount），由 client 先壓縮，後端重新編碼、清 EXIF、產生縮圖，以 SHA-256 命名去重。圖片一律經後端用短效簽章網址提供。
4. 上傳走**暫存區**：選圖就上傳，按儲存才綁到支出；編輯時新增、刪除圖片都要按儲存才生效。
5. 所有共同支出（含已結清、還款紀錄）都能改備註和圖片；還款紀錄在列表上要開放點進去。
6. 表單欄位重排：共同支出欄位全部在上，備註與圖片接在後面，個人記帳區塊移到最後（App、Web 都改）。
7. 搜尋同時比對說明和備註；列表顯示備註第一行與圖片張數。
8. 發票匯入入口也能寫共同備註（預設帶發票明細）和加圖片；個人交易的備註改為照使用者填的存，不再被覆蓋。
9. MCP 支援讀寫備註，不碰圖片。

## User Stories

1. 我新增一筆鼎泰豐的共同支出，在備註寫「含 10% 服務費，小籠包外帶另算」，小安打開就看得到。
2. 我拍下收據加進這筆支出；上傳失敗時點一下重試，不用整筆重填。
3. 小安在同一筆支出補了一張照片，我看得到是她上傳的、什麼時候上傳的。
4. 我在編輯時把一張拍糊的圖刪掉，但改變心意按返回，那張圖還在。
5. 小安還款後，我點進那筆還款紀錄，附上 LINE Pay 的轉帳截圖，其他欄位都不能改。
6. 我在支出列表搜尋「服務費」，備註裡有這三個字的支出也會出現。
7. 我在列表上一眼看出哪幾筆有備註、有幾張圖，Web 上點張數直接放大看。
8. 我從發票匯入一筆全聯的消費並記入共同帳本，共同備註預設是發票明細，小安知道買了什麼；我的個人交易備註也保留發票明細。
9. 在電腦上我把收據截圖直接 Ctrl+V 貼進表單。
10. OpenClaw 幫我記共同支出時可以順便寫備註，也能幫我改某筆的備註。

## Implementation Decisions

### 資料

新增 migration `backend/migrations/202612xx_add_shared_expense_note_and_images.sql`：

- `shared_expenses.note text not null default ''`。長度上限 1000 字（以 Unicode code point 計，和前端計數一致）在 domain 驗證，不寫 DB constraint。
- `shared_expense_images`：
  - `id uuid pk`、`ledger_id uuid not null`（FK → `shared_ledgers`）、`expense_id uuid null`（FK → `shared_expenses`，`null` 代表還在暫存區）
  - `uploaded_by_user_id uuid not null`、`uploaded_by_actor varchar(10) not null default 'user'`（目前一律 user；欄位保留給之後）
  - `sha256 char(64) not null`、`thumb_sha256 char(64) not null`、`bytes int not null`、`thumb_bytes int not null`、`width int`、`height int`
  - `position smallint not null default 0`（綁定時依上傳順序寫入，暫不支援排序）
  - `created_at`、`bound_at timestamptz null`、`deleted_at timestamptz null`（軟刪除）
  - index：`(expense_id) where deleted_at is null`、`(ledger_id)`、`(sha256)`、`(expense_id is null, created_at)` 給暫存清理用
- Domain：`SharedExpense.Note string`；新 entity `SharedExpenseImage` 與 repository interface（domain 不 import GORM 以外的框架，沿用現有 tag 慣例）。
- 每筆支出最多 5 張「活的」圖片（`deleted_at is null`），綁定時在同一個 DB transaction 內檢查，超過回 400。

### 圖片儲存（後端）

- 根目錄由 `ZENBILL_STORAGE_IMAGES_DIR` 設定（預設 `/app/data/images`）。prod image 沒有 `config.yaml`，只有 `ZENBILL_` env 生效（見 memory）。
- 路徑：`<root>/<sha[0:2]>/<sha[2:4]>/<sha>.jpg`；縮圖同規則，另存一個檔（縮圖自己的 sha）。已存在就不重寫（去重）。
- 上傳處理（`POST /shared-ledgers/:id/images`，multipart，欄位 `file`）：
  1. 驗證呼叫者是帳本成員、帳本沒被刪除。
  2. 單檔上限 10MB（`http.MaxBytesReader`），只收 JPEG、PNG、WebP（看內容 sniff，不信副檔名）；其他格式回 415。
  3. decode → 長邊縮到 ≤ 1600px → 重新編碼 JPEG（quality 82）。重新編碼本身就會丟掉 EXIF（含 GPS）；先依 EXIF orientation 轉正再丟。
  4. 縮圖長邊 320px，JPEG quality 75。
  5. 對重新編碼後的 bytes 算 SHA-256，寫檔（先寫暫存檔再 rename，避免半檔）。
  6. 檢查帳本容量：該帳本所有未刪除與暫存中的圖片 `bytes + thumb_bytes` 加總（同一 sha 在同帳本只算一次）加上這張，超過 500MB 回 413 `ledger_image_quota_exceeded`。
  7. 建立 `expense_id = null` 的暫存列，回傳 `{ upload_id, thumb_url, url, width, height }`。
- 圖片處理用純 Go（`image/jpeg`、`image/png`、`golang.org/x/image/webp`、`golang.org/x/image/draw` 縮放、EXIF orientation 用小型套件或自己讀 tag）。**不**引入 libheif／ImageMagick（CGO 已經夠麻煩）。HEIC 由 client 轉。

### 綁定與刪除

- `POST /shared-ledgers/:id/expenses` 和 `PUT /shared-ledgers/:id/expenses/:eid` 新增：
  - `note?: string`（create 沒帶 = 空字串；PUT 是完整替換，沒帶 = 空字串，和其他欄位一樣）
  - `image_upload_ids?: string[]`：要綁上去的暫存圖。必須是**呼叫者本人**上傳、**同一帳本**、仍在暫存（`expense_id is null`、未刪除），否則 400 `invalid_image_upload`。
  - `remove_image_ids?: string[]`（只有 PUT）：要軟刪除的已綁定圖片，必須屬於這筆支出；兩個成員都能刪任何一張。
  - 綁定、刪除、支出本身的寫入在**同一個 DB transaction**；先刪再加，再檢查 ≤ 5 張。
- 新增 `PATCH /shared-ledgers/:id/expenses/:eid/attachments`，body `{ note?, image_upload_ids?, remove_image_ids? }`，只改備註與圖片：
  - 還款紀錄（`category = settlement`）的表單用這支；一般編輯照舊用 PUT。
  - MCP 改備註也用這支（只帶 `note`）。
  - 不走 lock 規則（備註與圖片永遠可改），不觸發 `SheetUpdatePending`。
- 備註、圖片都**不**列入 `AffectsSheetRow`，也不進 `SharedExpenseField` 的鎖定表；PUT 改了備註不會讓 Sheet 那列被重寫。
- 刪除共同支出（軟刪除）時，它的圖片列一併軟刪除。

### 讀取與簽章網址

- 支出的回應（list、get、create、update）新增：
  - `note: string`
  - `images: [{ id, url, thumb_url, width, height, uploaded_by_user_id, uploaded_by_name, created_at }]`（依 `position`）
  - `image_count: number`（list 也帶，列表顯示張數用；list 回應的 `images` 可以省略，只回 `image_count`，避免列表就簽一堆網址）
- 網址：`GET /shared-images/:image_id?v=thumb|full&exp=<unix>&sig=<hex>`，**不需要** Authorization header（`<img>` 帶不了 Bearer）。
  - `sig = HMAC-SHA256(ZENBILL_IMAGE_URL_SECRET, image_id|v|exp)`。
  - `exp` 對齊到「下一個整點再加 1 小時」，同一小時內簽出的網址一樣，瀏覽器和 App 能快取。
  - 過期或簽章錯回 403；圖片已軟刪除回 404。
  - 回應 `Cache-Control: private, max-age=<到 exp 的秒數>`、`Content-Type: image/jpeg`。
- App 重試載入失敗的圖時重新拿支出（取得新網址），不在 client 自己簽。

### 清理（worker）

- `cmd/worker` 加每日排程（例如 04:30）`SharedImageCleanupJob`，也可以 `cmd/image_cleanup --dry-run` 手動跑：
  1. 暫存超過 24 小時還沒綁定的列 → 刪列。
  2. 軟刪除超過 30 天的列 → 刪列。
  3. 刪列後，若某個 sha（原圖或縮圖）已經沒有任何列引用（含活的和軟刪除未滿 30 天的），才刪檔。
- api 和 worker 兩個容器都要掛同一個圖片目錄。

### 搜尋

- `SharedExpenseFilter.Query`：`description ILIKE ? OR note ILIKE ?`（同樣 escape）。
- 列表 summary（筆數、總額）跟著同一個條件。

### 個人交易備註（發票匯入，決定 A）

- `CreateSharedExpenseInput` 新增 `personal_note?: string | null`，只寫到同時建立的個人交易，共同支出本身不存（和 `wallet_id`、`country_override` 同一套規則：沒有 `payment_account_id` 時忽略；agent 呼叫時清空）。
- 有值（trim 後非空）時個人交易 `note = personal_note`；否則維持現在的 `共同記帳: <說明>`。
- 還款相關的個人交易備註（`收到還款: …`）不變。

### `@zenbill/shared`

- 型別：`SharedExpense.note`、`SharedExpense.images?`、`SharedExpense.image_count`、`SharedExpenseImage`；`CreateSharedExpenseInput` 加 `note`、`image_upload_ids`、`personal_note`；`UpdateSharedExpenseInput` 加 `note`、`image_upload_ids`、`remove_image_ids`；`UpdateSharedExpenseAttachmentsInput`。
- API client：`uploadSharedImage(ledgerId, file)`（multipart；Web 傳 `Blob`，App 傳 `{ uri, name, type }`），回傳 `StagedImage`。現有 client 預設送 JSON，要能送 `FormData` 並帶 token 與 refresh 重試。
- hooks：`useUploadSharedImage`、`useUpdateSharedExpenseAttachments`；既有的 create／update mutation 送新欄位。
- 常數：`SHARED_EXPENSE_NOTE_MAX = 1000`、`SHARED_EXPENSE_NOTE_WARN = 900`、`SHARED_EXPENSE_IMAGES_MAX = 5`、`CLIENT_IMAGE_MAX_EDGE = 1600`。
- 純函式（都要有測試）：
  - `noteFirstLine(note)`：列表顯示用，取第一個非空行並 trim。
  - `noteCount(note)`：以 code point 計。
  - `attachmentsDraft` reducer：表單的圖片草稿狀態，項目有 `existing`（已綁定，可標記 `removed`）與 `staged`（`uploading`／`failed`／`ready`）；提供 `canSubmit`（沒有上傳中的）、`remaining`（5 減去未標刪除的數量）、`toPayload()` 產生 `image_upload_ids` 與 `remove_image_ids`。Web、App 共用。
  - `formatInvoiceNote(invoice)` 從 `frontend/src/pages/InvoicesPage.tsx` 搬進 shared，App 和 Web 都用它當個人備註與共同備註的預設值。
  - `buildInvoiceSharedExpenseInput` 加 `note`（共同備註）、`personal_note`、`image_upload_ids`。

### 表單欄位順序（App、Web 都改）

- **App `SharedExpenseForm`**：描述 → 金額 → 日期 → 分類 → 付款人 → 小安 付款方式 → 分帳方式（含自訂份額）→ **備註 → 圖片** → 入帳帳戶（編輯唯讀）／計入個人記帳區塊 → 送出鈕。
- **Web `SharedExpenseFormPage`**：金額 → 分類 → 說明／日期 → 誰付的 → 小安 付款方式 → 分攤方式（含自訂）→ **備註 → 圖片** → 入帳帳戶（編輯唯讀）／「同時記入個人帳戶」面板 → 按鈕列。右側分攤預覽、手機底部送出列不變。
- 還款紀錄：上方提示改成「還款紀錄由系統產生，只能修改備註和圖片」，其他欄位照現況鎖住，出現「儲存」鈕，送 `PATCH …/attachments`。

### 備註欄位行為

- 計數顯示在標籤右側「N / 1000」；≥ 900 字變成警示色並在下方顯示「還可以輸入 X 字」；到 1000 不能再輸入。
- 輸入框跟著內容長高、不設上限，靠整頁捲動（App 用 `multiline` + `onContentSizeChange`；不在框內捲動）。
- 注意 memory 的 App IME 坑：sheet 內受控 TextInput 經 portal 回寫會打斷注音選字。備註欄放在一般 ScrollView 內，不放 sheet。

### 圖片欄位行為（表單）

- 格狀縮圖：App 一列 3 格，Web 桌面一列 5 格、手機 3 格。最後一格是「加入圖片」，滿 5 張時消失。
- 選圖後立刻壓縮並上傳到暫存區，縮圖上顯示進度；失敗顯示「上傳失敗，點一下重試」。有圖片上傳中時送出鈕停用，旁邊說明原因。
- 已綁定的圖左下角顯示「上傳者 · MM/DD」；暫存中的圖不顯示。
- 右上角 × 移除：暫存圖直接從草稿拿掉；已綁定圖標記「儲存後刪除」，可以點一下復原。返回或取消不儲存，就什麼都不變。
- 點縮圖開檢視（App 全螢幕、Web 燈箱），表單裡開的檢視有「移除」鈕，效果同 ×。
- 說明文字：新增時「圖片會先暫存，按『新增支出』後才存進這筆支出。」；滿 5 張「已達 5 張上限。刪除的圖片按『儲存』後才會移除，取消就全部復原。」；還款紀錄「例如附上轉帳截圖，方便之後對帳。」
- 容量滿（413）時 toast「帳本圖片空間已滿」。

### App 專屬

- 「加入圖片」開底部選單：拍照（`expo-image-picker` camera）、從相簿選（可多選，`selectionLimit = remaining`）、取消。要加權限說明到 `app.config.ts`。
- 壓縮：`expo-image-manipulator` 縮到長邊 1600、JPEG 0.8。HEIC 由系統轉成 JPEG。
- 全螢幕檢視（稿 2）：黑底 modal、上方關閉與「2 / 5」、下方上傳者與時間、頁點、左右滑動、雙指放大（放大時隱藏工具列、點兩下還原）、載入失敗重試。
- 不做「儲存到相簿」。

### Web 專屬

- 加入圖片：點了開檔案選擇（`accept="image/*" multiple`）；也支援把檔案拖曳到圖片區（顯示「放開以上傳（還可以加 N 張）」）與在頁面上 Ctrl/⌘+V 貼上圖片。
- 壓縮：`createImageBitmap` ＋ canvas 縮到長邊 1600，`toBlob('image/jpeg', 0.82)`。瀏覽器解不了的格式（例如桌面 Chrome 的 HEIC）在 client 端就擋下，提示「這個格式無法在瀏覽器讀取，請先轉成 JPG」。
- 燈箱（稿 5）：上方支出名稱與金額、上傳者與時間、「2 / 5」、「編輯這筆支出」、關閉（Esc）；左右箭頭與 ← → 切換；下方縮圖列；載入失敗重試。從列表開的燈箱只能看；從表單開的有「移除」。

### 列表（稿 3、稿 5）

- **App `SharedExpenseRow`**（帳本詳細頁、支出紀錄頁共用）：有備註時第三行顯示 `noteFirstLine`，一行截斷；有圖片時金額下方顯示圖示＋張數。都沒有時列高不變。
- **Web `ExpenseList`**：桌面表格說明欄下方顯示備註第一行（max 300px 截斷，`title` 放全文）；分類旁的圖片張數是按鈕，點了開燈箱（此時才去拿該筆支出的 `images`）。手機列 meta 下一行顯示備註，張數放金額下方。
- 搜尋框 placeholder 改「搜尋說明或備註」（App 為「搜尋說明或備註...」）；命中備註時在備註行標出關鍵字（client 端對 `noteFirstLine` 做 case-insensitive 標示即可，命中在第二行之後就不標）。
- **還款列開放點進編輯**：App `canEditSharedExpense` 對 settlement 改回 true（進去是只能改備註圖片的表單）；Web `ExpenseList` 對 settlement 也顯示鉛筆、手機列可點。

### 發票匯入入口（稿 6）

- Web `InvoiceSharedExpenseFields`、App `InvoiceSharedExpenseFields`：在「說明」之後加「共同備註」（預設 `formatInvoiceNote(invoice)`，計數同上）與「圖片」（同一套暫存流程，綁在共同支出上）。
- 個人「備註」欄：App 記入共同帳本時不再隱藏；兩邊都把它當 `personal_note` 送出。預設值仍是發票明細。兩欄各自編輯，互不同步。
- 提交時共同支出建立 API 一次帶 `note`、`personal_note`、`image_upload_ids`。

### MCP（`packages/mcp-server`）

- `create_shared_expense` 新增選填 `note`。
- `list_shared_expenses` 輸出補備註（第一行，截 80 字）與圖片張數。
- 新工具 `update_shared_expense_note`（`ledger_id`、`expense_id`、`note`），呼叫 `PATCH …/attachments` 只帶 `note`。agent 可以改任何一筆的備註（含已記入帳戶的），因為不碰帳戶與餘額。
- 圖片不開放給 MCP；`upload` 端點拒絕 agent token（403）。
- OpenClaw 的 toolFilter 要加入新工具。

### 部署與備份

- `docker-compose.prod.yml`：api 和 worker 都 bind mount `${HOME}/zenbill-data/images:/app/data/images`。用 bind mount 而不是 named volume，因為 macOS 上 named volume 在 Docker VM 裡，host 的 rsync 拿不到。dev compose 同樣掛 `./data/images`（加進 `.gitignore`）。
- 新 env：`ZENBILL_STORAGE_IMAGES_DIR`、`ZENBILL_IMAGE_URL_SECRET`（prod 用隨機 32 bytes，放進部署的 env 檔，不進 git）。
- `backend/scripts/db-backup.sh` 在 pg_dump 之後加 `rsync -a --delete "$HOME/zenbill-data/images/" "$BACKUP_DIR/images/"`：mirror，已存在的檔不重複複製，不受 7 天保留規則影響。誤刪靠 30 天軟刪除救，備份只防磁碟壞掉。
- 磁碟：memory 記過磁碟滿讓 prod 停擺兩次。上線前 `df` 至少 15G；每帳本 500MB 上限是第一道防線。

## Testing Decisions

- **後端**
  - domain：備註長度驗證（1000 code point 邊界、emoji）；`AffectsSheetRow` 不含備註。
  - 圖片處理單元測試：PNG／JPEG／WebP 輸入都輸出 JPEG；長邊縮到 1600；EXIF（含 GPS）被移除；orientation 6 的照片轉正；同一張圖兩次上傳 sha 相同、檔案只寫一次；不支援格式 415；超過 10MB 413。
  - 綁定規則（usecase）：別人上傳的、別的帳本的、已綁定的 upload id 都 400；超過 5 張 400；remove 別筆支出的圖 400；整個操作失敗時支出與圖片都不變（transaction）。
  - `PATCH …/attachments`：還款紀錄可以改；不設 `SheetUpdatePending`；agent 只能帶 note。
  - 簽章網址：正確簽章 200；過期、改 id、改 v 都 403；已刪除 404；同一小時簽出的網址一致。
  - 容量：剛好 500MB 可、超過 413；同 sha 不重複計算。
  - 清理：24h 暫存、30 天軟刪除、仍被引用的 sha 不刪檔（含縮圖）；`--dry-run` 不動任何東西。
  - 搜尋：命中備註、description 與 note 都命中只回一次、`%` `_` 被 escape。
  - `personal_note`：有值時寫進個人交易；空白時退回「共同記帳: 說明」；沒有入帳帳戶忽略；agent 清空。
  - repository 整合測試確認連 5435（memory：預設 5432 會靜默 skip）。
- **shared**：`attachmentsDraft` reducer 表格測試（加入、上傳成功／失敗、重試、移除暫存、標記刪除與復原、上限、`canSubmit`、`toPayload`）；`noteFirstLine`、`noteCount`；`formatInvoiceNote` 搬家後行為不變；`buildInvoiceSharedExpenseInput` 新欄位。
- **Web、App**：typecheck（App 用 `expo export` 驗證，memory：tsc baseline 本來就有錯）。在 dev API（8090）實測：新增時上傳、失敗重試、送出後兩邊都看得到；編輯刪圖再取消；還款紀錄加截圖；搜尋備註；發票匯入後個人交易與共同支出各自的備註；Web 拖曳與貼上；燈箱鍵盤切換。App 備註欄用自製 probe IME 測注音（memory：Maestro 測不出）。
- 上線前在 dev 確認 bind mount 目錄有檔、`db-backup.sh` 跑完 `images/` 有 mirror。

## Out of Scope

- 個人交易的圖片與附件。
- 圖片排序、旋轉、裁切、標註。
- OCR、從收據自動帶金額或品項。
- 圖片或備註同步到 Google Sheet（「表單」分頁維持 10 欄）。
- 每人各自一段的私人備註、備註的編輯歷史。
- MCP 上傳或讀取圖片。
- App「儲存到相簿」、Web 下載原圖。
- 圖片的推播通知（對方加了圖不通知）。
- 物件儲存（S3／R2）或 Google Drive。

## Further Notes

- **兩套不同的「備註」**：共同支出的 `note`（兩人共用、這次新增）和個人交易的 `note`（只有自己看得到、原本就有）。發票匯入時兩者預設內容相同，但存在不同的表、各自編輯。`CONTEXT.md` 要補一條「共同備註」詞彙，_Avoid_「備註」單獨使用在會混淆的地方。
- 暫存圖屬於上傳者本人：A 上傳到暫存還沒按儲存，B 看不到也綁不了。
- Web 的「拖曳上傳」「Ctrl+V 貼上」、列表圖片張數鈕直接開燈箱、燈箱縮圖列與鍵盤切換，是畫設計稿時加的；做的時候如果成本高，可以拆成獨立 issue 延後，不影響核心流程。
- 現有的還款紀錄列表項目在 App 不可點，是 `canEditSharedExpense` 擋的；打開後要確認表單對還款紀錄所有欄位都唯讀，只有備註與圖片可改，且送的是 PATCH。

## 2026-12-06 變更：列表顯示縮圖

- list API 改為每筆都帶 `images`（簽章 url／thumb_url，依 position 排序）＋`image_count`；一次批次查詢（`FindByExpenseIDs`），取代原本只算張數的 `CountByExpenseIDs`。
- Web／App 列表把「🖼 張數」換成說明下方一排小縮圖（Web 36px、App 40pt），點縮圖從那張開燈箱／全螢幕檢視（唯讀）；重試時重抓列表換新網址。
- 上面「列表不帶 images」的描述以此為準作廢。
