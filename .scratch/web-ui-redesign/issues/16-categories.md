# 16 — 分類改版（Web）

**What to build:** `/categories` 換成設計稿「15 分類」，新增 / 編輯 / 刪除與樹狀結構不變，另**新增刪除確認與錯誤顯示**：

- 頁首：標題「分類」、主按鈕「新增分類」（< 768 FAB）。
- ≥ 768 支出 / 收入兩欄 flush card（標題旁「N 個 · N 個子分類」）；< 768 用 SegmentedControl 切換支出 / 收入。
- 樹：父分類可收合（chevron）、emoji、名稱、「N 個子分類」；子分類縮排；列上只留編輯。
- 新增 / 編輯 Dialog（手機 Sheet）：類型 SegmentedControl、圖示（emoji 小格）+ 名稱同列、上層分類 Select（「無（最上層）」）；編輯時左下「刪除」。
- 刪除：先確認 Dialog（「只有沒被任何交易使用的分類可以刪除」）；後端回 400（`cannot delete category with existing transactions`）時在編輯面板顯示「還有交易使用『{name}』，不能刪除。先把那些交易改成別的分類再試一次。」

設計稿：https://claude.ai/artifact/FwCJZyNsNMHEgQMMnb1szp（page「15 分類」）

**Blocked by:** 01

**Status:** done（frontend dcdef2d，合進 `redesign`，2026-11-08）

- [x] 兩欄 / 手機切換、樹狀列
- [x] 新增 / 編輯 Dialog
- [x] 刪除確認與失敗訊息（新行為）
- [x] Playwright 截 1280 / 390 × 淺 / 深（一般、收合、手機收入、新增、編輯、刪除確認、刪除失敗 400 / 500），與設計稿並排確認
- [x] Web `npm run build` 通過、本頁 lint 無錯誤

**實作備註：**
- 後端行為：`DELETE /categories/:id` 先檢查交易（有則 400 `cannot delete category with existing transactions`），之後硬刪除；子分類（`fk_categories_children`）與商家預設分類（`fk_merchants_default_category`）外鍵為 NO ACTION → 500。確認文案改為「只有沒被交易使用、沒有子分類、也沒被商家設為預設分類的分類可以刪除。」；400 顯示設計稿文案，其他失敗顯示「可能還有子分類，或有商家把它設為預設分類」。
- 失敗訊息顯示在確認 Dialog 內（設計稿是回到編輯面板），與商家頁一致；從編輯按刪除時先關閉編輯。
- 沒有 emoji 的分類以名稱首字替代；上層分類改 SearchableSelect（只列同類型最上層、排除自己）。編輯鈕常駐顯示。
- 編輯時 `parent_id: ""` 是 shared `useUpdateCategory` 的既有設計（空字串＝最上層），未改。
- 驗證（攔截寫入）：新增 POST（收入、含上層與 emoji）、編輯 PUT、刪除 DELETE。
