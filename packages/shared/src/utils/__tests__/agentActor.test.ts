import { describe, expect, it } from 'vitest'
import { AGENT_MODIFIED_LABEL, agentTagLabel, hasAgentActor, isAgentEdited, isAgentModifiedUserRecord } from '../agentActor'

describe('agentTagLabel', () => {
  it('an agent row with an owner shows「<暱稱> 的 agent」', () => {
    const tag = agentTagLabel({ created_by_actor: 'agent', created_by_agent: { token_id: 't1', owner_user_id: 'u2', owner_nickname: 'Momo' } })
    expect(tag).toEqual({ text: 'Momo 的 agent', title: '由 Momo 的 agent 記錄' })
  })

  it('an owner without a nickname falls back to「agent」', () => {
    const tag = agentTagLabel({ created_by_actor: 'agent', created_by_agent: { token_id: 't1', owner_user_id: 'u2', owner_nickname: null } })
    expect(tag?.text).toBe('agent')
  })

  it('without created_by_agent the old marker stays', () => {
    expect(agentTagLabel({ created_by_actor: 'agent' })?.text).toBe('agent 記錄')
    expect(agentTagLabel({ created_by_actor: 'agent', created_by_agent: null })?.text).toBe('agent 記錄')
    expect(agentTagLabel({ created_by_actor: 'user', updated_by_actor: 'agent' }, true)?.text).toBe('agent 修改')
    expect(agentTagLabel({ created_by_actor: 'user', updated_by_actor: 'agent' })).toBeNull()
    expect(agentTagLabel({ created_by_actor: 'user' })).toBeNull()
    expect(agentTagLabel(null)).toBeNull()
  })

  it('created_by_agent alone marks the row as agent-made', () => {
    const rec = { created_by_agent: { token_id: 't1', owner_user_id: 'u1', owner_nickname: 'Yuki' } }
    expect(hasAgentActor(rec)).toBe(true)
    expect(agentTagLabel(rec)?.text).toBe('Yuki 的 agent')
  })
})

describe('hasAgentActor', () => {
  it('counts agent edits only with withEdits', () => {
    const rec = { created_by_actor: 'user', updated_by_actor: 'agent' }
    expect(isAgentEdited(rec)).toBe(true)
    expect(hasAgentActor(rec)).toBe(false)
    expect(hasAgentActor(rec, true)).toBe(true)
    expect(hasAgentActor({ created_by_actor: 'user' }, true)).toBe(false)
    expect(hasAgentActor(undefined, true)).toBe(false)
  })
})

describe('agent 修改', () => {
  it('labels user-recorded rows last edited by an agent', () => {
    expect(AGENT_MODIFIED_LABEL).toBe('agent 修改')
    const rec = { created_by_actor: 'user', updated_by_actor: 'agent' }
    expect(isAgentModifiedUserRecord(rec)).toBe(true)
    expect(agentTagLabel(rec, true)).toEqual({ text: AGENT_MODIFIED_LABEL, title: '你記的，最後由 agent 修改' })
  })

  it('is false for agent-made, unedited, user-edited or missing rows', () => {
    expect(isAgentModifiedUserRecord({ created_by_actor: 'agent', updated_by_actor: 'agent' })).toBe(false)
    expect(isAgentModifiedUserRecord({ created_by_actor: 'user', updated_by_actor: '' })).toBe(false)
    expect(isAgentModifiedUserRecord({ created_by_actor: 'user', updated_by_actor: 'user' })).toBe(false)
    expect(isAgentModifiedUserRecord({ updated_by_actor: 'agent' })).toBe(false)
    expect(isAgentModifiedUserRecord(null)).toBe(false)
    expect(isAgentModifiedUserRecord(undefined)).toBe(false)
  })
})
