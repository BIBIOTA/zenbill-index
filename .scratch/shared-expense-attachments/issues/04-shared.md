# 04 — shared：型別、上傳 client、草稿 reducer、formatInvoiceNote

**What to build:** `@zenbill/shared` 加入備註與圖片的型別、API client（multipart 上傳，帶 token 與 refresh 重試）、hooks、常數；純函式 `noteFirstLine`、`noteCount`、`attachmentsDraft` reducer（Web、App 共用的圖片草稿狀態）；把 `formatInvoiceNote` 從 `frontend/src/pages/InvoicesPage.tsx` 搬進 shared；`buildInvoiceSharedExpenseInput` 加 `note`、`personal_note`、`image_upload_ids`。另外更新 `CONTEXT.md`，加「共同備註」詞彙。

詳見 spec：「`@zenbill/shared`」「Further Notes」。

**Blocked by:** None — 照 spec 的 API 契約先做，01–03 完成後在 dev API 對一次

**Status:** done（root 7b664a8、frontend 24860ca）；API 尚未對 dev 實打。`UpdateSharedExpenseInput.note` 刻意必填，Web／App PUT 要補 `note`

- [x] 型別：`SharedExpense.note／images／image_count`、`SharedExpenseImage`、`StagedImage`、create／update／attachments input
- [x] client 支援 `FormData`（Web Blob、RN `{ uri, name, type }`）；`uploadSharedImage`、`updateSharedExpenseAttachments`
- [x] hooks：`useUploadSharedImage`、`useUpdateSharedExpenseAttachments`；create／update 送新欄位；成功後 invalidate 支出列表
- [x] 常數：NOTE_MAX、NOTE_WARN、IMAGES_MAX、CLIENT_IMAGE_MAX_EDGE
- [x] `noteFirstLine`、`noteCount`（code point）、`attachmentsDraft`（表格測試）
- [x] `formatInvoiceNote` 搬家（Web 改 import，行為不變的測試）
- [x] `buildInvoiceSharedExpenseInput` 新欄位測試
- [x] `CONTEXT.md` 補「共同備註」
- [x] shared 測試全過、typecheck
