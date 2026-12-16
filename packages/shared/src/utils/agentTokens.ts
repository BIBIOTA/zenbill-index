/**
 * 設定 › 已授權的 agent：清單排序與每一列的顯示文字（web、App 共用）。
 * `static`（手動簽發的 `zbat_`）和 `oauth` 都列出來，一樣能撤銷。
 * API 呼叫與 hook 在 `hooks/useAgentTokens.ts`。
 *
 * 純 TS，不依賴 React，可以單獨 import。
 */
import type { AgentToken } from '../types/index.ts'
import { describeAgentScope, formatAgentTokenKind } from './agentScopes.ts'

/** 還有效的在前，已撤銷的在後；同組內新建立的在前。 */
export function sortAgentTokens(tokens: readonly AgentToken[]): AgentToken[] {
  return [...tokens].sort((a, b) => {
    const ra = a.revoked_at ? 1 : 0
    const rb = b.revoked_at ? 1 : 0
    if (ra !== rb) return ra - rb
    return Date.parse(b.created_at) - Date.parse(a.created_at)
  })
}

const dateTimeFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** `2026-12-15 12:30`（台灣時間）；無法解析時回原字串。 */
export function formatAgentTokenTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const parts = Object.fromEntries(dateTimeFormat.formatToParts(d).map((p) => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
}

export interface AgentTokenView {
  kindLabel: string
  scopeLabels: string[]
  /** OAuth：`client 名稱 · redirect 網域`；手動簽發沒有。 */
  origin: string | null
  createdLabel: string
  lastUsedLabel: string
  expiresLabel: string | null
  revokedLabel: string | null
  revoked: boolean
}

/** 清單一列要顯示的文字。 */
export function agentTokenView(token: AgentToken): AgentTokenView {
  const origin = [token.client_name?.trim(), token.redirect_host?.trim()].filter(Boolean).join(' · ')
  return {
    kindLabel: formatAgentTokenKind(token.kind),
    scopeLabels: (token.scopes ?? []).map((s) => describeAgentScope(s).label),
    origin: origin || null,
    createdLabel: formatAgentTokenTime(token.created_at),
    lastUsedLabel: token.last_used_at ? formatAgentTokenTime(token.last_used_at) : '從未使用',
    expiresLabel: token.expires_at ? formatAgentTokenTime(token.expires_at) : null,
    revokedLabel: token.revoked_at ? formatAgentTokenTime(token.revoked_at) : null,
    revoked: Boolean(token.revoked_at),
  }
}
