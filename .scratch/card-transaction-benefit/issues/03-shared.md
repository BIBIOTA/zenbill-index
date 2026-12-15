# 03 — shared 型別、hooks、表單 helper

**What to build:** 新欄位型別、`useMonthBenefit`／`useSetMonthBenefit`、query invalidation、`benefitFieldFor`、記帳表單 reducer（商家帶入三者、換卡清空、依月底帶入當月權益）、商家表單換帳戶清空、所有文案 helper。

詳見 spec「`@zenbill/shared`」。

**Blocked by:** 02 的 API Contract（可先依 spec 開工，contract 定稿後對齊）

**Status:** done，待 02 contract 對齊（root 5e29143；shared 657 PASS、typecheck 0 錯誤）

- [x] 型別與 client
- [x] hooks 與 invalidation
- [x] helper／reducer 單元測試
