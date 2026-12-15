# 07 — 邀請加入改版（Web）

**What to build:** `/shared-ledgers/invite/:token` 換成設計稿「06 邀請加入」，API 與 redirect 行為不變：

- 外殼外獨立頁：頂部 logo + ZenBill，下方置中卡片（max 400px），跟隨深淺色。
- 卡片：partner 色頭像圖示、「加入共同帳本」、「{owner_email} 邀請你一起記這本帳。」、資訊 `<dl>`（帳本名稱、幣別、帳本裡你的名字）。
- 已登入：主按鈕「加入帳本」（加入中…）、錯誤顯示 API 訊息（fallback「加入失敗，請重試。」）、說明「加入後，這本帳本會出現在你的『共同記帳』。」
- 未登入：主按鈕「登入後加入」（連到 `/login?redirect=…`）、說明「登入完成會自動回到這個邀請。」
- 讀取中：spinner +「正在讀取邀請…」。
- 連結無效：錯誤圖示、「邀請連結無法使用」、原因說明（7 天有效、重新產生會失效，沿用 `INVITE_LINK_HINT` 的事實）、「回到首頁」。

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「06 邀請加入」）

**Blocked by:** 01

**Status:** done（frontend d6cdf91，合進 `redesign`，2026-11-07）

- [x] 五種狀態依設計稿
- [x] 加入成功導向帳本詳細、未登入 redirect 行為不變
- [x] Playwright 截 1280 / 390 × 淺 / 深（已登入、未登入、加入失敗、讀取中、連結無效），與設計稿並排確認
- [x] Web `npm run build` 通過、本頁 lint 無錯誤（全站仍有既有錯誤，見 issue 01 備註）

**實作備註：** 以 route mock 驗證：未登入連結為 `/login?redirect=%2Fshared-ledgers%2Finvite%2F<token>`；加入時呼叫 accept API 後導向 `/shared-ledgers/<id>`；未在 dev 實際加入帳本。
