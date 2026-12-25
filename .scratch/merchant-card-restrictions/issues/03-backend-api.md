# 03 — Backend：API

**What to build:**
- 商家和群組的 POST／PUT／GET 加上 `card_exclusions`：
  - 語意：省略、`null`、物件，照 spec。
  - 驗證失敗回 400。
  - agent 帶這個欄位，不論值是什麼都回 403。做法比照 `accepted_wallets_input.go`。
- 帳戶加 `card_network`。
- 行動支付加 `kind`。
- 刷卡建議回應加 `hidden_card_count`。
- 更新 swagger 註解。

**Blocked by:** 01（`hidden_card_count` 要等 02）

- [x] handler 與 input 型別
- [x] HTTP 測試：null、省略、空物件、400、agent 403
- [x] `go build ./...`；用 gofmt 和容器內的 go vet 檢查，**不要跑 golangci-lint**

**Status:** done（backend effa0f4；`hidden_card_count` 由 02 的 ed4c51e 處理。`go build ./...` 過；容器內 go vet＋domain／usecase／delivery／cmd 測試全過；repository 整合測試 137 PASS／0 SKIP（export ZENBILL_DB_PASSWORD）；dev API 用臨時帳號實測 POST／PUT／GET、省略／null／{}、400，測完已刪除資料與帳號）

### 給 Web／App／MCP 的接手說明

**商家 `/merchants`、通路群組 `/merchant-groups`**
- POST／PUT 的 `card_exclusions`：省略＝不變（POST＝未設定）；`null`＝未設定（商家沿用群組）；物件＝整組取代，`{}` 或三個陣列都空＝設了但全部都收。
- 物件形狀和 shared `CardExclusions` 一致：`{ bank_ids: string[], card_networks: CardNetwork[], wallets: [{ wallet_id, bank_ids, card_networks }] }`。三個欄位都可省略（視為空陣列）。
- 400：`wallet_id` 不是自己的支付（「找不到行動支付 <id>」）、`bank_id` 不存在（「找不到銀行 <id>」）、卡別不在列舉（大小寫要完全符合，`VISA` 也是 400）、`wallets[]` 少了 `wallet_id`、值不是物件或 null。
- 403：agent 帶 `card_exclusions`（不論值），訊息「不收的卡只能在 Web 或 App 設定」。
- 回應（GET 列表、GET 單筆群組、POST、PUT）一律帶 `card_exclusions` 鍵：未設定是 `null`；有設定時三個陣列都不會是 null。重複的列會合併；`wallets` 依支付分組，同一個 `wallet_id` 只出現一次（輸入時重複出現會合併，不會 400）；`bank_ids`／`card_networks` 都空的 wallet 項目會被丟掉，讀回時不會出現。
- 群組 usecase：`MerchantGroupService.Update(ctx, userID, id, input, accepted, exclusions *CardExclusionsChange)`；`Create` 依 input 的 `CardExclusionsSet`／`CardExclusions` 檢查後存入。檢查器是 `usecase.CardExclusionsChecker`（`NewCardExclusionsChecker(walletRepo, bankRepo)`），商家 handler 用 `WithCardExclusions(repo, checker)`。

**帳戶 `/accounts`**
- POST：`card_network` 選填，`null`、`""` 或省略＝不知道。PUT：省略＝不變，`null` 或 `""`＝清除。值只能是 `visa|mastercard|jcb|amex|unionpay`，否則 400。回應的 `card_network` 是字串或 null。

**行動支付 `/wallets`**
- POST：`kind` 選填，省略或 null＝`scan`。PUT：`name` 仍必填；`kind` 省略或 null＝不變。值只能是 `scan|contactless`，空字串也是 400。
- GET／POST／PUT 的回應都帶 `kind`（一律有值）。
- Repository：`WalletRepository.Rename` 改成 `Update(ctx, userID, id, name, kind *WalletKind)`。

**和 shared 型別的差異：** 沒有，形狀和語意一致。shared 寫「`wallet_id` 只能出現一次」，backend 收到重複時是合併，不回 400；前端照 shared 送單一項目就沒有問題。
