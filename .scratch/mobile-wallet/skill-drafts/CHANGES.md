# zenbill-receipt-import 行動支付改版：上線套用說明

草稿：

- `secretary/zenbill-receipt-import/SKILL.md`
- `life-capybara/zenbill-receipt-import/SKILL.md`

兩份線上原檔（`~/.openclaw/agents/{secretary,life-capybara}/agent/workshop-skills/zenbill-receipt-import/SKILL.md`，2026-11-15 23:33，8200 bytes）內容完全相同，所以兩份草稿也相同。下方行號都是**原檔**的行號。

## 套用時機

要同時滿足下面三個條件才能套用：

1. prod 已部署 backend 的 wallets（issue 07）。
2. prod MCP server 的 `dist/` 已用含 `list_wallets` 的版本重建（見下方「MCP 設定」）。
3. issue 08 的方案資料作業已完成：「玉山 Wallet 3.5%」改成指定「玉山 Wallet・PayPay」、熊本熊兩條改成排除「玉山 Wallet・PayPay」、「全支付 3.5%」和「全盈+PAY 5.5%」改成 `auto`。草稿寫的「這些方案依 `wallet_id` 自動計入，不用帶 `reward_plan_ids`」要等這一步做完才會成立。如果先套用 skill、後做 08，中間記的全支付／全盈+PAY 交易不會被計入。

## 改動清單

| # | 原文位置 | 改動 |
|---|---|---|
| 1 | L22 標題 `## 2. Resolve the account from the payment method` | 改成 `## 2. Resolve the account and 行動支付 from the payment method` |
| 2 | L24 之後（新增一段） | 每次對話呼叫一次 `zenbill__list_wallets`，用完整名稱比對，不可以自己編 `wallet_id`；ZenBill 不會自動帶入帳戶預設，所以每一列都要由 agent 決定 |
| 3 | L37 表格「玉山 Wallet」列 | 拿掉「with merchant `PayPay（玉山 Wallet）`」。帳戶仍然是 `玉山熊本熊卡 （台幣）` |
| 4 | L42「玉山 Wallet rule」整段 | 換成「行動支付 rule」表格：用全支付、全盈+PAY、台新 Pay+、玉山 Wallet 掃 PayPay 時，選 `〇〇・PayPay`；用同一個 app 掃它自己的 QR 時，選 app 本身；Apple Pay、Google Pay 等就選對應項目；實體卡、現金、沒說時不要填。附帶說明：PayPay 不是行動支付，商家一律記真正的店家，**不再使用假商家 `PayPay（玉山 Wallet）`**；截圖看不出是哪個 app 掃的就問；`list_wallets` 找不到對應項目也要問 |
| 5 | L42 原本「keeps it out of the 熊本熊 2.5% and 6% plans」的說明 | 移到新段落，改成由行動支付決定：`玉山 Wallet・PayPay` 計入玉山 Wallet 方案，並排除在熊本熊 2.5%、6% 之外；`全支付・PayPay`、`全盈+PAY・PayPay` 計入全支付、全盈+PAY 方案。這些都是自動計入，不用帶 `reward_plan_ids` |
| 6 | L44「Scan-pay rule」 | 刪掉「these reward plans are manual-inclusion…pass its id in `reward_plan_ids`」這段對全支付、全盈+PAY 的手動計入說明。`original_amount`／`original_currency`／`country_override` 的規則保留。**台新 Pay+ 仍然是手動計入**（issue 08 沒有改它），所以只有它還要查方案並帶 `reward_plan_ids` |
| 7 | L62 計入條件括號 | 補上指定行動支付（和指定商家是「或」）、排除商家、排除行動支付 |
| 8 | L68–69 確認表格 | 新增「行動支付」欄（放在帳戶後面） |
| 9 | L71 | 補充：沒填 `wallet_id` 時，行動支付欄顯示「—」 |
| 10 | L73 `create_expense` 參數 | 加上 `wallet_id`（step 2 有決定時才帶） |
| 11 | L83 修正錯誤 | 補充：行動支付填錯時用 `update_agent_expense wallet_id=<id>` 修正，用 `wallet_id=null` 清空 |

L1–21、L23、L26–36、L38–41、L45–61、L63–67、L72、L74–82、L84 以後都沒有改。frontmatter 的 `description` 也沒有改。

## MCP 設定（上線時才做，現在不要動）

1. 重建 MCP：`cd packages/mcp-server && pnpm build`。OpenClaw 直接執行這個目錄的 `dist/index.js`，主目錄要先 checkout 到含 `list_wallets` 的 commit。
2. `~/.openclaw/openclaw.json` 的 `mcp.servers.zenbill.toolFilter.include` 加上 `"list_wallets"`。這個 server 同時供 `secretary` 和 `life-capybara` 使用（見 `codex.agents`），所以這一個 toolFilter 就涵蓋兩個 agent。另外，`agents.entries.life-capybara.tools.sandbox.tools.alsoAllow` 裡只列了 `zenbill__list_shared_ledgers`、`zenbill__list_shared_expenses`，沒有 `create_expense` 這類個人支出工具，但它們目前都能用，所以這份清單應該不必加 `list_wallets`。重啟後如果 life-capybara 看不到 `list_wallets`，再把 `zenbill__list_wallets` 加進去。
3. 把兩份草稿 SKILL.md 複製到線上的兩個位置。
4. 執行 `openclaw gateway restart`。
5. 驗證：在其中一個 agent 請它「列出行動支付」，應該回傳 14 個預建項目。

token scope 不用重簽：`list_wallets` 需要的是 `account:read`，現有 token 已經有這個 scope。
