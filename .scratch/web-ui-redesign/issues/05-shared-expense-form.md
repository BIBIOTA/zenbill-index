# 05 — 共同支出新增 / 編輯 / 記錄還款改版（shared + Web）

**What to build:** `/shared-ledgers/:id/expenses/new`、`…/:eid/edit`（含從待收款進入的記錄還款）換成設計稿「04 共同支出新增／編輯」，送出資料、鎖定規則與驗證不變：

- 欄位順序：金額（`zb-input--amount`、幣別前綴、倍數換算提示保留）→ 分類（6 顆 emoji 按鈕，還款只在還款流程）→ 說明 + 日期（≥ 768 並排）→ 誰付的（SegmentedControl：你 / {partner}）→ {partner} 付款方式（僅對方付時；Select；說明「只是記錄用」；載入中 / 讀取失敗狀態沿用 `resolvePartnerPaymentMethodField`）→ 入帳帳戶唯讀（編輯且有連動交易）→ 「同時記入個人帳戶」區塊（新增且你付時；勾選後：入帳帳戶〔同幣別〕、商家〔可快速新增〕、個人分類；預設不勾選）→ 分攤方式（SegmentedControl：均分 / 全算你 / 全算{partner} / 自訂；自訂時兩欄金額與合計提示）。
- 分攤 label 抽到 `@zenbill/shared`（例如 `getSplitMethodLabel(method, { isOwner, partnerName })`），04 詳細頁共用。
- 鎖定：欄位 disabled + 鎖頭與 `SHARED_EXPENSE_LOCK_REASONS` 文字；還款紀錄整頁唯讀（頂部說明、只剩「返回」）。
- 錯誤：送出失敗以頁首 alert 顯示，保留「（無法修改：…）」補充。
- ≥ 1024 右側「分攤預覽」卡（總額、比例條、你 / {partner} 金額、記錄後結果、記入個人帳戶時的帳戶與金額〔整筆總額〕）；全部由表單當下值計算，不打 API。
- < 768：無底部分頁；頂欄「✕ + 標題」；底部固定送出列（分攤摘要 + 主按鈕）。
- 標題：新增支出 / 編輯支出 / 記錄還款 / 還款紀錄；主按鈕：新增支出 / 儲存 / 記錄還款。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「04 共同支出新增／編輯」）

**Blocked by:** 01

**Status:** done（root 84968a0、frontend e8d469a，合進 `redesign`，2026-11-07）

- [x] 欄位順序、分類按鈕、兩個 SegmentedControl 依設計稿；送出 payload 與改版前相同
- [x] `getSplitMethodLabel` 移到 shared 並有測試；04 詳細頁改用
- [x] 鎖定與還款紀錄唯讀狀態；記錄還款模式
- [x] 分攤預覽（桌面）與底部送出列（手機），計算有單元測試（均分、全算、自訂、還款）
- [x] 「同時記入個人帳戶」預設不勾選，行為不變
- [x] Playwright 截 1280 / 390 × 淺 / 深（新增、對方付、自訂、部分鎖定、還款紀錄、記錄還款），與設計稿並排確認
- [x] Web `npm run build` 通過；shared 測試 353 個通過；本頁 lint 仍有 4 個既有 set-state-in-effect 錯誤（未改動邏輯，見備註）

**實作備註：**
- 「記錄還款」沿用現行入口：新增時選「還款」分類即切換為還款模式（標題、欄位名、分攤由系統設定）；編輯時不能選還款。待收款頁沒有入口（設計稿的假設已更正）。
- 預覽與底部送出列顯示實際金額（輸入值 × 倍數），已結清的支出效果固定為「已結清，不影響待收款」。
- `AppLayout` 用 `isFormRoute()` 在表單頁隱藏手機頂欄與底部分頁；目前只有共同支出新增／編輯，issue 10 交易表單再加入。
- SegmentedControl 的 block 模式在 <768 不換行、縮小字級（「全算Momo」在 390px 不再折行）。
- 驗證：攔截 POST／PUT，確認新增（自訂分攤）與未改動直接儲存的編輯 payload 與原值一致；未寫入 dev 資料。
- 本頁 4 個 `react-hooks/set-state-in-effect` 錯誤（付款人預設、還款分攤、切換付款人時清空欄位）為既有邏輯，這次只換畫面未動；要修需把 effect 改成事件處理，建議另開 issue。
