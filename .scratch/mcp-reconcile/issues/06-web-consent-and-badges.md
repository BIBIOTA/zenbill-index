# 06 — Web：授權頁高權限 scope、帳單與交易徽章

**Lane:** web

**What to build:**
- 授權頁：elevated scope 即使 client 要求也不預勾，標題旁顯示警示；勾選後照舊二次確認
- 帳戶頁帳單區塊：`source = agent` 顯示 agent 徽章
- 交易列表與詳細：「agent 修改」標示
- 元件測試：elevated 不預勾、警示出現

**Blocked by:** 05

**Status:** done（frontend 9419552；69 PASS、`tsc -b` + vite build OK）
- 授權頁沿用 backend 的 `default_scopes` 再濾掉 elevated；高權限列顯示「⚠️ 高權限」警示，可手動勾，勾了仍走寫入二次確認
- 帳單徽章：帳戶頁「銀行應繳」與「待繳」；「agent 修改」既有 `AgentTag withEdits` 已涵蓋
- 測試只到 helper 層（`node --test` 無法 render 元件）
