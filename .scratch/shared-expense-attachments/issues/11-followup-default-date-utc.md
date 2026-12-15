# 11 — 新增表單預設日期用 UTC 算（既有問題，另案）

**Found in:** 整合驗收（2026-11-30）。main 本來就有，不是這次造成。

**What:** `frontend/src/pages/SharedExpenseFormPage.tsx:150` 附近用 UTC 算預設日期，台灣時間早上 8 點前開表單會預設成前一天。App 端也要一起查。

**Fix 方向:** 改用本地日期（Asia/Taipei）產生 `YYYY-MM-DD`。

**Status:** open（不在本次發布範圍）
