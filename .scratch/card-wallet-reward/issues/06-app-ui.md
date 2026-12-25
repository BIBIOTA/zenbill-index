# 06 — App UI

**What to build:** 和 05 相同的功能。方案表單、點數種類、收款支付在 sheet 內的輸入，注意 IME 選字問題（見 memory `app-ime-composition-probe`）。

**Blocked by:** 03、04

**Status:** 程式完成（app c2c27ad；npm test 159 PASS、expo export 通過、tsc 維持 baseline 148）；**模擬器實測未做**（emulator 被 running-life 的 Maestro 鎖住），改用表單 payload 打 dev API 驗證

- [x] 表單與列表
- [x] 點數種類頁
- [x] 收款支付
- [x] 刷哪張？顯示
- [x] `expo export` 驗證（baseline typecheck 已壞，不用 tsc 當依據）
- [x] 模擬器實際操作一輪（12-25：建支付回饋方案、設收款支付、看進度、刷哪張？皆正常）

03 交接（給前端與 MCP）：
- 方案回應一律帶 `owner_type`、`owner_wallet_ids`、`bound_account_ids`、`designation_mode`、`point_type_id`。
- 帳單週期的支付回饋方案必須設定限定綁定卡。
- 商家和群組回應（含列表）都帶 `accepted_wallet_ids`。
- 刪除行動支付可能回 409 `plan_ids`。
- `GET /wallets` 的 `plan_count` 包含歸屬方案。
- MCP 的 `update_merchant_group` 不能送 `accepted_wallet_ids`，送了會回 403。

05 交接（Web 的 UI 決定，App 照著做）：
1. 方案表單的「歸屬」放在適用帳戶的位置。切換時保留已輸入的值，送出時才清掉另一邊的欄位。
2. 支付回饋方案選帳單週期時，看限定綁定卡；沒選綁定卡就擋送出。新建時預設自然月。
3. 「任一／全部符合」只在商家側與支付側都有設定時顯示，不適用時送 `any`。
4. 單位是點時才顯示點數種類；切回元時送 `point_type_id: null`。
5. 支付回饋方案從行動支付頁建立，詳細頁的返回和刪除後都回到行動支付頁。
6. 行動支付頁：進度放在列表上方，每個有支付回饋方案的支付一張卡，只顯示本期。這一頁內不加「支付回饋」標籤，其他頁要加。
7. 總覽：支付回饋方案依歸屬支付名稱分組。
8. 收款支付有兩種：「不限（未設定）」和「只收這些」。
   - 所屬群組有設定時，「未設定」改成「沿用群組（未設定）」，並顯示目前狀態。
   - 編輯商家一律送 `accepted_wallet_ids`；新增商家時未設定就不送。
9. 刷哪張？的 footnote 拿掉寫死的「點數以 1 點 1 元計」。
10. Web 用 `partner` 色當「支付回饋」標籤。
- 歸屬欄位清理與帳單週期檢查已搬到 shared：`utils/walletRewardPlanForm.ts`（root a439704），包含 `ownerFieldsForInput`、`periodAccountIds`、`validateOwner`、`billingCycleAllowed`、`pointTypeIdForInput`、`designationModeForInput`、`WALLET_BILLING_NEEDS_BOUND_CARD`。
