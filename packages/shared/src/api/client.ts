export interface TokenStorage {
  getToken(): Promise<string | null>
  setToken(token: string): Promise<void>
  removeToken(): Promise<void>
  getRefreshToken(): Promise<string | null>
  setRefreshToken(token: string): Promise<void>
  removeRefreshToken(): Promise<void>
}

export interface ApiClientConfig {
  storage: TokenStorage
  baseUrl: string
  onUnauthorized?: () => void
}

export class ApiError extends Error {
  code: number
  /** The response's `data` field (standard `{code, message, data}` envelope). */
  data?: unknown
  /** The whole parsed error body, for endpoints that put extra fields at the top level (e.g. 409 `{error, locked_fields}`). */
  body?: unknown
  constructor(code: number, message: string, data?: unknown, body?: unknown) {
    super(message)
    this.code = code
    this.data = data
    this.body = body
  }
}

export type ApiClient = ReturnType<typeof createApiClient>

let _client: ApiClient | null = null

export function setApiClient(client: ApiClient) {
  _client = client
}

export function getApiClient(): ApiClient {
  if (!_client) throw new Error('@zenbill/shared: API client not initialized. Call setApiClient() first.')
  return _client
}

export function createApiClient(config: ApiClientConfig) {
  const { storage, baseUrl, onUnauthorized } = config

  let refreshPromise: Promise<boolean> | null = null

  async function refreshTokens(): Promise<boolean> {
    const refreshToken = await storage.getRefreshToken()
    if (!refreshToken) return false

    try {
      const res = await fetch(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      })

      if (!res.ok) return false

      const json = await res.json()
      if (json.data?.token && json.data?.refresh_token) {
        await storage.setToken(json.data.token)
        await storage.setRefreshToken(json.data.refresh_token)
        return true
      }
      return false
    } catch {
      return false
    }
  }

  function isFormData(body: unknown): body is FormData {
    return typeof FormData !== 'undefined' && body instanceof FormData
  }

  // FormData 不設 Content-Type：讓 runtime（瀏覽器／React Native）自己帶 multipart boundary。
  // 同一個 FormData 在 refresh 後重送沒問題（不是 stream）。
  function buildInit(method: string, body: unknown, token: string | null): RequestInit {
    const headers: Record<string, string> = {}
    if (!isFormData(body)) headers['Content-Type'] = 'application/json'
    if (token) headers['Authorization'] = `Bearer ${token}`
    if (body === undefined) return { method, headers }
    return { method, headers, body: isFormData(body) ? body : JSON.stringify(body) }
  }

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await storage.getToken()
    const res = await fetch(`${baseUrl}${path}`, buildInit(method, body, token))

    if (res.status === 401) {
      // Don't try to refresh if this IS the refresh endpoint
      if (path === '/auth/refresh') {
        await storage.removeToken()
        await storage.removeRefreshToken()
        onUnauthorized?.()
        throw new ApiError(401, 'Unauthorized')
      }

      // Deduplicate concurrent refresh attempts
      if (!refreshPromise) {
        refreshPromise = refreshTokens().finally(() => { refreshPromise = null })
      }

      const refreshed = await refreshPromise

      if (refreshed) {
        // Retry with new token
        const newToken = await storage.getToken()
        const retryRes = await fetch(`${baseUrl}${path}`, buildInit(method, body, newToken))

        if (!retryRes.ok) {
          const retryJson = await retryRes.json()
          if (retryRes.status === 401) {
            await storage.removeToken()
            await storage.removeRefreshToken()
            onUnauthorized?.()
          }
          throw new ApiError(
            retryJson.code || retryRes.status,
            retryJson.message || retryJson.error || 'Unknown error',
            retryJson.data,
            retryJson,
          )
        }

        return retryRes.json()
      }

      // Refresh failed
      await storage.removeToken()
      await storage.removeRefreshToken()
      onUnauthorized?.()
      throw new ApiError(401, 'Unauthorized')
    }

    const json = await res.json()

    if (!res.ok) {
      throw new ApiError(json.code || res.status, json.message || json.error || 'Unknown error', json.data, json)
    }

    return json
  }

  return {
    get: <T>(path: string, options?: { params?: Record<string, string> }) => {
      if (options?.params) {
        const qs = new URLSearchParams(options.params).toString()
        return request<T>('GET', `${path}?${qs}`)
      }
      return request<T>('GET', path)
    },
    /** `body` 是 `FormData` 時送 multipart（不設 Content-Type），否則送 JSON。 */
    post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
    put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
    patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
    delete: <T>(path: string) => request<T>('DELETE', path),
  }
}
