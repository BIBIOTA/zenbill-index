import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'

/*
 * MCP tool annotations, one entry per tool. They are hints for clients, not
 * permissions: the backend enforces scopes whatever a tool claims here. A
 * client may use them to skip a confirmation for a read (Muse Code runs a
 * readOnlyHint tool without prompting under its on-request mode) or to warn
 * before a destructive call.
 *
 * Every tool talks only to the ZenBill API, so openWorldHint is false
 * throughout. createZenBillServer refuses to register a tool missing from
 * this table, so a new tool cannot ship without deciding its hints.
 */

const READ: ToolAnnotations = { readOnlyHint: true, openWorldHint: false }
/** Adds a record; calling twice adds two. */
const CREATE: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
}
/** Sets fields to given values; calling twice with the same input changes nothing more. */
const SET: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
}
/** Deletes, or overwrites what a person entered. Goes through confirmation_required when it has side effects. */
const DESTRUCTIVE: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
}

export const TOOL_ANNOTATIONS: Record<string, ToolAnnotations> = {
  // 共同記帳
  list_shared_ledgers: { ...READ, title: '列出共同帳本' },
  get_shared_ledger_summary: { ...READ, title: '共同帳本分帳摘要' },
  list_shared_expenses: { ...READ, title: '列出共同支出' },
  create_shared_expense: { ...CREATE, title: '新增共同支出' },
  update_shared_expense_note: { ...SET, title: '修改共同支出備註' },
  delete_shared_expense: { ...DESTRUCTIVE, title: '刪除共同支出' },

  // 參考資料
  list_accounts: { ...READ, title: '列出帳戶' },
  list_merchants: { ...READ, title: '列出商家' },
  list_wallets: { ...READ, title: '列出行動支付' },
  create_merchant: { ...CREATE, title: '新增商家' },
  list_categories: { ...READ, title: '列出分類' },

  // 個人交易
  find_similar_transactions: { ...READ, title: '找相似交易' },
  create_expense: { ...CREATE, title: '新增個人支出' },
  update_transaction: { ...SET, title: '修改交易' },
  update_agent_expense: { ...SET, title: '修改 agent 建的支出' },
  delete_transaction: { ...DESTRUCTIVE, title: '刪除交易' },
  delete_agent_expense: { ...DESTRUCTIVE, title: '刪除 agent 建的支出' },
  list_transactions: { ...READ, title: '列出交易' },
  get_transaction: { ...READ, title: '查看交易' },
  set_billing_deferred: { ...SET, title: '設定延到下期' },
  create_card_income: { ...CREATE, title: '記信用卡回饋收入' },
  mark_reward_plan: { ...SET, title: '標記回饋方案' },

  // 股票
  search_stocks: { ...READ, title: '查股票代號' },
  buy_stock: { ...CREATE, title: '買股票' },
  sell_stock: { ...CREATE, title: '賣股票' },

  // 帳單
  get_statement: { ...READ, title: '查看帳單' },
  save_statements: { ...DESTRUCTIVE, title: '存帳單' },
  delete_statement: { ...DESTRUCTIVE, title: '刪除帳單' },

  // 回饋方案
  list_reward_progress: { ...READ, title: '回饋進度總覽' },
  get_reward_plan_progress: { ...READ, title: '回饋方案進度' },
  get_reward_summary: { ...READ, title: '回饋摘要' },
  list_reward_plans: { ...READ, title: '列出回饋方案' },
  create_reward_plan: { ...CREATE, title: '新增回饋方案' },
  update_reward_plan: { ...SET, title: '修改回饋方案' },
  list_merchant_groups: { ...READ, title: '列出通路群組' },
  create_merchant_group: { ...CREATE, title: '新增通路群組' },
  update_merchant_group: { ...SET, title: '修改通路群組' },
  list_benefit_sets: { ...READ, title: '列出權益組' },
  create_benefit_set: { ...CREATE, title: '新增權益組' },
  update_benefit_set: { ...SET, title: '修改權益組' },
  record_benefit_switch: { ...SET, title: '記錄權益切換' },
  delete_benefit_switch: { ...DESTRUCTIVE, title: '刪除權益切換' },
  get_reward_recommendations: { ...READ, title: '刷卡建議' },
  list_point_types: { ...READ, title: '列出點數種類' },
  create_point_type: { ...CREATE, title: '新增點數種類' },
  update_point_type: { ...SET, title: '修改點數種類' },
}
