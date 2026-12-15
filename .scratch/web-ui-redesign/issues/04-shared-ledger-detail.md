# 04 — 共同帳本詳細改版（Web）

**What to build:** `/shared-ledgers/:id` 換成設計稿「03 共同帳本詳細」，所有既有功能保留：

- 頁首：返回「共同記帳」、夥伴頭像、帳本名稱、「與 {partner} · {幣別}」、狀態標籤；動作「同步 Sheet」（次要）、「新增支出」（主要；< 768 為 FAB）。同步結果改為 toast（「同步完成：推送 N 筆，拉取 N 筆」/「目前沒有需要同步的資料」）。
- 對方未加入（owner 才看得到）：警示區塊 +「複製邀請連結」，取代原本的按鈕；說明沿用 `INVITE_LINK_HINT`。
- 摘要單一卡片：待收付為主角（`amount-xl`，附「查看待收款」連到 `/shared-ledgers/:id/receivables`，取代原按鈕）＋總支出、你的部分、{partner}的部分。桌面一排四格；手機：待收付一排、總支出一排、你 / {partner} 並排。
- 分頁「支出明細 / 帳本設定」（SegmentedControl）。分頁寫入網址 `?tab=settings`，預設支出明細；「帳本設定」只有 owner 看得到（partner 只有支出明細，不顯示分頁切換）。
- 支出明細：搜尋 + 篩選 chip（分類、付款人、{partner}的付款方式）、已套用條件可移除、「清除條件」、篩選結果筆數與合計；網址同步行為不變。≥ 768 用 Table（日期、說明〔emoji、已結算、Agent 記錄標籤、分類〕、付款、分攤、總額、你、{partner}、編輯 / 刪除），< 768 用 ListRow（點列 → 編輯；「⋯」開 Sheet：編輯、刪除；還款列無編輯）。分頁器改為「第 N 頁 · 共 N 筆」+ 上下頁按鈕。
- 帳本設定：Google Sheet 卡（狀態 inset、Sheet ID 欄位與說明、Service Account JSON 上傳、儲存、解除綁定〔Dialog 確認〕）、名稱對照（你 / {partner} 各自 chip + 輸入新增）、帳本幣別 Select。
- 刪除支出、解除綁定改用 Dialog，取代 `confirm()`；刪除文案說明連動的個人交易與帳戶餘額影響（有連動時）。
- 用詞：「我 / 對方」→「你 / {partner}」；分攤「均分、全算你、全算{partner}、自訂」（FULL_OWNER / FULL_PARTNER 依目前使用者是 owner 或 partner 對應；與 05 共同支出表單同一組 label，抽到 shared）；「🤖 Agent」→「Agent 記錄」標籤。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「03 共同帳本詳細」）

**Blocked by:** 01

**Status:** done（root d86e960、frontend db0f5e8，合進 `redesign`，2026-11-07）

- [x] 頁首、邀請提示、摘要卡依設計稿；手機摘要排列（待收付 / 總支出 / 你＋{partner}）
- [x] `?tab=settings` 分頁（實作時更正：partner 也有設定分頁，可改名稱對照、看 Sheet 狀態；Sheet 編輯與幣別僅 owner）
- [x] 支出明細 Table / ListRow 兩種呈現，篩選 chip 與網址同步、結果摘要、分頁器
- [x] 手機列「⋯」動作 Sheet
- [x] 帳本設定三張卡；Sheet 綁定 / 重新上傳憑證 / 解除綁定行為不變
- [x] 刪除支出、解除綁定改 Dialog；同步結果改 toast
- [x] Playwright 截 1280 / 768 / 390 × 淺 / 深（含設定分頁、篩選中、刪除確認），與設計稿並排確認
- [x] Web `npm run build` 通過、改動檔案 lint 無錯誤（全站仍有既有錯誤，見 issue 01 備註）；shared 測試 344 個通過

**實作備註：**
- 付款人改用 `isOwnerPaidExpense(exp, owner_id)`（依金額 / `paid_by_owner`）判斷，因為 `payer_name` 存的是輸入或 Sheet 同步來的名字，不是 owner/partner。
- 篩選用新元件 `FilterChip`（外觀為 chip、內部為原生 `<select>`）；同步結果用新元件 `Toast`。
- 名稱對照改為常駐可編輯（原為先按「編輯」），輸入框失焦時也會加入；每組第一個名字是寫回 Sheet 用的名字。
- 刪除對話框只在有 `expense_transaction_id` 時說明會連帶刪除個人交易並加回餘額。
- 驗證：同步與邀請以攔截 API 模擬已綁定 Sheet、對方未加入；換頁 `?page=2`、搜尋 `?q=` 用 dev 真實資料確認。
