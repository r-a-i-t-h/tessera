import type {
  Binding,
  Block,
  Folder,
  Item,
  Layout,
  Media,
  NavEntry,
  Page,
  RuntimeModule,
  Type,
  SiteDocument,
  SiteMeta,
} from "@r-a-i-t-h/tessera-model";
import {
  ARTICLE_LAYOUT_ID,
  BLOG_INDEX_LAYOUT_ID,
  BLOG_LAYOUT_ID,
  injectBlogLayouts,
  parseSiteDocument,
  placeArticles,
  SITE_DOCUMENT_SCHEMA_VERSION,
  usesBlog,
} from "@r-a-i-t-h/tessera-model";
import { compileWidgetsToHtml, widgetsFromLegacyHtml, type Widget } from "@r-a-i-t-h/tessera-sections";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type { RecordKind } from "./kinds.js";
import { isWidgetBlocks } from "./widget-schema.js";
import { projectLibrary } from "./library.js";
import { projectRuntimeModules } from "./runtime-module.js";

export type PageZoneAuthoring = { blocks: Widget[] };

export type ZoneAuthoring =
  | { html: string }
  | { component: string; props?: Record<string, unknown> }
  | { blocks: Block[] | Widget[] };

export type AuthoredPage = {
  id: string;
  title: string;
  description?: string;
  parentId?: string;
  masterLayoutId?: string;
  aspectId?: string;
  /** Absent means published. `false` keeps the file and leaves the page out of the site. */
  published?: boolean;
  /** When true, the published page is left out of the search index. Absent or false means indexed. */
  hideFromSearch?: boolean;
  type?: string;
  fields?: Record<string, string>;
  tags?: string[];
  includes?: string[];
  zones?: Record<string, PageZoneAuthoring>;
};

export type AuthoredItem = {
  id: string;
  tags?: string[];
  zones?: Record<string, ZoneAuthoring>;
};

export type SiteFile = SiteMeta & { version?: number };

const YAML_OPTS = { indent: 2, lineWidth: 0, collectionStyle: "block" as const };

export function toYaml(value: unknown): string {
  return stringifyYaml(value, YAML_OPTS).trimEnd() + "\n";
}

export function fromYaml<T>(text: string): T {
  return parseYaml(text) as T;
}

export function pageZonesToAuthoring(zones: Record<string, Block[]> | undefined): Record<string, PageZoneAuthoring> {
  const out: Record<string, PageZoneAuthoring> = {};
  for (const [id, blocks] of Object.entries(zones ?? {})) {
    const html = blocks
      .filter((block): block is Block & { type: "text"; html: string } => block.type === "text")
      .map((block) => block.html)
      .join("");
    out[id] = { blocks: html ? widgetsFromLegacyHtml(html) : [] };
  }
  return out;
}

export function itemZonesToAuthoring(zones: Record<string, Block[]> | undefined): Record<string, ZoneAuthoring> {
  const out: Record<string, ZoneAuthoring> = {};
  for (const [id, blocks] of Object.entries(zones ?? {})) {
    if (blocks.length === 1 && blocks[0]?.type === "text") {
      out[id] = { html: blocks[0].html };
    } else if (blocks.length === 1 && blocks[0]?.type === "component") {
      const block = blocks[0];
      out[id] = {
        component: block.name,
        ...(block.props ? { props: block.props } : {}),
      };
    } else {
      out[id] = { blocks };
    }
  }
  return out;
}

/** @deprecated Use {@link pageZonesToAuthoring} or {@link itemZonesToAuthoring}. */
export function zonesToAuthoring(zones: Record<string, Block[]> | undefined): Record<string, ZoneAuthoring> {
  return itemZonesToAuthoring(zones);
}

export function authoringToZones(zones: Record<string, ZoneAuthoring> | undefined): Record<string, Block[]> {
  const out: Record<string, Block[]> = {};
  for (const [id, zone] of Object.entries(zones ?? {})) {
    out[id] = zoneToBlocks(zone);
  }
  return out;
}

function zoneToBlocks(zone: ZoneAuthoring): Block[] {
  if ("html" in zone && zone.html !== undefined && !("blocks" in zone) && !("component" in zone)) {
    return [{ type: "text", html: zone.html }];
  }
  if ("component" in zone && zone.component && !("blocks" in zone) && !("html" in zone)) {
    return [
      {
        type: "component",
        name: zone.component,
        ...(zone.props ? { props: zone.props } : {}),
      },
    ];
  }
  if ("blocks" in zone && Array.isArray(zone.blocks)) {
    if (isWidgetBlocks(zone.blocks)) {
      const html = compileWidgetsToHtml(zone.blocks).trim();
      return html ? [{ type: "text", html }] : [];
    }
    return zone.blocks as Block[];
  }
  throw new Error("Zone must be html, component, or blocks.");
}

export function pageToAuthoring(page: Page): AuthoredPage {
  return {
    id: page.id,
    title: page.title,
    ...(page.description ? { description: page.description } : {}),
    ...(page.parentId ? { parentId: page.parentId } : {}),
    ...(page.masterLayoutId ? { masterLayoutId: page.masterLayoutId } : {}),
    ...(page.aspectId ? { aspectId: page.aspectId } : {}),
    ...(page.hideFromSearch ? { hideFromSearch: true } : {}),
    ...(page.type ? { type: page.type } : {}),
    ...(page.fields && Object.keys(page.fields).length ? { fields: page.fields } : {}),
    ...(page.tags?.length ? { tags: page.tags } : {}),
    ...(page.includes?.length ? { includes: page.includes } : {}),
    zones: pageZonesToAuthoring(page.zones),
  };
}

export function itemToAuthoring(item: Item): AuthoredItem {
  return {
    id: item.id,
    ...(item.tags?.length ? { tags: item.tags } : {}),
    zones: itemZonesToAuthoring(item.zones),
  };
}

export function authoredPageToPage(raw: AuthoredPage): Page {
  return {
    id: raw.id,
    title: raw.title,
    ...(raw.description ? { description: raw.description } : {}),
    ...(raw.parentId ? { parentId: raw.parentId } : {}),
    ...(raw.masterLayoutId ? { masterLayoutId: raw.masterLayoutId } : {}),
    ...(raw.aspectId ? { aspectId: raw.aspectId } : {}),
    ...(raw.hideFromSearch ? { hideFromSearch: true } : {}),
    ...(raw.type ? { type: raw.type } : {}),
    ...(raw.fields && Object.keys(raw.fields).length ? { fields: raw.fields } : {}),
    ...(raw.tags ? { tags: raw.tags } : {}),
    ...(raw.includes ? { includes: raw.includes } : {}),
    zones: authoringToZones(raw.zones),
  };
}

export function authoredItemToItem(raw: AuthoredItem): Item {
  return {
    id: raw.id,
    ...(raw.tags ? { tags: raw.tags } : {}),
    zones: authoringToZones(raw.zones),
  };
}

export type SplitSite = {
  site: SiteFile;
  nav: NavEntry[];
  content: AuthoredPage[];
  items: AuthoredItem[];
  layouts: Layout[];
  bindings: Binding[];
  types: Type[];
  media: Media[];
  folders: Folder[];
  runtimeModules: RuntimeModule[];
};

export function splitDocument(doc: SiteDocument): SplitSite {
  return {
    site: { version: doc.version, ...doc.site },
    nav: doc.nav ?? [],
    content: doc.pages.map(pageToAuthoring),
    items: (doc.items ?? []).map(itemToAuthoring),
    layouts: doc.layouts.filter(
      (layout) =>
        layout.id !== ARTICLE_LAYOUT_ID && layout.id !== BLOG_LAYOUT_ID && layout.id !== BLOG_INDEX_LAYOUT_ID,
    ),
    bindings: doc.bindings ?? [],
    types: doc.types ?? [],
    media: doc.media ?? [],
    folders: doc.folders ?? [],
    runtimeModules: doc.runtimeModules ?? [],
  };
}

export type LoadedSite = {
  site: SiteFile;
  nav: NavEntry[];
  content: AuthoredPage[];
  items: AuthoredItem[];
  layouts: Layout[];
  bindings: Binding[];
  types: Type[];
  media: Media[];
  folders: Folder[];
  runtimeModules: unknown[];
};

export function assembleDocument(parts: LoadedSite): SiteDocument {
  const { version: _version, ...meta } = parts.site;
  const version = parts.site.version ?? SITE_DOCUMENT_SCHEMA_VERSION;
  const projected = projectLibrary(parts.media, parts.folders);
  const pages = placeArticles(parts.content.filter((page) => page.published !== false).map(authoredPageToPage));
  return parseSiteDocument({
    version,
    site: meta,
    layouts: usesBlog(pages) ? injectBlogLayouts(parts.layouts) : parts.layouts,
    pages,
    items: parts.items.map(authoredItemToItem),
    media: projected.media,
    folders: projected.folders,
    runtimeModules: projectRuntimeModules(parts.runtimeModules),
    nav: parts.nav,
    bindings: parts.bindings,
    types: parts.types,
  });
}

export function recordToYaml(kind: RecordKind, record: unknown): string {
  return toYaml(record);
}

export function yamlToRecord(kind: RecordKind, text: string): Record<string, unknown> {
  const value = fromYaml<unknown>(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${kind} file must be a YAML mapping.`);
  }
  return value as Record<string, unknown>;
}
