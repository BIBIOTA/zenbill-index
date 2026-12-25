---
title: 商家不收的卡：發卡銀行＋卡別，刷卡建議直接隱藏刷不了的組合
labels: [ready-for-agent]
status: open
created: 2026-12-25
---

# 商家不收的卡

> 詞彙依循 `CONTEXT.md` 回饋方案一節。新詞：「不收的卡」「卡別」「感應支付／掃碼支付」。延續 `.scratch/card-wallet-reward/`（收款支付）。本 spec 由 2026-12-25 的 grilling（Q1–Q19）整理而成。

## Problem Statement

有些商家不收特定銀行或卡別的卡，例如：
- 某超商不收某銀行的卡，綁在 Apple Pay 上也一樣不能用。
- 某超商的 LINE Pay 只能綁其中 4 家銀行的卡。
- 某超商不收美國運通。

ZenBill 沒辦法記這種限制，「刷哪張？」會把刷不了的卡排在前面。目前的替代做法是在方案上加「排除商家」，有三個問題：
1. 只會讓回饋變 0，卡還是列在「回饋為 0」，看起來像能刷。
2. 限制記在方案上，不是記在銀行上。新方案、新卡、換條款時都要記得再排除一次。
3. 「某支付不收某些銀行」只能把每條相關方案都排除一遍。

## Solution

1. **帳戶的卡別**：帳戶新增卡別（Visa、Mastercard、JCB、美國運通、銀聯）。發卡銀行沿用現有的 `accounts.bank_id`。
2. **行動支付的種類**：分成感應（Apple Pay 這類，等同刷實體卡）和掃碼（LINE Pay 這類，商家收款的對象是支付本身）。
3. **不收的卡**：商家或通路群組可以設定「這家不收的卡」，也可以替單一支付設定「這個支付不收的卡」。兩種都可以勾銀行和卡別。
4. **刷卡建議**：直接隱藏刷不了的組合，並告訴你隱藏了幾張卡。

## User Stories

1. 我在某超商（或它的群組）的「不收的卡」勾一家銀行。在那裡查「刷哪張？」時，那家銀行的卡不論是實體卡還是綁 Apple Pay，都不會出現；底部顯示「已隱藏 N 張商家不收的卡」。
2. 同一家銀行的卡綁掃碼支付（例如 LINE Pay）時，不受「這家不收的卡」影響，除非我在那個支付上另外勾了。
3. 我在某超商的 LINE Pay 勾「不收」4 家以外的銀行。那幾家的卡 × LINE Pay 會被隱藏，但它們的實體卡仍然照常排名。底部顯示「已隱藏 N 個商家不收的支付」。
4. 我在某商家的「不收的卡」勾美國運通。卡別是美國運通的帳戶在那裡都被隱藏；卡別沒填的帳戶不受影響。
5. 我在帳戶編輯頁替每張卡選卡別。
6. 我在行動支付管理頁把某個支付設成感應或掃碼。
7. 某商家自己設了「不收的卡」，就只看商家的設定，不看群組；沒設的話，所屬群組的「不收」全部合併。
8. agent 可以讀到這些設定，「刷哪張？」也會顯示隱藏了幾張卡，但 agent 不能修改（403）。

## Implementation Decisions

### 資料模型（migration）

- `accounts.card_network varchar(10) null`，值為 `visa|mastercard|jcb|amex|unionpay`，null 表示不知道。
- `wallets.kind varchar(12) not null default 'scan'`，值為 `scan|contactless`。migration 把每個使用者名稱是 Apple Pay、Google Pay、Samsung Pay、Garmin Pay 的支付設成 `contactless`；`DefaultWalletNames` 建立預設支付時也要帶上 kind。
- `merchants.card_exclusions_set bool not null default false`、`merchant_groups.card_exclusions_set bool not null default false`。用這個欄位區分「沒設定，沿用群組」和「設了但全部都收」。
- `merchant_card_exclusions(id, merchant_id, wallet_id null, bank_id null, card_network null)`：
  - `bank_id` 和 `card_network` 剛好填一個（CHECK）。
  - `wallet_id` 是 null 時是商家層的「不收的卡」；有值時是「這個支付不收的卡」。
  - FK：merchant、wallet、bank 都是 `ON DELETE CASCADE`。
  - `(merchant_id, coalesce(wallet_id), coalesce(bank_id), coalesce(card_network))` 唯一。
- `merchant_group_card_exclusions(id, group_id, wallet_id null, bank_id null, card_network null)`：規則同上。
- `banks` 是全域的參考表（目前 36 筆），不能刪除，所以不用處理 bank 被刪的情況。

### Domain

- `CardExclusions(merchant *Merchant, groups []MerchantGroup) CardExclusionSet`，規則比照 `AcceptedWallets`：
  - 商家的 `CardExclusionsSet` 是 true 時，只用商家的列。
  - 否則把 `CardExclusionsSet` 為 true 的群組的列取聯集。
  - 都沒有就回傳空集合，表示不擋任何卡。
- `CardExclusionSet.Blocks(account *Account, wallet *Wallet) bool`：
  - `wallet == nil`（實體卡）：看商家層的列。
  - `wallet.Kind == contactless`：看商家層的列，加上 `wallet_id = 這個支付` 的列。
  - `wallet.Kind == scan`：只看 `wallet_id = 這個支付` 的列。
  - 比對方式：列的 `bank_id` 等於 `account.BankID`，或列的 `card_network` 等於 `account.CardNetwork`，任一成立就擋。帳戶的銀行或卡別是 nil 時，那個維度不擋。
- Domain 層不 import GORM（沿用現有 domain struct 的 tag 寫法）。

### 刷卡建議（`reward_recommendation.go`）

- 先算收款支付，再擋卡：支付本身不收時，算進 `HiddenWalletCount`（現有）；支付收、但卡被擋時，那個組合也隱藏。
- 被擋的組合不列在「回饋為 0」，也不參與排名。
- `HiddenCardCount`：一張卡（`CardGroup`）在這家所有可能的組合（實體卡＋各支付）都因為收款支付或卡片限制而不能用，而且其中至少一個是被卡片限制擋掉的，那張卡算 1。這張卡被擋掉的支付組合不再算進 `HiddenWalletCount`，避免重複計算。
- 只擋掉部分組合時（例如只擋 LINE Pay），那些組合算進 `HiddenWalletCount`，並且依現有規則按 distinct wallet 計數。
- 「等同」（`EquivalentWalletIDs`）：被擋的感應支付不會被併進實體卡那一組。
- `RecommendationResult.HiddenCardCount int`，API 回傳 `hidden_card_count`。

### API

- 商家和群組的 POST／PUT 加上 `card_exclusions`：
  - 省略：不變；POST 時省略等同未設定。
  - `null`：取消設定，沿用群組。
  - 物件：`{ "bank_ids": [], "card_networks": [], "wallets": [{ "wallet_id", "bank_ids": [], "card_networks": [] }] }`。空物件表示設了但全部都收。
  - 驗證：`wallet_id` 必須是自己的支付，`bank_id` 必須存在，`card_networks` 只能用上面的列舉值，否則回 400。
  - **agent（OAuth token）帶這個欄位，不論值是什麼，都回 403**。做法比照 `accepted_wallets_input.go`。
  - GET 回傳同樣形狀；未設定時是 `null`。
- 帳戶的 POST／PUT 加上 `card_network`（null 表示清除）。agent 本來就不能改帳戶，維持不變。
- 行動支付的 POST／PUT 加上 `kind`。
- 刷卡建議的回應加上 `hidden_card_count`。

### Shared／Web／App

- 型別：`CardNetwork`、`WalletKind`、`CardExclusions`，以及刷卡建議的 `hidden_card_count`。
- Helper：
  - 卡別標籤。
  - 「不收的卡」摘要，例如「不收 某銀行、美國運通；LINE Pay 不收 3 家銀行」。
  - 狀態「未設定（沿用群組）／全部都收／不收…」。
  - 「已隱藏 N 張商家不收的卡」。
- 表單：
  - 商家和群組編輯頁的「收款支付」旁邊新增「不收的卡」區塊：勾銀行（只列使用者帳戶用到的銀行，可以展開看全部）、勾卡別、替單一支付加限制。
  - 帳戶編輯頁加卡別下拉選單。
  - 行動支付管理頁加感應／掃碼切換。
- 商家、群組、帳戶、支付、方案有任何改動，都要讓刷卡建議重算（invalidate）。

### MCP

- `list_merchants`、`list_merchant_groups` 顯示「不收的卡」和單一支付的限制，用銀行名稱和卡別標籤呈現。
- `list_accounts` 顯示卡別，`list_wallets` 顯示感應或掃碼。
- `get_reward_recommendations` 輸出「已隱藏 N 張商家不收的卡」。
- 寫入工具都不加這些欄位。說明文字寫明「只能在 App 設定」。

### 版號

- 使用者看得到的新功能用 `feat:`，版號 1.5.x → 1.6.0。

## Testing Decisions

- Domain 單元測試：
  - `CardExclusions` 的覆蓋規則：商家優先、群組取聯集、未設定。
  - `Blocks` 的各種情況：實體卡、感應、掃碼；用銀行擋、用卡別擋；帳戶欄位是 nil 時不擋。
- 推薦測試：
  - 整張卡被擋，算進 `hidden_card_count`，而且不列在回饋為 0。
  - 只擋 LINE Pay，實體卡保留，算進 `hidden_wallet_count`。
  - 被擋的感應支付不在「等同」裡。
  - 跟收款支付同時作用時不重複計算。
- HTTP 測試：`card_exclusions` 的 null、省略、空物件、驗證失敗 400，以及 agent 帶這個欄位回 403。
- Repository 整合測試：寫入、讀回、CASCADE。記得 export `ZENBILL_DB_PASSWORD`，否則測試會靜默跳過。
- shared helper 單元測試；MCP 格式化測試。
- App 模擬器驗收：照 `emulator-shared-with-running-life` 的流程取鎖、用完放鎖。

## Out of Scope

- 用卡號 BIN 自動判斷卡別。
- 同一個帳戶有多種卡別（例如雙幣卡分成兩個帳戶的情況，照現有做法各自設定）。
- 代收、繳費、取貨付款這類不同交易種類的不同限制。
- 國外商家的銀行限制。
- 由 agent 修改這些設定。

## Further Notes

- 上線後：
  - 列出現有卡片的卡別清單和幾家超商的初始設定，使用者確認後直接寫進 prod。
  - 拿掉這次暫時加在方案上的排除商家。照條款排除超商群組的方案要保留。
- 要直接寫 prod 時，只改上述新表和 `accounts.card_network` 一欄，不碰 `balance` 和 transactions。
