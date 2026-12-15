# 03 — 國定假日匯入

**What to build:** 匯入指令，從政府資料開放平臺下載人事行政總處辦公日曆表，upsert `public_holidays`、記錄 `holiday_calendar_years`；usecase 提供假日判定給 domain；方案回應的 `holiday_calendar_missing`。匯入 2026、2027 兩年（2027 若已公告）。

詳見 spec「假日匯入」。

**Blocked by:** 01

**Status:** done（backend ffacae0；dev 已匯 2025–2027，65 列；12/25 行憲紀念日 2025 起恢復放假）

- [x] 用固定範例檔測解析（假日、補班日、週末）
- [x] dev 跑一次匯入並抽查 12/25、元旦、補班日
- [x] prod 匯入方式寫進 issue 09 的發布步驟
