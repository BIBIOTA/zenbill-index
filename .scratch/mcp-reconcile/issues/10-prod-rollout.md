# 10 — prod 上線

**Lane:** infra

**What to build:**
- push 前先 `df`、四個 repo 切回 master/main 並 merge（deploy 打包主目錄 working tree）
- 部署後用 Claude Code 接 prod MCP，確認新工具出現、scope 正確、兩個高權限 scope 預設不勾
- App 版號：05–07 有使用者看得到的新東西，用 `feat:` commit

**Blocked by:** 09

**Status:** todo
