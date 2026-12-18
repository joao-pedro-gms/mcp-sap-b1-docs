#!/usr/bin/env node
// Keep this first: stdout is reserved for MCP messages.
import "./lib/stdioConsole.js";

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./lib/mcp.js";
import { closeDb, openDb } from "./lib/db.js";

async function main() {
  openDb(); // fail fast when the index was not built
  const server = createServer();
  await server.connect(new StdioServerTransport());

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await server.close();
    closeDb();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  process.stdin.once("end", shutdown);
  console.error("SAP Business One docs MCP server ready (stdio)");
}

main().catch((e) => {
  console.error("Fatal:", e instanceof Error ? e.message : e);
  process.exit(1);
});
