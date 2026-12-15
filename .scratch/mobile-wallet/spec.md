---
title: 行動支付（交易記錄付款用的行動支付、帳戶預設、回饋方案指定／排除行動支付）
labels: [ready-for-agent]
status: open
created: 2026-11-16
---

# 行動支付

> 詞彙依循 `CONTEXT.md`：「行動支付」「標籤 vs 綁定」（付款相關一節）、「指定條件」「計入模式」（回饋方案一節）。本 spec 由 2026-11-16 的 grilling（Q1–Q18，Q8 改答 Q8'）整理而成。

## Problem Statement

很多信用卡加碼看的是「用哪個行動支付付款」，不是商家：永豐 SPORT 卡「Apple Pay／Google Pay／Samsung Pay／Garmin Pay 或指定通路 +3%，每月上限 300 豐點」；玉山熊本熊卡綁玉山 Wallet 付 PayPay 時，2.5% 和 6% 都不算，改算另一條 3.5%；全支付、全盈+PAY 掃日本 PayPay 各有一條回饋，和在台灣用的回饋不一樣。

ZenBill 的交易沒有記錄付款工具，所以目前只能繞路：

- 「PayPay（玉山 Wallet）」被建成一個**假商家**，方案用指定或排除商家來判斷。這樣交易的商家就不是真正的店家。
- 全支付、全盈+PAY 的方案掛在國泰銀行帳戶上，用**手動計入**，每筆都要勾。
- SPORT 卡的 3% 方案根本沒辦法自動判斷。

## Solution

1. 新增使用者自己管理的**行動支付**清單（`wallets` 資料表）。預建 14 個，包含「〇〇・PayPay」這種組合項目。
2. 個人交易新增選填的 `wallet_id`；帳戶新增選填的**預設行動支付**，新增交易時帶入。
3. 回饋方案新增**指定行動支付**和**排除行動支付**；指定商家和指定行動支付是 OR。
4. App 和 Web：設定頁管理清單；交易表單可以選行動支付；交易列表和詳情頁顯示行動支付標籤；帳戶表單可以設預設；方案表單可以設兩個新條件。
5. MCP 新增 `list_wallets`，建立和更新支出的工具接受 `wallet_id`；OpenClaw skill 和對帳 skill 跟著更新。
6. 上線後收掉繞路做法（假商家、手動計入），並設定 SPORT 卡的方案。

## User Stories

1. 我用 Samsung Pay 付款時，交易會記下 Samsung Pay，這樣 SPORT 卡的 3% 方案就能自動計入。
2. 我把 SPORT 卡的預設行動支付設成 Samsung Pay，之後在這張卡新增交易都會自動帶入；用實體卡刷時，我可以改掉或清空。
3. 我在日本用全支付掃 PayPay，記「全支付・PayPay」，商家記真正的店家，例如松本清。
4. 我建方案時可以設定「指定行動支付」：Apple Pay、Google Pay、Samsung Pay、Garmin Pay，同時再設定指定商家（屈臣氏、康是美…），兩者符合其中一個就計入。
5. 我建熊本熊方案時可以設定「排除行動支付」：玉山 Wallet・PayPay。
6. 我可以在設定頁新增、改名、刪除行動支付；刪除前會看到有多少交易和方案用到它。
7. 我在交易列表一眼就能看出哪筆是用什麼行動支付付的。
8. OpenClaw 幫我記 PayPay 收據時，會選對「〇〇・PayPay」。
9. 對帳時，帳單明細上有支付名稱的話，就照帳單修正交易的行動支付。

## Implementation Decisions

### 資料

**`wallets`**

| 欄位 | 說明 |
|---|---|
| `id`, `user_id` | |
| `name` | `varchar(50)`，同一個使用者不能重複（unique `(user_id, name)`） |
| `sort_order` | `int`，清單顯示順序；預建項目依下方順序，新增的放最後 |
| `created_at`, `updated_at` | |

**預建清單**（依顯示順序）：Apple Pay、Google Pay、Samsung Pay、Garmin Pay、LINE Pay、街口支付、全支付、全盈+PAY、台新 Pay+、玉山 Wallet、玉山 Wallet・PayPay、全支付・PayPay、全盈+PAY・PayPay、台新 Pay+・PayPay。

- 現有使用者：migration 時預建（重複執行不會出錯，以 `(user_id, name)` 判斷是否已存在）。
- 新使用者：`auth_service` 建立使用者時預建，和建立使用者在同一個 DB transaction 內。
- 預建清單定義在 domain 層，是一個純資料常數，migration 和註冊共用。
- 不另外建 PayPay 項目（PayPay 是商家端的收款工具）。

**新欄位**

- `transactions.wallet_id uuid null`，FK → `wallets(id)` `ON DELETE SET NULL`。
- `accounts.default_wallet_id uuid null`，FK → `wallets(id)` `ON DELETE SET NULL`。
- 都不回填（SPORT 卡回填是上線後的資料作業，見 issue 08）。

**方案關聯表**（和指定、排除商家同一種形狀）

- `reward_plan_wallets(plan_id, wallet_id)`：指定行動支付。
- `reward_plan_excluded_wallets(plan_id, wallet_id)`：排除行動支付。
- 刪除方案或刪除行動支付時，這兩張表的列都 CASCADE。

**驗證**：交易、帳戶、方案只能引用自己的行動支付，否則回 400，和商家的檢查一樣。行動支付和帳戶之間不做任何限制。

### 計入條件（usecase）

`matchesRewardConditions` 改成：

```
designated =
    沒有指定商家也沒有指定行動支付        → true
    只有指定商家                          → 商家在名單裡
    只有指定行動支付                      → 行動支付在名單裡
    兩者都有                              → 商家在名單裡 OR 行動支付在名單裡
計入 = designated
     AND 商家不在排除商家裡
     AND 行動支付不在排除行動支付裡（沒有行動支付時視為不在）
     AND 地點符合 AND 金額 ≥ 單筆最低金額
```

手動標記仍然優先；`inclusion_mode = manual` 的行為不變。總回饋率和淨回饋率的定義不變，只是計入的結果會跟著改變。

### API

所有回應都沿用 `{ "data": ... }` 包裝。

- `GET /wallets`：依 `sort_order`、`name` 排序。每一項帶 `transaction_count`、`plan_count`，給刪除確認用。
- `POST /wallets` `{ name }`、`PUT /wallets/:id` `{ name }`：名稱重複時回 409。
- `DELETE /wallets/:id`：直接刪除；FK 會把交易和帳戶上的參照清空，方案條件 CASCADE 刪掉。確認提示由前端顯示。
- 交易建立和更新接受 `wallet_id`（送 `null` 代表清空）；交易回應新增 `wallet_id` 和 `wallet: { id, name } | null`（列表也要帶，不能有 N+1）。
- 帳戶建立和更新接受 `default_wallet_id`；帳戶回應新增 `default_wallet_id`。
- 方案建立和更新接受 `wallet_ids`、`excluded_wallet_ids`；方案回應也帶這兩個欄位。複製方案時一起複製。
- 後端**不會**自動帶入帳戶的預設行動支付。帶入是前端表單的行為；API 收到什麼就存什麼。這樣 MCP 和匯入的行為才明確。

### 共同支出建立時的個人交易（2026-11-16 追加）

發票匯入時打開「同時記入共同帳本」，個人交易是由共同支出的建立端點（`CreateSharedExpenseInput` 帶 `payment_account_id`）產生的。所以：

- 共同支出的建立 API 新增選填的 `wallet_id`，只套用在同時建立的**個人交易**上，不存進共同支出本身。共同支出沒有行動支付的概念，partner 那邊照舊用「Partner 付款方式」標籤。
- 沒有 `payment_account_id` 時忽略 `wallet_id`。agent 呼叫時和 `payment_account_id`、`merchant_id`、`personal_category_id` 一樣清空；`create_shared_expense` MCP 工具不加這個參數。
- 擁有者檢查和交易一樣：引用別人的行動支付回 400。
- 前端：`buildInvoiceSharedExpenseInput` 和 `CreateSharedExpenseInput` 新增 `wallet_id`。發票匯入表單打開共同帳本開關時，**不再隱藏或提示**行動支付欄位，照常帶入帳戶預設值並送出。一般的共同支出表單（有選入帳帳戶的情況）這次不加，等需要時再做。

### 帳戶更新的擁有者檢查（2026-11-16 追加，既有漏洞）

`AccountHandler.UpdateAccount` 沒有檢查帳戶是不是呼叫者的，任何登入使用者都能改別人的帳戶。修正方式：找不到帳戶或帳戶不是自己的，一律回 404，不洩漏帳戶是否存在。順便檢查帳戶的其他寫入端點（刪除、封存、調整餘額等）有沒有同樣的問題，一起修，並補上 handler 測試。之前記下的「交易可掛別人的 category_id」「建交易可帶別人的 invoice_id」不在這次範圍。

### Agent scope 與 MCP

- `list_wallets` 需要 `account:read`（行動支付和帳戶一樣，是記帳時要查的參考資料）。不開放 agent 新增或刪除行動支付。
- `create_expense`、`update_agent_expense` 新增選填的 `wallet_id`。工具說明要寫清楚：「掃 PayPay 時選『〇〇・PayPay』；用實體卡刷的話就不要填」。agent 不會自動帶入帳戶預設，要由 agent 自己決定。
- 讀取交易的工具（`find_similar_transactions` 等）回傳 `wallet` 名稱。

### `@zenbill/shared`

- 型別：`Wallet`；`Transaction.wallet_id`、`Transaction.wallet`；`Account.default_wallet_id`；`RewardPlan.wallet_ids`、`RewardPlan.excluded_wallet_ids`。
- hooks：`useWallets`、`useCreateWallet`、`useUpdateWallet`、`useDeleteWallet`。mutation 後要 invalidate wallets、transactions、accounts、reward plans 和進度相關的 query。
- 表單 helper：`resolveWalletOnAccountChange(prevAccount, nextAccount, current, touched)`。如果使用者還沒手動改過，就換成新帳戶的預設值；改過就保留原本的選擇。App 和 Web 共用，要有單元測試。

### 前端（App 和 Web）

- **設定頁「行動支付」**：顯示清單，可以新增和改名；刪除前顯示「有 N 筆交易、M 條方案用到，刪除後交易的行動支付會清空、方案條件會移除」。
- **交易表單**（新增、編輯、發票匯入）：在帳戶下方新增「行動支付」欄位。新增時帶入帳戶的預設值；選單第一項是「無」；換帳戶時依 helper 處理。編輯既有交易時不會自動帶入。
- **交易列表與詳情**：有行動支付時，在金額旁邊顯示小標籤（名稱太長就截斷）；沒有就不顯示。
- **帳戶表單**：新增「預設行動支付」欄位，可以選「無」。
- **方案表單**：在指定商家下方新增「指定行動支付」多選、在排除商家下方新增「排除行動支付」多選。兩者都有設定時，顯示提示文字：「指定商家與指定行動支付符合其一即計入」。
- **方案明細**：不計入的交易，原因要顯示和行動支付相關的說明（如果現有 UI 有顯示原因的話）。

### Skill 與文件

- `zenbill-receipt-import`（`~/.openclaw/agents/{secretary,life-capybara}/agent/workshop-skills/`）：PayPay 截圖 → 記錄時帶 `wallet_id` 指向「〇〇・PayPay」，商家記真正的店家，不再用「PayPay（玉山 Wallet）」這個假商家；扣款帳戶的規則不變（全支付、全盈+PAY 扣國泰世華銀行，玉山 Wallet 記在熊本熊卡）。OpenClaw toolFilter 加上 `list_wallets`，然後 `openclaw gateway restart`。
- `credit-card-statement-reconcile`：帳單明細上有支付名稱時（例如永豐的 Apple Pay／Samsung Pay 字樣、Google Pay 的「G-」前綴），就填上或修正交易的 `wallet_id`；帳單明細沒有支付名稱、但交易有填加碼用的行動支付時，要提醒使用者「銀行可能不認這筆加碼」。

## Testing Decisions

只測外部行為，不測實作細節。

- **domain**：預建清單的內容和順序；計入條件的純函式要涵蓋表格中的所有組合（沒有指定、只有商家、只有行動支付、兩者 OR、排除行動支付、交易沒有行動支付但方案有排除）。
- **usecase**：方案進度使用既有的 fake repo 模式，測 SPORT 情境（Samsung Pay 在一般商家計入；屈臣氏用實體卡也計入；其他實體卡交易不計入）和熊本熊情境（玉山 Wallet・PayPay 被排除）。
- **repository**（整合測試，**先確認連到 5435**，不然會被靜默跳過）：建立和讀取 wallets、unique 衝突、刪除時交易和帳戶的參照被 SET NULL、方案關聯 CASCADE、交易列表一次就帶出 wallet；migration 預建可以重複執行。
- **handler**：不能引用別人的行動支付、409、null 代表清空。
- **shared**：`resolveWalletOnAccountChange` 單元測試。
- **MCP**：`create_expense` 帶 `wallet_id` 的 request 形狀。
- 品質檢查：`go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`；app 用 `expo export` 驗證（`tsc` 的 baseline 本來就壞了）。

## Out of Scope

- 依行動支付篩選交易。
- 合併行動支付。
- 結算（settle）共同支出產生的個人交易、autopay、股票交易帶行動支付。
- 後端自動帶入帳戶的預設行動支付。
- 行動支付和帳戶的綁定驗證（例如「全支付只能扣國泰」）。
- 「錢包＋掃碼對象」兩欄式模型（Q8' 的 b 選項）。等出現「任何錢包掃 PayPay 都加碼」這種活動時再考慮。
- 11/20 出發前上線。這段期間沿用假商家的做法。

## Further Notes

- **上線後的資料作業**（issue 08，HITL）：
  1. 「玉山 Wallet 3.5%」改成指定行動支付「玉山 Wallet・PayPay」，移除原本的指定商家。
  2. 熊本熊的兩條方案，排除商家「PayPay（玉山 Wallet）」改成排除行動支付「玉山 Wallet・PayPay」。
  3. 「全支付 3.5%」、「全盈+PAY 5.5%」、「台新 Pay+ 3.8%」（gogo 卡）改成 `auto`，指定行動支付分別是「全支付・PayPay」、「全盈+PAY・PayPay」、「台新 Pay+・PayPay」，備註要跟著更新。
  4. 把日本行程中用假商家記的交易改成真正的店家加上行動支付（2026-11-16 時這個商家還沒有交易），然後刪除假商家。
  5. SPORT 卡：只回填**本期**（自然月 2026-11）的 EXPENSE 成 Samsung Pay，清單先給使用者確認再寫入；接著回到原本的需求，討論並設定 SPORT 的方案（基本 1%、運動獎勵 +1% 是否要建、指定支付或通路 +3% 上限 300）。
  - prod 拿不到 session JWT，所以這些是直寫 DB 的作業。只改方案、關聯表和交易的 `merchant_id`、`wallet_id`，**不碰金額**，所以不影響 balance。
- 部署前要記得：四個 repo 是分開的，push master 會自動部署並發布 APK；hook 打包的是主目錄的 working tree；push 前先跑 `df`。
