# 04 — 信用卡待繳卡片（後端 + shared + App + Web）

**What to build:** 總覽在統計卡下方出現「信用卡待繳」卡片，列出目前介於結帳日次日與繳款日之間的信用卡，依繳款日排序。每一列顯示卡名、`應繳 / 已繳`、繳款日與「剩 N 天」；已繳 ≥ 應繳時打勾，啟用自動扣款時標示「將自動扣款」；點了進帳戶詳細頁。過了繳款日就消失；沒有任何待繳的卡時整張卡片不出現；封存、或沒設定結帳日或繳款日的卡不出現。

- 應繳金額沿用帳戶詳細頁上期帳單的口徑（處理延到下期的交易，TRANSFER 不計入）。
- 已繳金額 = 結帳日次日起轉入該卡的 TRANSFER 加總；結帳日前的提前繳款不計入（已知限制）。

後端新增 `GET /accounts/credit-card-dues`，計算放在 usecase 層。

詳見 spec：`.scratch/dashboard-overview/spec.md`（「後端：信用卡待繳」）。

**Blocked by:** 01 — 總覽快速修正（App 下拉重新整理要一併 refetch 這個 query）

**Status:** done (backend 43a3eb8, shared 17aaa89, frontend ce8dd9d, app 3b9aff9)

- [x] Go 版帳單週期與繳款日計算，結果與 `@zenbill/shared` 的 `getBillingCycle(closingDay, -1)`、`getPaymentDueDate(…, -1)` 一致；表格測試涵蓋結帳日 5/15/31、繳款日在結帳日之前或之後、跨年、2 月
- [x] Usecase `CreditCardDueService`：篩選卡片、用 `FindByAccountIDAndDateRangeWithDeferred` 取上期交易計算應繳、加總結帳日後轉入的 TRANSFER 作為已繳、判斷顯示期間、依繳款日排序
- [x] Usecase 測試：延出、延入的交易；分次繳款；自動扣款 TRANSFER；結帳日當天的轉帳不計入；顯示期間四個邊界（結帳日當天、次日、繳款日當天、次日）；封存或缺日期的卡排除
- [x] Handler 與路由 `GET /accounts/credit-card-dues`（注意要註冊在 `/:id` 之前），swagger 註解
- [x] `@zenbill/shared`：`CreditCardDue` 型別、`useCreditCardDues()`、`creditCardDueStatus(due, today)`（剩餘天數、是否繳清），有 vitest 測試
- [x] App 與 Web 總覽在統計卡下方加信用卡待繳卡片
- [x] App 下拉重新整理一併 refetch 待繳 query
- [x] `go build ./...`、`go test ./...` 通過；shared 測試通過；Web build 通過；App `expo export` 通過
