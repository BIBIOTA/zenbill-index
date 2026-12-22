#!/usr/bin/env node
/**
 * ZenBill MCP server over stdio, for one local agent with one static
 * `zbat_` token (ZENBILL_AGENT_TOKEN). The remote, OAuth-authenticated server
 * is http.ts; both register the same tools from tools.ts.
 */

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { ZenBillClient } from './client.js'
import { createZenBillServer } from './tools.js'

const DEFAULT_API_URL = 'http://localhost:8080/api/v1'

function readConfig(): { baseUrl: string; token: string } {
  const token = process.env.ZENBILL_AGENT_TOKEN
  if (!token) {
    console.error(
      'ZENBILL_AGENT_TOKEN is not set. Issue one with:\n' +
        '  docker exec -it zenbill_api /app/agent_token issue --user <uuid> --name claude-code --scopes shared_ledger:read,shared_expense:write\n' +
        '  (personal expenses & reward progress: add transaction:write,account:read,merchant:write,reward:read,reward:mark)\n' +
        '  (reward plans, 權益組, 切換紀錄, 通路群組: add reward:read,reward:write)\n' +
        '  (credit card reconcile and statements, elevated: add transaction:read,transaction:reconcile,statement:read,statement:write)\n' +
        '  (stock trades, elevated: add account:read,stock:write; deleting a trade: stock:delete)',
    )
    process.exit(1)
  }

  const baseUrl = (process.env.ZENBILL_API_URL ?? DEFAULT_API_URL).replace(/\/$/, '')
  return { baseUrl, token }
}

async function main() {
  const { baseUrl, token } = readConfig()
  const server = createZenBillServer(new ZenBillClient(baseUrl, token))
  await server.connect(new StdioServerTransport())
}

main().catch((error: unknown) => {
  console.error('zenbill-mcp failed to start:', error)
  process.exit(1)
})
