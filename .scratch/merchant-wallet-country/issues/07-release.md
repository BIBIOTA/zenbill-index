# 07 — 發布（HITL）

**What to build:** 01–06 完成後一次合併發布。

**Blocked by:** 01–06、09、10

**Status:** done (2026-11-21, v1.0.75)

- [x] push 前先 `df`，至少 15G；四個 repo 都切回 master/main 並 merge `feat/merchant-wallet-country`（hook 打包的是主目錄的 working tree）
- [x] 確認 prod migration 有 `merchants.default_wallet_id`、API 正常、APK 有打包
