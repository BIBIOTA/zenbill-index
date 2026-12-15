# 08 — App：列表標示、搜尋備註、還款列可點

**What to build:** `SharedExpenseRow` 有備註時第三行顯示 `noteFirstLine`（一行截斷）、有圖片時金額下方顯示圖示＋張數；支出紀錄頁搜尋 placeholder「搜尋說明或備註...」與命中標示；`canEditSharedExpense` 對還款紀錄改為可進入（只能改備註圖片的表單）。

設計稿：稿 3（`AttachAppList`）。詳見 spec：「列表」。

**Blocked by:** 04；還款列可點要等 07 的唯讀表單完成

**Status:** 程式完成（app f066c51）；tsc 102→102、npm test 88 過、expo export 成功。待驗：emulator（張數要等後端 03）

- [x] 列的備註行與張數
- [x] 搜尋 placeholder、命中標示
- [x] 還款列可點（帳本詳細頁、支出紀錄頁）
- [ ] `expo export`；emulator 驗收
