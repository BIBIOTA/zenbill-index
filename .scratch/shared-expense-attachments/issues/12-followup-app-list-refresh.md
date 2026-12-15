# 12 — App 列表在別處刪除支出後不會自動刷新（既有問題，另案）

**Found in:** 整合驗收（2026-11-30）。原本就是這樣。

**What:** 另一位成員或 Web 刪掉共同支出後，App 共同帳本列表不會更新，要手動下拉重整。

**Fix 方向:** 畫面 focus 時 refetch，或 react-query invalidate。

**Status:** open（不在本次發布範圍）
