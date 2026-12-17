# 07 — App：帳單與交易徽章

**Lane:** app

**What to build:**
- 帳戶頁帳單：`source = agent` 顯示 agent 徽章
- 交易列表與詳細：「agent 修改」標示
- 「已授權的 agent」清單的 scope 文案自動跟著 05 更新；elevated 項目加警示圖示
- 驗證用 `expo export`（typecheck 基準本來就壞，見 memory）

**Blocked by:** 05

**Status:** done（app 00ee512；126 PASS；tsc 前後都是 123 個錯誤（基準）；`expo export` android OK）
- 「🤖 agent 修改」改用 shared 判斷；帳單「銀行應繳」顯示「🤖 agent」；已授權的 agent 清單高權限 scope 加「⚠️」與琥珀色
- 交易列表／詳細既有 `AgentBadge withEdits` 已涵蓋
