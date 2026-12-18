---
title: MCP 連線穩定性與 agent 易用性
status: dev 驗收中
date: 2026-12-18
---

> 起因：2026-12-17～18 第一次讓 Muse App（custom connector）接上 prod MCP 時，碰到的問題和 Muse 提出的建議。本檔在 public repo：網址只寫公開的服務網域，id 用代稱。

## 背景

Muse App 不會把 MCP 工具變成原生 function，它讀 `tools/list` 的 schema，再用自己的 client script 呼叫；token 由 Meta 的憑證服務代管，單次請求 45 秒逾時。這讓幾件事變得比在 Claude Code 上更重要：server 自己的說明、工具的讀寫語意、回應時間，以及授權失敗時使用者看得懂的畫面。

## 需求

1. **refresh token 寬限期**（backend）：輪換後 60 秒內重用舊 token，回 `invalid_grant` 但不撤銷授權、不寄通知；超過 60 秒照舊撤銷。見 ADR 0006 修訂。
2. **授權錯誤頁**（backend）：`GET /oauth/authorize` 因 client 或 redirect_uri 不可信而不能導回時，瀏覽器（`Accept` 含 `text/html`）看到繁中錯誤頁，依錯誤代碼提示怎麼做；程式呼叫仍回 OAuth JSON。狀態碼不變，仍然不導回任何網址。
3. **server `instructions`**（mcp-server）：initialize 回傳工具分組與 scope、常見流程、跨工具規則（ID 從 list_ 工具查、日期金額格式、`confirmation_required`、只能記 EXPENSE、截斷要說）。
4. **工具 annotations**（mcp-server）：40 個工具都有 `title`、`readOnlyHint`、`destructiveHint`、`idempotentHint`、`openWorldHint: false`；唯讀 18 個；表格集中在 `src/toolAnnotations.ts`，沒列在表上的工具無法註冊。
5. **逾時保護**（mcp-server）：每次 API 請求 20 秒；多頁查詢 30 秒後不再抓新頁、單頁最晚 40 秒截止，已取得的資料標成「已截斷」回傳。寫入逾時要提醒「可能已寫入，先查再重試」。

## 驗收

- [x] backend：`TestOAuth_Refresh_*`、`TestRouter_OAuth_*` 通過；golangci-lint `--new-from-rev=master` 無新問題
- [x] mcp-server：`pnpm test` 88 個通過（含 `test/agentUx.test.mjs` 7 個）；`pnpm typecheck` 通過
- [x] dev：`zenbill-dev` 經 OAuth 連線拿到 instructions；dev 容器的 build 列出 40 個工具都有 annotations、唯讀 18 個、destructive 6 個；唯讀查詢正常（2026-12-18）
- [x] dev：client_id 錯誤的授權網址，瀏覽器拿到中文錯誤頁、程式呼叫拿到 JSON，皆為 400 且不導回（2026-12-18）
- [ ] prod 部署後重做上面兩項，並確認 Muse 的唯讀查詢仍正常

## 不做

- 不改 refresh token 的 30 天期限（已經是每次 refresh 重新計算）。
- 不支援 `client_secret_basic`：Muse 可以選 `none`。
- 不改 frontend：錯誤頁由 backend 直接產生。
