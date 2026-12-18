// MCP over Streamable HTTP (stateless: one server per request, suited to a read-only docs service).
import express, { type Request, type Response } from "express";
import cors from "cors";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer, SERVER_NAME, SERVER_VERSION } from "./lib/mcp.js";
import { openDb, stats } from "./lib/db.js";

const PORT = Number(process.env.PORT || process.env.MCP_PORT || 3122);
const HOST = process.env.MCP_HOST || "127.0.0.1";

openDb(); // fail fast when the index was not built

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(cors({ origin: "*", exposedHeaders: ["Mcp-Session-Id"] }));

app.post("/mcp", async (req: Request, res: Response) => {
  const server = createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("MCP request failed:", error);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  }
});

// Stateless server: no SSE stream or session to resume or delete.
app.all("/mcp", (_req: Request, res: Response) => {
  res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed. Use POST." }, id: null });
});

app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "healthy", service: SERVER_NAME, version: SERVER_VERSION, index: stats() });
});

app.listen(PORT, HOST, (error?: Error) => {
  if (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
  console.log(`SAP Business One docs MCP server on http://${HOST}:${PORT}/mcp`);
});
