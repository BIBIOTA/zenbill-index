# 05 — 整合驗收與上線（協調者）

**What to build:** 四條 lane 都完成後，在 dev API（8090）上交叉驗算數字，確認 Web 與 App 顯示一致，再把四個 repo 合回 master／main 上線。

**Blocked by:** 01, 02, 03, 04

**Status:** done — 2026-12-20 上線 v1.3.0

- [x] dev 帳本：挑一個月，用支出列表逐筆加總分攤額（排除還款列），和消費統計的月份數字一致
- [x] 累計等於各月相加；結清一筆之後，消費統計不變，摘要卡的未結清金額下降
- [x] 新增、編輯、刪除一筆支出後，消費統計自動更新（不必重新整理頁面）
- [x] 用 owner 和 partner 兩個帳號各看一次，「我／對方」沒有對調
- [x] Web 與 App 同一個月份的數字一致
- [x] push 前：`df` 確認磁碟空間；四個 repo 切回 master／main 並 merge；App commit 用 `feat(shared-ledger): …`，標題不含真實金額或人名
- [x] 上線後在 prod 打一次 `/consumption` 抽查，並更新 spec／issue 的狀態（路由存在：未登入 401，不是 404；帶資料的抽查待使用者在 App／Web 上看一次）
- [x] 附帶：Web agent 在 dev 建帳本時 API 回 500（failed to create shared ledger），與本功能無關，驗收時順便查原因

## 驗收紀錄（2026-12-20，dev）

- API 對帳：5 本帳本、每個月份＋累計，各用 owner 與 partner token 打 `/consumption`，和支出列表逐筆加總（排除 settlement）比對，44 次全部一致；含有 settlement 列與已結清列的帳本也對。
- 寫入流程（無 Sheet 的測試帳本，partner 付、自訂 300/700）：新增 → 消費 +300/+700；編輯成 400/600 → 跟著變；單筆結清 → 系統產生 400 的結清待收款，消費統計不變、摘要卡未結清金額下降；刪除兩列 → 回到原值。
- Web（5173，接 dev API）：月份、累計、翻到第一個月時「上個月」停用；在 UI 刪除一筆後卡片不重新整理就更新；partner 登入時「你／對方」正確對調、摘要卡三個改名標籤正確。
- App（Pixel_7 模擬器＋Metro）：月份與累計的數字和 Web 一致，版面符合稿 2。
- dev 建帳本 500：原因是 Web agent 用了 DB 裡不存在的 user（owner_id 外鍵失敗），不是產品 bug。

## 上線紀錄（2026-12-20）

- 磁碟先清到 14G（mole 快取 3.5G、Gradle 9.0.0 快取 2.6G）；Docker build cache 用 `until` 過濾刪不到東西，沒動。
- 合併：四個 repo 都 fast-forward。frontend、app 先推 main，再推 backend master 觸發部署，root master 在鎖內推上去（hook 跳過）。
- 部署時解壓 image 一度剩 3.6G，刪了 Playwright 快取，之後回到 19G；APK build 後刪 `app/android/app/build`（1.9G），最後 17G。
- Release v1.3.0（versionCode 1003000）已建立並通知 webhook。
