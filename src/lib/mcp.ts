// MCP server for SAP Business One documentation: tool definitions and handlers.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GUIDE_SOURCES, existingIds, findScreen, getDoc, getTable, searchLocal, tocChildren, tocContext, tocResolve, type DocRow, type LocalHit, type TocEntry } from "./db.js";
import { getSapHelpDocument, searchSapHelp } from "./sapHelp.js";
import { getCommunityPostById, searchCommunityBestMatch } from "./communityBestMatch.js";
import { GUIDES, SOURCES } from "./sources.js";
import { truncateContent } from "./truncate.js";

export const SERVER_NAME = "sap-b1-docs";
export const SERVER_VERSION = "1.1.0";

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

const sourceList = [...GUIDES, ...SOURCES].map((s) => `• ${s.id}: ${s.description}`).join("\n");

const INSTRUCTIONS = `SAP Business One (SAP B1) documentation focused on the user interface: which window does what, how to open it (menu paths), what its fields, tabs and buttons mean, and the step-by-step procedures.
- To answer "where/how do I ..." questions: \`b1_navigate\` with the window or function name (e.g. "A/R Invoice", "Business Partner Master Data", "Document Settings").
- To walk the menu tree module by module: \`b1_menu\` (no path = main menu modules).
- Anything else: \`search\`, then \`fetch\` the result id. \`b1_table\` gives the database table behind a window.
Desktop client is the default; pass client "web" for the browser-based Web Client.`;

function clientSource(client?: "desktop" | "web"): string {
  return GUIDES.find((g) => g.client === (client ?? "desktop"))!.id;
}

function entry(e: TocEntry) {
  return { title: e.title, ...(e.doc_id ? { id: e.doc_id } : {}), ...(e.children ? { children: e.children } : {}) };
}

/** `menus` is stored newline separated. */
const menusOf = (doc: DocRow): string[] => doc.menus?.split("\n") ?? [];

/** Navigation of a topic: its own menu paths, or the nearest ancestor's (field-level pages describe a window opened elsewhere). */
function navigationOf(doc: DocRow, ancestors: TocEntry[]): { menus: string[]; from?: string } {
  if (doc.menus) return { menus: menusOf(doc) };
  for (const a of [...ancestors].reverse()) {
    const parent = a.doc_id ? getDoc(a.doc_id) : undefined;
    if (parent?.menus) return { menus: menusOf(parent), from: parent.title };
  }
  return { menus: [] };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });

  server.registerTool("b1_navigate", {
    title: "How to open and use a SAP Business One window",
    description: `Find a SAP Business One window or function by name and return how to reach it (menu path, e.g. "Sales – A/R → A/R Invoice"), where it sits in the menu tree, its documentation (fields, tabs, buttons, behaviour) and its sub-topics (field areas, procedures) as ids for \`fetch\`.
Use for questions like "where do I create an A/R invoice", "how do I open the Item Master Data", "what does the field X in window Y mean".`,
    inputSchema: {
      screen: z.string().min(2).describe("Window or function name in English, e.g. 'A/R Invoice', 'Business Partner Master Data', 'Journal Entry', 'General Settings', 'Approval Procedures'"),
      client: z.enum(["desktop", "web"]).optional().describe("SAP B1 client: desktop (default) or web (Web Client)"),
    },
  }, async ({ screen, client }) => {
    try {
      const doc = findScreen(screen, [clientSource(client)]);
      if (!doc) {
        const suggestions = searchLocal(screen, { sources: GUIDE_SOURCES }, 8).map(fromLocal);
        return { ...json({ error: `No window or function named "${screen}" found`, suggestions }), isError: true };
      }
      const { ancestors, children } = tocContext(doc.id);
      const nav = navigationOf(doc, ancestors);
      const { content, ...truncation } = truncateContent(doc.content);
      return json({
        id: doc.id,
        title: doc.title,
        url: doc.url,
        navigation: nav.menus,
        ...(nav.from ? { navigationOf: nav.from } : {}),
        menuTree: ancestors.map((a) => a.title).concat(doc.title).join(" > "),
        subtopics: children.map(entry),
        text: content,
        ...(truncation.wasTruncated ? { truncation } : {}),
      });
    } catch (e: any) {
      return fail(e.message);
    }
  });

  server.registerTool("b1_menu", {
    title: "Browse the SAP Business One menu",
    description: `Browse the SAP Business One user documentation tree, which follows the main menu: modules (Administration, Financials, Sales - A/R, Purchasing - A/P, Business Partners, Banking, Inventory, Production, MRP, Service, Human Resources, Reports...), then their windows and procedures.
Without a path it lists the modules. Pass a path to drill down, e.g. "Sales - A/R" or "Sales - A/R > Sales Documents". Ids can be passed to \`fetch\`; titles can be passed to \`b1_navigate\`.`,
    inputSchema: {
      path: z.string().optional().describe("Menu path, segments separated by '>' (e.g. 'Inventory > Item Master Data'). Empty = top level"),
      client: z.enum(["desktop", "web"]).optional().describe("SAP B1 client: desktop (default) or web (Web Client)"),
    },
  }, async ({ path, client }) => {
    try {
      const source = clientSource(client);
      const segments = (path ?? "").split(/>|→/).map((s) => s.trim()).filter(Boolean);
      if (!segments.length) {
        let top = tocChildren(undefined, source);
        // The Web Client guide has a single root node; its children are the modules.
        if (top.length === 1 && top[0].children) top = tocChildren(top[0].id);
        if (!top.length) return fail(`The ${client ?? "desktop"} menu tree is not in the index. Run "npm run fetch:help" and "npm run build".`);
        return json({ path: "", children: top.map(entry) });
      }
      const { node, trail, missing } = tocResolve(segments, source);
      if (missing) {
        const options = (node ? tocChildren(node.id) : tocChildren(undefined, source)).map((e) => e.title);
        return { ...json({ error: `"${missing}" not found under "${trail.join(" > ") || "top level"}"`, options }), isError: true };
      }
      const doc = node!.doc_id ? getDoc(node!.doc_id) : undefined;
      return json({
        path: trail.join(" > "),
        ...(doc ? { id: doc.id, url: doc.url, ...(doc.menus ? { navigation: menusOf(doc) } : {}) } : {}),
        children: tocChildren(node!.id).map(entry),
      });
    } catch (e: any) {
      return fail(e.message);
    }
  });

  server.registerTool("search", {
    title: "Search SAP Business One documentation",
    description: `Search SAP Business One (SAP B1) documentation, ranked with the user guides (windows, fields, menu paths, procedures) first. Returns ranked results; pass a result id to \`fetch\` for the full text. For one window use \`b1_navigate\`.

Offline sources (always searched):
${sourceList}
Online (includeOnline=true, default): SAP Help Portal, limited to the SAP Business One products (SQL/HANA editions and Web Client).

Tips: query in English; window names ("A/R Invoice", "Item Master Data") and exact names work best (table OINV, DI API object Documents, Service Layer entity BusinessPartner, enum BoObjectTypes). For one table's columns use \`b1_table\`.`,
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
      // Pages of the downloaded user guides are already in the offline results.
      const loioOf = (url = "") => url.match(/\/([0-9a-f]{32})\.html/i)?.[1]?.toLowerCase();
      let offline = new Set<string>();
      try {
        const loios = help.results.map((r) => loioOf(r.url)).filter((l): l is string => !!l);
        offline = existingIds(GUIDE_SOURCES.flatMap((g) => loios.map((l) => `${g}/${l}`)));
      } catch (e: any) {
        localError ??= e.message;
      }
      const isOffline = (url?: string) => { const l = loioOf(url); return !!l && GUIDE_SOURCES.some((g) => offline.has(`${g}/${l}`)); };
      online = help.results.filter((r) => !isOffline(r.url)).map((r) => ({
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
    description: "Return the full text of a result from `search`, `b1_navigate`, `b1_menu`, `b1_table` or `sap_community_search`, by its id. User-guide documents also return their menu path (navigation).",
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
      return json({
        id, title: doc.title, text: content, url: doc.url,
        ...(doc.menus ? { navigation: menusOf(doc) } : {}),
        ...(doc.path ? { menuTree: `${doc.path} > ${doc.title}` } : {}),
        metadata: { source: doc.source, ...(doc.version ? { version: doc.version } : {}), ...(truncation.wasTruncated ? { truncation } : {}) },
      });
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
