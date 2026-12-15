# 17 — 幣別單位改版（shared + Web）

**What to build:** `/currency-settings` 換成設計稿「16 幣別單位」，表單狀態、驗證、新增 / 移除幣別（`canRemove`）、儲存 API 不變：

- 說明 inset：「倍數」「小數位數」兩條（含 VND ×1000 的例子；預設位數依 `CONTEXT.md` 精度規則）。
- ≥ 768 欄位：幣別（旗幟、代碼、英文名）、小數位數 Select（「預設（N）」+ 0–4）、倍數（× 輸入）、**輸入範例**、移除（✕，僅可移除者）。< 768 每幣別三列小卡（幣別 + 移除 / 小數位數 + 倍數 / 範例）。
- 輸入範例：依當下表單的倍數與小數位數即時算出「輸入 X → 符號 金額」（範例輸入值依倍數挑選，抽 shared 純函式並測試；用既有 `toStoredAmount` / 顯示格式化，不自行四捨五入）。
- 新增幣別：卡片底部「新增幣別」→ 搜尋 Select。
- 儲存列：≥ 768 sticky 在卡片底部；< 768 接在卡片底部、按鈕滿寬。狀態文字：有未儲存的變更 / ✓ 已儲存 / 錯誤訊息（顯示驗證或 API 錯誤）。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「16 幣別單位」）

**Blocked by:** 01

**Status:** done（root 1d6551a、frontend a7491a3，合進 `redesign`，2026-11-08）

- [x] 表格 / 手機小卡兩種排版
- [x] 輸入範例 shared 純函式與測試（倍數 1 / 1000、小數 0 / 2、不合法倍數）
- [x] 儲存列三種狀態；dirty 判斷
- [x] Playwright 截 1280 / 390 × 淺 / 深（一般、有變更、新增幣別、已儲存、驗證錯誤），與設計稿並排確認
- [x] Web `npm run build` 通過；本頁 lint 剩 1 個既有 set-state-in-effect（初始化表單）；shared 測試 384 個通過

**實作備註：**
- shared `currencyInputExample(code, multiplier, decimals)`：範例輸入值倍數 > 1 用 50.5、否則 0 位 1280 / 有小數 12.5；以 `toStoredAmount` 換算、`formatAmount` 依表單位數格式化。
- dirty 以「上次載入或儲存的列」比對；儲存成功顯示「✓ 已儲存」直到下一次修改（取代原本 3 秒的「幣別單位已更新」）。API 錯誤前綴「儲存失敗：」。
- 設計稿手機頂欄的「‹ 返回更多」未做（頁面自訂手機頂欄的共用機制，待辦）。
- 驗證（攔截寫入）：新增 KRW ×100 後儲存，PUT payload 含既有 VND ×1000 與 KRW ×100。
