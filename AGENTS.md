# AGENTS.md

Guide for agents and contributors working on this repository.

## What it is

An MCP server limited to SAP Business One documentation and data.

- `sources/` — git submodules with the offline docs (`npm run setup`).
- `src/lib/sources.ts` — the offline sources: id, submodule, indexed folders, GitHub URL base. Single place to add or change a source.
- `src/lib/markdown.ts` — splits Markdown into documents: one per H1 for reference files (tables, DI API objects, Service Layer types), row chunks for large single tables, otherwise one per file.
- `scripts/build-index.ts` — builds `dist/data/docs.sqlite` (table `docs` + FTS5 `docs_fts`). Skips flat lookup lists (`members.md`, `table-index.md`, `INDEX.md` > 50 KB).
- `src/lib/db.ts` — search (exact name match first, then BM25 AND, then OR), `getDoc`, `getTable`. Dictionary results default to release 10.0.
- `src/lib/sapHelp.ts` — SAP Help Portal search/fetch, always scoped to `CONFIG.SAP_HELP_PRODUCTS` (B1 products only).
- `src/lib/communityBestMatch.ts`, `communityMarkdown.ts` — SAP Community (LiQL API).
- `src/lib/mcp.ts` — the four tools: `search`, `fetch`, `b1_table`, `sap_community_search`.
- `src/server.ts` (stdio) and `src/streamable-http-server.ts` (stateless HTTP).

## Commands

```bash
npm run setup    # submodules
npm run build    # tsc + index
npm test         # tsc + vitest (test/server.test.ts needs the built index)
```

## Adding a source

1. `git submodule add -f -b <branch> --depth 1 <url> sources/<folder>`
2. Add an entry to `SOURCES` in `src/lib/sources.ts` (folders to index and the GitHub `blob/<branch>/` URL base).
3. `npm run build`, check the per-source document counts, try a few searches, `npm test`.
4. Update the source table in `README.md`.

Only add content that is about SAP Business One and whose license allows redistribution of derived indexes.
