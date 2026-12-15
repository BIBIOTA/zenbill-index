# 15 — 規則引擎改版（Web）

**What to build:** `/rules` 換成設計稿「14 規則引擎」，新增 / 刪除規則、排序（priority desc）、前端 Regex 測試不變，另**新增刪除確認**：

- 頁首：標題「規則引擎」、主按鈕「新增規則」（< 768 FAB）；說明 inset：「發票上的賣方名稱會逐條比對下面的規則，比到的就對應到該商家。數字越大的規則越先比對。」
- 搜尋框；≥ 768 Table（優先度、比對文字〔等寬 code〕、方式 tag、對應商家、刪除）；< 768 兩行列（code / 方式 → 商家）。底部「共 N 條規則」。
- 比對方式中文化：包含（brand）、完全相符（info）、正規表示式（partner）。
- 新增 Dialog（手機 Sheet）：比對方式 SegmentedControl + 每種方式的一句說明、比對文字（等寬）、正規表示式時「測試看看」inset（即時顯示 ✓ 符合 / ✗ 不符合）、對應商家 Select、優先度（說明「數字越大越先比對」）。
- 刪除確認 Dialog（新行為）：顯示該規則，說明之後同步的發票不會再自動對應、已匯入交易不受影響。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「14 規則引擎」）

**Blocked by:** 01

**Status:** done（root bc579f2、frontend 296f93e，合進 `redesign`，2026-11-08）

- [x] Table / 列表兩種呈現、中文比對方式標籤
- [x] 新增 Dialog 與 Regex 即時測試
- [x] 刪除確認 Dialog（新行為）
- [x] Playwright 截 1280 / 390 × 淺 / 深（一般、新增、Regex 符合 / 不符合 / 寫法有誤、刪除確認），與設計稿並排確認
- [x] Web `npm run build` 通過、本頁 lint 無錯誤；shared 測試 379 個通過

**實作備註：**
- 後端行為（`invoice_match_service.go`）：規則只在匯入發票（`POST /invoices/:id/match`）時比對，同步不套用；包含 / 完全相符不分大小寫，正規表示式用 Go `regexp` 分大小寫。刪除說明據此改為「之後匯入發票時，不會再用這條規則自動對應商家；已匯入的交易不受影響。」各方式說明也註明大小寫。
- 原本「測試看看」用 JS `RegExp(pattern, 'i')`，與後端不一致（可能顯示符合但後端比不到）。新增 shared `testMerchantRule`：Regex 預設分大小寫、開頭 `(?i)` 時不分，並回報寫法錯誤；JS 與 Go RE2 的少數語法差異（如 lookahead）未處理。
- 對應商家改 SearchableSelect；未選商家時停用送出。新增 / 刪除失敗顯示在 Dialog 內。
- 驗證（攔截寫入）：新增 `POST /merchant-rules`（EXACT、priority 10）、刪除 `DELETE /merchant-rules/:id`。
