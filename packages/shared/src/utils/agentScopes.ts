/**
 * Agent scope 與 agent 徽章的白話文案（web、App 共用）。
 *
 * consent 頁每個 scope 列一行可取消勾選的白話說明；含寫入 scope 時送出前再確認一次；
 * client 沒帶 scope 時只預選唯讀 scope。後端才是真正的閘門，這裡只負責「讓人看懂」。
 *
 * 純 TS，不依賴 React，可以單獨 import。
 */

export interface AgentScopeEntry {
  /** consent 頁的一行標題，例如「新增支出」。 */
  label: string
  /** 一句話說明：能做什麼、有什麼限制。 */
  description: string
  /** 會改資料。授權裡有任何寫入 scope 時，送出前要再確認一次。 */
  isWrite: boolean
  /** 會讓帳戶餘額變動（consent 頁可加「會影響帳戶餘額」提示）。 */
  affectsBalance: boolean
  /**
   * 目前後端是否會簽發。第 2 期的唯讀 scope 先放進目錄（文案一次寫好），
   * 標 `false`；UI 可據此隱藏或標「尚未開放」。上線時把它改成 `true`。
   */
  issued: boolean
}

export const AGENT_SCOPE_CATALOGUE = {
  // === 第 1 期：現有 scope ===
  'shared_ledger:read': {
    label: '查看共同帳本',
    description: '讀取你參與的共同帳本、分帳明細與誰欠誰多少。',
    isWrite: false,
    affectsBalance: false,
    issued: true,
  },
  'shared_expense:write': {
    label: '記共同支出',
    description: '在共同帳本新增、刪除分帳明細和共同備註，其他成員看得到；不會動到你的個人帳戶。',
    isWrite: true,
    affectsBalance: false,
    issued: true,
  },
  'transaction:write': {
    label: '新增支出',
    description: '在你的帳戶記一筆支出，帳戶餘額會跟著變動；只能修改或刪除 agent 自己記的支出，碰不到你記的帳。',
    isWrite: true,
    affectsBalance: true,
    issued: true,
  },
  'account:read': {
    label: '查看帳戶',
    description: '看到你所有帳戶的名稱和餘額，以及行動支付清單。',
    isWrite: false,
    affectsBalance: false,
    issued: true,
  },
  'merchant:write': {
    label: '新增商家',
    description: '查看商家清單，並建立新的商家。',
    isWrite: true,
    affectsBalance: false,
    issued: true,
  },
  'reward:read': {
    label: '查看回饋進度',
    description: '查看信用卡回饋方案、各方案還能刷多少，以及刷卡建議。',
    isWrite: false,
    affectsBalance: false,
    issued: true,
  },
  'reward:mark': {
    label: '標記回饋計入',
    description: '把 agent 自己記的支出標記為計入或不計入某個回饋方案。',
    isWrite: true,
    affectsBalance: false,
    issued: true,
  },
  'reward:write': {
    label: '修改回饋方案',
    description: '建立或修改任何回饋方案、權益組和通路群組，也能記錄權益切換；不能刪除方案。',
    isWrite: true,
    affectsBalance: false,
    issued: true,
  },

  // === 第 2 期：唯讀擴充（尚未簽發） ===
  'transaction:read': {
    label: '查看交易',
    description: '讀取你的所有交易，包含你自己手動記的。',
    isWrite: false,
    affectsBalance: false,
    issued: false,
  },
  'invoice:read': {
    label: '查看發票',
    description: '讀取同步進來的電子發票與明細。',
    isWrite: false,
    affectsBalance: false,
    issued: false,
  },
  'statement:read': {
    label: '查看信用卡帳單',
    description: '讀取帳單的應繳金額和繳款日；看不到帳單 PDF 和密碼。',
    isWrite: false,
    affectsBalance: false,
    issued: false,
  },
  'tpass:read': {
    label: '查看 TPASS',
    description: '讀取 TPASS 月票的搭乘紀錄與回饋。',
    isWrite: false,
    affectsBalance: false,
    issued: false,
  },
  'stock:read': {
    label: '查看股票',
    description: '讀取你的持股與股票交易紀錄。',
    isWrite: false,
    affectsBalance: false,
    issued: false,
  },
} as const satisfies Record<string, AgentScopeEntry>

export type KnownAgentScope = keyof typeof AGENT_SCOPE_CATALOGUE

export interface AgentScopeInfo extends AgentScopeEntry {
  /** 原始 scope 字串。 */
  scope: string
  /** 目錄裡有這個 scope。不認得的 scope 以原字串顯示，並當作寫入處理（要再確認）。 */
  known: boolean
}

const UNKNOWN_SCOPE_DESCRIPTION = 'ZenBill 不認得這項權限，同意前請確認你信任這個應用程式。'

function isKnownAgentScope(scope: string): scope is KnownAgentScope {
  return Object.prototype.hasOwnProperty.call(AGENT_SCOPE_CATALOGUE, scope)
}

/** 單一 scope 的白話說明；不認得的 scope 顯示原字串、`isWrite = true`。 */
export function describeAgentScope(scope: string): AgentScopeInfo {
  if (isKnownAgentScope(scope)) {
    return { scope, known: true, ...AGENT_SCOPE_CATALOGUE[scope] }
  }
  return {
    scope,
    known: false,
    label: scope,
    description: UNKNOWN_SCOPE_DESCRIPTION,
    isWrite: true,
    affectsBalance: false,
    issued: false,
  }
}

/** 把 scope 清單分成唯讀和寫入兩組（保留原順序，去重、略過空白）。 */
export function splitAgentScopes(scopes: readonly string[]): { read: AgentScopeInfo[]; write: AgentScopeInfo[] } {
  const read: AgentScopeInfo[] = []
  const write: AgentScopeInfo[] = []
  const seen = new Set<string>()
  for (const raw of scopes) {
    const scope = raw.trim()
    if (!scope || seen.has(scope)) continue
    seen.add(scope)
    const info = describeAgentScope(scope)
    ;(info.isWrite ? write : read).push(info)
  }
  return { read, write }
}

/** client 沒帶 `scope` 參數時預選的 scope：目前有簽發的唯讀 scope。 */
export function defaultAgentScopes(): KnownAgentScope[] {
  return (Object.keys(AGENT_SCOPE_CATALOGUE) as KnownAgentScope[]).filter((s) => {
    const e = AGENT_SCOPE_CATALOGUE[s]
    return e.issued && !e.isWrite
  })
}

// === agent 徽章 ===

/** agent 建的明細上的徽章：「Momo 的 agent」；沒有暱稱 →「agent」。 */
export function formatAgentBadge(ownerNickname: string | null | undefined): string {
  const name = ownerNickname?.trim()
  return name ? `${name} 的 agent` : 'agent'
}

export type AgentTokenKind = 'static' | 'oauth'

export const AGENT_TOKEN_KIND_LABELS = {
  static: '手動簽發',
  oauth: 'OAuth 授權',
} as const satisfies Record<AgentTokenKind, string>

/** 「已授權的 agent」清單的 kind 欄；不認得的 kind 顯示原字串。 */
export function formatAgentTokenKind(kind: string): string {
  return Object.prototype.hasOwnProperty.call(AGENT_TOKEN_KIND_LABELS, kind)
    ? AGENT_TOKEN_KIND_LABELS[kind as AgentTokenKind]
    : kind
}
