# Build: npm ci && npm run setup && docker build -t mcp-sap-b1-docs .
# setup fetches the submodules and the SAP Help user guides into cache/, which the image copies.
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY sources ./sources
COPY cache ./cache
RUN npx tsc && node dist/scripts/build-index.js && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production MCP_HOST=0.0.0.0 PORT=3122
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
EXPOSE 3122
HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:3122/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/src/streamable-http-server.js"]
