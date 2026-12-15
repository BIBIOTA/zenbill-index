# 03 — `@zenbill/shared`：型別、hooks、換帳戶的 helper

**What to build:** `Wallet` 型別與 Transaction、Account、RewardPlan 的新欄位；`useWallets` 和 CRUD mutation hooks（invalidate 範圍依 spec）；`resolveWalletOnAccountChange` 加上單元測試。

詳見 spec：`.scratch/mobile-wallet/spec.md`（「@zenbill/shared」）。

**Blocked by:** None — 依 spec 的 API 形狀可以先做；01、02 合併後再對一次 contract

**Status:** done（root 381202b；新增行動支付只 invalidate wallets，改名和刪除才全部 invalidate）

- [x] 型別與 hooks
- [x] helper 和測試
- [x] shared 的 build 和 test 通過
