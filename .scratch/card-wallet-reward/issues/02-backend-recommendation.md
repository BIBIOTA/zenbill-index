# 02 — 刷卡建議：疊加支付回饋、折合排名、收款支付過濾

**What to build:** 擴充 `internal/domain/reward_recommendation.go` 與 `RewardRecommendationService`：
- 組合候選加入支付回饋方案綁定的帳戶。
- 卡 × 支付組合疊加支付回饋方案。
- 點數折合（含點數種類幣別換匯）後排名。
- 收款支付隱藏組合並回 `hidden_wallet_count`。
- 等同收合納入支付回饋。
- `ComboPlan.Source/PointTypeID/RewardValue`。

詳見 spec「Domain → 刷卡建議」。

**Blocked by:** 01

**Status:** done（backend fabc26e；domain／usecase／http 通過，dev 實測疊加、折合、隱藏都對）；Q26：`hidden_wallet_count` 改為支付數（見下一個 fix commit）

03 交接（fa3584c）：
- `OverviewWithContext` 已含支付回饋方案：`AccountIDs` 為空，用 `OwnerWalletIDs`／`BoundAccountIDs`。目前因為 `activePlans` 會丟掉沒有帳戶的方案，刷卡建議還看不到它們。要用 `IsWalletPlan()` 分開處理。
- `RewardContext` 沒有點數種類和收款支付：
  - 點數種類從 `RewardPointTypeRepository` 讀（main 裡的 `rewardPointTypeRepo`）。
  - 商家的收款支付由 `MerchantRepository.FindBy*` 填好了。
  - 群組的收款支付要自己用 `MerchantGroupRepository.ListByUser` 載入（`RewardContext.MerchantGroups` 只有群組 ID）。

- [x] domain 表格測試（spec Testing Decisions 列的刷卡建議情境全部）
- [x] service 讀點數種類、收款支付、支付回饋方案進度
- [x] handler 回應新欄位
