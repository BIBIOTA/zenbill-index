---
title: 共同帳本支出編輯
labels: [ready-for-agent]
status: done
created: 2026-10-26
---

# 共同帳本支出編輯

> 詞彙依循 `CONTEXT.md`（特別是「共同支出」「個人交易」「入帳帳戶」「Partner 付款方式」「表單分頁」「同步列索引」）。本規格新增一份 ADR：`docs/adr/0003-shared-expense-sheet-rows-update-in-place.md`。

## Problem Statement

**共同支出記錯了只能刪掉重記。** 後端 `SharedExpenseService` 只有 Create / Delete / Settle，App（`expenses/new.tsx`）與 Web（`SharedExpenseFormPage.tsx`）也只有新增表單。打錯金額、選錯分類、說明有錯字，都只能左滑刪除再重新輸入一次。

**刪掉重記的代價不小。** 刪除會回沖入帳帳戶的餘額、硬刪個人交易，Sheet 那邊要刪一列再 append 一列（時間戳變成重記的時間，列的順序也跑掉），對方還會收到一則「刪除」加一則「新增」的推播。

## Solution

1. **後端**：新增 `PUT /shared-ledgers/:id/expenses/:eid`。所有欄位都能改，但依支出的狀態鎖住部分欄位（見下表）；被鎖住的欄位送來不同的值時回 409。連著個人交易時，金額、日期、說明的變動在同一個 DB transaction 裡帶到那筆個人交易，並補上 `accounts.balance` 差額。編輯後推播給另一位成員。
2. **Sheet 同步**：已推送過的支出改了之後，下次同步時原地更新 Sheet 上的那一列，而不是 append 新列（ADR 0003）。拉資料時不會把舊值的那一列當成新列拉回來。
3. **Shared**：`useUpdateSharedExpense` hook 與鎖定規則的純函式，App 與 Web 共用。
4. **App / Web**：沿用新增表單做編輯模式。App 點一下支出那一列進入編輯；Web 每列加「編輯」按鈕。被鎖住的欄位顯示停用並說明原因。

## User Stories

1. 作為使用者，我打錯金額時，想直接把 $1,200 改成 $1,350，而不是刪掉重記。
2. 作為使用者，我想修正分類、說明的錯字、日期、拆分方式、Partner 付款方式。
3. 作為有選入帳帳戶的使用者，我改了金額後，想看到那個帳戶的餘額和交易也跟著改好，不必另外去「交易」頁修。
4. 作為使用者，我想在 App 點一下那筆支出就能編輯；在 Web 按「編輯」就能編輯。
5. 作為使用者，有些欄位不能改時，我想看到它是停用的，並知道原因（例如「已結清，金額無法修改」），而不是存檔後才收到錯誤。
6. 作為帳本的另一位成員，對方改了一筆支出時，我想收到推播，金額有變時能看到「舊 → 新」。
7. 作為有綁 Google Sheet 的使用者，我在 ZenBill 改了一筆支出後，想看到 Sheet 上原本那一列被更新，而不是多出一列，也不想在下次同步後看到 ZenBill 多出一筆舊值的重複支出。
8. 作為讓 agent 幫忙記帳的使用者，我想讓 agent 能修正它記錯的共同支出，但不想讓 agent 透過編輯碰到我的帳戶餘額。

## Implementation Decisions

### 可以改的欄位與鎖定規則

可編輯欄位：日期、分類、說明、總額、付款人（`paid_by_owner`）、拆分方式（含 CUSTOM 的 `owner_amount` / `partner_amount`）、Partner 付款方式。

**入帳帳戶不可改**：編輯 payload 不含 `payment_account_id`、`merchant_id`、`personal_category_id`、`invoice_id`；表單上以唯讀顯示（沒選就不顯示）。

| 情況 | 判斷方式 | 鎖住的欄位 | 原因文案 |
|---|---|---|---|
| 還款類支出 | `category = settlement` | 整筆不可編輯 | 還款紀錄由系統產生，無法修改 |
| 已結清 | `SettledAt != nil` | 總額、付款人、拆分方式（含各自金額） | 已結清，金額無法修改 |
| 連著個人交易 | `ExpenseTransactionID != nil` | 付款人 | 已記入帳戶，無法更換付款人 |
| 個人交易來自發票 | 連著的個人交易 `invoice_id != nil` | 總額 | 金額來自發票，無法修改 |
| Agent 編輯 | actor = agent 且 `HasLinkedTransaction()` | 整筆拒絕 | 比照刪除的 gate |

- 多個情況可同時成立，鎖住的欄位取聯集。
- 分類**不能**從其他值改成 `settlement`（回 400）。
- 「鎖住」的判斷是：送來的值與目前的值不同才算違反。前端送完整表單時，被鎖住的欄位照原值送回不會報錯。違反時回 **409**，body 帶 `{error, locked_fields: [...]}`；不默默忽略。
- 金額比較用儲存值（`decimal(19,4)`），不用浮點誤差容忍。
- 鎖定規則寫成 domain 層純函式（例如 `SharedExpense.LockedFields(linkedTx *Transaction) []string` 或等價設計），有表格測試；`@zenbill/shared` 有一份同規則的 TS 版本給表單用（見下）。後端是唯一權威，前端只是引導。

### 後端：`PUT /shared-ledgers/:id/expenses/:eid`

- Payload 與新增相同（`date, category, description, payer_name, paid_by_owner, total_amount, split_method, owner_amount, partner_amount, partner_payment_method`），全量替換，不含入帳帳戶相關欄位。
- 權限：帳本成員即可（owner、partner 都能改任何一筆，與刪除相同）；`eid` 不屬於該帳本回 404。
- `AgentScopePolicy` 加 `"PUT " + ledgers + "/:id/expenses/:eid": ScopeSharedExpenseWrite`。
- Usecase `SharedExpenseService.Update(ctx, expenseID, userID, input, actor)`，在 `txMgr.WithTransaction` 內：
  1. 讀支出（與連著的個人交易，若有）→ 套鎖定規則 → 違反就回 sentinel error（handler 轉 409）。
  2. 套新值，重新 `CalculateSplit()`；付款人變動時重設 `OwnerPaidAmount` / `PartnerPaidAmount` / `PayerUserID`（規則與 Create 相同）；總額變動時已付金額跟著變。這段與 Create 共用，抽成一個 helper，不要複製。
  3. 有 `ExpenseTransactionID` 時：`Amount = 新總額`、`OccurredAt = 新日期`、`Note = "共同記帳: " + 新說明`；餘額補差額 `UpdateBalance(accountID, -(新總額 − 舊總額))`。只動這三個欄位，不動分類、商家、`billing_period_deferred`。個人交易可能屬於另一位成員（partner 改 owner 建的支出），照改。
  4. `UpdatedByActor = actor`。
  5. 若這筆已推送過 Sheet（`GoogleSheetRowIndex != nil`）且會影響 Sheet 的欄位有變，標記 Sheet 待更新（見下節）。
- 結算的 `SettlementPersonalTransactionID` 永遠不動（已結清時金額本來就鎖住）。
- 成功後背景觸發 `syncSheetInBackground`（與 Create / Delete 相同）。
- 推播：新增 `NotificationTypeSharedExpenseUpdated = "SHARED_EXPENSE_UPDATED"`，送給另一位成員。標題「{actor 名稱} 修改了一筆共同消費」；內容：金額有變時「{說明} ${舊} → ${新}」，沒變時「{說明}」。沒有任何欄位實際改變時（送來的值全部相同）不寫入、不推播，直接回 200。
- 兩人同時編輯：最後存檔的覆蓋，不做樂觀鎖。

### Schema（新 migration）

- `shared_expenses.updated_by_actor varchar(10) not null default ''`：最後一次編輯者（`user` / `agent`），從沒被編輯過時為空字串。
- Sheet 原地更新需要的欄位（命名由實作者決定，以下為建議）：
  - `sheet_update_pending boolean not null default false`：已推送過、但之後在 ZenBill 被改過，Sheet 那一列還沒更新。
  - `sheet_synced_description varchar(255)`：上次推送（或從 Sheet 拉入）時 Sheet 上的說明，用來定位那一列。
- 不做逐欄位修改紀錄。

### Sheet 同步：原地更新（ADR 0003）

現況：推送用 `Append`，`GoogleSheetRowIndex` 只是「已同步」標記不是真實列號；刪除同步以 `created_at 時間戳|說明` 定位；拉資料以 `日期|說明` 判斷是否已存在；`repairPhantomSynced` 以說明判斷是否還在 Sheet 上。

- **定位 key**：第 0 欄時間戳是 `created_at`，編輯不改它，所以舊 key = `created_at 時間戳 | sheet_synced_description`。只有說明被改時新舊 key 才不同。
- **推送**（`SyncToSheet`，在刪除同步之後、append 之前）：找出 `sheet_update_pending = true` 的支出，讀一次表單分頁，用舊 key（沿用 `ExpenseSheetKeys` 的 Taipei / UTC 兩種格式）找到那一列，以 `ExpenseToRow` 產生新內容，`UpdateRows` 覆寫（`RAW` / `USER_ENTERED` 與 append 時一致，確保時間戳與日期欄的 `'` 前綴行為相同）。成功後清掉 pending、`sheet_synced_description = 新說明`。
- **找不到那一列**：記 warn log、清掉 pending，**不**重新 append（被手動刪掉的列代表 Sheet 那邊不要它了）。
- **更新失敗**（API 錯誤）：保留 pending，下次同步再試。
- **拉資料防重複**：`SyncFromSheet` 建 `existingSet` 時，對 `sheet_update_pending = true` 的支出，除了目前的 `日期|說明`，也要把 Sheet 上那一列的舊值算進去。由於拉資料的 key 是 `日期|說明`，而舊日期沒有存下來，實作上建議：拉資料時對每一列先算 `RowSheetKey`（時間戳|說明），若等於任一 pending 支出的舊定位 key 就跳過。
- **`repairPhantomSynced`**：對 pending 的支出用 `sheet_synced_description` 判斷是否還在 Sheet 上，不能用新說明，否則會誤判成 phantom 而重新 append。
- **還沒推送過的支出**（`GoogleSheetRowIndex == nil`）：直接改，下次推送照常 append 新值，不需要 pending。
- **帳本沒綁 Sheet**：不設 pending。
- `sheet_synced_description` 的初始化：推送（append）成功與從 Sheet 拉入時都要寫入；既有資料由 migration 以 `description` 回填（已推送過的列在編輯功能上線前不可能被改過）。
- 不寫「分帳」分頁（與現行規則相同）。
- 在 Sheet 上直接改的內容不會拉回 ZenBill（範圍外）。

### `@zenbill/shared`

- 型別 `UpdateSharedExpenseInput`（= 新增 input 去掉入帳帳戶相關欄位）；`SharedExpense` 型別加 `updated_by_actor`。
- 純函式 `getSharedExpenseLockedFields(expense, linkedTransaction?)` → `{fields: LockedField[], reasons: Record<LockedField, string>}`，與後端同一張表；vitest 表格測試。前端需要的「連著的個人交易是否來自發票」資訊：後端在 GET 單筆（或列表）回應補一個 `linked_transaction_from_invoice: boolean`，避免前端另打交易 API（由 01 issue 決定欄位名，03 照用）。
- Hook `useUpdateSharedExpense(ledgerId)`：成功後 invalidate `['shared-ledgers', ledgerId, ...]`（含 expenses、summary、receivables、expense-filters），以及 accounts、transactions（餘額可能變了）。
- 409 錯誤要能被 UI 取出 `locked_fields` 顯示。

### App

- 新路由 `app/app/shared-ledgers/[id]/expenses/[eid]/edit.tsx`。
- `SharedExpenseRow` 加 `onPress`：點一下進入編輯（左滑刪除不變）；帳本詳細頁與支出紀錄頁都生效。還款類（`settlement`）點了不進編輯（或進入唯讀畫面，由實作者決定，但不可編輯）。
- 把 `expenses/new.tsx` 的表單抽成共用元件，以 `mode: 'create' | 'edit'` 區分：編輯模式預填現有值；入帳帳戶唯讀；被鎖住的欄位停用並在下方顯示原因；按鈕文字「儲存」。
- 金額預填要除回倍數（儲存值 → 顯示值），送出時再乘回去，與新增相同。
- 收到 409 時顯示後端給的原因。

### Web

- 新路由 `/shared-ledgers/:id/expenses/:eid/edit`，沿用 `SharedExpenseFormPage.tsx` 加編輯模式（同 App 的行為：預填、入帳帳戶唯讀、鎖定欄位停用加原因）。
- `SharedLedgerDetailPage.tsx` 每列加「編輯」按鈕；還款類不顯示。
- 存檔後回到帳本詳細頁，保留原本的篩選條件與頁碼（網址參數）。

## Testing Decisions

好的測試驗證外部行為：給定支出狀態與編輯內容，回傳什麼、DB 與餘額變成什麼、Sheet 收到什麼呼叫；不驗證內部呼叫順序。

- **鎖定規則純函式**（Go 與 TS 各一份，同一組表格案例）：還款類、已結清、連著個人交易、來自發票、多個情況同時成立、照原值送回不算違反、改成 `settlement` 分類。
- **Usecase**（沿用 `shared_expense_service_test.go` 的 fake repo / txMgr）：
  - 改總額：支出、拆分、已付金額、連著的個人交易金額與帳戶餘額都正確；個人交易屬於另一位成員也照改。
  - 改日期、說明：個人交易 `occurred_at`、`note` 跟著改；餘額不動。
  - 改付款人（沒有個人交易）：已付金額與 `PayerUserID` 正確。
  - 每一種鎖定違反都回 409 sentinel，且 DB、餘額完全沒動。
  - Agent 編輯有個人交易的支出被拒；編輯沒有個人交易的支出成功，`updated_by_actor = agent`。
  - 沒有欄位實際改變時不寫入、不推播。
  - 推播內容：金額有變顯示「舊 → 新」。
  - 已推送過的支出改了 → pending；沒推送過的 → 不 pending。
- **Sheet 同步**（沿用 `sheet_sync_service_test.go` 的 fake client）：
  - pending 支出：用舊說明定位、`UpdateRows` 寫入新內容、清 pending、更新 `sheet_synced_description`；不 append。
  - 找不到那一列：清 pending、不 append。
  - 更新失敗：保留 pending。
  - 推送失敗後拉資料：舊值的那一列不會被匯入成重複支出。
  - `repairPhantomSynced` 不會把 pending 支出誤判為 phantom。
- **Handler / Router**：非成員 403；`eid` 不屬於帳本 404；409 body 帶 `locked_fields`；agent token 以 `ScopeSharedExpenseWrite` 可存取（沿用 `router_agent_*_test.go` 的 harness）。
- **Repository 整合測試**若有新增：測試預設連 5432，Postgres 在 5435，連錯會直接跳過並回報 `ok`，必須確認真的有執行。
- **UI 不寫自動化測試。** Web 以 build 驗證；App 以 `expo export` 驗證（App 的 `tsc` 在基準就有既有錯誤）。最後在 dev API（8090）上手動驗證：改一筆有入帳帳戶的支出金額，確認帳戶餘額；改一筆已推送的支出說明，確認 dev 綁的 Sheet 原地更新且下次同步沒有重複。

## Out of Scope

- 在 Sheet 上直接改的內容拉回 ZenBill（雙向同步、衝突處理）。
- 在「交易」頁改連著的個人交易時，共同支出跟著改（反方向連動）。**已知缺口**：兩邊可能不一致。
- 編輯入帳帳戶（新增、更換、移除）。
- 更換已記入帳戶的支出的付款人；已結清支出的金額修改（請刪掉重記）。
- 逐欄位修改紀錄、樂觀鎖。
- MCP 工具（`packages/mcp-server`）加上編輯工具：後續再做。後端 API 上線後，agent 直接打 API 就能用。

## Further Notes

- 這個功能動到 `backend/`、`packages/shared`、`frontend/`、`app/`，其中 `frontend/`、`app/` 是獨立的 git repo。推送 root 或 backend 的 master 會自動部署 prod 並發布公開 APK，而且打包的是主目錄當下的 working tree。**全部 issue 完成後一次合併發布**，在那之前不要推 master；push 前先 `df` 確認磁碟空間。
- 實作建議沿用 per-repo lane：Backend（01 → 02）、Shared（03）、App（04）、Web（05）。01 與 03 照本規格的 API 合約可以同時開始；02 依賴 01 的 schema；04、05 要等 03。
- 改日期不動 `billing_period_deferred`：共同支出建立的個人交易本來就不帶這個旗標；若使用者事後在交易頁設了，編輯共同支出也不去清它。
- dev 驗證（2026-10-26，帳本「Yuki & Momo」，API 層）：migration 套用到 zenbill_dev（回填 402 筆）。新增一筆入帳第一銀行 $1,200 的支出 → PUT 改成 $1,350、改日期與說明：拆分 675/675、個人交易金額／日期／note 同步、餘額 −1,200 → −1,350、推播「$1200 → $1350」；換付款人回 409 `locked_fields: [paid_by_owner]`；改成 settlement 回 400，餘額不變。測試資料已透過 API 刪除，餘額回到 0。
- **已知行為（02 回報）**：Sheet 上找不到那一列時，當次清 pending、不 append；但下一次同步 `repairPhantomSynced` 會用新說明查不到而重新 append。這與既有行為一致（任何在 Sheet 手動刪掉的 ZenBill 列本來就會被補回），若要讓「Sheet 手動刪除＝不要它」永久成立，需另開需求。
- dev Sheet 驗證（2026-10-26）：dev「Yuki & Momo」綁 `[dev] 日常記帳_Yuki & Momo`（credential 由 prod 帳本複製）。首次同步有 pushed（phantom 補回）與 pulled，之後 0/0。編輯一筆既有支出（說明、金額、日期）：pending=true → 背景同步後該列 B–J 原地更新，A 欄時間戳不變、總列數不變，pending=false、`sheet_synced_description` 更新；再同步 0/0、DB 無重複。改回原值後該列恢復原狀。
- UI 驗證（2026-10-26）：Web（vite 5173 → dev API）列表鉛筆按鈕帶篩選參數進編輯頁；預填、付款人鎖定原因、入帳帳戶唯讀、分類無「還款」；改金額 1200→1350 存檔後回到原篩選、合計更新、第一銀行餘額 −1,350。結清後編輯頁顯示「已結清，金額無法修改」（付款人、金額、分帳方式停用），改說明可存。App（Pixel_7 模擬器 + Metro）點列進編輯，同樣顯示結清鎖定，改說明存檔成功；「結清待收款」還款列點了不進編輯。測試支出與還款列已透過 API 刪除並同步，餘額回 0、Sheet 無殘留。
