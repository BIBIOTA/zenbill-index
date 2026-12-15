## Why

使用者要記錄股票配息，嘗試以「0 元每股、不選扣款帳戶」的買入來達成，但 APP 送出失敗。
根因調查確認系統沒有「配息」領域概念，只有 Buy / Sell，而 Buy 在前端、API、usecase
三層都硬性要求每股價格為正數；即使放寬驗證，`Buy()` 會把股票帳戶的 `last_price` 與
`balance` 覆寫成 0，造成市值歸零的資料損壞。

目前使用者只能繞道以 0.01 元記帳，這會污染平均成本並使報酬率失真；或完全不記，
導致配息收入缺漏。持有多檔股票、其中多檔為高股息標的，
配息缺漏對淨資產與報酬率的影響持續累積。

## What Changes

- **stock-dividend**: 新增獨立的配息記帳能力，支援現金股利與股票股利兩種語意，
  各自走正確的帳務路徑，且不重用價格必須為正的買入流程。
  - 新增 `POST /accounts/stocks/dividend` 端點，以 `dividend_type` 區分 `CASH` / `STOCK`
  - 現金股利：建立 INCOME 交易並加值入帳帳戶（必填），股票持股完全不變
  - 股票股利：以成本 0 併入持股、攤薄均價，且不得覆寫市價與市值
  - 新增 `transactions.source_stock_account_id` 讓配息收入可歸屬到來源股票帳戶，
    但不得參與任何餘額計算
  - APP 股票帳戶明細新增「配息」動作

## Impact

- Affected specs: `specs/stock-dividend/`
- Affected code:
  - `backend/migrations/` — 新增 `source_stock_account_id` migration
  - `backend/internal/domain/transaction.go`、`backend/internal/domain/account.go`
  - `backend/internal/usecase/stock_service.go`
  - `backend/internal/delivery/http/stock_handler.go`、`router.go`
  - `backend/internal/repository/transaction_repository.go`
  - `app/accounts/[id].tsx`
  - `packages/shared/src/utils/stockTransaction.ts`
- Breaking changes: No。既有 Buy / Sell 端點與驗證規則維持不變，`price_per_share`
  仍要求大於 0；新欄位為 nullable，既有交易不受影響。

## Related Artifacts

### Design
- [design.md](./design.md)
- [tasks.md](./tasks.md)

### Debugging
- [根因調查報告](../debug-stock-zero-price-dividend/debugging-report.md)

### Diagrams
- 無（本次變更不需要 UML 圖）

### Figma Designs
- 無（沿用既有股票帳戶明細表單樣式）
