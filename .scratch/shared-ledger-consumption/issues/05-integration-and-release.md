# 05 — 整合驗收與上線（協調者）

**What to build:** 四條 lane 都完成後，在 dev API（8090）上交叉驗算數字，確認 Web 與 App 顯示一致，再把四個 repo 合回 master／main 上線。

**Blocked by:** 01, 02, 03, 04

**Status:** ready

- [ ] dev 帳本：挑一個月，用支出列表逐筆加總分攤額（排除還款列），和消費統計的月份數字一致
- [ ] 累計等於各月相加；結清一筆之後，消費統計不變，摘要卡的未結清金額下降
- [ ] 新增、編輯、刪除一筆支出後，消費統計自動更新（不必重新整理頁面）
- [ ] 用 owner 和 partner 兩個帳號各看一次，「我／對方」沒有對調
- [ ] Web 與 App 同一個月份的數字一致
- [ ] push 前：`df` 確認磁碟空間；四個 repo 切回 master／main 並 merge；App commit 用 `feat(shared-ledger): …`，標題不含真實金額或人名
- [ ] 上線後在 prod 打一次 `/consumption` 抽查，並更新 spec／issue 的狀態
