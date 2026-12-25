# 04 — @zenbill/shared：型別、hooks、helper

**What to build:**
- 型別：`CardNetwork`、`WalletKind`、`CardExclusions`；帳戶、支付、商家、群組的新欄位；`hidden_card_count`。
- helper：
  - 卡別標籤。
  - 「不收的卡」摘要與狀態，例如「未設定（沿用群組）／全部都收／不收…」。
  - `resolveCardExclusions`，規則和 backend 一樣，給表單顯示「沿用群組」用。
  - 「已隱藏 N 張商家不收的卡」。
- 表單驗證：卡別列舉值，以及 wallet 不能重複。
- 商家、群組、帳戶、支付有改動時，invalidate 刷卡建議。

**Blocked by:** —（依 spec 的 API 先做；03 有偏離時跟著改）

- [x] 型別與 helper
- [x] `npm test`

**Status:** done（root c00e411；shared 66 檔 884 tests 全過、typecheck 乾淨；本 issue 新增 20 tests）

**給 Web／App／MCP 接手：**
- 型別（`packages/shared/src/types/index.ts`、`types/rewardPlan.ts`）：`CardNetwork`、`WalletKind`、`CardExclusions`、`WalletCardExclusions`；`Account.card_network?`、`CreateAccountInput.card_network?`（null 清除）、`Wallet.kind?`、`WalletInput.kind?`、`Merchant`／`CreateMerchantInput`／`MerchantGroup`／`MerchantGroupInput` 的 `card_exclusions?`（undefined 不動、null 沿用群組、空物件全部都收）、`RewardRecommendation.hidden_card_count?`。新欄位都是 optional，舊 API 回應也能用。
- helper（`packages/shared/src/utils/cardExclusions.ts`，從 `@zenbill/shared` 匯出）：
  - 卡別：`CARD_NETWORKS`（下拉順序）、`cardNetworkLabel`（null →「不知道」）、`isCardNetwork`、`cardNetworkForInput`（空字串 → null）。
  - 支付種類：`WALLET_KINDS`、`walletKind`（沒有時當 `scan`）、`walletKindLabel`（感應支付／掃碼支付）。
  - 覆蓋規則：`resolveCardExclusions(target, groups)` → `{ source: 'merchant'|'group'|'none', exclusions }`，用法同 `resolveAcceptedWallets`。
  - 文字：`formatCardExclusionsSummary(ex, { banks, wallets })`（「不收 甲銀行、美國運通；LINE Pay 不收 3 家銀行」，銀行超過 2 家縮成家數）、`formatCardExclusionsStatus(res, names)`、`formatHiddenCardNote(rec)`（「已隱藏 N 張商家不收的卡」，和 `formatHiddenWalletNote` 並列）。
  - 表單：`splitBanksByUsage(banks, accounts, selectedIds)` → `{ used, others }`（「只列帳戶用到的銀行，可展開看全部」）、`validateCardExclusions`（卡別列舉、wallet 不重複、wallet 必選）、`cardExclusionsForInput`（送出前去重、拿掉空的支付列）、`emptyCardExclusions`、`isCardExclusionsEmpty`。
- hooks：沿用 `useUpdateMerchant`、`useCreateMerchant`、`useUpdateMerchantGroup`、`useUpdateAccount`、`useUpdateWallet`，直接帶新欄位即可。`merchantInvalidators.created` 帶 `card_exclusions` 時也刷新刷卡建議；帳戶寫入靠 `['accounts']` 前綴刷新刷卡建議；`walletInvalidators.changed` 改為也刷新 `['merchants']`（刪支付會 CASCADE 商家的單一支付限制）。
- 和 spec 的差異：狀態「都沒設定」顯示「未設定（全部都收）」而不是「未設定（沿用群組）」，因為這時沒有群組可沿用；商家沒設、群組有設時顯示「沿用群組：…」。
