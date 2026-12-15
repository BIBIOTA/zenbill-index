---
title: 商家預設行動支付與國家、共同記帳新增時填國家與行動支付
labels: [ready-for-agent]
status: open
created: 2026-11-20
---

# 商家預設行動支付與國家

> 詞彙依循 `CONTEXT.md`：「行動支付」「入帳帳戶」「標籤 vs 綁定」「發票匯入」。本 spec 由 2026-11-20 的 grilling（Q1–Q16，Q9 拆成 Q9a–c）整理而成。前一個功能是 `.scratch/mobile-wallet/`。

## Problem Statement

行動支付上線後（v1.0.72），交易可以記錄行動支付，帳戶可以設預設行動支付。但還有三個缺口：

1. **商家無法設定行動支付。** 在 7-11 幾乎都用玉山卡＋全支付，但每次都要手動選全支付；帳戶的預設行動支付只能有一個，沒辦法依商家區分。
2. **Web 交易表單的「新增商家」小視窗（`MerchantQuickCreate`）不能設國家。** 商家頁、App 的 `merchants/new` 都可以，只有這個入口缺了。匯入發票時最常走的就是這個入口。
3. **共同記帳新增支出時，個人交易不能填國家和行動支付。** 後端已經收 `wallet_id`（mobile-wallet issue 09），但 Web 和 App 的共同記帳表單沒有欄位；`country_override` 後端也還不收。結果共同支出產生的個人交易，回饋方案判斷常常不對。

## Solution

1. `merchants` 新增 `default_wallet_id`。商家的「預設帳戶＋預設行動支付」視為**一組**：選了商家，就把信用卡和行動支付一起帶入。
2. 後端存交易時，把交易的帳戶和行動支付**成對**回寫成商家預設（自動學習，和現有的分類、帳戶學習一樣）。
3. 新的 shared helper 決定交易表單行動支付欄位的值，Web 交易表單、App 交易表單、兩邊的共同記帳表單共用。
4. 所有新增或編輯商家的入口都能設國家和行動支付。
5. 共同支出建立 API 收 `country_override`；共同記帳新增表單在選了入帳帳戶時，顯示國家和行動支付兩欄。
6. MCP 的 `create_merchant` 和 `list_merchants` 支援預設行動支付。
7. 上線後從最近一筆交易回填現有商家的預設行動支付（先給使用者看清單）。

## User Stories

1. 我在交易表單選「7-11」，帳戶還沒選時，會自動帶入玉山卡和全支付。
2. 我選了 7-11 之後把帳戶改成台新卡，行動支付會換成台新卡自己的預設行動支付，不會留著全支付。
3. 我在 7-11 用全支付付過一次，下次選 7-11 就自動帶入，不用另外去商家頁設定。
4. 我匯入一張比對不到商家的發票，在跳出的「新增商家」視窗設定國家、預設帳戶和行動支付，建立後表單立刻帶入這些設定。
5. 我在共同記帳新增一筆支出並選了入帳帳戶，可以填國家和行動支付，產生的個人交易會帶上這兩個值，回饋方案也會照常計入。
6. 我在商家列表能看到每個商家的預設行動支付。
7. OpenClaw 幫我記帳前查商家時，能看到該商家的預設行動支付。

## Implementation Decisions

### 資料

- `merchants.default_wallet_id uuid null`，FK → `wallets(id)` `ON DELETE SET NULL`。新增 migration：`backend/migrations/2026112x_add_merchant_default_wallet.sql`，同時更新 GORM model `domain.Merchant`。
- 這是**綁定**：只能引用自己的行動支付，否則回 400，檢查方式和交易的 `wallet_id`（`ErrTransactionWalletNotFound`）一樣。
- `null` 一律代表「未設定」，不另外區分「明確不用行動支付」（Q12）。
- migration 不回填，回填是上線後的資料作業（issue 08）。

### 商家 API

- `POST /merchants`：選填 `default_wallet_id`。
- `PUT /merchants/:id`：`default_wallet_id` 和 `default_country` 用同樣的 nullable 語意：沒帶代表不變，`null` 代表清空。
- 商家回應帶 `default_wallet_id`。不必 preload wallet 物件，前端用 `useWallets()` 對照名稱。
- `default_country` 後端已經完整支援，這次不動。

### 自動學習（`learnMerchantDefaults`）

- 現在的行為：存交易時，把交易的分類回寫成商家預設分類（交易有分類時才寫），並一律把 `tx.AccountID` 寫成商家預設帳戶。
- 新行為：寫商家預設帳戶時，**同時**把 `merchant.DefaultWalletID` 設成 `tx.WalletID`，**包括 nil**。只要帳戶或行動支付其中一個不同，就要更新。兩者永遠成對，這是前端帶入規則能成立的前提。
- 三個呼叫點都適用：`TransactionService` 的 Create、Update，以及 `SharedExpenseService` 建立個人交易時。不分使用者或 agent（Q14）。
- 國家不學習（Q9c）。

### 共同支出建立時的個人交易

- `CreateSharedExpenseInput` 和 handler 新增選填的 `country_override`（ISO 3166-1 alpha-2，用 `parseCountryInput` 驗證），規則比照 `WalletID`：
  - 只寫到同時建立的個人交易上，共同支出本身不存。
  - 沒有 `payment_account_id` 時直接忽略，不回錯誤。
  - agent 呼叫時清空，和其他個人欄位一樣。
- 編輯共同支出時不處理這兩個欄位（Q5）。

### `@zenbill/shared`

- 型別：`Merchant.default_wallet_id: string | null`；`CreateMerchantInput.default_wallet_id?: string | null`（更新也用這個型別，`null` 代表清空）；`CreateSharedExpenseInput.country_override?: string | null`，`transaction` 物件裡的欄位也要對齊 `wallet_id` 的放法。
- 新 helper `resolveWalletDefault`（在 `utils/walletDefault.ts`，取代 `resolveWalletOnAccountChange`，所有呼叫點一起改）：

  ```ts
  resolveWalletDefault({
    merchant,   // Pick<Merchant, 'default_account_id' | 'default_wallet_id'> | null | undefined
    account,    // Pick<Account, 'id' | 'default_wallet_id'> | null | undefined
    current,    // string | null
    touched,    // boolean
  }): string | null
  ```

  1. `touched` 為 true → 回傳 `current`（包括刻意選「無」的 null）。
  2. 商家有 `default_wallet_id`，而且商家沒有 `default_account_id`，或商家的 `default_account_id === account?.id` → 回傳商家的行動支付。
  3. 其他情況 → 回傳 `account?.default_wallet_id ?? null`。

  表單每次 render 都用這個 helper 算出行動支付，所以換商家或換帳戶都會自動重算（Q8）。
- `buildInvoiceSharedExpenseInput` 新增 `country_override`（Q10）。

### 前端（Web 和 App）

**商家表單**

- Web 的 `MerchantsPage` 對話框、Web 的 `MerchantQuickCreate`、App 的 `merchants/new`：都要有「預設國家」和「預設行動支付」。`MerchantQuickCreate` 目前缺國家，三個入口都缺行動支付。
- `MerchantQuickCreate` 的 `onCreated` 和 App 的 `merchantCreateBridge`：回傳的物件要帶 `default_wallet_id`、`default_country`，讓表單在建立後馬上套用。
- 商家列表（Web 表格和行動版 meta、App 列表）顯示預設行動支付名稱。

**交易表單（Web `TransactionForm`、App `TransactionForm`）**

- 改用 `resolveWalletDefault`，傳入目前選的商家。
- 選商家時，商家預設帳戶仍然只填空的帳戶欄位（Q9a，維持現狀）。
- 匯入發票時，比對到的商家（`defaultValues.merchant_id`）和快速新增的商家都依同一個規則帶入，不需要另外寫邏輯，只要 helper 拿得到商家。
- 匯入發票並記入共同帳本時，把 `country_override` 一起傳給 `buildInvoiceSharedExpenseInput`。

**共同記帳表單（Web `SharedExpenseFormPage`、App `SharedExpenseForm`）**

- 只在**新增**而且**選了入帳帳戶**時，顯示「消費國家」和「行動支付」兩欄，放在商家和個人分類附近；編輯時不顯示。
- 行動支付用 `resolveWalletDefault`（商家＋入帳帳戶），有 `touched` 狀態，元件沿用交易表單的 `WalletSelect`。
- 國家預設不覆寫，欄位 placeholder 顯示「自動：XX」，用 `deriveSpendingCountry` 依商家和入帳帳戶的幣別推算。只有手動選了才送 `country_override`（Q11）。
- 清掉入帳帳戶時，兩欄隱藏，也不送出。

### MCP（`packages/mcp-server`）

- `create_merchant` 新增選填 `default_wallet_id`（UUID 從 `list_wallets` 取得）。目前沒有 `update_merchant`，這次不新增。
- `list_merchants` 輸出補上 `wallet <name> <id>`。
- `create_expense` 的 `wallet_id` 說明提到「商家的預設行動支付可以參考，但不會自動套用」。
- OpenClaw 不需要改 toolFilter（沒有新工具）。

### 文件

- `CONTEXT.md` 的「行動支付」已經補上商家預設和成組規則（規劃時已更新）。

## Testing Decisions

- **後端**
  - `learnMerchantDefaults` 單元測試：帳戶和行動支付都會成對寫入；交易沒有行動支付時，商家的行動支付會被清空；兩者都沒變時不更新。
  - 商家 handler 測試：建立、更新可以設定行動支付，`null` 代表清空；引用別人的行動支付回 400。
  - 共同支出 handler 和 usecase 測試：`country_override` 會寫到個人交易；沒有入帳帳戶時被忽略；agent 呼叫時清空；格式錯誤回 400。
  - repository 整合測試要確認連的是 5435（見 memory：testing 預設 5432 會靜默 skip）。
- **shared**：`resolveWalletDefault` 用表格測試涵蓋：touched；商家沒設帳戶；商家帳戶相符；商家帳戶不符而退回帳戶預設；商家行動支付是 null 而退回帳戶預設；商家和帳戶都沒有。`buildInvoiceSharedExpenseInput` 補 `country_override` 的測試。
- **Web 和 App**：typecheck（App 用 `expo export` 驗證，見 memory：tsc baseline 本來就有錯）。在 dev API（8090）實測：選商家會帶入卡和行動支付；換帳戶會切換行動支付；快速新增商家後馬上帶入；共同記帳新增後，個人交易有國家和行動支付。

## Out of Scope

- 編輯共同支出時修改個人交易的國家或行動支付，請到個人交易頁改。
- 區分「未設定」和「明確不用行動支付」的三態。
- 學習國家。
- 後端在寫入時自動補商家或帳戶的預設行動支付，帶入只在前端做。
- MCP 新增 `update_merchant`。
- 商家預設帳戶覆蓋已選帳戶的行為，維持只填空的欄位。

## Further Notes

- 學習是成對寫入，所以偶爾換一次付款方式，商家預設就會跟著被改掉；帳戶目前也是這樣，使用者接受（Q9c）。
- 行動支付清單 11-16 才上線，現有交易大多沒有 `wallet_id`，所以回填的筆數應該不多。
