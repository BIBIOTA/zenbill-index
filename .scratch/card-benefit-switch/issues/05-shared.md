# 05 — shared 型別、hooks、格式化

**What to build:** `@zenbill/shared` 的型別與 hooks（權益組、切換、群組、方案新欄位、建議的 `benefit`）、格式化 helper 與 query invalidation。

**Blocked by:** —（照 spec 的 API Contract 先寫；02 完成後對一次）

**Status:** done（root 37ccbbf；605 tests 全過、typecheck 通過）

- [x] 型別與 hooks；切換／群組／方案改動會讓進度、總回饋率、刷卡建議重算
- [x] 格式化：「切到 X（目前：Y）」「切換會影響整個月」「尚未設定目前權益」「假日資料未匯入」「水豚君記錄」
- [x] `npm test`
