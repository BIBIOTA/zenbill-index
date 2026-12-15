# 08 — 回填現有商家的預設行動支付（HITL）

**What to build:** 每個商家取最近一筆交易（`occurred_at` desc、`created_at` desc）；**交易帳戶等於商家預設帳戶**而且交易有 `wallet_id` 時，就寫入 `merchants.default_wallet_id`。只寫 merchants，不動 transactions 和 balance。

詳見 spec：`.scratch/merchant-wallet-country/spec.md`（「Solution」第 7 點、Q13）。

**Blocked by:** 07（prod）；dev 試跑只要 01 完成就可以做

**Status:** done (2026-11-21, v1.0.75)

- [x] 在 dev（zenbill_dev）試跑 SELECT，列出「商家、帳戶、行動支付」
- [x] 對 prod 跑同一個 SELECT，**給使用者確認清單**
- [x] 使用者確認後，在 prod 的 DB transaction 內 UPDATE，並回報筆數
- 2026-11-21：prod 回填 11 個商家（dev 清單相同；dev 因被 prod 資料覆蓋而遺失欄位，已重套 migration）
