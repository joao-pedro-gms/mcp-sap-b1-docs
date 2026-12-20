// End-to-end over MCP against the built index (skipped until `npm run build` has run).
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/lib/mcp.js";
import { CONFIG } from "../src/lib/config.js";
import { stats } from "../src/lib/db.js";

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
    expect(tools.map((t) => t.name).sort()).toEqual(["b1_menu", "b1_navigate", "b1_table", "fetch", "sap_community_search", "search"]);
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

  // Needs the downloaded user guide (npm run fetch:help).
  const hasGuide = existsSync(CONFIG.DB_PATH) && stats().some((s) => s.source === "b1-help");

  it.skipIf(!hasGuide)("explains how to open a window and lists its tabs", async () => {
    const { body } = await call("b1_navigate", { screen: "a/r invoice" });
    expect(body.title).toBe("A/R Invoice");
    expect(body.navigation[0]).toBe("Sales – A/R → A/R Invoice");
    expect(body.menuTree).toMatch(/^Sales - A\/R > .*A\/R Invoice$/);
    expect(body.subtopics.map((t: any) => t.title)).toContain("A/R Invoice: Logistics Tab");
  });

  it.skipIf(!hasGuide)("inherits the menu path for field-level pages", async () => {
    const { body } = await call("b1_navigate", { screen: "Item Master Data: General Tab" });
    expect(body.navigation).toContain("Inventory → Item Master Data");
    expect(body.navigationOf).toBe("Item Master Data");
  });

  it.skipIf(!hasGuide)("browses the menu tree, skipping grouping levels", async () => {
    const top = await call("b1_menu", {});
    expect(top.body.children.map((c: any) => c.title)).toEqual(expect.arrayContaining(["Administration", "Financials", "Sales - A/R", "Inventory"]));
    const docs = await call("b1_menu", { path: "sales – a/r > sales documents" });
    expect(docs.body.path).toBe("Sales - A/R > Sales Documents");
    expect(docs.body.children.map((c: any) => c.title)).toContain("Sales Order");
    const bad = await call("b1_menu", { path: "Financials > nonsense" });
    expect(bad.isError).toBe(true);
    expect(bad.body.options).toContain("Journal Entry");
    const punct = await call("b1_menu", { path: "Financials > -" });
    expect(punct.isError).toBe(true);
  });

  it.skipIf(!hasGuide)("understands a screen named in a sentence", async () => {
    const { body } = await call("b1_navigate", { screen: "how to open the item master data window" });
    expect(body.navigation).toContain("Inventory → Item Master Data");
  });

  it.skipIf(!hasGuide)("ranks the user guide first for UI questions", async () => {
    const { body } = await call("search", { query: "document numbering series", includeOnline: false, limit: 5 });
    expect(body.results[0].source).toBe("b1-help");
  });

  const hasWeb = existsSync(CONFIG.DB_PATH) && stats().some(s => s.source === "b1-webclient-help");
  it.skipIf(!hasWeb)("uses Web Client apps and launch tiles instead of configuration paths", async () => {
    const web = await call("b1_menu", { client: "web" });
    expect(web.body.children.map((c: any) => c.title)).toContain("Sales");
    const navigate = async (screen: string) => (await call("b1_navigate", { client: "web", screen })).body;
    expect((await navigate("Sales Order")).navigation).toEqual(["Home Page → Sales Orders", "Home Page → Create Sales Order"]);
    expect((await navigate("Creating Sales Orders")).navigation).toEqual(["Home Page → Create Sales Order"]);
    expect((await navigate("Nonexistent Sales Widget")).error).toBeDefined();
  });
});
