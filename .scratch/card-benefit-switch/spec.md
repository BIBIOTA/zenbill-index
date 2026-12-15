---
title: 權益切換、通路群組、假日條件、agent 建方案（刷卡建議涵蓋常用卡・第一階段）
labels: [ready-for-agent]
status: open
created: 2026-11-30
---

# 權益切換與通路群組

> 詞彙依循 `CONTEXT.md` 回饋方案一節：「權益組」「權益」「判定方式」「切換紀錄」「通路群組」「日期條件」，以及既有的「回饋方案」「同一張卡」「刷卡建議」「付款組合」「計入消費」。本 spec 由 2026-11-30 的 grilling（Q1–Q22）整理而成；各卡條款研究見 `.scratch/card-recommendation/taiwan-cards-research.md`。

## Problem Statement

使用者消費最多的卡（玉山 Unicard、國泰 CUBE、台新 Richart＝gogo／flygo）都是「可切換權益」的卡：回饋取決於當天（或月底）選的權益。現有回饋方案只有固定起訖日，表達不了，所以這幾張卡在「刷哪張？」裡不是不見就是不準。另外，台灣卡的加碼常是「指定一百多個通路」，好幾張卡共用同一批通路，逐條方案勾商家的維護成本太高；台新假日刷要判斷國定假日；要建幾十條方案，agent 卻不能建方案，只能直接寫 DB。

## Solution

1. **權益組／權益／切換紀錄**：卡上可以定義權益，方案選填所屬權益；依切換紀錄判斷每筆交易屬於哪個權益，回饋進度、總回饋率、刷卡建議都照這個算。
2. **通路群組**：一組商家，方案的指定／排除商家可以選群組。
3. **日期條件**：方案可以限平日或假日；假日 = 週末 + 國定假日（人事行政總處行事曆）。
4. **agent 工具**：新 scope `reward:write`，可以建、改方案，管群組、權益、記切換；`get_reward_recommendations` 開放給 MCP。

第一階段只支援「查」：記錄目前權益並據此計算、在刷卡建議中比較各權益。**單筆交易指定權益**是之後的功能。

## User Stories

1. 我在 CUBE 帳戶頁建「CUBE 權益」組，加入玩數位、樂饗購、趣旅行、集精選，判定方式選「依消費當天」，再把各權益的方案掛上去。
2. 我早上在國泰 App 切到樂饗購，在 ZenBill 帳戶頁點「切換 → 樂饗購」，生效日預設今天；忘了記時可以補記成昨天。
3. 我跟水豚君說「CUBE 切到樂饗購」，它幫我記一筆切換紀錄，列表上顯示「水豚君記錄」。
4. 帳戶頁的回饋進度，目前權益的方案照常顯示；這期稍早用玩數位刷的那幾筆，在「其他權益」底下灰色顯示。
5. 我在餐廳門口查「刷哪張？」，CUBE 那一列顯示「3%・切到樂饗購（目前：玩數位）」，展開可以比較各權益。
6. Unicard 判定方式是「依月底」，刷卡建議加註「切換會影響整個月」。
7. Richart 的 gogo 和 flygo 掛同一個權益組，切一次兩張都生效，總回饋率也視為同一張卡。
8. 我建「統一集團」通路群組，勾 7-ELEVEN、康是美、星巴克；uniopen 的統一集團加碼方案指定這個群組。之後新建「統一時代百貨」時，在商家表單直接勾「統一集團」，方案立刻涵蓋它。
9. 台新假日刷只在週末和國定假日計入；12/25 不是假日、補班日算平日。
10. 我在 Claude Code 說「把 2027 上半年的 CUBE 權益建好」，agent 透過 MCP 建權益和方案，不用直寫 DB。

## Implementation Decisions

### 資料模型（migration）

- `reward_benefit_sets`：`id, user_id, name, resolution ('transaction_date'|'month_end'), created_at, updated_at`。
- `reward_benefit_set_accounts`：`(benefit_set_id, account_id)`。帳戶必須是使用者自己的。
- `reward_benefits`：`id, benefit_set_id, name, sort_order`。同一組內名稱唯一。
- `reward_benefit_switches`：`id, benefit_set_id, benefit_id, effective_on (date), created_by_actor ('user'|'agent'), created_by_agent_token_id (nullable), created_at`。同一組同一天只能有一筆，後記的覆蓋前一筆要先刪除（API 回 409）。
- `reward_plans` 加欄位：`benefit_id (nullable, FK reward_benefits)`、`day_condition ('any'|'weekday'|'holiday', default 'any')`。
- `merchant_groups`：`id, user_id, name, created_at, updated_at`；名稱在使用者內唯一。
- `merchant_group_members`：`(group_id, merchant_id)`。
- `reward_plan_merchant_groups`、`reward_plan_excluded_merchant_groups`：`(plan_id, group_id)`。
- `public_holidays`：`date (PK), is_holiday bool, name`；另存 `holiday_calendar_years(year)` 記錄哪幾年已匯入。`is_holiday=false` 代表補班日。

### Domain

- **條件比對**：`RewardConditionInput` 加 `MerchantGroupIDs []uuid.UUID`（交易商家所屬群組，usecase 提供）、`Date`、`IsHoliday func(date) (holiday bool, known bool)`（或預先算好的 `DayType`）。
  - 指定商家判斷：商家在 `MerchantIDs` **或**所屬群組與方案 `MerchantGroupIDs` 有交集。
  - 排除商家同理（個別或群組，任一命中即排除）。
  - 指定商家（含群組）和指定行動支付之間的「或」規則不變。
  - 日期條件：`weekday` 要求非假日；`holiday` 要求假日。假日判定：該年已匯入 → 依表（補班日算平日，其餘週六日算假日）；未匯入 → 只看週六日。
- **權益判定**：純函式 `ResolveBenefit(set, switches, date, today) *benefitID`：
  - `transaction_date`：取 `effective_on <= date` 的最後一筆。
  - `month_end`：取該自然月最後一天（若該月尚未結束則用 `today`）`<=` 的最後一筆。
  - 沒有任何符合的紀錄 → nil，屬於權益的方案不計入。
  - 方案有 `benefit_id` 時，交易必須 `ResolveBenefit == plan.benefit_id` 才進入其他條件比對；手動標記仍優先（與現有規則一致：標記優先於條件）。
- **同一張卡**：`CardGroup` 的連鎖合併加入權益組的帳戶集合（共用方案或共用權益組都算）。
- **驗證**：方案的帳戶必須是 `benefit_id` 所屬權益組帳戶的子集；權益組至少一個帳戶；名稱長度上限沿用方案的 100 字。
- **刷卡建議**（擴充 `reward_recommendation.go`）：對每個「同一張卡 × 行動支付」組合，若卡有權益組，分別以每個權益（加上不分權益的方案）計算回饋，取最好的權益作為該列；回傳 `benefit: {set_id, best_id, best_name, current_id, current_name, needs_switch, resolution}` 與 `benefit_alternatives: [{benefit_id, name, reward_amount, reward_rate}]`。今天沒有目前權益時 `current_*` 為 null、`needs_switch: true`。收合「等同行動支付」時以最佳權益的結果比較。

### Usecase／API

- 權益組：`GET/POST /reward-benefit-sets`、`PUT/DELETE /reward-benefit-sets/:id`（含帳戶、權益清單；權益的新增／改名／排序／刪除在 PUT 內一起處理，或拆 `POST/PUT/DELETE /reward-benefit-sets/:id/benefits/:bid`——實作時擇一，以 shared hook 好用為準）。
- 切換：`GET /reward-benefit-sets/:id/switches`、`POST`（`benefit_id, effective_on`）、`DELETE /reward-benefit-sets/:id/switches/:sid`（agent 只能刪自己記的，否則 403）。
- 通路群組：`GET/POST /merchant-groups`、`PUT/DELETE /merchant-groups/:id`（含成員）；商家 `PUT/POST` 接受 `group_ids`；商家回應帶 `group_ids`。
- 方案 CRUD 加 `benefit_id`、`day_condition`、`merchant_group_ids`、`excluded_merchant_group_ids`。
- 回饋進度回應的每條方案加 `benefit_id` 與 `benefit_active_today`，讓前端把其他權益收到「其他權益」底下；帳戶頁另有 `GET /accounts/:id/benefit-set`（或在進度回應帶上權益組摘要與 `current_benefit`）。
- 刪除規則：群組被任何方案（指定或排除）使用 → 409，回傳使用中的方案；權益有方案掛著 → 409；權益組底下還有權益 → 409。刪權益時連同其切換紀錄。
- 所有 ID 都檢查擁有者，別人的回 404（含帳戶、商家、群組、權益、行動支付）。
- 假日匯入：`cmd/import_holidays`（或 worker 指令）從政府資料開放平臺下載人事行政總處「中華民國政府行政機關辦公日曆表」，upsert `public_holidays` 並寫入 `holiday_calendar_years`。方案回應在日期條件非 `any` 且今年（或查詢區間涵蓋的年份）未匯入時帶 `holiday_calendar_missing: true`。

### Agent／MCP

- `domain` 新增 `ScopeRewardWrite = "reward:write"`；`AgentScopePolicy` 開放：方案 POST/PUT（不含 DELETE）、權益組與權益的寫入、切換的 POST/DELETE、通路群組的寫入、商家 `group_ids`（沿用 `merchant:write`）。`reward:read` 開放 GET 權益組、切換、群組、`/reward-recommendations`。更新 `TestRouter_Agent_DefaultDenyCoversRoutesTheHarnessNeverRegistered`。
- agent 可以修改任何方案（不限自己建的）；切換紀錄的 `created_by_actor='agent'` 並記 token id。
- MCP 工具：`create_reward_plan`、`update_reward_plan`、`list_reward_plans`、`list_merchant_groups`、`create_merchant_group`、`update_merchant_group`（改名、加入／移除商家）、`list_benefit_sets`、`create_benefit_set`、`update_benefit_set`、`record_benefit_switch`（可補記過去日期）、`delete_benefit_switch`、`get_reward_recommendations`。
- 簽兩個 token：Claude Code 用（建 prod 方案）、水豚君（OpenClaw secretary、life-capybara）在現有 token 上加 `reward:write`（需重簽時一併處理）。OpenClaw toolFilter 與 skill 補新工具。

### `@zenbill/shared`

型別、hooks（權益組、切換、群組、方案新欄位、建議回應的 `benefit`）、格式化 helper（「切到 X（目前：Y）」「切換會影響整個月」「尚未設定目前權益」「假日資料未匯入」「水豚君記錄」）。查詢 invalidation：切換、群組成員、方案改動都要讓進度、總回饋率、刷卡建議重算。

### 前端（Web 和 App）

- 帳戶頁「權益」區塊：目前權益、切換（生效日預設今天，可改過去日期）、切換紀錄列表（顯示記錄者、可刪除）、建立／編輯權益組（名稱、判定方式、帳戶、權益清單）。帳戶不在任何權益組時，只顯示「建立權益」入口。
- 回饋進度：目前權益的方案照常；其他權益的方案收在「其他權益」灰色區塊，仍顯示本期計入消費；沒有目前權益時提示「尚未設定目前權益」。
- 方案表單：「所屬權益」下拉（列出掛了這些帳戶的權益組的權益）、「日期條件」、指定／排除商家選擇器可選群組。
- 設定新增「通路群組」頁：列表、建立、改名、多選商家、刪除（被使用時顯示方案清單）。商家表單加「所屬群組」多選。
- 刷哪張？：列顯示最佳權益與是否需切換；展開時列出各權益比較；依月底判定的卡加註。

## Testing Decisions

只測外部行為。

- **domain**（表格測試）：`ResolveBenefit` 兩種判定（含補記過去日期、同月多次切換、月底未到時用 today、無紀錄 → nil）；方案有權益時只在權益相符時計入；手動標記優先；群組指定／排除（含商家同時在多群組、群組與個別商家混用、指定群組 OR 指定行動支付）；日期條件（週末、國定假日、補班日、該年未匯入退回週末）；`CardGroup` 經由權益組合併；帳戶子集驗證；刷卡建議選最佳權益、`needs_switch`、無目前權益、依月底註記、等同行動支付以最佳權益比較。
- **usecase**：權益切換後回饋進度與總回饋率改算（fake repo）；群組成員改動後進度改算；假日表讀取。
- **handler**：擁有者檢查（別人的權益組、群組、商家、帳戶 → 404）；刪除被使用的群組／權益 → 409；agent 刪別人記的切換 → 403；agent 不能 DELETE 方案；scope policy 測試。
- **匯入腳本**：用固定的範例檔測解析（假日、補班日、一般週末）。
- 品質檢查：`go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`（跑不動用 `go vet`）；shared `npm test`；app 用 `expo export`；MCP `npm test`/build。

## Out of Scope

- 單筆交易指定權益（之後做，會覆蓋日期判斷）。
- 自動從銀行 App 同步目前權益。
- 月累積門檻、依分類排除、單筆回饋上限、每週期間、排除國家、實體／線上之分（第二、三階段）。
- 實際入帳回饋與預估的對照（第四階段）。
- agent 刪除方案。
- 銀行端的歸戶上限跨權益共用以外的特殊規則（例如 Unicard UP 選訂閱成本）只寫在方案備註。

## Further Notes

- 先行作業（不在 issues 裡）：LINE Bank、uniopen（國內，含新增 icash Pay）、大戶（國內）、熊本熊（國內）的方案先直寫 DB 建好，清單經使用者確認後才寫。
- 2027 上半年條款公告後，用 `reward:write` 工具一次建好 11 張卡的權益組、群組和方案（issue 09）。
- 部署照舊：四個 repo 分開，push master 會自動部署並發布 APK；hook 打包主目錄的 working tree；push 前先 `df`。

## API Contract（JSON，開工前定稿 2026-11-30）

> 回應包在 `{ code, message, data }`；409 的 `plan_ids` 放在 envelope 的 `data` 裡（`{ code, message, data: { plan_ids } }`）；日期 `YYYY-MM-DD`；陣列永不為 null；ID 為 UUID；snake_case，沿用既有方案 API。所有 ID 檢查擁有者，非本人一律 404。實作中若必須偏離，backend 先更新本節並通知 shared。

### 權益組
- `GET /reward-benefit-sets` → `BenefitSet[]`（依建立時間舊→新）
- `GET /reward-benefit-sets/:id` → `BenefitSet`
- `POST /reward-benefit-sets`、`PUT /reward-benefit-sets/:id`，body：
  `{ name, resolution: "transaction_date"|"month_end", account_ids: [], benefits: [{ id?: uuid, name }] }`
  - `benefits` 是完整清單、依陣列順序決定 `sort_order`；帶 `id` 為既有權益（改名），不帶為新增；PUT 中缺少的既有權益視為刪除 → 若該權益有方案掛著回 409 `{ plan_ids }`，否則連同切換紀錄刪除。
  - 驗證：name 1–100 字；`account_ids` ≥ 1 且都是本人帳戶；權益名稱 1–50 字、組內不重複；PUT 移除帳戶時，若有掛該權益的方案使用這個帳戶 → 409 `{ plan_ids }`。
- `DELETE /reward-benefit-sets/:id`：還有權益 → 409；成功 `data: null`。
- BenefitSet：`{ id, name, resolution, account_ids[], benefits: [{ id, name, sort_order }], current_benefit_id|null, current_effective_on|null, created_at, updated_at }`（`current_*` 依今天台灣日期與 `transaction_date` 規則取得；`month_end` 也回今天選用的那個）

### 切換紀錄
- `GET /reward-benefit-sets/:id/switches` → `BenefitSwitch[]`（依 effective_on 新→舊）
- `POST /reward-benefit-sets/:id/switches` body `{ benefit_id, effective_on }`（effective_on 選填，預設今天；不可晚於今天 → 400）；同組同日已有紀錄 → 409。
- `DELETE /reward-benefit-sets/:id/switches/:switch_id`；agent 刪別人（含使用者）記的 → 403。
- BenefitSwitch：`{ id, benefit_set_id, benefit_id, benefit_name, effective_on, created_by_actor: "user"|"agent", created_by_agent_name|null, created_at }`（`created_by_agent_name` 取 agent token 的名稱）

### 通路群組
- `GET /merchant-groups` → `MerchantGroup[]`（依名稱）
- `GET /merchant-groups/:id` → `MerchantGroup`
- `POST /merchant-groups`、`PUT /merchant-groups/:id` body `{ name, merchant_ids: [] }`（PUT 整筆取代成員）；名稱 1–50 字、使用者內唯一（重複 409）。
- `DELETE /merchant-groups/:id`：被方案（指定或排除）使用 → 409 `{ plan_ids }`。
- MerchantGroup：`{ id, name, merchant_ids[], plan_ids[], created_at, updated_at }`（`plan_ids` = 使用它的方案）
- 商家：回應加 `group_ids[]`；`POST /merchants` 與 `PUT /merchants/:id` 接受選填 `group_ids`（PUT 有給就整筆取代，沒給不動）。

### 方案（既有 CRUD 擴充）
- body 與回應新增：`benefit_id|null`、`day_condition: "any"|"weekday"|"holiday"`（預設 any）、`merchant_group_ids[]`、`excluded_merchant_group_ids[]`。
- 驗證：`benefit_id` 本人；方案 `account_ids` ⊆ 該權益組 `account_ids`，否則 400；同一群組不能同時指定與排除。
- 回應新增 `holiday_calendar_missing: bool`（`day_condition ≠ any` 且今年的行事曆未匯入）。
- 複製方案時一併複製上述欄位。

### 進度與總回饋率（既有端點擴充）
- `RewardProgress` 新增：`benefit_active_today: bool|null`（方案沒有 `benefit_id` 時 null；有權益但今天未選用或尚無紀錄時 false）。計入判斷照 domain 的權益判定、群組、日期條件。
- `GET /accounts/:id/reward-progress` 回應維持陣列；另新增 `GET /accounts/:id/benefit-set` → `BenefitSet | null`（帳戶不在任何權益組時 null）。
- `GET /accounts/:id/reward-summary`：計算規則跟著改，回應格式不變；`CardGroup` 合併權益組帳戶。

### 刷卡建議（`GET /reward-recommendations` 擴充）
- 每個 combo 新增 `benefit: null | { benefit_set_id, resolution, best_benefit_id, best_benefit_name, current_benefit_id|null, current_benefit_name|null, needs_switch: bool }`，以及 `benefit_alternatives: [{ benefit_id, benefit_name, reward_amount|null, reward_rate }]`（依回饋高→低，含最佳那個）。
- combo 的 `reward_amount`、`reward_rate`、`plans` 代表最佳權益（加上不分權益的方案）。
- 日期條件以今天判斷；群組參與指定商家判斷。

### Agent
- 新 scope `reward:write`：`POST/PUT /reward-plans`（無 DELETE、無 duplicate 以外的刪除）、`POST/PUT /reward-benefit-sets`、`POST/DELETE .../switches`、`POST/PUT /merchant-groups`。
- `reward:read` 增加：`GET /reward-plans`、`GET /reward-plans/:id`、`GET /reward-benefit-sets[/:id]`、`GET .../switches`、`GET /merchant-groups[/:id]`、`GET /reward-recommendations`、`GET /accounts/:id/benefit-set`。
- 商家 `group_ids` 沿用 `merchant:write`。

### 合約修訂（issue 02 實作後，2026-11-30）
- 一個帳戶只能屬於一個權益組；權益組的 `account_ids` 含已在其他權益組的帳戶 → 400。
- body 裡別人或不存在的 ID（`account_ids`、`merchant_ids`、`group_ids`、`benefit_id`、群組 ID、切換的 `benefit_id` 不屬於該組）回 **400**，沿用既有方案 API；路徑上的 ID 才回 404。
- 刪除仍有權益的權益組 → 409，`plan_ids` 為掛在這些權益上的方案（可能為空）。同日切換重複、群組名稱重複的 409，`plan_ids` 為 `[]`。
