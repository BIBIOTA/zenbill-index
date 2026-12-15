# 19 — 電子發票設定改版（Web）

**What to build:** `/settings/einvoice` 換成設計稿「18 電子發票設定」，綁定 / 解除綁定 API 與欄位不變：

- 頁首：「‹ 設定」返回、標題；手機頂欄返回到設定。
- 已綁定：綠勾狀態卡（「已綁定電子發票載具」「發票會每天自動同步到『發票』」）、上次同步 inset、「前往發票」+ 紅字 ghost「解除綁定」。
- 未綁定：「綁定手機條碼載具」+ 說明、手機條碼、驗證碼（password，說明「只用來登入電子發票平台抓取發票。」）、主按鈕「綁定載具」（靠右；綁定中…）；失敗訊息「綁定失敗，請確認手機條碼與驗證碼是否正確。」並標記兩欄 `aria-invalid`。
- 解除綁定改 Dialog（「解除後就不會再同步新的發票；已經同步的發票不受影響。」）。
- 載入中骨架。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「18 電子發票設定」）

**Blocked by:** 01

**Status:** done（frontend 7bd1d22，合進 `redesign`，2026-11-08）

- [x] 已綁定 / 未綁定 / 失敗 / 載入四種狀態
- [x] 解除綁定 Dialog
- [x] Playwright 截 1280 / 390 × 淺 / 深（已綁定、未綁定、綁定失敗、解除確認、載入中），與設計稿並排確認
- [x] Web `npm run build` 通過、改動檔案 lint 無錯誤

**實作備註：**
- 新增共用機制 `navItems.subPage(pathname)`：子頁的手機頂欄改為「‹ 返回 + 置中標題」。目前登記 `/settings/einvoice`（→ 設定）與 `/settings/tpass/cards/:id`（標題「悠遊卡紀錄」→ TPASS 設定，供 issue 21）。
- `Field` 沒有 `error` 時保留子元件自己的 `aria-invalid`（原本會被蓋成 undefined）。綁定失敗時兩欄標 `aria-invalid`，修改任一欄即清除錯誤。
- 綁定改 `<form>`（Enter 可送出）；解除失敗顯示在 Dialog 內。
- 驗證（攔截寫入；未綁定 / 失敗 / 載入以 mock）：POST `/einvoice/credentials` payload、DELETE、手機返回鍵導向 `/settings`。
