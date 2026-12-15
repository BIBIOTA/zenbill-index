---
title: 總回饋率（同一張卡在一段日期內的預估總回饋、消費、毛／淨回饋率）
labels: [ready-for-agent]
status: open
created: 2026-11-15
---

# 總回饋率

> 延伸 `spec.md`（回饋方案與封頂追蹤，已於 2026-11-15 上線）。詞彙依循 `CONTEXT.md`「回饋方案」一節新增的**同一張卡**、**總回饋率**、**淨回饋率**。本 spec 由 2026-11-15 的 grilling（Q1–Q18）整理而成。

## Problem Statement

回饋方案上線後，使用者看得到每條方案各自「還能刷多少」，但回答不了「這張卡這趟旅行實際換回多少」。銀行的回饋是「基本 + 加碼」疊加，加碼有上限，另外還要付 1.5% 國外交易服務費；文宣寫 11%，實際可能只有 5%。

原 spec 把「總回饋加總」列為 Out of Scope。現在 prod 的方案已經把基本回饋與加碼拆成獨立方案並視為疊加（熊本熊 2.5% + 指定店加碼 6%、uniopen 3% + 加碼 8%），所以相加是正確的。

## Solution

帳戶頁「回饋進度」區塊最下方新增一列**總回饋率**：選一段日期，顯示同一張卡的預估總回饋、消費、毛回饋率、扣手續費後的淨回饋率，可展開看每條方案的貢獻。MCP 新增對應工具讓 OpenClaw agent 查詢。

## User Stories

1. 作為使用者，我想在帳戶頁看到這張卡本期的預估總回饋和回饋率。
2. 作為使用者，我想自訂起訖日（例如旅行的 11/20～11/26），看那幾天的總回饋率。
3. 作為多幣別卡的使用者，我想讓台幣和日幣帳戶合併計算，從哪個帳戶頁看都是同一個數字。
4. 作為使用者，我想同時看到毛回饋率和扣掉國外交易服務費後的淨回饋率。
5. 作為使用者，我想切換「只看海外消費」，避免旅行期間的國內自動扣款把回饋率拉低。
6. 作為使用者，我想展開看每條方案在這段日期各貢獻多少回饋，數字不對時能查是哪一條。
7. 作為使用者，回國後查旅行期間時，當時有效但現在已過期的方案（CUBE 秋日遊）仍要算進去。
8. 作為掃碼支付的使用者，我在國泰世華銀行帳戶上看到的回饋率只針對有計入的掃碼消費，不被房租和轉帳稀釋。
9. 作為使用者，我想問 agent「熊本熊這幾天回饋率多少」。

## Implementation Decisions

### 同一張卡

`CardGroup(account)`：以「帳戶—方案」為邊的連通分量。A、B 共用方案一，B、C 共用方案二 → {A, B, C}。帳戶沒有任何方案時沒有 card group，API 回 `data: null`，UI 不顯示。

納入的方案：掛在組內任一帳戶、且**有效期間與查詢區間重疊**的方案（不看今天是否過期；與 `GET /accounts/:id/reward-progress` 的「有效方案」定義不同）。連通分量也用這個方案集合來算。

### 計算（usecase，domain 放純函式）

輸入：帳戶、`from`、`to`（含頭含尾）、`scope`（`all` | `overseas`）、今天。

1. **每條方案的區間內回饋**
   - 列出方案與 `[from, to]` 重疊的每個計算期間（沿用進度 usecase 的期間規則，含 `billing_period_deferred` 與有效期間交集）。
   - 每個期間取**整期**的計入交易，依 `occurred_at`（同時刻再依 `created_at`、`id`）排序，逐筆累計換算後金額。
   - 逐筆回饋 = `floor(累計後 × rate) − floor(累計前 × rate)`，兩個 floor 都先以上限封頂。這樣逐筆相加等於整期的 `estimated_reward`，封頂後的交易為 0。
   - 只把**歸屬日落在 `[from, to]`** 的交易的回饋加總。歸屬日是交易發生日（遞延交易仍用發生日判斷是否在區間內，但它屬於哪一期照既有規則）。
   - `scope = overseas` 時，只加總 `IsOverseasSpending` 的交易；累計順序仍用整期所有計入交易（封頂位置不因篩選而變）。
2. **預估總回饋** = 各方案區間內回饋相加。`unit_label` 不同也相加（1 點 = 1 元），回應標示 `includes_points`。
3. **消費（分母）**
   - 一般：組內帳戶在 `[from, to]` 的所有 EXPENSE，換算到彙總幣別；排除商家為「國外交易服務費」者；`scope = overseas` 時只算海外。
   - 組內納入的方案**全部**是 `inclusion_mode = manual` 時：只算至少被一條方案計入的 EXPENSE，回應 `spend_basis = "qualifying"`（否則 `"all"`）。
4. **手續費** = 組內帳戶在 `[from, to]`、商家名稱為「國外交易服務費」的 EXPENSE 加總，**不受 scope 影響**。
5. `gross_rate = total_reward / spend`、`net_rate = (total_reward − fees) / spend`；`spend = 0` 時兩者為 null。
6. **幣別**：納入方案的 `currency` 全相同時，以該幣別出一組數字。不同時，依幣別分組各出一組（分母與手續費各自換算到該組幣別），不相加。
7. 不扣退款，回應 `excludes_refunds = true`。

「國外交易服務費」以商家名稱比對，和方案表單預設排除的規則相同；抽成共用常數。

### API

`GET /accounts/:id/reward-summary?from=YYYY-MM-DD&to=YYYY-MM-DD&scope=all|overseas`

- `from`、`to` 省略時用預設區間：CREDIT 且有 `closing_day` → 目前帳單週期；否則當月。回應帶實際使用的 `from`、`to`。
- `period=current|previous` 可代替 `from`/`to`（上一期：上一個帳單週期或上個月）。
- `to < from`、區間超過 366 天、日期格式錯 → 400；帳戶不存在或非本人 → 404。
- 註冊在 `/:id` 通用路由之前；加入 `AgentScopePolicy` 的 `reward:read`。

回應（`data`；沒有 card group 時為 `null`）：

```json
{
  "from": "2026-11-20", "to": "2026-11-26", "scope": "all",
  "account_ids": ["…", "…"],
  "groups": [
    {
      "currency": "TWD",
      "total_reward": 272,
      "spend": 3201,
      "spend_basis": "all",
      "fees": 48,
      "gross_rate": 0.084973,
      "net_rate": 0.069978,
      "converted": true,
      "includes_points": false,
      "plans": [
        { "plan_id": "…", "name": "熊本熊日本 2.5%", "unit_label": "元", "reward": 80, "qualifying_spend": 3201, "capped_in_range": false }
      ]
    }
  ],
  "excludes_refunds": true
}
```

`capped_in_range`：區間內有任何一期在區間結束前已封頂。

### `@zenbill/shared`

- 型別、`useAccountRewardSummary(accountId, { from, to, period, scope })`；query key 放在 `['accounts', 'reward-progress', 'summary', …]` 底下，沿用既有 invalidation。
- 格式化：回饋率百分比（小數 1 位）、「預估總回饋 ≈NT$272」「消費 NT$3,201」「回饋率 8.5%，扣手續費後 7.0%」「僅計入消費」「含點數，1 點以 1 元計」。

### 前端（App 和 Web）

回饋進度區塊最下方一列，沒有 card group 時不顯示：

- 快捷鍵「本期／上一期／自訂」，自訂跳出起訖日選擇器；與區塊上方的期間切換**各自獨立**。
- 切換「全部消費／只看海外消費」，預設全部。
- 主數字：毛回饋率；次要：淨回饋率、預估總回饋、消費。
- 可展開：每條方案的回饋與計入消費，封頂的標示「已封頂」。
- 多幣別分組時每組一列。
- 註記：「未扣除退款」；`spend_basis = qualifying` 時「僅計入消費」；`includes_points` 時「含點數」。

總覽不顯示。

### MCP

`get_reward_summary(account_id, from?, to?, period?, scope?)`：回傳上述數字與各方案明細，輸出精簡。沿用 `reward:read`，不需重簽 token；要把工具名加進 `~/.openclaw/openclaw.json` 的 zenbill `toolFilter`，並在 `zenbill-receipt-import` skill 的「Reporting progress」補一行。

## Testing Decisions

- **domain／usecase（fake repos）**
  - 逐筆回饋相加等於整期 `estimated_reward`；封頂前後的交易分到的回饋。
  - 區間只涵蓋一期的後半：前半已刷到封頂 → 區間內回饋為 0。
  - 區間跨兩個自然月、跨兩個帳單週期。
  - 基本 + 加碼兩條方案相加。
  - 已過期但與區間重疊的方案有算；不重疊的沒算。
  - card group 連鎖合併；無方案 → null。
  - 分母含未計入消費、排除國外交易服務費、不含 TRANSFER／INCOME。
  - 全手動方案 → `spend_basis = qualifying`。
  - `scope = overseas`：分子分母都只算海外，手續費不變，封頂位置不變。
  - 多幣別方案分組。
  - `spend = 0` → rate null。
- **handler**：預設區間（CREDIT／非 CREDIT）、`period`、驗證錯誤、別人的帳戶 404、agent `reward:read` 可用。
- **shared**：格式化。
- **UI** 以 build／`expo export` 驗證，上線前在 dev 用真實資料對一次手算。
- **整合驗收**：dev 上建「基本 + 加碼」兩條方案，手算一段跨期區間，與 API 數字一致。

## Out of Scope

- 每筆交易各拿到多少回饋的明細。
- 總覽顯示回饋率。
- 退款扣回、與帳單實際入帳回饋對沖。
- 全支付「每週上限」這類週期。
- 跨卡比較、推薦刷哪張。

## Further Notes

- 不趕 2026-11-20 出發前上線；回國前完成，對帳時使用（grilling Q18）。
- 計算全在查詢時進行，沒有 schema 變更，也不需要 migration。
- 已知不準之處，寫進 UI 註記或文件：uniopen 線上消費（2%）會被當成實體計算，需手動排除；全支付單筆上限無法表達。
