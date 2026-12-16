/**
 * 「這筆是 agent 記的／改的」的判斷與徽章文字，個人交易與共同帳本支出共用（web、App 共用）。
 *
 * 純 TS，不依賴 React，可以單獨 import。
 */
import type { CreatedByAgent } from '../types/index.ts'
import { formatAgentBadge } from './agentScopes.ts'
import { AGENT_RECORDED_LABEL, isAgentRecordedExpense } from './sharedLedgerDisplay.ts'

/** Any row that carries who wrote / last edited it (個人交易、共同帳本支出). */
export interface ActorRecord {
  created_by_actor?: string
  updated_by_actor?: string
  created_by_agent?: CreatedByAgent | null
}

/** Whether this row was last edited by an agent (created by anyone). */
export function isAgentEdited(record: ActorRecord | null | undefined): boolean {
  return record?.updated_by_actor === 'agent'
}

function isAgentCreated(record: ActorRecord | null | undefined): boolean {
  return Boolean(record?.created_by_agent) || isAgentRecordedExpense(record)
}

/** Whether an agent tag would render anything for this record. */
export function hasAgentActor(record: ActorRecord | null | undefined, withEdits = false): boolean {
  return isAgentCreated(record) || (withEdits && isAgentEdited(record))
}

export interface AgentTagLabel {
  /** 徽章字樣。 */
  text: string
  /** 滑過／無障礙說明。 */
  title: string
}

/**
 * agent 徽章的字樣：知道是誰的 agent 時顯示「Momo 的 agent」；
 * 否則沿用「Agent 記錄」，`withEdits` 時人建、agent 最後修改的列顯示「Agent 編輯」。
 * 不顯示徽章時回 null。
 */
export function agentTagLabel(record: ActorRecord | null | undefined, withEdits = false): AgentTagLabel | null {
  if (record?.created_by_agent) {
    const text = formatAgentBadge(record.created_by_agent.owner_nickname)
    return { text, title: `由 ${text} 記錄` }
  }
  if (isAgentRecordedExpense(record)) return { text: 'Agent 記錄', title: AGENT_RECORDED_LABEL }
  if (withEdits && isAgentEdited(record)) return { text: 'Agent 編輯', title: `${AGENT_RECORDED_LABEL}（最後修改）` }
  return null
}
