import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { injectBlogLayouts, parseSiteDocument } from "@r-a-i-t-h/tessera-model";
import { hrefFor } from "@r-a-i-t-h/tessera-renderer";
import { blogCardsFromHtml } from "@r-a-i-t-h/tessera-extras";
import { SiteStore } from "../src/site/store.js";

describe("publishQuickBlog", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("adds only the new article to the published blog and index", async () => {
    const root = await mkdtemp(join(tmpdir(), "tessera-quick-blog-"));
    const live = await mkdtemp(join(tmpdir(), "tessera-quick-blog-live-"));
    dirs.push(root, live);
    const bundleDir = join(root, "bundle");
    const skinDir = join(root, "skin");
    await mkdir(bundleDir, { recursive: true });
    await mkdir(skinDir, { recursive: true });
    await mkdir(join(root, "shell"), { recursive: true });
    await writeFile(join(bundleDir, "tessera.js"), "export {}\n");
    await writeFile(join(bundleDir, "tessera-pages.js"), "export {}\n");
    await writeFile(join(skinDir, "w3.css"), "body{}\n");
    await writeFile(join(root, "shell", "index.html"), `<link rel="stylesheet" href="./skin/w3.css" />\n`);

    const document = parseSiteDocument({
      version: 2,
      site: {
        id: "hall",
        title: "Hall",
        homePageId: "home",
        masterLayoutId: "master",
        defaultLayoutId: "page",
        origin: "https://hall.example",
        delivery: "pages",
        publishTo: live,
      },
      layouts: injectBlogLayouts([
        {
          id: "master",
          root: { type: "region", children: [{ type: "static", html: "<header>Hall</header>" }, { type: "page" }] },
        },
        {
          id: "page",
          root: { type: "region", role: "main", children: [{ type: "zone", id: "main" }] },
        },
      ]),
      pages: [
        { id: "home", title: "Home", zones: { main: [{ type: "text", html: "<p>Welcome</p>" }] } },
        { id: "news", title: "News", type: "blog", fields: { pageSize: "10" }, zones: {} },
        { id: "news-index", title: "Index", type: "blog-index", parentId: "news", zones: {} },
        {
          id: "fair",
          title: "Fair",
          type: "article",
          parentId: "news",
          tags: ["hall"],
          fields: { date: "2026-01-01", precis: "Held over" },
          zones: { main: [{ type: "text", html: "<p>Fair body</p>" }] },
        },
      ],
    });

    const store = new SiteStore(
      join(root, "records"),
      join(root, "preview", "data", "site.json"),
      async () => 0,
      join(root, "history"),
      {
        publishDir: join(root, "publish"),
        shellIndex: join(root, "shell", "index.html"),
        bundleDir,
        skinDir,
      },
    );
    await store.writeFromDocument(document);
    await store.publish();

    const blogFile = join(root, "publish", "news", "index.html");
    const indexFile = join(root, "publish", "news", "news-index", "index.html");
    const homeBefore = await readFile(join(root, "publish", "index.html"), "utf8");
    const searchBefore = await readFile(join(root, "publish", "search-index.json"), "utf8");
    const [publishedFair] = blogCardsFromHtml(await readFile(blogFile, "utf8"));
    await writeFile(join(live, "keep.txt"), "untouched\n");

    const fair = await store.read("content", "fair");
    await store.write("content", "fair", { ...fair, title: "Fair edited" });
    await store.write("content", "secret", {
      id: "secret",
      title: "Secret draft",
      type: "article",
      parentId: "news",
      fields: { date: "2026-03-01", precis: "Not live" },
      zones: { main: { blocks: [{ kind: "text", heading: "", level: 2, html: "<p>Secret body</p>" }] } },
    });
    await store.write("content", "diary", {
      id: "diary",
      title: "Diary",
      type: "blog",
      zones: {},
    });
    await store.write("content", "note", {
      id: "note",
      title: "Diary note",
      type: "article",
      parentId: "diary",
      fields: { date: "2026-04-01" },
      zones: { main: { blocks: [{ kind: "text", heading: "", level: 2, html: "<p>Note body</p>" }] } },
    });

    expect(await store.publishedBlogIds()).toEqual(["news"]);
    await expect(store.publishQuickBlog("note", "diary")).rejects.toThrow(/Publish this blog/);
    await expect(readFile(join(root, "publish", "diary", "index.html"), "utf8")).rejects.toThrow();

    await store.write("content", "fresh", {
      id: "fresh",
      title: "Fresh post",
      type: "article",
      parentId: "news",
      fields: { date: "2026-06-01", precis: "Just in" },
      zones: { main: { blocks: [{ kind: "text", heading: "Hello", level: 2, html: "<p>Fresh body</p>" }] } },
    });
    const report = await store.publishQuickBlog("fresh", "news");
    expect(report.installed).toBe(live);
    expect(report.paths).toEqual(
      expect.arrayContaining(["news/fresh/index.html", "news/index.html", "news/news-index/index.html"]),
    );
    expect(report.paths).not.toContain("index.html");
    expect(report.paths).not.toContain("search-index.json");

    const blogHtml = await readFile(blogFile, "utf8");
    const blogCards = blogCardsFromHtml(blogHtml);
    expect(blogCards.map((card) => card.id)).toEqual(["fresh", "fair"]);
    expect(blogCards[1]).toEqual(publishedFair);
    expect(blogCards[0]?.href).toBe(hrefFor("news", "news/fresh"));
    expect(blogHtml).not.toContain("Secret draft");
    expect(blogHtml).not.toContain("Fair edited");
    expect(blogHtml).toContain("Fresh post");

    const indexCards = blogCardsFromHtml(await readFile(indexFile, "utf8"));
    expect(indexCards.map((card) => card.title)).toEqual(["Fresh post", "Fair"]);
    expect(indexCards[1]?.precis).toBe("Held over");

    const articleHtml = await readFile(join(root, "publish", "news", "fresh", "index.html"), "utf8");
    const articleCards = blogCardsFromHtml(articleHtml);
    expect(articleCards.map((card) => card.id)).toEqual(["fresh", "fair"]);
    expect(articleCards[1]?.title).toBe("Fair");
    expect(articleCards[1]?.href).toBe(hrefFor("news/fresh", "news/fair"));
    expect(articleHtml).toContain("Fresh body");
    expect(articleHtml).not.toContain("Secret");
    expect(articleHtml).not.toContain("Fair edited");
    await expect(readFile(join(root, "publish", "news", "secret", "index.html"), "utf8")).rejects.toThrow();

    expect(await readFile(join(root, "publish", "index.html"), "utf8")).toBe(homeBefore);
    expect(await readFile(join(root, "publish", "search-index.json"), "utf8")).toBe(searchBefore);
    expect(searchBefore).not.toContain("Fresh post");
    expect(searchBefore).not.toContain("Secret draft");

    expect(await readFile(join(live, "news", "index.html"), "utf8")).toBe(blogHtml);
    expect(await readFile(join(live, "news", "fresh", "index.html"), "utf8")).toContain("Fresh body");
    expect(await readFile(join(live, "keep.txt"), "utf8")).toBe("untouched\n");
    expect(await readFile(join(live, "search-index.json"), "utf8")).toBe(searchBefore);
    expect(await readFile(join(live, "index.html"), "utf8")).toBe(homeBefore);
  });
});
