# 信用卡帳單解析與排程可靠性修正設計

## 背景

2026 年 11 月的每日信用卡帳單匯入排程成功找到並解密 5 家銀行的 PDF，但玉山、國泰世華、永豐、台新與星展都在欄位或帳戶歸屬安全檢查時被拒絕，最終沒有新增或更新 ZenBill 帳單。排程仍被標記為 `ok`，而附件被寫成 `permanent_error`，後續排程不再重試。

目前流程缺少銀行專屬、可回歸測試的 deterministic parser，也沒有把「流程完成」與「帳單完成匯入」分開表達。本修正涵蓋設定中的全部 10 家銀行：中國信託、兆豐、台新、國泰世華、台北富邦、星展、永豐、玉山、聯邦與華南。

## 目標

- 為 10 家銀行各提供獨立的 deterministic parser，從已知欄位標籤與區段抽取帳單摘要。
- 共用金額、日期、幣別、卡末四碼、帳戶映射與安全驗證邏輯。
- 只有通過真實 PDF、rollback 與人工核對門檻的銀行能正式寫入。
- 將暫時性故障與資料歧義分流，讓可重試錯誤自動恢復、未知版型安全隔離。
- 排程能正確區分 `success`、`partial`、`failed` 與 `no_data`，不再把「有帳單但零寫入」回報為成功。
- 安全回補本期受影響帳單，避免覆蓋人工資料或重複匯入。

## 不在範圍內

- 逐筆信用卡交易解析或自動對帳。
- 由 LLM、OCR 或模糊比對猜測應繳金額、幣別、日期或卡片歸屬。
- 修改 ZenBill 的 billing cycle、信用卡估算或 manual-source 保護規則。
- 無真實 PDF 證據時直接開啟某家銀行的正式寫入。
- 支援新增的第 11 家銀行、公司卡或多持卡人 profile。

## 已確認決策

- 採「每銀行 deterministic parser＋共用正規化層」，不採通用設定規則引擎或 LLM fallback。
- 10 家銀行都交付 parser、匿名 fixture 與契約測試。
- 正式寫入逐銀行啟用；每家至少一份真實 PDF 通過 rollback 與人工核對才可啟用。
- OCR 只在 PDF 沒有可用文字層時提供候選文字，仍由相同 parser、映射與驗證器決定是否可匯入。
- 未達啟用門檻的銀行保持隔離並告警，不因其他銀行通過而一併啟用。

## 架構與責任邊界

### 編排層

`.claude/skills/credit-card-statement-import/scripts/unattended.py` 只負責：

- Gmail 候選搜尋與附件唯一鍵。
- 狀態讀寫及重試次數。
- PDF 下載、解密、文字層擷取與必要時的 OCR 呼叫。
- 依銀行設定選擇 parser。
- 串接正規化、帳戶映射、安全驗證、rollback／commit batch 與通知。
- 彙整排程結果；不得自行解析帳單欄位或猜測資料。

### Parser 層

新增 `.claude/skills/credit-card-statement-import/scripts/parsers/`：

- `base.py`：定義 parser 輸入、輸出、欄位證據與穩定錯誤契約。
- `ctbc.py`、`mega.py`、`taishin.py`、`cathay.py`、`fubon.py`、`dbs.py`、`sinopac.py`、`esun.py`、`union.py`、`hncb.py`：各銀行專屬 parser。
- `registry.py`：以穩定銀行 ID 找到唯一 parser，拒絕未知或停用銀行。

每個 parser 只能接受該銀行已知標籤、固定相鄰關係與明確卡片／幣別區段。輸出為一個 statement envelope，至少包含：

- `bank_id`、`parser_version` 與 `layout_id`。
- 一筆或多筆 statement candidate。
- 每筆的 `amount_due`、`statement_date`、`currency`、卡末四碼或明確卡名提示。
- 可選的 `minimum_due`、`due_date`、`previous_balance`、`payments_credited`、`new_charges`。
- 每個關鍵欄位的 evidence，包含頁碼或文字行範圍、原始標籤與經過遮罩的短片段。
- 整合帳單或多幣別帳單的總額與分項核對資料。

Parser 不查 DB、不計算 ZenBill cycle、不選帳戶，也不把缺少的欄位推算成已知值。

### 共用正規化與驗證

- `normalizers.py`：嚴格解析金額、民國／西元日期、幣別與卡末四碼；拒絕同一欄位的多個候選值。
- `account_mapping.py`：以銀行、卡末四碼、幣別與明確卡名提示對應目前啟用的 ZenBill CREDIT account。結果必須恰好一筆。
- `validation.py`：驗證必填欄位、cycle gap、證據完整性、帳戶幣別、整合帳單小計與銀行啟用狀態。
- `statement.py batch`：維持唯一正式寫入邊界，在單一 transaction 中再次檢查帳戶、cycle、manual-source guard、冪等鍵與整批 upsert／rollback。

資料流為：

`Gmail → 解密／文字擷取 → 銀行 parser → 正規化 → 帳戶映射 → 安全驗證 → rollback／commit batch → 狀態與通知`

## 帳戶映射

`banks.json` 保留寄件者、主旨、密碼策略與銀行 ID，並新增或正規化可測試的帳戶提示。帳戶映射不得只靠帳戶名稱的寬鬆包含比對。

映射順序如下：

1. 銀行 ID 必須相同。
2. candidate 有卡末四碼時，帳戶必須有唯一一致的末四碼映射。
3. 帳戶幣別必須與 candidate 幣別相同。
4. 只有銀行帳單明確提供卡名、且設定存在完全匹配 alias 時，才使用卡名提示縮小結果。
5. 結果為零筆或多筆時回報 `ACCOUNT_MAPPING_MISSING` 或 `ACCOUNT_MAPPING_AMBIGUOUS`，整份附件隔離。

國泰世華、永豐、台新等多卡帳單必須先由 parser 劃分明確區段，再逐區段映射。不得以帳單總額任意分攤至多張卡。

## OCR 邊界

- PDF 文字層非空且通過基本品質檢查時，不執行 OCR。
- 文字層缺失或關鍵標籤無法形成可讀文字時，OCR 只輸出附頁碼與信心值的候選文字。
- 關鍵欄位使用 OCR 來源時，低於設定門檻、缺頁碼或缺已知欄位標籤都回報 `OCR_EVIDENCE_INSUFFICIENT`。
- OCR 不得將模型推論結果直接轉成 payload，也不得繞過 parser、帳戶映射或 validation。

## 狀態模型與遷移

每個 Gmail 附件使用以下狀態：

- `discovered`：已找到候選附件，尚未開始處理。
- `processing`：正在解密、擷取、解析或驗證。
- `retryable_error`：暫時性錯誤，等待自動重試。
- `quarantined`：資料歧義、未知版型或缺乏安全證據，禁止寫入。
- `validated`：解析、映射與安全檢查通過，尚未正式 commit。
- `committed`：已成功寫入 ZenBill。
- `duplicate`：相同附件或相同帳戶／帳期已存在相同 skill 資料，安全跳過。

狀態檔 schema 升版時，以一次性、可測試的 migration 處理舊值：

- `imported` → `committed`。
- `manual_conflict` → `quarantined`，錯誤碼保留為 `MANUAL_STATEMENT_CONFLICT`。
- `retryable_error` 保持不變並保留重試資訊。
- `permanent_error` → `quarantined`，保留原錯誤碼與附件唯一鍵；不會因 migration 自動重跑。

只有明確的 reset 命令可把指定附件從 `quarantined` 重設為 `discovered`。命令必須接受附件唯一鍵或經 dry-run 列出的本期篩選結果，先顯示將重設的附件，禁止全域清空狀態。

`processing` 在超過執行租約時間後視為中斷，下一次排程轉成 `retryable_error` 再處理，避免永久卡住。

## 錯誤分類與重試

### 可自動重試

- Gmail、附件下載、DB 或外部服務暫時失敗。
- PDF 解密工具或 OCR 工具逾時、程序暫時失敗。
- ZenBill transaction deadlock 或連線中斷。
- 排程在 `processing` 中途異常終止。

`retryable_error` 採有上限的指數退避，共最多 5 次嘗試。每次記錄 `attempt_count`、`next_retry_at` 與安全錯誤碼；耗盡後轉為 `quarantined` 並告警。

### 必須隔離

- 未知或不支援的 layout／parser version。
- 應繳金額、結帳日、幣別或卡片區段不唯一。
- ZenBill 帳戶對應為零筆或多筆。
- 多卡或多幣別小計無法與帳單總額核對。
- OCR 證據不足。
- 既有 `source=manual` 帳單衝突。
- 銀行尚未通過正式寫入啟用門檻。

修正 parser、fixture 或帳戶映射後，操作人員可先 dry-run 指定附件，再重設狀態並重跑。隔離不得被每日排程無限重試。

## 排程結果與告警

排程回合結果必須由附件結果彙整，不以 agent turn 是否拋錯作為成功判定：

- `success`：所有本輪候選附件均為 `committed` 或 `duplicate`。
- `partial`：至少一筆成功或重複，且仍有附件隔離或等待重試。
- `failed`：流程故障，或有待匯入帳單但本輪零筆成功／重複。
- `no_data`：本輪確實沒有新候選附件。

下列情況必須通知：

- 有新帳單但零筆寫入。
- 任何附件進入 `quarantined`。
- 自動重試次數耗盡。
- parser 偵測到未知 layout。
- rollback 結果與正式 commit 結果不一致。

通知只包含銀行、附件安全識別、錯誤碼、嘗試次數與下一步，不包含完整卡號、PDF 全文、身分證、生日或 PDF 密碼。

## 測試策略

### Parser 與 fixture

每家銀行都必須有：

- 金額、日期、幣別、卡末四碼與多卡區段單元測試。
- 統一輸出 schema、evidence 與錯誤碼的契約測試。
- 至少一份保留標籤、版面關係及數值關係的匿名 fixture；姓名、地址、完整卡號與可識別資訊必須遮蔽。
- 缺欄位、重複候選金額、未知 layout、錯誤密碼與掃描 PDF 等負面案例。
- parser 到 `statement.py batch --rollback` 的整合測試。
- 相同附件與相同帳戶／帳期重跑的冪等測試。

真實 PDF 只用於本機啟用驗證，不提交 repo；匿名 fixture 必須通過敏感資料掃描。

### 狀態與排程

- 舊 schema 到新 schema 的 migration，且 `permanent_error` 不會被自動重跑。
- `processing` 租約逾時恢復、5 次重試上限與指數退避。
- 指定附件 reset 的 preview 與套用；全域 reset 必須拒絕。
- 四種排程結果的彙整，特別是「有候選但零寫入」必須為 `failed`。
- 告警去重與敏感資料遮蔽。

### DB 安全

- 新增與更新 `source=skill` 帳單。
- 既有 `source=manual` 時整批 rollback。
- 整合帳單任一列驗證失敗時零寫入。
- rollback 與 commit 產生相同預期 row set。
- 第二次執行得到 `duplicate`，不新增資料或重複通知。

## 逐銀行啟用門檻

10 家 parser 與契約測試都屬交付範圍，但每家正式寫入 feature flag 獨立。每家必須同時符合：

1. 至少一份真實 PDF 成功解密並由該銀行 parser 解析。
2. `amount_due`、`statement_date`、`currency` 與卡片識別都有可追溯 evidence。
3. 每個 candidate 對應唯一 ZenBill 帳戶。
4. 多卡或多幣別小計與帳單總額一致。
5. `statement.py batch --rollback` 的 row set 正確。
6. 相同附件重跑被判定為 `duplicate`。
7. 人工核對 PDF 與預計寫入 payload 一致。

沒有真實信用卡帳單樣本的中國信託，以及尚未取得足夠樣本的其他銀行，保持 `quarantined`／寫入關閉並明確告警。

## 上線與本期回補

1. 部署 state migration、parser 契約、正規化、帳戶映射、驗證與 dry-run；所有銀行正式寫入先關閉。
2. 以現有 5 家本月 PDF 完成 parser 回歸、帳戶映射、rollback 與人工核對。
3. 從歷史信件補齊其他銀行真實驗證；找不到信用卡帳單的銀行維持關閉。
4. 各銀行逐一通過門檻後啟用，不做 10 家同時開關。
5. 連續 2 次排程沒有 parser、映射、rollback／commit 或告警異常後，移除舊的臨時欄位辨識路徑。

本期回補程序：

1. 匯出附件狀態與 `credit_card_statements` 受影響 row 的可還原備份。
2. preview 並只選本期受影響附件；不得清空所有狀態。
3. 對選定附件執行 dry-run，列出 `new`、`update`、`duplicate`、`quarantined`。
4. 人工核對 payload 後，再將選定附件重設為 `discovered` 並執行單一 transaction commit。
5. commit 後查詢 ZenBill，逐筆比對銀行、帳戶、結帳日、幣別與金額。
6. transaction 內任一列失敗即整批 rollback；保留安全診斷資料並告警。
7. 台新與星展既有資料以附件鍵及帳戶／帳期冪等鍵比對，不得新增重複帳單。

## 完成標準

- 10 家銀行都有獨立 parser、契約測試及匿名 fixture。
- 所有取得真實 PDF 的銀行都通過或明確未通過逐銀行啟用門檻。
- 本期可安全判定的帳單完成匯入；其餘帳單具體隔離，沒有靜默跳過。
- 排程不再把「有帳單但零寫入」回報為成功。
- 每筆結果可追溯到附件唯一鍵、parser version、layout ID 與關鍵欄位 evidence。
- manual-source guard、整批 rollback、冪等與敏感資料保護維持有效。
