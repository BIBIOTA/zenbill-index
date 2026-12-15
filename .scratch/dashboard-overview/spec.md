---
title: 總覽頁改善（口徑標示、上月同期比較、可點擊導覽、信用卡待繳）
labels: [ready-for-agent]
status: done
created: 2026-10-15
---

# 總覽頁改善

> 詞彙依循 `CONTEXT.md`（特別是「個人交易」「幣別金額」「匯率」）。本規格不改 schema、不新增 ADR。

## Problem Statement

總覽頁（App `app/app/(tabs)/index.tsx`、Web `frontend/src/pages/DashboardPage.tsx`）目前有三類問題。

**數字口徑不一致、也沒說明。**

- 淨資產趨勢只算台幣、非股票帳戶，上方的淨資產卡卻包含股票與外幣，兩者最後一個點對不上，畫面沒有任何說明。
- 本月支出、本月收入、本月分類只算台幣帳戶的交易。在日本刷卡、從 JPY 帳戶付的錢完全消失，畫面也沒提示。
- Web 把已封存帳戶算進資產總計，App 沒有，兩邊淨資產不同。

**看得到數字，卻沒有下一步。**

- 本月支出只有一個數字，看不出比平常多還少。
- 本月分類圓餅圖不能點，想知道「餐飲花在哪」要自己去交易頁翻。
- Web 的統計卡都不能點；App 只有待處理發票、待收款項能點。
- 信用卡哪張快要繳、要繳多少，只能一張一張點進帳戶詳細頁看。

**App 與 Web 行為分歧，App 少了基本操作。**

- App 總覽不能下拉重新整理，要更新數字只能切換分頁。
- Web 最近交易固定 5 筆，App 是「近 3 天」；Web 標題還是英文「Dashboard」。

## Solution

App 與 Web 一起改，共用的計算邏輯放在 `@zenbill/shared`，後端只算一份。

1. **口徑標示與一致性**
   - 淨資產趨勢標題旁加註「台幣帳戶，不含股票」。
   - 支出趨勢、本月分類加註「僅台幣」；本月有外幣支出時，列出未計入的金額（依幣別）。
   - Web 資產總覽排除已封存帳戶；標題改為「總覽」；最近交易改為「近 3 天」。
   - App 總覽可下拉重新整理。
2. **外幣分列＋上月同期比較**
   - 本月支出、本月收入主數字為台幣，副標列其他幣別（做法同「待收款項」）。
   - 本月支出加「較上月同期 ±N%」，只比台幣。不做月底預估。
3. **可點擊導覽**
   - 交易頁支援以網址參數篩選分類、類型、月份，頂端顯示可移除的篩選標籤。
   - 點本月分類 → 交易頁「該分類＋本月＋支出」（圓餅圖只統計支出，帶上類型數字才對得上；使用者可移除「支出」標籤看全部類型）；點本月支出／收入 → 交易頁「本月＋支出／收入」。
   - Web 待處理發票 → 發票頁；待收款項 → 待收款頁（與 App 一致）。
4. **信用卡待繳卡片**
   - 後端新增 `GET /accounts/credit-card-dues`，回傳每張卡上期帳單的應繳、已繳、繳款日。
   - 總覽顯示「應繳 / 已繳」進度，已繳 ≥ 應繳打勾；結帳日後到繳款日之間顯示，過繳款日消失。

## User Stories

### 口徑與一致性

1. 作為使用者，我想知道淨資產趨勢不含股票與外幣，這樣我不會誤以為趨勢最後一點就是我的淨資產。
2. 作為會出國消費的使用者，我想在本月支出看到外幣另列的金額，這樣我知道這個月還有多少錢沒算進台幣總額。
3. 作為使用者，我想在本月分類圖下看到「另有 ¥12,300 未計入」，這樣我知道圓餅圖不是全部。
4. 作為同時用 Web 與 App 的使用者，我想兩邊的淨資產數字相同，這樣我不用懷疑哪邊算錯。
5. 作為 App 使用者，我想下拉總覽就更新所有數字與股價，這樣我記完帳或過一段時間回來時不用切換分頁。
6. 作為 Web 使用者，我想最近交易和 App 一樣顯示近 3 天，標題是中文「總覽」。

### 上月同期比較

7. 作為使用者，我想看到本月到今天為止的台幣支出比上月同期多或少幾 %，這樣我在月中就能判斷要不要收斂。
8. 作為使用者，在 3/31 看比較時，我想它拿 2 月整月（到 2/28）比，而不是出錯或比到 3 月。
9. 作為使用者，上月同期支出為 0 時，我不想看到「+∞%」這種無意義的數字。

### 可點擊導覽

10. 作為使用者，我想點本月分類圖的「餐飲」，直接看到本月所有餐飲支出。
11. 作為使用者，我想點「未分類」，看到本月所有沒分類的支出，好去補分類。
12. 作為使用者，我想點本月支出（或收入）卡，看到本月所有支出（或收入）交易。
13. 作為使用者，我想在交易頁看到目前套用的篩選標籤，並可以個別移除，移除全部後回到完整列表。
14. 作為 Web 使用者，我想把篩選後的交易頁網址分享或重新整理，篩選條件不會消失。
15. 作為 Web 使用者，我想點待處理發票、待收款項卡跳到對應頁面，和 App 一樣。

### 信用卡待繳

16. 作為有多張信用卡的使用者，我想在總覽看到哪幾張卡已結帳待繳、各要繳多少、還剩幾天，依繳款日排序。
17. 作為使用者，我想看到每張卡「應繳 / 已繳」，分次繳款時能看到累計已繳多少。
18. 作為使用者，我想繳清的卡打勾、在繳款日前仍顯示，這樣我能確認繳款有被算到。
19. 作為啟用自動扣款的使用者，我想看到「將自動扣款」標示，自動扣款入帳後自動打勾，不用我做任何事。
20. 作為使用者，過了繳款日、或上期根本沒有應繳金額的卡我不想看到；沒有任何待繳的卡時，整張卡片不出現。
21. 作為使用者，沒設定結帳日或繳款日的卡不要出現在待繳卡片上。

## Implementation Decisions

### 後端：交易統計（`GET /transactions/stats`）

- 現有 `monthly`、`current_month_categories` 維持只算台幣、非股票帳戶，回應格式不變（向後相容）。
- 新增欄位：
  - `current_month_other_currencies`：本月非台幣、非股票帳戶的支出與收入，依幣別分列 `[{currency, expense, income}]`，沒有時為空陣列。
  - `mtd_comparison`：`{current_mtd_expense, previous_mtd_expense}`，只算台幣。
- **上月同期**的定義：本月 1 日 00:00 到今天 23:59:59，對比上月 1 日到「上月同一天」；上月沒有這一天時取上月最後一天（3/31 → 2/28 或 2/29）。百分比由前端計算，`previous_mtd_expense` 為 0 時不顯示百分比。
- 計算放在 repository 的 `GetMonthlyStats` 同一處，日期邊界的計算抽成可單元測試的純函式。

### 後端：交易列表篩選（`GET /transactions`）

- `domain.TransactionFilter` 新增 `CategoryID *uuid.UUID` 與 `Uncategorized bool`。
- query 參數 `category_id=<uuid>` 或 `category_id=none`（代表 `category_id IS NULL`）；不合法時回 400。
- 帶 `category_id` 時走 `FindByUserIDWithFilters` / `CountByUserIDWithFilters`（已經 Preload Merchant/Category/Account），和 `type`、`search`、日期一樣能組合。
- 同時帶 `account_id` 與 `category_id` 時，和現在帶 `type` 一樣走組合查詢（不提供 running balance）。
- 背景：App 總覽在 `index.tsx` 有一段註解說日期範圍查詢沒有 Preload，所以「近 3 天」改在前端篩選。目前 `FindByDateRange` 與 `FindByUserIDWithFilters` 都已經 Preload。issue 03 要驗證這件事；若屬實，就更新那段過時的註解（「近 3 天」的實作不必因此改寫）。

### 後端：信用卡待繳（`GET /accounts/credit-card-dues`）

- 對象：該使用者 `type = CREDIT`、未封存、`closing_day` 與 `payment_due_day` 都有值的卡。
- 對每張卡算「最近一次已結帳的週期」（上期）：
  - 週期範圍必須與 `@zenbill/shared` 的 `getBillingCycle(closingDay, -1)` 完全一致，包含結帳日 31 遇到短月的行為；繳款日與 `getPaymentDueDate(closingDay, paymentDueDay, -1)` 一致。後端用 Go 實作同樣規則，以表格測試對照 TS 的結果。
  - 應繳金額沿用帳戶詳細頁的口徑：用現有 `FindByAccountIDAndDateRangeWithDeferred`（處理延到下期的交易）取得該週期的交易，套用與 `computeCycleNetAmountDue` 相同的規則（EXPENSE、INCOME、SETTLEMENT 計入，TRANSFER 不計入）。
  - 已繳金額：`occurred_at` 在結帳日次日 00:00 到今天之間，且 `target_account_id = 該卡` 的 TRANSFER 金額加總。結帳日前的提前繳款不計入（已知限制）。
- 只回傳「今天介於結帳日次日與繳款日（含）之間」的卡；依繳款日升冪排序。
- 上期應繳 ≤ 0（沒有消費或淨退款）的卡不回傳：沒有東西要提醒。應繳 > 0 且已繳清的卡仍回傳，讓使用者在繳款日前看到打勾。（2026-10-15 dev 實測後決定：9 張卡中 6 張應繳為 0，會淹沒真正要繳的卡。）
- 回應每筆：`account_id`、`name`、`currency`、`cycle_start`、`cycle_end`、`due_date`、`amount_due`、`amount_paid`、`auto_pay_enabled`。
- 不寫入任何資料，所以不需要 DB transaction。
- 計算邏輯放在 usecase 層（例如 `CreditCardDueService`），handler 只負責轉換格式。

### `@zenbill/shared`

- 型別：`TransactionStats` 加上兩個新欄位；新增 `CreditCardDue`；`useTransactions` 的參數加 `category_id`。
- Hook：`useCreditCardDues()`。
- 純函式：
  - `mtdChangePercent(current, previous)`：`previous` 為 0 時回 `null`。
  - `filterRecentTransactions(transactions, now, days)`：從 App 總覽抽出來，App 與 Web 共用。
  - `creditCardDueStatus(due, today)`：回傳剩餘天數與是否已繳清（`amount_paid >= amount_due`）。
  - 交易頁篩選參數 ↔ 網址參數的轉換（`category_id`、`type`、`month` → `start_date`/`end_date`）。

### 前端（App + Web）

- **總覽版面順序**：資產總覽 → 統計卡 → **信用卡待繳**（沒有時不出現）→ 股票投資 → 淨資產趨勢 → 支出趨勢 → 本月分類 → 近 3 天交易。
- 本月支出卡：主數字台幣；副標依序是「較上月同期 +12%」與外幣金額（例如「另 ¥12,300」）。本月收入卡只顯示外幣副標。
- 本月分類：每一列可點；圓餅圖下方有外幣支出時顯示「另有 ¥12,300 未計入」。
- 信用卡待繳每一列：卡名、`應繳 / 已繳`、繳款日與「剩 N 天」（當天顯示「今天」），已繳清打勾，啟用自動扣款時加「將自動扣款」。點了進帳戶詳細頁。
- **交易頁篩選**：
  - Web 用 `useSearchParams`，沿用現有 `type` 參數，新增 `category_id`、`month`（`YYYY-MM`）。
  - App 用 expo-router 的 `useLocalSearchParams`。交易分頁現有的類型篩選改成讀寫路由參數，總覽用 `router.push({ pathname: '/(tabs)/transactions', params })` 帶入。
  - 頂端顯示篩選標籤（分類名、月份、類型），可個別移除；類型篩選 chip 與「類型」標籤是同一個狀態。
- **App 下拉重新整理**：`ScrollView` 加 `RefreshControl`，重新抓總覽所有 query（帳戶、統計、趨勢、待處理發票、交易、共享帳本與摘要、信用卡待繳），並觸發股價更新；不觸發發票同步。
- **Web**：資產總覽改用 `selectableAccounts` 排除封存帳戶（跟 App 用同一個判斷）；標題「總覽」；最近交易用 `filterRecentTransactions` 改成近 3 天、最多 10 筆，加「查看全部」。
- 口徑文字：
  - 淨資產趨勢：「台幣帳戶，不含股票」
  - 支出趨勢、本月分類：「僅台幣」

## Testing Decisions

好的測試只驗證外部行為：給定交易與日期，回應的數字、篩選結果是什麼；不驗證內部呼叫順序。

- **上月同期日期邊界**（純函式，表格測試）：月中（10/15 → 9/1–9/15）、月底遇短月（3/31 → 2/1–2/28、閏年 2/29）、1 月（1/10 → 去年 12/1–12/10）、每月 1 日。
- **統計 repository**：
  - 外幣帳戶的支出出現在 `current_month_other_currencies`，不影響台幣 `monthly`。
  - 股票帳戶交易不計入任何欄位。
  - `mtd_comparison` 只計入同期範圍內的台幣支出。
- **交易篩選 repository/handler**：
  - `category_id=<uuid>` 只回傳該分類；`category_id=none` 只回傳分類為空的交易。
  - 與 `type`、日期組合正確；分頁總數正確。
  - 回傳的交易帶有 Merchant/Category/Account。
  - 不合法的 `category_id` 回 400。
- **信用卡待繳 usecase**（沿用帳戶、交易的 fake repos）：
  - 週期範圍與繳款日和 TS 版一致：結帳日 5/15/31、繳款日在結帳日之前或之後、跨年、2 月。
  - 應繳金額：延到下期的交易被排除、從上期延入的交易被計入；TRANSFER 不計入應繳。
  - 已繳金額：分次繳款加總；自動扣款建立的 TRANSFER 計入；結帳日當天或之前的轉帳不計入。
  - 顯示期間：結帳日當天不出現、結帳日次日出現、繳款日當天出現、繳款日次日不出現。
  - 封存、缺結帳日或繳款日的卡不出現。
- **`@zenbill/shared` 純函式**（vitest，前例 `cycleExpense.test.ts`、`billingCycle` 相關測試）：`mtdChangePercent`、`filterRecentTransactions`（含未來日期）、`creditCardDueStatus`、篩選參數 ↔ 網址參數互轉。
- **UI 不寫自動化測試。** Web 以 build 驗證；App 以 `expo export` 驗證（App 的 `tsc` 在基準狀態就有既有錯誤）。
- Repository 整合測試若有新增，注意測試預設連 5432，但 Postgres 在 5435；連錯時會直接跳過並回報 `ok`，必須確認真的有執行。

## Out of Scope

- 預算功能。
- 總覽切換月份、查看歷史月份的分類分布。
- 「需要處理」整合區塊（未分類交易數、待處理發票、待繳卡費、未結清分帳）。
- 發票同步、TPASS 同步狀態顯示。
- 月底支出預估。
- 外幣換算成台幣加總（即時或歷史匯率）；交易寫入時記錄匯率。
- 淨資產趨勢納入股票或外幣；每日淨資產快照。
- 轉帳表單上的「繳清本期帳單」勾選框（若自動判斷常誤判再另開需求）。
- 結帳日前提前繳款計入已繳。
- 下拉重新整理時觸發發票同步。

## Further Notes

- 已繳判斷刻意顯示「應繳 / 已繳」進度，而不是只有已繳／未繳：ZenBill 算出的應繳金額可能與銀行帳單有落差（見信用卡本期支出對帳的既有調查），顯示金額讓落差看得到，不會被錯誤的二元判斷誤導。
- 自動扣款建立的 TRANSFER 金額是當下的全部欠款（`autopay_service.go`），一定 ≥ 上期應繳，所以會自動打勾。
- 這個功能動到 `backend/`、`frontend/`、`app/`、`packages/shared` 四處，其中 `frontend/` 和 `app/` 是獨立的 git repo。推送 root 或 backend 的 master 會自動部署到 prod 並發布公開 APK，而且打包的是主目錄當下的 working tree。依決策，**全部 issue 完成後一次合併發布**，在那之前不要推 master。
- 實作後 dev 驗證時發現既有 bug：本月分類支出的查詢沒有月底上限，未來月份的交易（例如 11/11 的分期）會被算進本月，導致圓餅圖與分類點擊後的交易加總不一致。已修正為 `[本月 1 日, 下月 1 日)`（backend 8fe10ec），驗證後 12 個分類全部一致。
- 驗證後追加的兩項決策（2026-10-15）：上期應繳 ≤ 0 的卡不回傳（backend a7ff2ce）；從分類圖點擊時帶上 `type=EXPENSE`（frontend 90ddf0f、app 8f29a20）。
