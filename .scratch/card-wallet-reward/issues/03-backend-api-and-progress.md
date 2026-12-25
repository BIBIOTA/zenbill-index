# 03 — API 與進度（方案新欄位、點數種類、收款支付、行動支付進度）

**What to build:**
- 方案 CRUD 加 `owner_type`、`owner_wallet_ids`、`bound_account_ids`、`designation_mode`、`point_type_id`。
- `/reward-point-types` CRUD（被使用時 409）。
- 商家與通路群組的 `accepted_wallet_ids`（null／[]／清單；agent 帶就回 403）。
- 支付回饋方案的計入消費與手動標記。
- `GET /wallets/:id/reward-progress`。
- 帳戶進度與總回饋率排除支付回饋方案。
- 行動支付刪除的 409。
- `AgentScopePolicy`（`reward:read`／`reward:write` 新路由，點數種類不開 DELETE）與 default-deny 測試。

詳見 spec「Usecase／API」「Agent／MCP」第一點。

**Blocked by:** 01

**Status:** done（backend 88da86c、fa3584c；usecase／http／cmd 在 dev 容器 ok，repository 130 PASS 0 SKIP，dev API curl 驗證過）

01 交接（backend 379302b）：
- usecase 的 `reward_progress_service.go:157`、`:266` 改用 `plan.CoversTransaction`；帳戶進度與總回饋率要先過濾 `!plan.IsWalletPlan()`。
- repository：
  - `rewardPlanUpdateColumns` 補 `owner_type`、`designation_mode`、`point_type_id`。
  - 方案的 Create／Update／Find／List 讀寫 `OwnerWalletIDs`、`BoundAccountIDs`。
  - 商家和群組的收款支付讀寫，`MerchantGroupRepository.Update` 要寫 `accepted_wallets_set`。
- 商家的 `AcceptedWallets*` 是 `json:"-"`，`accepted_wallet_ids`（null／[]）要在回應 DTO 組。
- `RewardPointTypeRepository` 只有介面，要做實作。
- 行動支付刪除的 409 要在 usecase 擋，因為 DB 是 CASCADE。`WalletUsage.PlanCount` 要把歸屬支付算進去。
- 建議驗證：`point_type_id` 只能用在單位是點的方案。
- dev DB 要跑 migrate。

- [x] 方案 CRUD 與驗證錯誤訊息（中文）
- [x] 點數種類 CRUD
- [x] 收款支付讀寫、agent 403
- [x] 進度：支付回饋方案計入消費、手動標記、行動支付進度 API
- [x] 帳戶進度／總回饋率不含支付回饋（回歸測試）
- [x] 擁有者檢查 404、scope policy 測試
- [x] repository 測試（export `ZENBILL_DB_PASSWORD`，確認不是 skip）
- [x] 本節 API 若偏離 spec，先更新 spec 並通知 shared lane
