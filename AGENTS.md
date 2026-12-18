# AGENTS.md

Guide for agents and contributors working on this repository.

## What it is

An MCP server limited to SAP Business One, focused on the user interface: windows, fields, menu paths and procedures (from the official user guides), with the technical reference (tables, DI API, Service Layer) behind them.

- `sources/` — git submodules with the offline docs (`npm run setup`).
- `src/lib/sources.ts` — the offline sources: `SOURCES` (git submodules: id, indexed folders, GitHub URL base) and `GUIDES` (SAP Help user guides: product, deliverable loio, version). Single place to add or change a source.
- `scripts/fetch-help.ts` — downloads each guide's table of contents and topic pages into `cache/sap-help/<id>/` (git-ignored, incremental, refetches when the guide's build number changes).
- `src/lib/helpPage.ts` — topic HTML → Markdown; extracts navigation paths from `<span class="menucascade">`.
- `src/lib/markdown.ts` — splits Markdown into documents: one per H1 for reference files (tables, DI API objects, Service Layer types), row chunks for large single tables, otherwise one per file.
- `scripts/build-index.ts` — builds `dist/data/docs.sqlite` (table `docs` with `path`/`menus` for guide topics, FTS5 `docs_fts`, and `toc`: the guides' menu tree). Skips flat lookup lists (`members.md`, `table-index.md`, `INDEX.md` > 50 KB).
- `src/lib/db.ts` — search (exact name match first, then BM25 AND, then OR; English stopwords dropped; guide topics ranked x2), `findScreen`, `tocContext`/`tocChildren`/`tocResolve` (menu tree), `getDoc`, `getTable`. Dictionary results default to release 10.0.
- `src/lib/sapHelp.ts` — SAP Help Portal search/fetch, always scoped to `CONFIG.SAP_HELP_PRODUCTS` (B1 products only).
- `src/lib/communityBestMatch.ts`, `communityMarkdown.ts` — SAP Community (LiQL API).
- `src/lib/mcp.ts` — server instructions and the six tools: `b1_navigate`, `b1_menu`, `search`, `fetch`, `b1_table`, `sap_community_search`.
- `src/server.ts` (stdio) and `src/streamable-http-server.ts` (stateless HTTP).

## Commands

```bash
npm run setup    # submodules + npm run fetch:help (SAP Help user guides)
npm run build    # tsc + index
npm test         # tsc + vitest (test/server.test.ts needs the built index; guide tests need the fetched guides)
```

## Adding a source

1. `git submodule add -f -b <branch> --depth 1 <url> sources/<folder>`
2. Add an entry to `SOURCES` in `src/lib/sources.ts` (folders to index and the GitHub `blob/<branch>/` URL base).
3. `npm run build`, check the per-source document counts, try a few searches, `npm test`.
4. Update the source table in `README.md`.

A SAP Help user guide: add a `GUIDES` entry (product and deliverable loio from its help.sap.com URL, version), then `npm run fetch:help && npm run build`.

Only add content that is about SAP Business One and whose license allows redistribution of derived indexes.
