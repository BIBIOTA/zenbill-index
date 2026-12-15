# 09 — 發布（HITL）

**What to build:** 01–08 完成後一次合併發布。

**Blocked by:** 01–08

**Status:** done（2026-11-15 上線：backend c2eb05a、root 1cc2062、frontend 5287411、app 7b9d578；APK v1.0.68）

- [x] push 前：`df` 確認磁碟空間；四個 repo 切回 master/main 並 merge（hook 打包主目錄 working tree）
- [x] 確認 prod API 正常（AutoMigrate 建表）、APK 打包
