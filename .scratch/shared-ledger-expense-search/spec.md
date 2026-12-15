---
title: 共同帳本支出紀錄：查看更舊的紀錄、關鍵字搜尋與條件篩選
labels: [ready-for-agent]
status: done
created: 2026-10-26
---

# 共同帳本支出紀錄：查看更舊的紀錄、關鍵字搜尋與條件篩選

> 詞彙依循 `CONTEXT.md`（特別是「共同支出」「Partner 付款方式」「標籤 vs 綁定」）。本規格不改 schema、不新增 ADR。

## Problem Statement

**App 看不到第 51 筆以後的共同支出。** 帳本詳細頁（`app/app/shared-ledgers/[id].tsx`）寫死 `useSharedExpenses(id, 1, 50)`，整頁是一個 `ScrollView`，沒有分頁也沒有載入更多。帳本用久之後，舊的紀錄在 App 上完全看不到。

**兩邊都不能搜尋或篩選。** Web（`frontend/src/pages/SharedLedgerDetailPage.tsx`）雖然有上一頁、下一頁，但想找「上次那筆好市多」或「對方用 LINE Pay 付的那幾筆」只能一頁一頁翻。後端 `GET /shared-ledgers/:id/expenses` 只接受 `page`、`page_size`。

**分類的中文名稱只有 App 有。** `CAT_LABELS` 寫在 App 的帳本詳細頁裡，Web 只有 emoji 對照，兩邊顯示不同。

## Solution

1. **後端**：支出列表 API 加上四個可以任意組合（AND）的條件：關鍵字（只比對說明）、分類、付款人、Partner 付款方式。有條件時，回應多帶符合條件的筆數與合計。另外新增一個 API，回傳帳本裡實際出現過的 Partner 付款方式，作為篩選選項。
2. **Shared**：`CAT_LABELS` 搬進 `@zenbill/shared`；支出 hooks 支援篩選條件，新增無限捲動版本與篩選選項的 hook。
3. **App**：帳本詳細頁只留最近 10 筆，加「查看全部 →」；新的「支出紀錄」頁有搜尋框、三個條件 chip、無限捲動，有條件時顯示筆數與合計。
4. **Web**：在現有分頁列表上方加搜尋框與三個下拉選單，條件寫進網址，有條件時顯示筆數與合計。

## User Stories

### 查看更舊的紀錄

1. 作為 App 使用者，我想在帳本裡一路往下滑就能看到所有的共同支出，不會停在第 50 筆。
2. 作為 App 使用者，我想在帳本詳細頁一眼看到最近 10 筆，想看更多時點「查看全部」進到完整列表。
3. 作為 App 使用者，我想在完整列表裡一樣可以左滑刪除、點擊查看，和詳細頁的操作相同。

### 關鍵字搜尋

4. 作為使用者，我想輸入「好市多」就找到說明含「好市多」的所有共同支出，不管是多久以前的。
5. 作為使用者，我想打字時不必按搜尋鍵，停下來一下就自動更新結果。
6. 作為使用者，搜尋沒有結果時我想看到「找不到符合「好市多」的支出」，而不是一片空白。

### 條件篩選

7. 作為使用者，我想只看某個分類（例如住宿）的支出。
8. 作為使用者，我想只看我付的，或只看對方付的支出；畫面上顯示的是實際名字，不是「owner / partner」。
9. 作為使用者，我想只看對方用某個付款方式（例如 LINE Pay）付的支出，舊的、已經從 Sheet 清單移除的付款方式也要選得到。
10. 作為使用者，我想把關鍵字和條件組合起來，例如「對方付的、分類餐飲、說明含『早餐』」。
11. 作為使用者，我想個別清除某個條件，全部清除後回到完整列表。
12. 作為帳本裡從來沒記過 Partner 付款方式的使用者，我不想看到一個空的付款方式選單。

### 筆數與合計

13. 作為使用者，有搜尋或篩選條件時，我想看到「找到 12 筆，共 $8,400」，例如算出今年住宿總共花了多少。合計要包含所有符合的紀錄，不只目前載入的那一頁。

### Web

14. 作為 Web 使用者，我想把帶條件的網址重新整理或分享，條件不會消失。
15. 作為 Web 使用者，我想在改變條件時回到第 1 頁，不會停在一個已經不存在的頁碼。
16. 作為同時用 Web 與 App 的使用者，我想兩邊的分類名稱一樣。

## Implementation Decisions

### 後端：支出列表（`GET /shared-ledgers/:id/expenses`）

- 新增 query 參數，全部選填，彼此 AND：
  - `q`：去掉前後空白後，用 `description ILIKE '%q%'` 比對；空字串視為沒有這個條件。**只比對 `description`**，不比對分類、付款人或付款方式。`%`、`_`、`\` 要跳脫，讓使用者輸入的字元照字面比對。
  - `category`：7 個 `domain.ExpenseCategory` 其中之一，單選；不合法回 400。
  - `payer`：`owner` 或 `partner`，以「方」為單位；不合法回 400。比對規則見下方。
  - `partner_payment_method`：完全比對原字串（標籤原封不動存放，所以也原封不動比對）。
- **付款人比對**：`payer_name` 有三種來源：App 新增的會存 `owner` / `partner`；從 Sheet 同步的會存該方的**第一個別名**（`pkg/googlesheet/mapper.go`）；更早的資料可能是其他原始名字。`payer=owner` 會篩出 `payer_name` 去掉前後空白、轉小寫後等於 `owner`，或等於 `ledger.OwnerAliases` 任一個（同樣正規化）的紀錄；`partner` 同理。兩邊的別名都對不上的舊資料，兩種篩選都不會出現（已知限制）。
- 比對 `owner` / `partner` 字面值的這段規則，與 `@zenbill/shared` 的 `resolveSharedExpensePayerName` 一致。正規化與「屬於哪一方」的判斷抽成 domain 層的純函式，有表格測試。
- 排序維持 `date DESC, created_at DESC`，軟刪除的紀錄照舊不出現。
- **筆數與合計**：只要帶了任一條件（`q` 非空，或 `category`、`payer`、`partner_payment_method` 任一個），回應就在 `pagination` 旁邊多一個 `summary: {count, total_amount}`。這是**所有符合條件的紀錄**的筆數與 `total_amount` 加總，與分頁無關；結算（`settlement`）紀錄也照算。沒有條件時不帶 `summary`。回應格式其餘部分不變（向後相容）。
- Repository 的 `FindByLedgerID` 改成接一個 `domain.SharedExpenseFilter`（例如 `{Query string, Category *ExpenseCategory, PayerNames []string, PartnerPaymentMethod *string}`）。付款人別名的展開在 usecase 層處理：usecase 讀 ledger、把 `payer=owner` 轉成要比對的名稱集合，repository 只做 `LOWER(TRIM(payer_name)) IN (...)`。合計用同一組條件另外查一次 `COUNT(*)`、`SUM(total_amount)`。
- Usecase 的 `SharedExpenseService.List` 改成接篩選條件、回傳 `(expenses, total, summary, err)`，或回傳一個結果 struct，由實作者決定。
- Agent token 打這個 endpoint 時，新參數自然就能用，不需要改 scope。

### 後端：篩選選項（`GET /shared-ledgers/:id/expense-filters`）

- 回傳 `{partner_payment_methods: string[]}`：這個帳本未刪除的支出中，`partner_payment_method` 非空的 distinct 值，依字母排序。
- 刻意用帳本**實際出現過**的值，不用 `GET /payment-methods`（Sheet 的「付款方式」分頁）。這樣不會出現選了卻篩不到的選項；已經從 Sheet 清單移除的舊值仍然選得到；帳本沒綁 Sheet 也有選項。
- 路徑用 `expense-filters`，不用 `expenses/xxx`，避免和 `/:id/expenses/:eid` 衝突，以後要加其他選項也有地方放。
- 需要帳本成員身分，和其他帳本 API 一樣。加進 `AgentScopePolicy`，scope 是 `ScopeSharedLedgerRead`。
- 不寫入資料。

### `@zenbill/shared`

- `SHARED_EXPENSE_CATEGORY_LABELS`：把 App 的 `CAT_LABELS` 搬過來（含 emoji，例如 `🍽️ 餐飲`），並匯出依固定順序排好的分類選項陣列，供選單使用。App 和 Web 都改用這一份。
- 型別 `SharedExpenseFilters = {q?, category?, payer?: 'owner' | 'partner', partner_payment_method?}`；型別 `SharedExpenseListSummary = {count, total_amount}`；`PaginatedResponse` 的支出列表回應可以帶選填的 `summary`。
- 純函式（vitest）：
  - `hasActiveSharedExpenseFilters(filters)`：`q` 去掉前後空白後非空，或任一條件有值。
  - `sharedExpenseFiltersToQuery(filters)` ↔ `parseSharedExpenseFilters(params)`：與 API／網址參數互轉。不合法的 `category`、`payer` 解析時直接丟掉，不丟錯；空字串視為沒有條件。
- Hooks：
  - `useSharedExpenses(ledgerId, page, pageSize, filters?)`：維持現有呼叫方式，多一個選填的篩選參數。query key 帶上 filters。
  - `useInfiniteSharedExpenses(ledgerId, filters, pageSize = 20)`：寫法比照 `useInfiniteTransactions`。
  - `useSharedExpenseFilterOptions(ledgerId)`：呼叫 `expense-filters`。
  - 新增、刪除支出成功時，除了現有的 invalidate，也要 invalidate `['shared-ledgers', ledgerId, 'expense-filters']`。新的 query key 都放在 `['shared-ledgers', ledgerId, 'expenses', ...]` 底下，讓現有的 invalidate 自動涵蓋。

### App

- **帳本詳細頁**：支出改成只取最近 10 筆（`useSharedExpenses(id, 1, 10)`）。標題「支出紀錄」旁邊放「查看全部 →」，連到新頁面。總筆數超過 10 筆時才顯示。
- **新頁面** `app/app/shared-ledgers/[id]/expenses.tsx`（檔名可依 expo-router 現有結構調整，`[id].tsx` 與 `[id]/` 並存時要確認路由正常）：
  - 頂端是搜尋框，有 300ms debounce，比照 `(tabs)/transactions.tsx`。
  - 搜尋框下面一排 chip：`分類 ▾`、`付款人 ▾`、`付款方式 ▾`。點了跳出選單；選了之後 chip 變成實心，顯示選到的值與 ✕，點 ✕ 清除。付款人選項顯示雙方實際名稱（`getSharedLedgerPartyDisplayName`）。帳本沒有任何 Partner 付款方式時，隱藏付款方式 chip。
  - 有條件時，在列表上方顯示「找到 N 筆，共 {幣別符號}{合計}」，數字來自後端 `summary`。
  - 用 `FlatList`、`onEndReached` 做無限捲動，每頁 20 筆；載入中在底部顯示 spinner。
  - 空狀態：有關鍵字時顯示「找不到符合「{q}」的支出」；只有條件、沒有關鍵字時顯示「沒有符合條件的支出」；完全沒有條件時顯示「還沒有支出紀錄」。
- 支出列表的那一列（說明、Agent 標記、日期、分類、付款人、付款方式、金額、左滑刪除）從 `[id].tsx` 抽成元件，詳細頁和新頁面共用，行為不變。
- App 改用 shared 的分類名稱。

### Web

- `SharedLedgerDetailPage.tsx` 的支出列表上方加搜尋框（debounce 300ms）與三個下拉選單（分類、付款人、付款方式）。付款人選項顯示雙方實際名稱；帳本沒有任何 Partner 付款方式時，隱藏付款方式選單。
- 條件寫進網址：`q`、`category`、`payer`、`partner_payment_method`，用 shared 的互轉函式。任一條件變動時刪掉 `page`（回到第 1 頁）。條件區旁邊放「清除條件」。
- 有條件時，在列表上方顯示筆數與合計。空狀態的文案和 App 相同。
- 分頁與每頁 20 筆維持不變。
- 分類顯示改用 shared 的分類名稱。

## Testing Decisions

好的測試只驗證外部行為：給定帳本與支出、給定條件，回傳哪些紀錄、筆數與合計是多少；不驗證內部呼叫順序。

- **付款人歸屬純函式**（domain，表格測試）：`owner` / `Owner` / ` owner `、等於第一個別名或其他別名、大小寫與前後空白不同、雙方都對不上、別名清單為空。
- **Repository**（整合測試，或 usecase 搭配 fake repo，由實作者依現有測試慣例決定）：
  - `q` 只比對 `description`；分類、付款人或付款方式含有關鍵字的紀錄不會被比中。
  - `q` 含 `%` 或 `_` 時照字面比對。
  - 四個條件兩兩組合、全部組合都是 AND。
  - `summary` 的筆數與合計涵蓋所有符合的紀錄，跨頁也一樣；含結算紀錄；沒有條件時不帶 `summary`。
  - 軟刪除的紀錄不出現在列表、合計與篩選選項中。
  - 分頁的 `total` 是符合條件的總數。
- **Handler**：`category`、`payer` 不合法回 400；非帳本成員回 403；空白的 `q` 等於沒帶。
- **篩選選項**：只回傳非空、未刪除、這個帳本的 distinct 值，有排序；agent token 用 `ScopeSharedLedgerRead` 可以存取（沿用 `router_agent_*_test.go` 的 harness）。
- **`@zenbill/shared` 純函式**（vitest）：`hasActiveSharedExpenseFilters`、篩選條件與參數互轉（含不合法值、空字串）、分類名稱涵蓋全部 7 個 key（和後端的 `ExpenseCategory` 對照）。
- **UI 不寫自動化測試。** Web 以 build 驗證；App 以 `expo export` 驗證（App 的 `tsc` 在基準狀態就有既有錯誤）。
- Repository 整合測試若有新增，要注意測試預設連 5432，但 Postgres 在 5435；連錯時會直接跳過並回報 `ok`，必須確認真的有執行。

## Out of Scope

- 月份或日期區間篩選。
- 關鍵字比對說明以外的欄位；多個關鍵字（以空白拆開做 AND）。
- 分類多選。
- 用「我」「對方」這類相對稱呼比對付款人；別名對不上任何一方的舊資料的付款人篩選。
- MCP 工具（`shared/mcp-server`）加上搜尋、篩選參數：後續再做。後端參數上線後，agent 直接打 API 就能用。
- 個人交易的搜尋改善。
- 改變排序方式。

## Further Notes

- Web 已經有分頁，所以「查看更舊的紀錄」主要是 App 的問題；搜尋與篩選則是兩邊都要做。
- 「Partner 付款方式」是標籤不是綁定（`CONTEXT.md`、ADR 0001），所以篩選選項取自資料本身，比對也是完全比對原字串，不經過任何正規化。
- 這個功能動到 `backend/`、`frontend/`、`app/`、`packages/shared` 四處，其中 `frontend/` 和 `app/` 是獨立的 git repo。推送 root 或 backend 的 master 會自動部署到 prod 並發布公開 APK，而且打包的是主目錄當下的 working tree。**全部 issue 完成後一次合併發布**，在那之前不要推 master。
- 實作方式建議沿用 per-repo lane：Backend（01、02）、Shared（03）、App（04）、Web（05）。Backend 和 Shared 照本規格的 API 合約可以同時開始；App、Web 要等 03 完成。全部完成後，在 dev API（8090）上用同一組條件比對 App、Web 的筆數與合計是否一致。
- dev 驗證（2026-10-26，帳本「Yuki & Momo」全量資料）：API 的筆數與合計和用全量資料獨立重算的結果一致（分類篩選、owner + partner 筆數加總等於全部，每筆都歸得到一方；分類＋partner 組合條件一致；`q=全` 沒有誤中付款方式「全支付」）。Web、App 用同一組條件顯示相同數字；App 無限捲動可載到最舊的一筆。
- 驗證時發現 dev API 容器還停在 Go 1.25 image（backend a76fac4 把 go.mod 升到 1.26 後，air 就一直編譯失敗，dev API 沒有在跑）。已用 `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build --no-deps api-dev` 重建，與本功能無關。
