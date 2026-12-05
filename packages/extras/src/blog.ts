import { blogHeroStyle, blogHeroWidth, type Page, type SiteDocument } from "@r-a-i-t-h/tessera-model";
import { hrefForPage, type ComponentFn } from "@r-a-i-t-h/tessera-renderer";
import type { BlogCard } from "./blog-runtime.js";
import { formatDate } from "./format-date.js";

function embed(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function pageSize(page: Page): number {
  const raw = page.fields?.pageSize?.trim() ?? "";
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 10;
}

function byDate(a: Page, b: Page): number {
  const left = a.fields?.date ?? "";
  const right = b.fields?.date ?? "";
  if (left === right) return a.title.localeCompare(b.title);
  return left < right ? 1 : -1;
}

function blogPage(document: SiteDocument, page: Page): Page | undefined {
  if (!page.parentId) return undefined;
  const parent = document.pages.find((item) => item.id === page.parentId);
  return parent?.type === "blog" ? parent : undefined;
}

function indexPage(document: SiteDocument, blog: Page): Page | undefined {
  return document.pages.find((page) => page.type === "blog-index" && page.parentId === blog.id);
}

function articlesFor(document: SiteDocument, blog: Page): Page[] {
  return document.pages.filter((page) => page.type === "article" && page.parentId === blog.id).sort(byDate);
}

function card(ctx: Parameters<ComponentFn>[0], page: Page): BlogCard {
  const hero = page.fields?.hero?.trim() ?? "";
  const date = page.fields?.date ?? "";
  return {
    id: page.id,
    title: page.title,
    date,
    dateLabel: date ? formatDate(date) : "",
    precis: page.fields?.precis ?? "",
    tags: page.tags ?? [],
    href: hrefForPage(ctx, page.id),
    heroHtml: hero ? ctx.mediaHtml(hero) : "",
  };
}

function heroWrap(inner: string, blogFields: Page["fields"]): string {
  const style = blogHeroStyle(blogFields);
  const width = blogHeroWidth(blogFields);
  const widthAttr = style !== "side" && width !== "full" ? ` data-width="${width}"` : "";
  return `<div class="tessera-blog-hero"${widthAttr}>${inner}</div>`;
}

function hashHref(base: string, suffix: string): string {
  if (!suffix) return base;
  return base.startsWith("#") ? `${base}/${suffix}` : `${base}#${suffix}`;
}

export const blogArticle: ComponentFn = (ctx) => {
  const page = ctx.page;
  const blog = blogPage(ctx.document, page);
  const index = blog ? indexPage(ctx.document, blog) : undefined;
  const blogHref = blog ? hrefForPage(ctx, blog.id) : "#";
  const indexHref = index ? hrefForPage(ctx, index.id) : blogHref;
  const same = blog ? articlesFor(ctx.document, blog) : [];
  const payload = {
    kind: "article",
    pageId: page.id,
    date: page.fields?.date ?? "",
    blogHref,
    indexHref,
    cards: same.map((item) => card(ctx, item)),
  };
  const hero = page.fields?.hero?.trim() ?? "";
  const heroHtml = hero ? heroWrap(ctx.mediaHtml(hero), blog?.fields) : "";
  const author = page.fields?.author?.trim() ?? "";
  const byline = [page.fields?.date ? formatDate(page.fields.date) : "", author].filter(Boolean).join(" · ");
  const tags = (page.tags ?? [])
    .map((tag) => {
      const href = hashHref(indexHref, `tag/${encodeURIComponent(tag)}`);
      return `<a href="${ctx.escapeHtml(href)}">${ctx.escapeHtml(tag)}</a>`;
    })
    .join(" ");
  const title = ctx.escapeHtml(page.title);
  const body = ctx.renderBlocks(ctx.zones.get("main") ?? []);
  const style = blogHeroStyle(blog?.fields);
  const bodyHtml = `<div class="tessera-blog-body">${body}</div>`;
  const content =
    style === "side" && heroHtml
      ? `<div class="tessera-blog-content">${bodyHtml}${heroHtml}</div>`
      : `<div class="tessera-blog-content">${heroHtml}${bodyHtml}</div>`;
  return `<article data-tessera-blog="article" data-hero="${style}">
    <script type="application/json" class="tessera-blog-data">${embed(payload)}</script>
    <div class="tessera-blog-live">
      <h1>${title}</h1>
      ${byline ? `<p class="tessera-blog-byline">${ctx.escapeHtml(byline)}</p>` : ""}
      ${tags ? `<p class="tessera-blog-tags">${tags}</p>` : ""}
      ${content}
      <nav class="tessera-blog-neighbors" aria-label="Article"></nav>
    </div>
    <p class="tessera-blog-pending" hidden>This article is not yet available.</p>
  </article>`;
};

export const blogFeed: ComponentFn = (ctx) => {
  const blog = ctx.page;
  const index = indexPage(ctx.document, blog);
  const blogHref = hrefForPage(ctx, blog.id);
  const indexHref = index ? hrefForPage(ctx, index.id) : "";
  const payload = {
    kind: "feed",
    pageId: blog.id,
    pageSize: pageSize(blog),
    indexHref,
    blogHref,
    cards: articlesFor(ctx.document, blog).map((page) => card(ctx, page)),
  };
  const indexLink = indexHref ? `<p class="tessera-blog-index-link"><a href="${ctx.escapeHtml(indexHref)}">Index</a></p>` : "";
  return `<section data-tessera-blog="feed">
    <script type="application/json" class="tessera-blog-data">${embed(payload)}</script>
    <nav class="tessera-blog-tags" aria-label="Tags"></nav>
    <div class="tessera-blog-mount">${payload.cards.map((item) => publishedCard(item)).join("")}</div>
    <nav class="tessera-blog-pager" aria-label="Pages"></nav>
    ${indexLink}
  </section>`;
};

export const blogIndex: ComponentFn = (ctx) => {
  const index = ctx.page;
  const blog = index.parentId ? ctx.document.pages.find((page) => page.id === index.parentId) : undefined;
  const cards = blog && blog.type === "blog" ? articlesFor(ctx.document, blog).map((page) => card(ctx, page)) : [];
  const payload = { kind: "index", pageId: index.id, cards };
  return `<section data-tessera-blog="index">
    <script type="application/json" class="tessera-blog-data">${embed(payload)}</script>
    <div class="tessera-blog-tools">
      <nav class="tessera-blog-tags" aria-label="Tags"></nav>
      <p><label>Search <input class="tessera-blog-query" type="search" /></label></p>
    </div>
    <div class="tessera-blog-mount">${cards.map((item) => publishedIndexRow(item)).join("")}</div>
  </section>`;
};

function publishedCard(card: BlogCard): string {
  const hero = card.heroHtml ? `<div class="tessera-blog-hero">${card.heroHtml}</div>` : "";
  const precis = card.precis ? `<p>${escape(card.precis)}</p>` : "";
  return `<article class="tessera-blog-card">${hero}<h2><a href="${escape(card.href)}">${escape(card.title)}</a></h2><p class="tessera-blog-meta"><time datetime="${escape(card.date)}">${escape(card.dateLabel)}</time></p>${precis}</article>`;
}

function publishedIndexRow(card: BlogCard): string {
  const tags = card.tags.map((tag) => `<span>${escape(tag)}</span>`).join(" ");
  return `<p class="tessera-blog-index-row"><time datetime="${escape(card.date)}">${escape(card.dateLabel)}</time> <a href="${escape(card.href)}">${escape(card.title)}</a> ${tags}</p>`;
}

function escape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const BLOG_DATA_SCRIPT = /<script\b[^>]*class="tessera-blog-data"[^>]*>([\s\S]*?)<\/script>/;

type BlogPayload = Record<string, unknown> & { kind?: unknown; cards: BlogCard[]; pageSize?: unknown };

function isBlogCard(value: unknown): value is BlogCard {
  if (!value || typeof value !== "object") return false;
  const card = value as Partial<BlogCard>;
  return (
    typeof card.id === "string" &&
    typeof card.title === "string" &&
    typeof card.date === "string" &&
    typeof card.dateLabel === "string" &&
    typeof card.precis === "string" &&
    typeof card.href === "string" &&
    typeof card.heroHtml === "string" &&
    Array.isArray(card.tags) &&
    card.tags.every((tag) => typeof tag === "string")
  );
}

function readBlogPayload(html: string): { payload: BlogPayload; cards: BlogCard[]; script: string; body: string } | undefined {
  const match = BLOG_DATA_SCRIPT.exec(html);
  const body = match?.[1];
  if (!match || body === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const payload = parsed as BlogPayload;
  if (!Array.isArray(payload.cards) || !payload.cards.every(isBlogCard)) return undefined;
  return { payload, cards: payload.cards, script: match[0], body };
}

/** Cards embedded in a published blog, index, or article page. */
export function blogCardsFromHtml(html: string): BlogCard[] {
  const found = readBlogPayload(html);
  if (!found) throw new Error("Published blog HTML has no article list.");
  return found.cards;
}

function compareBlogCards(a: BlogCard, b: BlogCard): number {
  if (a.date === b.date) return a.title.localeCompare(b.title);
  return a.date < b.date ? 1 : -1;
}

/** Insert `card` in newest-first order. An id that is already listed is left as it is. */
export function insertBlogCardInOrder(cards: readonly BlogCard[], card: BlogCard): BlogCard[] {
  if (cards.some((item) => item.id === card.id)) return [...cards];
  const next = [...cards];
  const index = next.findIndex((item) => compareBlogCards(card, item) < 0);
  if (index < 0) next.push(card);
  else next.splice(index, 0, card);
  return next;
}

function pageDir(path: string): string {
  return path.replace(/^\/+|\/+$/g, "");
}

function isUntouchedUrl(href: string): boolean {
  return (
    /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(href) ||
    href.startsWith("/") ||
    href.startsWith("#") ||
    href.startsWith("data:") ||
    href.startsWith("mailto:") ||
    href.startsWith("tel:")
  );
}

function resolveSitePath(fromPath: string, relative: string): { path: string; directory: boolean } {
  const directory = relative.endsWith("/");
  const stack = pageDir(fromPath).split("/").filter(Boolean);
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  return { path: stack.join("/"), directory };
}

function relativeFrom(fromPath: string, target: string, directory: boolean): string {
  const prefix = pageDir(fromPath) ? "../".repeat(pageDir(fromPath).split("/").length) : "./";
  if (!target) return prefix;
  return `${prefix}${target}${directory ? "/" : ""}`;
}

/** Rewrite a page-relative URL from one published directory to another. */
export function relocateRelativeUrl(href: string, fromPath: string, toPath: string): string {
  if (!href || isUntouchedUrl(href) || pageDir(fromPath) === pageDir(toPath)) return href;
  const hash = href.indexOf("#");
  const beforeHash = hash === -1 ? href : href.slice(0, hash);
  const hashSuffix = hash === -1 ? "" : href.slice(hash);
  const queryAt = beforeHash.indexOf("?");
  const pathPart = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  const suffix = (queryAt === -1 ? "" : beforeHash.slice(queryAt)) + hashSuffix;
  const resolved = resolveSitePath(fromPath, pathPart);
  return `${relativeFrom(toPath, resolved.path, resolved.directory)}${suffix}`;
}

function relocateHeroHtml(html: string, fromPath: string, toPath: string): string {
  if (!html || pageDir(fromPath) === pageDir(toPath)) return html;
  return html.replace(/\b(src|href)="([^"]*)"/g, (_match, attr: string, url: string) => {
    return `${attr}="${relocateRelativeUrl(url, fromPath, toPath)}"`;
  });
}

/** Copy a card, rewriting its links for a page at `toPath`. */
export function relocateBlogCard(card: BlogCard, fromPath: string, toPath: string): BlogCard {
  if (pageDir(fromPath) === pageDir(toPath)) return card;
  return {
    ...card,
    href: relocateRelativeUrl(card.href, fromPath, toPath),
    heroHtml: relocateHeroHtml(card.heroHtml, fromPath, toPath),
  };
}

/**
 * Cards for a newly published article: the live listing, with links for the
 * article's directory, plus this article.
 */
export function articleListingCards(
  publishedCards: readonly BlogCard[],
  articleCard: BlogCard,
  fromPath: string,
  articlePath: string,
): BlogCard[] {
  const relocated = publishedCards
    .filter((card) => card.id !== articleCard.id)
    .map((card) => relocateBlogCard(card, fromPath, articlePath));
  return insertBlogCardInOrder(relocated, articleCard);
}

function replaceScript(html: string, script: string, body: string, payload: unknown): string {
  const start = html.indexOf(script);
  const openLength = script.indexOf(">") + 1;
  if (start < 0 || openLength <= 0) throw new Error("Published blog HTML has no article list.");
  const bodyStart = start + openLength;
  const bodyEnd = bodyStart + body.length;
  if (html.slice(bodyStart, bodyEnd) !== body) throw new Error("Published blog HTML has no article list.");
  return html.slice(0, bodyStart) + embed(payload) + html.slice(bodyEnd);
}

function replaceMount(html: string, inner: string): string {
  const open = `<div class="tessera-blog-mount">`;
  const start = html.indexOf(open);
  if (start < 0) throw new Error("Published blog HTML has no article list.");
  const contentStart = start + open.length;
  let depth = 1;
  let cursor = contentStart;
  while (cursor < html.length && depth > 0) {
    const nextOpen = html.indexOf("<div", cursor);
    const nextClose = html.indexOf("</div>", cursor);
    if (nextClose < 0) throw new Error("Published blog HTML has no article list.");
    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth += 1;
      cursor = nextOpen + 4;
      continue;
    }
    depth -= 1;
    if (depth === 0) return html.slice(0, contentStart) + inner + html.slice(nextClose);
    cursor = nextClose + "</div>".length;
  }
  throw new Error("Published blog HTML has no article list.");
}

function feedPageSize(payload: BlogPayload): number {
  const parsed = typeof payload.pageSize === "number" ? payload.pageSize : Number(payload.pageSize);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 10;
}

/**
 * Insert one card into a published blog feed or index page.
 * Existing card objects stay as they are. A card id that is already present
 * leaves the HTML unchanged.
 */
export function insertPublishedBlogCard(html: string, card: BlogCard): string {
  const found = readBlogPayload(html);
  if (!found) throw new Error("Published blog HTML has no article list.");
  if (found.cards.some((item) => item.id === card.id)) return html;
  const kind = found.payload.kind;
  if (kind !== "feed" && kind !== "index") throw new Error("Published blog HTML has no article list.");
  const cards = insertBlogCardInOrder(found.cards, card);
  const next = replaceScript(html, found.script, found.body, { ...found.payload, cards });
  const mount =
    kind === "feed"
      ? cards.slice(0, feedPageSize(found.payload)).map((item) => publishedCard(item)).join("")
      : cards.map((item) => publishedIndexRow(item)).join("");
  return replaceMount(next, mount);
}

/** Replace the sibling cards embedded in a published article page. */
export function replaceArticleCards(html: string, cards: BlogCard[]): string {
  const found = readBlogPayload(html);
  if (!found || found.payload.kind !== "article") throw new Error("Published article HTML has no article list.");
  return replaceScript(html, found.script, found.body, { ...found.payload, cards });
}
