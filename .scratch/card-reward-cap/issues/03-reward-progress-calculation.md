# 03 — 方案進度計算與查詢 API（後端）

**What to build:** 進度 usecase（期間範圍、候選交易、逐筆判定、手動標記、換算、捨去封頂、剩餘可刷、unknown_country_count）；`exchange_rate_snapshots` 與 worker 每日寫入；progress / marks / account / overview API。

詳見 spec：「計算：方案進度」「匯率快照」「API」。

**Blocked by:** 01, 02

**Status:** done (backend b32a0cb)

- [x] 匯率快照表 + worker job + 取「當日或之前最近」快照
- [x] 進度 usecase + fake repo 測試（spec Testing 全部案例）
- [x] `GET /reward-plans/:id/progress`、`PUT/DELETE /reward-plans/:id/marks/:transaction_id`、`GET /accounts/:id/reward-progress`、`GET /reward-progress`（排序）
- [x] handler 測試、build / test / lint
- [x] 在 spec 底部補「API Contract（JSON）」供各 lane 使用
