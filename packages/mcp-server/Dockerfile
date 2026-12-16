# Remote ZenBill MCP server (Streamable HTTP + OAuth bearer forwarding).
#
# Build from the repository root so pnpm sees the workspace and lockfile:
#   docker build -f packages/mcp-server/Dockerfile -t zenbill-mcp .
#
# The image holds no secrets: it forwards each request's bearer token to the
# ZenBill API and keeps nothing. Configure it entirely through env (see README).

FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

# Manifests first so the dependency layer is cached across source edits.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/mcp-server/package.json packages/mcp-server/
RUN pnpm install --frozen-lockfile --filter @zenbill/mcp-server

COPY packages/mcp-server/ packages/mcp-server/
RUN pnpm --filter @zenbill/mcp-server build \
 && pnpm --filter @zenbill/mcp-server deploy --prod /out


FROM node:22-alpine
ENV NODE_ENV=production \
    MCP_BIND_HOST=0.0.0.0 \
    PORT=3030
WORKDIR /app

# Only the compiled server and its production dependencies.
COPY --from=build /out/package.json ./package.json
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/dist ./dist

USER node
EXPOSE 3030
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/.well-known/oauth-protected-resource" || exit 1
CMD ["node", "dist/serve-http.js"]
