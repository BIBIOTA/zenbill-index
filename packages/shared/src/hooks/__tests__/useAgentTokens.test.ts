import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { agentTokenInvalidators, agentTokenKeys } from '../useAgentTokens'
import * as shared from '../../index'

describe('agent token API', () => {
  it('lists and revokes through /agent-tokens', async () => {
    const calls: string[] = []
    const row = { id: 't1', name: 'Claude Code' }
    shared.setApiClient({
      get: async (path: string) => { calls.push(`GET ${path}`); return { code: 200, message: 'ok', data: [row] } },
      delete: async (path: string) => { calls.push(`DELETE ${path}`); return { code: 200, message: 'ok', data: row } },
    } as unknown as shared.ApiClient)
    await expect(shared.listAgentTokens()).resolves.toEqual([row])
    await expect(shared.revokeAgentToken('a/b')).resolves.toBe(row)
    expect(calls).toEqual(['GET /agent-tokens', 'DELETE /agent-tokens/a%2Fb'])
  })

  it('a missing data array lists nothing', async () => {
    shared.setApiClient({
      get: async () => ({ code: 200, message: 'ok', data: null }),
    } as unknown as shared.ApiClient)
    await expect(shared.listAgentTokens()).resolves.toEqual([])
  })
})

describe('agentTokenInvalidators', () => {
  let qc: QueryClient
  beforeEach(() => {
    qc = new QueryClient()
    vi.spyOn(qc, 'invalidateQueries')
  })

  it('revoke refreshes only the token list', async () => {
    qc.setQueryData(agentTokenKeys.all, [])
    qc.setQueryData(['transactions'], [])
    await agentTokenInvalidators.revoked(qc)
    expect(qc.getQueryState(agentTokenKeys.all)?.isInvalidated).toBe(true)
    expect(qc.getQueryState(['transactions'])?.isInvalidated).toBe(false)
  })
})

describe('package exports', () => {
  it('exposes agent token and agent actor helpers from the entry point', () => {
    for (const name of [
      'listAgentTokens', 'revokeAgentToken', 'useAgentTokens', 'useRevokeAgentToken',
      'agentTokenKeys', 'agentTokenInvalidators',
      'sortAgentTokens', 'agentTokenView', 'formatAgentTokenTime',
      'agentTagLabel', 'hasAgentActor', 'isAgentEdited',
    ]) {
      expect(shared, name).toHaveProperty(name)
    }
  })
})
