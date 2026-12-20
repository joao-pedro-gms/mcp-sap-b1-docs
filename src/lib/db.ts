// SQLite FTS5 store of the offline SAP Business One documents.
import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { CONFIG } from "./config.js";
import { GUIDES } from "./sources.js";

export interface DocRow {
  id: string;
  source: string;
  title: string;
  key: string;
  version: string | null;
  url: string;
  content: string;
  /** Breadcrumb in the guide's table of contents (user guides only). */
  path: string | null;
  /** Navigation paths to open the window, newline separated (user guides only). */
  menus: string | null;
}

export interface LocalHit {
  id: string;
  source: string;
  title: string;
  version: string | null;
  url: string;
  snippet: string;
}

export interface LocalFilter {
  sources?: string[];
  /** Dictionary release ("9.3" or "10.0"); defaults to 10.0 so tables are not listed twice. */
  version?: string;
}

export const SCHEMA = `
CREATE TABLE docs (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, key TEXT NOT NULL COLLATE NOCASE,
  version TEXT, url TEXT NOT NULL, content TEXT NOT NULL, path TEXT, menus TEXT
);
CREATE INDEX docs_key ON docs(key);
CREATE VIRTUAL TABLE docs_fts USING fts5(title, key, path, content, content='docs', content_rowid='rowid', tokenize='porter unicode61');
CREATE TABLE toc (
  id INTEGER PRIMARY KEY, source TEXT NOT NULL, parent INTEGER, ord INTEGER NOT NULL,
  title TEXT NOT NULL, norm TEXT NOT NULL, doc_id TEXT
);
CREATE INDEX toc_parent ON toc(source, parent);
CREATE INDEX toc_doc ON toc(doc_id);
`;

/** User-guide sources (SAP Help online help); ranked first because this server is about the B1 screens. */
export const GUIDE_SOURCES = GUIDES.map((g) => g.id);
const GUIDE_SQL = GUIDE_SOURCES.map((id) => `'${id}'`).join(", ");

/** Lowercase, plain hyphens, single spaces: "Sales – A/R" and "sales - a/r" compare equal. */
export function normTitle(s: string): string {
  return s.toLowerCase().replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, " ").trim();
}

const DOC_COLS = "id, source, title, key, version, url, content, path, menus";

/** Bumped whenever SCHEMA changes, so a stale index file fails with an instruction instead of a SQLite error. */
export const SCHEMA_VERSION = 1;

let db: Database.Database | null = null;

export function openDb(path = CONFIG.DB_PATH): Database.Database {
  if (db) return db;
  if (!existsSync(path)) {
    throw new Error(`Search index not found at ${path}. Run "npm run setup" and "npm run build" first.`);
  }
  db = new Database(path, { readonly: true, fileMustExist: true });
  const version = db.pragma("user_version", { simple: true }) as number;
  if (version !== SCHEMA_VERSION) {
    closeDb();
    throw new Error(`Search index at ${path} has schema ${version}, expected ${SCHEMA_VERSION}. Run "npm run build" first.`);
  }
  return db;
}

export function closeDb(): void {
  db?.close();
  db = null;
}

const STOPWORDS = new Set("a an and are can do does for from how i in is it of on or the to what where which with".split(" "));

const NAV_WORDS = new Set("access find get go menu open screen window".split(" "));

export function tokens(query: string): string[] {
  const all = [...new Set(query.match(/[\p{L}\p{N}_]+/gu) ?? [])];
  const words = all.filter((t) => !STOPWORDS.has(t.toLowerCase()));
  return (words.length ? words : all).slice(0, 32);
}

function filterSql(filter: LocalFilter, params: unknown[]): string {
  let sql = "";
  if (filter.sources?.length) {
    sql += ` AND d.source IN (${filter.sources.map(() => "?").join(",")})`;
    params.push(...filter.sources);
  }
  sql += " AND (d.version IS NULL OR d.version = ?)";
  params.push(filter.version?.trim() || "10.0");
  return sql;
}

export function searchLocal(query: string, filter: LocalFilter = {}, limit = 20, database = openDb()): LocalHit[] {
  const terms = tokens(query);
  if (!terms.length) return [];
  const hits = new Map<string, LocalHit>();

  // 1. Exact name lookups (OINV, BusinessPartners, BoObjectTypes) come first. Only code-like terms
  // qualify (or a one-word query), so prose such as "Service Layer" does not pull in the Layer object.
  const names = terms.length === 1 ? terms : terms.filter((t) => /\d|[A-Z].*[A-Z]|_/.test(t));
  if (names.length) {
    const params: unknown[] = [...names];
    const rows = database.prepare(
      `SELECT d.id, d.source, d.title, d.version, d.url, substr(d.content, 1, 300) AS snippet FROM docs d
       WHERE d.key IN (${names.map(() => "?").join(",")})${filterSql(filter, params)} LIMIT ?`
    ).all(...params, limit) as LocalHit[];
    for (const r of rows) hits.set(r.id, r);
  }

  // 2. All terms (AND), then any term (OR) to fill the list.
  const quoted = terms.map((t) => `"${t}"`);
  for (const match of [quoted.join(" "), quoted.join(" OR ")]) {
    if (hits.size >= limit) break;
    const params: unknown[] = [match];
    const rows = database.prepare(
      `SELECT d.id, d.source, d.title, d.version, d.url, snippet(docs_fts, 3, '', '', ' … ', 32) AS snippet
       FROM docs_fts JOIN docs d ON d.rowid = docs_fts.rowid
       WHERE docs_fts MATCH ?${filterSql(filter, params)}
       ORDER BY bm25(docs_fts, 10.0, 20.0, 3.0, 1.0) * (CASE WHEN d.source IN (${GUIDE_SQL}) THEN 2 ELSE 1 END) LIMIT ?`
    ).all(...params, limit) as LocalHit[];
    for (const r of rows) if (!hits.has(r.id) && hits.size < limit) hits.set(r.id, r);
  }
  return [...hits.values()];
}

/** Which of these ids exist, in one query. */
export function existingIds(ids: string[], database = openDb()): Set<string> {
  if (!ids.length) return new Set();
  const rows = database.prepare(`SELECT id FROM docs WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

export function getDoc(id: string, database = openDb()): DocRow | undefined {
  return database.prepare(`SELECT ${DOC_COLS} FROM docs WHERE id = ?`).get(id) as DocRow | undefined;
}

/** Exact table lookup in the data dictionary, e.g. ("oinv", "10.0"). */
export function getTable(name: string, version = "10.0", database = openDb()): DocRow | undefined {
  return database.prepare(
    `SELECT ${DOC_COLS} FROM docs WHERE source = 'b1-dictionary' AND key = ? AND version = ?`
  ).get(name.trim(), version) as DocRow | undefined;
}

export function stats(database = openDb()): { source: string; docs: number }[] {
  return database.prepare("SELECT source, count(*) AS docs FROM docs GROUP BY source ORDER BY source").all() as { source: string; docs: number }[];
}

export interface TocEntry {
  id: number;
  title: string;
  doc_id: string | null;
  children: number;
}

const TOC_COLS = "t.id, t.title, t.doc_id, (SELECT count(*) FROM toc c WHERE c.parent = t.id) AS children";

function guideFilter(sources: string[], params: unknown[]): string {
  params.push(...sources);
  return `source IN (${sources.map(() => "?").join(",")})`;
}

/**
 * Best user-guide topic for a window or function name ("A/R Invoice", "Business Partner Master Data").
 * Exact title (or "<name> Window") first, then full-text on titles; topics with a navigation path win ties.
 */
export function findScreen(name: string, sources = GUIDE_SOURCES, database = openDb()): DocRow | undefined {
  const n = normTitle(name);
  const params: unknown[] = [n, `${n} window`];
  const exact = database.prepare(
    `SELECT ${DOC_COLS} FROM docs WHERE key IN (?, ?) AND ${guideFilter(sources, params)}
     ORDER BY menus IS NULL, key = ? DESC, length(content) DESC LIMIT 1`
  ).get(...params, n) as DocRow | undefined;
  if (exact) return exact;
  // "how to open the item master data window" → item, master, data
  const terms = tokens(n).filter((t) => !NAV_WORDS.has(t));
  if (!terms.length) return undefined;
  const p2: unknown[] = [`title : (${terms.map((t) => `"${t}"`).join(" ")})`];
  const row = database.prepare(
    `SELECT d.id, d.source, d.title, d.key, d.version, d.url, d.content, d.path, d.menus
     FROM docs_fts JOIN docs d ON d.rowid = docs_fts.rowid
     WHERE docs_fts MATCH ? AND d.${guideFilter(sources, p2)}
     ORDER BY length(d.title), bm25(docs_fts, 10.0, 0.0, 1.0, 0.2) * (CASE WHEN d.menus IS NULL THEN 1 ELSE 1.5 END) LIMIT 1`
  ).get(...p2) as DocRow | undefined;
  return row;
}

/** Ancestors (root first) and children of a document's place in its guide's table of contents. */
export function tocContext(docId: string, database = openDb()): { ancestors: TocEntry[]; children: TocEntry[] } {
  const node = database.prepare("SELECT id, parent FROM toc WHERE doc_id = ? ORDER BY id LIMIT 1").get(docId) as { id: number; parent: number | null } | undefined;
  if (!node) return { ancestors: [], children: [] };
  const ancestors: TocEntry[] = [];
  const byId = database.prepare(`SELECT ${TOC_COLS}, t.parent FROM toc t WHERE t.id = ?`);
  // A malformed parent chain must not hang the request.
  for (let p = node.parent, depth = 0; p !== null && depth < 64; depth++) {
    const row = byId.get(p) as (TocEntry & { parent: number | null }) | undefined;
    if (!row) break;
    const { parent, ...entry } = row;
    ancestors.unshift(entry);
    p = parent;
  }
  return { ancestors, children: tocChildren(node.id, undefined, database) };
}

/** Children of a table-of-contents node, or the guide's top level when parent is undefined. */
export function tocChildren(parent: number | undefined, source?: string, database = openDb()): TocEntry[] {
  return parent === undefined
    ? database.prepare(`SELECT ${TOC_COLS} FROM toc t WHERE t.parent IS NULL AND t.source = ? ORDER BY t.ord`).all(source) as TocEntry[]
    : database.prepare(`SELECT ${TOC_COLS} FROM toc t WHERE t.parent = ? ORDER BY t.ord`).all(parent) as TocEntry[];
}

/**
 * Resolves "Sales - A/R > Sales Documents" segment by segment (case and dash insensitive). A segment
 * may skip intermediate grouping levels of the table of contents; the shallowest match wins.
 */
export function tocResolve(path: string[], source: string, database = openDb()): { node?: TocEntry; trail: string[]; missing?: string } {
  const find = database.prepare(
    `WITH RECURSIVE sub(id, depth) AS (
       SELECT id, 0 FROM toc WHERE source = ? AND (CASE WHEN ? IS NULL THEN parent IS NULL ELSE parent = ? END)
       UNION ALL SELECT t.id, sub.depth + 1 FROM toc t JOIN sub ON t.parent = sub.id WHERE sub.depth < 4)
     SELECT ${TOC_COLS} FROM toc t JOIN sub ON sub.id = t.id
     WHERE t.norm IN (?, ?) OR instr(t.norm, ?) > 0
     ORDER BY t.norm NOT IN (?, ?), sub.depth, length(t.norm), t.ord LIMIT 1`
  );
  let node: TocEntry | undefined;
  const trail: string[] = [];
  for (const seg of path) {
    const n = normTitle(seg);
    // A segment with no letters or digits ("-", "/") would substring-match half the tree.
    if (!/[\p{L}\p{N}]/u.test(n)) return { node, trail, missing: seg };
    const parent = node?.id ?? null;
    const hit = find.get(source, parent, parent, n, `${n} window`, n, n, `${n} window`) as TocEntry | undefined;
    if (!hit) return { node, trail, missing: seg };
    node = hit;
    trail.push(hit.title);
  }
  return { node, trail };
}
