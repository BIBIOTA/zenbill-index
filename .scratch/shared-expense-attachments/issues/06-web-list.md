# 06 — Web：列表標示、搜尋備註、列表燈箱、還款列可編輯

**What to build:** `ExpenseList` 桌面表格說明欄下方顯示備註第一行（300px 截斷、title 全文），分類旁圖片張數鈕點了開燈箱（開啟時才 fetch 該筆 `images`），手機列 meta 下一行顯示備註、張數在金額下方；搜尋 placeholder「搜尋說明或備註」與命中標示；還款列顯示鉛筆、手機列可點。

設計稿：稿 5（`AttachWebList`、`AttachWebListStates`）。詳見 spec：「列表」「Web 專屬」。

**Blocked by:** 04、05（燈箱元件）

**Status:** 程式完成（frontend f3246c3）；tsc／build 過、test 11 過、eslint 無新增；Playwright 以攔截回應驗過畫面。待驗：真實 image_count／images（後端 03）、還款列實際畫面

- [x] 表格與手機列的備註、張數
- [x] 張數鈕 → 唯讀燈箱（含「編輯這筆支出」）
- [x] 搜尋 placeholder、命中標示
- [x] 還款列編輯入口
- [ ] typecheck、build；dev API 驗收
