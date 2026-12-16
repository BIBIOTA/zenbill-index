# 01 — Backend：OAuth Authorization Server 核心

**Lane:** backend　**Phase:** 1

**What to build:** spec「Authorization Server」一節。
- AS metadata、DCR（含 CIMD）、authorize、decision、token、revoke
- migration：`oauth_clients`、`oauth_authorization_codes`，`agent_tokens` 新增欄位
- `Authenticate()` 依前綴（`zbat_`／`zboa_`）分流，`zboa_` 要驗 audience
- refresh rotation 和重用偵測
- email 白名單（設定值加上共同帳本成員）
- DCR rate limit，worker 清掉閒置的 client

**Blocked by:** —

- [ ] domain：PKCE、redirect_uri 比對、token 產生與 hash（單元測試）
- [ ] migration 和 repository（整合測試要先 export `ZENBILL_DB_PASSWORD`）
- [ ] handlers 和 router（auth 路由不得進 agent 白名單）
- [ ] CIMD 抓取：timeout、大小上限、擋私有 IP
- [ ] 黑名單測試：憑證、帳戶刪除、帳本成員與邀請、App release、`/oauth/*` 一律回 403
- [ ] dev 登入由環境變數鎖定的測試

**Status:** done（backend 6361390…2ce1dcf，6 commits on feature/mcp-oauth；89 新測試、黑名單 50 subtests、repository 94 PASS 0 SKIP；dev 上 authorize→token→refresh→revoke 實測通過）
- 比 spec 多兩張表：`oauth_authorization_requests`（待決的 consent，10 分鐘）、`oauth_retired_refresh_tokens`（隔好幾輪 rotation 仍能認出被重用的舊 refresh token）
- 多了 `GET /api/v1/agent/whoami`（給 06 預先擋掉過期 token 用）
- consent 頁的登入用 `POST /api/v1/auth/login` 帶 `purpose: "oauth"`；session JWT 新增 `auth_time`
- 沒有 PDF 密碼和 keychain 的路由，黑名單這部分不適用
- 通知只留了 `WithNotifier` hook，目前只寫 log → 02
- 本機 Homebrew 的 opencv/abseil 壞了，CGO 測試要在 `zenbill_api_dev` 容器內跑
