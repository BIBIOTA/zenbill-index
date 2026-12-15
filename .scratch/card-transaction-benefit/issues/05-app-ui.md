# 05 — App：商家預設權益、記帳權益欄位、詳細頁

**What to build:** 同 04，App 版（`merchants/new.tsx`、記帳 sheet、交易詳細、權益組編輯）。注意 sheet 內受控輸入的 IME 問題（見 memory app-ime-composition-probe），下拉不受影響但別改動既有 TextInput 的受控方式。

詳見 spec「前端」。

**Blocked by:** 03

**Status:** done（模擬器 Story 1–9：7 PASS、4 部分 PASS、8 同 Web 邊界情況已決定加提示；未來月份與過去日期灰字兩個小問題修正中）（app c04f421、6b611bd；tsc 115→115、npm test 115 PASS、expo export OK）

- [x] 商家表單
- [x] 記帳表單（三種模式）
- [x] 詳細頁、權益組提示、刪除被擋訊息
- [x] `expo export` 通過；模擬器實際操作 User Stories 1–9
