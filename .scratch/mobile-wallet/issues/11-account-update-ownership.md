# 11 — 帳戶寫入端點的擁有者檢查（後端，既有漏洞）

**What to build:** `AccountHandler.UpdateAccount` 和帳戶的其他寫入端點都要檢查帳戶是不是呼叫者的；不是自己的一律回 404。

詳見 spec：`.scratch/mobile-wallet/spec.md`（「帳戶更新的擁有者檢查」）。

**Blocked by:** None（同一個 repo，排在 09 之後做，避免衝突）

**Status:** done（backend 5cadb87）

- [x] 盤點帳戶的寫入端點，修正並補上 handler 測試（用別人的帳戶 id 要回 404）
- [x] `go build ./...`、`go test ./...`
