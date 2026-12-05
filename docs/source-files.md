# Source files

The site directory the API reads when it renders or publishes. If the editor UI is gone and the API is still up, these are the files you edit. How to call the API is in [operate.md](./operate.md). What those calls write is in [published-files.md](./published-files.md).

Written against authoring schema **5** and `SiteDocument.version` **2**. The write-time checks are [apps/editor-api/src/site/authored-schema.ts](../apps/editor-api/src/site/authored-schema.ts). Assemble is [apps/editor-api/src/site/document.ts](../apps/editor-api/src/site/document.ts). The flattened document is [packages/model/src/schema.ts](../packages/model/src/schema.ts).

The editor writes YAML at two spaces. A tab is legal to the parser and will attach a key to the wrong parent if the rest of the file uses spaces. Keep one indent step inside a file.

## Directory

```text
$TESSERA_DATA/
  meta.json
  records/
    site.yaml
    nav.yaml
    content/<id>.yaml
    templates/<id>.yaml
    items/<id>.yaml
    layouts/<id>.yaml
    bindings/<id>.yaml
    types/<id>.yaml
    media/<id>.yaml
    folders/<id>.yaml
    runtime-modules/<id>.yaml
    <kind>/_order.yaml
  datasets/<id>.json
  runtime-modules/<id>.js | <id>.mjs
  files/<id>.<ext>
  shell/
    index.html
    site.css
    local.css
    css/          optional copies of skin stylesheets
    img/          theme artwork
    local/        site-owned assets
  users/
  history/content/<id>.history
```

`preview/` and `publish/` are outputs. They are described in [published-files.md](./published-files.md).

## Ids and paths

A record file is named `<id>.yaml`. The `id` inside the file must equal that stem. The stem matches `^[A-Za-z0-9][A-Za-z0-9._-]*$`. `site.yaml` and `nav.yaml` are the exceptions: the site's own `id` is a field inside `site.yaml`, and `nav.yaml` is a list.

There is no slug. A content save deletes `slug` and `showInNav`.

A page URL is built from ids ([packages/model/src/page-tree.ts](../packages/model/src/page-tree.ts)):

- The home page (`site.homePageId`) is `index.html`. Its `parentId` is ignored.
- Any other page is `{ancestor ids}/{this id}/index.html`.
- A path segment must match `^[A-Za-z0-9_-]+$`. A record id may contain `.`, and the home page may use one, but a child page whose id contains `.` fails when the path is built.
- Two pages that resolve to the same path fail publish. A parent id that names no page fails publish. A cycle fails publish.

Sibling order is the order of `content/*.yaml` after `_order.yaml` is applied. Menu order is the order of `nav.yaml`.

## What a hand edit does

Publish and render read the files and assemble a `SiteDocument`. A page with `published: false` stays on disk and is left out of that document. Omitted means the page is published. `locked` and `templateId` stay on the content file and are dropped at assemble. Templates are never loaded into the document.

Assemble compiles each page zone to renderer blocks. A widget list becomes one `text` block of HTML, or no block when the compiled HTML is empty. A zone the layout never declares is kept on the page and is not painted.

Zone merge, when a page is rendered:

1. The page's own zones.
2. Items named by the page's `includes`, in list order.
3. Items named by the page layout's `includes`.
4. Items named by the master layout's `includes`, when that layout is a different one.

Each item id is merged once. The earliest list wins. Blocks that share a zone id are concatenated.

`PUT /api/records/...` validates the schema 5 shape and, for a content page, rewrites the file. Assemble still accepts a legacy zone written as `html: "<p>…</p>"` or `component:` plus `props`. An API save of that page rejects both. [demo/datasets-demo-site](../demo/datasets-demo-site) still uses the legacy zone shape, and its `meta.json` is behind schema 5. An API boot migrates a site whose `schemaVersion` is below 5. After the stamp is 5, a later boot does not rewrite zones again.

## `meta.json`

```json
{ "schemaVersion": 5 }
```

Only `schemaVersion` is read. Missing, or not a number, means 0. The file is copied from the release seed when it is absent. Later boots leave it in place. It is not published.

## `records/site.yaml`

A mapping. `version` sits on this file and becomes `SiteDocument.version`. Any other field is site meta.

| Field | Required | Meaning |
|-------|----------|---------|
| `version` | no | Document version. Omitted means 2. |
| `id` | yes | Site id. It is not a page id and not the filename. |
| `title` | yes | Site title. Pages publish uses it in `<title>` as `{page} · {site}`. |
| `homePageId` | yes | Content id published at the site root. |
| `defaultLayoutId` | no | Page layout when the page's type names none. If this is also omitted, the first layout in document order is used. |
| `masterLayoutId` | no | Default frame. The layout must exist and must contain a `page` node. |
| `aspects` | no | `[{ id, label }]`. `id` matches `^[a-z][a-z0-9-]*$`. Ids must be unique. Omitted means no looks. Theme apply replaces this list, and a theme that omits it clears the list. |
| `defaultAspectId` | no | Must be one of `aspects` when set. |
| `panelTones` | no | `[{ id, label, className }]`. Site-owned. Theme apply does not write or clear them. `id` and `className` use the same pattern as an aspect id, must be unique, and `id` must not reuse a built-in tone (`plain`, `sand`, `pale`, `pale-blue`, `pale-green`, `pale-red`, `theme`, `light-grey`, `white`, `orange`, `teal`). |
| `delivery` | no | `pages` or `snapshot`. Omitted means `pages`. Preview ignores this and is always a snapshot. |
| `origin` | for pages | Absolute `http(s)` URL of the published folder. A path is that folder. A query, a hash, or a `.` / `..` segment is rejected. |
| `publishTo` | no | Existing directory whose contents Publish replaces with `publish/`. The directory is not created. |
| `style` | no | Chrome tokens. Missing keys use the defaults in [packages/model/src/style.ts](../packages/model/src/style.ts). |
| `historyMaxEntries` | no | Positive integer. See History. |
| `historyMaxAgeDays` | no | Positive integer. See History. |
| `backToTop` | no | When true, a pages file includes a control that scrolls to the top. |
| `settings` | no | Free mapping kept on the document. The publisher does not read a language from it. Pages HTML uses `lang="en"`. |

`style` keys:

| Key | Shape |
|-----|--------|
| `sidebarWidth`, `barHeight`, `contentMaxWidth`, `baseFontSize` | A length: `300px`, `1.5rem`, `2em`, `80%`. |
| `fontA`, `fontB`, `fontC`, `fontD` | A family name. |
| `fontsHref` | An `https://` stylesheet URL. |
| `navSide` | `left` or `right`. Default `right`. |
| `footerStyle` | `fixed` or `floating`. Default `floating`. |
| `bar`, `barText`, `sidebar`, `sidebarText`, `page`, `text`, `muted`, `accent`, `link` | Hex colour: `#rgb`, `#rrggbb`, or `#rrggbbaa`. |
| `frameBg` | Hex, or an `rgb()` / `rgba()` / `hsl()` / `hsla()` function. |

An invalid token falls back to the default when CSS is generated. Defaults: sidebar `300px`, bar `42px`, content `1100px`, body `16px`, fonts Lekton / Roboto / Orbitron / Thasadith, nav on the right, floating footer, teal bar `#009688`.

When `style` is present, a pages file gets `class="leftnav|rightnav"` on `<body>` (`footer-fixed` when the footer is fixed, and `fontA`). Tokens that differ from the defaults are written to `<style id="tessera-style">`.

A page's aspect is its own `aspectId`, otherwise the nearest ancestor's, otherwise `defaultAspectId`. The home page does not inherit. An id that is not in `aspects` is treated as omitted. The resolved id becomes `class="aspect-{id}"` on `<html>`. Layouts ignore it. Style the class in `shell/site.css`.

A panel tone paints one panel or quote. It is not inherited and it does not change the frame. Put the class in `shell/local.css`.

```yaml
version: 2
id: datasets-demo
title: Dataset demo
homePageId: home
defaultLayoutId: standard
masterLayoutId: master
delivery: pages
origin: https://example.com
style:
  navSide: left
```

## `records/nav.yaml`

A YAML list. Each entry:

| Field | Meaning |
|-------|---------|
| `id` | Page id this row links to. |
| `title` | Menu label. It can differ from the page title. |
| `heading` | Group label. It may be an empty string and still group the rows under it. |
| `fa` | Icon token. |
| `topbar`, `sidebar`, `footer` | When true, that chrome slot shows the row. A slot shows it only when the frame draws a menu component for that slot. |
| `source` | Dynamic children. `pageType` lists pages of that type, skipping `article` and `blog-index`. `itemsTag` lists pages whose id matches an item that carries that tag. |
| `children` | Nested entries. |

A page is absent from the menu until this file names it. A row whose `id` is a blog gains an index link when that blog's `fields.showIndexInNav` is the string `true`. An API save also sets `source.blog: true` on those rows. Render decides from the page type, so a hand-edited row that names a blog gets the same index link without `source.blog`.

```yaml
- id: home
  title: Home
  sidebar: true
- heading: What's on
  sidebar: true
  source:
    pageType: event
```

Menu components (`navFlat`, `navTree`, `navCollapse`, `navPane`, `navTags`, `breadcrumbs`, `subpageList`, `linkCluster`, `pageNav`, `searchBox`, `searchResults`) are layout nodes, not nav-file fields. What each one draws is in [GUIDE.md](../GUIDE.md).

## Content pages

`records/content/<id>.yaml`. Required: `id`, `title`.

| Field | Meaning |
|-------|---------|
| `description` | Meta description on a pages file. |
| `parentId` | Parent page id. Ignored on the home page. |
| `masterLayoutId` | Frame for this page and its descendants. Must name a layout that contains a `page` node. The home page does not inherit a frame from `parentId`. |
| `aspectId` | Look for this page and its descendants. Same inheritance rule as the frame. |
| `published` | Absent means published. `false` keeps the file and omits the page. |
| `hideFromSearch` | When true, the page stays on the site and is left out of `search-index.json`. |
| `type` | A type id, or a reserved type below. |
| `fields` | Map of string values. Keys come from the type, or from the reserved blog fields. |
| `tags` | Subject labels. They filter. They do not choose the type or the layout. |
| `includes` | Item ids, merged in order. |
| `zones` | Map of zone id to `{ blocks: [...] }`. |
| `locked`, `templateId` | Editor fields. Assemble drops them. |

Extra keys are allowed on disk. Assemble copies the fields in the table and the zones, and drops the rest.

A zone id paints when some layout in the render walk declares that id. The usual body zone is `main`. A `title` zone is ordinary blocks, the same as any other zone.

```yaml
id: home
title: Home
includes:
  - common-footer
zones:
  main:
    blocks:
      - kind: text
        heading: ""
        level: 2
        html: "<p>Welcome.</p>"
      - kind: insert
        id: all-products
```

An empty zone is `blocks: []`. Store a page link as `<a data-tessera-page="hall" href="#">Great Hall</a>` inside a text widget's `html`. Publish resolves the `href`. A missing target keeps `href="#"` and the class `tessera-page-missing`. The editor expands `[[hall]]` and `[[hall|Great Hall]]` when Compose saves. A literal `[[hall]]` left in the YAML stays as text.

### Reserved types

These are not files under `records/types/`. When any published page uses one, assemble injects layouts `tessera-article`, `tessera-blog`, and `tessera-blog-index`, and drops a site layout that reused one of those ids.

**`blog`.** A dated stream. Optional `fields`:

| Field | Meaning |
|-------|---------|
| `showIndexInNav` | The string `true` asks the menu to add the index. |
| `pageSize` | A positive integer. Omitted means 10 on the public feed. |
| `heroStyle` | `full`, `banner`, or `side`. Omitted means `banner`. |
| `heroWidth` | `full`, `threequarter`, `twothird`, `half`, or `third`. Omitted means `full`. Used for `full` and `banner`. |

`fields.tenant` is rejected. Saving a blog through the API creates `<blogId>-index` when that page is missing.

**`article`.** `parentId` must name a blog. `fields.date` is `YYYY-MM-DD`. Optional `fields.author`, `fields.precis`, `fields.hero` (a library image id). `includes` and `masterLayoutId` are removed. The frame is the blog's frame. A date still in the future is hidden on the blog, the index, previous/next, and the article page until that calendar day in the visitor's timezone. The HTML file is still written.

**`blog-index`.** `parentId` must name a blog. One index per blog. `includes` and `masterLayoutId` are removed.

Article tags filter the blog and the index. `navTags`, a nav `itemsTag`, and the Pages tag filter ignore them.

## Widget blocks

Page and template zones store widgets. A widget has `kind`, never the renderer field `type`. Optional `hidden: true` omits that widget, and its nested children, from the compiled HTML.

Assemble compiles the list to HTML. `kind: insert` becomes `{{id}}` in that HTML. The other kinds become the elements the visitor sees.

| `kind` | Fields | Compiles to |
|--------|--------|-------------|
| `heading` | `level` (`1`–`4`), `text` | A heading. |
| `text` | `heading`, `level`, `html`, optional `loose` | Heading plus the HTML body. |
| `spacer` | `value` (number), `unit` (`em`, `rem`, or `px`) | A vertical gap. |
| `panel` | `tone`, `sections` (nested widgets) | A toned panel. |
| `quote` | `tone`, `text`, `attribution` | A toned quote. |
| `imgbox` | `src`, `alt`, `caption`, `plain`, `width`, optional `frameColor` | An image box. `width` is `full`, `threequarter`, `twothird`, `half`, or `third`. |
| `card` | `title`, `width`, `plain`, `sections`, optional `frameColor` | A card. `width` uses the same ids as `imgbox`. |
| `columns` | `layout`, `cells[].sections` | Side by side. `layout` is `1:1`, `2:1`, `1:2`, `1:1:1`, `1:2:1`, or `1:1:1:1`. |
| `insert` | `id` | `{{id}}`, expanded to a binding at render. `id` matches `^[A-Za-z0-9_-]+$`. |
| `subpages` | `title`, optional `tone` | The current page's children. |
| `toc` | none | A contents list from the headings. |
| `youtube` | `videoId` (11 characters), `title` | An iframe. |
| `gallery` | `folder` (folder id), `mode` (`grid` or `slides`) | A gallery of that folder. |
| `documents` | `folder` | A file list for that folder. |
| `pasted` | `html` | A pasted note. |
| `html` | `html` | The HTML as written. |

An API save checks `kind` and, for `panel`, `card`, and `columns`, the nested lists. The painter reads the other fields. Leave them present even when empty.

`tone` is a built-in id or a `panelTones` id. Built-in ids and the classes they paint:

| id | class |
|----|--------|
| `plain` | (none) |
| `sand` | `w3-sand` |
| `pale` | `w3-pale-yellow` |
| `pale-blue` | `w3-pale-blue` |
| `pale-green` | `w3-pale-green` |
| `pale-red` | `w3-pale-red` |
| `theme` | `w3-theme-l4` |
| `light-grey` | `w3-light-grey` |
| `white` | `w3-white` |
| `orange` | `w3-orange` |
| `teal` | `w3-teal` |

Nested `panel` and `card` widgets keep their children in `sections`. A `columns` widget keeps them in `cells[].sections`.

After compile, a zone in the flattened document is a list of renderer blocks:

| `type` | Fields |
|--------|--------|
| `text` | `html` |
| `media` | `id` (a media catalog id) |
| `image` | `url`, optional `caption`, optional `alt` |
| `component` | `name`, optional `props` |

A widget zone becomes a single `text` block. Item zones and layout `static` nodes are the places that still store HTML or a component directly.

## Templates

`records/templates/<id>.yaml`. Same zone shape as a page. There is no `title`. Optional `isLocked` or `locked`, `type`, `fields`, `tags`, `includes`. Publish skips the folder. Copying a template onto a page is an editor action. A title on this file is stripped when the API saves it. The same strip applies to items, layouts, types, and folders.

## Layouts

`records/layouts/<id>.yaml`. Required: `id`, `root`. Optional: `includes` (item ids).

`root` is a tree. Every node has `type`:

| `type` | Fields |
|--------|--------|
| `region` | Optional `tag`, `id`, `role`, `className`. Required `children`. |
| `zone` | Required `id`. Optional `className`. This is the only place a zone is declared. |
| `static` | Required `html`. |
| `component` | Required `name`. Optional `props`, `children`. |
| `page` | No fields. The page's own layout replaces this node. A layout that contains one is a frame. |

A component `name` is resolved as a binding id first, then as a catalogue component. `htmlEmbed` and `runtimeModule` are meant to be reached through a binding record. The maintenance report flags a layout that names either one directly.

```yaml
id: master
includes:
  - common-footer
root:
  type: region
  role: frame
  children:
    - type: component
      name: navFlat
      props:
        scope: sidebar
    - type: page
    - type: zone
      id: footer
```

A page layout declares the zones Compose fills. A typical one has `title` and `main` and no `page` node. The page uses the layout of its type, otherwise `site.defaultLayoutId`.

## Items

`records/items/<id>.yaml`. Required: `id`. Optional: `tags`, `zones`.

Each zone is exactly one of:

```yaml
zones:
  footer:
    html: "<p>Shared footer</p>"
```

```yaml
zones:
  promo:
    component: hall-gallery
    props:
      mode: grid
```

`html` is a string. `component` is a non-empty string (a binding id or a catalogue name) with optional `props`. Items do not use widget `blocks`. A `component` value that names a binding expands like `{{id}}` on a page. A catalogue name renders that component with `props`.

Includes pull items in at render. The merge order is in [What a hand edit does](#what-a-hand-edit-does).

## Types

`records/types/<id>.yaml`. Required: `id`. Optional: `layoutId`. `fields` defaults to `[]`.

```yaml
id: event
layoutId: standard
fields:
  - id: date
    required: true
  - id: precis
```

Each field is `{ id, required? }`. Values live on the page as `fields.<id>` strings. A type does not invent zones. A layout zone with no authored blocks shows the field of the same id as escaped text.

`date` and `precis` are names the rest of the system already knows: `precis` is stored in the search index, and `date` orders a blog.

## Bindings

`records/bindings/<id>.yaml`. Required: `id`, `component`. Optional: `itemId`, `props`.

The public name is the binding id. A page inserts it with a widget `kind: insert` or with `{{id}}` inside HTML. `itemId` reads zones from that item instead of the current page merge.

`props` is a free mapping. These components are the ones whose props select files or rows. What a menu component draws is in [GUIDE.md](../GUIDE.md).

| `component` | Props that select data |
|-------------|------------------------|
| `datasetTable` | `dataset` (dataset id). Optional `pageData` (`true` keeps rows whose `page` equals the current page id), `fields` (column ids), `sort` (`{ field, dir }` with `dir` `asc` or `desc`), `limit` (integer), `empty` (string), `filter` (list of rules), `interactiveSort`, `showHeader` (`false` hides the header), `compact`. |
| `datasetCards` | The same dataset props, plus `headingField` and `frameColor`. |
| `datasetPlainList` | The same dataset props. |
| `runtimeModule` | `module` (a runtime-module record id). With `dataset`, the module receives that dataset. Without it, the module receives `props` only. |
| `gallery` | `folders` or `folder` (folder ids). Optional `filter` (regular expression on the filename), `mode` (`grid` or `slides`), `autoplay`. |
| `documents` | `folders` or `folder`. Optional `filter`. |
| `imageRevealGallery` | `items`: `[{ url, href, title? }]`. `href` is a page id or an external URL. Optional `width`, `height`, `panelsPerRow` (1–6), `hoverExpand`, `hoverGap`, `navigateDelay`, `titleSize`. |
| `htmlEmbed` | `html`. The string is written through. Use it from a binding, not from a layout node. |

A filter rule is `{ field, op, value? }`. `op` is `eq`, `neq`, `empty`, `notEmpty`, `hasValue`, `gte`, `lte`, `future`, `past`, or `contains`. `future` and `past` compare a date with the visitor's local calendar day. The editor rewrites `notEmpty` to `hasValue` on save.

Dataset components that cause a dataset to be embedded: `datasetTable`, `datasetCards`, `datasetPlainList`, and `runtimeModule` when `props.dataset` is set. Any other component that happens to have a `dataset` prop does not embed that file.

```yaml
id: all-products
component: datasetTable
props:
  dataset: products
  fields:
    - name
    - price
  sort:
    field: name
    dir: asc
```

## Runtime modules

Two files per module.

`records/runtime-modules/<id>.yaml`:

```yaml
id: demo-org-chart
ext: js
title: Org chart
```

`ext` is `js` or `mjs`. The script is `$TESSERA_DATA/runtime-modules/<id>.<ext>`, not inside the YAML. Prefer `.js`. Some static hosts serve `.mjs` as `application/octet-stream`, and the browser then refuses to import it.

Flatten projects `{ id, url: "./runtime-modules/<id>.<ext>", title? }` onto the document. Publish copies a module only when some binding's `props.module` names it.

The script is ESM. The visitor's browser calls `export default function mount(root, ctx)`. The contract, and `ctx.host` / `ctx.dataset`, is [runtime-modules.md](./runtime-modules.md). Tessera never runs the file on the server.

## Media and `files/`

`records/media/<id>.yaml` is one of two shapes.

**Library.** Has `kind` or `ext`. Required: `id`, `kind` (`image` or `document`), `ext`. Optional: `name`, `folderId`, `title`, `alt`, `caption`, `sort`, `width`, `height`, `addedAt` (ISO timestamp). There is no URL on disk. The bytes are `files/<id>.<ext>`. Flatten sets `url` to `./media/<id>.<ext>`. `jpeg` is stored as `jpg`.

```yaml
id: twig-logo-blue
name: twig-logo-blue.gif
kind: image
ext: gif
folderId: uploads
title: Twig
```

**Hand-written.** No `kind` and no `ext`. Required: `id`, `url`. Copied onto the document as it stands. Use this for a file the library does not own.

`title` is public alt text or the download label. Thumbnails (`files/<id>.thumb.webp`) are for the editor and are not published. A folder move changes `folderId` only. The blob name stays.

Upload ids are derived from the filename: lower case, characters outside `[a-z0-9._-]` become `-`, at most 80 characters, and a collision gains `-2`, `-3`. An id you type by hand only has to match the record-id rule.

## Folders

`records/folders/<id>.yaml` is one of two shapes.

**Library directory.** No non-empty `path`. Fields: `id`, optional `parentId`, optional `sort`. Flatten builds a gallery folder with `path: "./media"`, `images` from image assets whose `folderId` matches, and `documents` from every asset in the folder. Order is `sort`, then name. System ids the editor uses: `uploads`, `scanned`, `articles`.

**Hand-written or scanned.** Required: `id`, `path` (a URL prefix such as `./media/goats`). Optional `images[]` (`file`, optional `url`, `caption`, `alt`) and `documents[]` (`file`, optional `url`, `title`, `ext`, `bytes`, `kind`, `sort`). Copied through. Gallery and documents bindings name the folder id.

## Datasets

`datasets/<id>.json`. The filename stem must equal `id`, and `id` uses the same rule as a record id. Pretty-printed JSON. Visitors never fetch this file. A file that fails to parse, or whose `id` disagrees with the filename, is skipped at embed time. The publish still succeeds, and the binding has no rows.

| Field | Required | Meaning |
|-------|----------|---------|
| `id` | yes | Dataset id. |
| `title` | yes | A string. An empty title falls back to the id in labels. |
| `view.columns` | no | Column ids for the editor grid: root field ids, or `uid`, `added`, `modified`. |
| `view.displayName` | no | A template such as `{name}`. Placeholders are field ids, or `uid`. |
| `schema.fields` | yes | The columns. |
| `nextUid` | yes | Next integer uid. Gaps after a delete stay gaps. The embedded snapshot omits this. |
| `records` | yes | Root rows. |

Each field:

| Field | Meaning |
|-------|---------|
| `key` | Stable id for schema edits. A rename keeps `key` and changes `id`, and the editor rewrites stored values. |
| `id` | The key used on each record. Must not be `uid`, `added`, `modified`, or `page`. |
| `label` | Editor label. Omitted means the id. |
| `kind` | See below. |
| `required` | When true. |
| `default` | Applied to existing rows when the field is added through the editor. |
| `many` | When true, the value is a list. |
| `options` | For `enum`: `[{ value, label }]`, at least one. |
| `dataset` | For `ref`: the other dataset's id. |
| `fields` | For `object`: subfields, one level deep. |

Kinds: `string`, `text`, `url`, `number`, `boolean`, `date`, `enum`, `asset`, `html`, `ref`, `object`.

Record values are stored under the field **id**, not `key`. An `asset` value is a library media id. A `ref` value is the other row's `uid` (an integer). An `object` value is a mapping keyed by subfield ids. `many: true` wraps the value in an array. `html` and `text` are stored as strings; `text` is shown as plain text.

Every root record has `uid` (number), `added`, and `modified` (ISO strings). Optional `page` is a content page id. `pageData: true` on a binding keeps records whose `page` equals the current page.

```json
{
  "id": "people",
  "title": "People",
  "view": { "columns": ["name", "role"], "displayName": "{name}" },
  "schema": {
    "fields": [
      { "key": "f1", "id": "name", "label": "Name", "kind": "string", "required": true },
      { "key": "f2", "id": "manager", "label": "Manager", "kind": "ref", "dataset": "people" }
    ]
  },
  "nextUid": 3,
  "records": [
    {
      "uid": 1,
      "added": "2026-11-01T12:00:00.000Z",
      "modified": "2026-11-01T12:00:00.000Z",
      "name": "Jordan Lee",
      "page": "jordan-lee"
    }
  ]
}
```

At flatten and publish, every dataset named by a binding is embedded, then every dataset reached by walking `ref` fields. The snapshot on the document has the same fields except `nextUid`. A dataset no binding names is left out. Design notes for `ref` walks and the `page` link are in [datasets-plan.md](./datasets-plan.md).

## `_order.yaml`

One file per kind folder, for example `records/content/_order.yaml`. It is a YAML list of id strings. `_order` itself is not a record: an id must start with a letter or digit.

Listed ids that still have a `.yaml` file come first, in list order. Other `*.yaml` files in that folder follow, sorted. A missing or empty file means sorted ids. That order is the array order in the assembled document, and for pages it is sibling order in the tree and in `sitemap.xml`.

```yaml
- home
- products
- search
```

Nav order is `nav.yaml`. Dataset row order is the `records` array.

## Shell

`shell/index.html` is the document head, a mount, and stylesheet links. The header, the nav, and the page body come from layouts.

A snapshot publish copies this file to `publish/index.html` and rewrites `<meta name="tessera-site">` to `./data/site.<hash>.json`. A pages publish does not use the shell as the page. It reads the stylesheet `href`s from the shell and writes those links into each page. When the shell cannot be read, the page links are `./skin/w3.css`, `./skin/tessera.css`, `./skin/microapps.css`, `./site.css`, and `./local.css`.

`shell/site.css` is the theme sheet. Theme apply replaces it. Publish copies it to `publish/site.css` and strips a legacy content-heading rule if that rule is still present.

`shell/local.css` and `shell/local/` are site-owned. Theme apply seeds them only when they are missing or `local.css` is still the placeholder comment. Publish copies them when they exist.

`shell/css/<name>.css` overrides the skin file of the same name at publish (`w3.css`, `tessera.css`, `microapps.css`, a `w3-theme-*.css`).

`shell/img/` is theme artwork. Theme apply replaces that directory. Publish does not copy it. Files already in `publish/img/` are left in place, and CSS or layout HTML that uses `./img/...` resolves against the published folder. Site-owned images that must survive a theme change belong in `shell/local/` and are referenced as `./local/...`.

## History

`history/content/<id>.history` is append-only. A content save appends the previous raw file. An unchanged file does not append. Publish does not read it.

Each entry is:

```text
# tessera-history 1
savedAt: 2026-12-05T11:00:00.000Z
schemaVersion: 5
bytes: 240
---
<previous raw yaml, exactly `bytes` long>
```

The marker version is the framing. `schemaVersion` is the authoring stamp at save time. Index 0 is the oldest entry.

`historyMaxEntries` and `historyMaxAgeDays` on `site.yaml` prune after a content save, and a site save with either limit set sweeps every history file. An entry is dropped when it is older than the age limit or outside the newest N entries. Both unset means the files are kept. Clearing both limits leaves existing files alone.

## Users

`users/<username>.json` holds `username`, `passwordHash`, `passwordSalt`, `createdAt`, and optional `disabled`. A name starts with a letter, then letters, numbers, `.`, `_`, or `-`, up to 64 characters. There is no self-signup. Reset a password with the `reset:password` script in [operate.md](./operate.md). These files are not part of the published site.

## Theme kits

A kit lives in the release, under `apps/editor-api/seed/themes/<id>/`, not in the site directory. Once apply has copied its files, you edit the copies.

Apply can copy `records/layouts/<id>.yaml`, `records/types/<id>.yaml`, `records/items/<id>.yaml`, and `records/layouts/_order.yaml` when the manifest lists those ids. Shell replace copies `shell/index.html`, `shell/site.css`, and `shell/img/`. `shell/local.css` and `shell/local/` are seeded only when absent or still the placeholder. `panelTones.yaml` in the kit is copied onto `site.yaml` only when the site has no tones yet. Optional demo pages are ordinary content YAML under the kit's `demo/` and land in `records/`.

Manifest fields, patch modes, and aspect CSS are in [THEME-BUILDER.md](../THEME-BUILDER.md).
