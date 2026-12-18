// Builds dist/data/docs.sqlite from the SAP Business One sources under sources/.
import Database from "better-sqlite3";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { CONFIG } from "../src/lib/config.js";
import { SCHEMA, normTitle } from "../src/lib/db.js";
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
    const { toc } = JSON.parse(readFileSync(join(dir, "toc.json"), "utf8")) as TocFile;
    const link = (href: string) => { const [file, anchor] = href.split("#"); return helpUrl(g, file) + (anchor ? `#${anchor}` : ""); };
    const seen = new Set<string>();
    let count = 0;
    const walk = (nodes: TocNode[], parent: number | null, trail: string[]) => {
      nodes.forEach((n, ord) => {
        const id = ++tocId;
        const file = n.u?.split("#")[0];
        const docId = file && existsSync(join(dir, "pages", file)) ? `${g.id}/${file.replace(/\.html?$/, "")}` : null;
        insertToc.run(id, g.id, parent, ord, n.t, normTitle(n.t), docId);
        if (docId && !seen.has(docId)) {
          seen.add(docId);
          const page = parseHelpPage(readFileSync(join(dir, "pages", file!), "utf8"), link);
          if (page.markdown) {
            insert.run(docId, g.id, n.t, normTitle(n.t), null, helpUrl(g, file!), page.markdown, trail.join(" > ") || null, screenPaths(page, g.client, n.t).join("\n") || null);
            count++;
          }
        }
        walk(n.c ?? [], id, [...trail, n.t]);
      });
    };
    walk(toc, null, []);
    console.log(`✓ ${g.id}: ${count} documents, ${tocId} menu/toc nodes so far`);
  }
})();

db.exec("INSERT INTO docs_fts(docs_fts) VALUES('rebuild'); INSERT INTO docs_fts(docs_fts) VALUES('optimize');");
const total = (db.prepare("SELECT count(*) AS n FROM docs").get() as { n: number }).n;
db.close();
console.log(`Wrote ${total} documents to ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB)`);
if (missing || total === 0) process.exit(1);
