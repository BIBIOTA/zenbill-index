# 06 — MCP：查交易、商家時帶權益

**What to build:** 查交易的工具輸出權益與來源；商家相關工具輸出預設權益名稱。寫入工具不加參數。`month-benefit` 不做工具。

詳見 spec「Agent／MCP」。

**Blocked by:** 02、03

**Status:** done（root bdf0b35；mcp 37 PASS、build OK）。限制：agent 打不到 GET /transactions/:id、MCP 也沒有單筆查詢工具，所以只顯示手動指定的權益；要顯示判定來源需另開 get_transaction 工具並開放路由

- [x] 輸出格式與測試（`npm test`、build）
- [x] README 更新
