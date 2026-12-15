# 02 — 登入與 Auth callback 改版（Web）

**What to build:** `/login` 與 `/auth/callback` 換成設計稿「01 登入」的樣子，登入流程（magic link、dev 模式直接拿 JWT、`redirect` 參數）不變：

- ≥ 960px 左右分欄：左側品牌面板（logo、標語「記帳、對帳、分帳，都在同一個地方。」、範例交易卡〔靜態、虛構資料〕、三項功能說明）；右側表單。< 960px 只有 logo + 表單。
- 文案：「發送 Magic Link」→「寄送登入連結」；送出中「寄送中…」；錯誤顯示在 Email 欄位下（`zb-field__error`，`aria-invalid`），沿用 API 錯誤訊息。
- 已寄出：信箱圖示、「請查看信箱」、寄到的 Email、垃圾郵件提示、「使用其他 Email」（清空並回到輸入狀態，不打 API）。
- Callback 驗證中：spinner +「正在登入…」；失敗：錯誤圖示、「登入連結無法使用」、說明、「回到登入頁」主按鈕。
- 頁面跟隨深淺色設定（登入前也適用）。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「01 登入」）
詳見 spec：`.scratch/web-ui-redesign/spec.md`。

**Blocked by:** 01（token、primitives）

**Status:** done（frontend 合進 `redesign`，2026-11-07）

- [x] `LoginPage` 依設計稿重做，使用 Field / Button primitives；品牌面板以 container query 或 `lg:` 斷點在 960px 切換
- [x] 四種狀態（輸入、寄送中、寄送失敗、已寄出）對照設計稿
- [x] 「使用其他 Email」回到輸入狀態
- [x] `AuthCallbackPage` 驗證中 / 失敗兩種狀態對照設計稿
- [x] dev 模式（API 直接回 JWT）與 `?redirect=` 行為不變
- [x] Playwright 截 1280 / 390 × 淺 / 深，與設計稿並排確認
- [x] Web `npm run build` 通過；改動檔案 lint 無錯誤（順帶修掉 AuthCallbackPage 原有的 set-state-in-effect 錯誤，全站剩 16 個既有錯誤）
