import { z } from "zod";
import { SiteStyleSchema } from "./style.js";

/** Schema version expected by this package — must match `SiteDocument.version`. */
export const SITE_DOCUMENT_SCHEMA_VERSION = 2 as const;

/** Reserved content types. Other types stay site-defined. */
export const ARTICLE_TYPE = "article";
export const BLOG_TYPE = "blog";
export const BLOG_INDEX_TYPE = "blog-index";

/** Built-in layouts. A site layout with one of these ids does not win. */
export const ARTICLE_LAYOUT_ID = "tessera-article";
export const BLOG_LAYOUT_ID = "tessera-blog";
export const BLOG_INDEX_LAYOUT_ID = "tessera-blog-index";

const RESERVED_LAYOUTS: Record<string, string> = {
  [ARTICLE_TYPE]: ARTICLE_LAYOUT_ID,
  [BLOG_TYPE]: BLOG_LAYOUT_ID,
  [BLOG_INDEX_TYPE]: BLOG_INDEX_LAYOUT_ID,
};

/** Content blocks that fill zones. */
export const TextBlockSchema = z.object({
  type: z.literal("text"),
  html: z.string(),
});

export const MediaBlockSchema = z.object({
  type: z.literal("media"),
  id: z.string(),
});

/** Inline image slide (gallery / content) — not a catalog lookup. */
export const ImageBlockSchema = z.object({
  type: z.literal("image"),
  url: z.string().min(1),
  caption: z.string().optional(),
  alt: z.string().optional(),
});

export type Block = TextBlock | MediaBlock | ImageBlock | ComponentBlock;

export type TextBlock = z.infer<typeof TextBlockSchema>;
export type MediaBlock = z.infer<typeof MediaBlockSchema>;
export type ImageBlock = z.infer<typeof ImageBlockSchema>;

export type ComponentBlock = {
  type: "component";
  name: string;
  props?: Record<string, unknown>;
};

export const BlockSchema: z.ZodType<Block> = z.lazy(() =>
  z.discriminatedUnion("type", [
    TextBlockSchema,
    MediaBlockSchema,
    ImageBlockSchema,
    z.object({
      type: z.literal("component"),
      name: z.string(),
      props: z.record(z.unknown()).optional(),
    }),
  ]),
);

export const ZonesSchema = z.record(z.array(BlockSchema));

/** Layout tree: the only place that declares which zones exist and where. */
export type LayoutNode =
  | RegionNode
  | ZoneNode
  | StaticNode
  | LayoutComponentNode
  | PageSlotNode;

export type RegionNode = {
  type: "region";
  tag?: string;
  /** Optional element id, for site chrome hooks such as a drawer. */
  id?: string;
  /** Semantic role for skins (e.g. main, sidebar, footer). */
  role?: string;
  className?: string;
  children: LayoutNode[];
};

/** Placeholder in a master layout. Replaced by the page's own layout. */
export type PageSlotNode = {
  type: "page";
};

export type ZoneNode = {
  type: "zone";
  id: string;
  className?: string;
};

export type StaticNode = {
  type: "static";
  html: string;
};

export type LayoutComponentNode = {
  type: "component";
  name: string;
  props?: Record<string, unknown>;
  children?: LayoutNode[];
};

export const LayoutNodeSchema: z.ZodType<LayoutNode> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({
      type: z.literal("region"),
      tag: z.string().optional(),
      id: z.string().min(1).optional(),
      role: z.string().optional(),
      className: z.string().optional(),
      children: z.array(LayoutNodeSchema),
    }),
    z.object({
      type: z.literal("zone"),
      id: z.string().min(1),
      className: z.string().optional(),
    }),
    z.object({
      type: z.literal("static"),
      html: z.string(),
    }),
    z.object({
      type: z.literal("component"),
      name: z.string().min(1),
      props: z.record(z.unknown()).optional(),
      children: z.array(LayoutNodeSchema).optional(),
    }),
    z.object({
      type: z.literal("page"),
    }),
  ]),
);

export const LayoutSchema = z.object({
  id: z.string().min(1),
  root: LayoutNodeSchema,
  /** Shared items merged into zones after the page and its own includes. */
  includes: z.array(z.string()).optional(),
});

/** Theme-declared look id. Becomes the class token after `aspect-`. */
export const AspectIdSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);

/** One look a theme offers. The editor lists these; CSS styles `html.aspect-{id}`. */
export const AspectSchema = z.object({
  id: AspectIdSchema,
  label: z.string().min(1),
});

export type Aspect = z.infer<typeof AspectSchema>;

/**
 * Site-owned Compose panel/quote tone.
 * Painted as a CSS class on the panel; not an aspect and not inherited.
 */
export const PanelToneSchema = z.object({
  id: AspectIdSchema,
  label: z.string().min(1),
  className: AspectIdSchema,
});

export type PanelTone = z.infer<typeof PanelToneSchema>;

/** Built-in Compose tone ids. Site `panelTones` must not reuse these. */
export const CORE_PANEL_TONE_IDS = [
  "plain",
  "sand",
  "pale",
  "pale-blue",
  "pale-green",
  "pale-red",
  "theme",
  "light-grey",
  "white",
  "orange",
  "teal",
] as const;

export const PageSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  /** Meta description for a published HTML page. Empty when omitted. */
  description: z.string().optional(),
  /**
   * Parent page id in the published tree. Omitted pages are roots.
   * The home page is always a root; its `parentId` is ignored.
   * Drafts are pages left out of the published document, not a status on this record.
   */
  parentId: z.string().min(1).optional(),
  /**
   * Frame for this page and its descendants.
   * Omitted means the nearest ancestor that sets one, or `site.masterLayoutId`.
   * The home page does not inherit: its `parentId` is ignored.
   */
  masterLayoutId: z.string().min(1).optional(),
  /**
   * Aspect for this page and its descendants.
   * Omitted means the nearest ancestor that sets one, or `site.defaultAspectId`.
   * An id absent from `site.aspects` is treated as omitted at resolve time.
   * The home page does not inherit: its `parentId` is ignored.
   * Becomes `aspect-{id}` on the document element; layouts ignore it.
   */
  aspectId: AspectIdSchema.optional(),
  /**
   * Site-defined type id. The type supplies the layout and the field list.
   * Omitted means a free-form page: site default layout, reached through the page tree.
   */
  type: z.string().min(1).optional(),
  /**
   * Scalar values named by the type (`date`, `precis`, and any extras).
   * Subject `tags` do not choose the type.
   */
  fields: z.record(z.string()).optional(),
  /** Subject labels for filtering. They do not select a layout or a type. */
  tags: z.array(z.string()).optional(),
  /**
   * When true, the page stays published and reachable by URL but is left out of the search index.
   * Absent or false means the page is indexed.
   */
  hideFromSearch: z.boolean().optional(),
  /** Shared items whose zone contributions are merged in order. */
  includes: z.array(z.string()).optional(),
  zones: ZonesSchema.default({}),
});

/** A field a type asks the editor to show. Core names are `date` and `precis`. */
export const TypeFieldSchema = z.object({
  id: z.string().min(1),
  required: z.boolean().optional(),
});

export type TypeField = z.infer<typeof TypeFieldSchema>;

/**
 * Site-defined form. It names which fields an entry of this type has,
 * which are required, and which layout places them. Not a built-in class.
 */
export const TypeSchema = z.object({
  id: z.string().min(1),
  layoutId: z.string().min(1).optional(),
  fields: z.array(TypeFieldSchema).default([]),
});

export type Type = z.infer<typeof TypeSchema>;

export const ItemSchema = z.object({
  id: z.string().min(1),
  tags: z.array(z.string()).optional(),
  zones: ZonesSchema.default({}),
});

/** Published runtime-module catalog entry (client-only ESM under `./runtime-modules/`). */
export const RuntimeModuleSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  url: z.string().min(1),
});

export const MediaSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  url: z.string().min(1),
  type: z.enum(["image", "img", "jpg", "png", "gif", "webp", "svg", "document", "pdf"]).optional(),
  alt: z.string().optional(),
  /** Optional caption for gallery / lightbox (may differ from title). */
  caption: z.string().optional(),
  /** Optional sort key; flatten tools often derive from filename. */
  sort: z.number().optional(),
});

/**
 * One image inside a scanned folder record.
 * Order = array order (from filename sort at scan time). Caption defaults from filename.
 */
export const FolderImageSchema = z.object({
  file: z.string().min(1),
  /** Site-root-relative URL. When set, gallery uses this instead of `path` + `file`. */
  url: z.string().min(1).optional(),
  caption: z.string().optional(),
  alt: z.string().optional(),
});

/** One file in a folder-backed document list (all library kinds in that folder). */
export const FolderDocumentSchema = z.object({
  file: z.string().min(1),
  url: z.string().min(1).optional(),
  title: z.string().optional(),
  ext: z.string().optional(),
  bytes: z.number().int().nonnegative().optional(),
  kind: z.enum(["image", "document"]).optional(),
  sort: z.number().optional(),
});

/**
 * First-class scanned folder — discrete gallery source (not a flat media bank).
 * Gallery components reference folder id(s); optional regex filter on `file`.
 */
export const FolderSchema = z.object({
  id: z.string().min(1),
  /** URL prefix for files, e.g. `./media/goats`. */
  path: z.string().min(1),
  images: z.array(FolderImageSchema).default([]),
  documents: z.array(FolderDocumentSchema).default([]),
});

/**
 * Site-data binding: name Z → show content X with registered component Y.
 * Insert via `{{id}}` in text HTML or `{ "type": "component", "name": "<id>" }`.
 */
export const BindingSchema = z.object({
  id: z.string().min(1),
  /** Registered component implementation (Y). */
  component: z.string().min(1),
  /** When set, read zones from this item instead of the current page merge. */
  itemId: z.string().optional(),
  props: z.record(z.unknown()).optional(),
});

/** Dataset snapshots embedded at flatten time for bindings that reference `datasets/`. */
export const DatasetSnapshotSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  view: z
    .object({
      columns: z.array(z.string()).default([]),
      displayName: z.string().optional(),
    })
    .default({ columns: [] }),
  schema: z.object({ fields: z.array(z.record(z.unknown())) }),
  records: z.array(z.record(z.unknown())),
});

/**
 * Dynamic children for a nav node — content-implied links.
 * Presentation (tags / tree / collapse) is chosen by a nav *component*, not the system.
 */
export const NavSourceSchema = z.object({
  /** Entries of this type become links. Subject tags are not a group. */
  pageType: z.string().min(1).optional(),
  itemsTag: z.string().min(1).optional(),
  /** The linked page is a blog. The menu adds the index when the blog asks for it. */
  blog: z.boolean().optional(),
});

export type NavSource = z.infer<typeof NavSourceSchema>;

export type NavEntry = {
  id?: string;
  title?: string;
  heading?: string;
  fa?: string;
  topbar?: boolean;
  sidebar?: boolean;
  footer?: boolean;
  source?: NavSource;
  children?: NavEntry[];
};

export const NavEntrySchema: z.ZodType<NavEntry> = z.lazy(() =>
  z.object({
    id: z.string().optional(),
    title: z.string().optional(),
    heading: z.string().optional(),
    fa: z.string().optional(),
    topbar: z.boolean().optional(),
    sidebar: z.boolean().optional(),
    footer: z.boolean().optional(),
    source: NavSourceSchema.optional(),
    children: z.array(NavEntrySchema).optional(),
  }),
);

export const SiteDeliverySchema = z.enum(["pages", "snapshot"]);

export const SiteMetaSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  homePageId: z.string().min(1),
  defaultLayoutId: z.string().optional(),
  /** Outer page. Its `page` node is replaced by the resolved page layout. */
  masterLayoutId: z.string().min(1).optional(),
  /**
   * Looks the current theme offers. Written by theme apply; empty or omitted means none.
   * Ids must be unique. `defaultAspectId` must name one of them when set.
   */
  aspects: z.array(AspectSchema).optional(),
  /**
   * Aspect when no page in the chain sets one. Must be an id in `aspects` when set.
   */
  defaultAspectId: AspectIdSchema.optional(),
  /**
   * Extra Panel/Quote tones this site offers in Compose. Site-owned; theme apply
   * does not write or clear them. Empty or omitted means only the built-in tones.
   */
  panelTones: z.array(PanelToneSchema).optional(),
  /**
   * Copyable dist. `pages` is one HTML file per page.
   * `snapshot` is the single-index SPA. Omitted means `pages`.
   * The editing preview is always the snapshot and ignores this.
   */
  delivery: SiteDeliverySchema.optional(),
  /** Public URL of the published folder, used for canonical URLs in a pages dist. A path is that folder. */
  origin: z.string().optional(),
  /**
   * Existing directory whose contents Publish replaces with `publish/`.
   * Omitted means write `publish/` only. The directory is not created.
   */
  publishTo: z.string().optional(),
  /** Chrome tokens. Missing fields use the defaults in `style.ts`. */
  style: SiteStyleSchema.optional(),
  /**
   * Page history retention. Unset means no prune for that limit.
   * When either is set, an entry is dropped if it is too old or outside the newest N.
   * Neither set means history is never pruned.
   */
  historyMaxEntries: z.number().int().positive().optional(),
  historyMaxAgeDays: z.number().int().positive().optional(),
  /** Fixed control that scrolls to the top of the page after the visitor scrolls down. */
  backToTop: z.boolean().optional(),
  settings: z.record(z.unknown()).optional(),
});

export const SiteDocumentSchema = z
  .object({
    version: z.literal(SITE_DOCUMENT_SCHEMA_VERSION),
    site: SiteMetaSchema,
    layouts: z.array(LayoutSchema).min(1),
    pages: z.array(PageSchema).min(1),
    items: z.array(ItemSchema).default([]),
    media: z.array(MediaSchema).default([]),
    /** Owner-authored ESM modules copied to `./runtime-modules/` on publish. */
    runtimeModules: z.array(RuntimeModuleSchema).default([]),
    /** Scanned image folders — first-class gallery sources. */
    folders: z.array(FolderSchema).default([]),
    /** Designed nav (perma). Page existence does not imply a nav entry. */
    nav: z.array(NavEntrySchema).default([]),
    /** Named bindings of data → component for insertion in content. */
    bindings: z.array(BindingSchema).default([]),
    /** Dataset snapshots referenced by bindings (flatten embeds from `datasets/`). */
    datasets: z.record(z.string(), DatasetSnapshotSchema).optional(),
    /** Site-defined types. An entry's `type` picks one. Layout comes from that record. */
    types: z.array(TypeSchema).default([]),
  })
  .superRefine((doc, ctx) => {
    const aspects = doc.site.aspects ?? [];
    const seen = new Set<string>();
    for (const aspect of aspects) {
      if (seen.has(aspect.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate aspect id: ${aspect.id}`,
          path: ["site", "aspects"],
        });
      }
      seen.add(aspect.id);
    }
    if (doc.site.defaultAspectId && !seen.has(doc.site.defaultAspectId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `defaultAspectId ${doc.site.defaultAspectId} is not in aspects`,
        path: ["site", "defaultAspectId"],
      });
    }
    const panelTones = doc.site.panelTones ?? [];
    const toneIds = new Set<string>();
    const toneClasses = new Set<string>();
    const core = new Set<string>(CORE_PANEL_TONE_IDS);
    for (const tone of panelTones) {
      if (core.has(tone.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `panelTone id ${tone.id} collides with a built-in tone`,
          path: ["site", "panelTones"],
        });
      }
      if (toneIds.has(tone.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate panelTone id: ${tone.id}`,
          path: ["site", "panelTones"],
        });
      }
      if (toneClasses.has(tone.className)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate panelTone className: ${tone.className}`,
          path: ["site", "panelTones"],
        });
      }
      toneIds.add(tone.id);
      toneClasses.add(tone.className);
    }
  });

export type Layout = z.infer<typeof LayoutSchema>;
export type Page = z.infer<typeof PageSchema>;
export type Item = z.infer<typeof ItemSchema>;
export type Media = z.infer<typeof MediaSchema>;
export type RuntimeModule = z.infer<typeof RuntimeModuleSchema>;
export type FolderImage = z.infer<typeof FolderImageSchema>;
export type FolderDocument = z.infer<typeof FolderDocumentSchema>;
export type Folder = z.infer<typeof FolderSchema>;
export type Binding = z.infer<typeof BindingSchema>;
export type SiteMeta = z.infer<typeof SiteMetaSchema>;
export type SiteDocument = z.infer<typeof SiteDocumentSchema>;

/** Effective layout: the entry's type, otherwise the site default. */
export type PageProfile = {
  layoutId: string;
  /** How `layoutId` was chosen. */
  layoutSource: "type" | "site";
  /** Type id when the entry has one. */
  typeId?: string;
};

/**
 * Resolve layout for a page: the type's layout, otherwise `site.defaultLayoutId`.
 * Layouts remain first-class; a type never invents zones.
 */
export function resolvePageProfile(document: SiteDocument, page: Page): PageProfile {
  const reserved = page.type ? RESERVED_LAYOUTS[page.type] : undefined;
  if (reserved && page.type) {
    return { layoutId: reserved, layoutSource: "type", typeId: page.type };
  }
  const type = page.type ? document.types?.find((item) => item.id === page.type) : undefined;
  let layoutId = type?.layoutId ?? document.site.defaultLayoutId;
  let layoutSource: PageProfile["layoutSource"] = type?.layoutId ? "type" : "site";

  if (!layoutId) {
    layoutId = document.layouts[0]?.id;
    if (!layoutId) throw new Error(`No layout available for page ${page.id}`);
    layoutSource = "site";
  }

  return { layoutId, layoutSource, ...(page.type ? { typeId: page.type } : {}) };
}

/** Where the frame id came from. */
export type MasterLayoutSource = "page" | "ancestor" | "site";

/**
 * Frame wrapped around a page. `layoutId` is absent when the site names no frame
 * and no page in the chain sets one.
 */
export type ResolvedMasterLayout = {
  layoutId?: string;
  source: MasterLayoutSource;
  /** Page that set `layoutId`, when `source` is `page` or `ancestor`. */
  fromPageId?: string;
};

/**
 * Frame for a page: its own `masterLayoutId`, otherwise the nearest ancestor's,
 * otherwise `site.masterLayoutId`. The home page's `parentId` is ignored.
 * A cycle or a missing parent is an error. A named layout must be a frame.
 */
export function resolveMasterLayout(document: SiteDocument, page: Page): ResolvedMasterLayout {
  const byId = new Map(document.pages.map((item) => [item.id, item]));
  const homeId = document.site.homePageId;
  const seen: string[] = [];
  let current: Page | undefined = page;
  let atStart = true;

  while (current) {
    if (seen.includes(current.id)) throw new Error(`Page cycle at ${current.id}`);
    seen.push(current.id);
    if (current.masterLayoutId) {
      requireFrame(document, current.masterLayoutId);
      return {
        layoutId: current.masterLayoutId,
        source: atStart ? "page" : "ancestor",
        fromPageId: current.id,
      };
    }
    atStart = false;
    if (current.id === homeId || !current.parentId) break;
    const parent = byId.get(current.parentId);
    if (!parent) throw new Error(`Page ${current.id} parent ${current.parentId} not found`);
    current = parent;
  }

  const layoutId = document.site.masterLayoutId;
  if (layoutId) requireFrame(document, layoutId);
  return { source: "site", ...(layoutId ? { layoutId } : {}) };
}

function requireFrame(document: SiteDocument, layoutId: string): void {
  const layout = document.layouts.find((item) => item.id === layoutId);
  if (!layout) throw new Error(`Unknown master layout: ${layoutId}`);
  if (!layoutHasPageSlot(layout.root)) throw new Error(`Layout ${layoutId} is not a frame`);
}

/** Where the aspect id came from. */
export type AspectSource = "page" | "ancestor" | "site";

/**
 * Aspect for a page. `aspectId` is absent when the site names no default
 * and no page in the chain sets one.
 */
export type ResolvedAspect = {
  aspectId?: string;
  source: AspectSource;
  /** Page that set `aspectId`, when `source` is `page` or `ancestor`. */
  fromPageId?: string;
};

/**
 * Aspect for a page: its own `aspectId`, otherwise the nearest ancestor's,
 * otherwise `site.defaultAspectId`. The home page's `parentId` is ignored.
 * A cycle or a missing parent is an error. An id absent from `site.aspects`
 * is treated as unset so inheritance can continue.
 */
export function resolveAspect(document: SiteDocument, page: Page): ResolvedAspect {
  const known = new Set((document.site.aspects ?? []).map((item) => item.id));
  const byId = new Map(document.pages.map((item) => [item.id, item]));
  const homeId = document.site.homePageId;
  const seen: string[] = [];
  let current: Page | undefined = page;
  let atStart = true;

  while (current) {
    if (seen.includes(current.id)) throw new Error(`Page cycle at ${current.id}`);
    seen.push(current.id);
    if (current.aspectId && known.has(current.aspectId)) {
      return {
        aspectId: current.aspectId,
        source: atStart ? "page" : "ancestor",
        fromPageId: current.id,
      };
    }
    atStart = false;
    if (current.id === homeId || !current.parentId) break;
    const parent = byId.get(current.parentId);
    if (!parent) throw new Error(`Page ${current.id} parent ${current.parentId} not found`);
    current = parent;
  }

  const aspectId = document.site.defaultAspectId;
  if (aspectId && known.has(aspectId)) return { source: "site", aspectId };
  return { source: "site" };
}

/** Class token for a resolved aspect id. */
export function aspectClassName(aspectId: string): string {
  return `aspect-${aspectId}`;
}

/**
 * Caption from filename: strip extension, then a leading ordering prefix (`01-`, `001_`, …),
 * then turn separators into spaces.
 */
export function captionFromFilename(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, "");
  const withoutOrder = base.replace(/^\d+[-_.\s]+/, "");
  const spaced = (withoutOrder || base).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!spaced) return filename;
  return spaced.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function parseSiteDocument(data: unknown): SiteDocument {
  return SiteDocumentSchema.parse(data);
}

export function safeParseSiteDocument(data: unknown) {
  return SiteDocumentSchema.safeParse(data);
}

/** True when the layout tree contains a page slot, which makes it a frame. */
export function layoutHasPageSlot(node: LayoutNode): boolean {
  switch (node.type) {
    case "page":
      return true;
    case "region":
      return node.children.some((child) => layoutHasPageSlot(child));
    case "component":
      return node.children?.some((child) => layoutHasPageSlot(child)) ?? false;
    default:
      return false;
  }
}

/** Collect zone ids declared by a layout tree. */
export function collectDeclaredZones(node: LayoutNode, into = new Set<string>()): Set<string> {
  switch (node.type) {
    case "zone":
      into.add(node.id);
      break;
    case "region":
      node.children.forEach((c) => collectDeclaredZones(c, into));
      break;
    case "component":
      node.children?.forEach((c) => collectDeclaredZones(c, into));
      break;
    case "static":
    case "page":
      break;
  }
  return into;
}
