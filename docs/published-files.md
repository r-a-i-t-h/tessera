# Published files

The folder a static host serves. Publish writes it to `$TESSERA_DATA/publish/`, and when `publishTo` is set, copies that tree into the live directory and replaces what was there. If the site directory is gone, this folder is what you have. The files it was built from are in [source-files.md](./source-files.md). How the two failure levels differ is in [operate.md](./operate.md).

Written against `SiteDocument.version` **2**. The writer is [apps/editor-api/src/site/dist.ts](../apps/editor-api/src/site/dist.ts). Page HTML comes from [packages/renderer/src/publish-pages.ts](../packages/renderer/src/publish-pages.ts).

A full publish writes one flavour. `site.delivery: snapshot` writes the snapshot. Any other value, including omitting `delivery`, writes pages. The preview under `preview/` is always a snapshot and is not the public site.

## How to tell them apart

**Pages.** `index.html` at the root is the home page, a finished document. Other pages are nested `index.html` files. `sitemap.xml` is present. There is no `data/site.<hash>.json`.

**Snapshot.** The only generated HTML file is `index.html`, and it is the shell: a mount (`#app`), stylesheet links, `./tessera.js`, and `<meta name="tessera-site" content="./data/site.<hash>.json">`. `data/site.json`, `data/site.<hash>.json`, and `data/rev.json` sit beside it.

`search-index.json`, the runtime scripts, skin CSS, `site.css`, `media/`, and referenced `runtime-modules/` appear in both.

## Pages tree

```text
publish/
  index.html                         home page
  {ancestor}/{id}/index.html         every other page
  sitemap.xml
  search-index.json
  tessera-pages.js
  tessera.js                         copied with the runtime; pages do not load it
  chunk-*.js                         shared runtime chunks, when the build emitted any
  skin/*.css
  site.css
  local.css                          when shell/local.css existed
  local/                             copy of shell/local/, when it existed
  media/<id>.<ext>
  runtime-modules/<id>.js | .mjs     modules a binding names
  img/                               not generated; left in place when already there
```

The path of a page is the chain of ancestor ids and its own id. The home page's id is not a segment. `events/fair/index.html` is the page whose id is `fair` and whose parent path is `events`. The canonical URL is `{origin}/{path}/` with a trailing slash, and `{origin}/` for the home page. `origin` is the site field, with one trailing slash removed.

`sitemap.xml` is a urlset of those canonical URLs and nothing else. The runtime does not read it. QuickBlog and a selective page publish do not rewrite it.

Links between pages are directory-relative and end with `/`. From `events/fair` the home page is `../../` and `events` is `../`. Assets use the same `../` prefix, so a nested page reaches `../../media/logo.png` and `../../tessera-pages.js`. An `http:` URL, a protocol-relative URL, a root-absolute URL, and a `#` fragment are left alone. A root-absolute `/media/...` path is rewritten to `./media/...` before that prefix is added.

The host must serve `index.html` for a directory. Cache headers for this tree are in [ARCHITECTURE.md](../ARCHITECTURE.md). HTML, `search-index.json`, JavaScript, CSS, and media keep stable names and need revalidation. Only a snapshot's `data/site.<hash>.json` is safe to cache as immutable.

## Snapshot tree

```text
publish/
  index.html                         shell, not a rendered page
  data/site.json                     flattened document, pretty-printed
  data/site.<20 hex>.json            the same bytes; this is what the browser fetches
  data/rev.json                      { "hash", "file" }
  search-index.json
  tessera.js                         loads the hashed JSON and renders into #app
  tessera-pages.js                   copied with the runtime; the shell loads tessera.js
  skin/  site.css  local.css  local/  media/  runtime-modules/
```

`hash` is the first 20 hex characters of the SHA-256 of the document text. `file` is `site.<hash>.json`. The shell's meta tag, `rev.json`, and the hashed filename are one set. Open tabs poll `data/rev.json` every five minutes and download a new document only when the hash changes. The browser stores a successful document in `localStorage` under the absolute URL of the hashed file.

Routing is the hash: `#pageId`, and `#pageId?q=` for search. The browser path stays on the folder that contains `index.html`. An unknown id falls back to the home page.

Switching a later publish to pages deletes `data/site.json`, `data/rev.json`, and `data/site.<hash>.json`. Switching to snapshot deletes generated `index.html` files other than the shell, and deletes `sitemap.xml`.

## Files both flavours share

| File | What it is |
|------|------------|
| `tessera.js`, `tessera-pages.js`, `chunk-*.js` | Stamped runtime from the Tessera build. Pages load `tessera-pages.js`. The snapshot shell loads `tessera.js`. Treat them as generated. |
| `skin/*.css` | W3.CSS, Tessera, and micro-app sheets from the release. A file of the same name in `shell/css/` replaces that one sheet at publish. |
| `site.css` | Copy of `shell/site.css`. |
| `local.css`, `local/` | Copy of the site-owned sheet and assets, when they exist. |
| `media/<id>.<ext>` | Flat copy of `files/<id>.<ext>` for each catalog URL `./media/<name>`. Thumbnails are not copied. A later publish deletes a flat media file the catalog no longer names. Nested paths are not copied. |
| `runtime-modules/<id>.js` or `.mjs` | Source of modules referenced by bindings. Unreferenced modules that match the flat name pattern are removed. |
| `search-index.json` | MiniSearch index. See below. |
| `img/` | Not written. The HTML cleaner does not descend into it, so files already there survive a rebuild of `publish/`. Theme artwork in `shell/img/` is not copied. CSS and layout HTML that use `./img/...` need those files in this directory. A `publishTo` install includes `img/` only when it is already inside `publish/`. |

`search-index.json` is `{ "version": 1, "index": <MiniSearch JSON>, "facets": { "tags": [], "types": [] } }`. The stored fields inside the MiniSearch document are `id`, `title`, `description`, `precis`, `body`, `path`, `type`, and `tagList`. `body` is the plain text of zone HTML, plus image `caption` and `alt`. Component output, dataset rows, and baked nav are not in it. A page with `hideFromSearch: true` is omitted. The home page's `path` is an empty string, so its id is in this file and not in the URL. The inverted index and the stored fields are one blob. Editing the JSON by hand will not produce a working search.

The search box is an empty mount, `data-tessera-search="box"`, with `data-search-index` pointing at this file (rewritten with `../` on a nested page). The index loads the first time someone focuses or types. Results links on a pages site can carry a text fragment (`#:~:text=`).

## What a pages file contains

Each page is a complete document:

```html
<!DOCTYPE html>
<html lang="en" class="aspect-summer">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Home · Dataset demo</title>
    <meta name="description" content="…" />
    <link rel="canonical" href="https://example.com/" />
    <link rel="stylesheet" href="./skin/w3.css" />
    <link rel="stylesheet" href="https://fonts.googleapis.com/…" />
    <style id="tessera-style">…</style>
  </head>
  <body class="leftnav fontA">
    …rendered layout…
    <script type="module" src="./tessera-pages.js"></script>
  </body>
</html>
```

`class="aspect-{id}"` is present when the page resolves an aspect. `<title>` is `{page title} · {site title}`. The description meta is present when the page has a description. The canonical link is the public URL. Stylesheet links are the shell's links, rewritten for the page's depth. When `site.style` is set, a font link and `<style id="tessera-style">` follow them, and `<body>` carries `leftnav` or `rightnav`, plus `footer-fixed` when the footer is fixed. `lang` is `en`. `backToTop` adds a control before the scripts.

The body is the master layout with the page layout in its `page` slot. By the time this HTML is written:

- Prose, quotes, panels, and image boxes are ordinary HTML. The widget list was compiled to that HTML before publish.
- Includes are already merged into zones. The item id does not appear.
- Nav components are baked links (`<a class="w3-bar-item …">`). A `source` entry has already been expanded into those links. There is no nav JSON.
- A wiki link is `<a data-tessera-page="hall" href="../events/hall/">`. The browser does not resolve `data-tessera-page` again. A missing target has `href="#"` and `class="tessera-page-missing"`.
- Library URLs are depth-relative (`../../media/logo.png` on a page two levels down).
- A scalar field (`date`, `precis`, and any type field) appears where a component prints it, or as escaped text in a zone of the same id when that zone has no blocks. There is no fields sidecar.
- `{{bindingId}}` has been expanded. A catalogue component with an HTML renderer becomes HTML. A name with no HTML renderer becomes an empty `<div data-tessera-microapp="{id}">` plus one `<script type="application/json" id="tessera-microapps">` array of `{ id, component, itemId?, props? }`. A normal site often has no `#tessera-microapps` block, because nav, gallery, datasets, blog, search, and runtime modules all render to HTML. An unknown binding becomes the comment `<!-- unknown binding: id -->`.

On load, `tessera-pages.js` fills `#tessera-microapps` mounts, then starts blog paging, dataset views, runtime modules, and search, and binds the back-to-top control. A hash change restarts those mounts. It does not swap the page. The next page is a new request for the next `index.html`. Static prose remains if the script is removed or its JSON fails to parse. Galleries, datasets, search, blog paging, and runtime modules then stay inert.

## JSON inside the HTML

These payloads are the data the mounts read. They are the filtered view that was current at publish, not the source files.

**Datasets.** A custom element wraps a script:

```html
<tessera-dataset-table class="tessera-dataset-mount">
  <script type="application/json">{ "variant": "table", "columns": [], "rows": [], "sort": { "field": "uid", "dir": "asc" } }</script>
</tessera-dataset-table>
```

`variant` is `table`, `cards`, or `list`, and the tag is `tessera-dataset-table`, `tessera-dataset-cards`, or `tessera-dataset-list`. `columns` are `{ id, label, sortable, align, cellFormat? }`. `rows` are `{ uid, displayName, values, richValues?, hasDrillDown?, drillDown? }`. `values` are display strings. `richValues` is sanitized HTML for asset and HTML columns. Also present: `empty`, `showHeader`, `interactiveSort`, and sometimes `headingField`, `compact`, `frameColor`. This is the filtered, sorted, limited view. The dataset schema and the rows a filter excluded are not here.

**Runtime modules.**

```html
<div class="tessera-runtime-module tessera-runtime-module-mount" data-module="../../runtime-modules/demo-org-chart.js">
  <script type="application/json">{
    "v": 1,
    "module": "../../runtime-modules/demo-org-chart.js",
    "props": {},
    "dataset": {},
    "bindingId": "people-chart"
  }</script>
</div>
```

`dataset`, when present, is the walked raw payload: root rows plus records reached through `ref`, keyed `datasetId:uid`. That is closer to the dataset file than the table view above. The module source is the file named by `data-module`. The browser imports it and calls `export default function mount(root, ctx)`. The contract is [runtime-modules.md](./runtime-modules.md).

**Blog.** A script with `class="tessera-blog-data"` inside `[data-tessera-blog="article|feed|index"]`. An article payload carries the date used to hide a future article in the visitor's local timezone. A feed payload is `{ kind: "feed", pageId, pageSize, indexHref, blogHref, cards }`. An index payload is `{ kind: "index", pageId, cards }`. Each card is `{ id, title, date, dateLabel, precis, tags, href, heroHtml }`. The visible cards are also in the HTML. The script is what paging, tag filters, and previous/next read.

**Gallery.** `<tessera-gallery mode="grid|slides" items="[…]" autoplay?>`. Each item is `{ id, url, alt, caption }` with the depth-relative URL already applied.

**Image reveal.** `<tessera-image-reveal-gallery … items="[…]">` with `{ id, url, href, title }` and the width, height, and timing copied onto attributes.

**Documents.** A static `<ul class="tessera-documents">`. No JSON.

**Contents, subpages.** Already expanded to links. The marker elements are gone.

## The snapshot document

`data/site.json` and `data/site.<hash>.json` are the same pretty-printed `SiteDocument`. The browser fetches the hashed name. Editing `site.json` alone changes nothing a visitor loads.

```json
{
  "version": 2,
  "site": {},
  "layouts": [],
  "pages": [],
  "items": [],
  "media": [],
  "runtimeModules": [],
  "folders": [],
  "nav": [],
  "bindings": [],
  "datasets": {},
  "types": []
}
```

| Key | What survived assemble |
|-----|------------------------|
| `version` | Always `2`. |
| `site` | The site file without the `version` key: title, home page, layouts, aspects, panel tones, delivery, origin, publishTo, style, history limits, backToTop, settings. |
| `layouts` | Layout trees, plus `tessera-article`, `tessera-blog`, and `tessera-blog-index` when the site has a blog. A site layout that reused one of those ids was dropped. |
| `pages` | Published pages. Zones are renderer blocks (`text`, `media`, `image`, `component`), already compiled from widgets. `published: false` pages are absent. `locked` and `templateId` are absent. Article and blog-index pages have had `includes` and `masterLayoutId` removed. |
| `items` | Shared zone contributions, as renderer blocks. |
| `media` | `{ id, url, type?, title?, alt?, caption?, sort? }` with `url` like `./media/<id>.<ext>`. |
| `folders` | Gallery folders: `path`, `images[]`, `documents[]`. Library directories have already been filled from `folderId`. |
| `nav` | The designed tree, including `source` that has not yet been expanded into links. |
| `bindings` | `{ id, component, itemId?, props? }`. |
| `types` | `{ id, layoutId?, fields[] }`. |
| `datasets` | Snapshots for datasets a binding named, plus datasets reached through `ref`. No `nextUid`. Datasets no binding named are absent. |
| `runtimeModules` | `{ id, url, title? }` for catalog rows that parsed. The script bytes are the sibling files under `runtime-modules/`. |

The snapshot shell does not contain page HTML. The runtime replaces `#app` from this document. Editing the shell's body copy does not change the site.

## Hand edits

**Pages HTML.** A change to a paragraph, heading, or image `src` in static markup shows on the next load. Nothing re-renders that region. The search index, the sitemap, and blog card JSON keep the previous text. Changing a directory without updating every relative `href` and `src` breaks links, CSS, scripts, and media. Dataset and runtime-module JSON inside the page is what the custom element or module shows after a full reload. A mount that already ran does not read the script a second time.

**Snapshot JSON.** Change `data/site.<hash>.json` and `data/site.json` together. If the bytes change, the hash in the filename, `rev.json`, and the meta tag have to change with them, or caches and open tabs keep the old document. `localStorage` can keep serving the previous document until the cache key URL changes.

**Runtime module source.** The next full page load imports the file. Editing the module does not change dataset rows already embedded in the page or the snapshot.

**`search-index.json`.** Leave it. A broken index means both flavours have no search. Rebuild it by publishing from source.

**`img/`, extra files.** A rebuild of `publish/` leaves `img/` alone. A full install into `publishTo` replaces the live directory with `publish/`, so a file that exists only on the live host (a hand-added `robots.txt`, `.well-known/`, or similar) is removed. Selective page publish and QuickBlog copy only the paths they wrote.

## What you can reconstruct

### From a pages tree

You can read the visible site:

- Prose and section HTML from each `index.html`.
- Page ids from the directory names. The home page id is not in the path. It is the stored `id` in `search-index.json` whose `path` is empty, and the nav link that points at the site root.
- Titles, descriptions, the canonical origin (including a subdirectory), `lang`, the aspect class, and the body style classes.
- The rendered menu: labels and hrefs. The `source` rules that produced a generated group are already expanded.
- Binding output as HTML. Binding ids survive on micro-app mounts, on runtime-module specs (`bindingId`), and in `<!-- unknown binding: … -->` comments.
- The dataset **view** inside each dataset element, and a fuller raw payload inside a runtime-module spec when that binding embedded one.
- Blog cards (id, date, title, href, precis, tags, hero HTML).
- Search stored fields: plain-text zone bodies, precis, tags, type, path. Pages left out of search are missing here. `sitemap.xml` still lists their URLs.
- Media bytes by `<id>.<ext>`, and runtime-module source for modules a binding referenced.

Assemble had already discarded, and this tree does not contain:

- Layout trees, zone ids (unless a region kept an `id` attribute), include lists, and item records as separate objects.
- Binding props for anything that rendered to HTML, including dataset filters and gallery folder ids.
- The dataset schema and the rows a view excluded, except where a runtime-module spec inlined a walked payload.
- Types, master-layout ids, and field values nothing printed.
- Widget `kind` lists, templates, `published: false` pages, history, users, `meta.json`, editor thumbnails, and datasets no binding named.
- Runtime modules no binding named, and `shell/img/` unless those files were already in `publish/img/`.

There is no route table. The URL list is `sitemap.xml`. The id-and-path list is inside `search-index.json`.

### From a snapshot tree

`data/site.json` is the flattened document in the table above, so layouts, compiled pages, items, media records, folders, the nav record (including unresolved `source`), bindings, types, referenced datasets, and the runtime-module catalog can be read back. Module source and media bytes are the sibling files. CSS is the stylesheets. `rev.json` only names the hash.

Assemble had already discarded the same authoring detail a pages tree lacks: YAML, `_order.yaml`, widget lists, templates, unpublished pages, `locked`, `templateId`, history, users, `meta.json`, unreferenced datasets, unreferenced runtime modules, thumbnails, and `shell/img/` unless it was copied into `publish/img/`.

Compiled zone HTML can be read. The widget objects that produced it cannot.
