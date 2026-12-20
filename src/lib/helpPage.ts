// Converts a cached SAP Help topic (raw HTML body) into Markdown plus its navigation paths.
import { createDocument } from "@mixmark-io/domino";
import { normTitle } from "./db.js";
import { htmlToMarkdown } from "./htmlToMarkdown.js";

export interface HelpPage {
  markdown: string;
  /** Navigation paths found on the page, e.g. "Sales – A/R → A/R Invoice". */
  menus: string[];
}

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** `link(file)` maps a relative topic file such as "44fd...html#anchor" to an absolute URL. */
export function parseHelpPage(html: string, link: (file: string) => string): HelpPage {
  const doc = createDocument(html);
  const root = (doc.querySelector("#d4h5-main-content") ?? doc.body) as HTMLElement;
  const menus: string[] = [];

  // <span class="menucascade"><span class="uicontrol">Sales – A/R</span> <img> <span class="uicontrol">A/R Invoice</span></span>
  for (const cascade of Array.from(root.querySelectorAll(".menucascade"))) {
    const steps = Array.from(cascade.querySelectorAll(".uicontrol")).map((s) => clean(s.textContent)).filter(Boolean);
    const path = steps.join(" → ");
    if (steps.length > 1 && !menus.includes(path)) menus.push(path);
    cascade.textContent = path || clean(cascade.textContent);
  }
  for (const el of Array.from(root.querySelectorAll("img, script, style, nav, .related-links-title"))) el.remove();
  for (const a of Array.from(root.querySelectorAll("a[href]"))) {
    const href = a.getAttribute("href")!.trim();
    // Keep in-page and web links, resolve topic files; drop other schemes (javascript:, data:) and protocol-relative links.
    if (href.startsWith("#") || /^https?:\/\//i.test(href)) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) a.removeAttribute("href");
    else a.setAttribute("href", href.startsWith("/") ? `https://help.sap.com${href}` : link(href));
  }
  return { markdown: htmlToMarkdown(root.innerHTML).replace(/\n{3,}/g, "\n\n"), menus };
}

/** Tile names come from converted Markdown: drop link/emphasis syntax and quotes. */
function plain(name: string): string {
  return name.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").replace(/^["'\u201c\u201d\u2018\u2019]+|["'\u201c\u201d\u2018\u2019]+$/g, "").trim();
}

/** Web Client guides describe launch tiles in prose. Menu cascades often refer to desktop prerequisites. */
export function screenPaths(page: HelpPage, client: "desktop" | "web", title: string): string[] {
  if (client === "web") {
    const apps = page.markdown.split(/^## Apps$/m)[1]?.split(/^## /m)[0] ?? "";
    const names = Array.from(apps.matchAll(/^- +(.+)$/gm), m => plain(m[1]));
    for (const m of page.markdown.matchAll(/click the ([^.,\n]{1,70}) tile\b/gi)) names.push(plain(m[1]));
    return [...new Set(names)].map(name => `Home Page → ${name}`);
  }
  const target = normTitle(title.replace(/ Window$/, ""));
  const direct = page.menus.filter(path => normTitle(path.split(" → ").at(-1) ?? "") === target);
  return direct.length ? direct : page.menus;
}
