---
doc_language: zh-TW
conversation_language: zh-TW
change_id: add-stock-dividend
---

# Design: 股票配息記帳

## 背景

使用者嘗試在股票帳戶以「0 元每股、不選扣款帳戶」的方式記錄配息，三層皆被擋下。根因調查見
[debug-stock-zero-price-dividend/debugging-report.md](../debug-stock-zero-price-dividend/debugging-report.md)：

系統目前只有 Buy / Sell 兩種股票操作，沒有「配息」領域概念；`price_per_share` 在
前端（falsy 判斷）、API（`binding:"required,gt=0"`）、usecase（`LastPrice = PricePerShare`）
三層都假設價格為正數。即使放寬驗證，`Buy()` 也會把帳戶 `LastPrice` 與 `Balance` 覆寫成 0，
造成市值歸零的資料損壞。因此這是缺少需求，不是參數驗證的小 bug。

## 決策

| 議題 | 決定 | 理由 |
|------|------|------|
| 現金股利與股票帳戶的關聯 | 關聯，且入帳帳戶必填 | 未來要能算「含息報酬率」，配息必須歸屬到該檔股票 |
| 關聯的實作方式 | 新增 `transactions.source_stock_account_id` 欄位 | 不可重用 `target_account_id`，見下方風險 |
| 配股輸入方式 | 直接輸入增加股數 | 最直覺，不需信任台股「每股配股元」換算 |
| 扣稅欄位 | 不記錄，只記實收金額 | 帳務仍正確，避免欄位與驗證膨脹 |
| 配股後均價 | 攤薄（總成本不變、股數增加） | 反映真實持有成本，報酬率不虛胖 |
| 入口 | 獨立 `POST /accounts/stocks/dividend`，不改 Buy | Buy 的語意是「有成本的買入」，混用會讓兩邊都難維護 |

## 為何不能重用 `target_account_id`

`internal/usecase/transaction_service.go:302` 的 `effectiveAmount()` 對 `INCOME` 一律回傳
`+tx.Amount`，不判斷目前檢視的是哪個帳戶：

```go
case domain.TransactionTypeIncome:
    return tx.Amount
```

而 `internal/repository/transaction_repository.go:103` 的 `ListByAccount` 以
`account_id = ? OR target_account_id = ?` 撈取，且不過濾 type。若把現金股利寫成
`account_id=銀行 / target_account_id=股票帳戶` 的 INCOME，該筆會出現在股票帳戶清單，
並被 `effectiveAmount` 以 `+amount` 計入股票帳戶的 running balance，造成餘額錯誤。

因此改用語意獨立的 `source_stock_account_id`，並明確規定它不得參與任何餘額計算。

## 兩種配息的資料流

**現金股利（CASH）**
```
使用者輸入：股票帳戶、實收金額、入帳帳戶（必填，BANK 或 CASH）、發生日期
→ 建立 INCOME 交易，account_id = 入帳帳戶，source_stock_account_id = 股票帳戶
→ 入帳帳戶 balance += 金額
→ 股票帳戶 shares_held / avg_cost_price / balance / last_price 全部不變
```

入帳帳戶為必填。若允許「不入帳」而把 INCOME 掛在股票帳戶上，
`effectiveAmount()` 會以 `+amount` 計入該股票帳戶的 running balance
（它對 INCOME 不判斷帳戶），與「不改變任何餘額」直接衝突。
既有 Buy 的「計入既有持股」路徑已有同樣的隱患，本次不擴大該問題。

**股票股利（STOCK）**
```
使用者輸入：股票帳戶、配發股數、發生日期
→ RecalculateAvgCost(shares, 0) → 總成本不變、股數增加、均價攤薄
→ balance = shares_held × last_price（沿用既有市價，不得寫成 0）
→ last_price / last_price_at 不得被覆寫
→ 建立金額為 0 的稽核交易，不動任何現金帳戶
```

## 影響範圍

- `backend/migrations/` — 新增 `source_stock_account_id`
- `backend/internal/domain/` — Transaction 欄位、Account 配股計算
- `backend/internal/usecase/stock_service.go` — 新增 `Dividend()`
- `backend/internal/delivery/http/stock_handler.go` — 新增端點
- `backend/internal/repository/transaction_repository.go` — 股票帳戶清單納入配息
- `app/accounts/[id].tsx` — 新增「配息」動作
- `packages/shared/src/utils/stockTransaction.ts` — 解析配息備註

## 不在範圍

- 含息報酬率的實際計算與顯示（本次只確保資料可被歸屬）
- 代扣稅額、二代健保補充保費
- 除權息日自動抓取與提醒
- 減資、股票分割
