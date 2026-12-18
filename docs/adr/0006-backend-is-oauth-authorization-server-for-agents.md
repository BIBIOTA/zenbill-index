# Backend 自己當 agent 的 OAuth Authorization Server，一次授權就是一把 agent token

要讓 Meta Muse、OpenClaw、Claude 等 agent 透過 remote MCP 存取 ZenBill（`.scratch/mcp-oauth/spec.md`），需要符合 MCP authorization 規格的 OAuth 2.1 流程。我們讓 Go backend 自己擔任 Authorization Server：登入沿用 magic link，consent 頁放在 web，**每一次授權都寫成 `agent_tokens` 的一列**（`kind = oauth`），沿用既有的 scope、`AgentScopeGuard`、actor 規則、撤銷與稽核。access token 是 opaque 字串，TTL 1 小時；refresh token 30 天、每次使用就換新，舊的被重用時整個授權作廢。token 綁定 MCP 的 resource 作為 audience，backend 只接受 audience 相符的 OAuth token。DCR 開放註冊，但註冊本身拿不到權限，真正的閘門是 email 白名單、每次都要重新登入的 consent，以及授權後的主動通知。

## Considered Options

**外部 IdP（Auth0、Cloudflare Access 等，否決）**：可以省掉自己寫 OAuth，但 scope、撤銷、`created_by_actor` 都在 ZenBill 這邊。用外部 IdP 就得再做一層「外部身分 → user → scope」的對應，scope 的語意會分散在兩個系統；換成付費服務也多一個外部依賴。

**只收預先註冊的 client，不開 DCR（否決）**：Muse 和 OpenClaw 都靠 DCR 或 Client ID Metadata Document 自動註冊，關掉 DCR 等於讓它們接不上。註冊本身不給任何權限，所以把閘門放在登入和 consent 上。

**JWT access token（否決）**：可以不查 DB 就驗證，但撤銷要等 token 過期；而且 MCP 容器的程式碼是公開的，我們不希望任何驗簽金鑰靠近它。opaque token 加上 hash 查表，跟 `zbat_` 走同一條路徑。

**把 Go backend 直接做成 MCP server（否決）**：2400 行 TS 工具要重寫。現在的分工是 Node 容器只負責轉發 token、backend 負責所有判斷，公開的 MCP 程式碼和私有的安全閘門分得很乾淨。

## Consequences

- agent 的權限上限仍由 ADR 0005 和 `AgentScopePolicy` 決定，OAuth 只改變「怎麼拿到 token」。另外訂一份黑名單（憑證、帳戶刪除、帳本成員與邀請、App release、OAuth 管理），不管帶什麼 scope 都回 403，並寫成測試。
- MCP 容器把同一把 token 轉給 API。這是 MCP 規格允許的形狀，因為 token 本來就發給 MCP 這個 resource，API 和 MCP 屬於同一個信任域，backend 也會驗 audience。日後如果 API 要接受其他 resource 的 token，必須改成 token exchange。
- 開放 DCR 之後，主要威脅變成 consent 釣魚。對策都放在 consent 頁和通知上：大字顯示 redirect 網域、陌生 client 警示、寫入權限二次確認、每次重新登入、授權後推播。改 consent 流程時不能拿掉其中任何一項。
- `zbat_` 靜態 token 繼續並存，stdio 版 MCP 也照常可用；「已授權的 agent」清單同時列出兩種 token。
- dev 的 AS 跟 prod 跑同一份程式碼，只有登入方式不同；dev 登入由環境變數鎖定，不能在 prod 開啟。

## 修訂（2026-12-18）：refresh token 重用的寬限期

原本「舊的 refresh token 被重用就整個授權作廢」改成：**輪換後 60 秒內**再出現的舊 token（`OAuthRefreshReuseGrace`）視為 client 自己同時送了兩個 refresh，回 `invalid_grant`，但**不撤銷授權、不發通知**；超過 60 秒才當成 token 被偷，照原規則撤銷並通知。

原因：Muse App 的 custom connector 由 Meta 的憑證服務代管 token，它會不會同時送兩個 refresh，我們無法控制，也查不到文件。照原規則，只要撞上一次就得讓使用者重跑授權。60 秒內的重用，被偷的可能性很低；如果真的被偷，攻擊者也只是拿到一次 `invalid_grant`，換不到新 token。搶輸的那個請求仍然會失敗一次，因為 DB 只存 hash，無法把同一組新 token 再發一次。
