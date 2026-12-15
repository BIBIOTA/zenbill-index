# 09 — MCP：備註

**What to build:** `create_shared_expense` 加選填 `note`；`list_shared_expenses` 輸出備註第一行（截 80 字）與圖片張數；新工具 `update_shared_expense_note` 呼叫 `PATCH …/attachments` 只帶 note；OpenClaw toolFilter 加新工具。圖片不開放。

詳見 spec：「MCP」。

**Blocked by:** 01（PATCH 端點）

**Status:** 程式完成（root dd3f671，15/15 測試）；dist 等 prod 上線後再 build。OpenClaw toolFilter 在 `~/.openclaw/openclaw.json`，未改，待使用者決定

- [x] 三個工具的 schema 與說明文字
- [x] mcp-server 測試
- [ ] OpenClaw toolFilter（secretary、life-capybara）
