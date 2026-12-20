---
title: 共同記帳：每個人的消費統計（月份／累計）
labels: [ready-for-agent]
status: ready
created: 2026-12-20
---

# 共同記帳：每個人的消費統計（月份／累計）

> 詞彙依循 `CONTEXT.md`，特別是新增的「共同消費」。本規格不改 schema、不新增 ADR。
> 設計稿：畫布 https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp 頁面「22 共同記帳消費統計」（稿 1 Web `ConsumptionWeb.dc.html`、稿 2 App `ConsumptionApp.dc.html`），2026-12-20 已確認。

## Problem Statement

**看不到每個人實際花了多少。** 帳本摘要卡（Web `LedgerSummaryCard.tsx`、App `app/shared-ledgers/[id].tsx`）的「總支出／你的部分／對方的部分」來自 `GET /shared-ledgers/:id/summary`，而 `SumByLedgerID` 只加總 `settled_at IS NULL` 的紀錄。一結清這些數字就歸零，所以它們其實是「未結清」的金額，卻沒有標示。

使用者想知道的是每個人實際負擔了多少，也就是「自己付給自己的」加上「別人幫我付的」。這個數字每筆支出上已經有了（`owner_amount`／`partner_amount`），只是沒有地方加總，也不能按月份看。

## Solution

1. **後端**：新增 `GET /shared-ledgers/:id/consumption`，回傳某個月或累計的雙方共同消費、合計、筆數，以及帳本第一筆支出所在的月份。
2. **Shared**：型別、hook，以及月份換算、比例計算的純函式。
3. **Web／App**：在摘要卡下方新增「消費統計」卡，提供「月份｜累計」切換，月份用 ‹ › 換，預設顯示當月。摘要卡上原本的三個數字改名，標明「未結清」。

## User Stories

1. 作為帳本成員，我想看到這個月我實際消費了多少、對方消費了多少，不管錢是誰付的。
2. 作為帳本成員，我想往前翻到任何一個月，看那個月兩人各花了多少。
3. 作為帳本成員，我想看到從帳本開始到現在，兩人各累計花了多少，例如一趟旅行的總花費。
4. 作為帳本成員，我希望結清之後這些數字不會歸零，因為消費已經發生了。
5. 作為帳本成員，我不希望「結清待收款」被算成某個人的消費，因為那只是還錢。
6. 作為帳本成員，我想一眼看出兩人各負擔幾成。
7. 作為帳本成員，翻到沒有支出的月份時，我想看到「這個月沒有支出」，而不是一片空白或錯誤。
8. 作為帳本成員，我想清楚分辨摘要卡上的「未結清」金額和新的消費統計，不會搞混。
9. 作為同時用 Web 和 App 的使用者，我想兩邊看到一樣的數字和一樣的名稱。

## Implementation Decisions

### 計算規則（共同消費）

- 某位成員的共同消費＝期間內每筆共同支出中**屬於他的分攤額**加總：owner 是 `owner_amount`，partner 是 `partner_amount`。付款欄位（`owner_paid_amount`、`partner_paid_amount`、`payer_*`）不參與計算。
- **納入**：已結清和未結清的支出都算。
- **排除**：`category = 'settlement'`（系統產生的結清待收款，會把整筆金額算在收款方，若算進來會灌水），以及軟刪除（`deleted_at IS NOT NULL`）。
- **月份**依支出的 `date` 欄位（`date` 型別，沒有時區問題）：`date >= 該月 1 日 AND date < 下個月 1 日`。
- `total_amount` 是兩人原始數字相加，不是四捨五入後相加；前端只在顯示時依幣別精度格式化。
- 比例：`mine_pct = round(mine / total × 100)`，對方的比例是 `100 − mine_pct`，所以兩者相加一定是 100。合計為 0 時不顯示比例。

### 後端：`GET /shared-ledgers/:id/consumption`

- Query：`month=YYYY-MM`，選填。不帶就是累計（帳本開始到現在，不限日期）。格式不對（例如 `2026-13`、`2026-1`、`abc`）回 400。API 不擋未來或比第一筆更早的月份，查到就是 0。
- Response：
  ```json
  {
    "month": "2026-12",
    "owner_amount": 9840,
    "partner_amount": 8615,
    "total_amount": 18455,
    "expense_count": 23,
    "first_month": "2025-03"
  }
  ```
  - `month`：累計時為 `null`。
  - `expense_count`：計入的筆數（同樣排除 settlement 與軟刪除）。
  - `first_month`：這個帳本未刪除、非 settlement 的支出中最早 `date` 所在的月份，不受 `month` 影響。沒有任何支出時為 `null`。
  - 回傳 owner／partner 視角，由前端依「我是不是 owner」換成「我／對方」，和 `/summary` 一樣。
- 權限：需要帳本成員身分。加進 `AgentScopePolicy`：`"GET " + ledgers + "/:id/consumption": {domain.ScopeSharedLedgerRead}`，和 `/summary` 並列。
- 分層：
  - Domain：月份字串的解析與驗證（`ParseConsumptionMonth("2026-12") → (start, end, err)`），以及結果型別，都是純函式，用表格測試。
  - Repository：`SumConsumption(ctx, ledgerID, from, to *time.Time)` 回傳 owner／partner 加總與筆數；`FirstExpenseDate(ctx, ledgerID)`。兩者都排除 settlement 與軟刪除。也可以一次查完，由實作者決定。
  - Usecase：`SharedExpenseService.GetConsumption(ctx, ledgerID, month *string)`。
  - Handler：放在 `/summary` 的 handler 旁邊，加上 swagger 註解。
- 不寫入資料，不動 `/summary` 的計算方式。

### `@zenbill/shared`

- 型別 `SharedLedgerConsumption`，對應上面的 response。
- Hook `useSharedLedgerConsumption(ledgerId, month: string | null)`，`null` 代表累計。
  - Query key：`['shared-ledgers', ledgerId, 'summary', 'consumption', month ?? 'all']`。刻意放在 `summary` 底下，這樣新增、編輯、刪除、結清支出時，現有的 `invalidateQueries(['shared-ledgers', ledgerId, 'summary'])` 會靠前綴比對自動一起刷新，不必改任何 mutation。要用測試鎖住這一點。
  - 切換月份時用 `placeholderData: keepPreviousData`，避免卡片閃成載入中。
- 純函式（vitest）：
  - `currentMonthKey(date: Date)`：用本地時間的年月（不可用 `toISOString`），回傳 `'2026-12'`。
  - `shiftMonthKey('2026-01', -1) → '2025-12'`，跨年要對。
  - `formatMonthKeyLabel('2026-12') → '2026 年 12 月'`。
  - `consumptionMonthRange(firstMonth, today)` → `{ min, max }`：`max` 是當月；`min` 是 `first_month`，若 `first_month` 為 `null` 或比當月還晚（只有未來日期的支出），就取當月。
  - `consumptionShares(data, viewerIsOwner)` → `{ mine, theirs, total, minePct, theirsPct }`：依觀看者換成「我／對方」，並套用上面的比例規則。

### Web（`frontend/`）

- 新元件 `LedgerConsumptionCard`，放在 `SharedLedgerDetailPage` 的 `LedgerSummaryCard` 下方、分頁切換上方。版面依稿 1：
  - 標題「消費統計」，副標「每個人實際負擔的金額，不論誰付錢；不含還款」。
  - 右上角放 `zb-seg` 切換「月份｜累計」，預設月份＝當月。月份模式下旁邊放 ‹ 年月 ›，到 `min` 或 `max` 時對應的按鈕停用。
  - 三格：你的消費、{對方}的消費、兩人合計。桌面三欄；手機兩格並排，合計換到下一列。
  - 下方比例條（你用 `--brand`，對方用 `--partner`），標「你 N%・{對方} M%」，右側是筆數：月份顯示「共 N 筆」，累計顯示「YYYY 年 M 月起，共 N 筆」，起始月取自 `first_month`。
  - 合計為 0：金額顯示 0、不畫比例條，改顯示一行「這個月沒有支出」；累計為 0 時顯示「還沒有支出」。
  - 載入中用 Skeleton，和摘要卡一樣；失敗時在卡片內顯示「消費統計載入失敗」並附重試。
- 切換的模式與月份只存在元件 state，不寫進網址。
- `LedgerSummaryCard` 改名：`總支出` → `未結清總額`、`你的部分` → `未結清・你的部分`、`{對方}的部分` → `未結清・{對方}的部分`。數字與 API 都不變。
- 金額格式沿用 `useFormatAmount` 與幣別符號。

### App（`app/`）

- 新元件 `components/shared-ledgers/LedgerConsumptionCard.tsx`，放在 `app/shared-ledgers/[id].tsx` 摘要 `Card` 與「應收應付／同步 Sheet」按鈕之間。版面依稿 2：
  - 標題「消費統計」與副標；下面是全寬的分段切換「月份｜累計」，樣式照 `RewardSummarySection` 的 `segmented`。
  - 月份模式：一列 ‹ 年月 ›，左右按鈕的點擊範圍至少 44×36，到邊界時停用並變灰。
  - 「我的消費」「{對方} 的消費」兩格並排（淺灰底），下一行是「兩人合計」。
  - 比例條：我是 `Colors.primary`（#10B981），對方是 #8b5cf6；下方標「我 N%・{對方} M%」與筆數，文案同 Web。
  - 空狀態、載入中（`ActivityIndicator`）、失敗（「消費統計載入失敗，點此重試」）的處理照 `RewardSummarySection`。
- 摘要卡改名：`總支出` → `未結清總額`、`我的份額` → `未結清・我的份額`、`{對方} 份額` → `未結清・{對方} 份額`。
- 下拉重新整理（若頁面有）時一併 refetch 消費統計。

## Testing Decisions

好的測試只驗證外部行為：給定帳本與支出、給定期間，回傳的雙方金額、合計、筆數和第一個月份；不驗證內部呼叫順序。

- **Domain**（表格測試）：`ParseConsumptionMonth` 接受 `2026-12`、`2026-01`，算出正確的起訖（12 月的 end 是隔年 1/1）；拒絕 `2026-13`、`2026-00`、`2026-1`、`26-12`、`abc`（handler 把空字串當成沒帶，不會傳進來）。
- **Repository／Usecase**（依現有慣例，整合測試或 fake repo）：
  - 付款人不影響結果：同一筆由 owner 付或 partner 付，雙方消費都一樣。
  - 已結清的支出有算，settlement 列沒算，軟刪除沒算。
  - 月份邊界：當月最後一天有算，下個月 1 日不算。
  - 累計等於各月份相加。
  - `first_month` 忽略 settlement 與軟刪除；沒有支出時為 `null`；不受 `month` 參數影響。
  - 其他帳本的支出不會混進來。
- **Handler**：`month` 格式錯誤回 400；非成員回 403；agent token 用 `ScopeSharedLedgerRead` 可以存取（沿用 `router_agent_*_test.go` 的 harness）。
- **Shared**（vitest）：月份函式跨年、`consumptionMonthRange` 的 `null` 與未來月份、`consumptionShares` 的觀看者換算、合計為 0、比例相加為 100（例如 1/3 的情況）。另外寫一個測試，確認 `invalidateQueries(['shared-ledgers', id, 'summary'])` 會讓消費統計的 query 失效。
- **UI 不寫自動化測試。** Web 用 build 驗證；App 用 `expo export` 驗證（App 的 `tsc` 在基準狀態就有既有錯誤）。
- Repository 整合測試要確認真的連到 5435 並且有執行（要 export `ZENBILL_DB_PASSWORD`），不是被跳過還回報 `ok`。

## Out of Scope

- 篩選摘要（搜尋、分類、付款人條件）裡分人顯示消費。
- 依類別細分（例如「你在餐飲花了多少」）。
- 列表每一筆加「你的消費」欄。
- 任意日期區間、按年統計。
- MCP 工具（`shared/mcp-server`）；之後再做，後端上線後 agent 直接打 API 就能用。
- 改變 `/summary` 的計算方式（仍然只算未結清）。
- 同步到 Google Sheet。

## Further Notes

- 這個功能動到 `backend/`、`packages/shared`（root repo）、`frontend/`、`app/` 四處，其中三個是獨立的 git repo。推 root 或 backend 的 master 會自動部署 prod 並發布公開 APK，打包的是主目錄當下的 working tree。**全部 issue 完成後再一次合併上線**，在那之前不要推 master。
- App 的 commit 用 `feat(shared-ledger): …`，會升中版號。commit 標題會出現在 public 的 GitHub Release，不能寫真實金額或人名。
- 未來日期的支出：月份只能翻到當月，所以未來月份的支出只會出現在累計裡。這是已知、可以接受的行為。
