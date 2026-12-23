---
name: credit-card-statement-import
description: Use when saving a bank credit-card statement's totals (本期應繳總額、最低應繳、繳款截止日) into ZenBill as a 帳單 — triggers on "匯入帳單", "存帳單", "信用卡應繳", "回補帳單", "statement import", e.g. "匯入 10 月的信用卡帳單". Line-by-line 對帳 of transactions is credit-card-statement-reconcile.
---

# Credit Card Statement Import

把銀行信用卡電子帳單的摘要欄位存成 ZenBill 的**帳單**（`credit_card_statements` 一列，以 `(account_id, cycle_end)` 唯一）。有帳單後，總覽、帳戶頁、自動扣款的應繳總額都以帳單為準。詞彙見 `CONTEXT.md`「信用卡帳單」，決策見 `docs/adr/0002-*.md`。

存帳單不牽動帳戶餘額，也不碰交易。

讀寫 ZenBill 一律走 **ZenBill MCP**：`list_accounts`、`get_statement`、`save_statements`（對帳時另用 `list_transactions`）。`scripts/statement.py` 只做不碰資料的計算：帳期、整合帳單小計、把要存的列整理成 `save_statements` 的參數（`--help` 看參數）。下文的 `$S` = `.claude/skills/credit-card-statement-import/scripts/statement.py`。

## 開始前：確認 ZenBill MCP

先確認這幾個工具都在：`list_accounts`、`get_statement`、`save_statements`。工具不在、回 401，或回 `insufficient_scope`，就停下來，告訴使用者重新授權 ZenBill 並勾選「查看信用卡帳單」「存／刪信用卡帳單」：Claude Code 用 `/mcp`，OpenClaw 用 `openclaw mcp login zenbill`。授權好之前不要繼續。

## 互動式 Workflow

```
1. 確認範圍：月份 + 一張卡，或「這個月所有有電子帳單的卡」
2. 取得帳單文字（找信 → 密碼規則 → 問密碼 → 解密）
3. 抽欄位，多幣別分開
4. statement_date → ZenBill cycle_end
5. 列表給使用者確認
6. save_statements 寫入
7. 看回覆裡 amount_due 與 ZenBill 預估的差額
8. 收尾：下一封帳單回到 Step 2；最後刪 PDF、總結
```

從 reconcile 的 Step 9 進來時，帳單文字已在手上，直接從 Step 3 開始。

### Step 1 — 範圍

問清楚帳單月份，以及是哪張卡或「所有卡」。用 `list_accounts` 列出候選帳戶：類型是 `CREDIT` 的那幾列，每列有 id、名稱、幣別和結帳日（`closes day N`，就是 Step 4 的 `closing_day`）。

「所有卡」時，依銀行分組：一封信可能涵蓋同一銀行的好幾張卡或好幾個幣別。完成條件：一份「銀行 → 帳單月份 → 對應的 ZenBill 帳戶」清單，使用者看過。之後**一封帳單一輪** Step 2–7，每張卡各自確認。

### Step 2 — 取得帳單文字

照 `.claude/skills/credit-card-statement-reconcile/fetch-statement.md` 的 A–D 做。重點：先確認是**信用卡帳單**而不是銀行帳單；密碼規則從信件讀出來、**向使用者要密碼，絕不猜**。密碼要由使用者在本機 masked prompt 存入 Keychain，再用下方 unattended extractor；不得放進 chat、repo、log、狀態檔或 process argv。

### Step 3 — 抽欄位

從 `pdftotext -layout` 文字的帳單摘要區抽出：

| 欄位 | 帳單上常見的字樣 | |
|---|---|---|
| `amount_due` | 本期應繳總額、本期應繳金額 | **必填**。找不到就停下來問使用者 |
| `minimum_due` | 最低應繳金額 | |
| `due_date` | 繳款截止日 | |
| `statement_date` | 結帳日、帳單結帳日 | Step 4 要用 |
| `previous_balance` | 上期應繳總額、上期帳單金額 | |
| `payments_credited` | 已繳金額、本期繳款、已入帳款項 | 存正數（帳單常印成負號） |
| `new_charges` | 本期新增款項、本期消費 | |

- 每個值都要能指出它在文字裡的那一行；找不到的欄位就是 `null`，不要推算。完成條件：每個欄位不是有出處的值，就是明確的 `null`。
- 金額照帳單印的數字存（同 `transactions.amount`：台幣、日圓都是整數）。`amount_due` 為負代表溢繳，照存負數。
- 民國年日期（如 `115/10/18`）加 1911 轉西元。
- **多幣別帳單**（如幣倍卡、熊本熊卡）：每個幣別各有一組應繳，分別抽，對到同一張卡**幣別相符**的 ZenBill 帳戶（`accounts` 的 `currency`）。不換匯。
- **整合帳單**（同一家銀行把多張卡放在一份帳單，只印一個應繳總額）：每張卡各存一列，該卡的 `amount_due` = 帳單上**該卡的本期新增小計**，`note` = `整合帳單，總額 $X`。其他欄位只在帳單有逐卡印出時才填（例如 `new_charges` = 同一個小計）；整份帳單共用的欄位（`due_date`、`statement_date`）每列都填。寫入前驗證小計加總：

  ```bash
  python3 $S combined --total <應繳總額> --part '<帳戶名>=<小計>' --part '<帳戶名>=<小計>' ...
  ```

  `matches: false`（exit 1）代表銀行層級有結轉或溢繳：停下來，把總額、各卡小計和差額給使用者看，由使用者決定差額加在哪張卡，加完再跑一次直到 `matches: true`。印出的 `note` 原樣放進 Step 6 那一列的 `note`。

  分卡金額要**跟著 ZenBill 的記法走**，不是照抄銀行的逐卡小計。銀行一筆繳款沖整份帳單，ZenBill 卻逐卡算結轉與已繳；兩邊歸屬不同，App 上就會出現某張卡「剩餘 X」、另一張「溢繳 X」：

  - **回饋／點數折抵記在別張卡**（如永豐豐點折抵銀行記在幣倍卡 0402、ZenBill 記在 Sports）：從銀行那張卡的小計移到 ZenBill 記帳的那張卡。先用 `list_transactions(account_id, cycle_end, type: INCOME)` 查兩張卡這期的收入（備註常寫「信用卡回饋」「記於 X 卡」）。
  - **銀行層級的上期未繳／溢繳**：放在 ZenBill 上期**實際少繳／多繳**的那張卡。對每張卡跑 `get_statement(account_id, cycle_end: 前一期)`，`remaining` 不為 0 的就是那張。
  - `new_charges` 照存銀行的逐卡小計；`note` 寫出帳單小計與移動的原因，例如「帳單此卡小計 8,309；分卡依 ZenBill 記法：豐點／JCB 回饋記於 Sports」。
  - 確認方式：同一家銀行各卡的 ZenBill 預估加總應等於帳單總額。分完後逐卡跑 Step 7，各卡 `diff` 應為 0；只剩真正漏記／記錯的卡有差額。
  - 使用者用「A 卡 → B 卡」的 TRANSFER 把回饋抵卡費時（如熊本熊回饋抵 Unicard），那筆轉帳的日期必須落在**該期**的繳款期間（`cycle_end` 次日到下期 `cycle_end`），否則會算到上一期。

### Step 4 — 對應 `cycle_end`

```bash
python3 $S cycle --closing-day <closing_day> --statement-date <statement_date>
```

回傳 `cycle_start`、`cycle_end`（該帳戶 `closing_day` 的週期中，`statement_date` 當天或之前最近的那個結束日）與 `gap_days`。規則和 `backend/internal/domain/billing_cycle.go` 一致，包括 closing_day 31 遇短月滾到下個月。

- `needs_confirmation: true`（相差超過 7 天）→ 停下來，把兩個日期給使用者看，問要對哪一期。
- 帳單沒印結帳日 → 問使用者這是哪一期。
- `cycle_end` 本來就會比銀行印的結帳日早幾天：`closing_day` 刻意設得比銀行早，用來配合消費日切期。照 `cycle_end` 存，**不要**為了對上銀行日期去改 `closing_day`。

### Step 5 — 確認（寫入前一定要做）

先用 `get_statement(account_id, cycle_end)` 查每張卡這一期的現況：ZenBill 預估（`estimated_amount_due`）和既有帳單（含來源 manual／skill／agent）。

列成一張表給使用者，一張卡一列（整合帳單的各列放在一起，表格上方寫「整合帳單，總額 $X = 各卡小計加總」，並標出使用者決定的差額落在哪張卡）：帳戶、幣別、`cycle_end`（附銀行結帳日）、`amount_due`、`minimum_due`、`due_date`、`previous_balance`、`payments_credited`、`new_charges`、ZenBill 預估（`estimated_amount_due`）、既有帳單（`statement`，沒有就寫「無」）。

寫入是**整列取代**：既有帳單存在時，要明講整列會被這次的值蓋掉，沒抽到的欄位會變成空值。`manual` 的是使用者在 App 手填的，特別標出來，並列出它和這次不同的欄位。完成條件：使用者對每一列都明確同意，或指出要改的值。

### Step 6 — `save_statements` 寫入

1. 把確認過的列寫成 `{"entries": [...]}`（每列：`account_id`、`cycle_end`、`amount_due`，加上 Step 3 抽到的選填欄位），交給 `python3 $S batch --input <檔案或 ->` 檢查並轉成 `save_statements` 的參數。一封帳單的所有列放同一批。
2. 呼叫 `save_statements(statements, idempotency_key)`。`idempotency_key` 每次匯入產生一個新的 UUID：同一批重送時沿用，後端只發一次「信用卡帳單已更新」通知。
3. 依回覆處理：
   - 寫入成功：每列都標 `source agent`，進 Step 7。
   - `confirmation_required`（會覆蓋手動帳單）：沒有寫入。把影響清單逐項原樣告訴使用者；使用者同意後，帶同樣的參數加上 `confirm: <impact_hash>` 再呼叫一次。
   - 400：整批都沒寫入，錯誤訊息會指出是第幾列（例如 `cycle_end` 不是這張卡的結帳日、卡片沒設繳款日卻沒給 `due_date`）。修正那一列後整批重送。

想先試跑就加 `dry_run: true`：完整驗證（含覆蓋手動帳單的確認）但不寫入。

完成條件：`save_statements` 回報已寫入，每一列都在回覆裡。

### Step 7 — 差額

`save_statements` 的回覆已經逐列印出 `amount_due`、`estimated_amount_due`、`diff`（= 帳單 − 預估）和預估的組成：`cycle_net`（本期消費）+ `carryover`（結轉）。之後要再看，用 `get_statement(account_id, cycle_end)`。

- `diff = 0` → 這期和銀行一致。
- `diff ≠ 0` → 可能有漏記、記錯，或消費日／入帳日落在不同期。建議接著跑 `credit-card-statement-reconcile` 逐筆對帳。已經是從 reconcile 進來的，就把差額交給使用者判斷。

### Step 8 — 收尾

還有下一封帳單就回到 Step 2。全部做完後：刪掉 scratchpad 裡下載的 PDF，列一張總表（帳戶、`cycle_end`、`amount_due`、`diff`），標出建議對帳的卡。

## Unattended Workflow

只有排程／明確要求全自動時使用本節；一般對話仍走上方**互動式 Workflow**，逐列取得確認。排程狀態固定放在：

```text
/Users/yuki/openclaw/state/zenbill-credit-card-statement-import.json
```

`banks.json` 只放銀行識別、精確寄件者、信用卡帳單主旨規則、帳戶名稱提示、密碼策略與生效月份，不放密碼或個資。卡號末四碼不進 repo：`banks.json` 的 `card_last4` 一律是 `null`，真實值放在 `~/.config/zenbill/card_last4.json`（`{"帳戶名稱": "末四碼"}`，可用 `ZENBILL_CARD_LAST4_PATH` 改路徑），`load_banks` 讀入時補上。新確認的末四碼寫進那個檔，不寫進 `banks.json`。`$U` 代表 `.claude/skills/credit-card-statement-import/scripts/unattended.py`，`$S` 同上。

排程只支援單一持卡人，Keychain account `primary` 固定保存兩項：

- `zenbill.statement.identity-number`：完整身分證字號。
- `zenbill.statement.birth-date`：西元生日 `YYYYMMDD`。

由使用者在本機 Terminal 透過 masked prompt 設定，`-w` 後面不得附值：

```bash
security add-generic-password -U -a primary -s zenbill.statement.identity-number -w
security add-generic-password -U -a primary -s zenbill.statement.birth-date -w
python3 $U credentials-check
```

`credentials-check` 只能回報 configured／valid 與安全錯誤碼，不得印出原值。舊的 `zenbill.credit-card-statement.<bank>` 項目不再讀取，也不會自動刪除；完成真實 rollback 驗證後才另行列出並取得刪除確認。

### 1. 找候選附件

1. 執行 `python3 $U window` 取得本月 `[after, before)`；以 Gmail 搜尋日期範圍、`has:attachment filename:pdf`，再用 `banks.json` 的提示縮小範圍。
2. 必須讀寄件者、主旨與內文，確認是信用卡電子帳單；寄件者提示只能篩選，不能取代內容確認。
   - 中信信用卡帳單只接受精確主旨 `中國信託信用卡電子帳單 YYYMM` 與附件 `CTBC_card_Estatement_YYYMM.pdf`；同寄件者的 `中國信託銀行電子對帳單 YYYMM`／`CTBC_Bank_Estatement_YYYMM.pdf` 是銀行／存款對帳單，必須排除。
3. 每個 PDF 以 Gmail `message_id + partId` 識別（`partId` 是 `messages.get` payload 裡該 PDF part 的 `partId`，例如 `"1"`）：

   ```bash
   python3 $U state-action --state-file /Users/yuki/openclaw/state/zenbill-credit-card-statement-import.json \
     --message-id "$MESSAGE_ID" --part-id "$PART_ID"
   ```

   **不得用 `attachmentId` 當識別**：Gmail 每次呼叫 `messages.get` 都回傳不同的 `attachmentId`，拿它當 key 會讓同一封信每天被當成新附件重跑、重複寫帳單、重複通知。`attachmentId` 只用來下載，可在 `state-mark` 以 `--attachment-id` 附記。舊版以 `attachmentId` 為 key 的紀錄，`state-action` 會沿用同一封信最強的舊狀態（`imported` > `manual_conflict` > `permanent_error` > `retryable_error`），不會因換 key 而重跑。

   `skip` 不處理（已匯入或需人工處理）；`import` 才下載附件。下載到 `mktemp -d`，`finally`/trap 必須刪除整個暫存目錄。

### 2. 安全解密與抽欄位

先以 `match-bank` 對精確寄件者與完整主旨做唯一匹配；零個或多個結果都停止。依 `banks.json` 的策略，執行時才從 `primary` profile 讀取必要資料並於記憶體推導密碼：

| 策略 | 銀行 | 推導 |
|---|---|---|
| `identity_full_upper` | 中信、兆豐、國泰、富邦、永豐、玉山、聯邦、華南 | 完整身分證字號，英文大寫 |
| `identity_suffix_2_birth_mmdd` | 台新 | 身分證後 2 碼＋生日 `MMDD`；只適用 2024-12 以後帳單 |
| `identity_suffix_4_birth_mmdd` | 星展 | 身分證後 4 碼＋生日 `MMDD` |

不得在解密失敗後輪試其他策略。Extractor 先透過 stdin 呼叫 `qpdf --password-file=-`；若 qpdf 因 PDF 加密相容性拒絕，才以同一個推導密碼、同樣只走 stdin 的 macOS **PDFKit fallback** 解鎖。這是解密引擎 fallback，不是改試其他密碼。兩條路徑都只把短暫解密副本交給 `pdftotext`：

```bash
python3 $U extract-text --bank "$BANK_ID" --statement-month "$YYYY_MM" --input "$PDF_PATH"
```

中信限定 OCR fallback：一般文字層仍是主要來源；只有已通過精確寄件者、主旨與附件檔名檢查的中信信用卡帳單，在文字層缺少 `本期應繳` 或 `結帳日` 標籤時，才可把解密 PDF 的前兩頁轉成圖片並使用本機 macOS Vision OCR。固定 Swift helper、圖片、解密 PDF 與 OCR 文字都只能存在同一個 run-scoped 暫存目錄，結束時一併刪除；不得寫入 repo、狀態檔或 log。圖片轉換、helper 編譯、OCR 執行或空白輸出任一失敗，都回報 `CTBC_OCR_FAILED` 並保持零寫入。OCR 只補足可讀文字，不放寬欄位證據、帳戶唯一映射、帳期、manual conflict 或原子 batch 的任何安全檢查。

禁止改用 `pdftotext -upw`，因為密碼會出現在 process argv。PDFKit helper 必須從 repo 內固定 Objective-C source 編譯到 run-scoped 暫存目錄，輸入、輸出路徑可以在 argv，密碼不可以；結束時與解密副本一起刪除。下列錯誤只能記錄代碼，不得記錄 Keychain 值或推導密碼：

- `IDENTITY_NOT_CONFIGURED`、`BIRTH_DATE_NOT_CONFIGURED`：`retryable_error`。
- `PDF_PASSWORD_REJECTED`：`retryable_error`，可能是銀行改規則；不要猜密碼。
- `IDENTITY_INVALID_FORMAT`、`BIRTH_DATE_INVALID_FORMAT`、`PASSWORD_RULE_UNSUPPORTED`：停止並要求人工修正。

欄位抽取沿用 Step 3，但 unattended 模式多一條硬規則：`amount_due`、`statement_date`、幣別、卡片歸屬或欄位出處有任何歧義，標成 `permanent_error` 並停止，不自行推算。

帳戶對應的依據是 `python3 $U account-hints --bank "$BANK_ID"` 的輸出：它是 `banks.json` 的帳戶提示，已補上私有檔的 `card_last4`（`banks.json` 本身的末四碼全是 `null`）。帳單上每張卡依序比對末四碼、卡名別名、幣別，得到唯一一個提示，再用提示的 `account_name`＋幣別在 `list_accounts` 的 `CREDIT` 帳戶中找到唯一一列；任一步零個或多個候選，標 `permanent_error`／`CARD_MAPPING_AMBIGUOUS` 並停止。

### 3. 帳期與整合帳單安全檢查

- 對每列執行 `cycle`；`needs_confirmation: true` 或沒有結帳日就標成 `permanent_error`。
- 多幣別各自對到相同幣別帳戶，不換匯。
- 台新整合帳單不會直接印逐卡小計；必須把 `extract-text` 的完整輸出保存於 run-scoped 暫存檔，再以帳單摘要的整體 `本期新增款項` 執行：

  ```bash
  python3 $U taishin-subtotals --input "$TEXT_PATH" --total "$DECLARED_TOTAL"
  ```

- 中信整合帳單（一封帳單多張卡、只印一個總額）每列交易最後一欄是卡號末四碼；同樣把 `extract-text` 完整輸出存成 run-scoped 暫存檔，以帳單摘要的 `本期新增` 執行：

  ```bash
  python3 $U ctbc-subtotals --input "$TEXT_PATH" --total "$DECLARED_TOTAL"
  ```

- 玉山帳單（每個繳款幣別一個區塊：上期繳款、銀行層級的回饋／費用列、各卡「卡號：…（卡名－…）」區段、「本期合計」）一律執行，單卡也一樣；同樣存成 run-scoped 暫存檔，每個繳款幣別帶一次帳單摘要的 `本期新增款項`：

  ```bash
  python3 $U esun-subtotals --input "$TEXT_PATH" --total TWD=<台幣本期新增> --total JPY=<日幣本期新增>
  ```

  區段之前的回饋列（如「熊本熊卡日本消費回饋」）歸到描述裡寫到卡名的那一張；沒寫到或寫到兩張回 `CARD_MAPPING_AMBIGUOUS`。`上期未繳餘額` 不為 0 回 `COMBINED_CARRYOVER`。`parts` 每列帶 `currency`，依 `card_last4`＋`currency` 對 `account-hints`（同一張熊本熊卡的台幣、日幣是兩個帳戶）。

  這些工具都只接受 `matches: true` 的 `parts`，依 `card_last4`（玉山再加 `currency`）用 `account-hints` 對到帳戶；不得由 agent 自行心算或推測。交易列、金額欄或總額核對失敗時整份 `permanent_error`、零寫入。中信只有一張卡時不必跑（回 `statement is not multi-card`）。
- 整合帳單先執行 `combined`；差額不為零或差額歸屬需判斷就整份 `permanent_error`，不得沿用互動模式的人工差額決策。
- 一封 PDF 的所有列放入同一份 batch JSON；JSON 不得含密碼、完整卡號或帳單全文。

### 4. 原子寫入與狀態

一封 PDF 的所有列先用 `python3 $S batch --input "$BATCH_JSON"` 轉成 `save_statements` 的參數，再**一次** `save_statements` 寫入（全有或全無）；一封 PDF 只呼叫一次，不拆成多次。`idempotency_key` 用這個附件固定的 UUID：

```bash
python3 $U key --message-id "$MESSAGE_ID" --part-id "$PART_ID"   # 印出 key 與 idempotency_key
```

每封 PDF 都先帶 `dry_run: true` 呼叫一次（驗證全部通過、零寫入、不通知），核對回覆：每一列開頭的帳戶名稱和幣別必須等於這一列在 `account-hints` 對到的 `account_name` 和幣別，`cycle_end` 也相同。任一列不符就是 `account_id` 抄錯了，記 `permanent_error`／`ACCOUNT_MAPPING_INVALID`、零寫入；全部相符才用**完全相同的參數**拿掉 `dry_run` 正式寫入。首次部署／force-run 只跑到試跑為止。

依 `save_statements` 的結果標狀態：

| 結果 | 狀態 | 錯誤碼 |
|---|---|---|
| 寫入成功 | `imported`，`statements` 存每列的 account_id、cycle_end、statement id | — |
| `confirmation_required`（會覆蓋手動帳單） | `manual_conflict`；排程**不帶** `confirm` | `MANUAL_CONFLICT` |
| 400（帳戶、帳期或任一列不合法） | `permanent_error` | `STATEMENT_REJECTED` |
| MCP 工具不在、401、`insufficient_scope`、連線失敗 | `retryable_error` | `MCP_UNAVAILABLE` |

「信用卡帳單已更新」通知由後端在同一個 `save_statements` 呼叫裡建立，同一個 `idempotency_key` 只會通知一次；所以寫入成功就直接標 `imported`，沒有另外的通知步驟。`MCP_UNAVAILABLE` 照第 5 節一天提醒一次，內容寫明要跑 `openclaw mcp login zenbill` 並勾選帳單權限。

狀態更新用 `state-mark`，record JSON 只允許工具定義的安全欄位：

```bash
python3 $U state-mark --state-file /Users/yuki/openclaw/state/zenbill-credit-card-statement-import.json \
  --message-id "$MESSAGE_ID" --part-id "$PART_ID" --attachment-id "$ATTACHMENT_ID" --record "$RECORD_JSON"
```

### 5. 錯誤與安靜規則

- `retryable_error` 下一輪重試；相同錯誤一天最多提醒一次。
- `manual_conflict`、`permanent_error` 不自動重試，除非附件 key 改變或使用者明確重設狀態。
- 沒有新附件時保持安靜，不建立通知。
- 錯誤可含銀行、主旨、附件 key 與安全錯誤碼；不得含密碼、完整身分證字號、完整卡號或帳單全文。
