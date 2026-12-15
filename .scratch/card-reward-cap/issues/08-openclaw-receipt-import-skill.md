# 08 — OpenClaw skill：`zenbill-receipt-import`（rd agent workshop-skills）

**What to build:** spec「Skill」整節。含消費方式別名表（熊本熊/幣倍 → 日幣帳戶；uniopen/CUBE/J卡/DAWHO → 台幣帳戶帶原幣；全盈+PAY/台新 Pay+/全支付/玉山 Wallet → 扣款帳戶 + 手動計入方案）、確認表格式、寫入後回報。簽發新 token 並設定到 rd agent。

**Blocked by:** 07

**Status:** in progress（skill 放在 secretary 與 life-capybara；prod token openclaw-receipt-import、MCP 白名單已設定；只剩 dry run）

- [x] 用 `writing-for-agents` 撰寫 SKILL.md
- [x] 簽 token、設定 MCP（改給 secretary、life-capybara，非 rd）
- [ ] dry run：日本收據照片 + PayPay 截圖，確認對應、換算、確認表；寫入後 progress 正確
