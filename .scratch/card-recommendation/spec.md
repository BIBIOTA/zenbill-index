---
title: 刷卡建議（查某個商家用哪張卡 × 哪個行動支付回饋最好）
labels: [ready-for-agent]
status: open
created: 2026-11-16
---

# 刷卡建議

> 詞彙依循 `CONTEXT.md`：「刷卡建議」「付款組合」（回饋方案一節），以及「回饋方案」「同一張卡」「剩餘可刷」「封頂」「計入模式」「指定條件」「消費國家」「行動支付」。本 spec 由 2026-11-16 的 grilling（Q1–Q22）整理而成。

## Problem Statement

回饋方案已經建好了（含指定／排除商家、指定／排除行動支付、地點、單筆門檻、上限），但這些資料只能從「這張卡」的角度看：每條方案的進度、每張卡的總回饋率。站在店門口要決定「這家店用哪張卡、要不要用 Apple Pay／LINE Pay」，只能一張一張卡去翻方案，還要自己記哪條已經封頂。

## Solution

一個「刷哪張？」查詢頁：選商家（或輸入文字）、確認消費國家、選填金額，就列出每個**付款組合**依「現在刷這一筆的預估回饋」排序的結果。完全從現有回饋方案反查，不新增規則資料，不寫入任何東西。後端一支 API，App 和 Web 共用。

## User Stories

1. 我在全聯門口打開 App 的「刷哪張？」，搜尋「全聯」，就看到第一名是哪張卡、要不要用行動支付，以及大約幾 %。
2. 我輸入 NT$1,200，排名會考慮單筆門檻和剩餘可刷：某張卡的加碼只剩 NT$300 可刷時，只算那一段，並標「部分封頂」。
3. 已經封頂的方案不會讓那張卡排在前面；展開那一列時，它顯示成灰色的「已封頂」。
4. 某個商家的預設國家是 JP，查詢時國家自動帶 JP；我在台灣的分店查詢時，可以切回 TW。
5. 我有 10 個行動支付，但某張卡用 Apple Pay 和實體卡回饋一樣時，只會看到一列，並註明「Apple Pay、Samsung Pay 等同」。
6. 某條方案是手動計入時，結果會標「需手動計入」，提醒我刷完要去勾。
7. 我查一間還沒建成商家的店時，可以直接用輸入的文字查，結果只套用不限商家的方案。
8. 海外商家的結果會加註「海外交易可能另收服務費」。

## Implementation Decisions

### 演算法（domain 純函式）

輸入：使用者的所有方案（含關聯）、帳戶（排除已封存）、行動支付清單、`merchant_id`（可為 nil）、消費國家、選填金額與幣別、今天、每條方案在今天所屬計算期間的計入消費（由 usecase 提供）、匯率。

1. 方案篩選：`ValidOn(today)`。
2. 帳戶分組：用 `CardGroup` 的連鎖合併規則把有效方案的帳戶分成「同一張卡」。沒有任何有效方案的帳戶不列。
3. 付款組合：每張卡 × （使用者每個行動支付 + 「無」）。
4. 每個組合 × 每條該卡的方案，用 `MatchesConditions`（`RewardConditionInput{MerchantID, WalletID, Country, CountryKnown, Amount}`）判斷：
   - **有金額**：金額換算成方案的計算幣別（匯率快照 `RateOn(today)`），照常判斷單筆門檻；回饋 = `min(金額, 剩餘可刷) × 回饋率`，無條件捨去；沒有上限時就不限。剩餘可刷 < 金額 → 標「部分封頂」。剩餘可刷 ≤ 0 → 已封頂，回饋 0。
   - **沒金額**：門檻不擋（`Amount` 傳 +∞ 或門檻值），只加註「需單筆滿 X」；已封頂的方案回饋率算 0；結果以回饋率排序。
   - 手動計入的方案：條件符合就計入，標「需手動計入」。
5. 一個組合的回饋 = 所有計入方案相加（同卡方案一律疊加）；點數以 1 點 1 元計。有金額時，顯示金額用輸入幣別（換算回來）加上 %。
6. 收合：同一張卡裡，行動支付組合的「計入方案集合與各自回饋」（**忽略已封頂的方案**，因為它們回饋 0）和「無」那一列相同時，收進「無」那一列的 `equivalent_wallets`。這條是用 dev 真實資料驗證時補上的：SPORT 的 3% 已封頂時，四個行動支付原本各佔一列，顯示一樣的 1%。
7. 排序：回饋（或回饋率）由高到低；同分時依帳戶的排序或名稱。回饋為 0 的組合放最後，前端摺疊。
8. 國家：`country` 參數優先，否則取商家的預設國家，再否則 TW（對應消費國家判定的前兩步，查詢時沒有交易和帳戶可以推）。非 TW 時回傳 `overseas_fee_notice: true`。

### API

`GET /api/v1/reward-recommendations`。只開放給登入的使用者，**不**加進 `AgentScopePolicy`（MCP 不在這次範圍；要開放時要一併改 `TestRouter_Agent_DefaultDenyCoversRoutesTheHarnessNeverRegistered`）。

| 參數 | 說明 |
|---|---|
| `merchant_id` | 選填。必須是自己的商家，不然回 404 |
| `q` | 沒有 `merchant_id` 時的自由文字，只回顯在結果上 |
| `country` | 選填，ISO 3166-1 alpha-2 |
| `amount`, `currency` | 選填；有 `amount` 時 `currency` 必填，否則 400 |

回應：`{ country, overseas, amount, currency, combos: [{ account_ids, card_label, wallet ({id,name} | null = 實體卡), equivalent_wallets[{id,name}], reward_amount, reward_rate, plans: [{ plan_id, name, rate, unit_label, currency, status: counted|partially_capped|capped, reward, remaining_spend, min_single_amount_note, needs_manual_mark }] }] }`。只列出符合條件的方案。`card_label` 是組內帳戶名稱的共同前綴（沒有就用「／」串起來）；前端顯示時再套 `cardBaseName`，和其他畫面的卡名一致。

### usecase

`RewardRecommendationService`（或掛在 `RewardProgressService` 上）重用 `newRun` 那套讀取方案、交易、計入消費、匯率的路徑，取得每條有效方案**今天所屬計算期間**的計入消費，再呼叫 domain 純函式。不另外寫一套計入邏輯。

### `@zenbill/shared`

型別 `RewardRecommendation`、`RewardRecommendationCombo`；hook `useRewardRecommendations(params)`；格式化 helper 沿用既有回饋 % 格式。

### 前端（App 和 Web）

- 查詢頁：商家搜尋（沿用既有商家選擇器，加上「用『xxx』查」選項）、國家選擇（預設帶商家的預設國家）、金額與幣別（幣別預設依國家：TW→TWD、JP→JPY，其他選帳戶主幣別）。
- 結果：排序清單；每列顯示卡名 + 行動支付（或「實體卡」）、回饋金額或 %、等同的行動支付；可以展開看方案明細（已封頂灰色、部分封頂、需手動計入、門檻加註、剩餘可刷）。0 回饋的組合摺疊在「其他」。海外時顯示服務費提醒。
- 入口：回饋方案列表頂部的「刷哪張？」按鈕；「更多」頁的一個項目。App 是主要場景。

## Testing Decisions

只測外部行為。

- **domain**（表格測試，核心）：不限方案對任何商家生效；只限行動支付的方案；指定商家 OR 指定行動支付；排除行動支付讓該組合降級；已封頂方案回饋 0；部分封頂只算剩餘可刷；沒金額時門檻只加註；有金額未達門檻不計入；手動計入有標註；跨幣別換算（日幣金額 × 台幣方案）；同一張卡連鎖合併；等同行動支付收合；過期方案和封存帳戶不出現；`merchant_id` nil 時指定商家方案一律不符合；排序與同分規則。
- **usecase**：用既有的 fake repo 模式，測某條方案本期已刷一部分時，剩餘可刷算對（計入消費來自既有路徑）。
- **handler**：別人的商家回 404；有 `amount` 沒 `currency` 回 400；scope。
- 品質檢查：`go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`（跑不動就用 `go vet`）；app 用 `expo export` 驗證。

## Out of Scope

- 商家詳細頁的建議區塊、新增交易時的提示（之後重用同一支 API）。
- 估算國外交易服務費、淨回饋排名。
- 商家實際收哪些支付工具。
- 選擇今天以外的日期。
- 模擬銀行的擇一或優先順序（與回饋方案一致，一律疊加）。
- MCP tool／OpenClaw skill（之後要的話，再開一個 issue 包 API）。

## Further Notes

- 部署照舊：四個 repo 分開，push master 會自動部署並發布 APK；hook 打包的是主目錄的 working tree；push 前先跑 `df`。
