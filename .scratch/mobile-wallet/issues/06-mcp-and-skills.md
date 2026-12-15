# 06 — MCP `list_wallets`、支出工具的 `wallet_id`、OpenClaw 與對帳 skill

**What to build:** `packages/mcp-server` 新增 `list_wallets`（需要 `account:read`）；`create_expense` 和 `update_agent_expense` 新增 `wallet_id`；讀取交易時回傳 wallet 名稱。更新 `zenbill-receipt-import`（secretary、life-capybara 兩份）和 `credit-card-statement-reconcile` skill。

詳見 spec：`.scratch/mobile-wallet/spec.md`（「Agent scope 與 MCP」「Skill 與文件」）。

**Blocked by:** 01（skill 的改寫要等 07 上線後才生效）

**Status:** done（11-16：dist 重建、toolFilter 加 list_wallets、兩份 skill 套用（台新 Pay+ 也改自動計入），備份 ~/.openclaw/backups/mobile-wallet-20261116；用 OpenClaw 的設定直接呼叫 MCP list_wallets 回傳 prod 14 個）

- [x] MCP 工具和 request 形狀測試
- [x]（草稿）兩份 receipt-import skill：PayPay 改成帶「〇〇・PayPay」行動支付，商家記真正的店家
- [x] reconcile skill：依帳單上的支付名稱修正行動支付，並提醒「銀行可能不認這筆加碼」
- [x] 上線後：OpenClaw toolFilter 加上 `list_wallets`，執行 `openclaw gateway restart`（另修：清掉 Tailscale 443 殘留 route、手動啟動被 crash-loop breaker 擋下的 Slack／LINE）
