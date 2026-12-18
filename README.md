# SAP Business One Docs MCP Server

An [MCP](https://modelcontextprotocol.io) server that gives AI assistants SAP Business One (SAP B1) documentation and reference data: every database table, the DI API, the Service Layer, the Web Client UI API, the SAP Help Portal and SAP Community.

Offline data is indexed locally in SQLite FTS5, so lookups are fast and need no network. SAP Help and SAP Community are searched online.

## Tools

| Tool | What it does |
|---|---|
| `search` | Searches the offline B1 corpus and, by default, SAP Help Portal limited to the SAP Business One products. Returns ids for `fetch`. |
| `fetch` | Full text of a result from any source (offline, SAP Help, SAP Community). |
| `b1_table` | Definition of one database table (`OINV`, `RDR1`, `OCRD`...): columns, types, valid values, defaults, keys, parent tables. Releases 9.3 and 10.0. |
| `sap_community_search` | SAP Community blogs and Q&A, for error messages and practical how-tos. |

## Sources

| Source id | Content | Origin |
|---|---|---|
| `b1-dictionary` | Database tables reference, 9.3 and 10.0 (~2,700 tables per release) | [fdtaljaard/claude-skills](https://github.com/fdtaljaard/claude-skills) `skills/sapb1-assistant` (MIT), from the SAP B1 SDK REFDB |
| `b1-diapi` | DI API 10.0 objects, collections, enumerations, guide, common mistakes, review checklist | same |
| `b1-service-layer` | Service Layer guide, SQL queries, DI API comparison, `$metadata` entity types, entity sets, enums and actions (10.0 FP 2602) | same |
| `b1-objects` | Object type numbers (ObjType / `BoObjectTypes`) to tables and keys | same |
| `b1-webclient-uiapi` | Web Client UI API extension documentation (concepts, `b1.sdk.*` controls, types, guides) | [SAP/ui-api-extension-for-sap-business-one-web-client](https://github.com/SAP/ui-api-extension-for-sap-business-one-web-client) (Apache-2.0) |
| `sap-help` (online) | SAP Help Portal: `SAP_BUSINESS_ONE`, `SAP_BUSINESS_ONE_VERSION_FOR_SAP_HANA`, `SAP_BUSINESS_ONE_WEB_CLIENT` | help.sap.com |
| `sap-community` (online) | Blogs and Q&A | community.sap.com |

## Install

Requires Node.js 20 or later and git.

```bash
git clone https://github.com/joao-pedro-gms/mcp-sap-b1-docs.git
cd mcp-sap-b1-docs
npm install
npm run setup   # fetch the documentation submodules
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
npm run build && npm test
```

## Notes

- SAP Community sits behind bot protection; from some networks it answers HTTP 403, and `sap_community_search` then reports the error.
- The table, DI API and Service Layer references are community-maintained extracts of SAP's SDK help and `$metadata`; for release-critical details confirm against SAP Help for your exact version.

## Origin

Started as a fork of [marianfoo/mcp-sap-docs](https://github.com/marianfoo/mcp-sap-docs) and reduced to SAP Business One only. The SAP Help and SAP Community clients come from that project.

## License

Apache-2.0. Indexed content keeps the license of its source repository.
