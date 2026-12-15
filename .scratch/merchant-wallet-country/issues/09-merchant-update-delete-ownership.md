# 09 — 商家更新與刪除的擁有者檢查（後端，既有漏洞）

**What to build:** `PUT /merchants/:id`、`DELETE /merchants/:id` 只能操作呼叫者自己的商家；別人的或不存在的商家都回 404，不洩漏是否存在。檢查要放在 repository 查詢（以 `user_id` 限定），不要只靠 handler 比對。順便檢查同一個 handler 裡其他用 `FindByID(ctx, id)` 的地方（例如商家規則）有沒有同樣的問題，有的話一併修。

起因：issue 01 開發時發現，`merchantRepo.FindByID` 只用 id 查詢。做法比照 mobile-wallet issue 11、12。

**Blocked by:** 02（同一條 backend lane）

**Status:** done（backend f0451d4）；商家規則的 PUT、DELETE 也有同樣漏洞，一併修好；`learnMerchantDefaults` 也改成只處理自己的商家

- [x] repository / handler 改成以 user 限定，並附測試：別人的商家，更新和刪除都回 404，資料不變
- [x] 盤點其他 merchant / merchant rule 端點，在回報裡列出結果
- [x] `go build ./...`、`go test ./...`、lint `--new-from-rev`
