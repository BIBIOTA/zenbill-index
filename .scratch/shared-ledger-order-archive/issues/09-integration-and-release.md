# 09 — 整合驗收與上線

**What to build:** 在 dev 上用兩個帳號走完整個流程，確認 Web、App、agent 一致，再一次上線。

**Blocked by:** 01–08，以及 `stock-account-not-transactable` 已上線或一起上線

**Status:** ready-for-agent

- [ ] 兩個帳號各自排序，互不影響；同一帳號在 Web 和 App 的順序一致
- [ ] 一方封存 → 對方收到通知、兩邊都變成唯讀；另一方取消封存 → 兩人的列表都排到最前面
- [ ] 封存後逐項嘗試 spec 表格中的操作（Web、App、agent token），結果和表格一致
- [ ] 封存後結清並記到帳戶 → 帳戶餘額正確；刪除那筆交易 → 恢復未結清、餘額還原
- [ ] 用測試用的 Sheet：封存前最後一次同步、封存期間在 Sheet 加一列、取消封存後補進來且沒有重複
- [ ] 總覽的應收應付在封存前後不變
- [ ] 上線前：取得使用者同意；確認磁碟空間；prod 套用 migration；四個 repo 切回 master／main 並 merge
- [ ] 上線後抽查，更新 spec 和 issue 狀態
