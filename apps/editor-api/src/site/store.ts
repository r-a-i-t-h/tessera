import { randomBytes } from "node:crypto";
import { mkdir, readdir, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { SiteDocument } from "@r-a-i-t-h/tessera-model";
import {
  collectDeclaredZones,
  layoutHasPageSlot,
  markBlogLinks,
  placeArticles,
  resolveAspect,
  resolveMasterLayout,
  resolvePageProfile,
  rewriteNavPageTitle,
  SITE_REVISION_FILE,
  type NavEntry,
} from "@r-a-i-t-h/tessera-model";
import { readText, writeTextAtomic } from "../store/fs.js";
import {
  appendPageHistory,
  listPageHistory,
  pageHistoryPath,
  prunePageHistory,
  readPageHistoryEntry,
  type HistoryEntry,
  type HistoryRetention,
  type HistorySummary,
} from "./history.js";
import { searchIndexJson } from "@r-a-i-t-h/tessera-renderer";
import { writeSnapshotFiles } from "./snapshot.js";
import type { DistReport, DistTarget } from "./dist.js";
import { installPublish } from "./install-publish.js";
import {
  assembleDocument,
  authoredPageToPage,
  type AuthoredItem,
  type AuthoredPage,
  fromYaml,
  recordToYaml,
  splitDocument,
  toYaml,
  type LoadedSite,
  yamlToRecord,
} from "./document.js";
import { DOCUMENT_KINDS, isRecordId, KIND_DIRS, RECORD_KINDS, type RecordKind } from "./kinds.js";
import { validateAuthoredRecord } from "./authored-schema.js";
import { isSystemLibraryFolder } from "./library.js";
import { rewriteLibraryFolderRefs } from "./library-folder-refs.js";
import { rewritePageIdProps, rewriteZonesPageRefs } from "./page-ref-rewrite.js";
import { embedDatasetsInDocument } from "./dataset-embed.js";
import { recordUsesBinding } from "./binding-refs.js";

export type SnapshotRef = { hash: string; file: string };

export type SaveResult = {
  historyAppended: boolean;
  historyCount: number;
  snapshot?: SnapshotRef;
};

type CommitOptions = {
  rebuild?: boolean;
};

export type RecordFileRef = {
  /** Path relative to the site directory. */
  file: string;
  historyFile?: string;
};

export type RecordSummary = {
  kind: RecordKind | "site" | "nav";
  id: string;
  title?: string;
  /** Content entries only. */
  type?: string;
  tags?: string[];
  date?: string;
  author?: string;
  parentId?: string;
};

export type PageLayoutHint = {
  layoutId: string;
  layoutSource: "type" | "site";
  typeId?: string;
  fields: { id: string; required?: boolean }[];
  declaredZones: string[];
  offLayoutZones: string[];
  /** Zone ids declared on any frame layout (page slot present). */
  frameZoneCatalog: string[];
  /** Page zone keys shown on the Frame tab (present keys minus page-layout zones). */
  frameEditorZones: string[];
  /** Zones on the resolved master minus page-layout overlap (for Frame tab notes). */
  activeFrameZoneIds: string[];
  layouts: Record<string, { zones: string[] }>;
  /** Layout ids that contain a page slot. */
  frames: string[];
  /** Resolved frame, when the site or a page in the chain names one. */
  masterLayoutId?: string;
  masterSource?: "page" | "ancestor" | "site";
  /** Page that set the frame, when `masterSource` is `page` or `ancestor`. */
  masterFromPageId?: string;
  /** Looks the current theme offers. */
  aspects?: { id: string; label: string }[];
  /** Resolved aspect, when the site or a page in the chain names one. */
  aspectId?: string;
  aspectSource?: "page" | "ancestor" | "site";
  /** Page that set the aspect, when `aspectSource` is `page` or `ancestor`. */
  aspectFromPageId?: string;
  /** Extra Compose panel/quote tones from the site catalog. */
  panelTones?: { id: string; label: string; className: string }[];
};

/** These records are named by id. A title on them is not public content. */
const ID_NAMED_KINDS = new Set<RecordKind>(["templates", "items", "layouts", "types", "folders"]);

function dropPrivateTitle(kind: RecordKind, data: Record<string, unknown>): Record<string, unknown> {
  if (!ID_NAMED_KINDS.has(kind) || !Object.prototype.hasOwnProperty.call(data, "title")) return data;
  const next = { ...data };
  delete next.title;
  return next;
}

export class SiteStore {
  /** Directory that contains `content/<id>.history`. Defaults to `<recordsDir>/history`. */
  readonly historyDir: string;

  /** True while this process is writing `publish/` or installing it. */
  private publishing = false;

  private listCache: RecordSummary[] | null = null;
  private listingGeneration = 0;

  /** Bumps when record listings change (for editor index versioning). */
  listingVersion(): string {
    return String(this.listingGeneration);
  }

  /** Drop cached `/api/records` listings after writes that bypass commitText (theme apply, restore, …). */
  invalidateListing(): void {
    this.bumpListingCache();
  }

  private bumpListingCache(): void {
    this.listCache = null;
    this.listingGeneration += 1;
  }

  constructor(
    readonly recordsDir: string,
    readonly flattenOut?: string,
    /** Authoring schema from `$TESSERA_DATA/meta.json`. Missing or non-numeric is 0. */
    private readonly schemaVersion: () => Promise<number> = async () => 0,
    historyDir?: string,
    readonly dist?: DistTarget,
  ) {
    this.historyDir = historyDir ?? join(recordsDir, "history");
  }

  currentSchemaVersion(): Promise<number> {
    return this.schemaVersion();
  }

  fileRef(kind: RecordKind | "site" | "nav", id: string): RecordFileRef {
    if (kind === "site") return { file: "site.yaml" };
    if (kind === "nav") return { file: "nav.yaml" };
    const file = `${KIND_DIRS[kind]}/${id}.yaml`;
    if (kind !== "content") return { file };
    return { file, historyFile: `history/content/${id}.history` };
  }

  async list(): Promise<RecordSummary[]> {
    if (this.listCache) return this.listCache;
    const out: RecordSummary[] = [];
    try {
      const site = fromYaml<{ id?: string; title?: string }>(await readText(this.siteFile()));
      out.push({ kind: "site", id: site.id ?? "site", title: site.title ?? "Site" });
    } catch {
      // site.yaml is absent until the site record is written
    }
    try {
      await readText(this.navFile());
      out.push({ kind: "nav", id: "nav", title: "Navigation" });
    } catch {
      // optional until written
    }
    for (const kind of RECORD_KINDS) {
      for (const id of await this.listIds(kind)) {
        const data = await this.read(kind, id);
        const tags = Array.isArray(data.tags)
          ? data.tags.filter((tag): tag is string => typeof tag === "string" && tag.trim() !== "")
          : [];
        const fields =
          data.fields && typeof data.fields === "object" && !Array.isArray(data.fields)
            ? (data.fields as Record<string, unknown>)
            : {};
        const date = typeof fields.date === "string" ? fields.date : "";
        const author = typeof fields.author === "string" ? fields.author.trim() : "";
        const parentId = typeof data.parentId === "string" ? data.parentId : "";
        out.push({
          kind,
          id,
          title: typeof data.title === "string" ? data.title : id,
          ...(kind === "content" && typeof data.type === "string" && data.type ? { type: data.type } : {}),
          ...(tags.length && (kind === "content" || kind === "items") ? { tags } : {}),
          ...(kind === "content" && date ? { date } : {}),
          ...(kind === "content" && author ? { author } : {}),
          ...(kind === "content" && parentId ? { parentId } : {}),
        });
      }
    }
    this.listCache = out;
    return out;
  }

  async read(kind: RecordKind, id: string): Promise<Record<string, unknown>> {
    this.assertId(id);
    const text = await readText(this.recordFile(kind, id));
    const data = dropPrivateTitle(kind, yamlToRecord(kind, text));
    if (data.id !== undefined && data.id !== id) {
      throw new Error(`File ${id}.yaml has id ${String(data.id)}.`);
    }
    return { ...data, id };
  }

  async pageLayoutHint(page: Record<string, unknown>): Promise<PageLayoutHint | undefined> {
    const doc = await this.tryDocument();
    if (!doc) return undefined;
    const authored = page as AuthoredPage;
    if (!authored.id || !authored.title) return undefined;
    const resolved = authoredPageToPage(authored);
    const profile = resolvePageProfile(doc, resolved);
    const layouts: PageLayoutHint["layouts"] = {};
    for (const layout of doc.layouts) {
      layouts[layout.id] = {
        zones: [...collectDeclaredZones(layout.root)],
      };
    }
    const declaredZones = layouts[profile.layoutId]?.zones ?? [];
    const declaredSet = new Set(declaredZones);
    const present = Object.keys(authored.zones ?? {});
    const type = doc.types?.find((item) => item.id === profile.typeId);
    const master = resolveMasterLayout(doc, resolved);
    const aspect = resolveAspect(doc, resolved);
    const frameLayouts = doc.layouts.filter((layout) => layoutHasPageSlot(layout.root));
    const frames = frameLayouts.map((layout) => layout.id);
    const frameZoneCatalog = [
      ...new Set(frameLayouts.flatMap((layout) => [...collectDeclaredZones(layout.root)])),
    ].sort();
    const frameEditorZones = present.filter((id) => {
      if (declaredSet.has(id)) return false;
      if (authored.type === "article" && id === "title") return false;
      return true;
    });
    const activeFrameZoneIds = (master.layoutId ? (layouts[master.layoutId]?.zones ?? []) : []).filter(
      (id) => !declaredSet.has(id),
    );
    const aspects = (doc.site.aspects ?? []).map((item) => ({ id: item.id, label: item.label }));
    const panelTones = (doc.site.panelTones ?? []).map((item) => ({
      id: item.id,
      label: item.label,
      className: item.className,
    }));
    return {
      layoutId: profile.layoutId,
      layoutSource: profile.layoutSource,
      ...(profile.typeId ? { typeId: profile.typeId } : {}),
      fields: (type?.fields ?? []).map((field) => ({
        id: field.id,
        ...(field.required ? { required: true } : {}),
      })),
      declaredZones,
      offLayoutZones: present.filter((id) => !declaredZones.includes(id)),
      frameZoneCatalog,
      frameEditorZones,
      activeFrameZoneIds,
      layouts,
      frames,
      ...(master.layoutId ? { masterLayoutId: master.layoutId } : {}),
      masterSource: master.source,
      ...(master.fromPageId ? { masterFromPageId: master.fromPageId } : {}),
      aspects,
      ...(aspect.aspectId ? { aspectId: aspect.aspectId } : {}),
      aspectSource: aspect.source,
      ...(aspect.fromPageId ? { aspectFromPageId: aspect.fromPageId } : {}),
      panelTones,
    };
  }

  async readRaw(kind: RecordKind | "site" | "nav", id: string): Promise<string> {
    if (kind === "site") return readText(this.siteFile());
    if (kind === "nav") return readText(this.navFile());
    this.assertId(id);
    const text = await readText(this.recordFile(kind, id));
    if (!ID_NAMED_KINDS.has(kind)) return text;
    const parsed = yamlToRecord(kind, text);
    if (!Object.prototype.hasOwnProperty.call(parsed, "title")) return text;
    return recordToYaml(kind, { ...dropPrivateTitle(kind, parsed), id });
  }

  async write(kind: RecordKind, id: string, data: Record<string, unknown>): Promise<SaveResult> {
    this.assertId(id);
    let record = dropPrivateTitle(kind, { ...data, id });
    if (kind === "content") {
      record = await this.finalizeContent(id, record);
      if (record.published === false) await this.assertRemovable(id, "unpublish");
    }
    validateAuthoredRecord(kind, id, record);
    const createdIndex = kind === "content" ? await this.ensureBlogIndex(record) : undefined;
    const previousTitle =
      kind === "content" ? await this.readContentTitle(id).catch(() => "") : "";
    try {
      const saved = await this.commitRecord(kind, id, recordToYaml(kind, record));
      if (kind === "content") {
        const nextTitle = typeof record.title === "string" ? record.title : "";
        await this.syncNavPageTitle(id, previousTitle, nextTitle);
      }
      return saved;
    } catch (err) {
      if (createdIndex) await this.removeRecord("content", createdIndex);
      throw err;
    }
  }

  async writeLibraryRecord(
    kind: "media" | "folders",
    id: string,
    data: Record<string, unknown>,
    options: CommitOptions = {},
  ): Promise<SaveResult> {
    this.assertId(id);
    const record = { ...data, id };
    validateAuthoredRecord(kind, id, record);
    return this.commitRecord(kind, id, recordToYaml(kind, record), options);
  }

  async deleteLibraryRecord(
    kind: "media" | "folders",
    id: string,
    sidecars: string[] = [],
    options: CommitOptions = {},
  ): Promise<SaveResult> {
    this.assertId(id);
    const path = this.recordFile(kind, id);
    let previous: string | undefined;
    try {
      previous = await readText(path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const staged: { original: string; aside: string }[] = [];
    try {
      for (const original of sidecars) {
        const aside = `${original}.${process.pid}.${randomBytes(8).toString("hex")}.rollback`;
        try {
          await rename(original, aside);
          staged.push({ original, aside });
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        }
      }
      await unlink(path).catch((err) => {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      });
      this.bumpListingCache();
      let snapshot: SnapshotRef | undefined;
      if (options.rebuild !== false) snapshot = (await this.rebuild()).snapshot;
      await Promise.all(staged.map(({ aside }) => unlink(aside).catch(() => undefined)));
      return {
        historyAppended: false,
        historyCount: 0,
        ...(snapshot ? { snapshot } : {}),
      };
    } catch (err) {
      if (previous !== undefined) await writeTextAtomic(path, previous).catch(() => undefined);
      for (const { original, aside } of staged.reverse()) {
        await rename(aside, original).catch(() => undefined);
      }
      throw err;
    }
  }

  async writeRaw(kind: RecordKind | "site" | "nav", id: string, raw: string): Promise<SaveResult> {
    const text = normalizeRaw(raw);
    if (kind === "site") {
      const data = fromYaml<unknown>(text);
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("Site file must be a YAML mapping.");
      }
      validateAuthoredRecord("site", id, data);
      const { snapshot } = await this.commitText(this.siteFile(), text);
      return { historyAppended: false, historyCount: 0, ...(snapshot ? { snapshot } : {}) };
    }
    if (kind === "nav") {
      const data = await this.navWithBlogSources(fromYaml(text));
      validateAuthoredRecord("nav", id, data);
      const { snapshot } = await this.commitText(this.navFile(), toYaml(data));
      return { historyAppended: false, historyCount: 0, ...(snapshot ? { snapshot } : {}) };
    }
    this.assertId(id);
    const parsed = yamlToRecord(kind, text);
    if (parsed.id === undefined || String(parsed.id) !== id) {
      throw new Error(`Raw file must include id: ${id}.`);
    }
    const data = dropPrivateTitle(kind, parsed);
    if (kind === "content") {
      const record = await this.finalizeContent(id, { ...data, id });
      if (record.published === false) await this.assertRemovable(id, "unpublish");
      validateAuthoredRecord(kind, id, record);
      const createdIndex = await this.ensureBlogIndex(record);
      const previousTitle = await this.readContentTitle(id).catch(() => "");
      try {
        const saved = await this.commitRecord(kind, id, recordToYaml(kind, record));
        const nextTitle = typeof record.title === "string" ? record.title : "";
        await this.syncNavPageTitle(id, previousTitle, nextTitle);
        return saved;
      } catch (err) {
        if (createdIndex) await this.removeRecord("content", createdIndex);
        throw err;
      }
    }
    validateAuthoredRecord(kind, id, { ...data, id });
    const body = Object.prototype.hasOwnProperty.call(parsed, "title") && !Object.prototype.hasOwnProperty.call(data, "title")
      ? recordToYaml(kind, { ...data, id })
      : text;
    return this.commitRecord(kind, id, body);
  }

  async pageHistory(id: string): Promise<HistorySummary[]> {
    this.assertId(id);
    return listPageHistory(pageHistoryPath(dirname(this.historyDir), id));
  }

  async pageHistoryEntry(id: string, index: number): Promise<HistoryEntry | undefined> {
    this.assertId(id);
    return readPageHistoryEntry(pageHistoryPath(dirname(this.historyDir), id), index);
  }

  async publishedSnapshot(): Promise<SnapshotRef | undefined> {
    if (!this.flattenOut) return undefined;
    try {
      const parsed = JSON.parse(
        await readText(join(dirname(this.flattenOut), SITE_REVISION_FILE)),
      ) as { hash?: unknown; file?: unknown };
      if (typeof parsed.hash === "string" && typeof parsed.file === "string") {
        return { hash: parsed.hash, file: parsed.file };
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  async readSite(): Promise<Record<string, unknown>> {
    return fromYaml<Record<string, unknown>>(await readText(this.siteFile()));
  }

  async writeSite(data: Record<string, unknown>): Promise<SaveResult> {
    validateAuthoredRecord("site", typeof data.id === "string" ? data.id : "site", data);
    const saved = await this.commitText(this.siteFile(), toYaml(data));
    await this.sweepPageHistory(retentionFromSite(data));
    return { historyAppended: false, historyCount: 0, ...outputFields(saved) };
  }

  async readNav(): Promise<unknown> {
    return fromYaml(await readText(this.navFile()));
  }

  private async readContentTitle(id: string): Promise<string> {
    const record = (await this.read("content", id)) as AuthoredPage;
    return typeof record.title === "string" ? record.title : "";
  }

  private async syncNavPageTitle(pageId: string, previousTitle: string, nextTitle: string): Promise<void> {
    if (previousTitle.trim() === nextTitle.trim()) return;
    try {
      const nav = await this.readNav();
      if (!Array.isArray(nav)) return;
      const { nav: nextNav, changed } = rewriteNavPageTitle(
        nav as NavEntry[],
        pageId,
        previousTitle,
        nextTitle,
      );
      if (!changed) return;
      await this.commitText(this.navFile(), toYaml(nextNav), { rebuild: false });
    } catch {
      // nav.yaml is optional until the author adds one
    }
  }

  async writeNav(data: unknown): Promise<SaveResult> {
    const stamped = await this.navWithBlogSources(data);
    validateAuthoredRecord("nav", "nav", stamped);
    const saved = await this.commitText(this.navFile(), toYaml(stamped));
    return { historyAppended: false, historyCount: 0, ...outputFields(saved) };
  }

  async rebuild(): Promise<{
    doc?: SiteDocument;
    snapshot?: SnapshotRef;
  }> {
    const doc = await this.loadReadyDocument();
    if (!doc) return {};
    const siteRoot = dirname(this.recordsDir);
    const withDatasets = await embedDatasetsInDocument(siteRoot, doc);
    const outputs = await this.writeOutputs(withDatasets);
    return { doc: withDatasets, ...outputs };
  }

  /**
   * Write `publish/` from the current records. Does not refresh the preview.
   * When the site names `publishTo`, replace the files in that directory afterwards.
   * One publish runs at a time in this process.
   */
  async publish(): Promise<{ doc?: SiteDocument; dist: DistReport; installed?: string }> {
    if (this.publishing) throw new Error("A publish is already running.");
    this.publishing = true;
    try {
      if (!this.dist) throw new Error("No publish directory configured.");
      const doc = await this.loadReadyDocument();
      if (!doc) throw new Error("Nothing to publish yet. This site needs a layout and at least one page.");
      const siteRoot = dirname(this.recordsDir);
      const withDatasets = await embedDatasetsInDocument(siteRoot, doc);
      const { emitDist } = await import("./dist.js");
      const dist = await emitDist(withDatasets, this.dist);
      const publishTo = withDatasets.site.publishTo?.trim();
      if (!publishTo) return { doc: withDatasets, dist };
      const installed = await installPublish(this.dist.publishDir, publishTo, dirname(this.dist.publishDir));
      return { doc: withDatasets, dist, installed };
    } finally {
      this.publishing = false;
    }
  }

  async publishPageIds(
    pageIds: string[],
    options: { install?: boolean; heroAssetId?: string } = {},
  ): Promise<{ paths: string[]; installed?: string }> {
    if (this.publishing) throw new Error("A publish is already running.");
    this.publishing = true;
    try {
      if (!this.dist) throw new Error("No publish directory configured.");
      const ids = [...new Set(pageIds.map((id) => id.trim()).filter(Boolean))];
      if (!ids.length) throw new Error("Choose at least one page to publish.");
      const doc = await this.loadReadyDocument();
      if (!doc) throw new Error("Nothing to publish yet. This site needs a layout and at least one page.");
      const siteRoot = dirname(this.recordsDir);
      const withDatasets = await embedDatasetsInDocument(siteRoot, doc);
      const { emitSelectedPages } = await import("./dist.js");
      const heroAssetIds = options.heroAssetId?.trim() ? [options.heroAssetId.trim()] : [];
      const report = await emitSelectedPages(withDatasets, this.dist, ids, { heroAssetIds });
      const publishTo = withDatasets.site.publishTo?.trim();
      if (!options.install || !publishTo) return { paths: report.paths };
      const { installPublishedPaths } = await import("./install-publish.js");
      const installed = await installPublishedPaths(
        this.dist.publishDir,
        publishTo,
        report.paths,
        dirname(this.dist.publishDir),
      );
      return { paths: report.paths, installed };
    } finally {
      this.publishing = false;
    }
  }

  /** Blogs whose index page already has HTML in `publish/`. */
  async publishedBlogIds(): Promise<string[]> {
    if (!this.dist) return [];
    const doc = await this.tryDocument();
    if (!doc) return [];
    const { blogIdsWithPublishedIndex } = await import("./quick-blog-publish.js");
    return blogIdsWithPublishedIndex(doc, this.dist.publishDir);
  }

  /**
   * Add one saved article to the live blog. The blog and index HTML already in
   * `publish/` gain a single card. Other saved articles are not published.
   */
  async publishQuickBlog(
    articleId: string,
    blogId: string,
    options: { heroAssetId?: string } = {},
  ): Promise<{ paths: string[]; installed?: string }> {
    if (this.publishing) throw new Error("A publish is already running.");
    this.publishing = true;
    try {
      if (!this.dist) throw new Error("No publish directory configured.");
      const article = articleId.trim();
      const blog = blogId.trim();
      if (!article || !blog) throw new Error("Choose an article and a blog.");
      const doc = await this.loadReadyDocument();
      if (!doc) throw new Error("Nothing to publish yet. This site needs a layout and at least one page.");
      const publishTo = doc.site.publishTo?.trim();
      if (!publishTo) throw new Error("Set Publish to before QuickBlog can update the live site.");
      const siteRoot = dirname(this.recordsDir);
      const withDatasets = await embedDatasetsInDocument(siteRoot, doc);
      const { addQuickBlogArticle } = await import("./quick-blog-publish.js");
      const heroAssetIds = options.heroAssetId?.trim() ? [options.heroAssetId.trim()] : [];
      const report = await addQuickBlogArticle(withDatasets, this.dist, article, blog, { heroAssetIds });
      const { installPublishedPaths } = await import("./install-publish.js");
      const installed = await installPublishedPaths(
        this.dist.publishDir,
        publishTo,
        report.paths,
        dirname(this.dist.publishDir),
      );
      return { paths: report.paths, installed };
    } finally {
      this.publishing = false;
    }
  }

  async flatten(): Promise<SiteDocument | undefined> {
    return (await this.rebuild()).doc;
  }

  private async tryDocument(): Promise<SiteDocument | undefined> {
    try {
      return await this.loadReadyDocument();
    } catch {
      return undefined;
    }
  }

  async writeFromDocument(doc: SiteDocument): Promise<void> {
    const split = splitDocument(doc);
    await mkdir(this.recordsDir, { recursive: true });
    await writeTextAtomic(this.siteFile(), toYaml(split.site));
    await writeTextAtomic(this.navFile(), toYaml(split.nav));
    for (const kind of DOCUMENT_KINDS) {
      const dir = join(this.recordsDir, KIND_DIRS[kind]);
      await mkdir(dir, { recursive: true });
      const keep = new Set<string>();
      const records = split[kind];
      const order: string[] = [];
      for (const record of records) {
        keep.add(record.id);
        order.push(record.id);
        await writeTextAtomic(this.recordFile(kind, record.id), toYaml(record));
      }
      await writeTextAtomic(this.orderFile(kind), toYaml(order));
      for (const id of await this.listIds(kind)) {
        if (!keep.has(id)) await unlink(this.recordFile(kind, id)).catch(() => undefined);
      }
    }
    await this.flatten();
  }

  private async commitRecord(
    kind: RecordKind,
    id: string,
    nextText: string,
    options: CommitOptions = {},
  ): Promise<SaveResult> {
    const saved = await this.commitText(this.recordFile(kind, id), nextText, options);
    await this.ensureOrdered(kind, id);
    const historyAppended = await this.maybeAppendHistory(kind, id, saved.previous, nextText);
    if (historyAppended) await this.pruneHistoryFor(id);
    const historyCount = kind === "content" ? (await this.pageHistory(id)).length : 0;
    return { historyAppended, historyCount, ...outputFields(saved) };
  }

  /**
   * Replace a file, then refresh the preview. A snapshot failure restores the
   * previous bytes (or removes a file that did not exist) so a bad edit is not
   * what the snapshot cache names. `publish/` is left as it was.
   */
  private async commitText(
    path: string,
    nextText: string,
    options: CommitOptions = {},
  ): Promise<{ snapshot?: SnapshotRef; previous?: string }> {
    let previous: string | undefined;
    try {
      previous = await readText(path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    await writeTextAtomic(path, nextText);
    this.bumpListingCache();
    if (options.rebuild === false) return { previous };
    try {
      const rebuilt = await this.rebuild();
      return { ...(rebuilt.snapshot ? { snapshot: rebuilt.snapshot } : {}), previous };
    } catch (err) {
      if (previous === undefined) await unlink(path).catch(() => undefined);
      else await writeTextAtomic(path, previous);
      throw err;
    }
  }

  private async maybeAppendHistory(
    kind: RecordKind,
    id: string,
    previous: string | undefined,
    nextText: string,
  ): Promise<boolean> {
    if (kind !== "content" || previous === undefined || previous === nextText) return false;
    await appendPageHistory(pageHistoryPath(dirname(this.historyDir), id), previous, await this.schemaVersion());
    return true;
  }

  private historyFile(id: string): string {
    return pageHistoryPath(dirname(this.historyDir), id);
  }

  private async pruneHistoryFor(id: string): Promise<void> {
    let retention: HistoryRetention = {};
    try {
      retention = retentionFromSite(await this.readSite());
    } catch {
      return;
    }
    await prunePageHistory(this.historyFile(id), retention);
  }

  /** Apply retention to every content history file. No-op when both limits are unset. */
  private async sweepPageHistory(retention: HistoryRetention): Promise<void> {
    if (retention.maxEntries === undefined && retention.maxAgeDays === undefined) return;
    const dir = join(this.historyDir, "content");
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      throw err;
    }
    for (const name of names) {
      if (!name.endsWith(".history")) continue;
      await prunePageHistory(join(dir, name), retention);
    }
  }

  private async writeOutputs(doc: SiteDocument): Promise<{ snapshot?: SnapshotRef }> {
    if (!this.flattenOut) return {};
    const snapshot = await writeSnapshotFiles(this.flattenOut, documentBody(doc));
    // preview/data/site.json → preview/search-index.json; otherwise beside the snapshot file.
    const dataDir = dirname(this.flattenOut);
    const siteRoot = /[/\\]data$/i.test(dataDir) ? dirname(dataDir) : dataDir;
    await writeTextAtomic(join(siteRoot, "search-index.json"), searchIndexJson(doc));
    return { snapshot };
  }

  private async loadReadyDocument(): Promise<SiteDocument | undefined> {
    if (!(await this.hasSiteFile())) return undefined;
    if (!(await this.listIds("layouts")).length || !(await this.listIds("content")).length) {
      return undefined;
    }
    return assembleDocument(await this.loadParts());
  }

  private async ensureOrdered(kind: RecordKind, id: string): Promise<void> {
    const ids = await this.readOrder(kind);
    if (ids.includes(id)) return;
    const listed = await this.listIds(kind);
    await writeTextAtomic(this.orderFile(kind), toYaml(listed));
  }

  private siteFile(): string {
    return join(this.recordsDir, "site.yaml");
  }

  private navFile(): string {
    return join(this.recordsDir, "nav.yaml");
  }

  private recordFile(kind: RecordKind, id: string): string {
    return join(this.recordsDir, KIND_DIRS[kind], `${id}.yaml`);
  }

  private async hasSiteFile(): Promise<boolean> {
    try {
      await readText(this.siteFile());
      return true;
    } catch {
      return false;
    }
  }

  private async listIds(kind: RecordKind): Promise<string[]> {
    try {
      const dir = join(this.recordsDir, KIND_DIRS[kind]);
      const names = await readdir(dir);
      const found = names
        .filter((name) => name.endsWith(".yaml"))
        .map((name) => name.slice(0, -5))
        .filter(isRecordId);
      const ordered = await this.readOrder(kind);
      if (!ordered.length) return found.sort();
      const rest = found.filter((id) => !ordered.includes(id)).sort();
      return [...ordered.filter((id) => found.includes(id)), ...rest];
    } catch {
      return [];
    }
  }

  private async readOrder(kind: RecordKind): Promise<string[]> {
    try {
      const parsed = fromYaml<unknown>(await readText(this.orderFile(kind)));
      return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string" && isRecordId(id)) : [];
    } catch {
      return [];
    }
  }

  private orderFile(kind: RecordKind): string {
    return join(this.recordsDir, KIND_DIRS[kind], "_order.yaml");
  }

  private async loadParts(): Promise<LoadedSite> {
    const site = fromYaml<LoadedSite["site"]>(await readText(this.siteFile()));
    let nav: LoadedSite["nav"] = [];
    try {
      const parsed = fromYaml<LoadedSite["nav"]>(await readText(this.navFile()));
      nav = Array.isArray(parsed) ? parsed : [];
    } catch {
      nav = [];
    }
    return {
      site,
      nav,
      content: await this.loadKind("content"),
      items: await this.loadKind("items"),
      layouts: await this.loadKind("layouts"),
      bindings: await this.loadKind("bindings"),
      types: await this.loadKind("types"),
      media: await this.loadKind("media"),
      folders: await this.loadKind("folders"),
      runtimeModules: await this.loadKind("runtimeModules"),
    };
  }

  private async loadKind<T>(kind: RecordKind): Promise<T[]> {
    const ids = await this.listIds(kind);
    const rows: T[] = [];
    for (const id of ids) {
      rows.push((await this.read(kind, id)) as T);
    }
    return rows;
  }

  private assertId(id: string): void {
    if (!isRecordId(id)) throw new Error(`Invalid record id "${id}".`);
  }

  /**
   * Articles belong to a blog. A blog gains its index.
   * The check runs against the site as it would be after this save.
   */
  private async finalizeContent(id: string, record: Record<string, unknown>): Promise<Record<string, unknown>> {
    const next: Record<string, unknown> = { ...record, id };
    delete next.slug;
    delete next.showInNav;
    const type = record.type;
    if (type !== "article" && type !== "blog" && type !== "blog-index") return next;
    if (type === "article") {
      delete next.includes;
      delete next.masterLayoutId;
      delete next.templateId;
      delete next.locked;
      const parentId = typeof next.parentId === "string" ? next.parentId.trim() : "";
      if (!parentId) throw new Error("An article must belong to a blog.");
      next.parentId = parentId;
      const fields = stringFields(next.fields);
      delete fields.tenant;
      const date = fields.date?.trim() ?? "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error("An article date must be a calendar day, YYYY-MM-DD.");
      }
      fields.date = date;
      for (const key of ["author", "precis", "hero"]) {
        const value = fields[key]?.trim() ?? "";
        if (value) fields[key] = value;
        else delete fields[key];
      }
      next.fields = fields;
    }
    if (type === "blog") {
      const rawFields = next.fields;
      const showIndex =
        rawFields && typeof rawFields === "object" && !Array.isArray(rawFields)
          ? (rawFields as Record<string, unknown>).showIndexInNav
          : undefined;
      const fields = stringFields(next.fields);
      if (showIndex === true || showIndex === "true") fields.showIndexInNav = "true";
      else delete fields.showIndexInNav;
      delete fields.tenant;
      const pageSize = fields.pageSize?.trim() ?? "";
      if (pageSize) fields.pageSize = pageSize;
      else delete fields.pageSize;
      const heroStyle = fields.heroStyle?.trim() ?? "";
      if (heroStyle) fields.heroStyle = heroStyle;
      else delete fields.heroStyle;
      const heroWidth = fields.heroWidth?.trim() ?? "";
      if (heroWidth) fields.heroWidth = heroWidth;
      else delete fields.heroWidth;
      next.fields = fields;
    }
    if (type === "blog-index") {
      delete next.includes;
      delete next.masterLayoutId;
    }
    const others = (await this.contentRecords()).filter((page) => page.id !== id);
    const projected = [...others, next as AuthoredPage];
    placeArticles(projected.map((page) => authoredPageToPage(page)));
    return next;
  }

  private async contentRecords(): Promise<AuthoredPage[]> {
    const rows: AuthoredPage[] = [];
    for (const id of await this.listIds("content")) {
      rows.push((await this.read("content", id)) as AuthoredPage);
    }
    return rows;
  }

  /** Create the index page when a blog is saved and it does not have one yet. */
  private async ensureBlogIndex(record: Record<string, unknown>): Promise<string | undefined> {
    if (record.type !== "blog" || typeof record.id !== "string") return undefined;
    const pages = await this.contentRecords();
    const indexId = `${record.id}-index`;
    if (pages.some((page) => page.id === indexId)) return undefined;
    if (pages.some((page) => page.type === "blog-index" && page.parentId === record.id)) return undefined;
    if (!isRecordId(indexId)) throw new Error("This blog id cannot have an index filename.");
    if (pages.some((page) => page.id === indexId)) {
      throw new Error(`Cannot create index ${indexId}: that page already exists.`);
    }
    const index = {
      id: indexId,
      title: "Index",
      parentId: record.id,
      type: "blog-index",
    };
    await this.commitRecord("content", indexId, recordToYaml("content", index), { rebuild: false });
    return indexId;
  }

  private async removeRecord(kind: RecordKind, id: string): Promise<void> {
    await unlink(this.recordFile(kind, id)).catch(() => undefined);
    if (kind === "content") {
      await unlink(pageHistoryPath(dirname(this.historyDir), id)).catch(() => undefined);
    }
    const order = (await this.readOrder(kind)).filter((item) => item !== id);
    await writeTextAtomic(this.orderFile(kind), toYaml(order));
    this.bumpListingCache();
  }

  private async navWithBlogSources(data: unknown): Promise<unknown> {
    if (!Array.isArray(data)) return data;
    const blogIds = new Set<string>();
    for (const page of await this.contentRecords()) {
      if (page.type === "blog") blogIds.add(page.id);
    }
    return markBlogLinks(data as NavEntry[], blogIds);
  }

  /**
   * Home, and any page that is still another page's parent, stays.
   * `unpublish` is a save that sets `published: false`. `delete` removes the file.
   */
  private async assertRemovable(id: string, action: "unpublish" | "delete"): Promise<void> {
    const site = await this.readSite();
    const home = typeof site.homePageId === "string" ? site.homePageId : "";
    if (id === home) {
      throw new Error(action === "delete" ? "The home page cannot be deleted." : "The home page cannot be unpublished.");
    }
    const children = (await this.contentRecords()).filter((page) => page.id !== id && page.parentId === id);
    if (!children.length) return;
    const names = children.map((page) => page.id).join(", ");
    throw new Error(
      action === "delete" ? `Delete the child pages first: ${names}.` : `Unpublish the child pages first: ${names}.`,
    );
  }

  /** Rename a library folder id and rewrite references. Does not rebuild. */
  async renameLibraryFolderId(from: string, to: string): Promise<void> {
    this.assertId(from);
    this.assertId(to);
    if (from === to) return;
    if (isSystemLibraryFolder(from)) throw new Error("System folders cannot be moved or renamed.");
    if (isSystemLibraryFolder(to)) throw new Error(`Folder "${to}" is reserved.`);
    const record = await this.read("folders", from);
    const folderIds = await this.listIds("folders");
    if (folderIds.includes(to)) throw new Error(`Folder "${to}" already exists.`);

    await this.commitRecord("folders", to, recordToYaml("folders", { ...record, id: to }), { rebuild: false });

    for (const folderId of folderIds) {
      if (folderId === from) continue;
      const row = await this.read("folders", folderId);
      if (row.parentId !== from) continue;
      await this.writeLibraryRecord("folders", folderId, { ...row, parentId: to }, { rebuild: false });
    }

    for (const mediaId of await this.listIds("media")) {
      const row = await this.read("media", mediaId);
      if (row.folderId !== from) continue;
      await this.writeLibraryRecord("media", mediaId, { ...row, folderId: to }, { rebuild: false });
    }

    for (const kind of ["bindings", "content", "layouts", "items", "templates"] as const) {
      for (const recordId of await this.listIds(kind)) {
        const row = await this.read(kind, recordId);
        const { value, changed } = rewriteLibraryFolderRefs(row, from, to);
        if (!changed) continue;
        await this.commitRecord(
          kind,
          recordId,
          recordToYaml(kind, { ...(value as Record<string, unknown>), id: recordId }),
          { rebuild: false },
        );
      }
    }

    await this.removeRecord("folders", from);
  }

  private async bindingUsers(bindingId: string): Promise<string[]> {
    const users: string[] = [];
    for (const kind of ["content", "items", "templates", "layouts"] as const) {
      for (const recordId of await this.listIds(kind)) {
        const record = await this.read(kind, recordId);
        if (recordUsesBinding(record, bindingId)) users.push(recordId);
      }
    }
    return users;
  }

  /** Copy a record to a new id. Content pages and articles only; not blogs or the home page. */
  async duplicateRecord(kind: RecordKind, fromId: string, toId: string): Promise<void> {
    this.assertId(fromId);
    this.assertId(toId);
    if (fromId === toId) throw new Error("Choose a different id.");
    const existing = await this.listIds(kind);
    if (existing.includes(toId)) throw new Error(`A record with id ${toId} already exists.`);
    if (kind === "content") {
      const source = (await this.read("content", fromId)) as AuthoredPage;
      if (source.type === "blog" || source.type === "blog-index") {
        throw new Error("Blogs cannot be duplicated here.");
      }
      const site = await this.readSite();
      if (site.homePageId === fromId) throw new Error("The home page cannot be duplicated.");
      const next: Record<string, unknown> = structuredClone(source);
      next.id = toId;
      next.published = false;
      if (typeof next.title === "string" && next.title.trim()) {
        next.title = `${next.title.trim()} (copy)`;
      }
      await this.write("content", toId, next);
      return;
    }
    const source = await this.read(kind, fromId);
    await this.write(kind, toId, { ...source, id: toId });
  }

  /** Refused while a page or layout still inserts the binding. */
  async deleteRuntimeModule(id: string): Promise<void> {
    this.assertId(id);
    await this.read("runtimeModules", id);
    await this.removeRecord("runtimeModules", id);
  }

  async deleteBinding(id: string): Promise<void> {
    this.assertId(id);
    await this.read("bindings", id);
    const users = await this.bindingUsers(id);
    if (users.length) {
      throw new Error(`Binding ${id} is still used by ${users.join(", ")}.`);
    }
    await this.removeRecord("bindings", id);
    await this.rebuild();
  }

  /** Refused while a page, layout, template, or binding still names the item. */
  async deleteItem(id: string): Promise<void> {
    this.assertId(id);
    await this.read("items", id);
    const users = await this.itemUsers(id);
    if (users.length) throw new Error(`Item ${id} is still used by ${users.join(", ")}.`);
    await this.removeRecord("items", id);
    await this.rebuild();
  }

  /** Refused while a type, site default, frame, or resolved page layout still names the layout. */
  async deleteLayout(id: string): Promise<void> {
    this.assertId(id);
    await this.read("layouts", id);
    const users = await this.layoutUsers(id);
    if (users.length) throw new Error(`Layout ${id} is still used by ${users.join(", ")}.`);
    await this.removeRecord("layouts", id);
    await this.rebuild();
  }

  /** Refused while a page or binding still selects the type. */
  async deleteType(id: string): Promise<void> {
    this.assertId(id);
    await this.read("types", id);
    const users = await this.typeUsers(id);
    if (users.length) throw new Error(`Type ${id} is still used by ${users.join(", ")}.`);
    await this.removeRecord("types", id);
    await this.rebuild();
  }

  /** Rename an item file and every include or binding that names it. */
  async renameItem(id: string, nextId: string): Promise<void> {
    this.assertId(id);
    if (!isRecordId(nextId)) throw new Error(`Invalid record id "${nextId}".`);
    if (nextId === id) return;
    const record = await this.read("items", id);
    const existing = await this.listIds("items");
    if (existing.includes(nextId)) throw new Error(`Item ${nextId} already exists.`);
    await this.commitRecord("items", nextId, recordToYaml("items", { ...record, id: nextId }), { rebuild: false });
    await this.rewriteItemId(id, nextId);
    await this.removeRecord("items", id);
    await this.rebuild();
  }

  private async layoutUsers(id: string): Promise<string[]> {
    const users: string[] = [];
    const site = await this.readSite();
    if (site.defaultLayoutId === id) users.push("site default layout");
    if (site.masterLayoutId === id) users.push("site master frame");
    for (const typeId of await this.listIds("types")) {
      const row = await this.read("types", typeId);
      if (row.layoutId === id) users.push(`type ${typeId}`);
    }
    const doc = await this.tryDocument();
    if (!doc) return users;
    for (const page of doc.pages) {
      if (page.masterLayoutId === id) users.push(page.id);
      if (resolvePageProfile(doc, page).layoutId === id) users.push(page.id);
      const master = resolveMasterLayout(doc, page).layoutId;
      if (master === id) users.push(page.id);
    }
    return [...new Set(users)];
  }

  private async typeUsers(id: string): Promise<string[]> {
    const users: string[] = [];
    for (const page of await this.contentRecords()) {
      if (page.type === id) users.push(page.id);
    }
    for (const bindingId of await this.listIds("bindings")) {
      const binding = await this.read("bindings", bindingId);
      const props = binding.props;
      if (!props || typeof props !== "object" || Array.isArray(props)) continue;
      const types = (props as Record<string, unknown>).types;
      if (Array.isArray(types) && types.includes(id)) users.push(bindingId);
    }
    return users;
  }

  private async itemUsers(id: string): Promise<string[]> {
    const users: string[] = [];
    for (const page of await this.contentRecords()) {
      if (page.includes?.includes(id)) users.push(page.id);
    }
    for (const kind of ["layouts", "templates"] as const) {
      for (const recordId of await this.listIds(kind)) {
        const record = await this.read(kind, recordId);
        if (Array.isArray(record.includes) && record.includes.includes(id)) users.push(recordId);
      }
    }
    for (const recordId of await this.listIds("bindings")) {
      const record = await this.read("bindings", recordId);
      if (record.itemId === id) users.push(recordId);
    }
    return users;
  }

  private async rewriteItemId(id: string, nextId: string): Promise<void> {
    for (const page of await this.contentRecords()) {
      if (!page.includes?.includes(id)) continue;
      const includes = page.includes.map((item) => (item === id ? nextId : item));
      await this.commitRecord("content", page.id, recordToYaml("content", { ...page, includes }), { rebuild: false });
    }
    for (const kind of ["layouts", "templates"] as const) {
      for (const recordId of await this.listIds(kind)) {
        const record = await this.read(kind, recordId);
        if (!Array.isArray(record.includes) || !record.includes.includes(id)) continue;
        const includes = record.includes.map((item) => (item === id ? nextId : item));
        await this.commitRecord(kind, recordId, recordToYaml(kind, { ...record, id: recordId, includes }), { rebuild: false });
      }
    }
    for (const recordId of await this.listIds("bindings")) {
      const record = await this.read("bindings", recordId);
      if (record.itemId !== id) continue;
      await this.commitRecord("bindings", recordId, recordToYaml("bindings", { ...record, id: recordId, itemId: nextId }), {
        rebuild: false,
      });
    }
  }

  /** Drop a content page, its history, and nav rows that name it. */
  async deleteContent(id: string): Promise<void> {
    this.assertId(id);
    await this.read("content", id);
    await this.assertRemovable(id, "delete");
    const nav = await this.readNav();
    if (Array.isArray(nav)) {
      await this.commitText(this.navFile(), toYaml(stripNavId(nav, id)), { rebuild: false });
    }
    await this.removeRecord("content", id);
    await this.rebuild();
  }

  /** Refused while articles still belong to this blog. Removes the blog index with the blog. */
  async deleteBlog(id: string): Promise<void> {
    this.assertId(id);
    const record = (await this.read("content", id)) as AuthoredPage;
    if (record.type !== "blog") throw new Error(`${id} is not a blog.`);
    const site = await this.readSite();
    const home = typeof site.homePageId === "string" ? site.homePageId : "";
    if (id === home) throw new Error("The home page cannot be deleted.");
    const pages = await this.contentRecords();
    const articles = pages.filter((page) => page.type === "article" && page.parentId === id);
    if (articles.length) {
      const names = articles.map((page) => page.id).join(", ");
      throw new Error(`Delete the articles first, or use cascade delete: ${names}.`);
    }
    const index = pages.find((page) => page.type === "blog-index" && page.parentId === id);
    if (index) await this.removeRecord("content", index.id);
    try {
      const nav = await this.readNav();
      if (Array.isArray(nav)) {
        await this.commitText(this.navFile(), toYaml(stripNavId(nav, id)), { rebuild: false });
      }
    } catch {
      // nav.yaml is optional until the author adds one
    }
    await this.removeRecord("content", id);
    await this.rebuild();
  }

  /**
   * Remove the blog, its index, every article that belongs to it, their history,
   * and the nav row for that blog. Library files stay.
   */
  async cascadeBlog(id: string): Promise<void> {
    this.assertId(id);
    const record = (await this.read("content", id)) as AuthoredPage;
    if (record.type !== "blog") throw new Error(`${id} is not a blog.`);
    const pages = await this.contentRecords();
    const articles = pages.filter((page) => page.type === "article" && page.parentId === id);
    const index = pages.find((page) => page.type === "blog-index" && page.parentId === id);
    for (const page of [...articles, ...(index ? [index] : []), record]) {
      await this.removeRecord("content", page.id);
    }
    const nav = await this.readNav();
    if (Array.isArray(nav)) {
      await this.commitText(this.navFile(), toYaml(stripNavId(nav, id)), { rebuild: false });
    }
    await this.rebuild();
  }

  /** Rename a content page or article and rewrite structured references. */
  async renameContent(id: string, nextId: string): Promise<void> {
    this.assertId(id);
    if (!isRecordId(nextId)) throw new Error(`Invalid record id "${nextId}".`);
    if (nextId === id) return;
    const record = (await this.read("content", id)) as AuthoredPage;
    if (record.type === "blog-index") {
      throw new Error("Rename the blog instead of its index.");
    }
    if (record.type === "blog") {
      await this.renameBlog(id, nextId);
      return;
    }
    const existing = await this.listIds("content");
    if (existing.includes(nextId)) throw new Error(`Page ${nextId} already exists.`);
    await this.rewriteContentReferences(id, nextId);
    await this.moveContentRecord(id, nextId, { ...record, id: nextId });
    await this.rebuild();
  }

  /** Rename a blog, its index, child articles' parentId, and nav references. */
  async renameBlog(id: string, nextId: string): Promise<void> {
    this.assertId(id);
    if (!isRecordId(nextId)) throw new Error(`Invalid record id "${nextId}".`);
    if (nextId === id) return;
    const record = (await this.read("content", id)) as AuthoredPage;
    if (record.type !== "blog") throw new Error(`${id} is not a blog.`);
    const existing = await this.listIds("content");
    if (existing.includes(nextId)) throw new Error(`Blog ${nextId} already exists.`);
    const nextIndexId = `${nextId}-index`;
    if (existing.includes(nextIndexId) && nextIndexId !== `${id}-index`) {
      throw new Error(`Page ${nextIndexId} already exists.`);
    }
    const pages = await this.contentRecords();
    const index = pages.find((page) => page.type === "blog-index" && page.parentId === id);
    for (const page of pages) {
      if (page.type === "article" && page.parentId === id) {
        await this.commitRecord(
          "content",
          page.id,
          recordToYaml("content", { ...page, parentId: nextId }),
          { rebuild: false },
        );
      }
    }
    await this.rewriteContentReferences(id, nextId);
    await this.moveContentRecord(id, nextId, { ...record, id: nextId });
    if (index) {
      const nextIndex = { ...index, id: nextIndexId, parentId: nextId };
      await this.moveContentRecord(index.id, nextIndexId, nextIndex);
    }
    await this.rebuild();
  }

  private async rewriteContentReferences(from: string, to: string): Promise<void> {
    for (const page of await this.contentRecords()) {
      if (page.id === from) continue;
      let next = page;
      let dirty = false;
      if (page.parentId === from && page.type !== "blog-index") {
        next = { ...next, parentId: to };
        dirty = true;
      }
      const zones = rewriteZonesPageRefs(next.zones, from, to);
      if (zones.changed) {
        next = { ...next, zones: zones.zones };
        dirty = true;
      }
      if (dirty) {
        await this.commitRecord("content", page.id, recordToYaml("content", next), { rebuild: false });
      }
    }
    for (const id of await this.listIds("items")) {
      const item = (await this.read("items", id)) as AuthoredItem;
      const zones = rewriteZonesPageRefs(item.zones, from, to);
      if (zones.changed) {
        await this.commitRecord(
          "items",
          id,
          recordToYaml("items", { ...item, zones: zones.zones }),
          { rebuild: false },
        );
      }
    }
    for (const id of await this.listIds("bindings")) {
      const binding = await this.read("bindings", id);
      if (!binding.props || typeof binding.props !== "object") continue;
      const props = rewritePageIdProps(binding.props, from, to);
      if (!props.changed) continue;
      await this.commitRecord(
        "bindings",
        id,
        recordToYaml("bindings", { ...binding, id, props: props.value }),
        { rebuild: false },
      );
    }
    const site = await this.readSite();
    if (site.homePageId === from) {
      await this.commitText(this.siteFile(), toYaml({ ...site, homePageId: to }), { rebuild: false });
    }
    try {
      const nav = await this.readNav();
      if (Array.isArray(nav)) {
        await this.commitText(this.navFile(), toYaml(rewriteNavId(nav, from, to)), { rebuild: false });
      }
    } catch {
      // nav.yaml is optional until the author adds one
    }
  }

  private async moveContentRecord(from: string, to: string, record: AuthoredPage): Promise<void> {
    if (from === to) return;
    delete (record as Record<string, unknown>).showInNav;
    const order = await this.readOrder("content");
    const idx = order.indexOf(from);
    if (idx >= 0) order[idx] = to;
    else if (!order.includes(to)) order.push(to);
    const seen = new Set<string>();
    const nextOrder = order.filter((item) => {
      if (item === from) return false;
      if (seen.has(item)) return false;
      seen.add(item);
      return true;
    });
    if (!seen.has(to)) nextOrder.push(to);
    await writeTextAtomic(this.orderFile("content"), toYaml(nextOrder));

    await this.commitRecord("content", to, recordToYaml("content", record), { rebuild: false });
    const historyDir = dirname(this.historyDir);
    const historyFrom = pageHistoryPath(historyDir, from);
    const historyTo = pageHistoryPath(historyDir, to);
    await rename(historyFrom, historyTo).catch(() => undefined);
    await unlink(this.recordFile("content", from)).catch(() => undefined);
  }
}

function stringFields(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") out[key] = item;
    else if (typeof item === "number" && Number.isFinite(item)) out[key] = String(item);
  }
  return out;
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function rewriteNavId(entries: unknown[], from: string, to: string): unknown[] {
  const out: unknown[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      out.push(entry);
      continue;
    }
    const row = entry as Record<string, unknown>;
    const next: Record<string, unknown> = { ...row, ...(row.id === from ? { id: to } : {}) };
    if (Array.isArray(row.children)) next.children = rewriteNavId(row.children, from, to);
    out.push(next);
  }
  return out;
}

function stripNavId(entries: unknown[], id: string): unknown[] {
  const out: unknown[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      out.push(entry);
      continue;
    }
    const row = entry as Record<string, unknown>;
    if (row.id === id) continue;
    const next = { ...row };
    if (Array.isArray(row.children)) next.children = stripNavId(row.children, id);
    out.push(next);
  }
  return out;
}

function documentBody(doc: SiteDocument): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

function outputFields(saved: { snapshot?: SnapshotRef }): Pick<SaveResult, "snapshot"> {
  return saved.snapshot ? { snapshot: saved.snapshot } : {};
}

function retentionFromSite(site: Record<string, unknown>): HistoryRetention {
  return {
    maxEntries: typeof site.historyMaxEntries === "number" ? site.historyMaxEntries : undefined,
    maxAgeDays: typeof site.historyMaxAgeDays === "number" ? site.historyMaxAgeDays : undefined,
  };
}

function normalizeRaw(raw: string): string {
  if (!raw.trim()) throw new Error("Raw file is empty.");
  return raw.endsWith("\n") ? raw : `${raw}\n`;
}
