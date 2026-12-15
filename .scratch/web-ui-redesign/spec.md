---
title: Web UI 重新設計（對齊 App 視覺語言）
labels: [ready-for-agent]
status: open
created: 2026-11-06
---

# Web UI 重新設計

> 詞彙依循 `CONTEXT.md`。本規格不改 schema、不改 API、不新增功能；路由網址維持不變。
> Token 存放位置的決策另記於 `docs/adr/0004-*`（實作 issue 01 時撰寫）。

## Problem Statement

Web（`frontend/`）的 UI 是早期版本，與每天使用的 App（`app/`）差異很大，同時用兩邊會覺得是兩個不同產品：

- **主題相反**：Web 只有深色（`#0a0a0f` 底、indigo `#6366f1` 強調色）；App 只有淺色（白卡片、emerald `#10B981` 主色）。
- **字體不同**：Web 用 DM Sans + JetBrains Mono（基準 14px）；App 用系統字體。
- **導覽結構不同**：Web 是 4 區 Sidebar（總覽 / 財務 / 管理 / 系統）；App 是 5 個底部分頁（總覽、交易、帳戶、共同記帳、更多）。同一個功能在兩邊的位置不同。
- **沒有元件層**：Web 每頁直接寫 Tailwind + CSS 變數，同一種東西（卡片、金額、空狀態）在各頁長得不一樣，難以整體調整。
- **手機寬度體驗差**：Web 在手機瀏覽器只是把桌面版縮小，已有跑版紀錄。

## Solution

Web 對齊 App 的視覺語言，並保有桌面該有的版面；功能、網址、API 不變。

1. **設計 Token 單一來源**
   - 色彩、字級、間距、圓角等 token 定義在 `@zenbill/shared`（純 TS 常數，light / dark 兩組）。
   - Web 透過 Tailwind v4 `@theme` + CSS 變數使用；App 本次不接，但未來可接上。
   - 主色 emerald `#10B981`；收入 / 獲利綠、支出 / 虧損紅（照 App，不採台股紅漲綠跌）。
   - 字體：`system-ui` + `Noto Sans TC`；金額 `font-variant-numeric: tabular-nums`。移除 DM Sans、JetBrains Mono。
2. **深淺色**
   - 預設跟隨系統；設定頁「外觀：跟隨系統 / 淺色 / 深色」，存 localStorage（裝置偏好，不存後端）；桌面側欄底部有快捷切換。
3. **導覽 IA 對齊 App**
   - 主導覽 = 總覽、交易、帳戶、共同記帳、更多。
   - 「更多」收：發票、TPASS 2.0 悠遊卡、商家管理、規則引擎、分類管理、幣別單位、設定（與 App `more.tsx` 相同順序）。
   - 響應式：< 768px 底部 5 分頁（「更多」為選單頁）；768–1023px 收合為圖示的窄側欄；≥ 1024px 完整側欄（主導覽 + 「更多」項目展開為次要區）。
4. **UI primitives**
   - 自建於 `frontend/src/components/ui/`：Card、Button、Input、Select、Tag / FilterChip、Table / ListRow、TransactionRow、Dialog / Sheet、EmptyState、Skeleton、Amount。
   - 需要 a11y 的 Dialog / Dropdown 可引入 Radix 單一套件；不引入整套 UI 函式庫。
5. **逐頁改版**：所有現有頁面（共 21 個 route）依設計稿逐頁換上新元件。

## 設計稿流程（Claude Design）

- 設計系統：https://claude.ai/artifact/DX6DXjBj6hBhu3cSanWYMU（2026-11-06 確認）
- 頁面設計稿畫布：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（每張一個 page；20 張全部確認，2026-11-07）

- **一次一張，使用者確認後才畫下一張。**
- 每張頁面稿：桌面 1280px + 手機 390px 兩種寬度；深淺色以 token 切換呈現。
- 資料全部虛構但貼近實際（台幣為主、夾 JPY；含信用卡、股票帳戶、共同帳本 partner），不讀取 prod 資料。
- 順序：

| # | 設計稿 | 對應 route |
|---|--------|-----------|
| 0 | 設計系統（token + 元件） | — |
| 1 | 登入（含 auth callback 載入態） | `/login`, `/auth/callback` |
| 2 | 共同帳本列表 | `/shared-ledgers` |
| 3 | 共同帳本詳細 | `/shared-ledgers/:id` |
| 4 | 共同支出新增 / 編輯 | `/shared-ledgers/:id/expenses/new`, `…/:eid/edit` |
| 5 | 待收款項 | `/shared-ledgers/:id/receivables` |
| 6 | 邀請加入 | `/shared-ledgers/invite/:token` |
| 7 | 總覽 | `/` |
| 8 | 交易列表 | `/transactions` |
| 9 | 新增 / 編輯交易 | `/transactions/new`, `/transactions/:id/edit` |
| 10 | 帳戶列表 | `/accounts` |
| 11 | 帳戶詳細（信用卡） | `/accounts/:id` |
| 12 | 發票 | `/invoices` |
| 13 | 商家 | `/merchants` |
| 14 | 規則引擎 | `/rules` |
| 15 | 分類 | `/categories` |
| 16 | 幣別單位 | `/currency-settings` |
| 17 | 設定（含外觀切換） | `/settings` |
| 18 | 電子發票設定 | `/settings/einvoice` |
| 19 | TPASS 設定 | `/settings/tpass` |
| 20 | TPASS 卡片詳細 | `/settings/tpass/cards/:id` |

## 實作流程

- **設計與實作交錯**：設計系統稿確認 → 開 issue 01（token + ADR 0004 + AppLayout / 導覽 + primitives + 深淺色）；之後每確認一張頁面稿，補一張該頁的實作 issue。
- **一次上線**（2026-11-07 決定，取代原 Q5「漸進式」）：
  - `frontend/` 開長期整合分支 `redesign`（`packages/shared` 的改動在 root repo 開同名分支）。每張 issue 開自己的 feature 分支、合進 `redesign`，在 dev 環境檢視；**不合進 main**。
  - 原因：push root / backend master 就會部署 prod，且打包的是 `frontend/` 當下 checkout 的 working tree；main 上不能有半成品。
  - 開發期間每週把 main 合進 `redesign`，避免分歧；期間 Web 盡量不在 main 做新功能，必要的修正在 main 做完後同步進 `redesign`。
  - 部署前確認 `frontend/` checkout 在 main（見 memory「Deploy builds from main checkout」）；在 `redesign` 上開發時不要 push root / backend master，或先切回 main 再 push。
  - 全部 issue 完成後由最後一張 issue（上線）做全站驗收、移除舊變數與舊元件、合回 main 並部署；回滾 = revert 該 merge commit（不涉及 API / schema）。
- 中間狀態只出現在 `redesign` 分支與 dev 環境，舊頁面以舊變數別名過渡即可，不另做相容處理。

## User Stories

1. 作為同時用 App 與 Web 的使用者，我想兩邊看起來是同一個產品，這樣我不用切換心智模型。
2. 作為使用者，我想在 Web 用跟 App 相同的位置找到同一個功能（共同記帳、交易、帳戶在主導覽，其餘在「更多」）。
3. 作為習慣深色的使用者，我想 Web 跟隨系統深色，或手動固定成深色。
4. 作為在手機瀏覽器開 Web 的使用者，我想看到跟 App 一樣的底部分頁，而不是縮小的桌面版。
5. 作為在電腦上對帳的使用者，我想大螢幕能同時看到更多資訊（多欄、表格），而不是放大的手機版面。
6. 作為使用者，我想金額欄位數字對齊、收支顏色跟 App 一致，掃一眼就能讀。
7. 作為使用者，我已經存的網址書籤在改版後仍然有效。

## Acceptance（每張實作 issue 共同）

- dev 環境以 Playwright 截 1280px / 390px × 淺色 / 深色，與設計稿並排確認。
- `npm run build`、`npm run lint` 通過；既有測試通過。
- 行為不變：不新增功能測試，但不得移除既有功能。

## Out of Scope

- App 改用 shared token、App 深色模式。
- 新功能、API 變更、路由變更。

## Issues

| # | 內容 | 檔案 |
|---|------|------|
| 01 | Token、外殼導覽、primitives、深淺色、ADR 0004、`redesign` 分支 | `issues/01-tokens-shell-primitives.md` |
| 02 | 登入、Auth callback | `issues/02-login.md` |
| 03 | 共同帳本列表（含待收款） | `issues/03-shared-ledgers-list.md` |
| 04 | 共同帳本詳細 | `issues/04-shared-ledger-detail.md` |
| 05 | 共同支出新增 / 編輯 / 記錄還款 | `issues/05-shared-expense-form.md` |
| 06 | 待收款項 | `issues/06-receivables.md` |
| 07 | 邀請加入 | `issues/07-invite-accept.md` |
| 08 | 總覽 | `issues/08-dashboard.md` |
| 09 | 交易列表 | `issues/09-transactions-list.md` |
| 10 | 新增 / 編輯交易、從發票建立、股票交易 | `issues/10-transaction-form.md` |
| 11 | 帳戶列表 | `issues/11-accounts-list.md` |
| 12 | 帳戶詳細 | `issues/12-account-detail.md` |
| 13 | 發票 | `issues/13-invoices.md` |
| 14 | 商家 | `issues/14-merchants.md` |
| 15 | 規則引擎 | `issues/15-rules.md` |
| 16 | 分類 | `issues/16-categories.md` |
| 17 | 幣別單位 | `issues/17-currency-settings.md` |
| 18 | 設定（外觀）與更多 | `issues/18-settings-and-more.md` |
| 19 | 電子發票設定 | `issues/19-einvoice-settings.md` |
| 20 | TPASS 設定 | `issues/20-tpass-settings.md` |
| 21 | TPASS 卡片詳細 | `issues/21-tpass-card-detail.md` |
| 99 | 一次上線（驗收、清除、合回 main） | `issues/99-release.md` |

02–21 皆只依賴 01，可平行；99 依賴全部。

## 設計稿確認時新增的行為（非純視覺，實作時要特別測）

- 共同帳本列表顯示每本待收款（03）；交易列表手機日分組小計（09）；帳戶列表組小計依幣別（11）；幣別單位「輸入範例」（17）；TPASS 月彙總合計列（21）。
- 刪除前確認：商家（14）、規則（15）、分類（16，含後端拒絕時的錯誤顯示）。
- 所有 `confirm()` 改為 Dialog。
- 分攤用詞「均分 / 全算你 / 全算{partner} / 自訂」（04、05）。
