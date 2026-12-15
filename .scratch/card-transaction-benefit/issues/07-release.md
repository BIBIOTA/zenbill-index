# 07 — 上線

**What to build:** 四個 repo 切回 master/main 並 merge（deploy 打包主目錄 checkout 的 working tree）、push 前 `df` 確認磁碟、確認 migrate 跑過、APK 版號、prod 抽查：建一筆 CUBE 指定權益的交易確認回饋進度改算；Unicard 改一個過去月份的當月權益，確認前後月份不變後還原。

**Blocked by:** 04、05、06

**Status:** 上線（2026-12-03 18:50，APK v1.0.80；backend b34e6ad、root 972e288、frontend 6790c24、app 33d53a5）。prod 唯讀抽查通過；寫入抽查待使用者在 App 操作

- [x] merge＋push、deploy 成功
- [x] APK 發布
- [ ] prod 抽查並還原測試資料（直寫交易要同步 balance；優先走 App）
- [x] 更新 memory 與 CONTEXT.md（若實作時詞彙有調整）
