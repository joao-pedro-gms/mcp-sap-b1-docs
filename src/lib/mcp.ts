// MCP server for SAP Business One documentation: tool definitions and handlers.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getDoc, getTable, searchLocal, type LocalHit } from "./db.js";
import { getSapHelpDocument, searchSapHelp } from "./sapHelp.js";
import { getCommunityPostById, searchCommunityBestMatch } from "./communityBestMatch.js";
import { SOURCES } from "./sources.js";
import { truncateContent } from "./truncate.js";

export const SERVER_NAME = "sap-b1-docs";
export const SERVER_VERSION = "1.0.0";

const COMMUNITY_PREFIX = "community-";

interface Result {
  id: string;
  title: string;
  url: string;
  snippet?: string;
  source: string;
  version?: string;
}

function json(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload) }] };
}

function fail(message: string) {
  return { ...json({ error: message }), isError: true };
}

function fromLocal(h: LocalHit): Result {
  return { id: h.id, title: h.title, url: h.url, snippet: h.snippet, source: h.source, ...(h.version ? { version: h.version } : {}) };
}

/** Alternates two ranked lists so both offline data and official prose show up near the top. */
export function interleave<T>(a: T[], b: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) out.push(a[i]);
    if (i < b.length) out.push(b[i]);
  }
  return out;
}

const sourceList = SOURCES.map((s) => `• ${s.id}: ${s.description}`).join("\n");

export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  server.registerTool("search", {
    title: "Search SAP Business One documentation",
    description: `Search SAP Business One (SAP B1) documentation and reference data. Returns ranked results; pass a result id to \`fetch\` for the full text.

Offline sources (always searched):
${sourceList}
Online (includeOnline=true, default): SAP Help Portal, limited to the SAP Business One products (SQL/HANA editions and Web Client).

Tips: query in English; exact names work best (table OINV, DI API object Documents, Service Layer entity BusinessPartner, enum BoObjectTypes). For one table's columns use \`b1_table\`.`,
    inputSchema: {
      query: z.string().min(1).describe("Search terms in English, e.g. 'A/R invoice table', 'Service Layer login session', 'OITM ItemCode'"),
      sources: z.array(z.string()).optional()
        .describe("Restrict the offline search to these source ids"),
      version: z.enum(["9.3", "10.0"]).optional().describe("Data dictionary release for table results. Default 10.0"),
      includeOnline: z.boolean().optional().describe("Also search SAP Help Portal (SAP Business One products). Default true"),
      limit: z.number().int().min(1).max(50).optional().describe("Maximum results. Default 20"),
    },
  }, async ({ query, sources, version, includeOnline = true, limit = 20 }) => {
    let local: Result[] = [];
    let localError: string | undefined;
    try {
      local = searchLocal(query, { sources, version }, limit).map(fromLocal);
    } catch (e: any) {
      localError = e.message;
    }
    let online: Result[] = [];
    let onlineError: string | undefined;
    if (includeOnline) {
      const help = await searchSapHelp(query);
      onlineError = help.error;
      online = help.results.map((r) => ({
        id: r.id, title: r.title, url: r.url ?? "", snippet: r.snippet, source: "sap-help",
        ...(r.metadata?.versionId ? { version: r.metadata.versionId } : {}),
      }));
    }
    const results = interleave(local, online).slice(0, limit);
    if (!results.length && localError) return fail(localError);
    return json({ results, ...(localError ? { localError } : {}), ...(onlineError && !online.length ? { onlineNote: onlineError } : {}) });
  });

  server.registerTool("fetch", {
    title: "Fetch a document",
    description: "Return the full text of a result from `search`, `b1_table` or `sap_community_search`, by its id.",
    inputSchema: {
      id: z.string().min(1).describe("Exact id from a search result, e.g. 'b1-dictionary/10.0/dict/Marketing-Documents-1/OINV'"),
    },
  }, async ({ id }) => {
    try {
      if (id.startsWith("sap-help-")) {
        const doc = await getSapHelpDocument(id);
        return json({ id, title: doc.citation.title ?? id, text: doc.text, url: doc.citation.url ?? "", metadata: { source: "sap-help", ...doc.citation, ...(doc.truncation ? { truncation: doc.truncation } : {}) } });
      }
      if (id.startsWith(COMMUNITY_PREFIX)) {
        const post = await getCommunityPostById(id.slice(COMMUNITY_PREFIX.length));
        if (!post) return fail(`SAP Community post ${id} not found or not reachable`);
        return json({ id, title: post.content.match(/^# (.+)$/m)?.[1] ?? id, text: post.content, url: post.url, metadata: { source: "sap-community", ...(post.truncation ? { truncation: post.truncation } : {}) } });
      }
      const doc = getDoc(id);
      if (!doc) return fail(`Document "${id}" not found. Use an id returned by search.`);
      const { content, ...truncation } = truncateContent(doc.content);
      return json({ id, title: doc.title, text: content, url: doc.url, metadata: { source: doc.source, ...(doc.version ? { version: doc.version } : {}), ...(truncation.wasTruncated ? { truncation } : {}) } });
    } catch (e: any) {
      return fail(e.message);
    }
  });

  server.registerTool("b1_table", {
    title: "SAP Business One table definition",
    description: "Columns of one SAP Business One database table: name, type, length, description, valid values, defaults, keys and parent tables. Use the table code, e.g. OINV, INV1, OCRD, OITM, OJDT. User-defined tables (@...) are not covered.",
    inputSchema: {
      name: z.string().min(2).max(20).describe("Table code, e.g. OINV, RDR1, OCRD"),
      version: z.enum(["9.3", "10.0"]).optional().describe("Release. Default 10.0"),
    },
  }, async ({ name, version = "10.0" }) => {
    try {
      const doc = getTable(name, version);
      if (doc) return json({ id: doc.id, title: doc.title, text: doc.content, url: doc.url, metadata: { source: doc.source, version } });
      const suggestions = searchLocal(name, { sources: ["b1-dictionary"], version }, 5).map(fromLocal);
      return { ...json({ error: `Table ${name} not found in the ${version} dictionary`, suggestions }), isError: true };
    } catch (e: any) {
      return fail(e.message);
    }
  });

  server.registerTool("sap_community_search", {
    title: "Search SAP Community",
    description: "Search SAP Community blogs and Q&A for practical SAP Business One experience: error messages, workarounds, how-tos. Include 'Business One' or 'B1' in the query. Pass a result id to `fetch` for the full post.",
    inputSchema: {
      query: z.string().min(1).describe("Search terms, e.g. 'Business One Service Layer 401 session timeout'"),
      limit: z.number().int().min(1).max(30).optional().describe("Maximum results. Default 10"),
    },
  }, async ({ query, limit = 10 }) => {
    try {
      const hits = await searchCommunityBestMatch(query, { limit, minKudos: 0 });
      return json({
        results: hits.map((h) => ({
          id: `${COMMUNITY_PREFIX}${h.postId}`, title: h.title, url: h.url, snippet: h.snippet, source: "sap-community",
          ...(h.published ? { published: h.published } : {}), ...(h.likes !== undefined ? { likes: h.likes } : {}),
        })),
      });
    } catch (e: any) {
      return fail(`SAP Community search failed: ${e.message}`);
    }
  });

  return server;
}
