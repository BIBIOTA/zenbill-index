# 06 — MCP：商家預設行動支付

**What to build:** `create_merchant` 新增選填 `default_wallet_id`；`list_merchants` 輸出補上 `wallet <name> <id>`（用 `list_wallets` 的資料對照名稱）；`create_expense` 的 `wallet_id` 說明補一句「商家的預設行動支付可以參考，但不會自動套用」。

詳見 spec：`.scratch/merchant-wallet-country/spec.md`（「MCP」）。

**Blocked by:** 03（型別）

**Status:** done（root 6a0f247）；dist 已於 2026-11-21 上線後 build

- [x] 工具參數、輸出和說明
- [x] mcp-server build、測試
- [x] 上線後重新 build OpenClaw 用的 dist（沒有新工具，toolFilter 不用改）
