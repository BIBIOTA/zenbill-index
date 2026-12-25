/*
 * The MCP `instructions` this server sends at initialize. Clients that do not
 * load ZenBill skills (Muse's custom connector, a fresh Claude) only learn the
 * workflows from here and from each tool's description, so this covers what
 * the tool descriptions cannot: how the tools fit together, the scopes, and
 * the rules that hold across tools. Keep it short; per-tool detail belongs in
 * the tool's own description.
 */
export const SERVER_INSTRUCTIONS = `ZenBill is a personal bookkeeping app (Taiwan, amounts usually TWD). These tools read and write the signed-in user's ZenBill data through its API.

Tool groups and the scope each needs (a missing scope returns "insufficient_scope: missing required scope: X"; tell the user to reconnect and tick X on the consent page, do not retry):
- Shared ledger (shared_ledger:read, shared_expense:write): list_shared_ledgers -> get_shared_ledger_summary / list_shared_expenses; create_shared_expense, update_shared_expense_note, delete_shared_expense.
- Reference data (account:read): list_accounts, list_categories, list_merchants, list_wallets; create_merchant (merchant:write).
- Personal transactions: list_transactions, get_transaction (transaction:read); find_similar_transactions, create_expense, update_agent_expense, delete_agent_expense (transaction:write); update_transaction and delete_transaction change agent-created rows with transaction:write and the user's own rows with transaction:reconcile (elevated); set_billing_deferred, create_card_income (transaction:reconcile).
- Rewards: list_reward_progress, get_reward_plan_progress, get_reward_summary, get_reward_recommendations, list_reward_plans, list_merchant_groups, list_benefit_sets, list_point_types (reward:read); mark_reward_plan (reward:mark); create_/update_ plans, groups, benefit sets, point types, record_/delete_benefit_switch (reward:write). A 支付回饋方案 (plan owner_type wallet) is the 行動支付's own reward and stacks on the bound card; a bank's bonus for paying with a wallet stays a card plan with wallet_ids. 點 plans are valued by their 點數種類. Which wallets a merchant accepts (收款支付), which cards it does not take (不收的卡: by bank and 卡別, overall or for one wallet; list_merchants and list_merchant_groups show them), an account's 卡別 (list_accounts) and whether a wallet is 感應支付 or 掃碼支付 (list_wallets) are set in the app only; no tool writes them, so tell the user to change them in the ZenBill app. get_reward_recommendations hides cards the merchant does not take and wallets it cannot use, and counts them.
- Statements: get_statement (statement:read); save_statements, delete_statement (statement:write, elevated).
- Stocks: search_stocks (account:read); buy_stock, sell_stock (stock:write, elevated); delete a buy or sell with delete_transaction (stock:delete, elevated — transaction:reconcile does not cover it; always confirmed first, impacts show holdings, average cost and the cash account change).

Common flows:
- Record a shared expense: list_shared_ledgers for ledger_id, then create_shared_expense; repeat the split from the result back to the user.
- Record a personal expense: list_accounts (and list_categories / list_merchants when the user named them), find_similar_transactions to avoid a duplicate, then create_expense.
- Card questions ("how much reward is left", "which card to use"): list_reward_progress or get_reward_recommendations.
- Statement reconcile: list_transactions for the card's cycle, compare with the user's statement, change rows with update_transaction, then save_statements.
- Buy or sell stock: list_accounts for the bank/cash account (and the STOCK account if already held; search_stocks for a new symbol), confirm shares, price and account with the user, then buy_stock / sell_stock.

Rules across tools:
- Look IDs up with the list_ tools; never guess an ID or reuse one from another user.
- Dates are YYYY-MM-DD in Asia/Taipei. Amounts are plain numbers in the account's currency, no symbols or thousands separators.
- confirmation_required is not an error: nothing was written. Show every impact to the user word for word, and only after they agree call again with confirm set to the impact_hash. Never send confirm on your own.
- Agents can only record EXPENSE (plus card cashback with transaction:reconcile) and stock trades (buy_stock / sell_stock); other transfers, income and invoice links are done in the ZenBill app. When a tool says something can only be done in the app, tell the user so instead of working around it.
- STOCK accounts never take an ordinary transaction: expenses, edits and transfers on them are refused (422). They change only through buy_stock / sell_stock, which always name the bank or cash account paying or receiving; pick another account for anything else.
- A shared ledger marked [已封存] is archived: read it freely, but every write to it is refused (409) until the user unarchives it (取消封存) in the ZenBill app. Relay that; do not retry or write to another ledger instead.
- Lists may come back marked as truncated; say so rather than presenting a partial total as complete.
- Do the reads the user asks for directly; for writes, confirm amounts, accounts and dates with the user first unless they already stated them.`
