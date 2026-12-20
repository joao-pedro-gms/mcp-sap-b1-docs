// Offline SAP Business One documentation sources (git submodules under sources/).
// Shared by the index build and the server so ids and URLs always agree.

export interface SourceDef {
  /** Short id used in document ids and the `sources` filter. */
  id: string;
  name: string;
  description: string;
  /** Submodule folder under sources/. */
  submodule: string;
  /** Folders (relative to the submodule) whose Markdown files are indexed. */
  include: string[];
  /** Web URL of a file in the upstream repository. */
  urlBase: string;
}

export const SOURCES: SourceDef[] = [
  {
    id: "b1-dictionary",
    name: "SAP Business One database tables",
    description: "Data dictionary of every SAP Business One table (9.3 and 10.0): columns, types, valid values, keys and links to parent tables.",
    submodule: "sapb1-assistant",
    include: ["skills/sapb1-assistant/references/dictionary"],
    urlBase: "https://github.com/fdtaljaard/claude-skills/blob/main/",
  },
  {
    id: "b1-diapi",
    name: "SAP Business One DI API",
    description: "DI API 10.0 reference (objects, collections, properties, methods, enumerations) plus a programming guide, common mistakes and a review checklist.",
    submodule: "sapb1-assistant",
    include: ["skills/sapb1-assistant/references/diapi"],
    urlBase: "https://github.com/fdtaljaard/claude-skills/blob/main/",
  },
  {
    id: "b1-service-layer",
    name: "SAP Business One Service Layer",
    description: "Service Layer (OData, 10.0 FP 2602) guide, SQL queries, DI API comparison, entity types, entity sets, enumerations and actions/functions from $metadata.",
    submodule: "sapb1-assistant",
    include: ["skills/sapb1-assistant/references/servicelayer"],
    urlBase: "https://github.com/fdtaljaard/claude-skills/blob/main/",
  },
  {
    id: "b1-objects",
    name: "SAP Business One object types",
    description: "Object type numbers (ObjType / BoObjectTypes) mapped to tables, descriptions and primary keys.",
    submodule: "sapb1-assistant",
    include: ["skills/sapb1-assistant/references/objects"],
    urlBase: "https://github.com/fdtaljaard/claude-skills/blob/main/",
  },
  {
    id: "b1-webclient-uiapi",
    name: "SAP Business One Web Client UI API",
    description: "Official SAP documentation for Web Client UI API extensions: concepts, controls (b1.sdk.*), types, service API and app-building guides.",
    submodule: "b1-webclient-uiapi",
    include: ["references/document", "skills", "docs"],
    urlBase: "https://github.com/SAP/ui-api-extension-for-sap-business-one-web-client/blob/main/",
  },
];

/**
 * SAP Help Portal user guides downloaded by `npm run fetch:help` into cache/sap-help/<id>/.
 * Their table of contents mirrors the SAP Business One menus, and the pages carry the
 * navigation paths ("Sales – A/R → A/R Invoice") and the field descriptions of each window.
 */
export interface GuideDef {
  id: string;
  description: string;
  /** Client the guide describes. */
  client: "desktop" | "web";
  product: string;
  /** Deliverable loio from the help.sap.com URL: /docs/<product>/<deliverable>/<topic>.html */
  deliverable: string;
  version: string;
}

export const GUIDES: GuideDef[] = [
  {
    id: "b1-help",
    description: "Official user documentation of the SAP Business One desktop client: every module and window (fields, buttons, tabs), how to open it (menu paths), step-by-step procedures, setup, reports, system messages and localization notes.",
    client: "desktop",
    product: "SAP_BUSINESS_ONE",
    deliverable: "68a2e87fb29941b5bf959a184d9c6727",
    version: "10.0",
  },
  {
    id: "b1-webclient-help",
    description: "Official user guide of the SAP Business One Web Client (browser UI): navigation, home page, list and object views, documents, analytics and settings.",
    client: "web",
    product: "SAP_BUSINESS_ONE_WEB_CLIENT",
    deliverable: "2554bf7e9aa347729b0547a737e123ac",
    version: "10.0_SP_2611",
  },
];

/** Table of contents as served by SAP Help (t = title, u = topic file, c = children), saved as toc.json. */
export interface TocNode { t: string; u?: string; c?: TocNode[] }
export interface TocFile { guide: string; deliverableId: number; buildNo: number; title: string; toc: TocNode[] }

export const HELP_CACHE = process.env.HELP_CACHE || "cache/sap-help";

export function helpUrl(g: GuideDef, file: string): string {
  return `https://help.sap.com/docs/${g.product}/${g.deliverable}/${file}?locale=en-US&version=${g.version}`;
}

export function getSource(id: string): SourceDef | undefined {
  return SOURCES.find((s) => s.id === id);
}
