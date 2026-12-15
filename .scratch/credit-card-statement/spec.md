---
title: 信用卡帳單與應繳總額（帳單資料、確定／預估、帳戶頁待繳、自動扣款、匯入 skill）
labels: [ready-for-agent]
status: ready
created: 2026-10-23
---

# 信用卡帳單與應繳總額

> 詞彙依循 `CONTEXT.md`「信用卡帳單」一節（帳單、應繳總額、本期消費、確定 vs 預估、結轉）。決策背景見 `docs/adr/0002-credit-card-amount-due-follows-bank-statement.md`。

## Problem Statement

「這張卡要繳多少」目前有三種算法，而且都對不上銀行帳單：

| 位置 | 目前算法 |
|---|---|
| 總覽「信用卡待繳」`amount_due` | 上期週期的淨消費（`credit_card_due_service.go`） |
| 帳戶頁「繳卡費」預設金額 | **目前檢視週期**的本期支出，預設是還沒結帳的這一期（`app/app/accounts/[id].tsx`、`frontend/src/pages/AccountDetailPage.tsx`） |
| 自動扣款 | 整個 `-accounts.balance`，連結帳日後的新消費也一起繳（`autopay_service.go`） |

對不上的原因：

1. 沒有上期結轉：上期沒繳清或溢繳的部分，不會帶到下一期。
2. ZenBill 以消費日切期，銀行以入帳日切期（2026-07-20 已決定不改）。
3. 漏記、記錯的交易沒有任何訊號會提醒使用者。
4. 結帳日前提前繳的錢不算已繳（已知限制）。
5. 自動扣款繳了太多，下一期的「已繳」也會跟著算錯。

## Solution

1. 新增**帳單**資料。有帳單時，應繳總額以帳單為準（確定）；沒有時用 `本期消費 + 結轉` 計算（預估）。
2. 後端用同一個 usecase 計算應繳總額、已繳、剩餘，總覽、帳戶頁、繳卡費、自動扣款全部用它。
3. 帳戶頁分成兩個區塊：固定的「待繳」區塊，以及維持「本期消費」的週期導覽器。已結帳的期數可以看到銀行應繳和差額，也可以手動填寫或修改帳單。
4. 新增專案 skill `credit-card-statement-import`，從 Gmail 電子帳單抽出欄位，經使用者確認後寫入帳單表。
5. 上線後，每張卡回補最近 2 期帳單。

## User Stories

### 應繳總額

1. 作為使用者，我想在總覽看到的應繳金額和銀行帳單的「本期應繳總額」一樣，包含上期沒繳清的部分、扣掉溢繳。
2. 作為使用者，帳單還沒匯入時，我想看到 ZenBill 算的預估金額，旁邊標示「預估」，這樣我知道它還沒和銀行核對過。
3. 作為使用者，我想在結帳日前提前繳款時，這筆錢會反映在下一期的應繳上，而不是被當成沒繳。
4. 作為啟用自動扣款的使用者，我想自動扣款只繳帳單金額，而不是連這期剛刷的消費一起繳掉。

### 帳戶頁

5. 作為使用者，我想在帳戶頁一眼看到「最近一期要繳多少、已繳多少、還剩多少、何時繳」，不受週期導覽器目前停在哪一期影響。
6. 作為使用者，我想按「繳卡費」時，預設金額是剩餘未繳，日期是繳款日。
7. 作為使用者，我想在週期導覽器看到每一期的本期消費，切到已結帳的期數時還能看到銀行應繳和差額。
8. 作為使用者，差額不為 0 時，我想看到提示，知道這期可能有漏記或記錯，要去對帳。
9. 作為使用者，沒有電子帳單的卡，或匯入的數字有錯時，我想在手機上直接填寫或修改應繳總額、最低應繳、繳款日，也可以刪除帳單。

### 匯入

10. 作為使用者，我想說「匯入 10 月的信用卡帳單」，skill 就去 Gmail 找出各卡帳單、問我密碼、列出抽到的欄位讓我確認，再寫入。
11. 作為使用者，我想在 reconcile 對帳結束後，順便把這期帳單存起來。
12. 作為有多幣別卡的使用者，我想台幣和日幣的應繳分別存到 ZenBill 對應的帳戶。

## Implementation Decisions

### 資料：`credit_card_statements`

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid | 和 `accounts` 一致的擁有者欄位 |
| `account_id` | uuid FK → accounts | 必須是 `type = CREDIT` |
| `cycle_end` | date | ZenBill 依 `closing_day` 算出的週期結束日，**不是**銀行印的結帳日 |
| `amount_due` | decimal | 必填。本期應繳總額，儲存值（同 `transactions.amount` 的精度規則） |
| `minimum_due` | decimal null | 最低應繳 |
| `due_date` | date null | 銀行印的繳款截止日。有值時覆蓋 `payment_due_day` 推算出來的日期 |
| `statement_date` | date null | 銀行印的結帳日，只用來顯示 |
| `previous_balance` | decimal null | 帳單上的上期應繳 |
| `payments_credited` | decimal null | 帳單上的已繳／已入帳 |
| `new_charges` | decimal null | 帳單上的本期新增 |
| `source` | text | `manual` / `skill` |
| `note` | text null | |
| `created_at` / `updated_at` | timestamptz | |

- 唯一鍵 `(account_id, cycle_end)`。
- migration 放在 `backend/migrations/`，命名沿用 `YYYYMMDD_create_credit_card_statements.sql`。
- 不存逐筆明細（逐筆比對仍然是 `credit-card-statement-reconcile` 的工作）。
- 不牽動 `accounts.balance`，寫入不需要和 `transactions` 放在同一個 DB transaction。
- domain entity 放在 `backend/internal/domain/`，不 import GORM。

### 計算：應繳總額（usecase）

把 `CreditCardDueService` 擴充（或抽出一個 `StatementService`），對「某張卡的某一期 N」算出：

- `cycle_net`：本期消費。沿用 `cycleNetAmountDue`，套用延到下期，TRANSFER 不計入。
- `paid(N)`：週期 N 繳款期間（`cycle_end(N)` 次日 00:00 到 `cycle_end(N+1)` 23:59:59）轉入該卡的 TRANSFER 加總。沿用 `SumTransfersIntoAccount`。
- `carryover(N)`：前一期 N−1 有帳單時 = `statement(N−1).amount_due − paid(N−1)`；沒有時 = 0。**不遞迴**，也就是說不會拿 N−1 的預估再往回推。
- `estimated(N) = cycle_net(N) + carryover(N)`。
- `amount_due(N)`：有 `statement(N)` 時用帳單數字（`amount_due_source = "statement"`），沒有時用 `estimated(N)`（`amount_due_source = "estimate"`）。
- `remaining(N) = amount_due(N) − paid(N)`。
- `due_date(N)`：`statement(N).due_date`；沒有時用 `PaymentDueDateAt`。
- `diff(N)`：有帳單時 = `statement(N).amount_due − estimated(N)`，沒有時為 null。

推論出來的效果：結帳日前提前繳的錢，會落在 `paid(N−1)` 的期間，讓 `carryover(N)` 變小或變負，所以會反映在第 N 期的預估上，和銀行的記法一致。舊 spec 裡「結帳日前的提前繳款不計入」這個已知限制，在前一期有帳單時就不再存在。

### API

- `GET /accounts/credit-card-dues`（既有）：
  - 顯示期間改用 `due_date(N)`，也就是有帳單時用帳單的繳款日。
  - `amount_due` 改成應繳總額。應繳 ≤ 0 仍然不回傳。
  - 新增欄位 `amount_due_source`（`statement` / `estimate`）、`minimum_due`（nullable）。
- `GET /accounts/:id/statements/:cycle_end`：回傳該期的 `cycle_start`、`cycle_end`、`due_date`、`cycle_net`、`carryover`、`estimated_amount_due`、`amount_due`、`amount_due_source`、`amount_paid`、`remaining`、`diff`，以及 `statement`（帳單原始欄位，沒有帳單時為 null）。帳戶頁的待繳區塊和週期導覽器都用這個 API。
  - `cycle_end` 不是該卡合法的週期結束日時回 400。
  - 還沒結帳的這一期也可以查，但前端只用它的 `cycle_net`。
- `PUT /accounts/:id/statements/:cycle_end`：upsert，body 至少要有 `amount_due`，`source` 由後端固定為 `manual`。
- `DELETE /accounts/:id/statements/:cycle_end`。
- 路由要註冊在 `/:id` 相關的通用路由之前（參考 `credit-card-dues` 的作法與測試）。只能存取自己的卡；非 CREDIT 帳戶回 400。

### 自動扣款

- 觸發日不變（`FindCreditCardsDueToday` 依 `payment_due_day`）。
- 金額改成最近一期已結帳的 `remaining`。有帳單就用帳單數字，沒有就用預估。`remaining ≤ 0` 就跳過。
- 不再看 `balance >= 0`。

### `@zenbill/shared`

- 型別：`CreditCardDue` 加上 `amount_due_source`、`minimum_due`；新增 `CreditCardStatementView`（GET 回應）和 `CreditCardStatementInput`。
- hook：`useCreditCardStatement(accountId, cycleEnd)`、`useUpsertCreditCardStatement()`、`useDeleteCreditCardStatement()`。寫入成功後 invalidate 該卡的 statement query 和 `credit-card-dues`。
- `computeCycleNetAmountDue` 保留給本期消費使用。函式名稱可以另外加別名 `computeCycleSpending`，但這次不強制改名。

### 前端（App + Web）

- **總覽待繳卡片**：`amount_due_source = estimate` 時，金額旁顯示「預估」標籤，其他不變。
- **帳戶頁「待繳」區塊**（只有 CREDIT 且有 `closing_day` 的卡才顯示，不跟著週期導覽器切換）：
  - 取最近一期已結帳的那期：應繳（加上確定或預估標示）、已繳、剩餘、繳款日、最低應繳（有值時）。
  - 「繳卡費」按鈕移到這裡。預設金額 = `remaining`（> 0 才帶），日期 = `due_date`，來源帳戶沿用 `auto_pay_from_id` 的邏輯。
  - 今天不在「結帳日次日到繳款日」之間時，收合成一行（例如「上期 $12,345 已繳清」或「下次結帳 11/16」）。
- **週期導覽器**：
  - 「本期支出」改名為「本期消費」，數字不變。
  - 已結帳的期數多顯示一列「銀行應繳 $X（差額 ±$Y）」；沒有帳單時顯示「尚未填寫帳單」。旁邊有「填寫／修改帳單」的入口，可以填應繳總額、最低應繳、繳款日，也可以刪除。
  - `diff ≠ 0` 時用醒目色標示，並提示「可能有漏記或記錯，建議對帳」。
- App 和 Web 的行為一致。

### Skill：`credit-card-statement-import`

位置 `.claude/skills/credit-card-statement-import/`。

1. 確認月份和範圍（某一張卡，或「這個月所有有電子帳單的卡」）。
2. 找信、判定密碼規則、問使用者密碼、解密：和 `credit-card-statement-reconcile` 的 Step 2–5 相同。把這段抽成共用說明（例如 `.claude/skills/credit-card-statement-reconcile/fetch-statement.md`，或 script），兩個 skill 都引用，不要複製一份。
3. 從 PDF 抽出 `amount_due`（必要），以及能找到的 `minimum_due`、`due_date`、`statement_date`、`previous_balance`、`payments_credited`、`new_charges`。多幣別帳單要分幣別抽取。
4. 依照 `statement_date` 和該帳戶的 `closing_day`，找出對應的 ZenBill `cycle_end`：取 `statement_date` 當天或之前最近的 ZenBill 週期結束日。如果兩者相差超過 7 天，要停下來問使用者。
5. 把每張卡要寫入的欄位和對應的 `cycle_end` 列成表格給使用者確認，確認後才寫入。
6. 直寫 `zenbill_prod`：`INSERT … ON CONFLICT (account_id, cycle_end) DO UPDATE`，`source = 'skill'`。寫入前先驗證 DB_NAME（同 reconcile skill）。帳單表不牽動 balance，不需要補差額。
7. 寫完後，對每張卡印出 `amount_due` 和 ZenBill 預估的差額。差額不為 0 時，建議接著跑 reconcile。
8. 密碼只用於當次解密，不能寫入檔案或 log。
9. **整合帳單**（一家銀行把多張卡放在同一份帳單，只印一個應繳總額）：每張卡各存一列，`amount_due` = 該卡在帳單上的本期新增小計。寫入前驗證「各卡小計加總 = 帳單應繳總額」；不相等（銀行層級有結轉或溢繳）時停下來，讓使用者決定差額放在哪張卡。`note` 註明「整合帳單，總額 $X」。（2026-10-23 使用者決定，Q16 選 a）
10. upsert 是**整列取代**，與 `PUT` API 一致：沒抽到的選填欄位寫成 null，不保留舊值。

`credit-card-statement-reconcile` 結束時，多一步「要不要把這期帳單存起來？」，同意的話走第 3–7 步。

### 回補

上線後，用 skill 匯入每張有電子帳單的卡最近 2 期帳單（2026-09、2026-10 帳單）。

## Testing Decisions

只驗證外部行為：給定交易、帳單和日期，算出來的數字是什麼。

- **應繳計算 usecase**（fake repos）：
  - 沒有任何帳單：`amount_due = cycle_net`，`source = estimate`，結轉為 0（等同現在的行為）。
  - 有本期帳單：`amount_due` = 帳單數字，`diff` = 帳單 − 預估。
  - 有前一期帳單：結轉 = 前期應繳 − 前期繳款期間的已繳。涵蓋三種情況：分次繳但沒繳清（正結轉）、溢繳（負結轉）、結帳日前提前繳款。
  - 前一期沒有帳單、前兩期有帳單：結轉為 0，不遞迴。
  - 帳單上的 `due_date` 覆蓋推算值，並影響待繳的顯示期間（繳款日當天出現，次日消失）。
  - 延到下期的交易仍然正確排除和計入。
- **自動扣款**：金額 = remaining；remaining ≤ 0 跳過；有帳單時用帳單數字；結帳日後的新消費不會被繳掉。
- **Repository**：upsert 同一個 `(account_id, cycle_end)` 會更新而不是新增；刪除；只能存取自己的卡。注意 repository 測試預設連 5432、Postgres 在 5435，連錯會直接跳過並回報 `ok`，要確認測試真的有跑。
- **Handler**：不合法的 `cycle_end` 回 400；非 CREDIT 帳戶回 400；路由沒有被 `/:id` 吃掉。
- **shared**：hook 的 invalidate 行為；型別。
- **UI** 不寫自動化測試。Web 以 build 驗證；App 以 `expo export` 驗證（App 的 `tsc` 在基準狀態就有錯誤）。
- **Skill**：以一份實際帳單 dry run，確認抽出的欄位和 `cycle_end` 對應正確，寫入後 `GET /accounts/:id/statements/:cycle_end` 回傳 `source = statement`。

## Out of Scope

- 改用入帳日切期，或在交易上新增入帳日欄位。
- 存逐筆帳單明細、自動比對明細（仍然交給 reconcile skill）。
- 依差額自動修正交易或產生平帳分錄。
- 最低應繳的提醒或「只繳最低」的流程。
- 自動扣款觸發日改用帳單的 `due_date`。
- 利息、循環信用的計算。
- 回補 2 期以前的歷史帳單。
- 從 Gmail 定期自動匯入（排程）。

## Further Notes

- 依 2026-07-20 的決定：本期消費永遠不受 TRANSFER 影響。結轉是另一個概念，放在應繳總額裡，不能混進本期消費。
- 依 2026-10-20 對帳的教訓：不要為了對上銀行印的結帳日去改 `closing_day`。帳單用 ZenBill 的 `cycle_end` 對應。
- 分期目前只有國泰cube，而且已經逐期記帳，和銀行的算法一致，不需要另外建模。
- 動到 `backend/`、`packages/shared`、`frontend/`、`app/` 四個地方，其中 `frontend/` 和 `app/` 是獨立的 git repo。推送 root 或 backend 的 master 會自動部署並發布 APK。**全部 issue 完成後一次合併發布**，push 前先確認磁碟空間，並把四個 repo 切回 master/main。

## API Contract（JSON，各 lane 共同依據）

所有回應沿用 `Success(c, data)` 的 `{ "data": ... }` 包裝。日期一律是本地日期字串 `YYYY-MM-DD`，金額是 number（儲存值）。

**`GET /accounts/credit-card-dues`**：每一列在既有欄位之外，新增 `"amount_due_source": "statement" | "estimate"`、`"minimum_due": number | null`。`amount_due` 改為應繳總額；有帳單時，`due_date` 用帳單的繳款日。

**`GET /accounts/:id/statements/:cycle_end`**（`cycle_end` 是 `YYYY-MM-DD`）→ `data`：

```json
{
  "account_id": "uuid",
  "currency": "TWD",
  "cycle_start": "2026-09-17",
  "cycle_end": "2026-10-16",
  "is_closed": true,
  "due_date": "2026-11-01",
  "cycle_net": 12000,
  "carryover": -300,
  "estimated_amount_due": 11700,
  "amount_due": 11750,
  "amount_due_source": "statement",
  "amount_paid": 0,
  "remaining": 11750,
  "diff": 50,
  "statement": {
    "id": "uuid", "cycle_end": "2026-10-16",
    "amount_due": 11750, "minimum_due": 1175, "due_date": "2026-11-01",
    "statement_date": "2026-10-18", "previous_balance": 9800,
    "payments_credited": 10100, "new_charges": 12050,
    "source": "skill", "note": null,
    "created_at": "RFC3339", "updated_at": "RFC3339"
  }
}
```

- `is_closed`：今天（Asia/Taipei）晚於 `cycle_end`。
- `diff`：有帳單時是 `statement.amount_due − estimated_amount_due`，否則為 null。
- `statement`：沒有帳單時為 null。

**`GET /accounts/:id/statements/latest-closed`**：格式同上，回傳今天之前最近一期已結帳的週期，供帳戶頁的待繳區塊使用。路由要註冊在 `:cycle_end` 之前。

**`PUT /accounts/:id/statements/:cycle_end`**：body 是 `{ "amount_due": number（必填）, "minimum_due"?, "due_date"?, "statement_date"?, "previous_balance"?, "payments_credited"?, "new_charges"?, "note"? }`，選填欄位可以是 null。回傳和 GET 相同的 `data`。`source` 由後端固定為 `manual`。

**`DELETE /accounts/:id/statements/:cycle_end`**：回傳 `{ "data": null }`。

**錯誤**：
- 400：非 CREDIT 帳戶、沒有設定 `closing_day`、`cycle_end` 不是該卡合法的週期結束日、缺少 `amount_due`。
- 404：帳戶不存在，或不屬於本人。

**實作分段**：01 先做帳單的 CRUD，GET 的計算欄位暫時可以只回 `statement`、週期範圍，其他欄位先給 0 或 null；02 再補齊計算欄位。shared 和前端一律照最終格式寫。
