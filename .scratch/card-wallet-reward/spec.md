---
title: 刷卡建議的實際總回饋：支付回饋方案、點數種類、收款支付、指定條件「且」
labels: [ready-for-agent]
status: open
created: 2026-12-25
---

# 刷卡建議的實際總回饋

> 詞彙依循 `CONTEXT.md` 回饋方案一節：新詞「支付回饋方案」「點數種類」「收款支付」，以及修改後的「回饋方案」（歸屬）、「指定條件」（或／且）、「付款組合」。本 spec 由 2026-12-25 的 grilling（Q1–Q25）整理而成。

## Problem Statement

「刷哪張？」對同一張卡的方案本來就會疊加，但算出來的仍不是實際拿到的總回饋：

1. **行動支付自己給的回饋沒地方記**。方案只能掛帳戶，所以「卡的回饋＋支付點數」只算到卡的部分。
2. **點數一律 1 點 = 1 元**。各家點數的價值不同，排名會偏向點數不值錢的卡。
3. **「指定支付且指定通路」寫不出來**。指定商家和指定行動支付只能是「或」，這類條款只能少算或拆開。
4. **會列出不可能的組合**，例如在不收某支付的商家把那個支付排很前面。補上支付回饋以後，這種誤導會更嚴重。

## Solution

1. **支付回饋方案**：方案的歸屬可以選「行動支付」，可選填「限定綁定卡」；刷卡建議把卡的方案和該支付的方案疊加。
2. **點數種類**：設定每種點數 1 點值多少，方案選它是哪種點數；刷卡建議改用折合金額排名。
3. **指定條件「且」**：方案可以選「指定支付且指定商家／群組都要符合」。
4. **收款支付**：商家或通路群組可以設定收哪些行動支付；刷卡建議不列出不收的組合。

## User Stories

1. 我在「回饋方案」新增一條方案，歸屬選「行動支付 → 全盈+PAY」，限定綁定卡選某張卡，回饋 1%、單位點、點數種類選「全盈+PAY 點數」。之後用那張卡綁全盈+PAY 付款，刷哪張那一列會多出這條方案。
2. 同一個支付回饋方案，用別張卡綁同一個支付付款時不會算進去。
3. 我在設定建立點數種類「OPENPOINT，1 點 = 1 元」「某點數，1 點 = 0.5 元」，把現有方案的點數種類補上。刷哪張的排名改用折合金額，明細顯示「40 點（≈ NT$20）」。
4. 我把「某卡 指定支付指定通路 +3%」改成「指定條件全部符合」：用指定支付在非指定通路消費不再算這條。
5. 我在通路群組「全聯」設定收款支付只有全支付、PX Pay（或實際收的那幾個），所有全聯分店都套用；在全聯查刷哪張時，不收的行動支付組合不會出現。
6. 某個商家自己另外設了收款支付，就以商家的為準，不看群組。
7. 行動支付列表顯示每條支付回饋方案的本期進度與剩餘可刷；封頂後，刷哪張不再計入。
8. 我叫 agent「把 LINE Points 設成 1 點 1 元，並建 X 支付的 2027 回饋」，agent 透過 MCP 建點數種類和支付回饋方案。agent 不能改收款支付。

## Implementation Decisions

### 資料模型（migration）

- `reward_plans` 加欄位：
  - `owner_type varchar(10) not null default 'account'`（`'account'|'wallet'`）。
  - `designation_mode varchar(5) not null default 'any'`（`'any'|'all'`）。
  - `point_type_id uuid null`（FK `reward_point_types`，`ON DELETE RESTRICT`）。
- `reward_plan_owner_wallets(plan_id, wallet_id)`：支付回饋方案的歸屬行動支付（≥ 1）。
- `reward_plan_bound_accounts(plan_id, account_id)`：限定綁定卡（可為空＝不限）。
- `reward_point_types`：`id, user_id, name varchar(50), value decimal(12,6) > 0, currency varchar(3), created_at, updated_at`；`(user_id, name)` 唯一。
- `merchant_accepted_wallets(merchant_id, wallet_id)`、`merchant_group_accepted_wallets(group_id, wallet_id)`。是否「有設定」以有沒有列判斷，另存 `merchants.accepted_wallets_set bool` 與 `merchant_groups.accepted_wallets_set bool`。這樣「設定了但一個支付都不收」（只收實體卡）和「沒設定」才分得開。
- 行動支付被刪除時：從上述關聯表移除；若某支付回饋方案因此沒有歸屬支付，刪除該行動支付回 409 並列出方案（沿用通路群組被使用時的 409 做法）。

### Domain

- **歸屬驗證**：`owner_type='account'` → `account_ids` ≥ 1、`owner_wallet_ids` 與 `bound_account_ids` 必須為空；`owner_type='wallet'` → `owner_wallet_ids` ≥ 1、`account_ids` 為空、`benefit_id` 必須為空（權益是卡的概念）；`wallet_ids`／`excluded_wallet_ids`（指定／排除行動支付）在支付回饋方案上不得設定。`bound_account_ids` 必須是使用者自己的帳戶。
- **條件比對**（`reward_conditions.go`）：
  - `designates`：`designation_mode='all'` 且商家側（個別＋群組）與支付側都有設定時，兩側都要命中；其餘情況維持現行「或」。
  - 支付回饋方案的「交易是否屬於方案」：`tx.wallet_id ∈ owner_wallet_ids`，且 `bound_account_ids` 為空或 `tx.account_id ∈ bound_account_ids`；其餘條件（商家、群組、國家、日期、單筆最低）照舊。
- **同一張卡**：`CardGroup` 只看 `owner_type='account'` 的方案，支付回饋方案不參與合併。
- **點數折合**：`PointValue(plan, pointTypes) (value float64, currency string)`：有 `point_type_id` 時用點數種類的值與幣別，否則 `1` 與方案幣別。
- **收款支付**：`AcceptedWallets(merchant, groups) (ids []uuid.UUID, known bool)`：商家 `accepted_wallets_set` 為真 → 商家的；否則所屬群組中 `accepted_wallets_set` 為真者的聯集（至少一個群組有設定才 `known`）；都沒有 → `known=false`。
- **刷卡建議**（`reward_recommendation.go`）：
  - 輸入加：支付回饋方案（`RecommendationPlanInput` 加上點數換算後的 `ValueRate`：1 單位方案幣別的回饋值多少查詢幣別）、`AcceptedWallets`／`AcceptedKnown`。
  - 組合候選：現有「有有效卡方案的帳戶」，**加上**出現在有效支付回饋方案 `bound_account_ids` 裡的帳戶（例如綁銀行帳戶的支付），以同樣規則組成同一張卡。
  - 每個「同一張卡 × 行動支付」組合：卡方案照舊；加上 `owner_wallet_ids` 含此支付、且 `bound_account_ids` 為空或與該卡帳戶有交集的支付回饋方案，一律疊加。「無」組合不含支付回饋方案。權益卡每個權益都疊加相同的支付回饋方案。
  - `AcceptedKnown` 且支付不在名單時，該組合直接不產生（不進 `回饋為 0`）。「無」一律產生。
  - 排名分數改用折合金額：`Σ reward × ValueRate`（有金額）；沒金額時 `Σ rate × 點數每點價值換成查詢幣別`。`ComboPlan` 加 `Source ('card'|'wallet')`、`PointTypeID`、`RewardValue`（查詢幣別，沒金額時 nil）。`RewardAmount`／`RewardRate` 改為折合後的值。
  - 「等同行動支付」收合：比較時納入支付回饋方案，所以有支付回饋的組合不會被收進「無」。
- **進度**：支付回饋方案的計入消費用上述歸屬判斷，在 `RewardProgressService` 和卡方案一起算（同一套期間、上限、手動標記）。總回饋率（`reward-summary`）與帳戶回饋進度只取 `owner_type='account'`。
- **手動標記**：`SetMark` 的「交易是否在方案上」檢查，支付回饋方案改看 wallet／bound accounts。

### Usecase／API

- 方案 `POST/PUT /reward-plans` 與回應加：`owner_type`、`owner_wallet_ids`、`bound_account_ids`、`designation_mode`、`point_type_id`。未帶時預設 `account`／`any`／null，舊用戶端不受影響。
- `GET /reward-progress` 回應的每條方案帶 `owner_type`；新增 `GET /wallets/:id/reward-progress?offset=N`（該支付的支付回饋方案進度，`offset` 同帳戶進度，0＝本期）。帳戶進度和總回饋率不含支付回饋方案。
- 點數種類：`GET/POST /reward-point-types`、`PUT/DELETE /reward-point-types/:id`。被方案使用時 DELETE 回 409 `{ plan_ids }`。
- 收款支付：`PUT /merchants/:id`、`PUT /merchant-groups/:id` 的 body 加 `accepted_wallet_ids: uuid[] | null`（null＝沒設定，`[]`＝只收實體卡）；回應帶同欄位。**agent 呼叫時帶這個欄位回 403**（Q11：只在 Web、App 設定）。
- `GET /reward-recommendations` 回應：每條 plan 加 `source`、`point_type: { id, name, value, currency } | null`、`reward_value`；combo 的 `reward_amount`／`reward_rate` 為折合值；新增 `hidden_wallet_count`（因收款支付被隱藏的**行動支付數**，同一個支付在多張卡都被隱藏也只算一次；給畫面一行「已隱藏 N 個商家不收的支付」）。
- 所有新 ID 都檢查擁有者。路徑上的 ID 非本人回 404；body 裡的 ID（行動支付、綁定帳戶、點數種類）非本人回 400「找不到…」，沿用既有的 `wallet_ids` 檢查。
- （03 實作補充）
  - 計算期間是帳單週期的支付回饋方案必須設定限定綁定卡，而且綁定卡的結帳日要相同。
  - `POST /merchant-groups` 也接受 `accepted_wallet_ids`。
  - 409 沿用既有格式 `{ plan_ids, transaction_count }`。
  - 商家的 `accepted_wallet_ids` 只回商家自己的設定；null 代表沿用群組設定。

### Agent／MCP

- `AgentScopePolicy`：`reward:read` 開放 `GET /reward-point-types`、`GET /wallets/:id/reward-progress`；`reward:write` 開放點數種類 `POST/PUT`（不含 DELETE）。方案新欄位走既有的方案 POST/PUT。更新 default-deny 測試。
- MCP：
  - `create_reward_plan`／`update_reward_plan` 支援 `owner_type`、`owner_wallet_ids`、`bound_account_ids`、`designation_mode`、`point_type_id`。
  - `list_reward_plans` 顯示歸屬、綁定卡、且／或、點數種類。
  - 新增 `list_point_types`、`create_point_type`、`update_point_type`。
  - `get_reward_recommendations` 的明細標示「支付回饋」與「≈ 折合金額」，並註明隱藏了幾個組合。
  - `update_merchant_group` 不提供收款支付。
- OpenClaw toolFilter 加新的唯讀工具（list_point_types）；建立／修改類照舊不給。

### `@zenbill/shared`

型別（方案新欄位、點數種類、收款支付、建議回應新欄位）、hooks（點數種類 CRUD、行動支付進度）、格式化 helper（「≈ NT$20」「支付回饋」標籤、「指定條件全部符合」、「已隱藏 N 個商家不收的支付」、歸屬摘要「全盈+PAY・限 X 卡」）。invalidation：點數種類、收款支付、方案改動都要讓刷卡建議重算。

### 前端（Web 和 App）

- 方案表單：「歸屬」切換（信用卡帳戶／行動支付）；行動支付模式下顯示歸屬支付多選、限定綁定卡多選，隱藏「所屬權益」「指定／排除行動支付」；「指定條件」在商家和支付都有設定時顯示「任一符合／全部符合」；單位是點時顯示「點數種類」下拉。
- 方案列表：同一列表，支付回饋方案加「支付回饋」標籤與歸屬支付名稱。
- 設定新增「點數種類」頁：列表、建立、編輯名稱／每點價值／幣別、刪除（被使用時顯示方案清單）。
- 商家表單與通路群組表單：「收款支付」區塊：「不限（未設定）」或勾選收哪些行動支付（可以都不勾＝只收實體卡）。商家表單提示目前是否沿用群組設定。
- 行動支付列表（或其詳細頁）：顯示該支付的支付回饋方案進度。
- 刷哪張？：明細每條方案顯示點數與「≈ 折合」，支付回饋方案加標籤；底部一行「已隱藏 N 個商家不收的支付」。

## Testing Decisions

只測外部行為。

- **domain**（表格測試）：
  - 歸屬驗證（各種非法組合）。
  - `designation_mode` all／any × 只設一側／兩側都設。
  - 支付回饋方案歸屬判斷（有／無限定綁定卡）。
  - `CardGroup` 不受支付回饋方案影響。
  - `AcceptedWallets` 的商家優先、群組聯集、設了但為空、都沒設定。
  - 刷卡建議：
    - 卡＋支付疊加。
    - 綁別張卡不疊加。
    - 「無」不含支付回饋。
    - 權益卡每個權益都疊加。
    - 收款支付隱藏。
    - 點數折合改變排名。
    - 等同收合不吞掉有支付回饋的組合。
    - 只綁銀行帳戶的支付回饋產生組合。
    - 支付回饋方案封頂。
- **usecase**：支付回饋方案的計入消費與手動標記；帳戶進度與總回饋率不含支付回饋；點數種類換匯。
- **handler**：擁有者檢查（別人的支付、帳戶、點數種類 → 404）；點數種類被使用 → 409；行動支付被唯一歸屬方案使用 → 409；agent 帶 `accepted_wallet_ids` → 403；agent 不能 DELETE 點數種類；scope policy 測試。
- **repository**：新關聯表與 `accepted_wallets_set` 的讀寫（記得 export `ZENBILL_DB_PASSWORD`，否則會靜默 skip）。
- 品質檢查：`go build ./...`、`go test ./...`、`gofmt`＋容器內 `go vet`（不跑全量 golangci-lint）；shared `npm test`；app 用 `expo export` 驗證；MCP `npm test`／build。

## Out of Scope

- 國外交易服務費、淨回饋排名（Q4）。
- 商家別名：打字查詢對不到商家時仍只算不限商家的方案（Q23）。
- 商家或通路自己的優惠：會員點數、店家活動（Q1 的 b）。
- 總回饋率與帳戶回饋進度套用點數種類（仍以 1 點 1 元計）；支付回饋方案進總回饋率。
- agent 設定收款支付（Q11）。

## Further Notes

- 版號：`feat:`，1.4.x → 1.5.0，不標 `!`（舊版 App 忽略新欄位）。
- 部署照舊：四個 repo 分開，push master 會自動部署並發布 APK；hook 打包主目錄的 working tree；push 前先 `df`。
- 上線後資料（issue 07，每項列清單經使用者確認才寫入）：點數種類與價值、現有點數方案對應點數種類（Q15）；逐張卡研究與行動支付有關的 2027 條款，分類成卡的方案或支付回饋方案，順序同 card-benefit-switch issue 09（Q21）；常用商家／群組的收款支付。
- Commit 標題會進 public 的 GitHub Release，用一般描述，不寫真實金額、卡號。
