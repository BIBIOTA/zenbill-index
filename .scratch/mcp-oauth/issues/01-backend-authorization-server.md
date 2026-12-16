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
