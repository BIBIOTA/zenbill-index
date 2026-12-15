# 06 — 待收款項改版（Web）

**What to build:** `/shared-ledgers/:id/receivables` 換成設計稿「05 待收款項」，結算 API 與行為不變：

- 頁首：返回帳本、標題「待收款項」、主按鈕「一次結清」（有款項時）。
- 摘要卡：結清後淨額（「結清後{partner}要付你 / 你要付{partner}」，`amount-xl`）、你待收（金額、筆數）、你待付（金額、筆數）；全部由 `useReceivables` 結果加總（計算抽成純函式並測試，owner / partner 視角都要對）。
- 列表 ListRow：分類 emoji、說明、「日期 · 誰付」、金額（待收綠 `+`、待付紅 `−`）與「待收 / 你待付」、次要小按鈕「確認收款 / 確認付款」。
- 確認收款 / 付款 Dialog（手機 Sheet）：款項摘要 inset、收款 / 付款帳戶 Select（選填，排除信用卡）、說明「選了帳戶會記一筆 N 收入（支出）；不選只標為已結清」、錯誤訊息。
- 一次結清 Dialog：相抵後淨額 inset、帳戶 Select（選填）、說明、主按鈕「結清 N 筆」。
- 空狀態「都結清了」+「回到帳本」。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「05 待收款項」）

**Blocked by:** 01

**Status:** done（合進 `redesign`，2026-11-07）

- [x] 摘要計算純函式（淨額、待收、待付、筆數）與測試
- [x] 列表、兩個 Dialog / Sheet、空狀態依設計稿
- [x] 結算與一次結清 API 呼叫不變；錯誤顯示在 Dialog 內
- [x] Playwright 截 1280 / 390 × 淺 / 深（有款項、確認收款、一次結清、都結清了），與設計稿並排確認
- [x] Web `npm run build` 通過、本頁 lint 無錯誤；shared 測試 356 個通過

**實作備註：** 攔截 settle / settle-all 確認 payload 不變（未選帳戶時為 `{}`）；未在 dev 實際結算。
