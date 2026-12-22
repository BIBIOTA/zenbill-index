# 03 — Shared＋Web：可記帳帳戶判斷、`stock:write` 目錄、Web 選單過濾（shared＋web）

**What to build:** 在 `packages/shared` 新增 `isTransactableAccount`，並在 `agentScopes.ts` 加入 `stock:write`（「買賣股票」，高權限）。Web 所有「選一個記帳帳戶」的選單都排除股票帳戶；交易表單內的快速新增帳戶拿掉「股票」類型。

詳見 spec：`.scratch/stock-account-not-transactable/spec.md`（「規則」「前端」）。

**Lane:** shared → web（`frontend/` 是獨立 repo）

**Blocked by:** None — can start immediately（scope 名稱已在 spec 定案）

**Status:** todo

- [ ] Shared：`isTransactableAccount(account)`＋測試；從 `index.ts` export
- [ ] Shared：`agentScopes.ts` 加 `stock:write`（label「買賣股票」、description 照 spec、`isWrite`／`affectsBalance`／`issued`／`elevated` 都是 true）＋更新測試
- [ ] Web `TransactionForm`：帳戶、轉入帳戶 = `selectableAccounts` ∩ `isTransactableAccount`
- [ ] Web `MerchantQuickCreate`、`MerchantsPage`：預設帳戶排除股票帳戶
- [ ] Web `SharedExpenseFormPage`：付款帳戶排除股票帳戶
- [ ] Web TPASS 設定（`TpassSettingsPage`、`TpassCardDetailPage`）：連結帳戶排除股票帳戶
- [ ] Web `RewardPlanFormPage`、`BenefitSetFormDialog`：現有的 STOCK 過濾改用 `isTransactableAccount`
- [ ] 交易表單內的快速建帳戶（如果 Web 有）拿掉「股票」類型
- [ ] 確認篩選器、帳戶頁、儀表板沒有被影響
- [ ] commit 用 `fix(...)`；shared 的 commit 也是 `fix`
- [ ] Web build＋測試通過
