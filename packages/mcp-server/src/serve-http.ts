#!/usr/bin/env node
/** Entry point for the remote (Streamable HTTP + OAuth) ZenBill MCP server. See http.ts. */

import { createServer } from 'node:http'
import { createHttpHandler, loadHttpConfig, MCP_PATH } from './http.js'

function main() {
  const config = loadHttpConfig()
  const server = createServer(createHttpHandler(config))
  server.listen(config.port, config.host, () => {
    console.error(
      `zenbill-mcp-http listening on ${config.host}:${config.port}; ` +
        `resource ${config.publicOrigin}${MCP_PATH}, API ${config.apiUrl}, issuer ${config.issuer}`,
    )
  })

  const shutdown = () => server.close(() => process.exit(0))
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}

try {
  main()
} catch (error) {
  console.error('zenbill-mcp-http failed to start:', (error as Error).message)
  process.exit(1)
}
