# 07 — 發布（HITL）

**What to build:** 01–06 完成後一次合併發布。時程：使用者 11/20–26 去日本，**回國後**才上線。

**Blocked by:** 01–06、09–12

**Status:** done（11-16 上線：backend 76ae665、root 7c650b6、frontend 7db3638、app 2b87620）

- [x] push 前先跑 `df`，確認磁碟空間；四個 repo 都切回 master/main 並 merge（hook 打包的是主目錄的 working tree）
- [x] 確認 prod 的 migration 有預建 14 個行動支付、API 正常、APK 有打包
