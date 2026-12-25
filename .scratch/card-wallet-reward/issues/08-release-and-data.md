# 08 — 發版與上線後資料

**What to build:**
- 四個 repo merge 回 master/main，push 前先 `df`。commit 用 `feat:`，升到 1.5.0。
- 上線後依序做下面三件，每件都先列清單，使用者確認後才透過 MCP 寫入：
  1. **點數種類**（Q15）：研究各點數官方兌換價值，建點數種類，並把現有單位是點的方案補上點數種類。
  2. **支付回饋與卡的方案分類**（Q21）：逐張卡研究和行動支付有關的 2027 條款，順序同 card-benefit-switch issue 09。每條確認是「銀行給的 → 卡的方案」或「支付給的、限定綁卡 → 支付回饋方案」。需要「且」的條款改設 `designation_mode=all`。prod 現有方案中屬於支付回饋的，提出搬移建議。
  3. **收款支付**：常用商家與通路群組（全聯、超商等）的收款支付設定清單。使用者確認後，由使用者在 App 或 Web 設定，或另行授權。
- 驗收：用 prod 重跑全聯、Netflix、統一超商與一筆日本消費的刷哪張，和使用者確認排名合理。
- 更新 memory（`project-reward-plan-cap` 或新檔）與 CONTEXT.md commit。

**Blocked by:** 02、03、05、06、07

**Status:** open

**進度（2026-12-25）：**
- [x] 發版：四個 repo 併回 master/main，v1.5.0 上線（prod 部署＋migration 成功、APK release）。
- [x] 點數種類：建 7 種（小樹點、台新 Point、OPENPOINT、豐點、LINE Points、e point、全點），皆 1 點 = 1 TWD；58 條點數方案補上點數種類。CUBE 2027 上半年 5 條單位由「元」改「點」。DAWAY 回饋是 LINE Points（使用者確認）。
- [x] 支付回饋與卡的方案分類（12-25）：19 條指定行動支付的方案中，17 條是銀行給的，留在卡的方案。「CUBE 全支付 全聯補 0.3%」改為 designation_mode=all（全聯 且 全支付），全聯驗證 CUBE 實體卡在全支付權益變成 0%。「全支付 3.5%」「全盈+PAY 5.5%」是行動支付自己給的，但 12/31 到期，不搬；2027 有新活動再建成支付回饋方案。uniopen、幣倍等待公告的卡，公告後再分類。
- [ ] 收款支付清單（12-25 部分完成）：使用者同意直寫 prod DB，群組「全聯」設為 Apple Pay、Google Pay、Samsung Pay、Garmin Pay、全支付；全聯刷哪張不再出現 uniopen × icash Pay、DAWAY × LINE Pay，隱藏 11 個支付。B 類查證後直寫 prod：統一超商、全家（含 2 分店）、萊爾富、麥當勞、摩斯漢堡（63 筆；原則是只排除查得到不收的）；OK 超商不設。發現 ZenBill 表達不了「商家收哪些銀行的卡」：永豐卡全面不能在 7-11 用（含 Apple Pay），全家的 LINE Pay 只能綁中信／富邦／聯邦／台新，改用方案的排除商家處理（12-25 已用 MCP 設定：DAWAY GO LINE Pay +1.5%、DAWAY 國內 0.5% 排除統一超商＋全家 3 筆；大戶 國內 1% 排除統一超商）。
- [ ] prod 刷哪張驗收
