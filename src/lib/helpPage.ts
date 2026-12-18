// Converts a cached SAP Help topic (raw HTML body) into Markdown plus its navigation paths.
import { createDocument } from "@mixmark-io/domino";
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
    const href = a.getAttribute("href")!;
    if (!/^[a-z]+:/i.test(href) && !href.startsWith("#")) a.setAttribute("href", link(href));
  }
  return { markdown: htmlToMarkdown(root.innerHTML).replace(/\n{3,}/g, "\n\n"), menus };
}
