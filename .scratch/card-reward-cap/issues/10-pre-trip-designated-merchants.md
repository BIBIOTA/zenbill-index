# 10 — 出發前預建指定商家（HITL，11/19 前）

**What to build:** 查玉山熊本熊「2026 指定日本商店 6%」與國泰 CUBE「秋日遊」官網完整名單，與 prod 現有商家比對，列「沿用／新建」清單給使用者確認後寫入 `merchants`（不設 default_country；不碰 transactions，所以無 balance 問題）。

**Blocked by:** None — 不依賴本功能，可立即進行

**Status:** done（2026-11-15 寫入 prod 33 個商家；使用者選擇只建這趟用得到的店）

- [x] 官網名單（https://www.esunbank.com/zh-tw/personal/credit-card/intro/bank-card/kumamon_card、https://www.cathaybk.com.tw/cathaybk/promo/event/credit-card/product/japanrewards/index.html）
- [x] 比對現有商家（大小寫、日文/中文/英文別名）
- [x] 使用者確認清單 → 寫入 prod
- [x] 把名單（品牌 → 商家名稱）存在 `.scratch/card-reward-cap/designated-merchants.md`，供 11 建方案使用
