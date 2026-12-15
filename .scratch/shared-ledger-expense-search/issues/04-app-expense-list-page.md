# 04 — App：支出紀錄頁（無限捲動、搜尋、條件 chip、合計）（App）

**What to build:**

- 帳本詳細頁只顯示最近 10 筆；總筆數超過 10 筆時，「支出紀錄」標題旁顯示「查看全部 →」。
- 新頁面 `app/app/shared-ledgers/[id]/expenses.tsx`：
  - 搜尋框，300ms debounce。
  - 三個條件 chip：分類、付款人（顯示雙方實際名稱）、付款方式（帳本沒有任何值時隱藏）。選了之後 chip 變實心並帶 ✕。
  - 有條件時顯示「找到 N 筆，共 {符號}{合計}」，數字來自後端 `summary`。
  - `FlatList` 無限捲動，每頁 20 筆。
  - 三種空狀態文案。
- 支出列表的那一列抽成共用元件，兩個頁面都用，行為不變（左滑刪除、Agent 標記、點擊）。
- 分類名稱改用 shared 的版本。

詳見 spec：`.scratch/shared-ledger-expense-search/spec.md`（「App」）。

**Blocked by:** 03 — Shared（hooks、型別、分類名稱）。要在 dev 上實際驗證，需要 01、02 已經在 dev API 上。

**Status:** done (app 5756a46)

- [x] 支出列表的那一列抽成元件（例如 `components/shared-ledgers/SharedExpenseRow.tsx`），詳細頁改用它，外觀與行為不變
- [x] 詳細頁改成取 10 筆，總筆數 > 10 時顯示「查看全部 →」
- [x] 新頁面路由可以進得去，`[id].tsx` 與 `[id]/` 並存時，原本的詳細頁和邀請頁都還正常
- [x] 搜尋框 debounce、三個 chip 的選單與清除、付款方式沒有值時隱藏
- [x] 筆數與合計列；無限捲動；底部 spinner；三種空狀態
- [x] 在新頁面刪除支出後，列表、合計、篩選選項都會更新
- [x] App `expo export` 通過（`tsc` 在基準狀態就有既有錯誤，不用它驗證）
- [x] 在模擬器上連 dev API，實際操作驗證（翻到第 51 筆以後、各條件組合、合計）
