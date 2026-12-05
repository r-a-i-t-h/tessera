# Operating a Tessera site from files

This is the front door for two different failures. Field-by-field formats live in [source-files.md](./source-files.md) and [published-files.md](./published-files.md). How the editor wants you to author a site stays in [GUIDE.md](../GUIDE.md). How the engine is put together stays in [ARCHITECTURE.md](../ARCHITECTURE.md).

Written against authoring schema **5** (`meta.json` `schemaVersion`) and flattened document version **2** (`SiteDocument.version`).

## Two leftovers

**The editor UI is gone and the API process is still running.** The site directory is the source of truth. Edit the YAML and JSON on disk, then ask the API to publish. Visitors keep seeing the previous `publish/` tree until that call succeeds.

**The site directory is gone and a published folder is all that remains.** That folder is a finished site. A pages publish is one HTML file per page. A snapshot publish is one JSON document the browser renders. Widget lists, templates, unpublished pages, and datasets no binding names are already gone. [published-files.md](./published-files.md) says what you can still read, and where that reading stops.

## Which files are which

`$TESSERA_DATA` is the site directory. In a checkout the default is `data/`. On a node-vps-kit host it is `/opt/tessera/<name>/data`.

| Path | Role |
|------|------|
| `records/` | YAML the publisher reads. `site.yaml`, `nav.yaml`, and one file per id under `content/`, `items/`, `layouts/`, `bindings/`, `types/`, `media/`, `folders/`, `runtime-modules/`. |
| `records/templates/` | Page prototypes. Publish skips this folder. |
| `records/*/\_order.yaml` | Order of the records in that folder. |
| `datasets/<id>.json` | Tables. Publish embeds a dataset when a binding names it, and follows `ref` fields to other datasets. |
| `runtime-modules/<id>.js` or `.mjs` | Site-owned script the visitor's browser loads. The catalog row is the YAML under `records/runtime-modules/`. |
| `files/<id>.<ext>` | Library bytes. Publish copies referenced blobs to `publish/media/`. |
| `shell/` | Document shell and site CSS: `index.html`, `site.css`, `local.css`, optional `css/`, `img/`, `local/`. |
| `meta.json` | Authoring `schemaVersion` only. It is not published. |
| `users/` | Editor logins. Needed to call the API. Not published. |
| `history/content/<id>.history` | Previous page YAML. Not published. |
| `preview/` | Snapshot the editor serves while you work. Render refreshes it. Publish leaves it alone. |
| `publish/` | The copyable site. This is what a static host serves. |

A pages publish also needs `origin` on `records/site.yaml`: an absolute `http://` or `https://` URL of the published folder, optional path, no query, no hash, and no `.` or `..` segment. [demo/datasets-demo-site/records/site.yaml](../demo/datasets-demo-site/records/site.yaml) sets `delivery: pages` and omits `origin`, so publishing that tree fails until the field is set.

The API refuses to publish when `site.yaml` is missing, when there is no layout, or when there is no content page. A checkout must already have built `tessera.js` and `tessera-pages.js` (`npm run build -w @r-a-i-t-h/tessera-site`). A packed release already includes them.

## Three numbers

Keep these apart. Updating one does not update the others.

| Number | Where | What it is |
|--------|--------|------------|
| Tessera release | The editor, the API, and the stamped `tessera.js` / `tessera-pages.js` | The program. A published folder keeps the runtime it was stamped with until the next publish. |
| `schemaVersion` | `meta.json`, and each history entry | How page and template zones are stored. The current target is **5**: every page and template zone is a `blocks` list. Below 5, the API migrates zones on boot, or you can run `npm run migrate:authoring -w @r-a-i-t-h/tessera-editor-api`. |
| `version` | `records/site.yaml`, then `SiteDocument.version` in the flattened JSON | The document the renderer validates. The current value is **2**. Assemble uses 2 when the site file omits it. |

## UI gone, API still up

Edit the source files described in [source-files.md](./source-files.md). Publish reads the disk. You do not have to send each file through the API.

The API listens on port **7356** unless `PORT` is set. Sign in, then render or publish. Render rebuilds `preview/` only. Publish rebuilds `publish/`, and when `publishTo` is an existing directory the process can write, it then replaces the files in that directory.

```bash
# Sign in. The JSON body includes a token.
curl -s -X POST http://127.0.0.1:7356/auth/login \
  -H 'content-type: application/json' \
  -d '{"username":"admin","password":"your-password"}'

# Preview snapshot.
curl -s -X POST http://127.0.0.1:7356/api/render \
  -H "authorization: Bearer TOKEN"

# Copyable dist.
curl -s -X POST http://127.0.0.1:7356/api/publish \
  -H "authorization: Bearer TOKEN"
```

Both routes require an editor session: `Authorization: Bearer` with the login token, or the `tessera_session` cookie. A publish that fails while reading the site, or because `origin` or the runtime is missing, returns the error and does not write `publish/`. A failed copy into `publishTo` leaves the live directory unchanged. If the swap itself fails, the live folder can be partial and `publish/` is still the complete tree: publish again to finish.

`PUT /api/records/<kind>/<id>` with `{ "raw": "<yaml>" }` or `{ "data": { ... } }` is how the API validates and rewrites one record. A content save rewrites the file at two-space YAML, drops `slug`, and enforces the schema 5 zone shape. A file you only edited on disk is checked later, when assemble runs. Assemble still accepts a legacy zone `html` string. An API save of that same page rejects `html` and `component` on page and template zones.

To reset a password without the Users screen, from a checkout:

```bash
npm run reset:password -w @r-a-i-t-h/tessera-editor-api -- /path/to/site-directory username new-password
```

Restart the API afterwards. Sessions live in memory, and a restart drops them. Do not hand-edit `users/*.json`.

`npm run flatten:site` at the repo root calls a workspace script that is not defined. Use `POST /api/render`.

## Only the published folder remains

Open `publish/` (or the directory `publishTo` last installed).

- Nested `index.html` files plus `sitemap.xml`, and no `data/site.*.json`, means **pages**.
- A single `index.html` with `<meta name="tessera-site" content="./data/site.<hash>.json">`, plus `data/site.json` and `data/rev.json`, means **snapshot**.

A full publish writes one flavour and deletes the other flavour's generated files. `search-index.json`, runtime JavaScript, skin CSS, `site.css`, `media/`, and referenced `runtime-modules/` appear in both.

A pages tree is a reading copy of the visible site: prose, baked menus, and a few JSON payloads inside the HTML. A snapshot's `data/site.json` (the same bytes as `data/site.<hash>.json`) is the flattened document: layouts, pages as compiled blocks, items, nav, bindings, types, and the datasets those bindings pulled in. It is the YAML after assemble. Widget `kind` lists are already compiled away.

The next full publish overwrites generated HTML, `sitemap.xml`, `search-index.json`, the stamped runtime, and skin CSS. It also deletes page directories that are no longer in the document. `media/`, `img/`, `skin/`, `data/`, and `runtime-modules/` are not walked by that HTML cleaner, but library and runtime-module sync still remove files in those two folders that the document no longer names. A `publishTo` install replaces every file in the live directory, including anything you added beside the site.

Selective page publish and QuickBlog rewrite only the HTML they name. They leave `sitemap.xml` and `search-index.json` as they were.

What you can and cannot reconstruct is in [published-files.md](./published-files.md).
