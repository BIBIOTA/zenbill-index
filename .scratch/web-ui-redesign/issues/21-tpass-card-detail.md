# 21 — TPASS 卡片詳細改版（Web）

**What to build:** `/settings/tpass/cards/:id` 換成設計稿「20 TPASS 卡片詳細」，關聯信用卡帳戶、月彙總、官方連結行為不變：

- 返回「‹ TPASS 2.0 悠遊卡」；卡片標頭：icon、完整卡號、「卡別 · 遮罩卡號」、登錄狀態 / 早鳥資格 tag。
- 關聯信用卡帳戶 Select（只列信用卡、可解除）+ 說明「關聯後，回饋會顯示在該信用卡的帳戶頁。」；409 錯誤沿用「此信用卡帳戶已關聯其他卡片…」文案並標 `aria-invalid`。
- 月彙總卡（新到舊）：「YYYY/MM 官方月彙總」+「官方核定」tag；三格 inset（官方回饋總計、系統預估差異、領取日期）。
  - ≥ 768：Table（運具、次數、金額、回饋、綠色加碼）+ **合計列**（回饋合計、綠色加碼合計）。
  - < 768：每運具一列（名稱、「N 次 · 金額」、回饋、有綠色加碼時綠字副行；次數 0 淡化）+ 灰底合計列「回饋 X ＋ 綠色加碼 Y」= 官方回饋總計。
  - 合計為前端加總（抽純函式並測試；與 `official_total_reward_amount` 不一致時以官方總計為準並在 console 警告）。
- 官方逐筆紀錄：灰底區塊（說明 + 外部連結按鈕，新分頁）。
- 載入失敗空狀態、彙總載入骨架、「尚無官方月彙總」空狀態。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「20 TPASS 卡片詳細」）

**Blocked by:** 01

**Status:** done（root 122d633、frontend d8e73b9，合進 `redesign`，2026-11-08）

- [x] 卡片標頭與關聯帳戶（含錯誤）
- [x] 月彙總：桌面表格 + 合計列、手機列表 + 合計列；合計純函式與測試
- [x] 官方連結區塊、空 / 錯誤 / 載入狀態
- [x] Playwright 截 1280 / 390 × 淺 / 深（一般〔mock 兩個月彙總〕、無彙總、關聯 409、載入失敗），與設計稿並排確認
- [x] Web `npm run build` 通過、本頁 lint 無錯誤；shared 測試 386 個通過

**實作備註：**
- shared `tpassMonthBreakdown`：運具對照表移入 shared，回傳各列、`rewardSum` / `greenSum` / `officialTotal` / `matches`；不一致時頁面以官方總計為準並 `console.warn`。
- 返回改為固定連結 `/settings/tpass`（原為 `navigate(-1)`）；手機頂欄沿用 issue 19 的 `subPage`（「悠遊卡紀錄」）。
- `.zb-select[aria-invalid="true"]` 補紅框樣式（全站 SearchableSelect 受惠）；409 時 Select 標 `aria-invalid`。
- 驗證（攔截寫入）：關聯帳戶 PUT `/tpass/cards/:id/linked-account`。dev 無月彙總，以 mock 截圖。
