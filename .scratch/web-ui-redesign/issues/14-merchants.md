# 14 — 商家改版（Web）

**What to build:** `/merchants` 換成設計稿「13 商家」，新增 / 編輯 / 刪除與重複名稱判斷不變，另**新增刪除確認**：

- 頁首：標題「商家」、副標「記帳時選商家，會自動帶入預設分類與帳戶」、主按鈕「新增商家」（< 768 FAB）。
- 搜尋框；≥ 768 Table（商家名稱、預設分類〔父 › 子〕、預設帳戶、編輯 / 刪除）；< 768 ListRow（首字、名稱、meta「分類 · 帳戶」），點列開編輯。底部「共 N 個商家」。
- 搜尋無結果空狀態：「沒有符合『{q}』的商家」+「新增『{q}』」（帶入名稱）。
- 新增 / 編輯 Dialog（手機 Sheet）：名稱、預設分類、預設帳戶（`selectableAccounts`）；重複時錯誤「『{name}』已經有了。打開它」（切到編輯既有商家）並停用送出；編輯時左下「刪除」。
- 刪除改為先確認：Dialog「刪除商家『{name}』？」「已經記的交易不會被刪除。」（請於實作時確認後端刪除商家時交易的行為與此文案一致）。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「13 商家」）

**Blocked by:** 01

**Status:** done（frontend 2ee1a1d，合進 `redesign`，2026-11-08）

- [x] Table / ListRow 兩種呈現、搜尋、空狀態（搜尋無結果、還沒有商家）
- [x] 新增 / 編輯 Dialog、重複名稱提示（「打開它」切到既有商家）
- [x] 刪除確認 Dialog（新行為）；確認後端刪除商家對交易的影響並校正文案
- [x] Playwright 截 1280 / 390 × 淺 / 深（一般、搜尋無結果、新增、重複、編輯、刪除確認、刪除失敗），與設計稿並排確認
- [x] Web `npm run build` 通過、本頁 lint 無錯誤

**實作備註：**
- 後端行為：`DELETE /merchants/:id` 是硬刪除，`transactions.merchant_id`、`merchant_rules.merchant_id` 外鍵為 NO ACTION → 有交易或規則用到時刪除失敗（500「failed to delete merchant」）。設計稿「已經記的交易不會被刪除」不正確，改為「刪除後無法復原。如果還有交易或規則用到這個商家，就不能刪除。」失敗時在 Dialog 內說明原因與處理方式（原本靜默失敗）。若要改成刪除時清空交易的商家，需另開後端 issue。
- 預設分類改 SearchableSelect，選項沿用「父 › 子」平鋪（父分類仍可選，與改版前相同）。
- 從編輯 Dialog 按刪除時先關閉編輯，再開確認（避免手機兩層 sheet 疊在一起）。
- 驗證（攔截寫入）：新增 POST、編輯 PUT（未改動欄位原值帶回）、刪除 DELETE；刪除失敗以 mock 500 確認。
