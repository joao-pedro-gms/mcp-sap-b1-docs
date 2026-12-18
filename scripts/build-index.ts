// Builds dist/data/docs.sqlite from the SAP Business One sources under sources/.
import Database from "better-sqlite3";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { CONFIG } from "../src/lib/config.js";
import { SCHEMA, SCHEMA_VERSION, normTitle } from "../src/lib/db.js";
import { parseHelpPage, screenPaths } from "../src/lib/helpPage.js";
import { splitMarkdown } from "../src/lib/markdown.js";
import { GUIDES, HELP_CACHE, SOURCES, helpUrl } from "../src/lib/sources.js";
import type { TocFile, TocNode } from "./fetch-help.js";

// Flat lookup lists that only repeat what the per-entry documents already hold.
function skipFile(path: string): boolean {
  const name = basename(path);
  if (name === "members.md" || name === "table-index.md") return true;
  return name === "INDEX.md" && statSync(path).size > 50_000;
}

function markdownFiles(dir: string): string[] {
  return (readdirSync(dir, { recursive: true }) as string[])
    .filter((f) => f.toLowerCase().endsWith(".md"))
    .map((f) => join(dir, f))
    .sort();
}

const out = CONFIG.DB_PATH;
mkdirSync(dirname(out), { recursive: true });
rmSync(out, { force: true });
const db = new Database(out);
db.exec(SCHEMA);
const insert = db.prepare("INSERT INTO docs (id, source, title, key, version, url, content, path, menus) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
const insertToc = db.prepare("INSERT INTO toc (id, source, parent, ord, title, norm, doc_id) VALUES (?, ?, ?, ?, ?, ?, ?)");

let missing = 0;
db.transaction(() => {
  for (const src of SOURCES) {
    const root = join("sources", src.submodule);
    let count = 0;
    for (const inc of src.include) {
      const dir = join(root, inc);
      if (!existsSync(dir)) {
        console.error(`✗ ${src.id}: ${dir} not found (run npm run setup)`);
        missing++;
        continue;
      }
      for (const file of markdownFiles(dir)) {
        if (skipFile(file)) continue;
        const rel = relative(root, file).split("\\").join("/");
        const version = rel.match(/\/(9\.3|10\.0)\//)?.[1] ?? null;
        const baseId = `${src.id}/${relative(dir, file).split("\\").join("/").replace(/\.md$/i, "")}`;
        const parts = splitMarkdown(readFileSync(file, "utf8"), basename(file));
        const used = new Set<string>();
        parts.forEach((p, i) => {
          if (!p.content.trim()) return;
          let id = parts.length === 1 ? baseId : `${baseId}/${p.key || p.anchor || `part-${i + 1}`}`;
          if (used.has(id)) id = `${id}-${i + 1}`;
          used.add(id);
          const url = `${src.urlBase}${rel}${p.anchor ? `#${p.anchor}` : ""}`;
          insert.run(id, src.id, p.title, p.key, version, url, p.content, null, null);
          count++;
        });
      }
    }
    console.log(`✓ ${src.id}: ${count} documents`);
  }

  // SAP Help user guides: one document per topic, plus the table of contents (the menu tree).
  let tocId = 0;
  for (const g of GUIDES) {
    const dir = join(HELP_CACHE, g.id);
    if (!existsSync(join(dir, "toc.json"))) {
      // Not fatal: the server still answers from SAP Help online, only without the offline menu tree.
      console.warn(`! ${g.id}: ${dir}/toc.json not found, skipped (run npm run fetch:help)`);
      continue;
    }
    let toc: TocNode[];
    try {
      const parsed = JSON.parse(readFileSync(join(dir, "toc.json"), "utf8")) as Partial<TocFile>;
      if (!Array.isArray(parsed.toc)) throw new Error("no toc array");
      toc = parsed.toc;
    } catch (e: any) {
      console.warn(`! ${g.id}: ${dir}/toc.json unreadable (${e.message}), skipped`);
      continue;
    }
    const link = (href: string) => { const [file, anchor] = href.split("#"); return helpUrl(g, file) + (anchor ? `#${anchor}` : ""); };
    // A topic can be listed under several nodes; the document is stored once, the first node's title and breadcrumb win.
    const stored = new Map<string, boolean>();
    let count = 0;
    const walk = (nodes: TocNode[], parent: number | null, trail: string[]) => {
      nodes.forEach((n, ord) => {
        const id = ++tocId;
        const title = typeof n.t === "string" ? n.t : "";
        // toc.json is remote data: a file name outside the page cache must never reach the file system.
        let file = typeof n.u === "string" ? n.u.split("#")[0] : undefined;
        if (file && !/^[a-z0-9_-]+\.html$/i.test(file)) file = undefined;
        const pagePath = file ? join(dir, "pages", file) : "";
        const docId = file && existsSync(pagePath) ? `${g.id}/${file.replace(/\.html?$/, "")}` : null;
        if (docId && !stored.has(docId)) {
          const page = parseHelpPage(readFileSync(pagePath, "utf8"), link);
          stored.set(docId, !!page.markdown);
          if (page.markdown) {
            insert.run(docId, g.id, title, normTitle(title), null, helpUrl(g, file!), page.markdown, trail.join(" > ") || null, screenPaths(page, g.client, title).join("\n") || null);
            count++;
          }
        }
        // Only point at documents that exist, so every id handed out by b1_menu can be fetched.
        insertToc.run(id, g.id, parent, ord, title, normTitle(title), docId && stored.get(docId) ? docId : null);
        walk(Array.isArray(n.c) ? n.c : [], id, [...trail, title]);
      });
    };
    walk(toc, null, []);
    console.log(`✓ ${g.id}: ${count} documents, ${tocId} menu/toc nodes so far`);
  }
})();

db.exec("INSERT INTO docs_fts(docs_fts) VALUES('rebuild'); INSERT INTO docs_fts(docs_fts) VALUES('optimize');");
db.pragma(`user_version = ${SCHEMA_VERSION}`);
const total = (db.prepare("SELECT count(*) AS n FROM docs").get() as { n: number }).n;
db.close();
console.log(`Wrote ${total} documents to ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB)`);
if (missing || total === 0) process.exit(1);
