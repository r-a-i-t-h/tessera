# Tessera

Static small-site CMS: structured records flatten to a validated **`SiteDocument`**, then **Publish** writes a copyable dist — **`pages`** (one HTML file per page; default) or **`snapshot`** (one JSON payload and in-browser navigation). Preview while editing always uses the snapshot shape in `preview/`. **Layouts declare zones**, **content fills them**, **catalogue micro-apps ship with Tessera**, and sites may add **runtime modules** (owner ESM) for custom client behaviour.

| Doc | Role |
|-----|------|
| [SPEC.md](./SPEC.md) | Product + architecture: goals, design decisions, acceptance criteria |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | As-built engine contract (packages, pipeline, Zod) |
| [ROADMAP.md](./ROADMAP.md) | Where the product is, and the work still ahead |
| [GUIDE.md](./GUIDE.md) | Authoring how-to: YAML, menus, and styles. The editor’s Guide page shows the same notes |
| [docs/operate.md](./docs/operate.md) | Operating a site from files when the editor UI is down, and reading a published tree when the source is gone |
| [docs/source-files.md](./docs/source-files.md) | On-disk records, datasets, shell, and the other files publish reads |
| [docs/published-files.md](./docs/published-files.md) | Pages and snapshot output: what each file contains, and what can be read back |
| [THEME-BUILDER.md](./THEME-BUILDER.md) | Building theme kits: concepts, folder layout, and manifest syntax |
| [docs/manual-release.md](./docs/manual-release.md) | Pack locally, seed the VPS cache, and deploy when GitHub Releases are unavailable |
| [EDITOR-REVIEW.md](./EDITOR-REVIEW.md) | 21 October 2026 review: page types, editor shape, and why we are not rewriting |

## Quick start

```bash
npm install
npm run dev                 # site (5173), API (7356), and editor (7355)
npm run dev:site            # data/ shell only; empty until a backup is restored
npm run dev:api             # editor API only (seed login admin / admin)
npm run dev:editor          # editor SPA only (proxies /auth /api /health /preview)
```

The seed login is for first setup only. Change its password before exposing the editor outside a trusted development network.

## Test

```bash
npm test
```

GitHub CI runs the existing install, typecheck, test, and build commands on Node 22 and 24. Those root scripts remain the source of truth and work on any CI service or local machine; the tag release workflow and local `npm run pack` stay independent.

## Packages

| Package | Path |
|---------|------|
| `@r-a-i-t-h/tessera-model` | `packages/model` |
| `@r-a-i-t-h/tessera-renderer` | `packages/renderer` |
| `@r-a-i-t-h/tessera-skin-w3` | `packages/skin-w3` |
| `@r-a-i-t-h/tessera-wc-base` | `packages/wc-base` |
| `@r-a-i-t-h/tessera-demo-kit` | `packages/demo-kit` (fonts, nav chrome, w3 helpers) |
| `@r-a-i-t-h/tessera-extras` | `packages/extras` (shared component catalogue) |
| `@r-a-i-t-h/tessera-sections` | `packages/sections` (Compose palette; widget `blocks` on disk, section HTML in the editor) |
| `@r-a-i-t-h/tessera-site` | `apps/site` (shared runtime; dev serves `data/shell` and `data/preview`) |
| `@r-a-i-t-h/tessera-editor` | `apps/editor` |
| `@r-a-i-t-h/tessera-editor-api` | `apps/editor-api` |

## Sites

A site is a directory, not a package. Tessera’s version is the editor and the libraries. `TESSERA_DATA` points at one directory (default `data/`, empty until you restore an archive or start a blank site from the editor). `backup/` sits next to it and is not part of a release. Replacing `TESSERA_DATA` and restarting changes the site.

| Directory | Notes |
|-----------|--------|
| `data/` | Default instance directory (`TESSERA_DATA`); empty until you restore a backup or initialise from the editor |

Each directory has `records/` (YAML records), `datasets/` (tabular JSON edited in the editor; embedded into the flattened document when bindings reference them), `runtime-modules/` (optional owner ESM), `shell/` (document shell: `index.html`, `site.css`, and durable `local.css`), and `publish/` (static export: per-page HTML or snapshot `data/`, media, stamped runtimes, and referenced runtime modules). `meta.json` holds `schemaVersion`. Users and page history live in the same directory and are created when the editor runs. A site has no separate compile step for the public dist; catalogue components ship with Tessera, and runtime modules are site-owned script files copied at publish.

Editor: run `npm run dev:api` and `npm run dev:editor`, then open the SPA (port 7355). An empty directory can be started from the editor (shell, left sidebar, standard type and layout, Hello world home page, common-footer item, and a blog with one article dated 9 October 2026). A content page opens on Compose (drag sections onto the page). A new page can start from a template; a locked template keeps the arrangement fixed. Library holds images and PDFs. Styles tunes the chrome. Fields still edits zone HTML, and Raw file still edits the page YAML. Unsaved edits carry across those tabs; Revert restores the last saved file. Saving appends the previous file to `history/content/<id>.history` and refreshes the SPA preview in `preview/data/`. **Render site** rebuilds that preview for every page. **Publish** writes the copyable `publish/` dist. When the site record sets `publishTo` to an existing directory, it also replaces the files in that directory. The editor serves that working snapshot at `/preview/` on the editor origin. The shell HTML is unchanged, so `./tessera.js`, `./data/`, `./skin/`, and `./media/` resolve inside that folder. The runtime is the built `tessera.js`, not the Vite dev server. `npm run dev:site` on port 5173 still serves the same snapshot with live TypeScript for engine work. `delivery` on the Site record chooses the dist: `pages` (one HTML file per page; the default) or `snapshot` (the single-index SPA). A pages dist needs `origin`. `sites/` is reference material and is not that output. The API edits `data/` unless you set `TESSERA_DATA`. After `npm run build -w @r-a-i-t-h/tessera-editor`, the API also serves that build on port 7356. Editors live in `$TESSERA_DATA/users/`. The release only carries a seed (`apps/editor-api/seed/users/`, login `admin` / `admin`); the first boot copies it when `users/` is empty, and a later boot does not replace it. `npm run seed:user -w @r-a-i-t-h/tessera-editor-api -- <name> <password>` rewrites that seed, not the site you have open. Switching `TESSERA_DATA` switches users with the site.

Library uploads default to at most 25 MiB per file, 100 files, and 100 MiB for the complete multipart request. Set byte counts with `TESSERA_UPLOAD_MAX_FILE_BYTES` and `TESSERA_UPLOAD_MAX_TOTAL_BYTES`, and set the file count with `TESSERA_UPLOAD_MAX_FILES`. Multipart parsing still holds an allowed request in memory, so keep the total limit bounded. Configure the reverse proxy too—for nginx, set `client_max_body_size` to the same total limit or slightly higher to allow multipart overhead.

The copyable site is `publish/` inside that same directory. Copy that folder to the live host, or set `publishTo` in `site.yaml` to an existing directory the process can write. Publish then replaces the files inside that directory and leaves the directory itself in place. A missing path stays missing, and the process does not run as root. node-vps-kit runs that process as the system user `tessera` (`User=` in `/etc/systemd/system/tessera-<name>.service`), unless the install passed `-User`. On Ubuntu, `/var/www` stays root-owned. Once per site, as root:

```bash
sudo /opt/tessera/<name>/current/deploy/grant-publish.sh /var/www/<site>
```

The script creates the final directory when its parent already exists, gives the tree to the unit's user, and leaves it readable by nginx. The folder should contain only the published site. Nginx can serve the copy with the editor stopped. The editor process does not serve it, and the SPA preview does not write into it. `npm run build -w @r-a-i-t-h/tessera-site` builds `tessera.js` and `tessera-pages.js` and stamps `tessera.js`, plus skin CSS, into each reference site’s `publish/` tree. Adding a **catalogue** component is a Tessera release (then every site may name it from bindings). **Runtime modules** are site files, not catalogue releases. A checkout builds the stamped runtimes before a pages or snapshot dist can be written. The packed release already includes them.

### Nginx cache headers

Nginx serves static files with `ETag` by default but does not add `Cache-Control`. Without explicit revalidation, browsers (or upstream caches) may keep old **HTML**, **`search-index.json`**, **`rev.json`**, **`tessera.js`**, **CSS**, **media**, and other **stable filenames** long after **Publish**, so visitors see stale pages or search results even though the files on disk were replaced. Tessera does not cache-bust those URLs (no `?v=` queries); the host must ask before reuse.

Only **`data/site.<hash>.json`** (snapshot flavour) uses a content hash in the URL. Runtime, skin CSS, and library media keep stable paths under `publish/`. Use **must-revalidate** on the catch-all location that serves the published tree. Use **long immutable cache** only for that hashed JSON pattern. The editor SPA’s Vite **`/assets/`** chunks are a separate tree—see [ARCHITECTURE.md](./ARCHITECTURE.md) § Cache busting vs revalidation.

Dedicated vhost (`root` = your `publish/` copy):

```nginx
server {
    server_name example.com;
    root /var/www/site/publish;
    index index.html;

    location ~* /data/site\.[a-f0-9]+\.json$ {
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    location / {
        add_header Cache-Control "public, max-age=0, must-revalidate";
        try_files $uri $uri/ =404;
    }
}
```

Site in a folder on a shared host (same rules with `alias` under a prefix):

```nginx
location = /site {
    return 301 /site/;
}

location ~* ^/site/data/(site\.[a-f0-9]+\.json)$ {
    alias /var/www/site/publish/data/$1;
    add_header Cache-Control "public, max-age=31536000, immutable";
}

location /site/ {
    alias /var/www/site/publish/;
    index index.html;
    add_header Cache-Control "public, max-age=0, must-revalidate";
}
```

More detail (what is hashed, `.mjs` MIME, preview vs publish) lives in [ARCHITECTURE.md](./ARCHITECTURE.md) § Cache busting vs revalidation and § Static host.

The editor’s Backups page writes a dated `tar.gz` of `data/` into the sibling `backup/` folder (`TESSERA_BACKUP` overrides it). A file of the form `2026-09-28T191500Z.tar.gz` dropped there over SFTP can be downloaded or restored. Restore writes a safety archive first. Dated backups are left as they are. The Backups page can also **re-seed** the open site onto the bundled starter theme (`tessera-w3-starter`: safety archive first, editors kept). Initialise writes the same starter when the directory has no records yet.

## Release

`npm run release -- --patch` (or `--minor` / `--major`) bumps the root `package.json` version, commits it, tags `vX.Y.Z`, and pushes. That tag runs `.github/workflows/release.yml`, which packs `dist-release/tessera.tar.gz` (and a versioned copy) and attaches both to a GitHub Release. [node-vps-kit](https://github.com/r-a-i-t-h/node-vps-kit) installs that tarball as one process: `node dist/server.js` serves the API and the editor UI in `spa/`. The same tree carries `runtime/` and `skin/`, which preview and publish copy into the site. The kit keeps instance data at `/opt/tessera/<name>/data` and sets `TESSERA_DATA` to that path. Updates replace `current/` and leave `data/` alone. Locally: `npm run pack` (same artefact as CI). For GitHub outages, rollbacks, or `-Archive` deploys, see [docs/manual-release.md](./docs/manual-release.md).

Before making a production editor reachable:

- terminate HTTPS at the reverse proxy and set `TESSERA_SECURE_COOKIES=1` if Node is not running with `NODE_ENV=production`;
- sign in with the seed account and change the known `admin` password immediately; with shell access you can also run `deploy/reset-user-password.sh` against `$TESSERA_DATA` (bundled in the release tarball), then restart the service — the deploy helper re-runs the reset as the systemd `User=` when invoked with sudo so `$TESSERA_DATA/users/` stays owned by the process account;
- restrict editor access to trusted authors; authored HTML is trusted and every signed-in user currently has full editor access;
- keep `$TESSERA_DATA` and the sibling backup directory writable only by `tessera` (the process user), and test restore separately from the live directory;
- keep the API and reverse-proxy upload limits aligned; the API rejects over-limit requests but buffers allowed multipart bodies;
- apply the [nginx cache header blocks](#nginx-cache-headers) on the host that serves `publish/` (see also [ARCHITECTURE.md](./ARCHITECTURE.md) § Static host).
