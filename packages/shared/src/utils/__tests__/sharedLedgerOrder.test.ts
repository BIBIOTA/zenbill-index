import { describe, expect, it, vi } from 'vitest'
import { applyLedgerOrder, LedgerOrderSaver, moveItem, type LedgerOrderState } from '../sharedLedgerOrder'

interface L { id: string; archived_at?: string | null }
const active = (...ids: string[]): L[] => ids.map((id) => ({ id, archived_at: null }))
const archived = (id: string): L => ({ id, archived_at: '2026-12-01T00:00:00Z' })
const ids = (ledgers: readonly L[]) => ledgers.map((l) => l.id).join('')

describe('moveItem', () => {
  it('moves one item either way without touching the input', () => {
    const items = ['a', 'b', 'c', 'd']
    expect(moveItem(items, 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveItem(items, 3, 1)).toEqual(['a', 'd', 'b', 'c'])
    expect(items).toEqual(['a', 'b', 'c', 'd'])
  })

  it('returns the same array when out of range or not moved', () => {
    const items = ['a', 'b']
    for (const [from, to] of [[0, -1], [1, 2], [-1, 0], [2, 0], [1, 1], [NaN, 0]]) {
      expect(moveItem(items, from, to)).toBe(items)
    }
  })
})

describe('applyLedgerOrder', () => {
  it('puts ledgers missing from the order first and archived ones last', () => {
    const ledgers = [...active('a', 'b', 'c', 'd'), archived('y'), archived('x')]
    expect(ids(applyLedgerOrder(ledgers, ['d', 'gone', 'x', 'b']))).toBe('acdbyx')
  })
})

/** 一個 cache、一個手動控制回應的伺服器。 */
function setup(initial: L[]) {
  let cache: L[] | undefined = initial
  const requests: Array<{ ids: string; ok: () => Promise<void>; fail: (message: string) => Promise<void> }> = []
  const states: LedgerOrderState[] = []
  const onDrained = vi.fn()
  const flush = () => new Promise<void>((r) => setTimeout(r, 0))
  const saver = new LedgerOrderSaver<L>({
    send: (sent) =>
      new Promise((resolve, reject) => {
        requests.push({
          ids: sent.join(''),
          ok: () => { resolve(undefined); return flush() },
          fail: (message) => { reject(new Error(message)); return flush() },
        })
      }),
    getLedgers: () => cache,
    setLedgers: (next) => { cache = next },
    onStateChange: (s) => states.push(s),
    onDrained,
  })
  return {
    saver,
    requests,
    states,
    onDrained,
    shown: () => ids(cache ?? []),
    setCache: (next: L[] | undefined) => { cache = next },
    lastState: () => states[states.length - 1],
  }
}

describe('LedgerOrderSaver', () => {
  it('shows the new order at once, then reports saving and saved', async () => {
    const t = setup([...active('a', 'b', 'c'), archived('x')])
    t.saver.save(['b', 'a', 'c'])
    expect(t.shown()).toBe('bacx')
    expect(t.requests.map((r) => r.ids)).toEqual(['bac'])
    expect(t.lastState()).toEqual({ status: 'saving', error: null })
    await t.requests[0].ok()
    expect(t.lastState()).toEqual({ status: 'saved', error: null })
    expect(t.onDrained).toHaveBeenCalledTimes(1)
  })

  it('sends one request at a time and only the latest of the moves made meanwhile', async () => {
    const t = setup(active('a', 'b', 'c'))
    t.saver.save(['b', 'a', 'c'])
    t.saver.save(['b', 'c', 'a'])
    t.saver.save(['c', 'b', 'a'])
    expect(t.requests).toHaveLength(1)
    await t.requests[0].ok()
    expect(t.requests.map((r) => r.ids)).toEqual(['bac', 'cba'])
    expect(t.lastState().status).toBe('saving')
    expect(t.shown()).toBe('cba')
    await t.requests[1].ok()
    expect(t.lastState().status).toBe('saved')
    expect(t.onDrained).toHaveBeenCalledTimes(1)
  })

  it('rolls back to the last saved order, not to the order before the first move', async () => {
    const t = setup([...active('a', 'b', 'c'), archived('x')])
    t.saver.save(['b', 'a', 'c'])
    t.saver.save(['b', 'c', 'a'])
    await t.requests[0].ok()
    await t.requests[1].fail('offline')
    expect(t.shown()).toBe('bacx')
    expect(t.lastState()).toMatchObject({ status: 'error', error: { message: 'offline' } })
  })

  it('rolls back to the original order when nothing was ever saved', async () => {
    const t = setup(active('a', 'b', 'c'))
    t.saver.save(['b', 'a', 'c'])
    t.saver.save(['c', 'b', 'a'])
    await t.requests[0].fail('x')
    await t.requests[1].fail('y')
    expect(t.shown()).toBe('abc')
    expect(t.onDrained).toHaveBeenCalledTimes(1)
  })

  it('does not report a failure that a later save made up for', async () => {
    const t = setup(active('a', 'b', 'c'))
    t.saver.save(['b', 'a', 'c'])
    t.saver.save(['c', 'b', 'a'])
    await t.requests[0].fail('x')
    expect(t.shown()).toBe('cba')
    await t.requests[1].ok()
    expect(t.shown()).toBe('cba')
    expect(t.states.map((s) => s.status)).toEqual(['saving', 'saved'])
  })

  it('sends the original order again when it is moved back while the first save is in flight', async () => {
    const t = setup(active('a', 'b'))
    t.saver.save(['b', 'a'])
    t.saver.save(['a', 'b'])
    await t.requests[0].ok()
    expect(t.requests.map((r) => r.ids)).toEqual(['ba', 'ab'])
  })

  it('skips a request for the order already shown, and anything before the list is loaded', () => {
    const t = setup(active('a', 'b'))
    t.saver.save(['a', 'b'])
    t.setCache(undefined)
    t.saver.save(['b', 'a'])
    expect(t.requests).toHaveLength(0)
    expect(t.states).toHaveLength(0)
  })

  it('leaves out a ledger archived meanwhile but keeps it in the list', () => {
    const t = setup([...active('a', 'c'), archived('b')])
    t.saver.save(['c', 'b', 'a'])
    expect(t.requests[0].ids).toBe('ca')
    expect(t.shown()).toBe('cab')
  })

  it('keeps the newer order over a list read that started before the move', () => {
    const t = setup(active('a', 'b', 'c'))
    const settle = t.saver.trackFetch()
    t.saver.save(['c', 'a', 'b'])
    expect(ids(settle([...active('new', 'a', 'b', 'c'), archived('x')]))).toBe('newcabx')
  })

  it('keeps the newer order over a list read that started during the save and ended after it', async () => {
    const t = setup(active('a', 'b'))
    t.saver.save(['b', 'a'])
    const settle = t.saver.trackFetch()
    await t.requests[0].ok()
    expect(ids(settle(active('a', 'b')))).toBe('ba')
  })

  it('uses the rolled-back order for a read that spans a failed save', async () => {
    const t = setup(active('a', 'b'))
    const settle = t.saver.trackFetch()
    t.saver.save(['b', 'a'])
    await t.requests[0].fail('x')
    expect(ids(settle(active('a', 'b')))).toBe('ab')
  })

  it('trusts the server order when nothing changed during the read', async () => {
    const t = setup(active('a', 'b'))
    t.saver.save(['b', 'a'])
    await t.requests[0].ok()
    expect(ids(t.saver.trackFetch()(active('a', 'b')))).toBe('ab')
  })
})
