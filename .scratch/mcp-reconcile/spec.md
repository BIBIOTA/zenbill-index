---
title: MCP 支援信用卡對帳與存帳單（兩個信用卡 skill 改走 MCP）
labels: [ready-for-agent]
status: draft
created: 2026-12-16
---

# MCP 支援信用卡對帳與存帳單

> 本 spec 由 2026-12-16 的 grilling（Q1–Q22）整理而成。延續 ADR 0005（agent 只能新增支出、只能改刪自己建的交易）與 ADR 0006（backend 當 OAuth AS），新決策見 ADR 0007。本檔在 public repo：網址一律用 `<mcp-host>`、`<dev-mcp-host>`，id 寫 `<account-id>`，金額為示意值，伴侶叫 Momo。

## Problem Statement

兩個信用卡 skill（`credit-card-statement-reconcile` 對帳、`credit-card-statement-import` 存帳單）都用 `docker exec zenbill_postgres psql` 直接讀寫 `zenbill_prod`：

1. 只能在跑 prod 的那台 Mac 上執行，OpenClaw 等遠端 agent 用不了。
2. 直寫 `transactions` 要自己補 `accounts.balance`（CLAUDE.md 已知坑點），漏了就失衡，而且不會留下 agent 的稽核紀錄。
3. ZenBill MCP（OAuth 版）目前做不到對帳要的事：
   - 沒有列出交易的工具，只有 `find_similar_transactions`。
   - 只能改刪 agent 自己建的交易，對帳要改的幾乎都是人建或發票同步建的。
   - agent 不能新增收入，回饋記不進去。
   - 帳單路由不在 agent 白名單裡。

## Solution

1. 新增四個 scope，把對帳和存帳單需要的操作開給 agent，全部走既有 usecase（餘額在同一個 DB transaction 內維護）：
   - `transaction:read`
   - `transaction:reconcile`（高權限）
   - `statement:read`
   - `statement:write`（高權限）
2. 有連帶影響的破壞性操作由**後端強制兩段式**：第一次呼叫只回傳影響，agent 轉述、使用者同意後，帶確認參數再呼叫一次才執行。適用於：
   - 刪除人建交易且有連帶效果
   - 覆蓋或刪除手動存的帳單
3. MCP 加上對應工具；兩個 skill 改寫成只呼叫 MCP，不再連 DB。
4. 照 mcp-oauth 的流程：dev 驗收 → prod → 才改 skill。

## User Stories

1. 我說「對永豐 11 月的帳」。agent 用 `list_transactions(account, cycle_end)` 拿到 ZenBill 本期交易，跟帳單比對後列出：缺漏 2 筆、金額不符 1 筆、行動支付要改 3 筆。我說「照改」，它補記缺漏、改金額、改行動支付，全程沒有碰 DB。
2. 有一筆其實是上一期的，agent 改日期後回應提醒「這筆還標著延到下期」。我說清掉，它呼叫 `set_billing_deferred`。
3. 帳單上有一筆重複記帳。agent 先呼叫刪除，後端回傳「這筆屬於共同帳本〈生活費〉的分帳明細〈晚餐 800〉，已結清；刪除會一併刪掉該明細、Sheet 那一列會消失、Momo 會收到通知」。agent 轉述，我說「那留著，刪另一筆」，另一筆沒有連帶影響，直接刪除。
4. 帳單有現金回饋 120。agent 問我要怎麼記，我說「記收入」，它用 `create_card_income` 記在那張卡上，分類「信用卡回饋」。
5. 帳單上銀行列出某筆有給加碼，但 ZenBill 方案進度沒算到。agent 把那筆（我記的）標成計入該方案。
6. 對完帳，agent 問要不要存帳單，我說要。它呼叫 `save_statements`，回應附「ZenBill 預估 vs 帳單應繳」的差額。
7. 這期帳單我之前在 App 手動存過。agent 存的時候後端回傳新舊數字對照，等我同意才覆蓋。
8. 每月排程的自動匯入在 OpenClaw 上跑，只靠 OAuth 授權。整合帳單的三張卡一次寫入；只要其中一張已經有手動帳單，整批不寫，並在狀態檔記 `manual_conflict`。成功時我收到一則「信用卡帳單已更新」通知。
9. 我在授權頁看到「改刪你記的交易」和「存／刪信用卡帳單」預設沒勾，旁邊有警示。我得自己勾。
10. App 裡 agent 存的帳單有 agent 徽章；被 agent 改過的人建交易顯示「agent 修改」。
11. MCP 沒授權或 token 過期時，skill 停下來叫我跑 `/mcp` 重新登入，不會偷偷改用 DB。

## Implementation Decisions

### Scope（Q2、Q3、Q10）

| scope | 開放的路由 | 授權頁 |
|---|---|---|
| `transaction:read` | `GET /transactions`（`account_id` + `start_date`／`end_date`，或 `cycle_end`）、`GET /transactions/:id`（含權益判定來源） | 一般唯讀 |
| `transaction:reconcile` | `PUT`／`DELETE /transactions/:id` 對人建交易、`PATCH /transactions/batch-defer`、`PUT`／`DELETE /reward-plans/:id/marks/:transaction_id` 對人建交易、`POST /transactions` 的信用卡 INCOME | **高權限，預設不勾** |
| `statement:read` | `GET /accounts/:id/statements/latest-closed`、`GET /accounts/:id/statements/:cycle_end` | 一般唯讀 |
| `statement:write` | `PUT`／`DELETE /accounts/:id/statements/:cycle_end`、新的 `PUT /statements/batch` | **高權限，預設不勾** |

- 這四個都是新 scope，不擴充 `transaction:write`（ADR 0005：既有授權不會默默變大）。
- mcp-oauth spec「第 2 期」原本列的 `transaction:read`、`statement:read` 改由本 spec 交付；`invoice:read`、`tpass:read`、`stock:read` 仍留在 mcp-oauth issue 09。
- **高權限（elevated）**：即使 client 在 `scope` 參數裡要求，授權頁也不預先勾選，並附一行警示；同意時照舊做「寫入權限二次確認」。

### 列出交易（Q2、Q14）

- `cycle_end` 走既有的「延到下期」感知查詢（`ListByAccountWithBalanceInDateRangeWithDeferred`），和 App 帳戶頁的「本期」一致；`from`／`to` 是單純的日期區間。兩者擇一。
- 每筆回傳：
  - id、日期、類型、金額、外幣金額與幣別
  - 商家、分類、行動支付、備註
  - `has_invoice`、`shared_expense`（帳本名稱和明細 id，沒有就是 null）
  - `created_by_actor`、`updated_by_actor`
  - `billing_period_deferred`
  - 轉帳的對方帳戶
- 信用卡的繳款轉入（`target_account_id` = 這張卡）也要列出，標成轉入，讓對帳看得到繳款。
- MCP 端分頁：每頁 100 筆、最多 20 頁，超過時回報被截斷。

### 修改人建交易（Q4、Q7、Q9、Q16）

- `transaction:reconcile` 可以改人建交易的任何欄位，除了：
  - 交易類型
  - 轉帳的對方帳戶
  - 綁定發票
- 改帳戶、金額、日期、外幣、行動支付、商家、分類、備註、國家、指定權益都可以。
- **直接寫入，不做兩段式**（Q9）。
- 連帶行為和 App 完全一致：
  - 不會自動清「延到下期」標記。MCP 工具回應若發現這筆仍標著延到下期，附一句提醒。
  - 屬於共同支出的交易改金額，不會同步分攤金額。
- `updated_by_actor = agent`；`created_by_actor` 不變。
- `transaction:write` 的規則不變：沒有 `transaction:reconcile` 時，改人建交易仍回 403。

### 刪除人建交易（Q6、Q8）

- 連帶效果和 App 一致：
  - 屬於共同支出：一併刪除分帳明細、Sheet 那一列，並通知對方。已結清的也照刪。
  - 被拿來當結清款：清掉相關共同支出的「已結清」狀態。
  - 連到發票：發票留下、不再對應任何交易，狀態維持原樣（不會回到待處理；2026-12-17 實作時更正）。
- **兩段式，後端強制**：
  1. `DELETE /transactions/:id` 不帶 `confirm` 時，如果有任何連帶效果，回 `409 confirmation_required`，body 附影響清單和 `impact_hash`，不動資料。
  2. 帶 `confirm=<impact_hash>` 再呼叫一次才執行。若兩次呼叫之間影響變了（hash 不符），再回 409，附新的影響。
  3. 沒有連帶效果時，第一次呼叫就直接刪。
- 影響清單是給人看的中文句子加結構化欄位，例如：

  ```json
  {
    "code": "confirmation_required",
    "impact_hash": "…",
    "impacts": [
      { "kind": "shared_expense_deleted", "ledger": "生活費", "expense": "晚餐", "amount": 800, "settled": true,
        "message": "會一併刪除共同帳本〈生活費〉的分帳明細〈晚餐 800〉（已結清），Sheet 那一列會消失，Momo 會收到通知" }
    ]
  }
  ```
- App 本身不走兩段式；這個參數只對 agent credential 強制。

### 信用卡回饋收入（Q5、Q17）

- `POST /transactions` 帶 `type = INCOME` 時，需要 `transaction:reconcile`，而且：
  - 帳戶必須是 `CREDIT`
  - 分類必填，必須是收入分類
  - 不能有 `invoice_id`、`wallet_id`、`target_account_id`
- 建出來的交易 `created_by_actor = agent`，所以之後 `transaction:write` 也能改刪它（沿用 ADR 0005）。但改成非 INCOME 仍然被擋。

### 對人建交易做方案計入標記（Q18）

- `transaction:reconcile` 可以對任何交易做計入或不計入的標記；只有 `reward:mark` 時，仍只限 agent 建的交易。

### 帳單（Q3、Q11、Q12、Q13）

- `source` 新增 `agent`，並加欄位 `created_by_agent_token_id`（沿用 `transactions` 的做法）。舊的 `skill` 資料保留不動。
- **覆蓋或刪除手動帳單**（`source = manual`）走同一套兩段式：
  - 第一次回 409，附既有和新的數字對照。
  - 帶 `confirm=<impact_hash>` 才寫。
  - 覆蓋 `agent`／`skill` 的帳單不需要確認。
- **整批寫入** `PUT /statements/batch`：
  - body 是多張帳單 `{account_id, cycle_end, …}`，同一個 DB transaction，全有或全無。
  - 任一列碰到手動帳單 → 整批不寫，回 409 和每列的對照。帶 `confirm` 才覆蓋。排程不會帶 `confirm`，所以等同現在的 `MANUAL_CONFLICT`。
  - `dry_run=true`：完整驗證後 rollback，取代現在的 `batch --rollback`。
  - 帳戶不是本人的、不是信用卡、`cycle_end` 不是該卡的結帳日 → 整批 400。
  - `idempotency_key`（選填）：成功後後端以這個 key 冪等建立 `CREDIT_CARD_STATEMENT_IMPORTED` 通知（彙整本批），再 best-effort 推播。通知失敗不影響寫入。這取代 skill 自己寫 `notifications` 表的 `statement.py notify`。
- 單張存帳單的 MCP 工具也走 batch 端點，一張就是只有一列的 batch。
- 每列回應附 `estimated_amount_due` 和 `diff`（已經在 statement view 裡），取代 `statement.py estimate`。

### MCP 工具（packages/mcp-server）

| 工具 | scope | 說明 |
|---|---|---|
| `list_transactions` | `transaction:read` | `account_id` + `cycle_end` 或 `from`／`to`；可選 `type` |
| `get_transaction` | `transaction:read` | 單筆，含權益判定來源 |
| `update_transaction` | `transaction:write` 或 `transaction:reconcile` | 取代 `update_agent_expense`（舊名保留為別名一段時間）；後端決定能不能改 |
| `delete_transaction` | 同上 | 收到 `confirmation_required` 時把 `impacts[].message` 原樣列給使用者，**禁止**未經同意自動帶 `confirm` 重送 |
| `set_billing_deferred` | `transaction:reconcile` | `transaction_ids`、`deferred` |
| `create_card_income` | `transaction:reconcile` | `account_id`、`date`、`amount`、`category_id`、`note?` |
| `mark_reward_plan` | `reward:mark` 或 `transaction:reconcile` | 計入／不計入／清除標記 |
| `get_statement` | `statement:read` | `account_id` + `cycle_end` 或 `latest_closed` |
| `save_statements` | `statement:write` | 一到多張；`dry_run?`、`confirm?`、`idempotency_key?` |
| `delete_statement` | `statement:write` | 兩段式同上 |

- 工具說明重述界線和兩段式，但閘門在後端。
- README 的「能／不能」表、scope 表、錯誤訊息表同步更新。

### Skill 改寫（Q1、Q19、Q20）

- 兩個 skill 的文件與腳本裡不再出現 `docker exec`、`psql`、`zenbill_prod`。
- **reconcile**：Step 1 用 `list_accounts`，Step 6 用 `list_transactions(cycle_end)`；Step 7 的修正改用 `create_expense`、`update_transaction`、`delete_transaction`、`set_billing_deferred`；加碼行動支付用 `list_reward_plans`；Step 8 用 `create_card_income`／`update_transaction`；Step 9 用 `save_statements`。`scripts/reconcile.py` 刪除。
- **import**：
  - Python 腳本只保留不碰 DB 的部分：找信、解密、抽欄位、`cycle` 計算、台新小計、整合帳單檢查、狀態檔。輸出 batch JSON。
  - 寫入、預估、通知改由 agent 呼叫 `save_statements`（帶 `idempotency_key`）。
  - `statement.py` 的 `accounts`、`estimate`、`upsert`、`batch`、`notify` 子命令刪除；帳戶清單改用 `list_accounts`（MCP 回傳結帳日與繳款日）。
- 偵測不到 MCP，或收到 401／`insufficient_scope`：停下，告訴使用者該跑哪個登入指令；排程則寫進狀態檔（`retryable_error`，錯誤碼 `MCP_UNAVAILABLE`），一天提醒一次。

### App 與 Web（Q21）

- `@zenbill/shared` scope 目錄：`transaction:read`、`statement:read` 改為 `issued: true`；新增 `transaction:reconcile`、`statement:write`，加一個 `elevated: true` 欄位。`defaultAgentScopes()` 與授權頁的預選邏輯排除 elevated。
- 授權頁：elevated 項目即使 client 要求也不預勾，標題旁顯示警示。
- 帳單 `source = agent` 顯示 agent 徽章（`formatAgentBadge`）。
- 交易 `created_by_actor = user` 且 `updated_by_actor = agent` 時顯示「agent 修改」。

### 上線順序（Q20）

1. backend、shared、web、app、mcp 完成，dev 驗收（Claude Code 接 `<dev-mcp-host>`）。
2. 推 prod；用 prod MCP 確認新工具出現、scope 正確。
3. 才改兩個 skill，並在 prod 實跑一次對帳和一次排程匯入。
4. skill 改完後，排程的 OpenClaw 重新授權並勾選新 scope。

## Testing Decisions

- **backend**：
  - `AgentScopePolicy` 白名單測試加上所有新路由；黑名單測試不變（帳單 PDF、密碼仍然 403）。
  - usecase 單元測試：
    - 人建交易：有 `transaction:reconcile` 可改；只有 `transaction:write` 回 403；改類型、對方帳戶、發票回 403。
    - 刪除兩段式：無影響直接刪；有影響回 409 + hash；hash 正確才刪；影響變了 hash 失效。三種連帶效果各一個測試，且餘額正確還原。
    - INCOME：非 CREDIT、非收入分類、帶 wallet／invoice 一律拒絕。
    - 帳單：覆蓋 manual 要確認；batch 全有或全無；`dry_run` 不留資料；`idempotency_key` 重送不重複通知。
  - repository 整合測試要 export `ZENBILL_DB_PASSWORD`，否則會 skip 卻回報 ok。
- **mcp**：每個新工具的參數驗證與輸出格式；`delete_transaction` 收到 409 時輸出影響清單、不自動重送。
- **shared／web**：elevated scope 不被預選；警示顯示；徽章文案。
- **skills**：`statement.py self-test` 與 `tests/` 改成不需要 DB；新增「batch JSON 形狀符合 `save_statements` 參數」的測試。
- **dev 驗收清單**（全部在 dev 用 Claude Code 跑）：
  1. 授權頁上兩個高權限 scope 預設沒勾；不勾時對應工具回 `insufficient_scope`。
  2. `list_transactions(cycle_end)` 的合計等於 App 帳戶頁本期支出。
  3. 改一筆人建交易的金額，帳戶餘額正確變動，App 顯示「agent 修改」。
  4. 刪一筆屬於共同支出的人建交易：第一次收到影響清單、資料沒變；確認後才刪，Momo 帳號收到通知。
  5. 記一筆回饋收入；記在非信用卡帳戶被拒。
  6. 存帳單覆蓋手動帳單時收到對照；batch 其中一列衝突時整批沒寫；`dry_run` 不留資料；通知只發一次。
  7. 只有舊 scope 的授權呼叫新工具，回 `insufficient_scope`；`zbat_` 靜態 token 也測一次。

## Out of Scope

- 新增 TRANSFER（信用卡繳款仍由使用者在 App 記）。
- agent 改交易類型、綁定或解除發票。
- 帳單 PDF、密碼、Keychain 任何形式的 agent 存取。
- `invoice:read`、`tpass:read`、`stock:read`（留在 mcp-oauth issue 09）。
- 其他 skill（發票同步、TPASS 等）改走 MCP。
