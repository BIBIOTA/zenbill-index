---
title: TPASS 改接 tpass.gov.tw — 網站探查紀錄與待解問題
status: blocked（卡在 Cloudflare Turnstile，尚未看到登入後頁面）
created: 2026-11-30
---

# TPASS 改接 tpass.gov.tw — 探查紀錄與待解問題

> Matt 流程目前停在第一步「探查網站架構」。登入頁和登入後的頁面還沒看到，grilling、spec、issues 都還沒開始。

## 1. 已確認的事實（2026-11-30 探查）

- `https://tpass.gov.tw` 只是一頁轉址，會 meta refresh 加 JS 轉到 `https://tpass.gov.tw/esgtms/svc/webui/home`。
- 平臺名稱是「綠色運輸服務平臺」（交通部）。頁面由伺服器產生，用 jQuery + Bootstrap，**不是 SPA**。
- 首頁選單有最新消息、常見問題、關於平臺（平臺說明／合作單位／操作指南／企業申請）、綠色里程（綠里程說明）、回饋措施（回饋說明）、登入（`/webui/login`）、註冊（`/webui/agree`）。
- 跟現在的 scraper（悠遊卡 `promohub.easycard.com.tw`，填身分證、生日、驗證碼查詢）比，新平臺要**註冊帳號再登入**，模型不一樣。
- **登入頁和所有內頁前面都有 Cloudflare Turnstile。**
  - 開 `/webui/login` 或 `/webui/rebate-guide` 會 302 到 `/webui/turnstile`。
  - 驗證頁的表單：`<form id="turnstileForm" action="/esgtms/svc/webui/home/verify" method="post">`，帶 `_csrf` 和 `cf-turnstile-response`，另外有一顆「手動進入」按鈕（`#manualRedirectBtn`）。
  - Turnstile sitekey 前綴是 `0x4AAAAAACoNKg…`。
  - 推測：網站把「已通過驗證」記在自己的 server session 裡（因為驗證結果是 POST 到網站自己的 `/home/verify`），不是 Cloudflare 的 managed challenge。**這點還沒證實。**
- headless Chromium 過不了 Turnstile（`/pat/` 回 401），停在驗證頁。
- 開了一次 headed Chromium（Playwright 內建）等使用者手動驗證，等 5 分鐘還是停在 `/turnstile`。原因還不知道（見待解問題 Q1）。
- 網站公告：**2026-12-03 12:00–24:00 系統更版**，探查的時候要避開；更版後 DOM 可能會變。

## 2. 限制（Claude 這邊）

- Claude **不會寫程式自動通過或繞過 Turnstile／CAPTCHA**（不論用途或授權），所以驗證一定要由使用者本人完成。
- 使用者的登入資料要存在安全的地方，人和 AI 都不能看到完整內容。預定做法是用 `read -s` 輸入，存進 macOS Keychain，由腳本讀出來直接填進表單。

## 3. 可行方向（尚未決定）

| 方向 | 做法 | 風險／未知 |
|---|---|---|
| A. App WebView 同步（推薦） | App 開 WebView 載入 tpass.gov.tw，使用者在裡面過驗證、登入；App 在同一個 WebView 讀頁面、解析，送到 ZenBill API | 請求都從手機發出，最穩定；要新增 App 端 parser，跟後端 `pkg/tpass` 的 parser 會重複 |
| B. 交 session 給後端 | 使用者在 App 驗證、登入後，把 session cookie 交給後端，由 prod worker 抓 | 伺服器 IP 跟手機不同，cookie 能不能用要實測；cookie 等同登入憑證，要加密保存 |
| C. 繼續用 promohub | 現有 promohub scraper 照常全自動，tpass.gov.tw 只補拿不到的資料 | 要先確認 promohub 缺哪些資料、會不會停用 |
| D. 官方管道 | 寫信到 `tpass@motc.gov.tw` 詢問個人資料匯出或 API | 慢，不一定有 |

Web（ZenBill 網域）沒辦法嵌 tpass 的 Turnstile：sitekey 綁定網域，iframe 很可能被 X-Frame-Options 擋掉，也讀不到跨網域的 cookie 和內容。Web 建議只顯示同步狀態。

## 4. 待解問題

### 技術
- **Q1** headed 視窗卡在 `/turnstile` 的原因：沒看到視窗、驗證一直轉圈或重跳，還是平常用的 Chrome 也過不了？若是 Playwright 內建的 Chromium 被判定成機器人，改用系統的 Google Chrome（`channel: 'chrome'`）再試。
- **Q2** 「已驗證」狀態存在哪裡？網站的 server session，還是 Cloudflare 的 `cf_clearance` cookie？會決定方向 B 能不能做。
- **Q3** 登入後 session 能撐多久（閒置逾時、絕對逾時）？
  - 能撐好幾天：可以每天自動同步，失效時推播請使用者重新連線。
  - 只撐 30 分鐘左右：只能做「點一下 → 立刻同步」，大約每月一次。
- **Q4** session cookie 換一個 IP 或 User-Agent（手機換到 prod 伺服器）還能不能用？
- **Q5** 登入表單有哪些欄位（帳號類型：身分證／手機／email？密碼？自己的驗證碼？簡訊 OTP？）
- **Q6** 登入後的資料結構：卡片清單、每月回饋明細、綠色運輸加碼、綠色里程各在哪一頁？是 HTML table 還是 JSON API？支援哪些卡種（悠遊卡、一卡通、愛金卡、LINE Pay Money 乘車碼）？
- **Q7** 新平臺的回饋明細，跟 promohub 現有欄位（5 個運輸群組 × 4 子欄位、回饋金總計、兌領日期）能不能一一對上？`tpass_monthly_summaries` 的 schema 要不要改？

### 產品（grilling 時決定）
- **Q8** 為什麼要改接：promohub 缺資料（缺哪些）、要停用，還是要綠色里程這類新功能？
- **Q9** 可以接受「每月點一次」的半自動同步嗎？還是一定要全自動，不然這個需求就不做？
- **Q10** promohub 要整個換掉，還是兩個來源並存？資料衝突時以哪一邊為準？
- **Q11** 同步的入口只放 App，還是 Web 也要？

## 5. 下一步

1. 先解決 Q1，讓使用者本人能在視窗裡通過驗證。
2. 寫 Keychain 憑證腳本（等看到登入欄位 Q5 再定 key 名稱）。
3. 用腳本登入，記錄登入後的頁面結構和網路請求（只記結構，個資遮罩）；同時量 session 壽命（Q3）、測換 IP（Q4）。
4. 回答 Q8–Q11 → grilling → `spec.md` → `issues/`。

## 附：探查工具（scratchpad，臨時）

- `pwtool/explore.js`：headless 頁面結構與網路請求紀錄。
- `pwtool/login-probe.js`：headed 視窗，等使用者通過驗證後，只記錄登入表單的結構。
