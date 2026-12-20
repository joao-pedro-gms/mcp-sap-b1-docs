# SAP Business One Docs MCP Server

An [MCP](https://modelcontextprotocol.io) server that lets AI assistants guide people through the **SAP Business One (SAP B1) user interface**. It tells the assistant which window does what, how to open it (menu paths such as `Sales – A/R → A/R Invoice`), what the fields, tabs and buttons mean, and the step-by-step procedures. It also carries the technical reference behind the screens: database tables, DI API, Service Layer and the Web Client UI API.

The official SAP Help user guides (desktop client 10.0 and Web Client) are downloaded once and indexed locally in SQLite FTS5, together with their table of contents, which follows the B1 main menu. Lookups are fast and work offline. SAP Help Portal and SAP Community can also be searched online.

- [What it can do](#what-it-can-do)
- [Use cases](#use-cases)
- [Tools reference](#tools-reference)
- [Sources](#sources)
- [Implementation guide](#implementation-guide)
- [Configuration](#configuration)
- [Keeping the documentation up to date](#keeping-the-documentation-up-to-date)
- [How it works](#how-it-works)
- [Troubleshooting](#troubleshooting)
- [Limitations](#limitations)
- [Development](#development)

## What it can do

| Capability | How |
|---|---|
| **Find how to open a screen**: menu path for any window or function of the desktop client, or the home-page app for the Web Client | `b1_navigate` |
| **Explain a screen**: fields, tabs, buttons, behaviour and its sub-topics (field areas, procedures) | `b1_navigate`, `fetch` |
| **Explain a single field or tab**: field-level pages inherit the menu path of their window | `b1_navigate {"screen": "Item Master Data: General Tab"}` |
| **Browse the main menu** module by module (Administration, Financials, Sales - A/R, Purchasing - A/P, Business Partners, Banking, Inventory, Production, MRP, Service, Human Resources, Reports…) | `b1_menu` |
| **Answer free-form questions** ("how do I define numbering series?"), with the user guides ranked first | `search` → `fetch` |
| **Show the table behind a screen**: columns, types, valid values, defaults, keys, releases 9.3 and 10.0 | `b1_table` |
| **Developer reference**: DI API objects and enums, Service Layer entities and actions, object type numbers, Web Client UI API extensions | `search` with `sources` |
| **Latest official prose** from SAP Help Portal, limited to the three SAP Business One products | `search` (`includeOnline`, on by default) |
| **Field experience**: SAP Community blogs and Q&A for error messages and workarounds | `sap_community_search` |
| **Desktop and Web Client**: every navigation tool takes `client: "desktop"` (default) or `"web"` | `b1_navigate`, `b1_menu` |

The server also sends the client **instructions** that tell the model when to use each tool, so in most cases the assistant needs no prompting.

## Use cases

**End users and key users.** "Where do I create an A/R invoice?", "How do I change the payment terms of a customer?", "What does *Allow Changes to Existing Posting* mean?". The assistant answers with the menu path, the window's fields and the official procedure.

**Consultants and trainers.** Write training material or step-by-step guides that use the real menu paths and window names. Walk a module with `b1_menu` to build a course outline. Explain setup screens (General Settings, Document Settings, Approval Procedures) before a go-live.

**Support desks.** Turn a user's description ("the screen where I set document series") into the right window, and look up system messages and SAP Community threads for error texts.

**Developers and integrators.** Move from a screen to the data behind it: `b1_navigate "A/R Invoice"` gives the window, `b1_table OINV` and `b1_table INV1` give the tables, and `search "Documents"` with `sources: ["b1-diapi"]` or `["b1-service-layer"]` gives the API objects. Web Client extension developers get the UI API documentation (`b1-webclient-uiapi`).

**Web Client rollouts.** Compare how a task is done in the desktop client and in the Web Client by running the same `b1_navigate` with `client: "web"`.

### Example prompts

- "In SAP Business One, how do I open the Business Partner Master Data and where is the credit limit?"
- "List the windows under Sales - A/R > Sales Documents."
- "In the Web Client, how do I create a sales order?"
- "Which table stores A/R invoice lines, and which columns hold the warehouse and the price?"
- "How do I set up an approval procedure for purchase orders? Give me the menu path and the steps."

## Tools reference

All tools return JSON text. Ids returned by any tool can be passed to `fetch`.

### `b1_navigate`

Finds a window or function by name and returns how to reach it, where it sits in the menu tree, its documentation and its sub-topics.

| Parameter | Type | Description |
|---|---|---|
| `screen` | string, required | Window or function name in English, e.g. `A/R Invoice`, `Business Partner Master Data`, `Journal Entry`, `General Settings`. Sentences work too ("how to open the item master data window"). |
| `client` | `"desktop"` \| `"web"` | Default `desktop`. |

Returns `id`, `title`, `url`, `navigation` (menu paths), `navigationOf` (the window a field-level page belongs to), `menuTree` (breadcrumb in the guide), `subtopics` (ids for `fetch`) and `text`. When nothing matches, it returns an error with `suggestions`.

```json
// b1_navigate {"screen": "A/R Invoice"}
{
  "id": "b1-help/44fd93e793202463e10000000a1553f7",
  "title": "A/R Invoice",
  "navigation": ["Sales – A/R → A/R Invoice"],
  "menuTree": "Sales - A/R > Sales Process in SAP Business One > Sales Documents > A/R Invoice",
  "subtopics": [
    { "title": "A/R Invoice: General Area", "id": "b1-help/44fd8a11a7100484e10000000a155369" },
    { "title": "A/R Invoice: Logistics Tab", "id": "b1-help/44fd94a993202463e10000000a1553f7" },
    { "title": "A/R Invoice: Accounting Tab", "id": "b1-help/44fd945893202463e10000000a1553f7" }
  ],
  "text": "# A/R Invoice\n\nThe invoice is a legally binding document. ..."
}

// b1_navigate {"client": "web", "screen": "Sales Order"}
{
  "title": "Sales Orders",
  "navigation": ["Home Page → Sales Orders", "Home Page → Create Sales Order"],
  "menuTree": "SAP Business One, Web Client > Sales > Sales Orders"
}
```

### `b1_menu`

Browses the documentation tree, which follows the main menu.

| Parameter | Type | Description |
|---|---|---|
| `path` | string | Segments separated by `>` (or `→`), e.g. `Sales - A/R > Sales Documents`. Empty lists the modules. Case and dash style don't matter, and grouping levels of the guide can be skipped (`Inventory > Item Master Data`). |
| `client` | `"desktop"` \| `"web"` | Default `desktop`. |

Returns `path`, the node's `id`, `url` and `navigation` when it is a window, and `children` (`title`, `id`, number of `children`). An unknown segment returns an error with the valid `options` at that level.

```json
// b1_menu {"path": "Inventory > item master data"}
{
  "path": "Inventory > Item Master Data",
  "id": "b1-help/452365ca9e152b31e10000000a1553f7",
  "navigation": ["Inventory → Item Master Data"],
  "children": [
    { "title": "Managing Item Master Data", "id": "b1-help/452366619e152b31e10000000a1553f7" },
    { "title": "Item Master Data: General Tab", "id": "b1-help/45221d4c73c80108e10000000a114a6b" }
  ]
}
```

### `search`

Searches the offline index (user guides ranked first, then reference data) and, by default, SAP Help Portal. Pages already in the offline guides are not repeated from SAP Help.

| Parameter | Type | Description |
|---|---|---|
| `query` | string, required | English terms or a question. Exact names (`OINV`, `BoObjectTypes`, `BusinessPartner`) are matched first. |
| `sources` | string[] | Restrict the offline part to source ids (see [Sources](#sources)). |
| `version` | `"9.3"` \| `"10.0"` | Data dictionary release for table results. Default `10.0`. |
| `includeOnline` | boolean | Also search SAP Help Portal. Default `true`. |
| `limit` | 1–50 | Default 20. |

### `fetch`

| Parameter | Type | Description |
|---|---|---|
| `id` | string, required | An id from any other tool: offline (`b1-help/…`, `b1-dictionary/…`), SAP Help (`sap-help-…`) or SAP Community (`community-…`). |

Returns `title`, `text` (Markdown), `url` and, for user-guide pages, `navigation` and `menuTree`. Long documents are truncated to `MAX_CONTENT_LENGTH` and marked with `truncation`.

### `b1_table`

| Parameter | Type | Description |
|---|---|---|
| `name` | string, required | Table code: `OINV`, `INV1`, `OCRD`, `OITM`, `OJDT`… |
| `version` | `"9.3"` \| `"10.0"` | Default `10.0`. |

Returns the table's columns, types, lengths, descriptions, valid values, defaults, keys and parent tables. An unknown name returns an error with `suggestions`. User-defined tables (`@…`) are not covered.

### `sap_community_search`

| Parameter | Type | Description |
|---|---|---|
| `query` | string, required | Include "Business One" or "B1", e.g. `Business One Service Layer 401 session timeout`. |
| `limit` | 1–30 | Default 10. |

## Sources

| Source id | Content | Origin |
|---|---|---|
| `b1-help` | SAP Business One 10.0 online help (desktop client): ~7,400 topics covering every module and window, fields, menu paths, procedures, system messages and localization notes | [help.sap.com](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727), downloaded by `npm run fetch:help`, not redistributed |
| `b1-webclient-help` | User Guide for SAP Business One, Web Client (10.0 SP 2611), ~700 topics | [help.sap.com](https://help.sap.com/docs/SAP_BUSINESS_ONE_WEB_CLIENT/2554bf7e9aa347729b0547a737e123ac), same |
| `b1-dictionary` | Database tables reference, 9.3 and 10.0 (~2,700 tables per release) | [fdtaljaard/claude-skills](https://github.com/fdtaljaard/claude-skills) `skills/sapb1-assistant` (MIT), from the SAP B1 SDK REFDB |
| `b1-diapi` | DI API 10.0 objects, collections, enumerations, guide, common mistakes, review checklist | same |
| `b1-service-layer` | Service Layer guide, SQL queries, DI API comparison, `$metadata` entity types, entity sets, enums and actions (10.0 FP 2602) | same |
| `b1-objects` | Object type numbers (ObjType / `BoObjectTypes`) mapped to tables and keys | same |
| `b1-webclient-uiapi` | Web Client UI API extension documentation (concepts, `b1.sdk.*` controls, types, guides) | [SAP/ui-api-extension-for-sap-business-one-web-client](https://github.com/SAP/ui-api-extension-for-sap-business-one-web-client) (Apache-2.0) |
| `sap-help` (online) | SAP Help Portal, products `SAP_BUSINESS_ONE`, `SAP_BUSINESS_ONE_VERSION_FOR_SAP_HANA`, `SAP_BUSINESS_ONE_WEB_CLIENT` | help.sap.com |
| `sap-community` (online) | Blogs and Q&A | community.sap.com |

A full build indexes about 17,900 documents (~76 MB).

## Implementation guide

### 1. Requirements

- Node.js 20 or later (CI uses 22), npm and git.
- About 300 MB of disk for dependencies, sources, downloaded guides and the index.
- Internet access to github.com and help.sap.com for the first setup. After that the server runs offline; only `includeOnline` searches and `sap_community_search` need the network.
- A C/C++ toolchain only if npm has no prebuilt `better-sqlite3` binary for your platform.

### 2. Install and build

```bash
git clone https://github.com/joao-pedro-gms/mcp-sap-b1-docs.git
cd mcp-sap-b1-docs
npm ci
npm run setup   # documentation submodules + SAP Help user guides into cache/ (~8,200 pages)
npm run build   # compile and build dist/data/docs.sqlite
npm test        # 24 tests, including the navigation tools against the real index
```

The first `npm run setup` takes about 20–30 minutes because SAP Help limits request bursts. It can be interrupted and re-run: pages already downloaded are kept, and missing ones are retried. If your npm blocks install scripts, approve them once with `npm install-scripts approve better-sqlite3 esbuild` and run `npm ci` again.

Check the result:

```bash
npm run start:http &
curl -s http://127.0.0.1:3122/health
# {"status":"healthy","service":"sap-b1-docs","version":"1.1.0","index":[{"source":"b1-help","docs":7465}, ...]}
```

### 3. Connect an MCP client (stdio, recommended for one person)

Use the absolute path of `dist/src/server.js`.

**Claude Code**

```bash
claude mcp add sap-b1-docs -- node /path/to/mcp-sap-b1-docs/dist/src/server.js
```

**Claude Desktop, Cursor** and other clients with an `mcpServers` file (`claude_desktop_config.json`, `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "sap-b1-docs": {
      "command": "node",
      "args": ["/path/to/mcp-sap-b1-docs/dist/src/server.js"]
    }
  }
}
```

**VS Code** (`.vscode/mcp.json`):

```json
{
  "servers": {
    "sap-b1-docs": { "type": "stdio", "command": "node", "args": ["/path/to/mcp-sap-b1-docs/dist/src/server.js"] }
  }
}
```

**OpenCode** (`opencode.json`):

```json
{
  "mcp": {
    "sap-b1-docs": { "type": "local", "command": ["node", "/path/to/mcp-sap-b1-docs/dist/src/server.js"] }
  }
}
```

To try the tools by hand, run `npm run inspect` (MCP Inspector).

### 4. Run as a shared HTTP service (for a team)

```bash
MCP_HOST=0.0.0.0 PORT=3122 npm run start:http   # endpoint http://<host>:3122/mcp, health at /health
```

The transport is stateless Streamable HTTP: `POST /mcp` only, one server per request, so it scales horizontally behind a load balancer. Clients connect by URL, for example `claude mcp add --transport http sap-b1-docs http://<host>:3122/mcp`. The server has no authentication: bind it to `127.0.0.1` or put it behind a reverse proxy that handles TLS and access control.

### 5. Docker

The image copies the guides you downloaded, so prepare them on the host first:

```bash
npm ci && npm run setup
docker build -t mcp-sap-b1-docs .
docker run -p 3122:3122 mcp-sap-b1-docs   # http://localhost:3122/mcp
```

The image runs the HTTP server on `0.0.0.0:3122` and has a health check on `/health`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` / `MCP_PORT` | `3122` | HTTP port |
| `MCP_HOST` | `127.0.0.1` | HTTP bind address |
| `DB_PATH` | `dist/data/docs.sqlite` | Search index location (build and server) |
| `HELP_CACHE` | `cache/sap-help` | Where `fetch:help` stores the user guides and `build` reads them |
| `MAX_CONTENT_LENGTH` | `75000` | Character budget for fetched documents |
| `SAP_HELP_PRODUCTS` | the three B1 products | SAP Help product scope for online search |
| `SAP_HELP_TIMEOUT_MS`, `SAP_COMMUNITY_TIMEOUT_MS` | `10000` | Online request timeouts |

## Keeping the documentation up to date

```bash
git pull
git submodule update --remote --depth 1   # reference data
npm run fetch:help                        # re-downloads a guide only when SAP published a new build of it
npm run build && npm test
```

Restart the MCP server afterwards. If the index was built by an older version, the server refuses to start and asks you to run `npm run build`.

## How it works

```
sources/ (git submodules)  ──┐
                             ├─► scripts/build-index.ts ─► dist/data/docs.sqlite ─► src/lib/mcp.ts (6 tools)
cache/sap-help/ (fetch:help) ┘        docs + docs_fts (FTS5) + toc                    ├─ stdio  (src/server.ts)
                                                                                     └─ HTTP   (src/streamable-http-server.ts)
help.sap.com, community.sap.com ◄──── online search and fetch ─────────────────────────┘
```

1. `scripts/fetch-help.ts` downloads each guide's table of contents and topic pages through the SAP Help Portal API. Downloads are incremental and atomic, and a guide is refreshed only when its build number changes.
2. `scripts/build-index.ts` converts the pages to Markdown (`src/lib/helpPage.ts`) and extracts the navigation paths. For the desktop client these are the menu cascades in the text ("choose Sales – A/R → A/R Invoice"). For the Web Client they are the app tiles of the home page. The table of contents is stored as the menu tree. The Markdown reference files from the submodules are split into one document per table, object or entity (`src/lib/markdown.ts`).
3. `src/lib/db.ts` serves the lookups. Screen lookup tries the exact title, then the title words without stopwords. Menu paths are resolved segment by segment. Search tries exact code names first, then BM25 full text, and ranks the user guides higher.
4. `src/lib/mcp.ts` defines the tools; `src/lib/sapHelp.ts` and `src/lib/communityBestMatch.ts` handle the online sources.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Search index not found` or `has schema …, expected …` at start | Run `npm run build` (after `npm run setup`). |
| `b1_menu` says the menu tree is not in the index | The guides were not downloaded. Run `npm run fetch:help` and then `npm run build`. |
| `fetch:help` prints `HTTP 403` or `topic(s) missing` | SAP Help is throttling. Wait a few minutes and run it again; it resumes. |
| `sap_community_search` returns HTTP 403 | SAP Community's bot protection blocks your network. The other tools are unaffected. |
| `b1_navigate` returns "not found" | Use the English window name as it appears in the client, or look at the `suggestions` and use `b1_menu` to browse. |
| `better-sqlite3` fails to install | Install a C/C++ toolchain (python3, make, g++) or use Node 22 LTS, which has prebuilt binaries. |

## Limitations

- The guides are in English, so window names and queries must be in English. The assistant can still answer in any language.
- `navigation` is extracted from the documentation. A page can also mention related settings, and your authorizations, add-ons or localization can change what you see. The `text` field has the full context.
- About 170 of the ~700 Web Client topics name an app tile. The others return the menu tree and text without a navigation path.
- The desktop guide is 10.0 (SQL and HANA). The table dictionary covers 9.3 and 10.0, and the DI API and Service Layer references are 10.0.
- The table, DI API and Service Layer references are community-maintained extracts of SAP's SDK help and `$metadata`. For release-critical details, confirm against SAP Help for your exact version.
- The SAP Help guides are SAP content. They are downloaded to `cache/` (git-ignored) for local use and never committed or redistributed by this repository.

## Development

```bash
npm run build:tsc   # compile only
npm test            # tsc + vitest; navigation tests run when the guides are in the index
```

- Add a Markdown source: add a git submodule under `sources/` and an entry to `SOURCES` in `src/lib/sources.ts`.
- Add a SAP Help guide: add an entry to `GUIDES` in the same file, with the product, the deliverable loio from its help.sap.com URL, the version and the client.
- See [AGENTS.md](AGENTS.md) for the file map and conventions. Only add content that is about SAP Business One and whose license allows it.

CI (`.github/workflows/ci.yml`) downloads the guides (cached between runs), builds the index and runs the tests on every pull request.

## Origin

Started as a fork of [marianfoo/mcp-sap-docs](https://github.com/marianfoo/mcp-sap-docs) and reduced to SAP Business One only. The SAP Help and SAP Community clients come from that project.

## License

Apache-2.0. Indexed content keeps the license of its source repository.
