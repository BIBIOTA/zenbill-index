# 高權限 scope 讓 agent 對帳：可改刪人建交易、存帳單，有連帶影響的刪除與覆蓋要先確認

> 部分取代 ADR 0005：「只能改刪 agent 自己建的交易」與「agent 不能新增 INCOME」對持有 `transaction:reconcile` 的 agent 不再成立。ADR 0005 的其他規則（另開 scope 不擴充舊授權、所有寫入走 usecase、`created_by_actor`）照舊。

兩個信用卡 skill（對帳、存帳單）要改成只走 MCP（`.scratch/mcp-reconcile/spec.md`），不再直寫 `zenbill_prod`。對帳要改的交易幾乎都是人建或發票同步建的，要記回饋收入，還要存帳單。ADR 0005 的界線讓這些全部做不到。我們決定新增兩個**高權限 scope**，而不是放寬既有的：

- `transaction:reconcile`：
  - 改人建交易的任何欄位，除了交易類型、轉帳的對方帳戶、綁定發票
  - 刪除人建交易
  - 設定「延到下期」
  - 對任何交易做方案計入標記
  - 在**信用卡帳戶**新增 INCOME（分類必填、必須是收入分類）
- `statement:write`：存、覆蓋、刪除信用卡帳單，以及全有或全無的整批寫入。

另外新增唯讀的 `transaction:read`、`statement:read`。

修改直接寫入，連帶行為和 App 一致。**有連帶影響的刪除，以及覆蓋或刪除使用者手動存的帳單，由後端強制兩段式**：

1. 第一次呼叫不動資料，回 `409 confirmation_required`，附影響清單和 `impact_hash`。
2. 帶 `confirm=<impact_hash>` 再呼叫才執行。影響變了就重新確認。

授權頁上這兩個高權限 scope 永遠不預先勾選。

## Considered Options

**混合：讀取和存帳單走 MCP，改人建交易繼續直寫 DB（否決）**：skill 仍然綁在 prod 那台機器，遠端 agent 用不了；直寫 DB 還要自己補 `accounts.balance`，也不會留下 agent 稽核紀錄。

**放寬 `transaction:write`（否決）**：所有已授權記收據的 agent 會默默取得改刪全部帳的權限，違反 ADR 0005「既有授權不擴大」。

**只開對帳會用到的欄位（行動支付、金額、日期）（否決）**：使用者選擇開放任何欄位。對帳時改商家、分類、帳戶也常見，欄位白名單只會讓 agent 卡在一半。交易類型、對方帳戶、發票仍然排除，因為它們分別會繞過「INCOME 只限信用卡」、牽動第二個帳戶、違反發票的唯一性。

**刪除只靠 MCP 工具說明提醒（否決）**：prompt 寫得不好、或另一個 client 沒照說明做，就會在使用者不知情時刪掉 Momo 看得到的分帳明細。閘門必須在後端，任何 client 都一樣。

**修改也走兩段式（否決）**：使用者決定只對刪除做。修改的連帶效果有限（不同步分攤、不清延到下期），在工具回應裡提醒就夠。

**拒絕 agent 刪除有連帶效果的交易（否決）**：重複記帳常常就是連到共同支出或發票的那筆。沿用 App 的連帶規則，加上事先確認，比強迫使用者回 App 好。

## Consequences

- 持有 `transaction:reconcile` 的 agent 外洩時，損害上限從「多出一些 agent 支出」擴大到「任何交易都可能被改或刪」。緩解措施：
  - 高權限 scope 預設不勾，授權時會通知。
  - `updated_by_actor`、`created_by_agent_token_id` 加上 API 稽核日誌，追得到是哪個 grant 做的。
  - token 可撤銷。
  - 有連帶影響的刪除需要確認。
- 兩段式的確認參數只是證明「呼叫者看過影響」，不證明「人看過」。agent 仍可能自己帶 `confirm` 重送；MCP 工具說明禁止這麼做，但無法強制。
- `credit_card_statements.source` 多了 `agent`；排程匯入不帶 `confirm`，所以碰到手動帳單時行為等同既有的 `MANUAL_CONFLICT`（整批不寫）。
- 帳單通知改由後端在整批寫入成功後冪等建立；skill 不再寫 `notifications` 表。
- 新增 agent 可達的路由，仍要同步改 `AgentScopePolicy` 白名單測試。
