# 01 — 設計 Token、App 外殼導覽、UI primitives、深淺色（shared + Web）

**What to build:** 讓整站一次換成設計系統的外觀與導覽，之後每頁的 issue 只需要換頁面內容：

- Token 單一來源放在 `@zenbill/shared`（`packages/shared/src/design/tokens.ts`，純 TS 常數，light / dark 兩組），值完全照設計系統 `tokens.json`。撰寫 ADR `docs/adr/0004-design-tokens-in-shared.md`：為什麼放 shared、Web 怎麼吃、App 之後怎麼接。
- Web `index.css` 改用 Tailwind v4 `@theme` + CSS 變數，由 shared token 產生（`:root` / `[data-theme="dark"]` / `prefers-color-scheme`）。移除 DM Sans、JetBrains Mono 與舊的 `--bg-root` 等變數（舊頁面暫時以別名對應到新 token，避免過渡期破版）。
- `AppLayout` 改為設計系統的 Navigation：< 768 頂欄 + 底部 5 分頁（總覽、交易、帳戶、共同記帳、更多），768–1023 圖示 rail，≥ 1024 完整側欄（主導覽 + 「更多」區）。新增 `/more` 選單頁（手機與 rail 用），項目與 App `more.tsx` 相同。
- 深淺色：預設跟隨系統；側欄底部快捷切換與設定頁「外觀」選項（設定頁改版前先放在現有設定頁）；存 localStorage。
- UI primitives（`frontend/src/components/ui/`）：Card、Button、Field/Input、Select（取代現有 SearchableSelect 外觀，行為不變）、SegmentedControl、Chip/Tag、Amount、ListRow、TransactionRow、Table、Dialog/Sheet（取代 ConfirmDialog 外觀）、EmptyState、Skeleton。需要 a11y 的 Dialog / Dropdown 可引入 Radix 單一套件。

設計系統：https://claude.ai/artifact/DX6DXjBj6hBhu3cSanWYMU（README 為使用規則）
詳見 spec：`.scratch/web-ui-redesign/spec.md`（Solution 1–4）。

**分支：** 先在 `frontend/` 與 root 各開 `redesign` 整合分支；本 issue 起所有改版 issue 都合進 `redesign`，不合 main（見 spec「一次上線」）。

**Blocked by:** None — can start immediately

**Status:** done（frontend + root 分支 `feat/redesign-01-foundation`，待合進 `redesign`）

- [x] `packages/shared/src/design/tokens.ts` 與設計系統 `tokens.json` 一致（顏色、字級、間距、圓角、陰影、版面），有 vitest 測試確認 light/dark 兩組 key 相同
- [x] ADR 0004 撰寫完成
- [x] `index.css` 改用新 token；舊變數以別名過渡；字型改為 system + Noto Sans TC，移除 `@fontsource/*` 依賴
- [x] `AppLayout` / `Sidebar` / `BottomNav` / `MobileHeader` 依 Navigation 規格重做；新增 `/more`；所有既有 URL 不變
- [x] 外觀切換（跟隨系統 / 淺色 / 深色）可用，重新整理後保留
- [x] 13 個 primitives 完成，對照設計系統各元件 preview
- [x] Playwright 截 1280 / 390 × 淺 / 深，與設計系統 Navigation 並排確認
- [x] Web `npm run build` 通過、新增 / 修改檔案 lint 無錯誤（既有 17 個錯誤見下方備註）；shared 測試 334 個通過

**實作備註（2026-11-07）：**
- Token 以 `buildTokenCss()` 在 `main.tsx` 執行時注入（ADR 0004），`index.html` inline script 先設 `data-theme` 防閃爍。
- 元件樣式 `frontend/src/styles/components.css`（`zb-*`，搬自設計系統），React primitives 在 `components/ui/`（`index.ts` 匯出）。Dialog 用 `@radix-ui/react-dialog@1.1.14`，<768 為底部 Sheet。
- `ConfirmDialog`、`SearchableSelect` 對外介面不變，只換外觀。`Input` 的前綴屬性名為 `affix`（避開 HTML `prefix`）。
- 桌面暫時在內容區右上放通知鈴；各頁 issue 把它移進頁首。手機頂欄標題取自 `navItems.pageTitle()`，頁面自己的 h1 在各頁 issue 於 <768 隱藏。
- lint：新增 / 修改的檔案無錯誤；既有 17 個 react-hooks 錯誤在未改動的舊檔案（TransactionForm、InvoicesPage、SharedExpenseFormPage…），由各頁 issue 改寫時處理。
