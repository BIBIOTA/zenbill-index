# 04 — Web：行動支付設定頁、交易表單和列表、帳戶表單、方案表單

**What to build:** 設定頁的清單管理（刪除前顯示用到的交易和方案數）；交易表單（新增、編輯、發票匯入）新增行動支付欄位，新增時帶入帳戶預設，換帳戶時依 helper 處理；列表和詳情顯示標籤；帳戶表單新增預設行動支付；方案表單新增指定和排除行動支付，兩者都有設定時顯示 OR 提示。

詳見 spec：`.scratch/mobile-wallet/spec.md`（「前端」）。

**Blocked by:** 03（API 依賴 01、02）

**Status:** done（frontend f4c622a、7db3638；11-16 dev API 實測通過）。發票匯入加共同帳本帶行動支付見 issue 10

- [x] 各畫面依 spec 完成
- [x] lint、build 通過；對 dev API 實際操作確認
