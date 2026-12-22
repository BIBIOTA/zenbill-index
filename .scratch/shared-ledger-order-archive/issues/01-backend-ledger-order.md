# 01 — 每人一份的帳本順序（後端）

**What to build:** 使用者可以儲存自己的帳本順序，之後列表 API 就照這個順序回傳，不影響對方。沒調整過的人，順序和現在相同。

詳見 spec「帳本順序」。

**Blocked by:** None — can start immediately

**Status:** done (backend 8c28294)

- [x] 新增順序的資料表和等價 DDL（可重複執行），使用者或帳本刪除時一併刪除
- [x] 列表：沒有位置的在最前面（建立時間新到舊），其餘按位置
- [x] `PUT /shared-ledgers/order`：整份寫回並回傳新列表；重複或不是自己的 ID 回 400 且不寫入；缺少的帳本排最前面
- [x] 「移到最前面」的共用動作；接受邀請後，對加入者生效，沒調整過順序的人也一樣
- [x] 測試：兩人互不影響；沒調整過時順序不變；新建帳本排最前面；agent token 打不到這個 API
- [x] repository 整合測試確認真的有執行；`go build`、`go test`、新程式碼 lint 通過；swagger 註解更新（`docs/` 產出檔從未包含共同帳本，不重產；lint 改用 gofmt＋go vet，避免拖垮主機）
