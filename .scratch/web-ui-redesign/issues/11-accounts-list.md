# 11 — 帳戶列表改版（shared + Web）

**What to build:** `/accounts` 換成設計稿「10 帳戶列表」，所有帳戶操作（新增、編輯、封存、取消封存、永久刪除、股票買入、股價刷新）不變：

- 頁首：標題「帳戶」、通知鈴、主按鈕「新增帳戶」（< 768 FAB）。
- 資產總覽卡：TWD 淨資產為主數字、資產 / 負債為次；其他幣別一列 inset（已封存不計入，沿用 `selectableAccounts`）。
- 依類型分組（現金、銀行、加密貨幣、股票、信用卡；空組不顯示），每組一張 flush card：組標題 + 附註（股票「股價更新於 HH:mm」）+ **組小計**（依幣別分開列出，如「NT$ 120,000 · ¥50,000」，前端加總，抽 shared 純函式並測試）。
- 帳戶列：類型色小方塊 + 名稱首字、名稱（股票用 `formatStockLabel`）、meta（銀行：代號 銀行名 · 幣別；信用卡：結帳日 / 繳費日；股票：股數 · 現價）、餘額、副行（股票報酬率；信用卡近期應繳以 warning 色、已繳清）、「自動扣款」tag。≥ 768 hover 顯示編輯 / 封存；< 768「⋯」開 Sheet。
- 已封存：可收合列（「N 個帳戶，不計入資產總覽」），每列「取消封存」+ 紅字「永久刪除」。
- 新增帳戶 Dialog（手機 Sheet）：類型 SegmentedControl（銀行 / 信用卡 / 現金 / 股票）；欄位與現在相同；股票送出鈕「買入並新增」。
- 封存 / 永久刪除確認 Dialog（文案依設計稿）；後端擋下時的錯誤 Dialog 沿用現行訊息。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「10 帳戶列表」）

**Blocked by:** 01

**Status:** done（root 1f67781、frontend dbe1da1，合進 `redesign`，2026-11-08）

- [x] 分組列表、組小計（依幣別）shared 純函式與測試
- [x] 帳戶列各類型 meta / 副行；hover 動作與手機「⋯」
- [x] 已封存區、新增帳戶 Dialog、確認 Dialog 依設計稿；行為不變
- [x] Playwright 截 1280 / 390 × 淺 / 深（一般、展開已封存、新增銀行 / 信用卡 / 股票、封存確認、手機「⋯」sheet、後端擋下封存），與設計稿並排確認
- [x] Web `npm run build` 通過、改動檔案 lint 無錯誤（1 個既有 exhaustive-deps warning）；shared 測試 374 個通過

**實作備註：**
- shared 新增 `sumBalancesByCurrency`、`formatCreditCardCycle`（繳費日晚於結帳日為「當月」，否則「次月」）、`formatStockPriceUpdatedTime`（今天 `HH:mm`、其他日 `M/D HH:mm`；總覽股票卡也改用）。
- 新增帳戶抽成 `components/accounts/CreateAccountDialog.tsx`、帳戶列 `AccountRow.tsx`；股票扣款帳戶、信用卡扣款帳戶改用 SearchableSelect。
- 信用卡副行取自 `useCreditCardDues`：未繳「M/D 應繳 …」（≤ 3 天 warning 色）、已繳清（綠）。「Auto-pay」改「自動扣款」tag。
- 確認 / 錯誤 Dialog 取代舊 `ConfirmDialog`；封存與刪除文案依設計稿，後端 409 原因清單沿用。
- 驗證（攔截寫入）：新增銀行 / 信用卡（含自動扣款帳戶）/ 買入股票、永久刪除的 payload 正確；封存以 mock 409 確認錯誤 Dialog。
