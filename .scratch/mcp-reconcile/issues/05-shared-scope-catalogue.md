# 05 — Shared：scope 目錄與徽章文案

**Lane:** shared

**What to build:**
- `AGENT_SCOPE_CATALOGUE`：`transaction:read`、`statement:read` 改 `issued: true`
- 新增 `transaction:reconcile`（「改刪你記的交易」：可以修改或刪除你手動記的、發票同步的交易，也能在信用卡記回饋收入；刪除會連動共同支出時會先問你）與 `statement:write`（「存／刪信用卡帳單」：會覆蓋帳戶頁的應繳金額；覆蓋你手動存的帳單時會先問你）
- `AgentScopeEntry` 加 `elevated: boolean`；`defaultAgentScopes()` 排除 elevated；新增 `isPreselectable(scope, requested)` 之類的函式：elevated 一律回 false
- 帳單 source 標籤：`agent` → 用 `formatAgentBadge`
- 交易「agent 修改」文案（`created_by_actor = user`、`updated_by_actor = agent`）

**Blocked by:** —（可與 01 並行）

**Status:** done（root 01b0adf；shared 735 PASS、tsc clean）
- 匯出：`elevated` 欄位、`isAgentScopePreselected(scope, requested)`、`formatStatementSourceBadge`、`AGENT_MODIFIED_LABEL`、`isAgentModifiedUserRecord`；`CreditCardStatementSource` 加 `agent`
- Web 的 `agentTagLabel` 既有「Agent 編輯」改成「agent 修改」；App 的 `app/lib/agentBadge.ts` 要改用 `AGENT_MODIFIED_LABEL`
