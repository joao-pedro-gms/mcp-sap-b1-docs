// Downloads the SAP Business One user guides (GUIDES) from help.sap.com into cache/sap-help/<id>/:
// toc.json (the guide's table of contents) and pages/<file> (raw HTML body of each topic).
// Incremental: pages already on disk are kept unless the guide's build number changed.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GUIDES, HELP_CACHE, type GuideDef } from "../src/lib/sources.js";

const BASE = "https://help.sap.com/http.svc";
const CONCURRENCY = 4;
const HEADERS = { Accept: "application/json", "User-Agent": "mcp-sap-b1-docs/help-sync", Referer: "https://help.sap.com" };

export interface TocNode { t: string; u?: string; c?: TocNode[] }
export interface TocFile { guide: string; deliverableId: number; buildNo: number; title: string; toc: TocNode[] }

async function getJson(path: string, params: Record<string, string | number>): Promise<any> {
  const url = `${BASE}/${path}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) {
        // 4xx (except rate limiting) and "status not OK" are answers, not glitches: retrying only delays the run.
        const permanent = res.status >= 400 && res.status < 500 && res.status !== 429;
        throw Object.assign(new Error(`HTTP ${res.status}`), { permanent });
      }
      const body = await res.json();
      if (body.status !== "OK" || !body.data) throw Object.assign(new Error(body.message ?? "status not OK"), { permanent: true });
      return body.data;
    } catch (e: any) {
      if (e.permanent || attempt >= 6) throw new Error(`${path} ${JSON.stringify(params)}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

// A half-written file would be taken for a complete one by the next run (and by the index build).
function writeAtomic(path: string, data: string): void {
  writeFileSync(`${path}.tmp`, data);
  renameSync(`${path}.tmp`, path);
}

function files(nodes: TocNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.u) {
      const file = n.u.split("#")[0];
      if (!/^[a-z0-9_-]+\.html$/i.test(file)) throw new Error(`Invalid guide filename: ${file}`);
      out.push(file);
    }
    files(n.c ?? [], out);
  }
  return out;
}

async function syncGuide(g: GuideDef): Promise<void> {
  const dir = join(HELP_CACHE, g.id);
  const meta = await getJson("deliverableMetadata", {
    product_url: g.product, deliverable_url: g.deliverable, version: g.version,
    loadlandingpageontopicnotfound: "true", language: "en-US", deliverableInfo: 1,
  });
  const deliverableId: number | undefined = meta.deliverable?.id;
  const buildNo: number | undefined = meta.deliverable?.buildNo;
  if (!deliverableId || !buildNo) throw new Error(`No deliverable id/build for ${g.id}`);
  const info = await getJson("pagecontent", { deliverableInfo: 1, deliverable_id: deliverableId, buildNo, loadlandingpageontopicnotfound: "true" });
  if (!Array.isArray(info.deliverable?.fullToc)) throw new Error(`No table of contents for ${g.id}`);
  const toc: TocFile = { guide: g.id, deliverableId, buildNo, title: info.deliverable.title, toc: info.deliverable.fullToc };

  const topics = files(toc.toc);
  if (!topics.length) throw new Error(`No topics for ${g.id}`);
  const tocPath = join(dir, "toc.json");
  const old: TocFile | null = existsSync(tocPath) ? JSON.parse(readFileSync(tocPath, "utf8")) : null;
  if (old && old.buildNo !== buildNo) rmSync(join(dir, "pages"), { recursive: true, force: true });
  mkdirSync(join(dir, "pages"), { recursive: true });

  const todo = [...new Set(topics)].filter((f) => !existsSync(join(dir, "pages", f)));
  let done = 0;
  let failed = 0;
  const worker = async () => {
    for (let f = todo.shift(); f; f = todo.shift()) {
      try {
        const page = await getJson("pagecontent", { deliverableInfo: 0, deliverable_id: deliverableId, buildNo, file_path: f });
        if (!page.body) throw new Error(`Empty topic: ${f}`);
        writeAtomic(join(dir, "pages", f), page.body);
      } catch (e: any) {
        failed++;
        console.warn(`  ! ${e.message}`);
      }
      if (++done % 500 === 0) console.log(`  ${g.id}: ${done} pages fetched`);
    }
  };
  const total = todo.length;
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  writeAtomic(tocPath, JSON.stringify(toc));
  console.log(`✓ ${g.id}: "${toc.title}" build ${buildNo}, ${topics.length} topics (${total - failed} new, ${failed} failed)`);
  // Missing pages are picked up by the next run; only a guide that could not be synced at all fails the command.
  if (failed) console.warn(`  ${g.id}: ${failed} topic(s) missing, run again to retry`);
}

let synced = 0;
for (const g of GUIDES) {
  try {
    await syncGuide(g);
    synced++;
  } catch (e: any) {
    console.error(`✗ ${g.id}: ${e.message}`);
  }
}
if (!synced) process.exit(1);
