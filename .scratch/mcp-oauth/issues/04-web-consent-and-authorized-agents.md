# 04 — Web：consent 頁與已授權的 agent

**Lane:** web　**Phase:** 1

**What to build:**
- `/oauth/consent`：強制重新登入（`auth_time` 在 5 分鐘內）；大字顯示 redirect 網域；陌生 client 警示；scope 可逐項取消勾選；含寫入 scope 時送出前二次確認；client 沒帶 scope 時只預選唯讀
- 設定頁：已授權的 agent 清單和撤銷
- agent 徽章顯示擁有者

**Blocked by:** 01、02、03
