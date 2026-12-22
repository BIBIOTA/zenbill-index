# 05 — 整合驗收與上線

**What to build:** dev 端到端驗收後上 prod，更新文件與 memory。

**Blocked by:** 01、02、03、04

**Status:** todo

- [ ] dev：App 和 Web 的交易、商家、共同支出、TPASS 選單都看不到股票帳戶；篩選器仍然看得到
- [ ] dev：直接打 API 把支出記到股票帳戶 → 422，餘額沒變
- [ ] dev：從帳戶頁買入和賣出仍正常（包括「計入既有持股」）；扣款帳戶不能選股票帳戶
- [ ] dev MCP：重新授權並勾選「買賣股票」；`search_stocks` → `buy_stock` → `sell_stock` 跑一輪，持股、均價、銀行餘額都正確；沒勾的 token 收到 `insufficient_scope`
- [ ] dev MCP：`create_expense` 指到股票帳戶時，收到專屬錯誤訊息
- [ ] push 前：四個 repo 切回 master／main 並 merge；`df` 確認磁碟空間
- [ ] 上 prod；確認 App 版號只升小版號
- [ ] prod：重新授權 agent，勾選 `stock:write`
- [ ] spec 的 status 改成 done；更新 memory
