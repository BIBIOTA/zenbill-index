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
