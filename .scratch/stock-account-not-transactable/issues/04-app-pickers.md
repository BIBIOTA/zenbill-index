# 04 — App：選單排除股票帳戶（app）

**What to build:** App 所有「選一個記帳帳戶」的選單都排除股票帳戶；交易表單裡的 `AccountQuickCreate` 拿掉「股票」類型。交易篩選器、帳戶頁、首頁持股區塊保持不變。

詳見 spec：`.scratch/stock-account-not-transactable/spec.md`（「前端」）。

**Lane:** app（`app/` 是獨立 repo）

**Blocked by:** 03（shared 的 `isTransactableAccount`）

**Status:** done

- [x] `TransactionForm`：帳戶、轉入帳戶排除股票帳戶（`lib/accountArchive.ts` 不能 import shared runtime，在呼叫端組合，或用參數傳入判斷）
- [x] `AccountQuickCreate`：在交易表單情境裡拿掉「股票」類型（帳戶頁的新增不受影響）
- [x] `merchants/new.tsx`（含編輯）：預設帳戶
- [x] `SharedExpenseForm`：付款帳戶
- [x] `settings/tpass.tsx`、`settings/tpass/[id].tsx`：連結帳戶
- [x] `reward-plans/new.tsx`、`reward-plans/[id].tsx`、`reward-benefit-sets/new.tsx`：改用 `isTransactableAccount`
- [x] `TransactionFilterSheet` 保留股票帳戶
- [x] 過濾邏輯的純函式測試（`node --test`）；用 `expo export` 驗證（`tsc` baseline 已壞）
- [x] commit 用 `fix(...)`

**Commits**（`app/` branch `fix/stock-account-not-transactable`，未 push）：
- `f7c79f1` fix(accounts): keep stock accounts out of transaction and account pickers

**Notes:**
- 新增 `app/lib/accountPickers.ts`：`pickableTransactionAccounts`（包 shared `transactableAccounts`）、`stockCashAccounts`、`quickCreateAccountTypes`；`lib/accountArchive.ts` 不變（仍無 shared runtime import）。
- `AccountQuickCreate` 加 `allowStock` prop（預設 true）；只有 `TransactionForm` 傳 false，帳戶 tab 仍可建股票帳戶。
- 額外：帳戶頁股票買入扣款／賣出入帳選單、`AccountQuickCreate` 買股扣款選單改用 `stockCashAccounts`（原本就只列 BANK／CASH，行為不變，改成共用函式）。
- `settings/tpass.tsx` 沒有帳戶選單（只顯示名稱），連結帳戶選單在 `settings/tpass/[id].tsx`（原本就只列 CREDIT）。`reward-plans/[id].tsx` 只顯示帳戶名稱，選單在 `reward-plans/new.tsx`（含編輯）。
- `TransactionFilterSheet`、帳戶 tab、首頁持股、`AssetSummary` 未動。
- 驗證：`npm test` 132/132 通過；`npx expo export --platform android` 成功；`tsc` 錯誤數 125 → 125。

