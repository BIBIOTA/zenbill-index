# Debugging Report: debug-invoice-import-new-merchant-nav

Date: 2026-08-01
Debugger: Claude Opus 5 (spec-driven-dev:system-debugging)

> Debugging-only artifact（尚未產生 proposal/spec，屬既有功能缺陷）

> **本檔已去識別化。** 記錄 ID、App 來源 IP、門市分店名稱以代稱取代。完整版放在私有的 API repo：`docs/plans/2026-08-01-debug-invoice-import-new-merchant-nav.md`。

## Symptom
- Reported behavior: 在 App 由「發票列表 → 匯入」建立交易時，**若過程中有新增商家**，交易確實會建立成功，但結束後**不會回到發票列表頁**，使用者形容為「發生未知問題」。
- Expected behavior: 交易建立成功後，應 pop 回到發票列表頁（`(tabs)/invoices`），並看到該發票變成「已處理」。
- Impact: 每次遇到未建檔商家的發票都會發生，使用者必須自行手動導航回發票列表，批次匯入發票的流程被打斷。
- Scope: 純前端（App）導航問題。後端資料完全正確。

## Reproduction
- Status: **not reproduced on device**（目前無 Android 裝置連線，`adb devices` 為空）。根因由 production log + 程式碼追蹤與 `@gorhom/bottom-sheet` 原始碼定位，**尚未在裝置上實測驗證**。
- Steps（推導出的最小重現路徑）:
  1. 發票列表選一張 `PENDING` 且**商家尚未建檔**的發票（例如賣方 `珍煮丹股份有限公司某分公司`），按「匯入」。
  2. `TransactionForm` 因 `sellerName && !defaultValues.merchant_id` 自動 push 到 `/merchants/new?returnResult=1`。
  3. 在新增商家頁輸入一個**與發票賣方名稱不同**的簡短名稱（例如 `珍煮丹`），按「建立」→ 自動 `router.back()` 回交易表單。
  4. 按「從發票建立」送出交易 → 成功。
  5. 因 `merchant.name !== sellerName`，跳出「建立商家規則」BottomSheet。
  6. 按「跳過」或「建立規則」（**不是**下滑關閉）。
  7. 觀察：畫面沒有停在發票列表，而是被多退了一層。
- Environment: production App（`<client-ip>`）對 `zenbill_api_prod`；`@gorhom/bottom-sheet@5.2.8`，Expo Router。
- Test data / record IDs:
  - `user_id = <user-id>`
  - `invoice_id = <invoice-id>`（珍煮丹）
  - `merchant_id = <merchant-id>`（新建的「珍煮丹」）
  - `transaction_id = <transaction-id>`

## Observation Plan
| Layer | Observation method | Evidence captured |
|---|---|---|
| Browser/UI（App） | `adb logcat` | ❌ 無法取得——`adb devices` 空清單，裝置未連線。此為本次證據的主要缺口 |
| API/backend | `docker logs zenbill_api_prod --since 2h`（GORM SQL + GIN access log） | 完整拿到 09:40:44 ~ 09:42:44 使用者操作的整條請求序列，**全部 200，零錯誤** |
| Database/persistence | 同上 log 內的 INSERT/UPDATE 語句 | merchant / transaction / invoice status / account balance 四者皆正確寫入 |
| Background/async | 不適用（此流程無 worker 參與） | — |
| Environment/build | `node_modules/@gorhom/bottom-sheet@5.2.8` 編譯後原始碼 | 確認 `onDismiss` 的觸發時機（見下方 Evidence） |

## Evidence

### 1. 後端 log：整條流程零錯誤，後端不是嫌疑犯

```text
# 09:40:44 匯入按鈕 → 嘗試比對商家，查無此賣方（record not found → 前端拿不到 merchant_id）
SELECT * FROM "merchants" WHERE user_id='<user-id>' AND name='珍煮丹股份有限公司某分公司'  → rows:0
[GIN] 200 | POST "/api/v1/invoices/<invoice-id>/match"

# 09:41:01 使用者在新增商家頁建立「珍煮丹」
SELECT * FROM "merchants" WHERE ... name='珍煮丹' → rows:0
INSERT INTO "merchants" (...,'珍煮丹','<user-id>','<account-id>') RETURNING "id"
[GIN] 200 | POST "/api/v1/merchants"
[GIN] 200 | GET  "/api/v1/merchants"        ← invalidate 後 refetch，332 筆

# 09:41:05 送出交易 → 成功，且四項寫入全部正確
INSERT INTO "transactions" (... 'EXPENSE',100,'2026-07-29',...,'<invoice-id>','飲料 $100')
UPDATE "accounts" SET "balance"=balance + -100 WHERE id='<account-id>'
UPDATE "invoices" SET "status"='PROCESSED' WHERE id='<invoice-id>'
{"level":"INFO","msg":"transaction created","id":"<transaction-id>","type":"EXPENSE","amount":100}
[GIN] 200 | POST "/api/v1/transactions"

# 09:41:05 之後只有 React Query invalidate 觸發的 refetch，全 200
GET /api/v1/invoices?status=PENDING&page_size=1 | GET /api/v1/invoices?page=1&page_size=20&status=PENDING
GET /api/v1/accounts | GET /api/v1/transactions?page_size=20&page=1

# 09:41:11 / 09:41:41 之後 90 秒內只剩 notifications/unread-count 的定時輪詢
# 09:42:43 使用者才開始處理下一張發票（琳瑯滿目有限公司）
```

**關鍵陰性證據：整段沒有任何 `POST /api/v1/merchant-rules`。**
代表「建立商家規則」的 BottomSheet 確實有跳出來，而使用者按的是**「跳過」**。

### 2. 程式碼追蹤：`onDone` 會被呼叫兩次

`app/components/invoices/RuleCreatePrompt.tsx`（同時存在 effect-driven dismiss 與 `onDismiss` 兩條路徑，且指向同一個 callback）：

```tsx
useEffect(() => {
  if (visible) bottomSheetRef.current?.present()
  else        bottomSheetRef.current?.dismiss()   // ← (B) visible 轉 false 時觸發關閉
}, [visible])

<BottomSheetModal
  onDismiss={onDone}                              // ← (C) 關閉動畫結束後又叫一次 onDone
  ...
```

`app/components/transactions/TransactionForm.tsx:499-502`：

```tsx
onDone={() => {
  setShowRulePrompt(false)   // (A) 觸發上面的 (B)
  router.back()              // ← 第 1 次 back
}}
```

### 3. `@gorhom/bottom-sheet@5.2.8` 原始碼：`onDismiss` 在關閉動畫結束後必定觸發

`lib/commonjs/components/bottomSheetModal/BottomSheetModal.js`

```js
const unmount = useCallback(function unmount() {
  ...
  // fire `onDismiss` callback
  if (_providedOnDismiss) { _providedOnDismiss(); }   // ← line 113-121，無條件呼叫
}, [...]);

// handleBottomSheetOnClose（line 325-336）：關閉動畫播完後
if (enableDismissOnClose) { unmount(); }              // → onDismiss
```

`router` 在 `TransactionForm` 是 module-level import（`import { router } from 'expo-router'`），
**即使畫面已經 unmount，第二次 `router.back()` 一樣會執行。**

## Data Flow Trace
- Symptom observed at: 交易送出成功後的導航結果——畫面不在 `(tabs)/invoices`。
- First incorrect state found at: `RuleCreatePrompt` 的 `onDone` 在單次使用者操作中被呼叫 **2 次**，因而執行了 **2 次 `router.back()`**。

  時序：
  1. 使用者按「跳過」→ `onDone()` 第 1 次 → `setShowRulePrompt(false)` + `router.back()`
     → 正確 pop 掉 `/transactions/new`，**此時已經回到發票列表**。
  2. `visible` 變 false → effect 執行 `bottomSheetRef.current?.dismiss()` → 播放關閉動畫。
  3. 動畫結束（約 250~500ms 後）→ 套件內部 `unmount()` → 觸發 `onDismiss={onDone}` → `onDone()` 第 2 次
     → **再 `router.back()` 一次**，把發票列表也一起退掉。
- Boundary where expected became actual: 「使用者意圖關閉 BottomSheet」與「導航動作」被綁在同一個 callback 上，而 BottomSheet 的關閉在此元件裡有兩個入口（手動 `dismiss()` 與 `onDismiss` 回呼），導致意圖被放大成兩次導航。

## Working Reference
- Reference: **同一個匯入流程，但商家已經建檔**（例如 09:42:43 那張「琳瑯滿目有限公司」，或任何 `merchant.name === sellerName` 的比對成功案例）。
- Meaningful differences:
  - 商家已建檔時 `shouldPromptRule()`（`TransactionForm.tsx:201-205`）回傳 `false` → 走 `else { router.back() }`，**只 back 一次，行為正確**。
  - 只有「新增商家」時，使用者通常會把 `珍煮丹股份有限公司某分公司` 縮短成 `珍煮丹`，使 `merchant.name !== sellerName` 成立 → 規則提示跳出 → 才會踩到雙重 back。
  - **這正好解釋了為什麼使用者觀察到「只有新增商家時才會出問題」**：新增商家不是原因本身，而是它必然導致規則提示出現。
- 另註：**下滑關閉**（pan down）不會踩到這個 bug——那條路徑是 `onClose → unmount → onDismiss → onDone` 之後才把 `visible` 設 false，此時 `dismiss()` 會在 `handleDismiss` 的 early-exit 提前返回，不會再觸發第二次。所以 bug 只在按「跳過」/「建立規則」時發生。

## Hypothesis
我認為根本原因是：**`RuleCreatePrompt` 把 `onDismiss` 直接接到會執行 `router.back()` 的 `onDone` 上，同時又用 `useEffect` 在 `visible` 轉 false 時主動呼叫 `dismiss()`，造成使用者按一次「跳過／建立規則」會讓 `onDone` 被呼叫兩次、`router.back()` 執行兩次，多退了一層而離開發票列表頁。**

證據：
1. 後端 log 09:40:44~09:41:05 全 200，交易/發票狀態/餘額都正確 → 「匯入成功」與「導航異常」是分離的，後端無涉。
2. log 中沒有 `POST /merchant-rules` → 確認 BottomSheet 有出現且使用者按了「跳過」，這正是會雙觸發的那條路徑。
3. `@gorhom/bottom-sheet@5.2.8` 的 `unmount()` 無條件呼叫 `onDismiss`，而 `dismiss()` 一定會走到 `unmount()`。
4. `router` 是 module-level import，畫面 unmount 後第二次 `back()` 依然生效。
5. 商家已建檔的對照組（`shouldPromptRule()` 為 false）不經過此元件，行為正常。

**尚未證實的部分（誠實標註）：** 沒有裝置可跑 `adb logcat`，因此「第二次 `router.back()` 實際退到哪一頁」只是推論（依進入發票列表前的 tab 歷史而定，例如退回首頁 Dashboard）。此推論不影響根因判定，但實測後應補上。

## 使用者澄清的預期流程（2026-08-01，推翻上面的修法建議）

使用者指出：**規則建立本來就該屬於「新增商家」這一步**——在新增商家時如果把發票原本的賣方名稱改掉了，就當場寫進規則引擎；回到交易表單後，「匯入發票到記帳」應該是單純的匯入，送出即返回發票列表。

因此這不只是「`onDone` 被呼叫兩次」的技術缺陷，而是**規則建立被放錯了階段**：放在交易送出之後，才需要一個會導航的 BottomSheet，也才生出雙重 `router.back()`。把它移回新增商家頁，雙重 back 的成因會一併消失。

## 實際修正（2026-08-01）

**`app/app/merchants/new.tsx`**
- 新增 `ruleKeyword` route param（發票原始賣方名稱）。
- 新增 `ensureRule()`：當 `ruleKeyword` 存在、且與最終商家名稱不同、且 `rules` 中尚無相同 keyword 時，建立
  `{ merchant_id, keyword: ruleKeyword, match_type: 'CONTAINS', priority: 0 }`。
  規則建立失敗只跳提示、不擋流程（商家已經存檔，不該把使用者困在此頁）。
- 新增 `finishWithMerchant()` 統一收尾：先 `merchantCreateBridge.resolve()` 把商家交還表單 → 再建規則 → 最後 `router.back()`。
  「建立」與重複商家的「使用此商家」兩條路徑都走這裡。
- 送出按鈕的 loading 納入 `createRuleMut.isPending`。

**`app/components/transactions/TransactionForm.tsx`**
- `openMerchantCreate()` 在發票匯入情境（`invoiceId && sellerName`）帶上 `ruleKeyword=sellerName`。
- 移除 `shouldPromptRule()`、`showRulePrompt` state 與 `RuleCreatePrompt`，`onSuccess` 一律 `router.back()` ——**只 back 一次**。
- 新增 `ensureRuleForSelectedMerchant()`：涵蓋「**從下拉選單直接挑選既有商家**」的情境——送出成功後，若所選商家名稱與發票賣方名稱不同且尚無同 keyword 規則，靜默建立規則（不再跳 BottomSheet 詢問），失敗只記錄不擋導航。
- `ruleEnsuredForMerchant` ref：記住「這個商家的規則已由新增商家頁建立」，避免同一次流程重複建立。

**`app/components/invoices/RuleCreatePrompt.tsx`**：已無使用者，刪除。

### 驗證
- `npx tsc --noEmit`：`app/merchants/new.tsx` 與 `TransactionForm.tsx` 皆無錯誤。
  （repo 既有的 2 個無關錯誤仍在：`app/(tabs)/shared-ledgers.tsx`、`lib/pushNotifications.ts`；`packages/shared` 的 TS5097 為既有設定問題。）
- `app/` 未設定 eslint config，無法跑 lint。
- ⚠️ **尚未在實機驗證**（無裝置連線）。待驗項目見下方 Next Action。

### 行為變更
規則建立由「詢問式 BottomSheet」改為「靜默自動建立」，且拆成兩個觸發點：

| 使用者行為 | 規則建立位置 | 時機 |
|---|---|---|
| 新增商家並改掉發票賣方名稱 | `app/merchants/new.tsx` | 按「建立」當下 |
| 重複商家按「使用此商家」 | `app/merchants/new.tsx` | 按下當下 |
| 從下拉選單挑既有商家（名稱不同） | `TransactionForm.tsx` | 交易送出成功後 |
| 商家名稱與賣方名稱相同 | 不建立 | — |

兩處都會先比對 `rules` 是否已有相同 keyword 才建立，避免重複。

## Next Action
- Route to: **直接修 bug**（既有功能缺陷，非規格變更）；若要走流程則為 `spec-driven-dev:test-driven-development`。
- Minimal fix direction（擇一，建議 1）:
  1. **讓 `onDone` 具冪等性**：在 `TransactionForm` 用 `useRef` 旗標包住，確保 `router.back()` 在此次流程只執行一次。最小、風險最低。
  2. **拆開兩個 callback**：`RuleCreatePrompt` 改為 `onDismiss={() => setShowRulePrompt(false)}`，導航只由「跳過／建立規則」的明確使用者動作觸發；並移除 effect 裡的 `dismiss()` 與 `onDismiss` 疊加。語意最乾淨。
  3. 導航改用 `router.dismissTo('/(tabs)/invoices')` 之類的絕對目標，而非相依於 stack 深度的 `back()`，讓重複呼叫變成無害。
- 修完後的驗證: 需在實機上重跑上述 Reproduction 步驟 1-7，並同時開 `adb logcat` 佐證只發生一次導航；另檢查「下滑關閉」與「商家已建檔」兩條對照路徑沒有回歸。
