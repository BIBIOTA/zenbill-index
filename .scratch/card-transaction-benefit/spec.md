---
title: 交易指定權益、當月權益、商家預設權益
labels: [ready-for-agent]
status: released
created: 2026-12-03
---

# 交易指定權益與商家預設權益

> 詞彙依循 `CONTEXT.md` 回饋方案一節：新增「指定權益」「當月權益」「商家預設權益」，沿用「權益組」「權益」「判定方式」「切換紀錄」「回饋方案」。本 spec 由 2026-12-02 的 grilling（Q1–Q20）整理而成，是 `.scratch/card-benefit-switch/spec.md` Out of Scope 裡「單筆交易指定權益」的落地。

## Problem Statement

權益切換上線後（v1.0.79），交易屬於哪個權益只能靠切換紀錄的日期推算。實際上使用者常常在刷卡當下才切 CUBE 權益、或忘了在 ZenBill 記切換，結果回饋算錯；而且記帳時看不到、也改不了這筆交易算在哪個權益。商家表單也沒辦法記住「在這家店用 CUBE 都切樂饗購」。

## Solution

1. **指定權益**（依消費當天的卡：CUBE、Richart）：交易可以選填權益，覆蓋這一筆的判定，不動切換紀錄。
2. **當月權益**（依月底的卡：Unicard）：交易上的權益欄位就是整個月的權益，改它會寫切換紀錄，整月交易一起變。
3. **商家預設權益**：商家可依預設帳戶的權益組設一個預設權益，記帳和發票匯入時帶入，並和帳戶、行動支付一起自動學習。

## User Stories

1. 我新增商家「鼎泰豐」，預設帳戶選 CUBE，下面出現「預設權益」，選項是 CUBE 權益組的玩數位、樂饗購、趣旅行、集精選；我選樂饗購。
2. 我把鼎泰豐的預設帳戶改成玉山 Pi 卡（沒有權益組），預設權益欄位消失並清空。
3. 記帳選鼎泰豐，自動帶入 CUBE＋樂饗購。今天 ZenBill 的切換紀錄還是玩數位，但這筆照樂饗購算回饋。
4. 記帳選了 CUBE 但商家沒有預設權益，權益欄位留空，灰字顯示「依切換紀錄：玩數位」；我不動它，之後補記切換紀錄時這筆跟著變。
5. 記帳時把卡從 CUBE 換成 Richart，權益欄位清空，選項換成 Richart 的權益。
6. 我在鼎泰豐刷 CUBE 但沒選權益存檔，鼎泰豐的預設權益被清空（和行動支付一樣學習）。
7. 記帳選 Unicard，權益欄位帶入「當月權益：任意選」。我改成 UP 選，存檔前跳出「這會把 12 月整月的 Unicard 權益改成 UP 選，影響本月 14 筆交易」，確認後整月交易都算 UP 選，目前權益也變成 UP 選。
8. 我編輯一筆 10 月的 Unicard 交易，把權益改成簡單選；10 月整月改算簡單選，11、12 月不受影響。
9. 交易詳細頁顯示「權益：樂饗購（手動指定）」「玩數位（依切換紀錄）」或「任意選（當月權益）」。
10. 發票同步對到鼎泰豐，自動建立的交易帶入 CUBE＋樂饗購。
11. 我想刪 CUBE 的「集精選」權益，但有 3 筆交易指定了它，系統擋下並告訴我筆數；商家的預設權益則直接被清空。
12. 我把 Richart 權益組的 flygo 帳戶移出，存檔前提示「將清除 5 筆交易的指定權益、2 個商家的預設權益」。
13. 水豚君透過 MCP 記帳時不會帶入商家預設權益，但查交易時看得到這筆算在哪個權益。

## Implementation Decisions

### 資料模型（migration `2026120x_add_transaction_benefit.sql`）

- `transactions.benefit_id uuid NULL REFERENCES reward_benefits(id)`（不設 `ON DELETE`，刪除由 usecase 檢查後擋下）＋ index。
- `merchants.default_benefit_id uuid NULL REFERENCES reward_benefits(id) ON DELETE SET NULL`。
- 既有資料全部 NULL，不需回填。

### Domain

- **判定（擴充 `ResolveBenefit` 或新增 `ResolveTransactionBenefit`）**：輸入多一個 `override *uuid.UUID`。
  - 權益組為 `transaction_date` 且 `override` 屬於該組 → 回傳 `override`，來源 `manual`。
  - 否則照原本日期判定，來源 `switch`（依消費當天）或 `month`（依月底）；判定不出來 → nil。
  - 依月底的組一律忽略 `override`（正常情況不會有，見驗證）。
- **驗證（純函式）**：
  - 交易 `benefit_id` 非 nil 時：交易帳戶必須在某個權益組裡、該組判定方式是 `transaction_date`、`benefit_id` 屬於該組；否則 `ErrInvalidBenefit`（handler → 400）。
  - 商家 `default_benefit_id` 非 nil 時：必須有 `default_account_id`，且同樣的三個條件；否則 400。
- **當月權益變更（純函式 `PlanMonthBenefitChange(set, switches, month, benefitID, today)`）** 回傳要 upsert 的切換紀錄：
  - `month` 是本月（未過完）：一筆 `effective_on = today`。
  - `month` 早於本月：一筆 `effective_on = 該月最後一天`；另外，若變更前該月判定的權益 `old` 非 nil 且 `old != benefitID`，再加一筆 `effective_on = 下個月 1 日, benefit = old`（下個月 1 日已有紀錄時不加）。這樣只改這一個月。
  - `month` 晚於本月 → `ErrFutureMonth`（400）。
  - 新權益與該月原本判定相同 → 不產生任何紀錄（no-op）。
  - 同一天已有紀錄 → 以 upsert 取代（沿用「同組同天一筆」的唯一限制）。
  - 記錄者是使用者本人（`created_by_actor='user'`）。

### Usecase／API

- **交易**：`POST /transactions`、`PUT /transactions/:id` 接受選填 `benefit_id`（PUT：有給就取代，`null` 清除，沒給不動）。
  - 依驗證規則檢查，不合回 400。
  - PUT 換了帳戶、沒給 `benefit_id`，而原本的指定權益已不屬於新帳戶的組 → 自動清空。
  - 後端**不**自動帶入商家預設權益（只有前端表單和發票匯入會帶入）。
- **交易詳細** `GET /transactions/:id` 回應加 `benefit: { id, name, benefit_set_id, source: "manual"|"switch"|"month" } | null`（列表不加）。用同一套判定函式計算。
- **商家**：`POST/PUT /merchants` 接受 `default_benefit_id`（PUT 語意同上）；回應加 `default_benefit_id`。PUT 改了預設帳戶、沒給 `default_benefit_id` 且原值已不合法 → 自動清空。
- **自動學習**（`learnMerchantDefaults`）：帳戶、行動支付、指定權益三者一組。交易帳戶屬於 `transaction_date` 組時，`DefaultBenefitID = tx.BenefitID`（nil 也學）；其他情況 `DefaultBenefitID = nil`。
- **發票匯入**（`invoice_match_service.go`）：帶入商家預設帳戶時，若 `default_benefit_id` 仍合法，一併設 `benefit_id`。
- **當月權益**：
  - `GET /reward-benefit-sets/:id/month-benefit?month=YYYY-MM` → `{ month, benefit_id|null, transaction_count }`（`transaction_count` = 該月、帳戶在組內的支出筆數，給存檔前的確認文案用）。
  - `PUT /reward-benefit-sets/:id/month-benefit` body `{ month, benefit_id }`：組必須是 `month_end`（否則 400），在同一個 DB transaction 內 upsert `PlanMonthBenefitChange` 的結果；回傳同 GET。
  - 前端交易表單：依月底的卡先存交易，權益有變再呼叫這個 PUT（兩次呼叫；第二次失敗時提示「交易已存，當月權益未更新」並可重試）。
  - 交易 API 收到依月底組的 `benefit_id` → 400（只能走這個端點）。
- **回饋計算**：回饋進度、總回饋率在判定每筆交易屬於哪個權益時改用含 `override` 的判定（`reward_progress_service.go` 的 `resolveBenefit` 要拿到交易）。刷卡建議不變。
- **刪除權益**：有交易的 `benefit_id` 指向它 → 409 `{ transaction_count }`（和被方案使用的 409 合併回傳）；商家的預設權益由 FK `SET NULL` 清空。
- **權益組 PUT**：判定方式從 `transaction_date` 改成 `month_end`，或有帳戶被移出時，在同一個 DB transaction 內清空受影響的交易 `benefit_id`（改判定方式：組內全部；移出帳戶：該帳戶的交易）和商家 `default_benefit_id`。另提供預覽：`PUT` 支援 `?dry_run=true`，或回應帶 `cleared: { transactions, merchants }`；前端存檔前先用 dry run 拿筆數顯示提示。實作時擇一，以 shared hook 好用為準。
- 擁有者檢查：所有 ID 照舊，別人的回 404（路徑）或 400（body）。

### Agent／MCP

- `AgentScopePolicy` 不新增：`month-benefit` 的 GET 歸 `reward:read`，PUT **不開放**給 agent。交易 API 本來就開放給 `transaction:write`，`benefit_id` 欄位照驗證規則接受（MCP 工具不暴露）。更新 `TestRouter_Agent_DefaultDenyCoversRoutesTheHarnessNeverRegistered`。
- MCP：查交易的工具輸出加權益與來源（例如「權益：樂饗購（手動指定）」）；查／建商家的工具輸出加預設權益名稱。寫入工具不加參數。

### `@zenbill/shared`

- 型別：`Transaction.benefit_id`、`TransactionDetail.benefit`、`Merchant.default_benefit_id`、`MonthBenefit`。
- hooks：`useMonthBenefit(setId, month)`、`useSetMonthBenefit`；invalidation：當月權益、交易指定權益變動要讓回饋進度、總回饋率、權益組（目前權益、切換紀錄）重算。
- 純函式 helper（有單元測試）：
  - `benefitFieldFor(accountId, benefitSets)` → `{ mode: "none" | "override" | "month", set }`。
  - 記帳表單 reducer：選商家時帶入帳戶＋行動支付＋預設權益；換卡時清空權益；`month` 模式帶入當月權益。
  - 商家表單：換預設帳戶時清空不合法的預設權益。
  - 文案：「依切換紀錄：X」「X（手動指定）」「X（依切換紀錄）」「X（當月權益）」「這會把 M 月整月的 {卡} 權益改成 X，影響本月 N 筆交易」「將清除 N 筆交易的指定權益、M 個商家的預設權益」。

### 前端（Web 和 App）

- **商家表單**（Web `MerchantsPage`／`MerchantQuickCreate`，App `merchants/new.tsx`）：預設帳戶下方加「預設權益」下拉，只在 `mode == "override"` 時出現；選項 = 該組權益＋「不指定」。
- **記帳表單**（新增與編輯支出）：
  - `override`：選填「權益」下拉，留空時灰字「依切換紀錄：X」。
  - `month`：「當月權益」下拉，預設帶入當月權益；改了之後存檔前確認對話框（含受影響筆數），確認後存交易再寫當月權益。
  - `none`：不顯示。
- **交易詳細頁**：顯示權益與來源；交易列表不顯示。
- **權益組編輯**：改判定方式或移出帳戶時，存檔前顯示會清除的筆數。
- **刪除權益**被擋時顯示「有 N 筆交易指定了這個權益」。

## Testing Decisions

只測外部行為。

- **domain**（表格測試）：
  - 含 override 的判定：依消費當天有／無 override、override 不屬於該組、依月底忽略 override、來源標記。
  - 交易／商家驗證：無權益組、依月底組、別組的權益。
  - `PlanMonthBenefitChange`：本月 → today；過去月份補「換回」紀錄；下個月 1 日已有紀錄不補；原本為 nil 不補；no-op；未來月份錯誤；同天 upsert。另驗證套用後重算 `ResolveBenefit`：目標月份變了、前後月份不變。
- **usecase**：指定權益後回饋進度改算；當月權益變更後進度改算；學習三者一組（含依月底卡清空）；發票匯入帶入預設權益（合法／不合法）；刪除權益 409；權益組改判定方式／移出帳戶時清空。
- **handler**：400（不合法 benefit_id、依月底組走交易 API、未來月份）；404 擁有者；agent 不能 PUT `month-benefit`；scope policy 測試。
- **repository**（`APP_ENV=test`，port 5435，確認沒有 SKIP）：新欄位讀寫、FK `SET NULL`。
- **shared**：helper 與 reducer 單元測試。
- 品質檢查：`go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`（跑不動用 `go vet`）；shared `npm test`；Web build；App 用 `expo export`；MCP `npm test`/build。

## Out of Scope

- 刷卡建議參考商家預設權益（Q15：維持取最佳權益）。
- 交易列表顯示權益。
- MCP 寫入工具帶權益、agent 改當月權益。
- 商家對每個權益組各存一個預設權益（Q7 選了只存一個）。
- 共同記帳另外加欄位（共同記帳不存付款卡，走連結的個人交易）。

## Known Limitations

- 依月底的卡改**過去月份**的當月權益，而該月原本判定不出權益（之前沒有任何切換紀錄）時，切換紀錄記不了「沒有權益」，補不回換回紀錄，之後的月份到下一筆既有紀錄前都會一起變。使用者 2026-12-03 決定接受，確認框加提示「之前沒有切換紀錄，N 月起到下一筆切換紀錄前也會套用 X」（shared `monthBenefitSpillsOver`）。

- 依月底的卡改**本月**當月權益時只在 today 記一筆切換紀錄；若本月 today 之後已預先記了切換紀錄，月底仍以那筆為準（issue 01 回報，暫不處理）。

## API Contract

> issue 02 backend 實作結果（backend commits `b28f8e3`、`7d0e0f9`、`b34e6ad`）。所有回應沿用 `{ code, message, data }`；錯誤的 `message` 為使用者可讀的 zh-TW（權益驗證錯誤直接用 `BenefitValidationError.Message`）。擁有者檢查：路徑上別人的 ID → 404；body 裡別人的 ID → 400。

### 交易

- `POST /transactions` body 新增 `benefit_id?: uuid | null`
  - `null`、`""`、省略 ＝ 不指定。**`null` 在任何帳戶都接受**（含依月底組、沒有權益組的帳戶）。
  - 非 null 時必須是「交易帳戶所屬、判定方式 `transaction_date` 的權益組」的權益，否則 400：
    - 依月底組的權益 → `權益組「X」依月底判定，請改當月權益`
    - 別組（不是這個帳戶的組）的權益 → `權益不屬於交易帳戶的權益組`
    - 不存在／別人的權益 → `找不到這個權益`
    - 不是 UUID → `invalid benefit_id`
  - 後端**不**帶入商家預設權益。agent（`transaction:write`）同樣規則。
- `PUT /transactions/:id` body 新增 `benefit_id`：省略＝不變、`null`（或 `""`）＝清除、uuid＝取代（同上驗證，不合 400）。
  - 換了 `account_id`、而原本的指定權益（沒給 `benefit_id`，或給了和原值相同的值）已不屬於新帳戶的 `transaction_date` 組 → **自動清空**，不回 400。
- 回應：`domain.Transaction` 一律帶 `benefit_id: uuid | null`（不 omitempty；列表、建立、更新都有）。
- `GET /transactions/:id` 回應新增 `benefit`（一律有這個 key）：
  ```json
  "benefit": { "id": "uuid", "name": "樂饗購", "benefit_set_id": "uuid", "source": "manual" | "switch" | "month" } | null
  ```
  帳戶不在權益組，或判定不出來（沒有切換紀錄）→ `null`。列表**不**帶 `benefit`。日期以交易 `occurred_at` 的台灣日期判定。

### 商家

- `POST /merchants` body 新增 `default_benefit_id?: uuid | null`（`null`／`""`／省略＝未設定）。非 null 時需有 `default_account_id`，且是該帳戶所屬 `transaction_date` 組的權益，否則 400（`設定預設權益前要先選預設帳戶`／`權益不屬於預設帳戶的權益組`／`權益組「X」依月底判定，請改當月權益`／`找不到這個權益`／`invalid default_benefit_id`）。
- `PUT /merchants/:id`：`default_benefit_id` 省略＝不變、`null`／`""`＝清除、uuid＝取代（不合 400）。改了 `default_account_id`（含清成 null）而沒給 `default_benefit_id`、原值已不合法 → 自動清空。
- 回應（列表、建立、更新）一律帶 `default_benefit_id: uuid | null`。
- 自動學習：存交易時帳戶、行動支付、指定權益三者一組學成交易的值（交易沒指定權益 → 商家預設權益清空）。**例外**：共同記帳建立的個人交易沒有權益欄位，商家預設權益在同一帳戶時保留、換帳戶時清空。

### 發票匯入

- `POST /invoices/:id/match` 回應新增 `benefit_id: uuid | null`：有帶入預設帳戶（`account_id`）且商家預設權益對該帳戶仍合法時才有值。前端用 match 結果建交易時，把它當 `benefit_id` 送出。（後端沒有自動建立交易的發票路徑；「帶入」就是這個欄位。）

### 當月權益

- `GET /reward-benefit-sets/:id/month-benefit?month=YYYY-MM`
  ```json
  { "month": "2026-12", "benefit_id": "uuid" | null, "transaction_count": 14 }
  ```
  `transaction_count`＝該月（台灣時間）、帳戶在組內的 EXPENSE 筆數。`month` 缺少或格式錯 → 400 `invalid month, expected YYYY-MM`；組不是 `month_end` → 400 `權益組「X」不是依月底判定`；別人的組 → 404。未來月份 GET 可以（回目前判定）。
- `PUT /reward-benefit-sets/:id/month-benefit` body `{ "month": "YYYY-MM", "benefit_id": "uuid" }`
  - `benefit_id` 必填且不可為 null → 400；未來月份 → 400 `不能設定未來月份的當月權益`；組不是 `month_end` 或權益不屬於該組 → 400；別人的組 → 404。
  - 同一個 DB transaction 內寫入 `PlanMonthBenefitChange` 的結果（同一天已有紀錄就就地取代，紀錄者改為 user）；新權益與原本相同時不寫入。回應與 GET 同形狀（包在 `data`）。
- Agent：GET 歸 `reward:read`；PUT **不開放**（403 `not available to agent tokens`）。

### 權益組 PUT 的清除與預覽

- `PUT /reward-benefit-sets/:id?dry_run=true`：做完所有檢查（400／404／409 照常回），**不寫入**，回
  ```json
  { "code": 200, "message": "dry run", "data": { "cleared": { "transactions": 5, "merchants": 2 } } }
  ```
- `PUT /reward-benefit-sets/:id`（正式）：回應照舊是權益組物件，另加 `cleared: { transactions, merchants }`（實際清除的筆數）。GET／列表不帶 `cleared`。
- 清除範圍（與更新同一個 DB transaction）：
  - 判定方式 `transaction_date` → `month_end`：組內所有權益的交易指定權益、商家預設權益。
  - 移出帳戶：該帳戶上指向本組權益的交易指定權益、預設帳戶為該帳戶的商家預設權益。
  - 刪除的權益：商家預設權益（計入 `cleared.merchants`）；交易若還指定它則整個 PUT 409（見下）。
  - `month_end` → `transaction_date` 不清任何東西。

### 409（刪除權益）

- 權益組 PUT 刪掉仍被交易指定的權益 → 409，與「被方案使用」合併成同一個 body：
  ```json
  { "code": 409, "message": "有 3 筆交易指定了要刪除的權益", "data": { "plan_ids": ["uuid"], "transaction_count": 3 } }
  ```
  message：只有方案 `要刪除的權益還有方案使用`；只有交易 `有 N 筆交易指定了要刪除的權益`；兩者 `要刪除的權益還有方案使用，且有 N 筆交易指定了它`。
- 所有回饋相關的 409（`reward-plans`、`merchant-groups`、切換紀錄同日重複等）的 `data` 現在都帶 `transaction_count`（非刪權益情境為 0）。

### 回饋計算

- 回饋進度、總回饋率（`/reward-progress`、`/reward-plans/:id/progress`、`/accounts/:id/reward-progress`、`/accounts/:id/reward-summary`）判定交易權益時用交易的指定權益（`transaction_date` 組）；`benefit_active_today` 與刷卡建議不變。

### 與 spec 的差異／補充

- 交易 PUT 換帳戶時，「重送和原值相同的 `benefit_id`」也視為沒給，不合法時自動清空（不回 400）。
- 共同記帳個人交易的商家學習例外（見「商家」）。
- 發票匯入帶入是透過 match 回應的 `benefit_id`，前端需讀取。
