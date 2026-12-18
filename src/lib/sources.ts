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

export function getSource(id: string): SourceDef | undefined {
  return SOURCES.find((s) => s.id === id);
}
