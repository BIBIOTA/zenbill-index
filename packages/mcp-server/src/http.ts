/**
 * Remote ZenBill MCP over Streamable HTTP, authenticated with OAuth bearer
 * tokens issued by the ZenBill backend (ADR 0006).
 *
 * This process holds no credentials and makes no authorization decisions. For
 * each request it takes the bearer token from `Authorization`, builds an API
 * client bound to that token alone, and forwards it to the backend, which
 * decides whether the token is valid, unexpired, issued for this resource and
 * carries the scope a route needs. Every gate lives in the backend; nothing in
 * this file is load-bearing for safety beyond not leaking the token.
 *
 * Tokens are never logged, persisted, cached or shared between requests.
 *
 * Stateless: every POST /mcp gets a fresh McpServer and transport, so there is
 * no session to hijack and nothing to clean up. GET (standalone SSE stream)
 * and DELETE (session end) are answered 405.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import type { OAuthProtectedResourceMetadata } from '@modelcontextprotocol/sdk/shared/auth.js'
import { ZenBillApiError, ZenBillClient } from './client.js'
import { createZenBillServer } from './tools.js'

/**
 * Agent scopes the backend can grant today. Advertised in the protected
 * resource metadata so clients know what to ask for; the backend's
 * AgentScopePolicy is the authority, this list is only a hint.
 */
export const AGENT_SCOPES = [
  'shared_ledger:read',
  'shared_expense:write',
  'transaction:read',
  'transaction:write',
  'transaction:reconcile',
  'account:read',
  'merchant:write',
  'reward:read',
  'reward:mark',
  'reward:write',
  'statement:read',
  'statement:write',
  'stock:write',
  'stock:delete',
] as const

export const MCP_PATH = '/mcp'
export const PROTECTED_RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource'

/** Largest JSON-RPC body accepted on /mcp. Tool arguments are small. */
const MAX_BODY_BYTES = 1024 * 1024

export interface HttpConfig {
  /** ZenBill API base, including `/api/v1`. */
  apiUrl: string
  /** Origin clients reach this server at, e.g. `https://<mcp-host>`. No trailing slash. */
  publicOrigin: string
  /** OAuth authorization server issuer advertised in the metadata. */
  issuer: string
  /** Browser origins allowed to call /mcp. Requests without Origin are always allowed. */
  allowedOrigins: string[]
  port: number
  host: string
}

function stripSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => stripSlash(v.trim()))
    .filter(Boolean)
}

/**
 * Reads the HTTP server config from the environment.
 *
 * ZENBILL_API_URL     API base incl. /api/v1      (default http://localhost:8080/api/v1)
 * MCP_PUBLIC_ORIGIN   public origin of this server (default http://127.0.0.1:<PORT>)
 * ZENBILL_OAUTH_ISSUER  authorization server issuer (default MCP_PUBLIC_ORIGIN)
 * MCP_ALLOWED_ORIGINS comma-separated extra browser origins for /mcp
 * PORT                listen port                  (default 3030)
 * MCP_BIND_HOST       listen address               (default 127.0.0.1)
 */
export function loadHttpConfig(env: NodeJS.ProcessEnv = process.env): HttpConfig {
  const port = Number(env.PORT ?? 3030)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be an integer between 0 and 65535, got "${env.PORT}"`)
  }
  const publicOrigin = stripSlash(env.MCP_PUBLIC_ORIGIN || `http://127.0.0.1:${port}`)
  const parsed = new URL(publicOrigin)
  if (parsed.origin !== publicOrigin) {
    throw new Error(`MCP_PUBLIC_ORIGIN must be a bare origin (scheme://host[:port]), got "${publicOrigin}"`)
  }
  return {
    apiUrl: stripSlash(env.ZENBILL_API_URL || 'http://localhost:8080/api/v1'),
    publicOrigin,
    issuer: stripSlash(env.ZENBILL_OAUTH_ISSUER || publicOrigin),
    allowedOrigins: [publicOrigin, ...list(env.MCP_ALLOWED_ORIGINS)],
    port,
    host: env.MCP_BIND_HOST || '127.0.0.1',
  }
}

/** RFC 9728 protected resource metadata for this server. */
export function protectedResourceMetadata(config: HttpConfig): OAuthProtectedResourceMetadata {
  return {
    resource: `${config.publicOrigin}${MCP_PATH}`,
    authorization_servers: [config.issuer],
    scopes_supported: [...AGENT_SCOPES],
    bearer_methods_supported: ['header'],
    resource_name: 'ZenBill',
  }
}

/** The WWW-Authenticate challenge pointing clients at the metadata (RFC 9728 §5.1). */
export function bearerChallenge(config: HttpConfig, error?: 'invalid_token'): string {
  const metadata = `resource_metadata="${config.publicOrigin}${PROTECTED_RESOURCE_METADATA_PATH}"`
  return error ? `Bearer error="${error}", ${metadata}` : `Bearer ${metadata}`
}

/** RFC 6750 b64token. Anything else is not a token we will forward. */
const B64TOKEN = /^[A-Za-z0-9\-._~+/]+=*$/

/** Extracts the bearer token, or undefined when the header is absent or malformed. */
export function bearerToken(header: string | undefined): string | undefined {
  if (!header) return undefined
  const match = /^Bearer +(\S+)\s*$/i.exec(header)
  if (!match || !B64TOKEN.test(match[1])) return undefined
  return match[1]
}

/** Removes every occurrence of the token from text bound for a log or a client. */
export function redact(text: string, token: string | undefined): string {
  return token ? text.split(token).join('[redacted]') : text
}

const REAUTH_MESSAGE =
  'ZenBill rejected the access token: it was revoked, expired or not issued for this server. ' +
  'Re-authenticate the ZenBill MCP server (Claude Code: /mcp; OpenClaw: `openclaw mcp login zenbill`; Muse: `muse mcp login zenbill`).'

/**
 * Rewords API refusals for OAuth clients. A backend 403 "missing required
 * scope" becomes an `insufficient_scope` tool error: the user unticked that
 * scope on the consent page, so the fix is a new authorization, not a retry.
 */
function describeForOAuth(error: ZenBillApiError): string | undefined {
  if (error.status === 401) return REAUTH_MESSAGE
  if (error.status === 403 && /missing required scope/i.test(error.message)) {
    return (
      `insufficient_scope: ${error.message}. This authorization does not include that scope; ` +
      're-authorize ZenBill and grant it on the consent page if the user wants this tool.'
    )
  }
  return undefined
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers })
  res.end(JSON.stringify(body))
}

function unauthorized(res: ServerResponse, config: HttpConfig, error: 'invalid_token' | undefined, description: string) {
  sendJson(
    res,
    401,
    { error: error ?? 'unauthorized', error_description: description },
    { 'WWW-Authenticate': bearerChallenge(config, error) },
  )
}

class BodyTooLarge extends Error {}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY_BYTES) throw new BodyTooLarge()
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

function toWebHeaders(req: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue
    for (const v of Array.isArray(value) ? value : [value]) headers.append(name, v)
  }
  return headers
}

async function handleMcp(req: IncomingMessage, res: ServerResponse, config: HttpConfig, token: string) {
  if (req.method !== 'POST') {
    // Stateless: no standalone SSE stream (GET) and no session to end (DELETE).
    sendJson(
      res,
      405,
      { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null },
      { Allow: 'POST' },
    )
    return
  }

  let body: Buffer
  try {
    body = await readBody(req)
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      sendJson(res, 413, { jsonrpc: '2.0', error: { code: -32000, message: 'Request body too large.' }, id: null })
      return
    }
    throw error
  }

  // One client, one server, one transport per request: the token never
  // outlives this function and cannot reach another caller's tool calls.
  let rejectedByApi = false
  const client = new ZenBillClient(config.apiUrl, token)
  const server = createZenBillServer(client, {
    onApiError: (error) => {
      if (error.status === 401) rejectedByApi = true
      return describeForOAuth(error)
    },
  })
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })

  try {
    await server.connect(transport)
    const request = new Request(`${config.publicOrigin}${req.url ?? MCP_PATH}`, {
      method: 'POST',
      headers: toWebHeaders(req),
      body: new Uint8Array(body),
    })
    const response = await transport.handleRequest(request)

    if (rejectedByApi) {
      // The backend no longer accepts this token. Answer at the HTTP layer so
      // the client starts a new authorization instead of showing a tool error.
      unauthorized(res, config, 'invalid_token', 'The access token was rejected; re-authenticate.')
      return
    }

    const headers: Record<string, string> = {}
    response.headers.forEach((value, name) => {
      headers[name] = value
    })
    res.writeHead(response.status, headers)
    res.end(Buffer.from(await response.arrayBuffer()))
  } finally {
    await transport.close().catch(() => {})
    await server.close().catch(() => {})
  }
}

/**
 * Builds the request handler. Exported separately from listen() so tests can
 * mount it on an ephemeral port.
 */
export function createHttpHandler(config: HttpConfig) {
  const metadata = JSON.stringify(protectedResourceMetadata(config))
  const allowedOrigins = new Set(config.allowedOrigins)

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    let token: string | undefined
    try {
      const path = new URL(req.url ?? '/', 'http://local').pathname

      if (path === PROTECTED_RESOURCE_METADATA_PATH || path === `${PROTECTED_RESOURCE_METADATA_PATH}${MCP_PATH}`) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' })
          return
        }
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=3600',
          'Access-Control-Allow-Origin': '*',
        })
        res.end(req.method === 'HEAD' ? undefined : metadata)
        return
      }

      if (path !== MCP_PATH) {
        sendJson(res, 404, { error: 'not_found' })
        return
      }

      // DNS-rebinding / cross-site defence: a browser always sends Origin, so
      // reject any it sends that is not ours. Native clients send none.
      const origin = req.headers.origin
      if (origin !== undefined && !allowedOrigins.has(stripSlash(origin))) {
        sendJson(res, 403, { jsonrpc: '2.0', error: { code: -32000, message: 'Origin not allowed.' }, id: null })
        return
      }

      const header = req.headers.authorization
      token = bearerToken(header)
      if (!token) {
        if (header) unauthorized(res, config, 'invalid_token', 'Malformed Authorization header; expected "Bearer <token>".')
        else unauthorized(res, config, undefined, 'Authorization required.')
        return
      }

      await handleMcp(req, res, config, token)
    } catch (error) {
      console.error('zenbill-mcp-http: request failed:', redact(String((error as Error)?.stack ?? error), token))
      if (!res.headersSent) {
        sendJson(res, 500, { jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error.' }, id: null })
      } else {
        res.end()
      }
    }
  }
}
