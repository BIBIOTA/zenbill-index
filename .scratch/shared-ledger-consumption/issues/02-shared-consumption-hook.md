# 02 — Shared：型別、hook 與月份／比例純函式（Shared）

**What to build:** `@zenbill/shared` 提供 `SharedLedgerConsumption` 型別、`useSharedLedgerConsumption(ledgerId, month | null)` hook，以及 Web 和 App 共用的純函式：`currentMonthKey`、`shiftMonthKey`、`formatMonthKeyLabel`、`consumptionMonthRange`、`consumptionShares`。Query key 放在 `['shared-ledgers', id, 'summary', 'consumption', month ?? 'all']`，讓現有 mutation 對 `summary` 的 invalidate 自動涵蓋。

詳見 spec：`.scratch/shared-ledger-consumption/spec.md`（「@zenbill/shared」）。

**Blocked by:** None — can start immediately（照 spec 的 API 合約寫，不必等 01）

**Status:** done (root 8be8cf2)

- [x] 型別 `SharedLedgerConsumption`（`month` 與 `first_month` 可為 `null`），從 index 匯出
- [x] Hook `useSharedLedgerConsumption`，`placeholderData: keepPreviousData`
- [x] 純函式與 vitest：`currentMonthKey` 用本地時間；`shiftMonthKey` 跨年；`formatMonthKeyLabel`；`consumptionMonthRange` 處理 `first_month` 為 `null` 或晚於當月；`consumptionShares` 依觀看者換算、合計為 0、比例相加為 100（例如 1:2）
- [x] 測試：`invalidateQueries({ queryKey: ['shared-ledgers', id, 'summary'] })` 會讓消費統計的 query 失效
- [x] `pnpm --filter @zenbill/shared test` 與 typecheck 通過
