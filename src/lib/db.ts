// SQLite FTS5 store of the offline SAP Business One documents.
import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { CONFIG } from "./config.js";

export interface DocRow {
  id: string;
  source: string;
  title: string;
  key: string;
  version: string | null;
  url: string;
  content: string;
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
  version TEXT, url TEXT NOT NULL, content TEXT NOT NULL
);
CREATE INDEX docs_key ON docs(key);
CREATE VIRTUAL TABLE docs_fts USING fts5(title, key, content, content='docs', content_rowid='rowid', tokenize='porter unicode61');
`;

let db: Database.Database | null = null;

export function openDb(path = CONFIG.DB_PATH): Database.Database {
  if (db) return db;
  if (!existsSync(path)) {
    throw new Error(`Search index not found at ${path}. Run "npm run setup" and "npm run build" first.`);
  }
  db = new Database(path, { readonly: true, fileMustExist: true });
  return db;
}

export function closeDb(): void {
  db?.close();
  db = null;
}

function tokens(query: string): string[] {
  return [...new Set(query.match(/[\p{L}\p{N}_]+/gu) ?? [])].slice(0, 32);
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
      `SELECT d.id, d.source, d.title, d.version, d.url, snippet(docs_fts, 2, '', '', ' … ', 32) AS snippet
       FROM docs_fts JOIN docs d ON d.rowid = docs_fts.rowid
       WHERE docs_fts MATCH ?${filterSql(filter, params)}
       ORDER BY bm25(docs_fts, 10.0, 20.0, 1.0) LIMIT ?`
    ).all(...params, limit) as LocalHit[];
    for (const r of rows) if (!hits.has(r.id) && hits.size < limit) hits.set(r.id, r);
  }
  return [...hits.values()];
}

export function getDoc(id: string, database = openDb()): DocRow | undefined {
  return database.prepare("SELECT id, source, title, key, version, url, content FROM docs WHERE id = ?").get(id) as DocRow | undefined;
}

/** Exact table lookup in the data dictionary, e.g. ("oinv", "10.0"). */
export function getTable(name: string, version = "10.0", database = openDb()): DocRow | undefined {
  return database.prepare(
    "SELECT id, source, title, key, version, url, content FROM docs WHERE source = 'b1-dictionary' AND key = ? AND version = ?"
  ).get(name.trim(), version) as DocRow | undefined;
}

export function stats(database = openDb()): { source: string; docs: number }[] {
  return database.prepare("SELECT source, count(*) AS docs FROM docs GROUP BY source ORDER BY source").all() as { source: string; docs: number }[];
}
