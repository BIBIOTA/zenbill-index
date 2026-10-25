# 信用卡帳單全自動匯入設計

## 目標

每天 09:30（`Asia/Taipei`）由 OpenClaw 檢查 Gmail 中本月新收到的信用卡電子帳單，依銀行規則從單一持卡人秘密資料即時推導 PDF 密碼，將可明確判讀且通過安全檢查的帳單摘要匯入 ZenBill，完成後在 ZenBill 通知中心建立通知並向 APP 發送 Expo push。只有異常或需要人工判斷時才打擾使用者。

本功能只處理信用卡帳單摘要（應繳總額、最低應繳、截止日等），不做逐筆交易對帳，也不新增或修改消費交易。

## 已確認決策

- 採用 OpenClaw agent 排程編排，重用 ZenBill repo 既有 `credit-card-statement-import` skill 與 `statement.py`。
- 每天 09:30 執行，時區固定為 `Asia/Taipei`。
- 採全自動模式，且只支援 Yuki 本人的單一持卡人 profile `primary`。
- macOS Keychain 只保存一份完整身分證字號與一份西元生日；銀行 PDF 密碼在執行時依非敏感規則於記憶體中即時推導，不保存每家銀行的最終密碼。
- Yuki 為本國籍；中國信託採本國籍規則（完整身分證字號，英文大寫）。
- 玉山使用預設規則（完整身分證字號，英文大寫），不設計銀行自訂密碼 override。
- OpenClaw Secret Store 目前無法把值安全交給本機 PDF decoder，因此不適用於此用途。
- 同帳戶、同帳期若已有 `source=manual` 的帳單，不覆蓋，改為通知使用者處理。
- 整合帳單必須整批通過驗證並原子寫入；任何一張卡失敗時整批不寫入。
- 匯入成功後建立 ZenBill APP 通知並 best-effort 發送 Expo push。

## 架構

### 1. OpenClaw 排程

建立一個 automation；完成 rollback proof 前保持 disabled，通過所有啟用條件後才設為 enabled：

- cron：`30 9 * * *`
- timezone：`Asia/Taipei`
- 工作目錄：ZenBill repo
- payload：agent turn，明確要求載入 `credit-card-statement-import` skill 的 unattended workflow
- 正常無新帳單時靜默；只有成功匯入或異常才通知

排程負責 Gmail 搜尋、附件下載、選擇銀行策略、從單一持卡人 profile 推導解密密碼、解析欄位、呼叫匯入工具，以及更新處理狀態；ZenBill 工具負責 DB 安全檢查、原子寫入與 APP 通知。

### 2. 持卡人秘密資料與密碼推導

macOS Keychain 只保存下列兩個 generic-password 項目，account 固定為 `primary`：

| Service | 格式 | 用途 |
|---|---|---|
| `zenbill.statement.identity-number` | 台灣本國籍身分證字號，英文統一轉大寫 | 完整身分證策略與尾碼策略 |
| `zenbill.statement.birth-date` | 西元生日 `YYYYMMDD` | 台新、星展的生日片段 |

不建立 `zenbill.statement.override.<bank>`，也不保存任何推導完成的銀行密碼。若未來使用者在銀行端改成自訂密碼，該銀行回報 `PDF_PASSWORD_REJECTED` 並停止；本版本不猜測或嘗試其他組合。

首次設定必須由使用者在 Mac Terminal 使用 masked prompt 輸入；`-w` 不得附值，避免秘密進入 shell history 或 process arguments：

```bash
security add-generic-password -a primary -s zenbill.statement.identity-number -U -w
security add-generic-password -a primary -s zenbill.statement.birth-date -U -w
```

設定檢查工具只能回報項目是否存在、身分證格式與檢查碼是否有效、生日是否為有效的 `YYYYMMDD`，不得輸出原值。完整 Keychain 值不接受 chat 明文。

每次解密時，helper 依銀行策略只讀必要項目，在記憶體中正規化與組合密碼，再以 stdin 傳給 `qpdf --password-file=-`。若 qpdf 因特定 PDF 加密實作相容性拒絕，才以同一密碼、同樣只走 stdin 的 macOS PDFKit helper 解鎖；不得藉 fallback 改試其他密碼。PDFKit helper 由 repo 內固定 source 編譯到 run-scoped 暫存目錄。任一路徑產生的解密副本只交給 `pdftotext`；成功與失敗都必須清除整個目錄。下載的加密 PDF 同樣只放在該暫存目錄。

秘密、原始個資與推導密碼不得寫入 repo、銀行設定、OpenClaw prompt、狀態檔、ZenBill DB、通知、log、錯誤訊息、命令輸出或 process argv。為了每日無人值守，登入中的同一 macOS 使用者及獲授權的 `/usr/bin/security` 可讀取 Keychain 項目；本設計不聲稱能同時做到無人值守與每次人工解鎖。

### 3. 銀行設定

`.claude/skills/credit-card-statement-import/banks.json` 只保存非敏感資料：穩定銀行識別碼、顯示名稱、實際寄件者、信用卡帳單主旨條件、密碼策略、生效日期與 ZenBill 帳戶名稱提示。寄件者與主旨條件必須排除綜合存款、一般電子對帳單與其他非信用卡文件。

ZenBill 目前 24 個信用卡帳戶涉及 10 家發卡行。以實際帳單信件為主要證據、銀行官方說明交叉驗證後，設定如下：

| 銀行 | 密碼策略 | 規則與狀態 |
|---|---|---|
| 中國信託 | `identity_full_upper` | 密碼規則保留；目前只觀察到銀行／存款電子對帳單，郵件匹配停用，待下一封真正信用卡帳單確認 header |
| 兆豐 | `identity_full_upper` | 本國自然人使用完整身分證字號，英文大寫 |
| 台新 | `identity_suffix_2_birth_mmdd` | 身分證後 2 碼＋生日 `MMDD`；自 2024-12 帳單起適用 |
| 國泰世華 | `identity_full_upper` | 完整身分證字號，英文大寫 |
| 台北富邦 | `identity_full_upper` | 使用預設完整身分證字號；信箱最新信用卡帳單較舊，待下一封新帳單再確認 |
| 星展 | `identity_suffix_4_birth_mmdd` | 身分證後 4 碼＋生日 `MMDD` |
| 永豐 | `identity_full_upper` | 本國自然人使用完整身分證字號，英文大寫 |
| 玉山 | `identity_full_upper` | 設計採預設完整身分證字號且不使用 override；2026-07 至 2026-09 真實信用卡 PDF 均拒絕此推導值，因此正式啟用前保持阻擋 |
| 聯邦 | `identity_full_upper` | 完整身分證字號，英文第一碼大寫 |
| 華南 | `identity_full_upper` | 完整身分證字號 |

三個策略的輸出定義：

- `identity_full_upper`：正規化後的完整身分證字號。
- `identity_suffix_2_birth_mmdd`：身分證最後 2 碼串接生日的月日 4 碼。
- `identity_suffix_4_birth_mmdd`：身分證最後 4 碼串接生日的月日 4 碼。

銀行策略必須明確指定，不得在失敗後輪試其他策略。本月自動化只使用現行規則；2024-12 以前的台新歷史帳單不進入 unattended workflow，仍由互動式匯入依該封信件記載的規則處理。

### 4. 舊憑證遷移

- `banks.json` 移除每家銀行的 `keychain_service`，改存非敏感 `password_strategy` 與 `effective_from`。
- `unattended.py` 改從 account `primary` 的兩個固定 Keychain service 取值。
- 舊的 `zenbill.credit-card-statement.<bank>` Keychain 項目先保留，不自動刪除，也不再由新流程讀取。
- 新流程以真實帳單完成 rollback 驗證後，只列出可移除的舊 service 名稱；刪除屬破壞性動作，必須另行取得使用者確認。
- 附件唯一鍵、既有處理狀態與匯入冪等資料不變，不因憑證模型遷移而重新匯入。

### 5. Gmail 掃描與處理狀態

每次只搜尋本月收到、含 PDF 附件的信用卡帳單信件。搜尋結果仍需讀取寄件者、主旨、內文與 PDF 開頭，排除存款或綜合帳戶對帳單中的非信用卡區塊。

以 `gmail_message_id + attachment_id` 作為附件唯一鍵，狀態寫入 OpenClaw workspace 的 `state/zenbill-credit-card-statement-import.json`。狀態至少記錄：

- 銀行識別碼、message id、attachment id
- 首次與最後處理時間
- `imported`、`manual_conflict`、`retryable_error` 或 `permanent_error`
- 寫入的 statement id／account id／cycle end（成功時）
- `notification_status`（`pending`、`sent` 或 `failed`）
- ZenBill notification id（通知資料已建立時）
- 不含 PDF 內容或個資的錯誤代碼

`imported` 不重跑 DB 寫入；若其 `notification_status=failed`，下次排程只重試尚未完成的通知步驟。若 notification id 已存在，只重送 push，不重複建立通知中心資料。`manual_conflict` 與 `permanent_error` 不在每日排程重試，除非附件唯一鍵改變或使用者明確重設。`retryable_error`（例如必要 Keychain 項目缺少、暫時無法連線）在下一次排程重試，但同一錯誤一天最多通知一次。

## 資料流程與安全檢查

1. 搜尋本月候選信件並列出 PDF 附件。
2. 排除狀態為 `imported`、`manual_conflict` 或 `permanent_error` 的附件。
3. 依寄件者與信用卡帳單主旨唯一選定銀行，依帳單月份選擇密碼策略，從單一持卡人 Keychain profile 只讀取該策略需要的資料並即時推導密碼。信件內規則作為稽核依據；選不到唯一銀行或策略時停止。
4. 確認 PDF 為信用卡帳單，並抽出 `amount_due`、`minimum_due`、`due_date`、`statement_date`、`previous_balance`、`payments_credited`、`new_charges`；找不到的選填欄位存 `null`，不得推算。
5. 依卡號末碼、卡名與幣別對應唯一 ZenBill CREDIT account。對應為零個或多個時停止，不寫入。
6. 以既有 cycle 規則將銀行結帳日對應到 `cycle_end`。`gap_days > 7`、缺少結帳日或帳期不明時停止，不寫入。
7. 多幣別各自對到同幣別帳戶，不換匯。
8. 整合帳單先按 ZenBill 既有規則分卡，驗證各卡 `amount_due` 加總等於銀行總額；差額不為零或歸屬有歧義時整份停止。
9. 匯入工具在單一 DB transaction 內重新驗證所有帳戶、cycle end、必填欄位與既有 statement：
   - 任一既有 statement 的 `source=manual`，整批 rollback 並回傳 `manual_conflict`。
   - 其他既有 statement 可依現行 whole-row replace 語意更新為 `source=skill`。
   - 整合帳單所有列一次 commit；不得部分成功。
10. DB commit 成功後立即把附件狀態標成 `imported`，保存 statement references，避免後續步驟失敗造成重複寫入。
11. 逐卡重新執行 estimate，產出帳單金額、ZenBill 預估與 diff；查核失敗需回報，但不再次匯入。
12. 寫入一筆 ZenBill notification，並以既有 Expo push 路徑 best-effort 推播；依結果更新 `notification_status`。

## ZenBill 匯入工具調整

擴充 `.claude/skills/credit-card-statement-import/scripts/statement.py`，提供機器可判讀、可測試的批次介面：

- 接收一份不含密碼與 PDF 文字的 JSON payload。
- 在 transaction 內對全部列做 validation、manual-source guard 與 upsert。
- 成功輸出固定 JSON schema，含每列 statement 與 estimate。
- 失敗輸出穩定的錯誤代碼，且 DB 無任何變更。
- 保留既有互動式單筆命令，避免破壞目前人工工作流。
- `--rollback` 能完整演練批次寫入與保護規則。

skill 文件新增「排程／unattended workflow」章節，互動式 workflow 仍維持逐筆確認；只有排程模式可在所有自動安全條件成立時略過人工確認。

## APP 通知

新增通知類型 `CREDIT_CARD_STATEMENT_IMPORTED`。一次排程執行對同一使用者合併成一筆通知：

- 標題：`信用卡帳單已更新`
- 內文：列出銀行／卡片、帳期及應繳金額；多張卡時以精簡摘要呈現
- `resource_type=notifications`，點擊 push 進入通知中心

DB notification 建立失敗視為匯入後異常：帳單資料不回滾，附件維持 `imported` 並將 `notification_status` 記為 `failed`，下次只重試通知。Expo push 是 best-effort；push 失敗不回滾 DB notification 或帳單，錯誤交由排程回報。

異常通知使用相同通知中心／push 能力；若 ZenBill 通知路徑本身不可用，OpenClaw automation 的 failure delivery 作為最後備援。

## 錯誤分類

### 可重試

- Gmail、Docker、DB 或 Expo 的暫時性連線問題
- `IDENTITY_NOT_CONFIGURED`
- `BIRTH_DATE_NOT_CONFIGURED`
- `PDF_PASSWORD_REJECTED`（可能是銀行規則改版或使用者改成自訂密碼）

### 需人工處理，不自動重試

- `source=manual` 衝突
- 無法唯一對應 ZenBill 帳戶
- `amount_due`、結帳日或帳期不明
- cycle 日期差超過 7 天
- 整合帳單小計不符或差額歸屬有歧義
- PDF 格式改版導致欄位來源無法證明
- `IDENTITY_INVALID_FORMAT` 或身分證檢查碼錯誤
- `BIRTH_DATE_INVALID_FORMAT`
- `PASSWORD_RULE_UNSUPPORTED`

所有錯誤訊息可包含銀行、信件主旨、附件識別碼與安全的錯誤原因，不得包含 PDF 密碼、完整身分證字號、完整卡號或帳單全文。

## 測試策略

### 純函式與 CLI 測試

- 附件唯一鍵與狀態轉移。
- 本月 Gmail 日期範圍（含跨年）。
- 本國籍身分證格式、英文正規化與檢查碼。
- `YYYYMMDD` 日期驗證與 `MMDD` 擷取。
- 三種銀行密碼策略的推導結果。
- 台新 2024-12 規則生效日期，且更早帳單會退出 unattended workflow。
- 單卡、多幣別與整合帳單 payload validation。
- `source=manual` 時整批拒絕。
- 第二次處理同附件不重複寫入或通知。
- 通知摘要在單卡與多卡時的格式。
- log、例外、argv、狀態 JSON 與通知不含身分證、生日、推導密碼或 PDF 全文。
- qpdf 與 PDFKit fallback 都只能透過 stdin 接收同一個推導密碼；密碼不進 argv，且成功與失敗路徑都會刪除 helper、下載檔與解密暫存檔。

### 銀行設定測試

- 已觀察到的 9 家信用卡帳單寄件者與主旨各自只匹配正確銀行；中信在真正信用卡 header 出現前維持停用。
- 排除中信一般電子對帳單，以及兆豐、台新、永豐、玉山等綜合存款或一般電子對帳單。
- ZenBill 的 24 個信用卡帳戶都能映射到唯一發卡行。
- 10 家銀行都有明確且受支援的密碼策略。

### DB rollback 整合測試

以歷史帳單的去識別化 fixture 驗證：

- 新增單一卡片帳單。
- 更新既有 `source=skill` 帳單。
- 遇到既有 `source=manual` 時零寫入。
- 整合帳單其中一列失敗時零寫入。
- 所有列成功時 statement、source 與 estimate 正確。

### 排程驗證

- 先以 `--rollback` 手動 force-run automation。
- 驗證 Gmail 候選、單一持卡人 Keychain 讀取、密碼推導、PDF 解密、解析、狀態檔與通知內容。
- 當期已有帳單的銀行必須各自通過 rollback；富邦在下一封新帳單抵達前標記為「規則待新帳單確認」，解密失敗時只通知、不寫入也不輪試其他策略。
- 使用測試通知確認 ZenBill 通知中心與實機 push。
- 驗證「無新帳單」不產生通知。
- 通過後才啟用每日 09:30 正式排程。

## 啟用條件

- `zenbill.statement.identity-number` 與 `zenbill.statement.birth-date` 均存在，且只以不洩漏原值的方式通過格式驗證。
- 純函式、銀行設定、安全、DB rollback 與通知測試全部通過。
- 當期信箱中已有帳單的每家銀行都完成真實 PDF rollback 驗證。
- 富邦可以在尚無新帳單可驗證時保持「規則待新帳單確認」，但新帳單首次出現時必須先 rollback；不得因推導失敗而輪試其他密碼。
- 在以上條件成立前，OpenClaw automation 必須維持 disabled 與 rollback-only。

## 驗收條件

- 新帳單在下一次 09:30 執行後自動出現在正式 ZenBill DB。
- 同一附件連續執行兩次只產生一份帳單結果與一筆成功通知。
- 手動帳單永不被自動覆蓋。
- 整合帳單不會出現部分寫入。
- 完整身分證字號與生日只各保存一份於 macOS Keychain；銀行最終密碼不落地，repo、設定、狀態檔、logs、錯誤、通知與 process argv 均無原始個資或推導密碼。
- 成功匯入可在 ZenBill APP 通知中心看到，且有 push token 時會嘗試發送 Expo push。
- 任何歧義或驗證失敗都不寫入帳單，並提供不含敏感資料的可處理原因。

## 不在本次範圍

- 信用卡逐筆交易對帳或自動補交易。
- 自動猜測 PDF 密碼、卡片對應或整合帳單差額歸屬。
- 修改信用卡 closing day 或 ZenBill 帳務計算規則。
- 把 Gmail OAuth 或排程搬入 ZenBill backend worker。
- 多持卡人 profile、外籍人士或公司戶密碼規則。
- 銀行自訂密碼 override；若使用者日後改成自訂密碼，先停止並另行設計。
