# 01 — Backend：資料模型、migration、domain 判斷

**What to build:**
- 在 `migrations/` 新增 migration：
  - `accounts.card_network`。
  - `wallets.kind`，並把現有的 Apple Pay、Google Pay、Samsung Pay、Garmin Pay 回填成 `contactless`。
  - `merchants.card_exclusions_set`、`merchant_groups.card_exclusions_set`。
  - `merchant_card_exclusions`、`merchant_group_card_exclusions`，含 CHECK、唯一約束、CASCADE。
- Domain：
  - `CardNetwork`、`WalletKind` 型別和驗證。
  - `DefaultWalletNames` 建預設支付時帶上 kind。
  - `CardExclusionSet`、`CardExclusions(merchant, groups)`、`Blocks(account, wallet)`，規則照 spec「Domain」一節。
- Repository：商家和群組讀取時一併 preload exclusions；寫入時在同一個 DB transaction 內整組替換。

**Blocked by:** —

- [x] migration（dev 要手動 migrate）— dev 已套用
- [x] domain 型別與 `CardExclusions`／`Blocks`，附單元測試
- [x] repository 讀寫，附整合測試（export `ZENBILL_DB_PASSWORD`）

**Status:** done（backend 431e715；domain 單元測試、repository 整合測試 137 PASS／0 SKIP（export ZENBILL_DB_PASSWORD）、容器內 usecase／http／cmd 測試與 go vet 全過；dev DB 已 migrate，36 個支付回填成 contactless）

### 給 02／03 的接手說明

**Domain（`internal/domain/card_exclusions.go`、`wallet.go`、`account.go`）**
- `type CardNetwork string`：`CardNetworkVisa|Mastercard|JCB|Amex|UnionPay`（值 `visa|mastercard|jcb|amex|unionpay`）；`CardNetworks()`、`(CardNetwork).Valid()`、`ParseCardNetwork(s) (CardNetwork, error)`（錯誤 `ErrInvalidCardNetwork`）。
- `Account.CardNetwork *CardNetwork`（json `card_network`，nil = 不知道）。
- `type WalletKind string`：`WalletKindScan`（預設）、`WalletKindContactless`；`Valid()`、`ParseWalletKind(s)`（錯誤是 `*WalletValidationError`，`errors.Is(err, ErrInvalidWallet)`）。`Wallet.Kind WalletKind`（json `-`，/wallets DTO 要自己加）。
- `DefaultWallets() []DefaultWallet{Name, Kind}`、`DefaultWalletNames()`（不變）、`ContactlessPresetNames()`。
- `CardExclusion{WalletID, BankID *uuid.UUID; CardNetwork *CardNetwork}`：`WalletID == nil` 是商家層。`(CardExclusion).Validate()`（`ErrInvalidCardExclusion`／`ErrInvalidCardNetwork`）、`NormalizeCardExclusions(rows) ([]CardExclusion, error)`（驗證＋去重，成功時不回 nil）。**不檢查 wallet／bank 是否屬於使用者或存在**，03 要在 usecase 檢查。
- `Merchant.CardExclusionsSet bool`＋`Merchant.CardExclusions []CardExclusion`；`MerchantGroup` 同名欄位。未設定時 `CardExclusions` 是 nil，設了但全部都收是空 slice。
- `CardExclusions(merchant *Merchant, groups []MerchantGroup) CardExclusionSet`；`(CardExclusionSet).Blocks(account *Account, wallet *Wallet) bool`（`wallet == nil` = 實體卡；Kind 空字串視為 scan）；`(CardExclusionSet).IsEmpty()`。
- 02：在 `reward_recommendation_service.go` 呼叫 `domain.AcceptedWallets` 的旁邊用 `domain.CardExclusions(merchant, groups)` 算出 set，傳進 `RecommendationQuery`；`s.wallets.ListByUser` 讀回的 `Wallet` 已帶 `Kind`，`accounts` 已帶 `CardNetwork`／`BankID`。

**Repository**
- 商家：`MerchantRepository` 的 `FindByID`／`FindByUserID`／`FindByName` 會一起載入 `CardExclusions`（只載 `CardExclusionsSet` 為 true 的）。寫入用新介面 `domain.MerchantCardExclusionsRepository.SetCardExclusions(ctx, userID, merchantID uuid.UUID, set bool, exclusions []domain.CardExclusion) error`，建構子 `repository.NewMerchantCardExclusionsRepository(db)`；同一個 DB transaction 內更新 `card_exclusions_set`、刪光舊列、寫新列；`set=false` 一律清空；別人的商家回 `ErrMerchantNotFound`。用法比照 `SetAcceptedWallets`（merchant handler 的 `storeAcceptedWallets`）。`MerchantRepository.Update`（Save）會照讀進來的值寫 `card_exclusions_set`，不動列。
- 群組：`MerchantGroupRepository.Create`／`Update` 依 `CardExclusionsSet`＋`CardExclusions` 在同一個 DB transaction 內整組替換；`ListByUser`／`FindByID` 會載入。`MerchantGroupService.Update` 目前**沿用已存的不收的卡**（忽略 input 的欄位），03 要加一個 `*CardExclusionsChange` 參數（比照 `AcceptedWalletsChange`）。
- 支付：`WalletRepository.Create` 會寫 `Kind`（空字串存成 scan）；`Rename` 不動 kind。**改 kind 的 repository 方法還沒做**，留給 03。
- `repository.AddWalletKindColumn(ctx, db)`（cmd/migrate 在 AutoMigrate 前跑，只在欄位不存在時加欄位＋回填一次）、`repository.CardExclusionIndexesSQL`（AutoMigrate 後跑的 COALESCE 唯一索引）。測試要自己建 schema 的話，AutoMigrate 後記得 exec `CardExclusionIndexesSQL`，有用到群組 Update 的測試要 migrate `MerchantCardExclusion`、`MerchantGroupCardExclusion`。
- Migration：`backend/migrations/20261225_add_merchant_card_exclusions.sql`（等價 DDL，有測試比對 cmd/migrate 的結果）。
