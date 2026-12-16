// Streamable HTTP transport: auth challenge, protected-resource metadata,
// per-request token isolation and Origin checks. Everything runs on loopback:
// a stub ZenBill API and the MCP handler, both on ephemeral ports.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import {
  AGENT_SCOPES,
  bearerToken,
  createHttpHandler,
  loadHttpConfig,
  protectedResourceMetadata,
  redact,
} from '../.test-build/http.js'

const PUBLIC_ORIGIN = 'https://mcp.example.test'
const METADATA_URL = `${PUBLIC_ORIGIN}/.well-known/oauth-protected-resource`

/** Stub API: answers by token, records which token each path saw. */
const apiCalls = []
let api
let mcp
let mcpUrl

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
}

function envelope(res, status, data, message = 'ok') {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ code: status === 200 ? 0 : status, message, data }))
}

before(async () => {
  api = createServer((req, res) => {
    const auth = req.headers.authorization
    apiCalls.push({ path: req.url, auth })
    const token = auth?.replace(/^Bearer /, '')
    // Slow down so concurrent requests overlap inside the MCP server.
    setTimeout(() => {
      if (token === 'zboa_revoked') return envelope(res, 401, null, 'invalid token')
      if (token === 'zboa_noscope') return envelope(res, 403, null, 'missing required scope: account:read')
      if (req.url === '/api/v1/accounts') {
        return envelope(res, 200, [
          { id: `acc-of-${token}`, name: `Account of ${token}`, type: 'BANK', currency: 'TWD', balance: 1, closing_day: null, archived_at: null },
        ])
      }
      envelope(res, 404, null, 'not found')
    }, 30)
  })
  const apiPort = await listen(api)

  const config = {
    ...loadHttpConfig({
      ZENBILL_API_URL: `http://127.0.0.1:${apiPort}/api/v1`,
      MCP_PUBLIC_ORIGIN: PUBLIC_ORIGIN,
      MCP_ALLOWED_ORIGINS: 'https://claude.example.test',
    }),
  }
  mcp = createServer(createHttpHandler(config))
  mcpUrl = `http://127.0.0.1:${await listen(mcp)}`
})

after(() => {
  api.close()
  mcp.close()
})

const MCP_HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
}

function callTool(name, args, { token, headers = {} } = {}) {
  return fetch(`${mcpUrl}/mcp`, {
    method: 'POST',
    headers: { ...MCP_HEADERS, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
}

test('POST /mcp without a token is 401 with a resource_metadata challenge', async () => {
  const res = await callTool('list_accounts', {})
  assert.equal(res.status, 401)
  assert.equal(res.headers.get('www-authenticate'), `Bearer resource_metadata="${METADATA_URL}"`)
  assert.equal((await res.json()).error, 'unauthorized')
})

test('a malformed Authorization header is 401 invalid_token and is never forwarded', async () => {
  const before = apiCalls.length
  for (const header of ['Basic dXNlcjpwYXNz', 'Bearer', 'Bearer two tokens', 'Bearer bad"quote']) {
    const res = await callTool('list_accounts', {}, { headers: { Authorization: header } })
    assert.equal(res.status, 401, header)
    assert.equal(
      res.headers.get('www-authenticate'),
      `Bearer error="invalid_token", resource_metadata="${METADATA_URL}"`,
    )
  }
  assert.equal(apiCalls.length, before)
})

test('protected resource metadata follows RFC 9728', async () => {
  for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
    const res = await fetch(`${mcpUrl}${path}`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /application\/json/)
    const body = await res.json()
    assert.equal(body.resource, `${PUBLIC_ORIGIN}/mcp`)
    assert.deepEqual(body.authorization_servers, [PUBLIC_ORIGIN])
    assert.deepEqual(body.bearer_methods_supported, ['header'])
    assert.deepEqual(body.scopes_supported, [...AGENT_SCOPES])
  }
})

test('metadata advertises ZENBILL_OAUTH_ISSUER when set', () => {
  const config = loadHttpConfig({ MCP_PUBLIC_ORIGIN: 'https://mcp.example.test/', ZENBILL_OAUTH_ISSUER: 'https://auth.example.test' })
  const m = protectedResourceMetadata(config)
  assert.equal(m.resource, 'https://mcp.example.test/mcp')
  assert.deepEqual(m.authorization_servers, ['https://auth.example.test'])
})

test('config defaults bind to loopback and reject a public origin with a path', () => {
  const c = loadHttpConfig({})
  assert.equal(c.host, '127.0.0.1')
  assert.equal(c.port, 3030)
  assert.equal(c.publicOrigin, 'http://127.0.0.1:3030')
  assert.equal(c.issuer, c.publicOrigin)
  assert.throws(() => loadHttpConfig({ MCP_PUBLIC_ORIGIN: 'https://mcp.example.test/mcp' }))
})

test('concurrent requests each reach the API with their own token', async () => {
  const tokens = ['zboa_alice', 'zboa_bob', 'zboa_carol']
  const start = apiCalls.length
  const results = await Promise.all(tokens.map((token) => callTool('list_accounts', {}, { token })))

  for (const [i, res] of results.entries()) {
    assert.equal(res.status, 200)
    const body = await res.json()
    const text = body.result.content[0].text
    assert.match(text, new RegExp(`acc-of-${tokens[i]}`))
    for (const other of tokens.filter((t) => t !== tokens[i])) assert.doesNotMatch(text, new RegExp(other))
  }

  const seen = apiCalls.slice(start).map((c) => c.auth).sort()
  assert.deepEqual(seen, tokens.map((t) => `Bearer ${t}`).sort())
})

test('a token the API rejects (401) becomes an HTTP 401 invalid_token challenge', async () => {
  const res = await callTool('list_accounts', {}, { token: 'zboa_revoked' })
  assert.equal(res.status, 401)
  assert.equal(res.headers.get('www-authenticate'), `Bearer error="invalid_token", resource_metadata="${METADATA_URL}"`)
  assert.doesNotMatch(await res.text(), /zboa_revoked/)
})

test('a missing scope (API 403) is a tool error worded insufficient_scope', async () => {
  const res = await callTool('list_accounts', {}, { token: 'zboa_noscope' })
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.result.isError, true)
  assert.match(body.result.content[0].text, /^insufficient_scope: missing required scope: account:read/)
})

test('browser requests from a disallowed Origin are rejected before auth', async () => {
  const before = apiCalls.length
  const res = await callTool('list_accounts', {}, { token: 'zboa_alice', headers: { Origin: 'https://evil.example.test' } })
  assert.equal(res.status, 403)
  assert.equal(apiCalls.length, before)
})

test('allowed Origins and absent Origin pass', async () => {
  for (const origin of [PUBLIC_ORIGIN, 'https://claude.example.test']) {
    const res = await callTool('list_accounts', {}, { token: 'zboa_alice', headers: { Origin: origin } })
    assert.equal(res.status, 200, origin)
  }
})

test('initialize works statelessly and issues no session id', async () => {
  const res = await fetch(`${mcpUrl}/mcp`, {
    method: 'POST',
    headers: { ...MCP_HEADERS, Authorization: 'Bearer zboa_alice' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
    }),
  })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('mcp-session-id'), null)
  assert.equal((await res.json()).result.serverInfo.name, 'zenbill')
})

test('GET /mcp is 405 in stateless mode; unknown paths 404', async () => {
  const get = await fetch(`${mcpUrl}/mcp`, { headers: { Authorization: 'Bearer zboa_alice', Accept: 'text/event-stream' } })
  assert.equal(get.status, 405)
  assert.equal((await fetch(`${mcpUrl}/elsewhere`)).status, 404)
})

test('bearerToken and redact', () => {
  assert.equal(bearerToken('Bearer zboa_abc-123.x~y+z/0=='), 'zboa_abc-123.x~y+z/0==')
  assert.equal(bearerToken('bearer zbat_x'), 'zbat_x')
  assert.equal(bearerToken(undefined), undefined)
  assert.equal(bearerToken('Bearer a b'), undefined)
  assert.equal(redact('failed for zboa_secret at zboa_secret', 'zboa_secret'), 'failed for [redacted] at [redacted]')
})
