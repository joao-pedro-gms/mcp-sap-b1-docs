import { describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { headingKey, splitMarkdown } from "../src/lib/markdown.js";
import { SCHEMA, getTable, searchLocal } from "../src/lib/db.js";
import { resolveHelpResults } from "../src/lib/sapHelp.js";
import { interleave } from "../src/lib/mcp.js";

describe("splitMarkdown", () => {
  it("splits one document per H1 and keeps the provenance comment", () => {
    const md = "<!-- source: REFDB -->\n\n# OINV - A/R Invoice\nFields\n\n# INV1 - A/R Invoice - Rows\nMore\n```\n# not a heading\n```\n";
    const parts = splitMarkdown(md, "Marketing.md");
    expect(parts.map((p) => p.key)).toEqual(["OINV", "INV1"]);
    expect(parts[0].anchor).toBe("oinv---ar-invoice");
    expect(parts[0].content.startsWith("<!-- source: REFDB -->")).toBe(true);
    expect(parts[1].content).toContain("# not a heading");
  });

  it("uses frontmatter title for a single-topic file", () => {
    const parts = splitMarkdown('---\ntitle: "b1.sdk.Grid"\n---\n\n## What it is\nA table.', "b1sdk-grid.md");
    expect(parts).toHaveLength(1);
    expect(parts[0].title).toBe("b1.sdk.Grid");
    expect(parts[0].content).not.toContain("title:");
  });

  it("chunks a large table, repeating its header", () => {
    const rows = Array.from({ length: 130 }, (_, i) => `| ${i} | T${i} | ${"x".repeat(500)} |`);
    const parts = splitMarkdown(["# Object types", "", "| No | Table | Description |", "|---|---|---|", ...rows].join("\n"), "o.md");
    expect(parts).toHaveLength(3);
    expect(parts[1].title).toBe("Object types (60 – 119)");
    expect(parts[1].content).toContain("| No | Table | Description |");
  });

  it("derives lookup keys", () => {
    expect(headingKey("SAPB1.Document (EntityType)")).toBe("Document");
    expect(headingKey("Documents (Object)")).toBe("Documents");
    expect(headingKey("DI API or Service Layer: choosing")).toBe("");
  });
});

describe("local search", () => {
  const db = new Database(":memory:");
  db.exec(SCHEMA);
  const add = db.prepare("INSERT INTO docs (id, source, title, key, version, url, content) VALUES (?, ?, ?, ?, ?, ?, ?)");
  add.run("d/10/OINV", "b1-dictionary", "OINV - A/R Invoice", "OINV", "10.0", "u1", "DocEntry Int A/R invoice header");
  add.run("d/9/OINV", "b1-dictionary", "OINV - A/R Invoice", "OINV", "9.3", "u2", "DocEntry Int A/R invoice header");
  add.run("di/Layer", "b1-diapi", "Layer (Object)", "Layer", null, "u3", "Layer object");
  add.run("sl/guide", "b1-service-layer", "Service Layer guide", "", null, "u4", "Login creates a session; the B1SESSION cookie identifies it.");
  db.exec("INSERT INTO docs_fts(docs_fts) VALUES('rebuild')");

  it("puts the exact table first and shows only one release", () => {
    const hits = searchLocal("oinv", {}, 10, db);
    expect(hits.map((h) => h.id)).toEqual(["d/10/OINV"]);
    expect(searchLocal("OINV", { version: "9.3" }, 10, db)[0].id).toBe("d/9/OINV");
  });

  it("does not treat ordinary words as exact names", () => {
    expect(searchLocal("Service Layer login session", {}, 10, db)[0].id).toBe("sl/guide");
  });

  it("filters by source and finds tables", () => {
    expect(searchLocal("invoice", { sources: ["b1-diapi"] }, 10, db)).toEqual([]);
    expect(getTable("oinv", "10.0", db)?.url).toBe("u1");
    expect(getTable("NOPE", "10.0", db)).toBeUndefined();
  });
});

describe("SAP Help scope", () => {
  it("relaxes the version but never the SAP Business One product scope", async () => {
    const calls: [string, string][] = [];
    const out = await resolveHelpResults(async (_q, v, p) => { calls.push([v, p]); return []; }, "q", "9.3", "SAP_BUSINESS_ONE");
    expect(calls).toEqual([["9.3", "SAP_BUSINESS_ONE"], ["", "SAP_BUSINESS_ONE"]]);
    expect(out.results).toEqual([]);
  });
});

it("interleaves offline and online results", () => {
  expect(interleave([1, 2, 3], ["a"])).toEqual([1, "a", 2, 3]);
});
