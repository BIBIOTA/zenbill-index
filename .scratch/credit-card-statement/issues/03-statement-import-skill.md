# 03 — 帳單匯入 skill `credit-card-statement-import`

**What to build:** 新增專案 skill：找 Gmail 電子帳單 → 問使用者密碼 → 抽出帳單欄位 → 對應 ZenBill 的 `cycle_end` → 列表讓使用者確認 → upsert 到 `zenbill_prod`。

- 把 reconcile skill 的「找信、密碼、解密」步驟（Step 2–5）抽成共用說明或 script，兩個 skill 都引用。
- reconcile skill 結束時，新增一步「要不要把這期帳單存起來」。
- 多幣別帳單依幣別寫到對應的 ZenBill 帳戶。
- `statement_date` 和 ZenBill 的週期結束日相差超過 7 天時，要停下來問使用者。

詳見 spec：`.scratch/credit-card-statement/spec.md`（「Skill」）。撰寫 skill 時用 `mattpocock-skills:writing-for-agents`。

**Blocked by:** 01（表要先存在）。差額輸出需要 02 的 API；02 還沒完成時，可以先用 SQL 算本期消費代替。

**Status:** code done（e61c380）；2026-10-23 以 10 月帳單實跑通過

- [x] `.claude/skills/credit-card-statement-import/SKILL.md`（+ script，如有需要）
- [x] 共用的找信、解密說明；reconcile skill 改成引用共用說明，並加上「存成帳單」步驟
- [x] 用一份真實帳單 dry run：欄位、`cycle_end` 對應正確，寫入後 GET API 回傳 `source = statement`
