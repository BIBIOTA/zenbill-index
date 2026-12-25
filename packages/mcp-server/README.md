# @zenbill/mcp-server

透過 MCP 讓 AI Agent 用自然語言操作 ZenBill 的**共同記帳**，以及（另簽 scope 後）記**個人支出**、查**回饋方案進度**，和（高權限 scope）做**信用卡對帳**、存**帳單**、**買賣股票**。

```
「記一筆昨天跟 Momo 吃飯 800 對半分」
「我們這個月分帳我還欠多少？」
「刪掉剛才那筆」
「（收據照片）熊本熊」→ 整理成一筆支出，確認後寫入
「熊本熊指定店還能刷多少？」
「（帳單 PDF）幫我對 11 月的信用卡帳單」→ 逐筆比對、列出要改的，確認後修正並存帳單
```

## Agent 能做什麼、不能做什麼

### 共同記帳（`shared_ledger:read`、`shared_expense:write`）

| 能 | 不能 |
|---|---|
| 列出、讀取共同帳本（含已封存的） | 建立／修改／刪除帳本、調整順序、封存或取消封存 |
| 查看總覽與應收餘額 | 產生邀請連結、觸發 Sheet 同步、改暱稱 |
| 讀取、新增、刪除分帳明細 | 讓分帳明細連動到任何個人帳戶或交易 |
| 新增或修改明細的共同備註（含已記入帳戶的） | 上傳、刪除共同支出的圖片 |
| | 寫入已封存的帳本（409，要使用者先在 App 取消封存） |
| | 刪除已連動個人交易的明細 |
| | 存取發票、帳戶、交易、股票、TPASS、通知（除非另簽下方 scope） |

### 個人支出與回饋方案（ADR 0005，需另簽 scope）

| 能 | 不能 |
|---|---|
| 列出帳戶、商家、分類、行動支付 | 新增 TRANSFER、綁發票；新增 INCOME（信用卡回饋例外，見下節）；新增／刪除行動支付 |
| | 把支出記到**股票帳戶**、把交易改到股票帳戶（422；股票帳戶只能用 `buy_stock`／`sell_stock` 變動） |
| 新建商家 | 修改／刪除**人建的**交易（除非另有 `transaction:reconcile`，見下節） |
| 新增 **EXPENSE**（餘額同步更新） | 對人建的交易做回饋方案標記（除非另有 `transaction:reconcile`） |
| 修改／刪除 **agent 自己建的**支出 | 刪除或複製回饋方案、權益組、通路群組；刪除點數種類 |
| 查回饋方案進度；對自己建的支出標記計入 | |
| （`reward:write`）建立／修改**任何**回饋方案（含支付回饋方案）、權益組、通路群組、點數種類 | 刪除人或其他 agent 記的切換紀錄 |
| （`reward:write`）記切換紀錄（可補記過去）、刪自己記的 | 修改商家（含 `group_ids`；`PUT /merchants` 不開放）；設定商家或通路群組的收款支付（`accepted_wallet_ids` 回 403）、不收的卡（`card_exclusions` 回 403）；帳戶卡別、行動支付種類 |

### 信用卡對帳與帳單（ADR 0007，高權限 scope）

`transaction:reconcile`、`statement:write` 是**高權限**：授權頁預設不勾、旁邊有警示，要使用者自己勾。

| 能 | 不能 |
|---|---|
| （`transaction:read`）列出一個帳戶的交易：信用卡本期（`cycle_end`，和 App 帳戶頁「本期」一致）或日期區間；讀單筆含權益判定來源 | 讀全部帳戶混在一起的交易清單、交易統計 |
| （`transaction:reconcile`）修改**人建的**交易：帳戶、金額、日期、外幣、行動支付、商家、分類、備註、國家、指定權益 | 改交易類型、轉帳的對方帳戶、綁定發票（一律 403，到 App 改） |
| （`transaction:reconcile`）刪除人建的交易，連帶效果和 App 一樣——**有連帶效果時要使用者確認**（兩段式） | 不經確認就刪除屬於共同支出、被當結清款或連到發票的交易 |
| （`transaction:reconcile`）標記／清除「延到下期」；對任何交易做方案計入標記 | 新增 INCOME 到非信用卡帳戶、INCOME 帶行動支付／發票／轉帳對方 |
| （`transaction:reconcile`）在信用卡記一筆回饋收入（INCOME，需收入分類） | |
| （`statement:read`）查某期帳單：應繳、預估、差額、已繳、剩餘 | 讀帳單 PDF、密碼 |
| （`statement:write`）整批存帳單（全有或全無，可 `dry_run`）、刪帳單 | 不經確認就覆蓋或刪除**手動**輸入的帳單 |

**兩段式確認**：刪除有連帶效果的交易、覆蓋或刪除手動帳單時，第一次呼叫**不會動資料**，工具回 `confirmation_required`、每項影響的中文說明與 `impact_hash`。agent 必須把影響原樣告訴使用者，**使用者同意後**才可以帶 `confirm: "<impact_hash>"` 再呼叫一次；禁止自動帶 `confirm` 重送。兩次之間影響變了，會再回一次新的清單和 hash。

修改人建交易**直接寫入**，不需確認；但行為和 App 一致：不會自動清「延到下期」（工具回應會提醒）、屬於共同支出的交易改金額**不會**同步分攤金額。

### 股票（`stock:write`、`stock:delete`，高權限）

`stock:write` 是**高權限**（授權頁標籤「買賣股票」）：買賣會改變持股和銀行／現金帳戶餘額。查股票代號只需 `account:read`。

`stock:delete` 也是**高權限**，和 `stock:write` 互相獨立（授權頁標籤「刪除股票買賣紀錄」）：用 `delete_transaction` 刪一筆買賣時，後端用剩下的紀錄重算持股和均價，扣款／入帳帳戶的錢退回或扣回。`transaction:write`、`transaction:reconcile` 都**不能**刪股票買賣。

| 能 | 不能 |
|---|---|
| （`account:read`）查股票代號（台股、美股） | 不指定扣款／入帳帳戶就買賣（「計入既有持股」「賣出不入帳」只在 App） |
| （`stock:write`）買股：從銀行或現金帳戶扣款，加進既有持股或建立新的股票帳戶 | 用股票帳戶當扣款／入帳帳戶（422） |
| （`stock:write`）賣股：減少持股，賣得的錢存入銀行或現金帳戶 | 補記過去日期的買賣、手續費、證交稅 |
| （`stock:delete`）刪除買賣紀錄——**一律兩段式**，影響列出「持股 X→Y、均價 A→B、<帳戶> ±N」，使用者同意才刪 | 刪掉後剩下的紀錄重算不過（之後的賣出會賣超、備註解析不了）：422，回應寫明原因 |

股票帳戶的餘額是「持股 × 股價」，不是交易累加出來的，所以一般支出、收入、轉帳都**不能**記在股票帳戶上（後端回 422）。

這些限制**由後端強制執行**。這個 MCP server 不提供帳本寫入工具、工具參數也不暴露 `payment_account_id` 之類的欄位，但那只是縱深防禦——安全性不依賴這一層。

## 安裝（remote MCP + OAuth，建議）

ZenBill 的 remote MCP 走 Streamable HTTP，網址是 **`https://zenmcp.bibiota.com/mcp`**。第一次連線時 client 會收到 401，依 `WWW-Authenticate` 找到 `/.well-known/oauth-protected-resource`，再到 ZenBill 的 OAuth 授權頁登入、勾選要給的權限。不必手動簽 token，也不用把 token 貼進設定檔。

只有白名單上的 email 能完成授權：帳本擁有者，以及和擁有者共用帳本的成員。不在名單上的人，授權頁登入後會被拒絕，請找帳本擁有者處理。

授權頁每一項 scope 都可以取消勾選；被取消的工具不會消失，呼叫時回 `insufficient_scope: missing required scope: ...`。撤銷授權在 web 或 App 設定頁的「已授權的 agent」。

token 的期限：access token 1 小時；refresh token 30 天，每次 refresh 都換新並重新計算 30 天。舊的 refresh token 在換新後 **60 秒內**又被拿來用，只回 `invalid_grant`，授權保留（client 同時送了兩個 refresh 的情況）；超過 60 秒才當作 token 被偷，整筆授權作廢並通知使用者。

授權網址有問題、ZenBill 不能把瀏覽器導回 client 時（client_id 不存在、redirect_uri 和註冊時不同），瀏覽器會看到一頁中文說明；程式呼叫則照 OAuth 規格回 JSON。

### Claude Code

```bash
claude mcp add --transport http zenbill https://zenmcp.bibiota.com/mcp
```

接著在 Claude Code 裡跑 `/mcp`，選 `zenbill` → Authenticate，瀏覽器會打開授權頁。token 過期或被撤銷時，同樣用 `/mcp` 重新登入。

### OpenClaw

```bash
openclaw mcp add zenbill https://zenmcp.bibiota.com/mcp --transport streamable-http --auth oauth
openclaw mcp login zenbill
```

- **transport 一定要明寫** `streamable-http`，否則 OpenClaw 可能用舊的 SSE transport 連線而失敗。
- 用 OAuth 時，設定裡的靜態 `headers`（例如手填的 `Authorization`）會被忽略，不要再放 `zbat_` token。
- gateway 沒有瀏覽器（headless）時：在自己的電腦打開 `openclaw mcp login zenbill` 印出的網址，授權完成後把頁面上的授權碼貼回去：

  ```bash
  openclaw mcp login zenbill --code <authorization-code>
  ```

### Muse Code（終端機版）

在 `~/.config/muse/settings.json` 加上 server，再登入：

```json
{
  "schema_version": 1,
  "mcpServers": {
    "zenbill": { "type": "streamable-http", "url": "https://zenmcp.bibiota.com/mcp" }
  }
}
```

```bash
muse mcp login zenbill             # 會打開瀏覽器
muse mcp login zenbill --headless  # 沒有瀏覽器時：印出網址，授權完把最後跳轉到的網址貼回去
```

Meta 的文件有兩種設定寫法（`mcpServers` + `type`，或 `mcp_servers` + `transport: "streamable_http"`），只能擇一，混用會報錯。

### Muse App（custom connector）

Muse App 沒有「貼 MCP 網址」的設定頁，要由 Muse 在對話裡建立 custom connector。工具不會出現在 Muse 的原生工具列，Muse 會用自己的 client script 呼叫。**給 Muse 的步驟：**

1. **先自己註冊 client（DCR）。** Muse 的連線頁一定要填「用戶端編號」，留空無法送出，所以 client_id 要事先拿到：

   ```http
   POST https://zenmcp.bibiota.com/oauth/register
   Content-Type: application/json

   {
     "client_name": "Muse",
     "redirect_uris": ["https://agent.meta.ai/api/hatch/oauth/callback"],
     "token_endpoint_auth_method": "none",
     "grant_types": ["authorization_code", "refresh_token"],
     "response_types": ["code"]
   }
   ```

   回應裡的 `client_id`（`zbc_` 開頭）不是密碼，直接交給使用者。

2. **connector 設定：**

   | 欄位 | 值 |
   |---|---|
   | authorize | `https://zenmcp.bibiota.com/oauth/authorize` |
   | token | `https://zenmcp.bibiota.com/oauth/token` |
   | register | `https://zenmcp.bibiota.com/oauth/register` |
   | revoke | `https://zenmcp.bibiota.com/oauth/revoke` |
   | resource | `https://zenmcp.bibiota.com/mcp`（一字不差） |
   | `token_endpoint_auth_method` | `none`（只收 public client，沒有 client secret） |
   | PKCE | S256，必帶 |
   | scope | 建議先只要唯讀：`shared_ledger:read transaction:read account:read reward:read statement:read` |

3. **請使用者在 Muse 的連線頁填「用戶端編號」**：填第 1 步的 `zbc_…`，**不是 email**；用戶端密鑰留空。

4. **使用者到 ZenBill 授權頁（`zenmcp.bibiota.com`）用自己的 email 登入**，確認頁面上的應用程式網域是 `agent.meta.ai`，勾選 scope 後同意。

5. **用唯讀工具驗證**，例如 `list_accounts`。

注意事項：

- **User-Agent 不限。** `zenmcp.bibiota.com` 已在 Cloudflare 關掉 Browser Integrity Check，`Python-urllib` 之類的預設 UA 也能連。但直連 `zenapi.bibiota.com`（例如 stdio 備援）時仍會被擋成 HTTP 403（error code 1010），那邊請設自己的 UA。
- **單次請求 45 秒逾時**（Muse 的 client template）。server 這邊每次 API 請求最多等 20 秒，多頁查詢 30 秒後就停並標「已截斷」，所以一定會在 45 秒內回應。整批存帳單請分批。
- **刪除有連帶影響時會回 `confirmation_required`**，要把影響告訴使用者，同意後才帶 `confirm` 重送，見「錯誤訊息」。
- 之後要加寫入 scope：在 Muse 重新連線，授權頁勾選要加的 scope。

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
  -e MCP_PUBLIC_ORIGIN=https://<your-mcp-host> \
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

信用卡對帳與存帳單（高權限，ADR 0007）也**另簽一把**：

```bash
docker exec -it zenbill_api /app/agent_token issue \
  --user <你的 user UUID> \
  --name claude-code-reconcile \
  --scopes account:read,transaction:read,transaction:write,transaction:reconcile,reward:read,statement:read,statement:write \
  --days 7
```

| scope | 開放 |
|---|---|
| `transaction:write` | 新增 EXPENSE、改刪 agent 建的交易、查相似交易、讀分類 |
| `account:read` | 列出／讀取帳戶、列出行動支付、查股票代號 |
| `merchant:write` | 列出、新建商家 |
| `reward:read` | 方案與進度 |
| `reward:mark` | 對 agent 建的交易做計入標記（`create_expense` 的 `reward_plan_ids` 需要） |
| `reward:write` | 建立／修改回饋方案（任何方案，不能刪、不能複製）、權益組、通路群組、點數種類（不能刪）；記切換紀錄、刪自己記的切換 |
| `transaction:read` | 列出一個帳戶的交易（`cycle_end` 或 `start_date`＋`end_date`）、讀單筆交易（含權益判定來源、所屬共同支出） |
| `transaction:reconcile` **（高權限）** | 修改／刪除人建交易（不能改類型、轉帳對方、發票；刪除有連帶效果要確認）、標記延到下期、對任何交易做方案標記、信用卡回饋 INCOME |
| `statement:read` | 查信用卡某期帳單、最近一期已結帳帳單 |
| `statement:write` **（高權限）** | 整批存帳單、刪帳單（覆蓋或刪除手動帳單要確認） |
| `stock:write` **（高權限）** | 買股、賣股（扣款／入帳帳戶必填，不能是股票帳戶） |
| `stock:delete` **（高權限）** | 用 `delete_transaction` 刪股票買賣紀錄（重算持股、均價，現金帳戶反向；一律先確認） |

`reward:read` 也涵蓋權益組、切換紀錄、通路群組、點數種類（`/reward-point-types`）與刷卡建議（`/reward-recommendations`）。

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

initialize 會回傳 server `instructions`（`src/instructions.ts`）：工具分組與各自需要的 scope、常見流程、跨工具規則。沒有 ZenBill skill 可讀的 client（例如 Muse App）靠這段和各工具的說明理解怎麼用。

每個工具都帶 MCP annotations（`src/toolAnnotations.ts`，新工具沒列在表上就無法註冊）：

| 類別 | 工具 | hint |
|---|---|---|
| 唯讀（20 個） | `list_*`、`get_*`、`find_similar_transactions`、`search_stocks` | `readOnlyHint` |
| 新增 | `create_*`、`buy_stock`、`sell_stock` | 三個 hint 都是 false |
| 修改，重複執行結果相同 | `update_*`、`set_billing_deferred`、`mark_reward_plan`、`record_benefit_switch` | `idempotentHint` |
| 刪除或覆蓋 | `delete_*`、`save_statements` | `destructiveHint`、`idempotentHint` |

全部都是 `openWorldHint: false`，並附中文 `title`。annotations 只是給 client 的提示（例如 Muse Code 遇到 `readOnlyHint` 的工具不跳確認），**權限仍由 backend 的 scope 決定**。

| 工具 | 用途 |
|---|---|
| `list_shared_ledgers` | 列出帳本，取得後續工具需要的 `ledger_id`；已封存的帳本後面標 `[已封存]` |
| `get_shared_ledger_summary` | 總支出、雙方分攤、應收餘額 |
| `list_shared_expenses` | 列出明細，支援 `from`／`to` 日期區間（月結對帳用）；每行附圖片張數與共同備註第一行（截 80 字） |
| `create_shared_expense` | 新增明細（`note?`：共同備註，最多 1000 字），回應會重述分攤結果供當場核對 |
| `update_shared_expense_note` | `ledger_id`、`expense_id`、`note`：只改共同備註（PATCH，空字串清空），不動金額、分攤與帳戶 |
| `delete_shared_expense` | 刪除明細 |

個人支出與回饋方案：

| 工具 | 參數 | 用途 |
|---|---|---|
| `list_accounts` | `include_archived?` | 帳戶 id、類型、幣別、餘額、結帳日、銀行、卡別（信用卡沒填顯示「不知道」）；股票帳戶另附持股、代號、均價 |
| `list_merchants` | `query?`、`limit?` | 搜尋商家，附預設分類／帳戶／國家／行動支付／預設權益（有 `reward:read` 時顯示權益名稱），以及「不收的卡」（商家自己的設定，或「沿用群組：…」；群組要 `reward:read` 才讀得到）；沒標的商家是都沒設定、所有卡都收 |
| `list_wallets` | — | 列出行動支付（id、名稱、感應支付／掃碼支付），供 `wallet_id` 使用；agent 不能新增或刪除 |
| `create_merchant` | `name`、`default_category_id?`、`default_account_id?`、`default_country?` | 新建商家（同名回 400）；不能設預設權益（到 App 設） |
| `list_categories` | `include_income?` | 支出分類樹 |
| `find_similar_transactions` | `account_id`、`date`、`amount` | 查重複：同帳戶、同日、`amount` 或 `original_amount` 相同；有指定權益的交易附「權益：X（手動指定）」 |
| `create_expense` | `account_id`、`date`、`amount`、`category_id?`、`merchant_id?`、`wallet_id?`、`note?`、`original_amount?`、`original_currency?`、`exchange_rate?`、`country_override?`、`reward_plan_ids?` | 新增 EXPENSE；逐一標記方案計入，回報標記結果、新餘額、寫入後各方案進度。股票帳戶回 422 |
| `update_agent_expense` | 同 `update_transaction` | **舊名**，請改用 `update_transaction`（同一個工具） |
| `delete_agent_expense` | 同 `delete_transaction` | **舊名**，請改用 `delete_transaction`（同一個工具） |
| `list_reward_progress` | `account_id?`、`offset?`（需 `account_id`） | 方案進度總覽：已刷、上限、剩餘可刷、預估回饋 |
| `get_reward_plan_progress` | `plan_id`、`offset?`、`transactions?`（`none`/`included`/`all`）、`limit?` | 單一方案某期進度，可列計入／不計入明細（明細附指定權益） |
| `get_reward_summary` | `account_id`、`from?` + `to?`（成對）或 `period?`（`current`/`previous`）、`scope?`（`all`/`overseas`） | 總回饋率：同一張卡（共用方案的帳戶）在區間內的預估總回饋、消費、毛回饋率、扣國外交易服務費後的淨回饋率，與各方案貢獻（封頂標 `[CAPPED]`）；唯讀 |

**交易的權益**：清單類輸出的「權益：樂饗購（手動指定）」只來自交易的**指定權益**（`benefit_id`，依消費當天的權益組才有）。來源文案與 `@zenbill/shared` 的 `TRANSACTION_BENEFIT_SOURCE_LABELS` 一致：`manual` 手動指定、`switch` 依切換紀錄、`month` 當月權益；後兩者只在 `GET /transactions/:id` 的 `benefit` 裡出現，所以要用 `get_transaction`（需 `transaction:read`）才看得到依切換紀錄／當月權益判定出來的權益。權益名稱靠 `list_benefit_sets` 換算，沒有 `reward:read` 時顯示 UUID。`create_expense`、`create_merchant` **沒有**權益參數，`create_expense` 也不會帶入商家預設權益；`update_transaction` 可用 `benefit_id` 改或清（`null`）指定權益。

信用卡對帳與帳單（ADR 0007；scope 見上表）：

| 工具 | scope | 參數 | 用途 |
|---|---|---|---|
| `list_transactions` | `transaction:read` | `account_id` + `cycle_end` 或 `from` + `to`（成對）、`type?` | 一個帳戶的交易，含轉入（信用卡繳款標「轉入」）。每行標出發票、共同支出〈帳本〉、延到下期、agent 建立／agent 修改；最後是各類型筆數與合計、淨支出（EXPENSE − INCOME）。每頁 100 筆、最多 20 頁，超過時明說「已截斷」 |
| `get_transaction` | `transaction:read` | `transaction_id` | 單筆：權益與判定來源、所屬共同支出（是否已結清）、發票、延到下期、建立／修改者 |
| `update_transaction` | `transaction:write` 或 `transaction:reconcile` | `transaction_id` + 任一欄位（`date`、`amount`、`account_id`、`category_id`、`merchant_id`、`wallet_id`、`note`、外幣、`country_override`、`benefit_id`；`null` 清除 `wallet_id`／`country_override`／`benefit_id`） | 直接寫入；後端決定能不能改。這筆仍標著延到下期時，回應附提醒（用 `set_billing_deferred` 清） |
| `delete_transaction` | `transaction:write` 或 `transaction:reconcile`；股票買賣是 `stock:delete` | `transaction_id`、`confirm?` | 刪除（餘額還原）。有連帶效果時回影響清單與 `impact_hash`，**使用者同意後**才帶 `confirm`。股票買賣一律先確認（持股、均價、現金帳戶的變化），重算不過回 422 |
| `set_billing_deferred` | `transaction:reconcile` | `transaction_ids`、`deferred` | 標記／清除延到下期；回報「N of M」，別人的或不存在的 id 會被略過 |
| `create_card_income` | `transaction:reconcile` | `account_id`、`date`、`amount`、`category_id`（收入分類）、`merchant_id?`、`note?` | 信用卡回饋收入；回應附新餘額 |
| `mark_reward_plan` | `reward:mark` 或 `transaction:reconcile` | `plan_id`、`transaction_id`、`mark`（`included`／`excluded`／`clear`） | 計入／不計入／清除標記 |
| `get_statement` | `statement:read` | `account_id` + `cycle_end` 或 `latest_closed: true` | 週期、繳款日、應繳（帳單或預估）、預估、差額、已繳、剩餘、帳單欄位與來源 |
| `save_statements` | `statement:write` | `statements[]`（1–50 列：`account_id`、`cycle_end`、`amount_due`、`minimum_due?`、`due_date?`、`statement_date?`、`previous_balance?`、`payments_credited?`、`new_charges?`、`note?`）、`dry_run?`、`confirm?`、`idempotency_key?` | 全有或全無、每列整列取代；回應每列附應繳 vs 預估與差額、通知狀態。覆蓋手動帳單要確認 |
| `delete_statement` | `statement:write` | `account_id`、`cycle_end`、`confirm?` | 刪某期帳單；手動帳單要確認 |

股票（查詢需 `account:read`；買賣需 `stock:write`，高權限；刪除買賣紀錄用 `delete_transaction`，需 `stock:delete`，高權限）：

| 工具 | 參數 | 用途 |
|---|---|---|
| `search_stocks` | `q`、`market?`（`TW`／`US`，不給則兩邊都查） | 每行「代號  名稱  市場」；唯讀 |
| `buy_stock` | `account_id?`（既有股票帳戶）或 `stock_symbol` + `stock_market` + `stock_name?`；`shares`、`price_per_share`、`from_account_id`（必填） | 從銀行／現金帳戶扣款買股。給 `account_id` 時代號與市場由工具從帳戶補上；沒給 `account_id` 但已持有同代號時工具會拒絕並指出該帳戶，避免同一檔拆成兩個股票帳戶。回應：扣款帳戶與金額、扣款後餘額、交易後持股、均價、股票帳戶餘額 |
| `sell_stock` | `account_id`、`shares`、`price_per_share`、`to_account_id`（必填） | 賣股入帳。回應：入帳帳戶與金額、入帳後餘額、剩餘持股、均價、股票帳戶餘額（賣光標「position closed」） |

買賣以當下時間記錄、不含手續費與證交稅；扣款／入帳帳戶的金額是「股數 × 單價」，**不做匯率換算**，所以美股要用美元帳戶（幣別不同時回應會提醒）。

回饋方案設定、權益、通路群組與點數種類（`reward:read`；寫入需 `reward:write`）：

| 工具 | 參數 | 用途 |
|---|---|---|
| `list_reward_plans` | `account_id?`（含綁這張卡的支付回饋方案）、`query?` | 方案設定（回饋率、上限、期間、帳戶或「支付回饋: X 支付・限 A 卡」、所屬權益、日期條件、指定／排除、指定條件全部符合、點數種類），以名稱顯示 |
| `create_reward_plan` | `name`、`rate`、`currency`、`period_type`、`account_ids`（卡的方案）或 `owner_type: wallet` + `owner_wallet_ids` + `bound_account_ids?`（支付回饋方案）+ 選填欄位（`benefit_id`、`day_condition`、`merchant_group_ids`、`designation_mode`、`point_type_id`…） | 新增方案 |
| `update_reward_plan` | `plan_id` + 要改的欄位（`null` 清除） | 先 GET 再合併後 PUT，沒給的欄位不變；給了的清單整筆取代 |
| `list_merchant_groups` | `query?` | 通路群組、成員、使用中的方案、不收的卡（「未設定（全部都收）」「全部都收」或「不收 …」） |
| `create_merchant_group` | `name`、`merchant_ids?` | 新增群組 |
| `update_merchant_group` | `group_id`、`name?`、`add_merchant_ids?`／`remove_merchant_ids?` 或 `merchant_ids?` | 先 GET 再合併：改名、加入／移除商家 |
| `list_benefit_sets` | `include_switches?`、`switches_limit?` | 權益組、權益 id、判定方式、目前權益；可附切換紀錄（含記錄者） |
| `create_benefit_set` | `name`、`resolution?`、`account_ids`、`benefits` | 新增權益組 |
| `update_benefit_set` | `benefit_set_id`（UUID 或名稱）、`name?`、`resolution?`、`account_ids?`、`add_benefits?`、`rename_benefits?`、`remove_benefits?` | 先 GET 再合併；沒提到的權益保留原 id |
| `record_benefit_switch` | `benefit_set_id`（UUID 或名稱）、`benefit`（UUID 或名稱）、`effective_on?` | 記切換（預設今天，可補記過去）；同日已有紀錄時列出那筆 |
| `delete_benefit_switch` | `benefit_set_id`、`switch_id` | 只能刪本 token 記的切換 |
| `list_point_types` | — | 點數種類「1 點 = 0.5 TWD」與使用中的方案；唯讀 |
| `create_point_type` | `name`、`value`、`currency?`（預設 TWD） | 新增點數種類 |
| `update_point_type` | `point_type_id`（UUID 或名稱）、`name?`、`value?`、`currency?` | 先讀再合併後 PUT，沒給的欄位不變；改價值會影響所有用它的方案的排名 |
| `get_reward_recommendations` | `merchant_id?` 或 `q?`、`country?`、`amount?` + `currency?`、`limit?` | 刷卡建議：排名、卡 × 行動支付、回饋、需切換權益、需手動計入、支付回饋方案標 `[支付回饋]`、點數方案的折合（「40 點（≈ 20 TWD）」）、「已隱藏 N 張商家不收的卡」「已隱藏 N 個這家不能用的支付」、海外服務費提醒；唯讀 |

**支付回饋方案**（`owner_type: wallet`）是行動支付自己給的回饋（例如 X 支付的點數），刷卡建議會疊加在綁定那張卡的方案上；`bound_account_ids` 限定綁哪幾張卡才算，空的就是綁哪張都算，計算期間是帳單週期時必填。銀行給的「用 X 支付加碼」仍是卡的方案，用 `wallet_ids` 指定。`designation_mode: all` 讓「指定商家／群組」和「指定行動支付」都要符合才算。`point_type_id` 只能用在單位是點的方案。商家或通路群組的收款支付、不收的卡，以及帳戶卡別、行動支付種類（感應／掃碼）只能在 App／Web 設定。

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
| Token 已撤銷／過期（OAuth） | HTTP 401，client 提示重新登入 | Claude Code `/mcp`、`openclaw mcp login zenbill`、`muse mcp login zenbill`；Muse App 重新連線 connector |
| 授權時 `{"error":"invalid_client","error_description":"unknown client_id"}` | 授權頁沒出現，直接顯示這段 JSON | client_id 填錯，或把 email 填進了「用戶端編號」。改填 DCR 拿到的 `zbc_…` |
| 授權時 `invalid_target` | `resource must be https://zenmcp.bibiota.com/mcp` | `resource` 少了 `/mcp` 或多了斜線；不帶也可以 |
| 授權頁登入後被拒 | 這個 email 不能授權 agent | 不在白名單，找帳本擁有者 |
| HTTP 403、body 是 Cloudflare 的 `error code: 1010` | 被 Browser Integrity Check 擋 | 只有直連 `zenapi.bibiota.com` 會遇到（`zenmcp` 已排除）：換掉 `Python-urllib` 之類的預設 User-Agent |
| Token 已撤銷／過期（`zbat_`） | 提示重新簽發 | 跑 `agent_token issue` |
| 缺少 scope | `insufficient_scope: missing required scope: ...`（stdio 版沒有 `insufficient_scope:` 前綴） | 重新授權並勾選該 scope／用正確的 scope 重簽 |
| 端點不開放給 agent | `not available to agent tokens` | 這件事只能在 App 裡做 |
| 刪除已連動交易的明細 | `linked to a personal transaction; delete it from the ZenBill app instead` | 到 App 刪除該筆 |
| 新增 TRANSFER，或沒有 `transaction:reconcile` 時新增 INCOME | `agent tokens can only record expenses (EXPENSE); …` | 到 App 記；信用卡回饋用 `create_card_income` |
| 把支出記到股票帳戶、把交易改到股票帳戶 | `stock accounts can only change through stock buy/sell — 股票帳戶只能用 buy_stock／sell_stock 變動；請換一個帳戶` | 換一個帳戶；買賣股票用 `buy_stock`／`sell_stock` |
| 買賣股票沒給扣款／入帳帳戶，或給的是股票帳戶 | `agent tokens must name the cash account of a stock trade: …`／`stock accounts can only change through stock buy/sell` | 指定銀行或現金帳戶 |
| 刪除股票買賣紀錄，但 token 沒有 `stock:delete` | `insufficient_scope: missing required scope: stock:delete` | 重新授權並勾選「刪除股票買賣紀錄」；`transaction:reconcile` 不夠 |
| 刪除股票買賣紀錄後重算不過（之後的賣出會賣超、備註解析不了） | HTTP 422，訊息寫明原因 | 照原因告訴使用者，不要重試 |
| 回饋收入記在非信用卡、分類不是收入分類 | 403／400，訊息說明原因 | 換信用卡帳戶、用 `list_categories include_income` 選收入分類 |
| 只有 `transaction:write`、`reward:mark` 時改、刪、標記人建的交易 | `agent tokens can only change/mark transactions an agent created; …` | 到 App 改，或重新授權並勾 `transaction:reconcile` |
| 改交易類型、轉帳對方帳戶、綁定發票 | `agent tokens cannot change a transaction's type; change it in the app` 之類 | 到 App 改 |
| 有連帶效果的刪除、覆蓋／刪除手動帳單（HTTP 409） | 不是錯誤：`confirmation_required`、每項影響的中文說明、`impact_hash`，並註明「尚未變更任何資料」 | 把影響原樣告訴使用者；同意後帶 `confirm: "<impact_hash>"` 再呼叫一次。影響變了會再收到新的清單 |
| 帳單整批某一列不合法（400） | `statements[i]: …; nothing was written` | 修正那一列後整批重送 |

401（憑證失效）與 403（不被允許）刻意分開——前者要換 token 或重新授權，後者換 token 沒有用（`insufficient_scope` 除外：重新授權時勾選該 scope）。

## 實作註記

- **逾時**：每次 API 請求最多 20 秒（`REQUEST_TIMEOUT_MS`）。`list_transactions`、`list_shared_expenses` 這類多頁查詢，30 秒（`WALK_BUDGET_MS`）後不再抓新頁，單頁最晚在 40 秒截止；第 2 頁之後逾時就回傳已取得的資料並標「已截斷（查詢超過 30 秒時間上限）」，第 1 頁逾時才回錯誤。寫入逾時的錯誤會提醒「可能已寫入，先查再重試」。上限是配合 Muse 的 45 秒逾時。

- **`list_transactions` 在此端分頁**：每頁 100 筆、最多 20 頁（2000 筆），超過時回應寫明「已截斷」與總筆數，合計只涵蓋列出的交易。`from`／`to` 必須成對，因為 API 只收到其中一個時會默默忽略。
- **`confirmation_required` 以一般結果回傳**（不是 `isError`）：沒有失敗，寫入在等使用者同意。工具從不自己帶 `confirm` 重送。
- **`update_transaction` 的延到下期提醒**：只要回傳的交易仍是 `billing_period_deferred: true` 就提醒（不論這次有沒有改日期），因為修改永遠不會清這個標記。
- **共同支出的日期區間在此端過濾。** 後端 `GET /expenses` 只支援分頁，沒有日期參數。本 server 逐頁抓取後過濾，最多走 20 頁（每頁 100 筆）。若帳本很大且區間很舊，可能觸及上限。
- **API 回傳 RFC3339 時間戳**（`2026-05-31T00:00:00Z`），呼叫端給的是純日期。比較前一律用 `dayOf()` 截成日曆日，否則區間上界會少一天。
- **`date` 參數轉成 `YYYY-MM-DDT00:00:00Z`** 送給交易 API，與 App 既有資料的形狀一致。
- **`create_expense` 的寫入後進度**取該筆日期所在那一期（先試 offset 0，不在期間內再試 -1）。
- **型別在本套件內定義**，未重用 `@zenbill/shared`：該套件進入點 re-export React hooks 且沒有 build 產物，Node ESM 建置無法消費。
- **工具定義跟 transport 分開。** `src/tools.ts` 的 `createZenBillServer(client, hooks)` 註冊全部工具；`src/index.ts`（stdio）整個 process 建一次，`src/http.ts`（Streamable HTTP）每個請求各建一次。新增工具只改 `tools.ts`，兩種 transport 同時生效。
