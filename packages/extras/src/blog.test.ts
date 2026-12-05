import { parseSiteDocument } from "@r-a-i-t-h/tessera-model";
import { ComponentRegistry, escapeHtml, hrefFor, type RenderContext } from "@r-a-i-t-h/tessera-renderer";
import { describe, expect, it } from "vitest";
import {
  articleListingCards,
  blogArticle,
  blogCardsFromHtml,
  blogFeed,
  blogIndex,
  insertPublishedBlogCard,
  relocateBlogCard,
  replaceArticleCards,
} from "./blog.js";
import type { BlogCard } from "./blog-runtime.js";

function minimalCtx(overrides: Partial<RenderContext> = {}): RenderContext {
  const document = parseSiteDocument({
    version: 2,
    site: { id: "test", title: "Test", homePageId: "home" },
    layouts: [{ id: "l", root: { type: "region", children: [{ type: "page" }] } }],
    pages: [
      { id: "news", title: "News", type: "blog", fields: { heroStyle: "side" }, zones: {} },
      {
        id: "post",
        title: "Hello",
        type: "article",
        parentId: "news",
        fields: { date: "2026-01-01", hero: "pic" },
        zones: { main: [{ type: "text", html: "<p>Body copy</p>" }] },
      },
    ],
  });
  const page = document.pages[1]!;
  const registry = new ComponentRegistry();
  return {
    document,
    page,
    profile: { layoutId: "tessera-article", layoutSource: "type", typeId: "article" },
    zones: new Map(Object.entries(page.zones ?? {})),
    registry,
    renderBlocks: (blocks) =>
      blocks.map((b) => (b.type === "text" ? b.html : "")).join(""),
    mediaHtml: () => '<img src="./media/pic.jpg" alt="" />',
    escapeHtml,
    assetUrl: (url) => url,
    ...overrides,
  };
}

describe("blogArticle", () => {
  it("places body before hero in side mode so the content grid shares one row", () => {
    const html = blogArticle(minimalCtx());
    expect(html).toContain('data-hero="side"');
    expect(html).toMatch(
      /<div class="tessera-blog-content"><div class="tessera-blog-body"><p>Body copy<\/p><\/div><div class="tessera-blog-hero">/,
    );
  });

  it("keeps hero above body for banner mode", () => {
    const ctx = minimalCtx();
    ctx.document.pages[0]!.fields = { heroStyle: "banner" };
    const html = blogArticle(ctx);
    expect(html).toMatch(
      /<div class="tessera-blog-content"><div class="tessera-blog-hero">[\s\S]*<div class="tessera-blog-body">/,
    );
  });
});

function card(partial: Partial<BlogCard> & Pick<BlogCard, "id" | "title" | "date">): BlogCard {
  return {
    dateLabel: partial.date,
    precis: "",
    tags: [],
    href: `./${partial.id}/`,
    heroHtml: "",
    ...partial,
  };
}

describe("published blog cards", () => {
  it("rewrites a card from the blog directory to the article directory", () => {
    const original = card({
      id: "fair",
      title: "Fair",
      date: "2026-01-01",
      href: "../news/fair/",
      heroHtml: '<img src="../media/pic.jpg" alt="Fair" />',
    });
    const moved = relocateBlogCard(original, "news", "news/fresh");
    expect(moved.href).toBe("../../news/fair/");
    expect(moved.heroHtml).toBe('<img src="../../media/pic.jpg" alt="Fair" />');
    expect(original.href).toBe("../news/fair/");
    expect(relocateBlogCard(moved, "news/fresh", "news").href).toBe(hrefFor("news", "news/fair"));
  });

  it("inserts one feed card and leaves the existing card object unchanged", () => {
    const document = parseSiteDocument({
      version: 2,
      site: { id: "test", title: "Test", homePageId: "news" },
      layouts: [{ id: "l", root: { type: "region", children: [{ type: "page" }] } }],
      pages: [
        { id: "news", title: "News", type: "blog", fields: { pageSize: "10" }, zones: {} },
        {
          id: "fair",
          title: "Fair",
          type: "article",
          parentId: "news",
          fields: { date: "2026-01-01", precis: "Held over", hero: "pic" },
          zones: {},
        },
      ],
    });
    const page = document.pages[0]!;
    const html = blogFeed({
      document,
      page,
      profile: { layoutId: "tessera-blog", layoutSource: "type", typeId: "blog" },
      zones: new Map(),
      registry: new ComponentRegistry(),
      renderBlocks: () => "",
      mediaHtml: (id) => (id === "pic" ? '<img src="./media/pic.jpg" alt="" />' : ""),
      escapeHtml,
      pageHref: (pageId) => hrefFor("", pageId === "news" ? "" : pageId),
    });
    const [existing] = blogCardsFromHtml(html);
    const next = insertPublishedBlogCard(
      html,
      card({ id: "fresh", title: "Fresh", date: "2026-06-01", precis: "New", href: "./fresh/" }),
    );
    const cards = blogCardsFromHtml(next);
    expect(cards.map((item) => item.id)).toEqual(["fresh", "fair"]);
    expect(cards[1]).toEqual(existing);
    const mountStart = next.indexOf('<div class="tessera-blog-mount">');
    const pager = next.indexOf('<nav class="tessera-blog-pager"');
    const mount = next.slice(mountStart, pager);
    expect(mount).toContain("Fresh");
    expect(mount.match(/Fair/g)).toHaveLength(1);
    expect(mount.match(/Held over/g)).toHaveLength(1);
    expect(mount).toContain("./media/pic.jpg");
    expect(next.match(/<div class="tessera-blog-mount">/g)).toHaveLength(1);
    expect(insertPublishedBlogCard(next, card({ id: "fresh", title: "Fresh", date: "2026-06-01" }))).toBe(next);
  });

  it("inserts an index row without rewriting the rows already published", () => {
    const document = parseSiteDocument({
      version: 2,
      site: { id: "test", title: "Test", homePageId: "home" },
      layouts: [{ id: "l", root: { type: "region", children: [{ type: "page" }] } }],
      pages: [
        { id: "home", title: "Home", zones: {} },
        { id: "news", title: "News", type: "blog", zones: {} },
        { id: "news-index", title: "Index", type: "blog-index", parentId: "news", zones: {} },
        {
          id: "fair",
          title: "Fair",
          type: "article",
          parentId: "news",
          tags: ["hall"],
          fields: { date: "2026-03-01" },
          zones: {},
        },
      ],
    });
    const page = document.pages.find((item) => item.id === "news-index")!;
    const html = blogIndex({
      document,
      page,
      profile: { layoutId: "tessera-blog-index", layoutSource: "type", typeId: "blog-index" },
      zones: new Map(),
      registry: new ComponentRegistry(),
      renderBlocks: () => "",
      mediaHtml: () => "",
      escapeHtml,
    });
    const [existing] = blogCardsFromHtml(html);
    const next = insertPublishedBlogCard(
      html,
      card({ id: "older", title: "Older", date: "2026-01-01", href: "#older" }),
    );
    const cards = blogCardsFromHtml(next);
    expect(cards.map((item) => item.id)).toEqual(["fair", "older"]);
    expect(cards[0]).toEqual(existing);
    expect(next).toContain("Older");
    expect(next).toContain("Fair");
  });

  it("builds the article sibling list from the published cards plus the new article", () => {
    const published = [
      card({ id: "fair", title: "Fair", date: "2026-01-01", href: "../news/fair/", precis: "Old precis" }),
    ];
    const fresh = card({ id: "fresh", title: "Fresh", date: "2026-06-01", href: "../../news/fresh/" });
    const cards = articleListingCards(published, fresh, "news", "news/fresh");
    expect(cards.map((item) => item.id)).toEqual(["fresh", "fair"]);
    expect(cards[1]?.precis).toBe("Old precis");
    expect(cards[1]?.href).toBe("../../news/fair/");
    const html = blogArticle(minimalCtx());
    const replaced = replaceArticleCards(html, cards);
    expect(replaced).toContain("Body copy");
    expect(blogCardsFromHtml(replaced).map((item) => item.id)).toEqual(["fresh", "fair"]);
    expect(replaced).not.toContain('"id":"post"');
  });
});
