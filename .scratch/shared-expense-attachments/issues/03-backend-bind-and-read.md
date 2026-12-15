# 03 — 圖片綁定、刪除、回應與清理（後端）

**What to build:** create／PUT 收 `image_upload_ids`、PUT 收 `remove_image_ids`，`PATCH …/attachments` 補上兩個圖片欄位；在同一個 DB transaction 內先刪再加、檢查 ≤ 5 張；支出回應帶 `images`（簽章網址、上傳者名字）與 `image_count`（list 只帶 count）；刪除共同支出時圖片一併軟刪除；worker 每日清理（24h 暫存、30 天軟刪除、無引用才刪檔）與 `cmd/image_cleanup --dry-run`。

詳見 spec：「綁定與刪除」「讀取與簽章網址」「清理（worker）」。

**Blocked by:** 01、02

**Status:** done（backend 3eab29a）；dev 實測全流程 OK 並清乾淨。PUT 的圖片欄位是增減（省略=不動），note 是全量替換。agent 帶任何圖片欄位一律 403。新 env `ZENBILL_WORKER_IMAGE_CLEANUP_SCHEDULE`；Dockerfile.prod 多 COPY image_cleanup。已知小缺口：清理與同 sha 上傳的 race、刪檔失敗的孤兒檔、刪整本帳本不處理圖片

- [x] 綁定規則：本人、同帳本、仍在暫存；remove 必須屬於該筆；≤ 5；失敗時整筆不變（transaction 測試）
- [x] PATCH attachments 支援圖片；還款紀錄可用
- [x] 回應：`images`（依 position）、`image_count`；list 不簽網址
- [x] 刪除共同支出 → 圖片軟刪除
- [x] 清理 job 接進 `cmd/worker` cron；`cmd/image_cleanup`；縮圖 sha 也要檢查引用
- [x] repository 整合測試（5435）、usecase、handler 測試
- [x] `go build ./...`、`go test ./...`、`golangci-lint run --new-from-rev`
