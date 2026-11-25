# 信用卡帳單匯入可靠性修正設計

> 2026-11-25 改版：原「每銀行 deterministic parser＋OCR fallback」設計作廢。使用者決定帳單一律由 agent（OpenClaw 或 Claude）打開 PDF 讀完後整理匯入，不引入 OCR 引擎、不做各銀行 parser。已提交的 parser 契約、fixture corpus 與 sanitizer 已刪除。

## 背景

2026 年 11 月的每日排程找到並解密了玉山、國泰世華、永豐、台新、星展 5 家 PDF，但結果：

- 國泰、永豐、玉山三家一筆都沒寫入，附件被標成 `permanent_error`，排程仍回報 `ok`。
- 同一份 PDF 每天被 agent 判成不同錯誤碼，例如永豐依序出現 `FIELD_AMBIGUOUS`、`NOT_STATEMENT_ATTACHMENT`、`INTEGRATED_TOTAL_UNVERIFIED`、`COMBINED_SUBTOTAL_AMBIGUOUS`、`CARD_OWNERSHIP_AMBIGUOUS`、`NOT_STATEMENT_PDF`。
- 狀態檔以 Gmail `attachmentId` 當唯一鍵，但 Gmail 每次 `messages.get` 都回傳新的 `attachmentId`。同一封信因此每天被當成新附件重跑；星展那封信被 `imported` 6 次，同一張帳單重複寫入、通知重複發送。
- 經 SSH 登入時 login keychain 是鎖住的，`credentials-check` 卻回報 `IDENTITY_NOT_CONFIGURED`，誤導成「沒設定」。

三家最後由人工以有人值守流程補匯入。阻塞點是整合帳單的銀行層級差額（永豐 3 元、玉山 30 元）要放哪張卡：有人值守時可以問使用者，排程沒人可問只能隔離。

## 目標

- 同一封信只處理一次；已處理的信不重跑、不重複寫入、不重複通知。
- agent 讀 PDF，但「能不能寫、寫到哪張卡、差額放哪」由程式依固定規則判定，讓同一份 PDF 每次得到相同結果。
- 暫時性故障自動重試；資料歧義隔離並告警，不無限重試。
- 排程結果照實回報 `success`／`partial`／`failed`／`no_data`，「有帳單但零寫入」不再是成功。

## 不在範圍內

- OCR 引擎（Tesseract、Vision 等）與各銀行 deterministic parser。
- 逐筆信用卡交易解析或自動對帳。
- 修改 ZenBill 的 billing cycle、信用卡估算或 manual-source 保護規則。
- 新增第 11 家銀行、公司卡或多持卡人。

## 已確認決策

- PDF 由 agent 讀。文字層可讀時讀 `extract-text` 輸出；標籤是圖片或文字層亂碼時，agent 直接看該頁影像。
- agent 只負責「抽值並指出出處」；驗證、帳戶對應、帳期、小計核對、差額歸屬全部由程式判定，agent 不得覆寫結果。
- 附件唯一鍵為 `message_id + partId`（已實作）。
- keychain 鎖住回報 `KEYCHAIN_LOCKED`（已實作）。

## 資料流

`Gmail → state-action → 下載／解密（qpdf，PDFKit fallback）→ agent 讀 PDF 產出 candidate JSON → validate → 差額歸屬 → statement.py batch → state-mark → notify`

### Agent 輸出：candidate JSON

一份 PDF 產出一份 JSON，每個幣別／卡片區段一筆 candidate：`amount_due`、`statement_date`、`currency`、`card_last4` 或 `card_name_hint`，以及可選的 `minimum_due`、`due_date`、`previous_balance`、`payments_credited`、`new_charges`。整合帳單另附 `declared_total` 與 `bank_carryover`（銀行層級上期未繳／溢繳）。

每個必填欄位都要附 evidence：頁碼、原文標籤、遮罩後的短片段，以及來源 `text`（文字層）或 `page_image`（看頁面）。找不到就填 `null`，不得推算。

### validate（程式判定）

`unattended.py validate --input candidate.json` 依序檢查，任一失敗即回傳固定錯誤碼、整份隔離：

1. Schema 與 `normalizers.py` 嚴格正規化：金額、民國／西元日期、幣別、卡末四碼。
2. 必填欄位都有 evidence。
3. `account_mapping.py`：銀行、卡末四碼、幣別、卡名 alias 精確對應到唯一一個啟用中的 CREDIT 帳戶。
4. 帳期：`statement_date` 對應 `cycle_end`，`gap_days > 7` 即隔離。
5. 整合帳單：各卡小計加上 `bank_carryover` 必須等於 `declared_total`。
6. 差額歸屬（見下節）。

輸出可直接餵給 `statement.py batch` 的 payload，或一個錯誤碼。

### 整合帳單差額與回饋歸屬規則

沿用有人值守流程與使用者的實際決定，寫成程式規則：

1. **回饋／點數折抵**：`banks.json` 的 `reward_host_account` 指定 ZenBill 記回饋的那張卡（永豐：Sports）。銀行記在其他卡上的回饋列，從該卡移到 host 卡；`new_charges` 保留銀行逐卡小計。
2. **銀行層級上期未繳／溢繳**：先放在 ZenBill 上期實際少繳或多繳的那張卡，也就是前一期帳單應繳 − 前一期繳款期間轉入的 TRANSFER ≠ 0 的那張。
3. 第 2 條找不到唯一一張卡時，放在 `reward_host_account`。2026-11 永豐的 3 元由使用者決定放 Sports，與此規則一致。
4. 仍無法判定時，以 `CARRYOVER_UNALLOCATED` 隔離。

每列 `note` 由程式產生，寫明帳單小計、移動的金額與原因。

### 固定錯誤碼

agent 與程式只能使用下列錯誤碼；未列出的錯誤碼 `state-mark` 一律拒收，避免每天出現新的同義碼：

- 讀取：`NOT_CREDIT_CARD_STATEMENT`、`FIELD_MISSING`、`FIELD_AMBIGUOUS`、`EVIDENCE_MISSING`
- 對應：`ACCOUNT_MAPPING_MISSING`、`ACCOUNT_MAPPING_AMBIGUOUS`、`CYCLE_GAP_TOO_LARGE`
- 整合帳單：`COMBINED_SUBTOTAL_MISMATCH`、`CARRYOVER_UNALLOCATED`
- 寫入：`MANUAL_STATEMENT_CONFLICT`
- 環境：`KEYCHAIN_LOCKED`、`IDENTITY_NOT_CONFIGURED`、`BIRTH_DATE_NOT_CONFIGURED`、`PDF_PASSWORD_REJECTED`、`PDF_TEXT_EXTRACTION_FAILED`、`GMAIL_UNAVAILABLE`、`DB_UNAVAILABLE`

### 各銀行讀法備註

SKILL.md 為每家銀行記錄判讀要點，讓 agent 每次讀法一致。已知：

- 兆豐：應繳標籤是「本期待繳總額」、結帳日是「結帳日期」；卡號夾在明細列（`1234-56XX-XXXX-0601`）；PDF 文字沒有銀行名稱，只在 logo，銀行以寄件者／主旨識別。
- 聯邦：第 1 頁摘要標籤是圖片，看頁面判讀；卡別與末四碼在第 2 頁文字層（`LINEBank卡 －正卡 0701`）；「總計」即應繳。
- 國泰：第 1 頁部分字型亂碼，以第 2 頁摘要列（上期／已繳／本期新增／應繳）為準。
- 永豐：整合帳單，逐卡小計需依卡末四碼加總；豐點折抵常記在幣倍卡（0402）。
- 玉山：台幣整合帳單含 Unicard 與熊本熊台幣回饋；日幣另成一組。

## 帳戶提示

`banks.json` 各帳戶的 `card_last4` 目前都是 `null`，以卡末四碼對應就無法成立。從已匯入帳單中可確認的末四碼，經使用者確認後補入。只有明確出現在帳單上的末四碼才可寫入。

## 狀態模型與遷移

狀態：`discovered`、`processing`、`retryable_error`、`quarantined`、`committed`、`duplicate`。

遷移（一次性、可測試）：

- `imported` → `committed`
- `manual_conflict` → `quarantined`（`MANUAL_STATEMENT_CONFLICT`）
- `permanent_error` → `quarantined`，保留原錯誤碼，不自動重跑
- `retryable_error` 不變
- 舊 `message_id:attachmentId` 鍵：同一封信合併為一筆，取最強狀態（`imported` > `manual_conflict` > `permanent_error` > `retryable_error`）。目前的 lookup 已採同樣規則。

規則：

- `retryable_error` 採指數退避，最多 5 次，耗盡後轉 `quarantined` 並告警。
- `processing` 超過租約時間視為中斷，下一輪轉 `retryable_error`。
- 只有明確的 reset 命令能把指定附件從 `quarantined` 改回 `discovered`；必須先 preview，禁止全域清空。

## 排程結果與告警

- `success`：本輪候選全部 `committed` 或 `duplicate`。
- `partial`：至少一筆成功，但仍有隔離或待重試。
- `failed`：流程故障，或有候選帳單但本輪零筆成功／重複。
- `no_data`：本輪沒有新候選。

須告警：有新帳單但零寫入、任何附件進入 `quarantined`、重試耗盡。告警只含銀行、附件安全鍵、錯誤碼、嘗試次數與下一步。

## 逐銀行寫入開關

不設。原 `banks.json` 的 `write_enabled` 全部為 `false` 卻從未被寫入路徑檢查，已於 2026-11-25 依使用者決定刪除；所有銀行共用同一套 validate 與安全檢查。

## 測試策略

- validate：每個錯誤碼至少一個負面案例；正常單卡、多幣別、整合帳單各一個正面案例。
- 差額歸屬：回饋移卡、上期少繳卡、退回 host 卡、無法判定隔離。以 2026-11 永豐／玉山實際數字當 golden case（只用合成卡號與金額關係，不放真實 PDF）。
- 錯誤碼白名單：未列出的錯誤碼被拒收。
- 狀態：遷移、合併舊鍵、租約逾時、重試上限、指定 reset、拒絕全域 reset。
- 排程結果四種情況，特別是「有候選但零寫入」= `failed`。
- DB：`source=manual` 衝突整批 rollback；重跑同一封信得到 `duplicate`、不重複通知。

## 上線

1. 部署 validate、差額規則、固定錯誤碼、狀態 v2 與排程結果彙整。
2. 先以 `batch --rollback` 對 2026-11 的 5 家帳單試跑；結果須與已寫入的帳單一致（已由人工匯入，不得覆寫出不同值）。
3. 觀察連續 2 次排程：無重複處理、無新的同義錯誤碼、結果判定正確。

## 完成標準

- 同一封信不會重複處理、重複寫入或重複通知。
- 2026-11 的永豐、玉山整合帳單在無人值守下，能得到與人工匯入相同的分卡結果。
- 排程不再把「有帳單但零寫入」回報為成功。
- 錯誤碼只出現白名單內的值。
- manual-source guard、整批 rollback、冪等與敏感資料保護維持有效。
