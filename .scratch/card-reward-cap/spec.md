---
title: 回饋方案與封頂追蹤（方案設定、計入消費、剩餘可刷、消費國家、總覽回饋進度、OpenClaw 收據記帳 skill）
labels: [ready-for-agent]
status: open
created: 2026-11-15
---

# 回饋方案與封頂追蹤

> 詞彙依循 `CONTEXT.md`「回饋方案」一節（回饋方案、計入消費、計算期間、預估回饋、剩餘可刷、封頂、計入模式、消費國家）。本 spec 由 2026-11-15 的 grilling（Q1–Q53）整理而成。

## Problem Statement

使用者手上有多張回饋條件各不相同的卡：「日本實體 11%、加碼上限 NT$500／月」「指定商店 6%、上限 NT$500／帳單期」「單筆滿 NT$1,000 才算」「掃碼支付 3.5%、每季上限 NT$100」。出國前，使用者會手動整理一份速查表，記下「先刷 A 到約 NT$6,250，再換 B」。到了現場，卻沒辦法知道 A 是不是已經刷滿。

ZenBill 已經有每一筆交易，但：

- 沒有任何「回饋規則」或「上限」的概念；回饋只在 reconcile skill 裡事後手動記錄。
- 交易沒有地點，只能從外幣欄位猜海外。日幣帳戶的交易連 `original_currency` 都沒有。
- 一張實體卡在 ZenBill 是兩個帳戶（台幣、日幣），但銀行的上限是整張卡共用。
- 旅途中記帳要開 App 逐欄輸入，一張收據要好幾步。

## Solution

1. 新增**回饋方案**：使用者手動設定回饋率、上限、計算期間、計入條件（商家 × 地點 × 單筆最低金額 × 排除商家）、計入模式，掛在一組帳戶上。
2. 新增**消費國家**判定：交易覆寫 → 商家預設國家 → 交易原幣別 → 帳戶幣別 → TW。只存覆寫值，查詢時推導。
3. 後端用同一個 usecase 算出每條方案在某個計算期間的計入消費、預估回饋、**剩餘可刷**、是否封頂，帳戶頁和總覽共用。
4. 帳戶頁新增「回饋進度」區塊（可切換期間、看明細、逐筆手動標記、管理方案）；總覽新增常駐「回饋進度」卡片。
5. Agent token 新增受限的個人交易寫入 scope 和對應 MCP 工具；在 OpenClaw rd agent 新增 `zenbill-receipt-import` skill，上傳收據加上消費方式就能確認後記帳，並回報方案進度。

## User Stories

### 設定方案

1. 作為使用者，我想替一張卡建立多條回饋方案（例如「熊本熊日本 2.5%」「熊本熊指定店 6%」），每條各自設定回饋率和上限。
2. 作為多幣別卡的使用者，我想讓方案同時涵蓋台幣和日幣帳戶，兩邊的消費合併算同一個上限。
3. 作為使用者，我想選擇上限是依帳單週期、自然月、自然季，還是整個活動期間重新起算。
4. 作為使用者，我想限定方案只算某些商家、只算國內／海外／某幾個國家、只算單筆滿某金額的消費。
5. 作為使用者，我想排除不給回饋的項目，例如國外交易服務費。新方案預設就排除。
6. 作為使用者，我想設定活動的起訖日，過期的方案自動從進度區塊消失。
7. 作為使用者，我想在方案上留備註，例如「需先登錄」「11/30 前切秋日遊」。
8. 作為使用者，設定指定商店名單時，我想直接輸入名稱新建還不存在的商家，也想從另一條方案複製名單再增刪。
9. 作為使用者，我想把掃碼支付的方案（例如全盈+PAY 綁國泰活存）掛在實際被扣款的帳戶上，並設成手動計入，只有我勾選的交易才算。

### 查看進度

10. 作為使用者，我想在帳戶頁看到每條方案「還能再刷多少就封頂」，這是最主要的數字；次要數字是預估回饋和上限。
11. 作為使用者，封頂之後我想看到「已封頂，超出 NT$Y」。
12. 作為使用者，我想切換到上一期，和帳單上實際入帳的回饋對照。
13. 作為使用者，我想點進方案，看計入了哪些交易，並逐筆切換「計入」或「不計入」（例如百貨店中櫃、線上預付不算實體）。
14. 作為使用者，有外幣交易推不出國家時，我想看到「有 N 筆海外交易未判定國家」，點進去補上國家。
15. 作為使用者，我想在總覽常駐看到各方案的回饋進度，快封頂（≥ 80%）的標成警示色，已封頂的排在最前面。

### 消費國家

16. 作為使用者，我在日幣帳戶記的消費，系統要自動當成在日本消費。
17. 作為使用者，我想在交易上覆寫消費國家，例如台幣結帳的海外網購。
18. 作為使用者，我想替商家設定預設國家，以後這個商家的消費不用逐筆修改。

### OpenClaw 收據記帳

19. 作為旅途中的使用者，我想傳一張收據照片或截圖，再說「熊本熊」，agent 就幫我整理成一筆交易，讓我確認後寫入。
20. 作為使用者，我想一次傳很多張收據，agent 列成一張表讓我一起確認。
21. 作為使用者，我想在確認表上看到這筆會計入哪些方案、記入後各方案還剩多少可刷、是否可能重複。
22. 作為使用者，我想直接問 agent「熊本熊指定店還能刷多少」「哪些方案快封頂了」。
23. 作為使用者，我想確保 agent 只能新增支出、只能修改或刪除它自己建的交易，碰不到我其他的帳。

## Implementation Decisions

### 資料

**`reward_plans`**

| 欄位 | 說明 |
|---|---|
| `id`, `user_id` | |
| `name` | 例如「海外 3%」 |
| `rate` | `decimal(7,4)`，0.06 代表 6% |
| `cap_amount` | 預估回饋的上限，以 `currency` 計；null 代表沒有上限 |
| `unit_label` | 顯示用的單位，「元」或「點」；1 點視為 1 元，不換算 |
| `currency` | 計算幣別；不同幣別帳戶的交易依交易日匯率換算 |
| `period_type` | `billing_cycle` / `calendar_month` / `calendar_quarter` / `whole_validity` |
| `starts_on`, `ends_on` | 選填；`whole_validity` 兩者都必填 |
| `location_type` | `any` / `domestic` / `overseas` / `countries` |
| `countries` | ISO 3166-1 alpha-2 陣列，只有 `location_type = countries` 時才有值 |
| `min_single_amount` | 選填；以 `currency` 計，跨幣別先換算再比 |
| `inclusion_mode` | `auto` / `manual` |
| `note` | 自由文字 |
| `created_at`, `updated_at` | |

關聯表：

- `reward_plan_accounts(plan_id, account_id)`：至少一個帳戶。`period_type = billing_cycle` 時，所有帳戶都必須是 CREDIT，而且 `closing_day` 相同，否則回 400。
- `reward_plan_merchants(plan_id, merchant_id)`：「指定商家」。沒有任何一列時，代表不限商家。
- `reward_plan_excluded_merchants(plan_id, merchant_id)`：「排除商家」。建立方案時，若使用者有名為「國外交易服務費」的商家，UI 預設勾選。
- `reward_plan_marks(plan_id, transaction_id, included bool)`：手動標記，優先於條件比對。

**交易與商家的新欄位**

- `transactions.country_override varchar(2) null`
- `merchants.default_country varchar(2) null`

不回填，查詢時推導（見下）。

**商家刪除或合併**：刪除時，CASCADE 刪掉 `reward_plan_merchants` 和 `reward_plan_excluded_merchants` 裡的相關列。合併（`cmd/merge_merchants` 和任何合併路徑）時，把這兩張表的 `merchant_id` 改指向保留的商家，並在同一個 DB transaction 內去重。

**匯率快照**：`pkg/exchangerate` 目前只能抓「最新」匯率，抓不到交易日的匯率。所以新增 `exchange_rate_snapshots(date, from_currency, to_currency, rate)`：

- worker 每天寫入需要的幣別對（使用者有方案的 `currency` × 帳戶幣別）。
- 換算時取交易日當天或之前最近的一筆快照。
- 完全沒有快照時，用當下匯率並寫入快照。
- 換算後的金額在 API 標示 `converted = true`，UI 顯示「≈」。

### 消費國家（domain 純函式）

`SpendingCountry(tx, merchant, account) (country string, known bool)`，依序取第一個有值的：

1. `tx.country_override`
2. `merchant.default_country`
3. `tx.original_currency` 對應的國家
4. `account.currency` 對應的國家
5. 幣別是 TWD → `TW`

幣別對國家的表只放**一個幣別只對應一個國家**的情況，例如 JPY→JP、KRW→KR、THB→TH、HKD→HK、SGD→SG、VND→VN、TWD→TW。EUR、USD 這類不推。推不出國家時回傳 `known = false`，但只要幣別不是 TWD 就算**海外**。

`domestic` = TW；`overseas` = 不是 TW（包含不知道是哪國的外幣交易）；`countries` 只在 `known = true` 且國家在名單裡時才符合。

### 計算：方案進度（usecase）

輸入：方案、期間（offset，0 = 目前這期，-1 = 上一期…）、今天。

1. **期間範圍**
   - `billing_cycle`：沿用 `domain.BillingCycleAt` 和本期消費的切期規則，包含 `billing_period_deferred`。
   - `calendar_month` / `calendar_quarter`：自然切分。
   - `whole_validity`：就是 `[starts_on, ends_on]`，沒有前後期。
   - 和方案的有效期間取交集。
2. **候選交易**：方案帳戶上、期間內的 EXPENSE。
3. **逐筆判定是否計入**
   - 有手動標記：依標記。
   - 沒有標記、`inclusion_mode = manual`：不計入。
   - 沒有標記、`inclusion_mode = auto`：以下條件都要成立才計入：
     - 商家符合（沒有指定商家時一律符合）
     - 商家不在排除名單
     - 地點符合
     - 換算後金額 ≥ `min_single_amount`
4. **計算**
   - `qualifying_spend` = 計入交易換算到 `currency` 後的總和。
   - `estimated_reward` = `floor(qualifying_spend × rate)`，有上限時封頂。
   - `spend_cap` = `cap_amount / rate`。
   - `remaining_spend` = `spend_cap − qualifying_spend`，最小為 0。
   - `over_cap_spend` = `max(0, qualifying_spend − spend_cap)`。
   - `capped` = `remaining_spend == 0`。
   - `usage_ratio` = `qualifying_spend / spend_cap`。
   - 沒有上限時，`spend_cap`、`remaining_spend`、`usage_ratio` 都是 null。
5. **未判定國家**：`location_type = countries` 時，回傳期間內「海外但不知道是哪國」且未被手動標記的交易筆數 `unknown_country_count`。

不扣退款、不扣 INCOME，回應中標示 `excludes_refunds = true`，UI 顯示「未扣除退款」。

### API

所有回應沿用 `{ "data": ... }` 包裝，日期一律是 `YYYY-MM-DD`，金額是儲存值。路由要註冊在 `/:id` 通用路由之前。

- `GET /reward-plans`、`POST /reward-plans`、`GET /reward-plans/:id`、`PUT /reward-plans/:id`、`DELETE /reward-plans/:id`
- `POST /reward-plans/:id/duplicate`：複製整條方案，名稱加「（複製）」
- `GET /reward-plans/:id/progress?offset=0`：一條方案在某期的進度，加上計入與不計入的交易明細
- `PUT /reward-plans/:id/marks/:transaction_id`，body `{ "included": true|false }`；`DELETE` 同一路徑表示清除標記
- `GET /accounts/:id/reward-progress?offset=0`：該帳戶所屬的所有**有效**方案在某期的進度（不含明細）
- `GET /reward-progress`：總覽用；所有有效方案目前這一期的進度，依「已封頂 → usage_ratio 由高到低 → 沒有上限」排序
- 交易建立／更新接受 `country_override`；交易回應新增 `country_override` 和推導後的 `spending_country`、`spending_country_known`
- 商家建立／更新接受 `default_country`

驗證：

- `rate` 必須大於 0、小於等於 1
- 國家代碼必須是合法 ISO
- 只能存取自己的帳戶和商家
- `whole_validity` 的起訖日都必填
- `billing_cycle` 的帳戶必須全是 CREDIT 且 `closing_day` 相同

### Agent scope 與 MCP

新增以下 scope，簽一把新 token，不擴充舊 token：

- `transaction:write`：只能 `POST` EXPENSE；只能更新或刪除 `created_by_actor = agent` 的交易
- `account:read`
- `merchant:write`：列出商家、新建商家
- `reward:read`
- `reward:mark`：只能對 agent 自己建立的交易做手動標記

`transactions` 新增 `created_by_actor` 和 `updated_by_actor`，沿用 shared_expense 的做法。寫入一律走既有 transaction usecase，所以 balance 會在同一個 DB transaction 內更新。TRANSFER、INCOME、刪除人建的交易，一律回 403。

MCP server（`packages/mcp-server`）新增以下工具：

- `list_accounts`
- `list_merchants`、`create_merchant`
- `list_categories`
- `find_similar_transactions`：同帳戶、同日、同金額，用來偵測重複
- `create_expense`：可帶 `country_override` 和要標記計入的 `reward_plan_ids`
- `update_agent_expense`、`delete_agent_expense`
- `list_reward_progress`、`get_reward_plan_progress`

工具說明要寫清楚：「只能新增支出；不能碰人建的交易」。

### `@zenbill/shared`

- 型別和 hooks：`useRewardPlans`、`useRewardPlanProgress`、`useAccountRewardProgress`、`useRewardOverview`。mutation 後要 invalidate 相關 progress。
- 格式化：「剩餘可刷 NT$X」「已封頂，超出 NT$Y」「預估回饋 A／上限 B 元（或點）」「≈」標示、期間標籤（帳單週期沿用既有短格式；月份、季度、活動期間）。
- 進度條狀態：`normal`、`warning`（≥ 0.8）、`capped`、`uncapped`。
- ISO 國家清單：中文名稱加代碼；常用國家（JP、KR、US、TH、SG、HK、VN、TW）排在最前面；可搜尋。

### 前端（App 和 Web）

- **帳戶頁「回饋進度」區塊**：放在待繳區塊之後，沒有方案時只顯示「新增回饋方案」入口。
  - 每條方案一列：名稱、剩餘可刷（主要數字）、預估回饋／上限、進度條、期間標籤、`unknown_country_count` 提示。
  - 期間可以切換到上一期或下一期，`whole_validity` 不顯示切換。
  - 點進去是方案明細：「計入」與「不計入」兩個分頁，每筆交易可以切換標記，已標記的有標示，也可以清除標記；未判定國家的交易可以直接設定國家。
- **方案管理**：新增、編輯、刪除、複製。
  - 帳戶多選，預設勾選目前帳戶，同名卡的其他幣別帳戶也幫忙預選。
  - 商家多選，可以直接新建商家，也可以「從其他方案複製名單」。
  - 排除商家預設勾選「國外交易服務費」。
  - 國家選擇器、期間類型（非 CREDIT 帳戶時隱藏帳單週期）、起訖日、單筆最低金額、計入模式、單位、備註。
- **總覽「回饋進度」卡片**：常駐；預設顯示前 5 條，其餘收在「顯示全部」；依卡片分組顯示；點一下跳到該帳戶頁的回饋進度區塊；沒有任何有效方案時整張卡片不顯示。
- **交易表單**：新增「消費國家」，預設顯示推導值（灰字），可以覆寫或清除。
- **商家設定**：新增「預設國家」。

### Skill：`zenbill-receipt-import`（OpenClaw rd agent `workshop-skills/`）

流程如下：

1. 使用者傳收據照片、截圖或純文字，加上消費方式。
2. agent 抽出日期、店名、總額、幣別、品項摘要。
3. 依 skill 內的**消費方式別名表**對應到帳戶：
   - 日圓計價而且卡片有日幣帳戶 → 記到日幣帳戶
   - 其他卡 → 記到台幣帳戶，帶 `original_amount` 和 `original_currency`
   - 掃碼支付 → 記到被扣款的存款帳戶，台幣金額用 App 截圖上的數字，並帶要手動計入的方案
   - 對應不確定時先問
4. 比對商家：沿用現有商家，或標記「新建」。分類優先用商家預設，沒有就由 agent 建議。
5. 查重複交易。
6. 列出確認表（單筆或整批），包含會計入的方案和**記入後的剩餘可刷**、可能重複的標記。
7. 使用者確認後才寫入，再回報受影響方案的最新進度。
8. 也能單獨回答進度查詢。

一張收據記一筆交易，不拆品項；品項摘要寫進備註。

## Testing Decisions

只驗證外部行為：給定方案、交易、日期，算出來的數字是什麼。

- **`SpendingCountry`**（domain 單元測試，不需要 CGO）：
  - 五層優先順序各一個案例
  - 日幣帳戶沒有 `original_currency` 時 → JP
  - USD 交易 → 海外但不知道是哪國
  - 台幣交易沒有任何線索時 → TW
  - 覆寫值優先於商家預設國家
- **進度 usecase**（fake repos）：
  - 指定商家、排除商家、`domestic`、`overseas`、`countries`、單筆最低金額，各自的符合與不符合案例
  - 兩條方案同時符合一筆交易時，各自計入
  - 自動模式加排除標記；手動模式只算勾選的交易
  - 多帳戶合併計算；日幣換算到台幣時使用快照匯率，並標示 `converted`
  - 四種期間類型的切期，包含 `billing_period_deferred` 的交易和方案有效期間的交集
  - `floor` 捨去、封頂、`over_cap_spend`、沒有上限的方案
  - `unknown_country_count`
  - INCOME 和 TRANSFER 不影響計算
- **驗證**：`billing_cycle` 的帳戶混到非 CREDIT 或 `closing_day` 不同 → 400；`whole_validity` 缺日期 → 400。
- **Repository**：方案和關聯表的 CRUD；商家刪除時 CASCADE；商家合併時改指向並去重。注意 repository 測試預設連 5432，Postgres 在 5435，連錯會直接跳過並回報 `ok`，要確認測試真的有跑。
- **Handler**：路由沒有被 `/:id` 吃掉；不能存取別人的方案。
- **Agent scope**：
  - agent 建 TRANSFER 或 INCOME → 403
  - 改或刪人建的交易 → 403
  - 標記人建的交易 → 403
  - agent 建的 EXPENSE 會正確扣 balance，`created_by_actor = agent`
- **shared**：格式化、進度條狀態、國家清單排序。
- **UI** 不寫自動化測試。Web 以 build 驗證；App 以 `expo export` 驗證（App 的 `tsc` 在基準狀態就有錯誤）。
- **Skill**：用一張日本收據照片和一張 PayPay 截圖 dry run，確認帳戶對應、換算、確認表內容，寫入後 progress 數字正確。

## Out of Scope

- 「現在該刷哪張卡」的推薦。
- 交易的通路欄位（實體、線上、掃碼）；改用手動標記處理。
- 扣掉海外手續費的淨回饋率；手續費本來就以獨立交易記錄，並由排除商家處理。
- 模擬銀行的疊加、擇一、優先順序，以及「總回饋」加總。
- 退款扣回。
- 內建各銀行方案資料庫，或自動抓取官網條款。
- 推播通知；總覽提醒門檻的設定（固定 80%）。
- 優惠券、領券加碼。
- 和帳單上實際入帳的回饋自動對沖。
- 收據拆品項記帳。

## Further Notes

- 發起情境是 2026-11-20～11-26 的熊本・佐賀旅行。依 Q28 和 Q53，**不趕在出發前上線**。因為計算是查詢時才做，旅途中記的交易在上線後會自動計入。
- **出發前唯一要做的事**：預先建立熊本熊「2026 指定日本商店」和 CUBE「秋日遊」名單裡的商家（issue 10）。
- 上線後要建立的方案，以 2026-11-15 的速查表加上官網條款為準（issue 11）：
  - uniopen 日本實體加碼 8%（NT$500／月）
  - 熊本熊日本 2.5%
  - 熊本熊指定店 6%（NT$500／帳單期）
  - CUBE 秋日遊 3.5% 和 5% 指定店
  - J 卡日本實體 6%（單筆 ≥ NT$1,000）
  - DAWHO 4.5% 或 6%
  - 幣倍卡（日圓）6%（NT$800／帳單期）
  - 掃碼類：全盈+PAY 15%、台新 Pay+ 3.8%、全支付 3.5%、玉山 Wallet 3.5%（每季 NT$100）

  DAWHO 和幣倍卡的回饋率要問使用者的帳戶等級和任務達成情況。
- 動到 `backend/`、`packages/shared`、`packages/mcp-server`、`frontend/`、`app/`，以及 OpenClaw 的 skill。`frontend/` 和 `app/` 是獨立的 git repo。推送 root 或 backend 的 master 會自動部署並發布 APK。**全部完成後一次合併發布**；push 前先 `df` 確認磁碟空間，並把四個 repo 切回 master/main。
- 開放 agent 寫入個人交易，推翻了 agent-shared-ledger-access 刻意「不碰個人帳戶」的邊界，建議補一份 ADR 記錄限縮條件。

## API Contract（JSON）

> 由 issue 03（backend `b32a0cb`）定稿，與 `packages/shared/src/types/rewardPlan.ts` 一致。所有端點需 session JWT，agent token 不可存取（07 另開 scope）。回應包在 `{ code, message, data }`；日期 `YYYY-MM-DD` 含頭含尾；金額為儲存值，以 `plan.currency` 計。

### 方案 CRUD（issue 01）
- `GET/POST /reward-plans`、`GET/PUT/DELETE /reward-plans/:id`、`POST /reward-plans/:id/duplicate`
- RewardPlan：`id, user_id, name, rate, cap_amount|null, unit_label("元"|"點"), currency, period_type, starts_on|null, ends_on|null, location_type, countries[], min_single_amount|null, inclusion_mode, note|null, account_ids[], merchant_ids[], excluded_merchant_ids[], created_at, updated_at`；陣列永不為 null
- POST/PUT body = 去掉 id/user_id/時間戳；PUT 整筆取代（手動標記保留）；DELETE 回 `data: null`
- 複製：帳戶與兩份商家名單一起複製，手動標記不複製
- 額外驗證：cap、min_single_amount > 0；名稱 ≤ 100 字；同一商家不能同時是指定與排除；非 countries 時 countries 清空

### 進度物件 RewardProgress
`{ plan, offset, period_start, period_end, qualifying_spend, estimated_reward, spend_cap|null, remaining_spend|null, over_cap_spend, capped, usage_ratio|null, unknown_country_count, converted, excludes_refunds: true }`
- 無上限：spend_cap / remaining_spend / usage_ratio = null，over_cap_spend = 0，capped = false
- `estimated_reward` 依方案幣別小數位 floor；spend_cap 等四捨五入到 4 位，usage_ratio 到 6 位
- 頂層 `converted`：只有**計入**的交易有換算才為 true
- `period_start/end` = 期間 ∩ 方案有效期間（沒有交集時回原始期間）；候選交易的發生日也必須在有效期間內
- 帳單週期沿用本期消費查詢（含上一期 `billing_period_deferred`）；帳戶沒有 closing_day 時退回自然月

### `GET /reward-plans/:id/progress?offset=0`
- offset 整數、|offset| ≤ 240；`whole_validity` 一律回 offset 0
- 另含 `included_transactions[]`、`excluded_transactions[]`，元素 `{ transaction, converted_amount, converted, mark_included: true|false|null }`，依 occurred_at 新到舊
- `transaction` 一律帶 `account`、`merchant`、`spending_country`、`spending_country_known`；`category` 只在非帳單週期方案出現，前端以 `category_id` 為準
- 400 ID/offset 不合法；404 方案不存在或非本人

### `GET /accounts/:id/reward-progress?offset=0`
- 該帳戶所屬的**有效方案**，依建立時間舊→新，無明細；無方案回 `[]`
- 有效方案 = 有效期間包含今天（台灣日期，未填不限）**且** 所查那期與有效期間至少重疊一天
- 400 / 404 同上

### `GET /reward-progress`
- 所有有效方案 offset 0；排序：已封頂（usage_ratio 高→低）→ 未封頂（高→低）→ 無上限；同序依建立時間

### `PUT /reward-plans/:id/marks/:transaction_id`、`DELETE` 同路徑
- PUT body `{ "included": bool }`（必填，重複 PUT 覆蓋）；DELETE 清除，沒有標記也回 200
- 兩者回 `data: null`
- 400：ID 不合法、body 錯、交易不在方案帳戶上、交易不是 EXPENSE；404：方案或交易不存在或非本人

### 交易／商家國家欄位（issue 02）
- 交易回應：`country_override|null`、`spending_country|null`、`spending_country_known`
- `PUT /transactions/:id`、`PUT /merchants/:id`：欄位省略 → 不變；`null` 或 `""` → 清除；無效代碼 → 400；有效代碼轉大寫

### 匯率快照
- `exchange_rate_snapshots(date, from_currency, to_currency, rate)`，1 from = rate to
- 取交易日當天或之前最近一筆 → 沒有就取之後最早一筆 → 都沒有才抓當下匯率並寫成今天的快照
- Worker 每天 `CRON_TZ=Asia/Taipei 30 0 * * *`，可用 `ZENBILL_WORKER_EXCHANGE_RATE_SNAPSHOT_SCHEDULE` 覆寫；幣別對 = 方案帳戶幣別 → 方案幣別
