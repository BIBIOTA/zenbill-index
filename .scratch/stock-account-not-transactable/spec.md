---
title: 股票帳戶不能記一般交易；MCP 開放買賣股票
labels: [ready-for-agent]
status: ready
created: 2026-12-22
---

# 股票帳戶不能記一般交易；MCP 開放買賣股票

> 2026-12-22 grilling 定案（Q1–Q17）。詞彙依循 `CONTEXT.md`。不改 schema。

## Problem Statement

**股票帳戶的餘額不是靠交易累加出來的。** 它的 `balance` 是 `shares_held × 股價`，只由 `StockService` 的 Buy／Sell 和股價更新維護。可是一般交易表單（App `app/components/transactions/TransactionForm.tsx`、Web `frontend/src/components/transactions/TransactionForm.tsx`）的帳戶選單只濾掉已封存帳戶，股票帳戶也選得到；`TransactionService.Create/Update` 後端也沒檢查帳戶類型。

如果把一筆支出、收入或轉帳記到股票帳戶上，`balance` 會被 `applyBalance` 改掉，但持股不變；下次更新股價時 `balance` 又被覆寫，那筆交易對餘額的影響就默默消失了。用一般轉帳把錢轉進股票帳戶也一樣，它不會變成持股。

另外，agent 目前完全不能買賣股票（`AgentScopePolicy` 沒有開放 stocks 路由），使用者只能回 App 操作。

prod 現況（2026-12-22 查）：碰到股票帳戶的交易共 13 筆（11 INCOME、2 TRANSFER），全部是 Buy／Sell 產生的；商家預設帳戶、TPASS 連結帳戶都沒有指到股票帳戶。**沒有舊資料要遷移。**

## Solution

1. **一般記帳排除股票帳戶**：UI 不讓選，後端也拒絕。股票帳戶只能透過買入／賣出流程變動。
2. **MCP 開放買賣股票**：新增 `buy_stock`、`sell_stock`、`search_stocks`，需要新的高權限 scope `stock:write`。

## User Stories

1. 作為使用者，我新增支出、收入或轉帳時，帳戶和轉入帳戶的選單裡不會出現股票帳戶，免得誤記。
2. 作為使用者，我設定商家預設帳戶、共同支出的付款帳戶、TPASS 扣款帳戶時，也不會看到股票帳戶。
3. 作為使用者，在交易表單裡快速新增帳戶時，不會出現「股票」類型；股票帳戶要到帳戶頁建立。
4. 作為使用者，篩選交易時仍然能選股票帳戶，查它的買賣紀錄。
5. 作為使用者，就算用舊版 App 或直接呼叫 API，也不能把一般交易記到股票帳戶上。
6. 作為使用 agent 的使用者，我可以請 agent 幫我記一筆買股或賣股，從指定的銀行或現金帳戶扣款或入帳，持股和均價會正確更新。
7. 作為使用 agent 的使用者，agent 可以幫我查股票代號，買進我還沒持有的股票。
8. 作為使用者，在授權頁上，「買賣股票」是要另外勾選的高權限，不會跟著記帳權限一起給出去。
9. 作為使用 agent 的使用者，agent 想把支出記到股票帳戶時，會收到清楚的錯誤，知道要改用買賣工具或換帳戶。

## Implementation Decisions

### 規則：哪些帳戶能記一般交易

- **可記帳帳戶**＝`type != STOCK`。後端寫在 domain（例如 `Account.IsTransactable()`，或直接用 `!IsStock()`，由實作者決定命名），前端寫在 `packages/shared` 的 `isTransactableAccount(account)`。
- 前端選單條件＝「未封存（沿用 `selectableAccounts`）且可記帳」。編輯既有交易時**不**用 `keepIds` 保留股票帳戶（股票交易本來就走唯讀的 `StockTransactionDetail`，不會進到一般表單）。
- 回饋方案頁現有的 `a.type !== 'STOCK'` 改用 `isTransactableAccount`。

### 前端：要排除的選單（App 和 Web 都要）

| 位置 | 欄位 |
|------|------|
| 交易表單（支出／收入／轉帳） | 帳戶、轉入帳戶 |
| 交易表單裡的 `AccountQuickCreate` / `MerchantQuickCreate` 的帳戶相關選項 | 拿掉「股票」類型；預設帳戶選單排除股票帳戶 |
| 商家新增／編輯 | 預設帳戶 |
| 共同支出表單 | 付款帳戶 |
| TPASS 設定 | 扣款／連結帳戶 |
| 回饋方案、權益組 | 已濾，改用共用函式 |

**保留**：交易篩選器（`TransactionFilterSheet` 和 Web `TransactionsPage` 篩選）、帳戶頁、儀表板。

### 後端：拒絕股票帳戶

都回 **422**，錯誤碼沿用現有 422 格式，訊息一致（例如 `stock accounts can only change through stock buy/sell`）：

- `TransactionService.Create`、`Update`：`account_id` 或 `target_account_id` 是股票帳戶。`StockService` 直接寫 repo，不經過這裡，不受影響。
- `SharedExpenseService`：付款帳戶（它自己寫個人交易，不經過 `TransactionService`）。
- 商家建立／更新：`default_account_id`。
- TPASS 卡：`linked_account_id`。
- `StockService.Buy/Sell` 的 `checkStockCashAccount`：扣款／入帳帳戶**不能是股票帳戶**（目前只檢查擁有者）。App 的 API 也一起受惠。

### MCP／agent

- **新 scope `stock:write`**：高權限（`elevated: true`、`affectsBalance: true`、`issued: true`）。加進 `domain/agent_token.go`、`knownScopes`、`agent_grant_notifier`、shared 的 `agentScopes.ts`。
  - 授權頁標籤：「買賣股票」；說明：「從你的銀行或現金帳戶扣款買股、賣股入帳，會改變持股和帳戶餘額。」
- **`AgentScopePolicy`**：
  - `POST /accounts/stocks/buy`、`POST /accounts/stocks/sell` → `stock:write`
  - `GET /accounts/stocks/search` → `account:read`
  - 更新 router 上「stocks stay unreachable」那段註解。
- **agent 呼叫買賣時，扣款／入帳帳戶必填**：沒帶 `from_account_id`／`to_account_id` 時回 422（「計入既有持股」和「不入帳」只留給 App）。判斷 actor 的方式沿用 `agent_attribution`。App 呼叫不受影響。
- **不走兩段式確認**（ADR 0007：只有刪除才兩段式）。
- **MCP 工具**（`packages/mcp-server/src/tools.ts`）：
  - `search_stocks(q, market?)`
  - `buy_stock(account_id?（既有股票帳戶）| stock_symbol + stock_market + stock_name?, shares, price_per_share, from_account_id)`
  - `sell_stock(account_id, shares, price_per_share, to_account_id)`
  - 結果回傳：扣款或入帳帳戶與金額、交易後持股、均價、股票帳戶餘額。
  - 工具 annotations：買賣是寫入、非破壞性。
- **專屬錯誤訊息**：`create_expense`、`update_agent_expense`、`update_transaction` 碰到股票帳戶時，回給 agent 的訊息要說明原因和下一步：「股票帳戶只能用 buy_stock／sell_stock 變動；請換一個帳戶。」
- `instructions.ts` 和 README：加上股票帳戶的規則和三個新工具；更新「Agents can only record EXPENSE…」那段。

### 追加（2026-12-22 第二輪 grilling，Q18–Q26）：刪除股票買賣紀錄會重算持股

- **重算**：刪掉一筆買賣（備註 `Buy|Sell <n> shares of <symbol> @ <price>`，含「計入既有持股」的 INCOME）後，用該股票帳戶**剩下的**買賣紀錄依 `occurred_at`（同時間再依 `created_at`）重算 `shares_held` 和 `avg_cost_price`：買入用加權平均，賣出不改均價。不改 schema。
- **拒絕刪除（422，寫明原因）**：剩下的紀錄有任何一筆備註解析不了，或重算過程中持股變成負數（例如刪掉買入後，之後的賣出變成賣超）。
- **現金那一邊**沿用現有的刪除邏輯（買入加回、賣出扣回）。**股票帳戶**的 `balance` 改成「重算後的持股 × `last_price`」；持股歸零時，`balance` 和均價都設成 0。全部在同一個 DB transaction 內完成。
- **新 scope `stock:delete`**：高權限、預設不勾選，和 `stock:write` 互相獨立。授權頁標籤「刪除股票買賣紀錄」，說明「刪除買賣紀錄時，會一併重算持股、均價，並把錢退回或扣回銀行帳戶。」
- **agent 刪除**：沿用 `delete_transaction`。碰到股票買賣時，usecase 改成檢查 `stock:delete`（不看 `transaction:reconcile`）；缺權限時，錯誤訊息要說明缺哪一個。（`delete_agent_expense` 在 MCP 只是 `delete_transaction` 的別名，打同一個 API，規則相同：只有 `stock:delete` 能刪，`transaction:write`／`transaction:reconcile` 都不行。）
- **兩段式確認**：照 ADR 0007，第一次呼叫回 `confirmation_required`，影響說明列出「持股 X→Y、均價 A→B、<帳戶> ±N」，使用者同意後才真的刪。
- **App／Web**：刪除股票交易前的警告改成「會一併調整持股和均價，並退回或扣回扣款帳戶的金額」；後端回 422 時，把原因顯示出來。commit 用 `fix`。

### 不做的事

- 補記過去日期的買賣（`StockService` 仍用 `time.Now()`），另開需求。
- 手續費、證交稅。
- 股票帳戶的封存規則不變。

## Testing Decisions

- **Domain**：可記帳判斷的表格測試（每種帳戶類型）。
- **Usecase**：
  - `TransactionService.Create/Update`：來源或轉入是股票帳戶 → 錯誤，且餘額沒變。
  - `SharedExpenseService`、商家、TPASS：股票帳戶 → 錯誤。
  - `StockService.Buy/Sell`：扣款／入帳帳戶是股票帳戶 → 錯誤；原本的正常路徑仍通過。
- **HTTP**：agent token 帶 `stock:write` 能買賣；只帶 `transaction:write` 回 403；agent 沒帶扣款帳戶回 422；`search_stocks` 只需 `account:read`。
- **MCP server**：新工具的參數驗證與輸出格式測試，沿用既有 `*Format.ts` 的測試寫法。
- **Shared**：`isTransactableAccount`、`agentScopes` 新 scope 的測試。
- **App／Web**：選單過濾的純函式測試；App 用 `expo export` 驗證，不靠 `tsc`（baseline 已壞）。
- **Repository 整合測試**要確認真的連到 5435 並有執行（export `ZENBILL_DB_PASSWORD`），不是 skip 後報 ok。

## Release

- backend、mcp-server：照 push 流程部署。
- shared／web／app：commit 用 `fix`（App 小版號升級）。MCP 新工具在 backend／mcp-server，不影響 App 版號。
- 上 prod 後：重新授權 agent，勾選「買賣股票」，實測一次查代號和小額買賣（或在 dev 驗收）。
