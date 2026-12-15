# 10 — 部署設定、備份與發布（HITL）

**What to build:** prod／dev compose 加圖片 bind mount（api、worker 都掛）；新 env `ZENBILL_STORAGE_IMAGES_DIR`、`ZENBILL_IMAGE_URL_SECRET`；`db-backup.sh` 加 rsync mirror；01–09 完成後一次合併發布。

詳見 spec：「部署與備份」。

**Blocked by:** 01–09

**Status:** done（2026-11-30 v1.0.77 上線）

- [x] `docker-compose.prod.yml`、`docker-compose.dev.yml` bind mount；`data/images` 進 `.gitignore`
- [x] **部署前**先在 prod env 檔加兩個 env（沒有 `ZENBILL_IMAGE_URL_SECRET` 時 API 會 log.Fatalf 起不來）；dev 可在 `.env.dev` 設固定 secret 讓網址穩定。prod env 檔加兩個 env（secret 隨機 32 bytes，不進 git）
- [x] `db-backup.sh` rsync `--delete` mirror；手動跑一次確認 `images/` 有檔
- [x] dev 全流程驗收（spec Testing Decisions）
- [x] push 前 `df` 至少 15G；四個 repo 切回 master/main 並 merge `feat/shared-expense-attachments`（hook 打包的是主目錄 working tree）
- [x] 確認 prod migration、上傳與看圖正常、worker 清理排程有註冊、APK 有打包
