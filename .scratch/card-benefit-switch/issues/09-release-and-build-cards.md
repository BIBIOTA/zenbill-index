# 09 — 發布與建立 11 張卡（HITL）

**What to build:** 01–08 完成後一起發布；之後依 2027 上半年條款，用 `reward:write` 工具建好 11 張卡的權益組、通路群組與方案。

**Blocked by:** 01–08

**Status:** 已發布（2026-12-01，APK v1.0.79）；剩 2027 H1 建卡

- [x] dev 整合驗收（API 16/16、Web 1280 深色／390 淺色、App Pixel_7）：CUBE（依當天）、Unicard（依月底）、Richart（兩帳戶同組、假日刷）三種情境，手算與 API、Web、App 一致
- [x] push 前 `df`；四個 repo 切回 master/main 並 merge（hook 打包主目錄 working tree）
- [x] （2025:19、2026:22、2027:24 筆）prod 匯入國定假日：部署後 `docker exec -it zenbill_api /app/import_holidays --year 2025-2027 --dry-run`（確認目標是 prod DB、三年皆 365 天）→ 去掉 `--dry-run` 正式匯入 → `select * from holiday_calendar_years;` 抽查 2027-01-01、2025-02-08。容器連不到外網時本機下載 CSV、`docker cp` 後用 `--file`。每年年中公告隔年日曆後重跑。
- [x] 簽 Claude Code 用的 token（claude-code-reward：account:read、merchant:write、reward:read、reward:write，到 2027-03-01）；水豚君 token 加 reward:write 重簽
- [x] 2026-12-01 先用現行條款建立（使用者要求不等 2027）：權益組 3（CUBE 8 權益／Unicard 3／Richart 8）、群組 24、方案 36（＋舊「台新 Pay+ 3.8%」改掛 Pay著刷）；目前權益記為 CUBE 全支付、Unicard 任意選、Richart Pay著刷（12-01）。建置腳本與狀態：session scratchpad `build_cards.py`、`build_state.json`。
  - 方案費率是「加碼部分」（一般回饋另一筆），例如 CUBE 玩數位 +2.7%＋一般 0.3%。
  - 行動支付＋商家在同一方案是「或」，表達不了「台新Pay 且 超商」；已刪 3 筆，改成少算 0.3%（超商台新Pay、全聯全支付）。
- [x] Unicard 任意選：使用者決定不記自選的 8 家（以玉山為準），方案改用整份百大名單（百大群組＋百大行動支付、國外實體另一筆）；空的「Unicard 任意選」群組已刪
- [ ] CUBE 童樂匯、JCB冬日遊沒建（要有未成年子女帳戶／限 JCB 卡），待使用者確認
- [ ] 2027 條款公告後：CUBE、Unicard 方案 12/31 到期，要換新條款；Richart 七大刷到 2027-12-31，Chill刷 12/31 結束
- [x] prod 實測刷哪張？：全聯、壽司郎、統一超商、momo、Spotify（API；數字和手算一致）
