// End-to-end over MCP against the built index (skipped until `npm run build` has run).
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/lib/mcp.js";
import { CONFIG } from "../src/lib/config.js";

describe.skipIf(!existsSync(CONFIG.DB_PATH))("MCP server", async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer().connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await client.callTool({ name, arguments: args });
    return { isError: res.isError, body: JSON.parse((res.content as any)[0].text) };
  };

  it("lists the B1 tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["b1_table", "fetch", "sap_community_search", "search"]);
  });

  it("searches offline and fetches the result", async () => {
    const { body } = await call("search", { query: "OINV", includeOnline: false, limit: 5 });
    expect(body.results[0].title).toBe("OINV - A/R Invoice");
    const doc = await call("fetch", { id: body.results[0].id });
    expect(doc.body.text).toContain("DocEntry");
    expect(doc.body.url).toMatch(/^https:\/\/github\.com\//);
  });

  it("returns a table definition and suggestions for unknown tables", async () => {
    expect((await call("b1_table", { name: "ocrd" })).body.title).toMatch(/^OCRD - /);
    const missing = await call("b1_table", { name: "ZZZZ" });
    expect(missing.isError).toBe(true);
  });

  it("reports unknown ids", async () => {
    expect((await call("fetch", { id: "nope/nope" })).isError).toBe(true);
  });
});
