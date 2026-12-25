# 07 — MCP：唯讀顯示

**What to build:**
- `list_merchants`、`list_merchant_groups`：顯示「不收的卡」和單一支付的限制，用銀行名稱和卡別標籤呈現。
- `list_accounts`：顯示卡別。
- `list_wallets`：顯示感應或掃碼。
- `get_reward_recommendations`：顯示「已隱藏 N 張商家不收的卡」。
- 寫入工具不加這些欄位。工具說明和 server instructions 寫明「只能在 App 設定」。

**Blocked by:** 03、04

- [x] client 型別與格式化
- [x] 測試

**Status:** done（root 9928120 MCP、cd42519 shared 文案「已隱藏 N 個這家不能用的支付」；mcp-server 154 tests 全過（新增 14，`test/cardExclusions.test.mjs`）、typecheck／build 乾淨；shared 884 tests 全過、typecheck 乾淨）

- 銀行名稱取自 `GET /accounts` 預載的 `bank`（`/banks` 不在 agent 白名單）；沒有帳戶用到的銀行顯示「另 N 家你沒有帳戶的銀行」。
- `list_merchants` 只在有設定（商家自己或沿用群組）時標「不收的卡：…」，結尾一行說明沒標＝全部都收；沒有 reward:read 讀不到群組時改說「可能另有限制」。`list_merchant_groups` 每個群組都列（未設定（全部都收）／全部都收／不收 …）。
