# 09 — dev 驗收

**Lane:** infra

**What to build:**
- dev 的 api／mcp 容器更新到 01–08；用 Claude Code 接 `<dev-mcp-host>` 重新授權
- 跑 spec「dev 驗收清單」1–7，結果寫回本檔（含真實數字的完整版放 `backend/docs/plans/`）

**Blocked by:** 06、07、08

**Status:** done（2026-12-17，dev 驗收 1–7 全部通過）

## 驗收紀錄（去識別化；含真實數字的完整版在 `backend/docs/plans/2026-12-17-mcp-reconcile-dev-acceptance.md`）

dev MCP 容器以 feature/mcp-reconcile 重建；Claude Code 對 `<dev-mcp-host>` 授權兩次（第一次不勾高權限、第二次全勾）。金額為示意值。

| # | 項目 | 結果 |
|---|---|---|
| 1 | 高權限預設不勾；不勾時 `set_billing_deferred`、`save_statements` 回 `insufficient_scope`；改人建交易、記回饋收入被擋 | ✅（被擋訊息改成指向 transaction:reconcile，backend `fix(agent)` commit） |
| 2 | 信用卡 A 本期 `list_transactions(cycle_end)` 淨支出 = Web 帳戶頁「本期消費」（NT$ 5,000），9 筆逐筆相同，含上期延入 | ✅ |
| 3 | 改人建交易金額 150 → 151 → 150，餘額跟著 −1／+1；標記「by person, agent 修改」 | ✅ Web 編輯頁顯示「agent 修改」（hover：你記的，最後由 agent 修改）；App（emulator，feature 分支 build）編輯頁右上顯示「🤖 agent 修改」 |
| 4 | 在 Web 記一筆 2 元均分共同支出並同時記入個人帳戶（人建）。`delete_transaction` 第一次回 confirmation_required（刪分帳明細、Momo 收到通知），資料沒變；帶錯的 confirm → 回新清單、沒寫；帶正確 confirm → 交易與分帳明細都刪、餘額還原、Momo 收到「刪除了一筆共同消費」通知。dev 帳本沒接 Sheet、Momo 在 dev 沒有推播 token，所以不影響真的 Sheet 與手機 | ✅ |
| 5 | 回饋收入：支出分類被拒（400）、銀行帳戶被拒（403）；信用卡記 1 元成功、餘額 +1、標「agent 建立」，刪除後還原 | ✅ |
| 6 | `dry_run` 不寫入；實存一張帳單、同一 idempotency_key 再存回 `already_sent`（通知一次）；兩列 batch 其中一列週期不對 → 400 指出 statements[1]、整批沒寫；`delete_statement` 刪 agent 帳單不需確認 | ✅；在 Web 手動填一張帳單後，`save_statements(dry_run)` 回 confirmation_required 列出「應繳 舊 → 新」、`delete_statement` 也要確認；帶 confirm 刪除後清掉 |
| 7 | 只有舊 scope 的 OAuth 授權：新工具回 `insufficient_scope`。`zbat_` 靜態 token（shared_ledger:read、transaction:write，1 天）：GET transactions／statement、PUT statements/batch、PATCH batch-defer 都 403 並指出缺哪個 scope；改人建交易 403；測完撤銷，撤銷後 401 | ✅ |

順手發現（不在本案範圍）：agent 刪共同支出時，給 Momo 的通知標題寫成使用者本人刪除，沒標示是 agent。Web 交易列表每筆顯示「未分類」，MCP 讀到的分類正確；`127.0.0.1:5173` 登入被 API 回 403（從 tailnet 網址可以）。
