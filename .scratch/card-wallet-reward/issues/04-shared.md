# 04 — @zenbill/shared：型別、hooks、格式化

**What to build:** 方案新欄位、點數種類、收款支付、刷卡建議新欄位（`source`、`point_type`、`reward_value`、`hidden_wallet_count`）的型別；點數種類 CRUD 與行動支付進度 hooks；helper：
- 「≈ NT$20」折合文字。
- 「支付回饋」標籤。
- 歸屬摘要「X 支付・限 Y 卡」。
- 「指定條件全部符合」。
- 「已隱藏 N 個商家不收的支付」。
- 收款支付狀態「未設定／沿用群組／只收實體卡」。

Invalidation：點數種類、收款支付、方案改動都要讓刷卡建議重算。

**Blocked by:** —（依 spec 的 API 定稿即可先做；03 偏離時跟著改）

**Status:** done（root f8dbe99；shared 846 PASS、typecheck 通過）

- [x] 型別與 hooks
- [x] helper 與 `npm test`

給 Web／App：helper 在 `utils/walletReward.ts`（`formatRecommendationPlanDetail`、`formatRewardPlanOwnerSummary`、`planDesignationText`、`formatHiddenWalletNote`、`resolveAcceptedWallets`＋`formatAcceptedWalletsStatus`、`formatPointTypeValue`）；hooks `useRewardPointTypes` 系列、`useWalletRewardProgress(walletId, offset)`。
