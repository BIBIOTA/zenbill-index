# 04 — 刷卡建議支援權益與群組

**What to build:** 擴充 `reward_recommendation.go` 與 `GET /reward-recommendations`：每個「同一張卡 × 行動支付」取回饋最好的權益，回傳 `benefit`（最佳、目前、`needs_switch`、`resolution`）與 `benefit_alternatives`；群組與日期條件（以今天判斷）也要生效；等同行動支付以最佳權益的結果比較。

詳見 spec「Domain → 刷卡建議」。

**Blocked by:** 01、02

**Status:** done（backend f6778ae）

- [x] 表格測試：最佳權益、需切換、無目前權益、依月底註記、等同收合
- [x] handler 測試
