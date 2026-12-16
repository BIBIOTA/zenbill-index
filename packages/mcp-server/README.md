# @zenbill/mcp-server

透過 MCP 讓 AI Agent 用自然語言操作 ZenBill 的**共同記帳**，以及（另簽 scope 後）記**個人支出**、查**回饋方案進度**。

```
「記一筆昨天跟 Momo 吃飯 800 對半分」
「我們這個月分帳我還欠多少？」
「刪掉剛才那筆」
「（收據照片）熊本熊」→ 整理成一筆支出，確認後寫入
「熊本熊指定店還能刷多少？」
```

## Agent 能做什麼、不能做什麼

### 共同記帳（`shared_ledger:read`、`shared_expense:write`）

| 能 | 不能 |
|---|---|
| 列出、讀取共同帳本 | 建立／修改／刪除帳本 |
| 查看總覽與應收餘額 | 產生邀請連結、觸發 Sheet 同步、改暱稱 |
| 讀取、新增、刪除分帳明細 | 讓分帳明細連動到任何個人帳戶或交易 |
| 新增或修改明細的共同備註（含已記入帳戶的） | 上傳、刪除共同支出的圖片 |
| | 刪除已連動個人交易的明細 |
| | 存取發票、帳戶、交易、股票、TPASS、通知（除非另簽下方 scope） |

### 個人支出與回饋方案（ADR 0005，需另簽 scope）

| 能 | 不能 |
|---|---|
| 列出帳戶、商家、分類、行動支付 | 新增 INCOME、TRANSFER，或綁發票；新增／刪除行動支付 |
| 新建商家 | 修改／刪除**人建的**交易 |
| 新增 **EXPENSE**（餘額同步更新） | 對人建的交易做回饋方案標記 |
| 修改／刪除 **agent 自己建的**支出 | 刪除已屬於共同支出的交易 |
| 查回饋方案進度；對自己建的支出標記計入 | 刪除或複製回饋方案、權益組、通路群組 |
| （`reward:write`）建立／修改**任何**回饋方案、權益組、通路群組 | 刪除人或其他 agent 記的切換紀錄 |
| （`reward:write`）記切換紀錄（可補記過去）、刪自己記的 | 修改商家（含 `group_ids`；`PUT /merchants` 不開放） |

這些限制**由後端強制執行**。這個 MCP server 不提供帳本寫入工具、工具參數也不暴露 `payment_account_id` 之類的欄位，但那只是縱深防禦——安全性不依賴這一層。

## 安裝（remote MCP + OAuth，建議）

ZenBill 的 remote MCP 走 Streamable HTTP，網址是 `https://<mcp-host>/mcp`。第一次連線時 client 會收到 401，依 `WWW-Authenticate` 找到 `/.well-known/oauth-protected-resource`，再到 ZenBill 的 OAuth 授權頁登入、勾選要給的權限。不必手動簽 token，也不用把 token 貼進設定檔。

授權頁每一項 scope 都可以取消勾選；被取消的工具不會消失，呼叫時回 `insufficient_scope: missing required scope: ...`。撤銷授權在 web 或 App 設定頁的「已授權的 agent」。

### Claude Code

```bash
claude mcp add --transport http zenbill https://<mcp-host>/mcp
```

接著在 Claude Code 裡跑 `/mcp`，選 `zenbill` → Authenticate，瀏覽器會打開授權頁。token 過期或被撤銷時，同樣用 `/mcp` 重新登入。

### OpenClaw

```bash
openclaw mcp add zenbill https://<mcp-host>/mcp --transport streamable-http --auth oauth
openclaw mcp login zenbill
```

- **transport 一定要明寫** `streamable-http`，否則 OpenClaw 可能用舊的 SSE transport 連線而失敗。
- 用 OAuth 時，設定裡的靜態 `headers`（例如手填的 `Authorization`）會被忽略，不要再放 `zbat_` token。
- gateway 沒有瀏覽器（headless）時：在自己的電腦打開 `openclaw mcp login zenbill` 印出的網址，授權完成後把頁面上的授權碼貼回去：

  ```bash
  openclaw mcp login zenbill --code <authorization-code>
  ```

### Muse Code

先依 Muse 的方式把 `https://<mcp-host>/mcp` 加成名為 `zenbill` 的 MCP server，再登入：

```bash
muse mcp login zenbill
```

### 自架 HTTP server

```bash
pnpm --filter @zenbill/mcp-server build
ZENBILL_API_URL=http://localhost:8080/api/v1 \
MCP_PUBLIC_ORIGIN=https://<dev-mcp-host> \
  pnpm --filter @zenbill/mcp-server start:http
```

或用 Docker（在 repo 根目錄 build，需要 pnpm workspace 和 lockfile）：

```bash
docker build -f packages/mcp-server/Dockerfile -t zenbill-mcp .
docker run --rm -p 127.0.0.1:3030:3030 \
  -e ZENBILL_API_URL=http://<api-host>:8080/api/v1 \
  -e MCP_PUBLIC_ORIGIN=https://<mcp-host> \
  zenbill-mcp
```

| 環境變數 | 預設 | 說明 |
|---|---|---|
| `ZENBILL_API_URL` | `http://localhost:8080/api/v1` | API 位址，需含 `/api/v1` |
| `MCP_PUBLIC_ORIGIN` | `http://127.0.0.1:<PORT>` | client 看到的 origin（不含路徑）。`resource` = `<MCP_PUBLIC_ORIGIN>/mcp`，必須跟 backend 的 `ZENBILL_MCP_RESOURCE` 一致 |
| `ZENBILL_OAUTH_ISSUER` | 同 `MCP_PUBLIC_ORIGIN` | metadata 裡的 `authorization_servers` |
| `MCP_ALLOWED_ORIGINS` | 無 | 逗號分隔，額外允許的瀏覽器 `Origin`；`MCP_PUBLIC_ORIGIN` 一律允許，沒帶 `Origin` 的非瀏覽器 client 也允許 |
| `PORT` | `3030` | 監聽 port |
| `MCP_BIND_HOST` | `127.0.0.1`（Docker image 是 `0.0.0.0`） | 監聽位址 |

HTTP server 的行為：

- `GET /.well-known/oauth-protected-resource`（也接受 `/.well-known/oauth-protected-resource/mcp`）：RFC 9728 metadata，含 `resource`、`authorization_servers`、`scopes_supported`、`bearer_methods_supported: ["header"]`。
- `POST /mcp`：stateless，每個請求用它自己的 bearer token 建一個 API client，不共用、不快取、不寫 log。沒帶或格式錯誤的 `Authorization` 回 401，附 `WWW-Authenticate: Bearer resource_metadata="<MCP_PUBLIC_ORIGIN>/.well-known/oauth-protected-resource"`；backend 拒絕 token（401）時，整個 HTTP 回應改成 401 `error="invalid_token"`，讓 client 重新授權。
- `GET`、`DELETE /mcp` 回 405（沒有 session）。不在允許清單的瀏覽器 `Origin` 回 403。
- token 是否有效、是否發給這個 resource、帶了哪些 scope，**全部由 backend 判斷**；這個 server 只轉發。見 [SECURITY.md](./SECURITY.md)。

## 安裝（stdio + `zbat_` token，開發／備援）

本機 agent 也可以直接跑 stdio 版，用手動簽發的靜態 token。

### 1. 簽發 agent token

```bash
docker exec -it zenbill_api /app/agent_token issue \
  --user <你的 user UUID> \
  --name claude-code \
  --scopes shared_ledger:read,shared_expense:write \
  --days 90
```

要讓 agent 記個人支出、查回饋進度，**另簽一把**（不要擴充舊 token；見 ADR 0005）：

```bash
docker exec -it zenbill_api /app/agent_token issue \
  --user <你的 user UUID> \
  --name openclaw-receipts \
  --scopes transaction:write,account:read,merchant:write,reward:read,reward:mark \
  --days 30
```

| scope | 開放 |
|---|---|
| `transaction:write` | 新增 EXPENSE、改刪 agent 建的交易、查相似交易、讀分類 |
| `account:read` | 列出／讀取帳戶、列出行動支付 |
| `merchant:write` | 列出、新建商家 |
| `reward:read` | 方案與進度 |
| `reward:mark` | 對 agent 建的交易做計入標記（`create_expense` 的 `reward_plan_ids` 需要） |
| `reward:write` | 建立／修改回饋方案（任何方案，不能刪、不能複製）、權益組、通路群組；記切換紀錄、刪自己記的切換 |

`reward:read` 也涵蓋權益組、切換紀錄、通路群組與刷卡建議（`/reward-recommendations`）。

兩組 scope 可以放在同一把 token，也可以分開兩個 MCP server 實例各用一把；工具不會因缺 scope 而消失，只是呼叫時回 `missing required scope`。

明文 token（`zbat_` 開頭）**只會顯示這一次**，立刻存起來。

其他指令：

```bash
docker exec -it zenbill_api /app/agent_token list --user <uuid>
docker exec -it zenbill_api /app/agent_token revoke --id <token uuid>
```

### 2. 建置

```bash
pnpm --filter @zenbill/mcp-server build
```

### 3. 接上 MCP client

**Claude Code**（`.mcp.json` 或 `claude mcp add`）:

```json
{
  "mcpServers": {
    "zenbill": {
      "command": "node",
      "args": ["<path-to-repo>/packages/mcp-server/dist/index.js"],
      "env": {
        "ZENBILL_API_URL": "http://localhost:8090/api/v1",
        "ZENBILL_AGENT_TOKEN": "zbat_..."
      }
    }
  }
}
```

**Claude Desktop**（`claude_desktop_config.json`）格式相同。

| 環境變數 | 預設 | 說明 |
|---|---|---|
| `ZENBILL_AGENT_TOKEN` | 無（必填） | `agent_token issue` 產生的明文 token |
| `ZENBILL_API_URL` | `http://localhost:8080/api/v1` | API 位址，需含 `/api/v1` |

## 工具

| 工具 | 用途 |
|---|---|
| `list_shared_ledgers` | 列出帳本，取得後續工具需要的 `ledger_id` |
| `get_shared_ledger_summary` | 總支出、雙方分攤、應收餘額 |
| `list_shared_expenses` | 列出明細，支援 `from`／`to` 日期區間（月結對帳用）；每行附圖片張數與共同備註第一行（截 80 字） |
| `create_shared_expense` | 新增明細（`note?`：共同備註，最多 1000 字），回應會重述分攤結果供當場核對 |
| `update_shared_expense_note` | `ledger_id`、`expense_id`、`note`：只改共同備註（PATCH，空字串清空），不動金額、分攤與帳戶 |
| `delete_shared_expense` | 刪除明細 |

個人支出與回饋方案：

| 工具 | 參數 | 用途 |
|---|---|---|
| `list_accounts` | `include_archived?` | 帳戶 id、類型、幣別、餘額、結帳日 |
| `list_merchants` | `query?`、`limit?` | 搜尋商家，附預設分類／帳戶／國家／行動支付／預設權益（有 `reward:read` 時顯示權益名稱） |
| `list_wallets` | — | 列出行動支付（id、名稱），供 `wallet_id` 使用；agent 不能新增或刪除 |
| `create_merchant` | `name`、`default_category_id?`、`default_account_id?`、`default_country?` | 新建商家（同名回 400）；不能設預設權益（到 App 設） |
| `list_categories` | `include_income?` | 支出分類樹 |
| `find_similar_transactions` | `account_id`、`date`、`amount` | 查重複：同帳戶、同日、`amount` 或 `original_amount` 相同；有指定權益的交易附「權益：X（手動指定）」 |
| `create_expense` | `account_id`、`date`、`amount`、`category_id?`、`merchant_id?`、`wallet_id?`、`note?`、`original_amount?`、`original_currency?`、`exchange_rate?`、`country_override?`、`reward_plan_ids?` | 新增 EXPENSE；逐一標記方案計入，回報標記結果、新餘額、寫入後各方案進度 |
| `update_agent_expense` | `transaction_id` + 任一欄位（`date`、`amount`…；`wallet_id: null`、`country_override: null` 清除） | 改 agent 建的支出；結果附指定權益（若有） |
| `delete_agent_expense` | `transaction_id` | 刪 agent 建的支出（餘額還原） |
| `list_reward_progress` | `account_id?`、`offset?`（需 `account_id`） | 方案進度總覽：已刷、上限、剩餘可刷、預估回饋 |
| `get_reward_plan_progress` | `plan_id`、`offset?`、`transactions?`（`none`/`included`/`all`）、`limit?` | 單一方案某期進度，可列計入／不計入明細（明細附指定權益） |
| `get_reward_summary` | `account_id`、`from?` + `to?`（成對）或 `period?`（`current`/`previous`）、`scope?`（`all`/`overseas`） | 總回饋率：同一張卡（共用方案的帳戶）在區間內的預估總回饋、消費、毛回饋率、扣國外交易服務費後的淨回饋率，與各方案貢獻（封頂標 `[CAPPED]`）；唯讀 |

**交易的權益**：交易輸出的「權益：樂饗購（手動指定）」只來自交易的**指定權益**（`benefit_id`，依消費當天的權益組才有）。來源文案與 `@zenbill/shared` 的 `TRANSACTION_BENEFIT_SOURCE_LABELS` 一致：`manual` 手動指定、`switch` 依切換紀錄、`month` 當月權益；後兩者只在 `GET /transactions/:id` 的 `benefit` 裡出現，而該路由不開放 agent token，所以依切換紀錄／當月權益判定出來的權益不會顯示（要查目前權益用 `list_benefit_sets`）。權益名稱靠 `list_benefit_sets` 換算，沒有 `reward:read` 時顯示 UUID。寫入工具（`create_expense`、`update_agent_expense`、`create_merchant`）**沒有**權益參數，`create_expense` 也不會帶入商家預設權益。

回饋方案設定、權益與通路群組（`reward:read`；寫入需 `reward:write`）：

| 工具 | 參數 | 用途 |
|---|---|---|
| `list_reward_plans` | `account_id?`、`query?` | 方案設定（回饋率、上限、期間、帳戶、所屬權益、日期條件、指定／排除），以名稱顯示 |
| `create_reward_plan` | `name`、`rate`、`currency`、`period_type`、`account_ids` + 選填欄位（`benefit_id`、`day_condition`、`merchant_group_ids`…） | 新增方案 |
| `update_reward_plan` | `plan_id` + 要改的欄位（`null` 清除） | 先 GET 再合併後 PUT，沒給的欄位不變；給了的清單整筆取代 |
| `list_merchant_groups` | `query?` | 通路群組、成員、使用中的方案 |
| `create_merchant_group` | `name`、`merchant_ids?` | 新增群組 |
| `update_merchant_group` | `group_id`、`name?`、`add_merchant_ids?`／`remove_merchant_ids?` 或 `merchant_ids?` | 先 GET 再合併：改名、加入／移除商家 |
| `list_benefit_sets` | `include_switches?`、`switches_limit?` | 權益組、權益 id、判定方式、目前權益；可附切換紀錄（含記錄者） |
| `create_benefit_set` | `name`、`resolution?`、`account_ids`、`benefits` | 新增權益組 |
| `update_benefit_set` | `benefit_set_id`（UUID 或名稱）、`name?`、`resolution?`、`account_ids?`、`add_benefits?`、`rename_benefits?`、`remove_benefits?` | 先 GET 再合併；沒提到的權益保留原 id |
| `record_benefit_switch` | `benefit_set_id`（UUID 或名稱）、`benefit`（UUID 或名稱）、`effective_on?` | 記切換（預設今天，可補記過去）；同日已有紀錄時列出那筆 |
| `delete_benefit_switch` | `benefit_set_id`、`switch_id` | 只能刪本 token 記的切換 |
| `get_reward_recommendations` | `merchant_id?` 或 `q?`、`country?`、`amount?` + `currency?`、`limit?` | 刷卡建議：排名、卡 × 行動支付、回饋、需切換權益、需手動計入、海外服務費提醒；唯讀 |

**金額是帳戶幣別的儲存值**：日幣帳戶記日圓（¥1000 → `amount: 1000`）；台幣卡在國外刷，`amount` 記台幣，另帶 `original_amount` + `original_currency`。方案進度一律以方案幣別計，未扣除退款。

**行動支付（`wallet_id`）由 agent 自己決定**：掃 PayPay 時選「〇〇・PayPay」（例如「全支付・PayPay」），商家仍記真正的店家；實體卡刷卡、轉帳、現金不要填。後端**不會**自動帶入帳戶的預設行動支付。讀取交易的工具會在輸出中以 `via <行動支付名稱>` 標示。

`create_expense` 的方案標記是建立後**另外**的請求：標記失敗時支出**已經寫入**，工具會列出哪個方案失敗，agent 不該重建那筆支出。

## ⚠️ 請讓你的 partner 知道這件事

**Agent 刪除分帳明細時，會連動刪除共享 Google Sheet 上對應的那一列。**

partner 會看到資料從 Sheet 上消失，而那既不是他本人的操作，也不是你在 App 裡的操作。這是經評估後**明確接受**的行為，不是 bug。

事後可追查：每一筆明細都記錄了 `created_by_actor` 與 `deleted_by_actor`（`user` 或 `agent`），API 端也會為每個 agent 請求輸出結構化稽核日誌（token ID、method、path、狀態）。

## 錯誤訊息

| 狀況 | Agent 會收到 | 該怎麼辦 |
|---|---|---|
| Token 已撤銷／過期（OAuth） | HTTP 401，client 提示重新登入 | Claude Code `/mcp`、`openclaw mcp login zenbill`、`muse mcp login zenbill` |
| Token 已撤銷／過期（`zbat_`） | 提示重新簽發 | 跑 `agent_token issue` |
| 缺少 scope | `insufficient_scope: missing required scope: ...`（stdio 版沒有 `insufficient_scope:` 前綴） | 重新授權並勾選該 scope／用正確的 scope 重簽 |
| 端點不開放給 agent | `not available to agent tokens` | 這件事只能在 App 裡做 |
| 刪除已連動交易的明細 | `linked to a personal transaction; delete it from the ZenBill app instead` | 到 App 刪除該筆 |
| 新增 INCOME／TRANSFER | `agent tokens can only record expenses (EXPENSE); …` | 到 App 記 |
| 改、刪、標記人建的交易 | `agent tokens can only change/mark transactions an agent created; …` | 到 App 改 |
| 刪除屬於共同支出的交易 | `this transaction belongs to a shared expense; delete it in the app` | 到 App 刪 |

401（憑證失效）與 403（不被允許）刻意分開——前者要換 token 或重新授權，後者換 token 沒有用（`insufficient_scope` 除外：重新授權時勾選該 scope）。

## 實作註記

- **日期區間在此端過濾。** 後端 `GET /expenses` 只支援分頁，沒有日期參數。本 server 逐頁抓取後過濾，最多走 20 頁（每頁 100 筆）。若帳本很大且區間很舊，可能觸及上限。
- **API 回傳 RFC3339 時間戳**（`2026-05-31T00:00:00Z`），呼叫端給的是純日期。比較前一律用 `dayOf()` 截成日曆日，否則區間上界會少一天。
- **`date` 參數轉成 `YYYY-MM-DDT00:00:00Z`** 送給交易 API，與 App 既有資料的形狀一致。
- **`create_expense` 的寫入後進度**取該筆日期所在那一期（先試 offset 0，不在期間內再試 -1）。
- **型別在本套件內定義**，未重用 `@zenbill/shared`：該套件進入點 re-export React hooks 且沒有 build 產物，Node ESM 建置無法消費。
- **工具定義跟 transport 分開。** `src/tools.ts` 的 `createZenBillServer(client, hooks)` 註冊全部工具；`src/index.ts`（stdio）整個 process 建一次，`src/http.ts`（Streamable HTTP）每個請求各建一次。新增工具只改 `tools.ts`，兩種 transport 同時生效。
