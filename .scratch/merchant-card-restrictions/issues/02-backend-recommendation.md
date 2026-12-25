# 02 — Backend：刷卡建議隱藏不收的卡

**What to build:**
- 在 `reward_recommendation.go` 的組合產生階段：
  - 收款支付之後再套用 `CardExclusionSet.Blocks`。
  - 被擋的組合不排名，也不列在回饋為 0。
  - `EquivalentWalletIDs` 不併入被擋的感應支付。
- 新增 `HiddenCardCount`，計算規則照 spec，避免和 `HiddenWalletCount` 重複計算。
- usecase 載入帳戶的 `BankID`、`CardNetwork` 和支付的 `Kind`。

**Blocked by:** 01

- [x] domain 推薦測試：整卡隱藏、部分隱藏、等同、和收款支付同時作用
- [x] usecase 測試（在 `zenbill_api_dev` 容器內跑）

**Status:** done（backend ed4c51e；domain 全部 PASS（新增 7 個不收的卡推薦測試）、容器內 go vet ./internal/... 與 usecase／delivery／domain 測試全過，含新的 usecase 與 HTTP 回應測試）

### 給 App／Web／MCP 的說明

- `GET` 刷卡建議回應新增 `hidden_card_count: number`（一定有，預設 0）：整張卡（同一張卡）在這家所有組合（實體卡＋各支付）都不能用、而且至少一個是被「不收的卡」擋的，算 1。文案「已隱藏 N 張商家不收的卡」。
- `hidden_wallet_count` 意義擴大：除了收款支付不收的支付，也包含「支付收、但這張卡不能用」的支付（卡還有其他組合列著時）。仍按 distinct wallet 計。整張被隱藏的卡，它的支付不會再算進這裡。
- 被擋的組合不會出現在 `combos`（不排名、也不列在回饋為 0），被擋的感應支付也不會出現在實體卡的 `equivalent_wallet_ids`。
- 同一張卡有多個帳戶（例如台幣／日幣）時，組合的 `account_ids` 只留商家收的帳戶；全部被擋才隱藏該組合。
- 實作決定（spec 沒寫）：實體卡被擋、但掃碼支付仍可用時，卡照常列（只有掃碼組合），實體卡那個組合不計入任何 hidden 數字。
