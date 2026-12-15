# 01 — 總覽快速修正：口徑標示、Web 一致性、App 下拉重新整理（shared + App + Web）

**What to build:** 不動後端，讓總覽的數字口徑看得懂，App 與 Web 行為一致：

- 淨資產趨勢標題旁加註「台幣帳戶，不含股票」；支出趨勢、本月分類加註「僅台幣」（外幣未計入金額的列示在 02 處理）。
- Web 資產總覽排除已封存帳戶，和 App 的淨資產數字一致；標題改為「總覽」。
- Web 最近交易改成和 App 相同的「近 3 天」、最多 10 筆，有更多時顯示「還有 N 筆 →」與「查看全部」。
- App 總覽可下拉重新整理：重新抓總覽所有資料並更新股價，不觸發發票同步。

詳見 spec：`.scratch/dashboard-overview/spec.md`（「前端（App + Web）」）。

**Blocked by:** None — can start immediately

**Status:** done (shared 1bb6dc6, frontend 521cdea, app f494632)

- [x] `@zenbill/shared` 新增 `filterRecentTransactions(transactions, now, days)`，從 App 總覽抽出（含排除未來日期），有 vitest 測試
- [x] App 總覽改用 shared 的 `filterRecentTransactions`，行為不變
- [x] Web 總覽最近交易改用 `filterRecentTransactions`：近 3 天、最多 10 筆、剩餘筆數提示、查看全部連到 `/transactions`
- [x] Web 資產總覽用 `selectableAccounts`（或等價的 shared 判斷）排除封存帳戶
- [x] Web 標題「Dashboard」改為「總覽」
- [x] App 與 Web 的淨資產趨勢加註「台幣帳戶，不含股票」
- [x] App 與 Web 的支出趨勢、本月分類加註「僅台幣」
- [x] App 總覽 `ScrollView` 加 `RefreshControl`：refetch 帳戶、統計、淨資產趨勢、待處理發票、交易、共享帳本與各帳本摘要，並呼叫股價更新；重新整理期間顯示 spinner，全部完成後結束
- [x] `pnpm` shared 測試通過；Web build 通過；App `expo export` 通過
