# 02 — 圖片上傳到暫存區、儲存與簽章網址（後端）

**What to build:** `shared_expense_images` 表與 domain／repository；`POST /shared-ledgers/:id/images`（multipart）做格式 sniff、10MB 上限、縮圖到 1600、重新編碼 JPEG、清 EXIF（先套 orientation）、產生 320 縮圖、SHA-256 命名存檔（去重、先寫暫存檔再 rename）、帳本 500MB 容量檢查，建立暫存列；`GET /shared-images/:image_id` 用 HMAC 簽章網址提供檔案（整點對齊、1 小時）。agent token 呼叫上傳回 403。

詳見 spec：「資料」「圖片儲存（後端）」「讀取與簽章網址」。

**Blocked by:** None — can start immediately（和 01 不同檔案，但 migration 檔名要錯開日期）

**Status:** done（backend 51ebf6a）；dev DB 已建表、dev 實打上傳與縮圖 OK。⚠️ prod 沒設 ZENBILL_IMAGE_URL_SECRET 時 API 拒絕啟動（issue 10 先加 env 再部署）；dev 每次重啟 secret 隨機。偏離：容量檢查移到寫檔前、加 50MP 上限、暫存改 partial index

- [x] migration + domain entity + repository（interface 在 domain）
- [x] 圖片處理 package（純 Go，不引入 CGO）：PNG／JPEG／WebP → JPEG、縮放、orientation、EXIF 移除、縮圖；單元測試附測試圖（含 GPS EXIF、orientation 6）
- [x] 檔案儲存：`ZENBILL_STORAGE_IMAGES_DIR`、sha 分層路徑、去重、原子寫入
- [x] 上傳 handler：成員檢查、415／413、容量（同 sha 不重算）、agent 403；回 `{ upload_id, url, thumb_url, width, height }`
- [x] 簽章網址：`ZENBILL_IMAGE_URL_SECRET`、簽／驗、整點對齊、`Cache-Control`；過期與竄改 403、已刪 404
- [x] `go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`
