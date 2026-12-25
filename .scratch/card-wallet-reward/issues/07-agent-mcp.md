# 07 — MCP 工具

**What to build:**
- `create_reward_plan`／`update_reward_plan`／`list_reward_plans` 支援新欄位。
- 新增 `list_point_types`、`create_point_type`、`update_point_type`。
- `get_reward_recommendations` 輸出：支付回饋標籤、≈ 折合、隱藏組合數。
- README 與 OpenClaw toolFilter 加 `list_point_types`，兩份 skill 補一句說明。

**Blocked by:** 03

**Status:** 程式完成（root 9ad09eb；MCP 139 PASS、typecheck／build 通過）；12-25 dev 實測通過（點數種類三個工具、卡／支付回饋方案建立與列表、帳單週期沒綁卡 400、刷哪張疊加＋折合＋「已隱藏 12 個」）

- [x] 工具與 `rewardFormat.ts`
- [x] MCP `npm test`／build
- [ ] OpenClaw（發版時做）：線上已無 toolFilter（OAuth 遠端 MCP，靠 scope）；兩份 zenbill-receipt-import SKILL.md 的「刷哪張」補兩條：[支付回饋] 要轉述、「已隱藏 N 個…」不推薦那些支付，收款支付只能在 App 設；改完 `openclaw gateway restart`

03 交接（給前端與 MCP）：
- 方案回應一律帶 `owner_type`、`owner_wallet_ids`、`bound_account_ids`、`designation_mode`、`point_type_id`。
- 帳單週期的支付回饋方案必須設定限定綁定卡。
- 商家和群組回應（含列表）都帶 `accepted_wallet_ids`。
- 刪除行動支付可能回 409 `plan_ids`。
- `GET /wallets` 的 `plan_count` 包含歸屬方案。
- MCP 的 `update_merchant_group` 不能送 `accepted_wallet_ids`，送了會回 403。
