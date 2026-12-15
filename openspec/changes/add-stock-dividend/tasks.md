## 1. 資料層

- [ ] 1.1 新增 migration `20260824_add_source_stock_account_id.sql`，於 `transactions`
      加入 nullable `source_stock_account_id uuid`、FK 至 `accounts(id)`、建立索引
      - WHEN migration 執行完畢 THEN 既有交易的 `source_stock_account_id` 皆為 NULL
      - AND 既有 `accounts.balance` 全數不變
- [ ] 1.2 於 `domain.Transaction` 新增 `SourceStockAccountID *uuid.UUID` 欄位與 JSON tag
- [ ] 1.3 確認 `effectiveAmount()` 與所有餘額 / 淨資產 SQL 不引用新欄位
      - WHEN 一筆 INCOME 帶 `source_stock_account_id` THEN 該股票帳戶 balance 不受影響

## 2. Domain 計算

- [ ] 2.1 於 `domain.Account` 新增 `ApplyStockDividend(shares float64)`
      - WHEN 持股 1000 股、均價 26.00、配發 120 股
      - THEN 股數為 1120、均價為 26000/1120、總成本維持 26000
- [ ] 2.2 `ApplyStockDividend` 不得寫入 `LastPrice` / `LastPriceAt`
      - WHEN 帳戶 last_price 為 52.40 且配發 120 股
      - THEN last_price 仍為 52.40 且 balance 為 1120 × 52.40
- [ ] 2.3 單元測試涵蓋 last_price 為 0 的帳戶
      - WHEN last_price 為 0 THEN balance 為 0 且不回傳錯誤

## 3. Usecase

- [ ] 3.1 新增 `DividendRequest`（UserID、AccountID、Type、Amount、Shares、ToAccountID、OccurredAt）
      與 `StockService.Dividend()`
- [ ] 3.2 CASH 且有 `ToAccountID`：建立 INCOME（account = 入帳帳戶、
      source_stock_account_id = 股票帳戶）、加值入帳帳戶、股票帳戶完全不動
- [ ] 3.3 CASH 缺少 `ToAccountID` 或該帳戶非 BANK / CASH：回 400，不建立任何交易
- [ ] 3.4 STOCK：呼叫 `ApplyStockDividend`，建立金額 0 的稽核交易，不動現金帳戶
- [ ] 3.5 全部寫入包在 `txMgr.WithTransaction` 內
      - WHEN 交易建立失敗 THEN 股數、均價、餘額皆回復原值
- [ ] 3.6 帳戶歸屬驗證：非本人帳戶或非 STOCK 型別一律拒絕

## 4. API

- [ ] 4.1 新增 `dividendRequest` struct 與 `POST /accounts/stocks/dividend`
      - WHEN `dividend_type` 非 `CASH` / `STOCK` THEN 回 400
- [ ] 4.2 CASH 驗證 `amount > 0` 且 `to_account_id` 必填；STOCK 驗證 `shares > 0`
      - 注意：不可對兩者同時掛 `binding:"required,gt=0"`，因為未使用的欄位為 0 會誤擋，
        須在 handler 內依 `dividend_type` 分支驗證
- [ ] 4.3 於 `router.go` 註冊路由
- [ ] 4.4 確認既有 `buyStockRequest` 的 `price_per_share` 驗證維持 `required,gt=0`

## 5. 交易查詢

- [ ] 5.1 `ListByAccount` / `ListByAccountWithBalance` 對 STOCK 帳戶額外納入
      `source_stock_account_id = ?` 的交易
- [ ] 5.2 `effectiveAmount()` 對「以 source_stock_account_id 被納入」的交易回傳 0
      - WHEN 檢視股票帳戶明細 THEN 配息列的 running balance 增量為 0

## 6. App

- [ ] 6.1 `app/accounts/[id].tsx` 股票帳戶新增「配息」動作與 CASH / STOCK 切換
- [ ] 6.2 依型別顯示對應欄位並套用 `> 0` 的送出條件
- [ ] 6.3 成功後 invalidate 帳戶與交易查詢，畫面反映新股數 / 新均價 / 新餘額
- [ ] 6.4 `packages/shared/src/utils/stockTransaction.ts` 支援解析配息備註格式

## 7. 測試與驗收

- [ ] 7.1 `go test ./internal/domain/... -v`（無需 CGO）全綠
- [ ] 7.2 `go test ./internal/usecase/... -v` 全綠
- [ ] 7.3 手動驗收：對一檔持有中的高股息 ETF 記錄一次配股與一次現金股利，
      確認均價攤薄、市值未歸零、銀行帳戶正確加值
