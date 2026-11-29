import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiClient, type TokenStorage } from '../client'

function memoryStorage(token: string | null, refresh: string | null = null): TokenStorage {
  let t = token
  let r = refresh
  return {
    getToken: async () => t,
    setToken: async (v) => { t = v },
    removeToken: async () => { t = null },
    getRefreshToken: async () => r,
    setRefreshToken: async (v) => { r = v },
    removeRefreshToken: async () => { r = null },
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createApiClient request bodies', () => {
  it('sends JSON with a JSON Content-Type', async () => {
    const fetchMock = vi.fn(async () => json(200, { code: 200, data: {} }))
    vi.stubGlobal('fetch', fetchMock)
    const api = createApiClient({ storage: memoryStorage('tok'), baseUrl: 'http://api' })
    await api.post('/x', { a: 1 })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://api/x')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer tok' })
    expect(init.body).toBe('{"a":1}')
  })

  it('sends FormData as-is without a Content-Type, so the runtime adds the boundary', async () => {
    const fetchMock = vi.fn(async () => json(200, { code: 200, data: {} }))
    vi.stubGlobal('fetch', fetchMock)
    const api = createApiClient({ storage: memoryStorage('tok'), baseUrl: 'http://api' })
    const form = new FormData()
    form.append('file', new Blob(['x'], { type: 'image/jpeg' }), 'a.jpg')
    await api.post('/upload', form)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' })
    expect(init.body).toBe(form)
  })

  it('retries a FormData upload with the refreshed token after a 401', async () => {
    const calls: Array<[string, RequestInit]> = []
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push([url, init])
      if (url.endsWith('/auth/refresh')) return json(200, { data: { token: 'new', refresh_token: 'r2' } })
      const auth = (init.headers as Record<string, string>).Authorization
      return auth === 'Bearer new' ? json(200, { code: 200, data: { upload_id: 'u1' } }) : json(401, {})
    })
    vi.stubGlobal('fetch', fetchMock)
    const api = createApiClient({ storage: memoryStorage('old', 'r1'), baseUrl: 'http://api' })
    const form = new FormData()
    form.append('file', new Blob(['x']), 'a.jpg')
    await expect(api.post('/upload', form)).resolves.toEqual({ code: 200, data: { upload_id: 'u1' } })
    const uploads = calls.filter(([u]) => u.endsWith('/upload'))
    expect(uploads).toHaveLength(2)
    expect(uploads[1][1].headers).toEqual({ Authorization: 'Bearer new' })
    expect(uploads[1][1].body).toBe(form)
  })

  it('still sends a JSON Content-Type on GET with no body', async () => {
    const fetchMock = vi.fn(async () => json(200, { code: 200, data: {} }))
    vi.stubGlobal('fetch', fetchMock)
    const api = createApiClient({ storage: memoryStorage(null), baseUrl: 'http://api' })
    await api.get('/x')
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init).toEqual({ method: 'GET', headers: { 'Content-Type': 'application/json' } })
  })
})
