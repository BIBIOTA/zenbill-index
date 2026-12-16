---
title: Remote MCP + OAuth（讓 Muse、OpenClaw、Claude 等 agent 安裝 ZenBill）
labels: [ready-for-agent]
status: draft
created: 2026-12-16
---

# Remote MCP + OAuth

> 本 spec 由 2026-12-16 的 grilling（Q1–Q21）整理而成。延續 ADR 0005（agent 只能新增支出、只能改刪自己建的交易），新決策見 ADR 0006。本檔在 public repo：網址一律用 `<mcp-host>`、`<dev-mcp-host>` 代稱，伴侶叫 Momo。

## Problem Statement

`packages/mcp-server` 目前只有 stdio transport，認證靠手動簽發的 `zbat_` token：要 `docker exec` 進 prod 容器跑 `agent_token issue`，把明文 token 貼進每個 agent 的設定。這帶來三個問題：

1. 雲端或另一台機器上的 agent（Meta Muse、OpenClaw gateway）沒辦法跑本機的 stdio server。
2. 簽發 token 要碰 prod 容器，Momo 也沒辦法自己授權她的 agent。
3. 明文 token 散落在各個設定檔，換 token 和撤銷都靠人記得。

## Solution

1. 新增一個 **remote MCP**（Streamable HTTP），沿用現有的 TS 工具，以 Node 容器部署在獨立子網域 `<mcp-host>`。
2. ZenBill backend 擔任 **OAuth 2.1 Authorization Server**，遵循 MCP authorization 規格：PKCE S256、RFC 8707 `resource`、RFC 9728 protected-resource metadata、RFC 8414 AS metadata、RFC 7591 DCR，以及 Client ID Metadata Document。
3. 一次 OAuth 授權（grant）＝ `agent_tokens` 表裡的一筆紀錄，沿用既有的 scope、`AgentScopeGuard`、actor 規則、撤銷與稽核。
4. 分三期做：
   - **第 1 期**：OAuth 加 remote transport，工具範圍不變。
   - **第 2 期**：擴充唯讀範圍。
   - **第 3 期**：開放各領域的寫入，每個領域先寫 ADR。
5. dev 也架一套，只開在 tailnet 上，供 Claude Code 驗收。驗收通過才部署 prod。

## User Stories

1. 我在 Claude Code 執行 `claude mcp add --transport http zenbill https://<mcp-host>/mcp`，接著跑 `/mcp` 登入。瀏覽器打開 ZenBill 的 consent 頁，我用 magic link 登入，看到「Claude Code 想要：讀取共同帳本、新增共同支出」，按同意後就能用了。
2. OpenClaw 在 gateway 上設定 `transport: streamable-http`、`auth: oauth`，再跑 `openclaw mcp login zenbill --code <code>`。授權碼從我的瀏覽器貼回去。
3. Muse Code 跑 `muse mcp login zenbill` 完成授權。
4. consent 頁上我把「新增支出（會影響帳戶餘額）」取消勾選再同意。agent 呼叫 `create_expense` 時收到 `missing required scope: transaction:write`。
5. 某個沒見過的 client 送來 consent 連結。頁面用大字顯示「redirect 到 evil.example，這是你第一次授權這個應用程式」，含寫入權限還要再確認一次，我取消了。
6. 每次授權成功，我都會收到推播：「已授權 OpenClaw（redirect：<openclaw-host>）：transaction:write、account:read…」，附撤銷連結。
7. 我在 App 的「已授權的 agent」清單看到 OpenClaw 最後使用時間是 3 天前，按撤銷，它下一次呼叫就收到 401。
8. 有人偷到一把舊的 refresh token 並拿來用。整個授權馬上作廢，正牌的 OpenClaw 也要重新登入，我會收到通知。
9. Momo 用她自己的帳號授權她的 agent。她的 agent 只能碰她的帳戶，以及我們共有的帳本。它在共同帳本新增明細時，我看到的徽章是「Momo 的 agent」。
10. 白名單以外的 email 嘗試登入 consent 頁，會被擋下，畫面不會透露這個 email 是否存在。
11. 第 2 期：agent 可以讀我手動記的交易、發票和帳單金額，但讀不到帳單 PDF 密碼和銀行帳密。
12. 舊的 `zbat_` token（例如 `openclaw-receipt-import`）照常可用，stdio 版 MCP 也照常可用。

## Implementation Decisions

### 範圍邊界（Q1）

- 「完整操作」＝ 記帳的日常操作，按領域逐步開放 scope。
- **永遠不開放**給任何 agent credential（`zbat_` 和 OAuth 都算）的有：
  - 銀行、電子發票平台的帳密（`credential_handler`）
  - 帳單 PDF 密碼與 keychain
  - 帳戶刪除
  - 帳本建立和刪除、邀請、成員與暱稱
  - App release
  - auth 和 OAuth 管理 endpoint 本身（agent 不能替自己授權或延長授權）

  這份黑名單寫成 `AgentScopePolicy` 的測試：這些路由不管帶什麼 scope 都要回 403。
- ADR 0005 的規則全部維持：只能新增 EXPENSE、只能改刪 agent 自己建的交易。

### 架構（Q2、Q13、Q14）

```
Muse / OpenClaw / Claude Code
   │  Streamable HTTP + Bearer（OAuth access token，aud = https://<mcp-host>/mcp）
   ▼
mcp 容器（Node，packages/mcp-server，public）
   │  原樣帶同一把 token 呼叫 API
   ▼
backend（Go，private）── Authorization Server + resource server
```

- `packages/mcp-server` 拆成「工具定義」和「transport」兩層：`stdio` 入口維持讀 `ZENBILL_AGENT_TOKEN`；新的 `http` 入口從每個請求的 `Authorization` 取出 token，建立該請求專屬的 API client。**token 不落地、不寫 log**。
- MCP 容器提供：
  - `GET /.well-known/oauth-protected-resource`：`resource = https://<mcp-host>/mcp`，`authorization_servers = [https://<mcp-host>]`。
  - `/mcp`：沒帶 token 或 token 無效時回 401，附 `WWW-Authenticate: Bearer resource_metadata="…"`；scope 不足時回 403，附 `error="insufficient_scope"`。
- token 的有效性**由 backend 判斷**，MCP 容器只負責轉發，不自己驗簽。這樣就不需要把簽章金鑰放進 public 程式碼可以碰到的地方。
- **Audience**：OAuth 簽出的 token 綁定 `resource`。backend 只接受 audience 等於設定值 `ZENBILL_MCP_RESOURCE` 的 OAuth token，而且只放行 agent 白名單上的路由。MCP 規格禁止把「不是發給 MCP server 的 token」轉傳出去；這把 token 本來就是發給 MCP 的，而 API 和 MCP 屬於同一個信任域，backend 也會驗 audience。
- 子網域 `<mcp-host>` 走 Cloudflare Tunnel，跟 `zenapi` 分開。nginx 的路由：
  - `/mcp`、`/.well-known/oauth-protected-resource` 轉給 mcp 容器。
  - `/.well-known/oauth-authorization-server`、`/oauth/*` 轉給 backend。
  - consent 頁走 web frontend（`/oauth/consent`，SPA 路由）。

### Authorization Server（Q3、Q4、Q7、Q10）

- **Endpoints**（backend，前綴 `/oauth`）：
  - `/.well-known/oauth-authorization-server`
  - `POST /oauth/register`：DCR
  - `GET /oauth/authorize`：驗完參數後轉到 web consent 頁
  - `POST /oauth/authorize/decision`：web 送出同意或拒絕
  - `POST /oauth/token`：`authorization_code`、`refresh_token`
  - `POST /oauth/revoke`
- **Client**：
  - 只支援 public client（`token_endpoint_auth_method = none`），PKCE S256 是必須的，拒絕 `plain`。
  - `redirect_uri` 只接受 https，或 loopback（`http://127.0.0.1:*`、`http://localhost:*`）。授權時必須跟註冊時的值完全相符；loopback 只放寬 port。
  - 也接受 Client ID Metadata Document：`client_id` 是一個 https URL，抓回來的 metadata 裡 `client_id` 必須等於該 URL。抓取有 timeout 和大小上限，而且不跟 redirect 到私有 IP，避免 SSRF。
  - DCR 要做 rate limit。30 天沒產生過授權的 client 由 worker 清掉。
- **登入閘門**：email 必須在白名單內。白名單＝設定值 `ZENBILL_OAUTH_ALLOWED_EMAILS`，加上與這些 email 共用帳本的成員。被擋時的回應跟「寄出 magic link」一樣，不透露該 email 是否存在。
- **Token**：
  - access token 是 opaque 隨機字串（前綴 `zboa_`），DB 只存 hash，TTL 1 小時。
  - refresh token（前綴 `zbor_`）TTL 30 天，每用一次就換一把新的。舊的 refresh token 再被拿來用時，整個 grant 撤銷，並通知使用者。
  - 選 opaque 而不是 JWT，是為了能即時撤銷，也跟 `zbat_` 的驗證路徑一致。
- **資料模型**（migration `202612xx_create_oauth.sql`）：
  - `oauth_clients`：`client_id`、`client_name`、`redirect_uris[]`、`source`（`dcr`／`cimd`）、`created_at`、`last_granted_at`。
  - `oauth_authorization_codes`：存 hash，10 分鐘內有效，只能用一次；記錄 PKCE challenge、`resource`、scopes、`user_id`、`client_id`、`redirect_uri`。
  - `agent_tokens` 新增欄位：`kind`（`static`／`oauth`）、`oauth_client_id`、`audience`、`refresh_token_hash`、`refresh_expires_at`、`access_expires_at`。一個 grant 是一列；refresh 時在同一列換掉 hash。
  - 既有的 `zbat_` 列一律是 `kind = static`，行為不變（Q15）。
- `Authenticate()` 依 token 前綴分流：`zbat_` 走既有路徑；`zboa_` 要檢查 kind、是否過期、audience。兩種 token 最後都產生相同的 `ContextActor = agent`、`ContextScopes`、`ContextTokenID`，所以下游的 scope guard 和 actor 規則不用改。

### Consent 與防釣魚（Q8、Q9、Q16、Q17）

- web 的 `/oauth/consent?request=<id>`：
  - 進入時一律要求**重新登入**：session 的 `auth_time` 要在 5 分鐘內，舊 session 不算數。
  - 畫面顯示：client 名稱，以及**大字的 redirect 網域**。第一次出現的 client 加上「你沒授權過這個應用程式」的警示。
  - 每個 scope 翻成白話各列一行，可以逐項取消勾選。scope 的白話文案放在 `@zenbill/shared`，web 和 App 共用。
  - 授權裡有任何寫入 scope 時，送出前要再確認一次。
  - client 沒帶 `scope` 參數時，只預選唯讀 scope。
- 授權成功後通知 grant 的擁有者，用推播；沒有裝置時改寄 email。內容包含 client 名稱、redirect 網域、scopes、撤銷連結。
  - grant 帶 `shared_expense:write` 時，同一個帳本的其他成員也會收到通知。
  - refresh token 被重用而導致撤銷時，也要通知。
- 「已授權的 agent」清單：web 的設定頁和 App 的設定頁都有。列出名稱、kind、scopes、建立時間、最後使用時間，每一列都有撤銷按鈕。`static` 的 `zbat_` 也列出來，一樣能撤銷。

### 共同帳本成員（Q11）

- 規則按每個使用者各自套用。Momo 的 grant 只能用 Momo 的 user context。
- `transactions`、`shared_expenses` 新增 `created_by_agent_token_id`（`reward_benefit_switches` 已經有）。徽章文案寫成「<擁有者暱稱> 的 agent」。

### 分期（Q12）

- **第 1 期**：上面的全部內容，工具和 scope 跟現在一樣。
- **第 2 期**：唯讀擴充。
  - 新 scope：`transaction:read`（含人建的交易，以及單筆 `GET /transactions/:id` 帶權益判定來源）、`invoice:read`、`statement:read`（帳單金額和繳款日，不含 PDF 與密碼）、`tpass:read`、`stock:read`。
  - MCP 加上對應的工具，`AgentScopePolicy` 白名單測試同步更新。
- **第 3 期**：開放寫入（分類、商家規則、INCOME…），每個領域先寫一份 ADR 才動手，不在本 spec 範圍內。

### dev 環境（Q19、Q20）

- dev 的 mcp 容器加進 `docker-compose.dev.yml`，port 只綁 `127.0.0.1`，再用 `tailscale serve` 對 tailnet 開一個 https port，網址是 `https://<dev-mcp-host>/mcp`。
- dev 的 AS 流程跟 prod 一模一樣，只有登入這一步沿用 dev 模式：送出 email 就登入，但白名單照樣檢查，consent 也照樣要求重新登入。dev 登入由環境變數鎖定，prod 的設定開不了這個模式；這點要寫成測試。

### Public repo（Q6、Q18）

- `packages/mcp-server` 公開，AS、scope policy 和黑名單都在 private 的 backend。
- README 的網址改用 `<mcp-host>`，移除本機路徑，並加上 OAuth 安裝範例（Claude Code、OpenClaw、Muse）。
- 新增 `packages/mcp-server/SECURITY.md`：寫明威脅模型（token 外洩、consent 釣魚、DCR 濫用、SSRF）、「安全性不依賴程式碼保密」的原則、回報管道。
- 不發布到 npm。
- 所有新程式碼和文件都要過 `check-public-safety.sh`。

## Testing Decisions

- **backend**：
  - AS 的單元測試：PKCE 驗證、redirect_uri 比對（含 loopback 只放寬 port）、code 只能用一次和過期、refresh rotation 和重用偵測、audience 不符的 token 被拒、白名單、CIMD 防 SSRF。
  - repository 整合測試：要 export `ZENBILL_DB_PASSWORD`，否則測試會被 skip 卻仍回報 ok。
- **`AgentScopePolicy`**：黑名單路由不管帶什麼 scope 都回 403；第 2 期新增 scope 時同步更新白名單測試。
- **mcp**：
  - http transport 的測試：沒帶 token 時回 401 和 `WWW-Authenticate`；protected-resource metadata 的形狀正確；每個請求各自用自己的 token，不會互相串到。
  - stdio 既有的測試照常跑。
- **web**：consent 頁的元件測試，涵蓋逐項取消 scope、寫入 scope 的二次確認、陌生 client 警示。
- **驗收清單**（Q21，每一期都先在 dev 用 Claude Code 跑完）：
  1. `claude mcp add --transport http zenbill-dev https://<dev-mcp-host>/mcp`，再跑 `/mcp`，登入成功。
  2. 取消勾選某個 scope 後，對應的工具回 `missing required scope`。
  3. 在 App 撤銷授權後，下一次呼叫回 401，Claude Code 提示重新登入。
  4. 舊的 refresh token 再被拿來用時，grant 作廢並收到通知。
  5. 拿一把 audience 不符的 token 直接打 API，被拒。
  6. 改或刪人建的交易回 403，`zbat_` 和 OAuth 兩種 token 都要測。
  7. 授權成功時收到通知。
  8. 黑名單路由（例如 credential）回 403。

  全部通過後才 push master，部署 prod，再用 Muse 和 OpenClaw 實際接一次。

## Out of Scope

- 第 3 期各領域的寫入（另寫 ADR）。
- 白名單以外的使用者，也就是多租戶。
- Muse 消費者 App 的自訂 connector：Meta 沒有官方文件，等實際接過再說。如果它的 callback URL 被 redirect 規則擋下，再另開 issue 處理。
- npm 發布。
- 撤掉舊的 `zbat_` token：OAuth 穩定跑一個月後由使用者自己撤，不訂下架日期。
