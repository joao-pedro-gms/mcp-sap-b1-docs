// Splits a Markdown file into searchable documents.
// Reference files hold many entries (one table, class or type per H1), so each H1 becomes its own
// document; a large single-topic file with a big table is cut into row chunks; anything else stays whole.

export interface DocPart {
  title: string;
  /** Exact lookup name: table code, class or type name (empty for prose). */
  key: string;
  /** GitHub heading anchor, empty when the part is the whole file. */
  anchor: string;
  content: string;
}

const TABLE_CHUNK_ROWS = 60;
const LARGE_FILE = 60_000;

export function githubAnchor(heading: string): string {
  return heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
}

/** "OINV - A/R Invoice" → "OINV"; "SAPB1.Document (EntityType)" → "Document"; "BoObjectTypes" → itself. */
export function headingKey(heading: string): string {
  const first = heading.split(/ - | \(|:/)[0].trim().replace(/^SAPB1\./, "");
  return /^[\w.@]+$/.test(first) ? first : "";
}

function stripFrontmatter(text: string): { body: string; title?: string } {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!m) return { body: text };
  const title = m[1].match(/^title:\s*["']?(.+?)["']?\s*$/m)?.[1];
  return { body: text.slice(m[0].length), title };
}

/** Start line of every H1 outside fenced code blocks. */
function h1Lines(lines: string[]): number[] {
  const out: number[] = [];
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    else if (!fence && /^# \S/.test(line)) out.push(i);
  });
  return out;
}

export function splitMarkdown(text: string, fileName: string): DocPart[] {
  const { body, title: fmTitle } = stripFrontmatter(text);
  const lines = body.split(/\r?\n/);
  const h1 = h1Lines(lines);
  const fallbackTitle = fmTitle
    || lines.find((l) => /^#{1,2} \S/.test(l))?.replace(/^#+ /, "").trim()
    || fileName.replace(/\.md$/i, "");

  if (h1.length > 1) {
    // Provenance comment(s) before the first H1 are kept on every part.
    const preamble = lines.slice(0, h1[0]).filter((l) => l.startsWith("<!--")).join("\n");
    return h1.map((start, i) => {
      const heading = lines[start].slice(2).trim();
      const section = lines.slice(start, h1[i + 1] ?? lines.length).join("\n").trim();
      return {
        title: heading,
        key: headingKey(heading),
        anchor: githubAnchor(heading),
        content: preamble ? `${preamble}\n\n${section}` : section,
      };
    });
  }

  if (body.length > LARGE_FILE) {
    const sep = lines.findIndex((l, i) => i > 0 && /^\|\s*:?-{3,}/.test(l) && lines[i - 1].startsWith("|"));
    if (sep > 0) {
      const head = lines.slice(0, sep - 1).filter((l) => l.startsWith("<!--") || /^# /.test(l));
      const tableHead = lines.slice(sep - 1, sep + 1);
      const rows = lines.slice(sep + 1).filter((l) => l.startsWith("|"));
      const parts: DocPart[] = [];
      for (let i = 0; i < rows.length; i += TABLE_CHUNK_ROWS) {
        const chunk = rows.slice(i, i + TABLE_CHUNK_ROWS);
        const firstCell = (row: string) => row.split("|")[1]?.trim() ?? "";
        parts.push({
          title: `${fallbackTitle} (${firstCell(chunk[0])} – ${firstCell(chunk[chunk.length - 1])})`,
          key: "",
          anchor: "",
          content: [...head, "", ...tableHead, ...chunk].join("\n"),
        });
      }
      return parts;
    }
  }

  return [{ title: fallbackTitle, key: h1.length === 1 ? headingKey(fallbackTitle) : "", anchor: "", content: body.trim() }];
}
