# 04 — App：選單排除股票帳戶（app）

**What to build:** App 所有「選一個記帳帳戶」的選單都排除股票帳戶；交易表單裡的 `AccountQuickCreate` 拿掉「股票」類型。交易篩選器、帳戶頁、首頁持股區塊保持不變。

詳見 spec：`.scratch/stock-account-not-transactable/spec.md`（「前端」）。

**Lane:** app（`app/` 是獨立 repo）

**Blocked by:** 03（shared 的 `isTransactableAccount`）

**Status:** todo

- [ ] `TransactionForm`：帳戶、轉入帳戶排除股票帳戶（`lib/accountArchive.ts` 不能 import shared runtime，在呼叫端組合，或用參數傳入判斷）
- [ ] `AccountQuickCreate`：在交易表單情境裡拿掉「股票」類型（帳戶頁的新增不受影響）
- [ ] `merchants/new.tsx`（含編輯）：預設帳戶
- [ ] `SharedExpenseForm`：付款帳戶
- [ ] `settings/tpass.tsx`、`settings/tpass/[id].tsx`：連結帳戶
- [ ] `reward-plans/new.tsx`、`reward-plans/[id].tsx`、`reward-benefit-sets/new.tsx`：改用 `isTransactableAccount`
- [ ] `TransactionFilterSheet` 保留股票帳戶
- [ ] 過濾邏輯的純函式測試（`node --test`）；用 `expo export` 驗證（`tsc` baseline 已壞）
- [ ] commit 用 `fix(...)`
