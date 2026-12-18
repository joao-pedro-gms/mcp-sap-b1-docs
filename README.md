# SAP Business One Docs MCP Server

An [MCP](https://modelcontextprotocol.io) server that helps AI assistants guide people through the SAP Business One (SAP B1) user interface: which window does what, how to open it (menu paths such as `Sales – A/R → A/R Invoice`), what its fields, tabs and buttons mean, and the step-by-step procedures. It also carries the technical reference behind the screens: database tables, DI API, Service Layer and the Web Client UI API.

The official user guides from the SAP Help Portal (desktop client 10.0 and Web Client) are downloaded once and indexed locally in SQLite FTS5 together with their table of contents, which follows the B1 main menu. Lookups are fast and work offline; SAP Help and SAP Community can also be searched online.

## Tools

| Tool | What it does |
|---|---|
| `b1_navigate` | Finds a window or function by name (`A/R Invoice`, `Business Partner Master Data`, `Document Numbering`) and returns how to open it, where it sits in the menu, its documentation (fields, tabs, buttons) and its sub-topics (field areas, procedures). Field-level pages inherit the menu path of their window. `client: "web"` for the Web Client. |
| `b1_menu` | Browses the menu tree: no path lists the modules (Administration, Financials, Sales - A/R, Purchasing - A/P, Business Partners, Banking, Inventory, Production, MRP, Service, HR, Reports...); `Sales - A/R > Sales Documents` drills down. Grouping levels of the guide can be skipped. |
| `search` | Searches everything offline (user guides ranked first) and, by default, SAP Help Portal limited to the SAP Business One products. Returns ids for `fetch`. |
| `fetch` | Full text of a result from any source; user-guide pages also return their menu path. |
| `b1_table` | Definition of one database table behind a window (`OINV`, `RDR1`, `OCRD`...): columns, types, valid values, keys. Releases 9.3 and 10.0. |
| `sap_community_search` | SAP Community blogs and Q&A, for error messages and practical how-tos. |

Example `b1_navigate {"screen": "Item Master Data: General Tab"}`:

```json
{
  "title": "Item Master Data: General Tab",
  "navigation": ["Inventory → Item Master Data"],
  "navigationOf": "Item Master Data",
  "menuTree": "Inventory > Item Master Data > Item Master Data: General Tab",
  "subtopics": [],
  "text": "# Item Master Data: General Tab ..."
}
```

Use English screen names. For example, `b1_navigate {"client":"web","screen":"Sales Order"}` lists the **Sales Orders** and **Create Sales Order** apps on the home page. `menuTree` is the guide breadcrumb. `navigation` shows paths found in the documentation, which can include related settings. Confirm the steps in `text` for your permissions and release.

## Sources

| Source id | Content | Origin |
|---|---|---|
| `b1-help` | SAP Business One 10.0 online help (desktop client): ~7,400 topics, every module and window, fields, menu paths, procedures, system messages, localization notes | [help.sap.com](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727) — downloaded by `npm run fetch:help`, not redistributed |
| `b1-webclient-help` | User Guide for SAP Business One, Web Client (10.0 SP 2611) | [help.sap.com](https://help.sap.com/docs/SAP_BUSINESS_ONE_WEB_CLIENT/2554bf7e9aa347729b0547a737e123ac) — same |
| `b1-dictionary` | Database tables reference, 9.3 and 10.0 (~2,700 tables per release) | [fdtaljaard/claude-skills](https://github.com/fdtaljaard/claude-skills) `skills/sapb1-assistant` (MIT), from the SAP B1 SDK REFDB |
| `b1-diapi` | DI API 10.0 objects, collections, enumerations, guide, common mistakes, review checklist | same |
| `b1-service-layer` | Service Layer guide, SQL queries, DI API comparison, `$metadata` entity types, entity sets, enums and actions (10.0 FP 2602) | same |
| `b1-objects` | Object type numbers (ObjType / `BoObjectTypes`) to tables and keys | same |
| `b1-webclient-uiapi` | Web Client UI API extension documentation (concepts, `b1.sdk.*` controls, types, guides) | [SAP/ui-api-extension-for-sap-business-one-web-client](https://github.com/SAP/ui-api-extension-for-sap-business-one-web-client) (Apache-2.0) |
| `sap-help` (online) | SAP Help Portal: `SAP_BUSINESS_ONE`, `SAP_BUSINESS_ONE_VERSION_FOR_SAP_HANA`, `SAP_BUSINESS_ONE_WEB_CLIENT` (pages already downloaded are not repeated) | help.sap.com |
| `sap-community` (online) | Blogs and Q&A | community.sap.com |

## Install

Requires Node.js 20 or later and git.

```bash
git clone https://github.com/joao-pedro-gms/mcp-sap-b1-docs.git
cd mcp-sap-b1-docs
npm install
npm run setup   # documentation submodules + SAP Help user guides into cache/ (~8,200 pages, 20-30 min the first time; incremental afterwards)
npm run build   # compile and build dist/data/docs.sqlite
npm test
```

### Connect a client (stdio)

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

Claude Code: `claude mcp add sap-b1-docs -- node /path/to/mcp-sap-b1-docs/dist/src/server.js`

### Run over HTTP

```bash
npm run start:http          # http://127.0.0.1:3122/mcp, health at /health
docker build -t mcp-sap-b1-docs . && docker run -p 3122:3122 mcp-sap-b1-docs
```

The HTTP transport is stateless Streamable HTTP (POST `/mcp`).

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` / `MCP_PORT` | `3122` | HTTP port |
| `MCP_HOST` | `127.0.0.1` | HTTP bind address |
| `DB_PATH` | `dist/data/docs.sqlite` | Search index location |
| `MAX_CONTENT_LENGTH` | `75000` | Character budget for fetched documents |
| `SAP_HELP_PRODUCTS` | the three B1 products | SAP Help product scope |
| `SAP_HELP_TIMEOUT_MS`, `SAP_COMMUNITY_TIMEOUT_MS` | `10000` | Online request timeouts |

## Update the documentation

```bash
git submodule update --remote --depth 1
npm run fetch:help   # re-downloads a guide only when SAP published a new build of it
npm run build && npm test
```

## Notes

- The user guides are SAP content: they are downloaded to `cache/` (git-ignored) for local use and never committed. Without them the server still works, but `b1_navigate` and `b1_menu` have nothing to browse and `search` falls back to SAP Help online.
- SAP Help throttles bursts (HTTP 403); `fetch:help` uses 4 parallel requests with back-off and can be re-run to resume.
- SAP Community sits behind bot protection; from some networks it answers HTTP 403, and `sap_community_search` then reports the error.
- The table, DI API and Service Layer references are community-maintained extracts of SAP's SDK help and `$metadata`; for release-critical details confirm against SAP Help for your exact version.

## Origin

Started as a fork of [marianfoo/mcp-sap-docs](https://github.com/marianfoo/mcp-sap-docs) and reduced to SAP Business One only. The SAP Help and SAP Community clients come from that project.

## License

Apache-2.0. Indexed content keeps the license of its source repository.
