# 20 — TPASS 2.0 悠遊卡設定改版（Web）

**What to build:** `/settings/tpass` 換成設計稿「19 TPASS 設定」，設定身分資料、手動同步、解除設定、卡片列表與導向卡片詳細的行為不變：

- 頁首：「‹ 設定」、標題「TPASS 2.0 悠遊卡」、副標「同步登錄卡片與每月官方回饋」。
- 身分資料卡：狀態 tag（已同步 brand / 同步中 info + spinner / 同步異常 danger）、`<dl>` 身分證字號（遮罩）與最後同步、異常時紅底提示（沿用 `sync_error` 文案）、「手動同步」+ 紅字 ghost「解除設定」。
- 卡片列表（flush card，標題旁張數）：卡片 icon、遮罩卡號、登錄狀態 tag、早鳥資格 tag、meta「卡別 · 關聯帳戶 / 未關聯帳戶」、右側「{N} 月回饋 金額」或「—」、chevron；底部說明。空狀態「尚無卡片，請執行手動同步。」、載入骨架沿用。
- 未設定表單：身分證字號／居留證號 + 出生年月日（≥ 768 並排）、錯誤訊息、主按鈕「儲存並同步」靠右。
- 解除設定 Dialog。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「19 TPASS 設定」）

**Blocked by:** 01

**Status:** done（frontend 45e5f12，合進 `redesign`，2026-11-08）

- [x] 身分資料卡三種同步狀態
- [x] 卡片列表（含月份標示的回饋）
- [x] 未設定表單與錯誤
- [x] 解除設定 Dialog
- [x] Playwright 截 1280 / 390 × 淺 / 深（已同步、同步中、同步異常、未設定、設定失敗、解除確認），與設計稿並排確認
- [x] Web `npm run build` 通過、本頁 lint 無錯誤

**實作備註：**
- 手機頂欄未加「‹ 設定」返回：本頁也是「更多」的項目，從更多進來返回設定會怪；桌面頁首保留「‹ 設定」。
- 設定表單改 `<form>`；儲存失敗兩欄標 `aria-invalid`、修改即清除。解除失敗顯示在 Dialog 內。
- 驗證（攔截寫入；status 以 mock）：PUT `/tpass/credentials` 後接 POST `/tpass/sync`、手動同步 POST、解除 DELETE；卡片列連到 `/settings/tpass/cards/:id`。dev 卡片皆無 `recent_summary`，顯示「最近回饋 —」。
