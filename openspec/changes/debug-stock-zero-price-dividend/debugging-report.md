# Debugging Report: debug-stock-zero-price-dividend

Date: 2026-08-24
Debugger: claude-opus-5 (system-debugging skill)
Artifact type: debugging-only（尚未建立正式 change proposal）

> **本檔已去識別化。** 持股名稱、股數、均價與市值以示意值取代。完整版放在私有的 API repo：`docs/plans/2026-08-24-debug-stock-zero-price-dividend.md`。

## Symptom
- Reported behavior: 使用者想在股票帳戶「以 0 元每股買入股數、不選扣款帳戶」來記錄配息，APP 送出後無法成功。
- Expected behavior: 能記錄配息（現金股利 / 股票股利），持股或現金正確反映，且不會誤扣銀行帳戶。
- Impact: 配息完全無法入帳；使用者若繞道以極小價格（如 0.01）記帳，會污染平均成本並使報酬率失真。

## Reproduction
- Status: reproduced（三層皆可重現阻擋）
- Steps:
  1. APP → 股票帳戶明細 → 買入
  2. 股數填 1000、每股價格填 0、扣款帳戶留空
  3. 「確認」按鈕呈半透明且不可按（前端擋下）
  4. 若直接打 API `POST /accounts/stocks/buy`，body 帶 `price_per_share: 0` → 400 `invalid request body`
- Environment: zenbill_api_dev (localhost:8090)、zenbill_api_prod (8091)、DB `zenbill_prod` @ zenbill_postgres
- Test data / record IDs: 現有多個股票帳戶（含高股息 ETF，皆為典型配息標的）

## Observation Plan
| Layer | Observation method | Evidence captured |
|---|---|---|
| Browser/UI (RN app) | 讀 `app/accounts/[id].tsx` 買入表單提交邏輯 | 送出前 `if (!shares || !price) return` + `disabled` 條件 |
| API/backend | 讀 `internal/delivery/http/stock_handler.go` binding tag；以 gin binding 獨立重現 | `required` tag 在 0 值即失敗 |
| Domain/usecase | 讀 `internal/usecase/stock_service.go` Buy()、`internal/domain/account.go` RecalculateAvgCost() | 即使放行 0 元，會把 LastPrice/Balance 覆寫成 0 |
| Database | `docker exec zenbill_postgres psql -U zenbill -d zenbill_prod` 查 accounts | 現有持股與均價正常，無配息相關欄位/交易型別 |
| Environment/build | `go test ./internal/delivery/http/` | 因 gosseract(cgo/leptonica) 無法在本機編譯，改用獨立 main 重現 |

## Evidence

```text
# 1) API 驗證層重現（等同 stock_handler.go 的 buyStockRequest tag）
body={"stock_symbol":"0056","stock_market":"TW","shares":1000,"price_per_share":0}
  -> err=Key: 'buyStockRequest.PricePerShare' Error:Field validation for 'PricePerShare' failed on the 'required' tag
body={"stock_symbol":"0056","stock_market":"TW","shares":0,"price_per_share":25}
  -> err=Key: 'buyStockRequest.Shares' Error:Field validation for 'Shares' failed on the 'required' tag
body={"stock_symbol":"0056","stock_market":"TW","shares":1000,"price_per_share":0.01}
  -> err=<nil>

# 2) backend/internal/delivery/http/stock_handler.go:28-43
Shares        float64 `json:"shares" binding:"required,gt=0"`
PricePerShare float64 `json:"price_per_share" binding:"required,gt=0"`
# Go validator 的 required 對數值型別 = 「非零值」，因此 0 被 required 與 gt=0 雙重擋下。

# 3) app/accounts/[id].tsx:455-484（前端第一道關）
const price = Number(stockForm.price)
if (!shares || !price) return            // price=0 → falsy → 直接 return
disabled={... || !stockForm.shares || !stockForm.price}

# 4) backend/internal/usecase/stock_service.go Buy()（第二層隱藏問題）
stockAccount.RecalculateAvgCost(req.Shares, req.PricePerShare)
stockAccount.LastPrice = req.PricePerShare          // ← 會被寫成 0
stockAccount.Balance = stockAccount.SharesHeld * req.PricePerShare  // ← 帳戶市值歸零

# 5) DB 現況（zenbill_prod, accounts where type='STOCK'）
 高股息ETF-A    | 1000.000000 | 25.0000 | 30.0000 |  30000.0000 | TWD
 高股息ETF-B    | 1000.000000 | 20.0000 | 22.0000 |  22000.0000 | TWD
# 無 dividend 相關欄位；transactions 也沒有配息型別（grep "dividend|配息" 全 repo 0 命中）
```

## Data Flow Trace
- Symptom observed at: APP 買入表單「確認」按鈕無反應。
- First incorrect state found at: 前端 `if (!shares || !price) return` — 0 被當成「未填」。
- Boundary where expected became actual: 即使繞過前端，API `binding:"required,gt=0"` 在 `ShouldBindJSON` 就回 400，請求從未進入 usecase。
- 更深層：usecase `Buy()` 的設計假設「每筆買入都有正價格」，用 `PricePerShare` 同時當成本價與最新市價，所以 0 元路徑在語意上本來就不成立。

## Working Reference
- Reference: 同表單的「計入既有持股」流程（`from_account_id` 留空 → 建立 INCOME 稽核紀錄，不動銀行帳戶）。
- Meaningful differences:
  - 該流程 **價格必為正數**，所以 `LastPrice`/`Balance` 覆寫無害；0 元路徑會破壞市值。
  - 該流程語意是「補登既有成本」，配息語意是「零成本增加股數」或「現金收入」，兩者不同，不能共用同一個 Buy 入口。

## Hypothesis
我認為根本原因是 **系統目前沒有「配息」這個領域概念，只有 Buy/Sell 兩種股票操作，而 Buy 在三個層級都硬性要求 `price_per_share > 0`**，證據為：
1. gin binding 重現顯示 `price_per_share: 0` 必定 400（`required` tag 對 0 值即失敗）；
2. RN 表單 `!price` 的 falsy 判斷在送出前就攔截；
3. 全 repo grep `dividend|配息` 零命中，DB accounts/transactions 無任何配息欄位或型別；
4. 即使放行 0 元，`Buy()` 會把 `LastPrice=0`、`Balance=0` 寫進帳戶，反而造成資料損壞。

所以這不是「參數驗證太嚴」的小 bug，而是 **缺少需求（missing capability）**。

## 兩種配息語意（修復方向必須分開處理）
- **現金股利**：股數不變，銀行帳戶 +現金。正確做法是一筆 INCOME 交易（可標記來源股票帳戶），不該走 Buy。
- **股票股利 / 配股**：股數增加、成本 0，需要 `RecalculateAvgCost(shares, 0)` 但**不得**覆寫 `LastPrice` 與 `Balance`（市值應交給 RefreshPrices 以真實市價重算）。

## Next Action
- Route to: `spec-driven-dev:writing-spec`（需求層缺口，非單純實作 bug）
- Minimal fix/test direction:
  1. 新增 `POST /accounts/stocks/dividend`，request 含 `type: CASH | STOCK`；
  2. CASH → 建立 INCOME 交易並加值 `to_account_id`，股數不變；
  3. STOCK → `RecalculateAvgCost(shares, 0)`，**不覆寫** `LastPrice`，`Balance = SharesHeld * LastPrice`（沿用既有市價）；
  4. 表單新增「配息」動作，價格欄位依 type 隱藏/改為現金金額；
  5. 測試須覆蓋：0 元配股後 avg_cost 下降且 balance 不歸零、現金股利後 shares_held 不變。
- 暫行替代（在功能上線前）：現金股利先在銀行帳戶手動記一筆收入；配股則暫緩，不要用 0.01 元硬記（會污染均價）。
