# 03 — Shared＋Web：可記帳帳戶判斷、`stock:write` 目錄、Web 選單過濾（shared＋web）

**What to build:** 在 `packages/shared` 新增 `isTransactableAccount`，並在 `agentScopes.ts` 加入 `stock:write`（「買賣股票」，高權限）。Web 所有「選一個記帳帳戶」的選單都排除股票帳戶；交易表單內的快速新增帳戶拿掉「股票」類型。

詳見 spec：`.scratch/stock-account-not-transactable/spec.md`（「規則」「前端」）。

**Lane:** shared → web（`frontend/` 是獨立 repo）

**Blocked by:** None — can start immediately（scope 名稱已在 spec 定案）

**Status:** done

- [x] Shared：`isTransactableAccount(account)`＋測試；從 `index.ts` export
- [x] Shared：`agentScopes.ts` 加 `stock:write`（label「買賣股票」、description 照 spec、`isWrite`／`affectsBalance`／`issued`／`elevated` 都是 true）＋更新測試
- [x] Web `TransactionForm`：帳戶、轉入帳戶 = `selectableAccounts` ∩ `isTransactableAccount`
- [x] Web `MerchantQuickCreate`、`MerchantsPage`：預設帳戶排除股票帳戶
- [x] Web `SharedExpenseFormPage`：付款帳戶排除股票帳戶
- [x] Web TPASS 設定（`TpassSettingsPage`、`TpassCardDetailPage`）：連結帳戶排除股票帳戶
- [x] Web `RewardPlanFormPage`、`BenefitSetFormDialog`：現有的 STOCK 過濾改用 `isTransactableAccount`
- [x] 交易表單內的快速建帳戶（如果 Web 有）拿掉「股票」類型
- [x] 確認篩選器、帳戶頁、儀表板沒有被影響
- [x] commit 用 `fix(...)`；shared 的 commit 也是 `fix`
- [x] Web build＋測試通過

**Commits**（branch `fix/stock-account-not-transactable`，未 push）：
- root `packages/shared`：`a6e86fe` fix(shared): keep stock accounts out of account pickers and add the stock trading permission
- `frontend/`：`379132f` fix(accounts): keep stock accounts out of transaction, merchant, shared-expense and TPASS pickers
- `frontend/`：`6f2d93e` fix(accounts): keep stock accounts out of stock trade cash and auto-pay pickers

**Notes:**
- shared 另外加了 `transactableAccounts(accounts, keepIds)`（= `selectableAccounts` ∩ `isTransactableAccount`，`keepIds` 只留封存帳戶、不留股票帳戶），放在 `hooks/useAccounts.ts` 旁邊；Web `src/lib/selectableAccounts.ts` 也有同名包裝（接受 `undefined`）。
- Web 交易表單沒有快速新增帳戶（只有商家、分類），所以「拿掉股票類型」不適用。
- 額外：`ReceivablesPage` 的收款入帳帳戶也改用 `transactableAccounts`（收款會寫一筆收入交易）。
- `TpassSettingsPage` 沒有帳戶選單（只顯示連結帳戶名稱），連結帳戶選單在 `TpassCardDetailPage`。
- 補充（coordinator 追加）：`StockHoldingCard` 買入扣款／賣出入帳帳戶選單改用 `transactableAccounts`，跟後端 `checkStockCashAccount` 拒絕股票帳戶一致；`EditAccountDialog` 的自動扣繳扣款帳戶也改用（自動扣繳會寫轉帳）。兩者原本就只列 BANK／CASH，畫面選項不變。`CreateAccountDialog` 的自動扣繳選單沒改：它只列 BANK，股票帳戶本來就不會出現；而且它用的是完整帳戶清單、沒排除封存帳戶，換成共用函式會連封存行為一起改，超出這次範圍。
