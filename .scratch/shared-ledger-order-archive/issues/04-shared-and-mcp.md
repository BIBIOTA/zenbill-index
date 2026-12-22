# 04 — 共用型別、hooks 與 MCP 標示（packages/shared、mcp-server）

**What to build:** Web 和 App 共用的順序與封存能力，以及 agent 列出帳本時看得到「已封存」。

詳見 spec「用戶端」。API 格式已寫在 spec，可以和後端同時進行。

**Blocked by:** None — can start immediately

**Status:** done (87e3849, 10e3a34)

- [x] 帳本型別加封存欄位；通知型別加兩種
- [x] 純函式：未封存／已封存分區、移動一項、誰封存的（你／對方）、封存確認文字（含未結清金額）
- [x] hooks：儲存順序（先更新畫面、依序送出、失敗退回最後一次成功的順序）、封存、取消封存
- [x] 409 `ledger_archived` 可辨識，並會重新讀取帳本
- [x] 預設帳本：上次選的已封存時，改用第一本
- [x] `list_shared_ledgers` 標示已封存，工具說明提到已封存的帳本不能寫入
- [x] vitest 通過
