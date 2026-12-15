# 08 — 上線後：收掉繞路做法、SPORT 本期回填與方案設定（HITL）

**What to build:** 依 spec「Further Notes」的 1–5 點執行。這是直寫 prod DB 的作業：只改方案、關聯表和交易的 `merchant_id`、`wallet_id`，不碰金額。

**Blocked by:** 07；第 4 點要配合回國後的 reconcile（card-reward-cap issue 11）

**Status:** done（11-16 直寫 prod：方案改行動支付條件、刪假商家（當時 0 筆交易）、SPORT 11 月兩筆補 Samsung Pay、建 SPORT 基本 1%／運動獎勵 +1%（上限 50，自動計入）／指定支付或通路 +3%（上限 300，指定商家：大樹藥局、寶雅 ×2））

- [x] 玉山 Wallet、熊本熊、全支付、全盈+PAY、台新 Pay+（gogo 卡）的方案改用行動支付條件
- [x] 日本行程中用假商家記的交易改成真正的店家加上行動支付，然後刪除假商家「PayPay（玉山 Wallet）」
- [x] SPORT 本期（2026-11）回填 Samsung Pay：清單先給使用者確認才寫入
- [x] 和使用者討論後，建立 SPORT 的方案（基本 1%、運動獎勵 +1%、指定支付或通路 +3%）
