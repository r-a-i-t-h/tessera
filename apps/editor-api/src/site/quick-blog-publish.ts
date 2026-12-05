import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ARTICLE_TYPE,
  BLOG_INDEX_TYPE,
  BLOG_TYPE,
  flattenPageTree,
  publishedPageTree,
  type SiteDocument,
} from "@r-a-i-t-h/tessera-model";
import {
  articleListingCards,
  blogCardsFromHtml,
  insertPublishedBlogCard,
  relocateBlogCard,
  replaceArticleCards,
} from "@r-a-i-t-h/tessera-extras";
import { writeTextAtomic } from "../store/fs.js";
import { DistError, emitSelectedPages, type DistTarget } from "./dist.js";

const MISSING_BLOG = "Publish this blog before QuickBlog can add an article to the live site.";

export function publishedHtmlFile(publishDir: string, pagePath: string): string {
  return pagePath ? join(publishDir, pagePath, "index.html") : join(publishDir, "index.html");
}

export function publishedHtmlPath(pagePath: string): string {
  return pagePath ? `${pagePath}/index.html` : "index.html";
}

/** Blog ids whose index page already has HTML in `publish/`. */
export function blogIdsWithPublishedIndex(document: SiteDocument, publishDir: string): string[] {
  let nodes;
  try {
    nodes = flattenPageTree(publishedPageTree(document));
  } catch {
    return [];
  }
  const ids: string[] = [];
  for (const node of nodes) {
    if (node.page.type !== BLOG_INDEX_TYPE || !node.page.parentId) continue;
    if (existsSync(publishedHtmlFile(publishDir, node.path))) ids.push(node.page.parentId);
  }
  return ids;
}

function pathsById(document: SiteDocument): Map<string, string> {
  return new Map(flattenPageTree(publishedPageTree(document)).map((node) => [node.page.id, node.path]));
}

async function readPublishedPage(publishDir: string, pagePath: string): Promise<string> {
  try {
    return await readFile(publishedHtmlFile(publishDir, pagePath), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new DistError(MISSING_BLOG);
    throw err;
  }
}

function documentForArticle(
  document: SiteDocument,
  blogId: string,
  articleId: string,
  listedIds: ReadonlySet<string>,
): SiteDocument {
  return {
    ...document,
    pages: document.pages.filter((page) => {
      if (page.type !== ARTICLE_TYPE || page.parentId !== blogId) return true;
      return page.id === articleId || listedIds.has(page.id);
    }),
  };
}

async function writeHtml(file: string, html: string): Promise<void> {
  await writeTextAtomic(file, html.endsWith("\n") ? html : `${html}\n`);
}

/**
 * Render the new article and insert one card into the blog and index HTML
 * already in `publish/`. Other articles in the document stay out of those pages.
 */
export async function addQuickBlogArticle(
  document: SiteDocument,
  target: DistTarget,
  articleId: string,
  blogId: string,
  options: { heroAssetIds?: readonly string[] } = {},
): Promise<{ paths: string[] }> {
  const paths = pathsById(document);
  const blogPath = paths.get(blogId);
  const blog = document.pages.find((page) => page.id === blogId && page.type === BLOG_TYPE);
  const index = document.pages.find((page) => page.type === BLOG_INDEX_TYPE && page.parentId === blogId);
  const indexPath = index ? paths.get(index.id) : undefined;
  if (!blog || blogPath === undefined || !index || indexPath === undefined) throw new DistError(MISSING_BLOG);
  const article = document.pages.find((page) => page.id === articleId);
  const articlePath = paths.get(articleId);
  if (!article || article.type !== ARTICLE_TYPE || article.parentId !== blogId || articlePath === undefined) {
    throw new DistError("That article is not on the site yet.");
  }

  const blogHtml = await readPublishedPage(target.publishDir, blogPath);
  const indexHtml = await readPublishedPage(target.publishDir, indexPath);
  const publishedCards = blogCardsFromHtml(blogHtml);
  const rendered = await emitSelectedPages(
    documentForArticle(document, blogId, articleId, new Set(publishedCards.map((card) => card.id))),
    target,
    [articleId],
    { heroAssetIds: options.heroAssetIds ?? [] },
  );
  const articleRel = publishedHtmlPath(articlePath);
  if (!rendered.paths.includes(articleRel)) throw new DistError("That article is not on the site yet.");

  const articleFile = publishedHtmlFile(target.publishDir, articlePath);
  const articleHtml = await readFile(articleFile, "utf8");
  const articleCard = blogCardsFromHtml(articleHtml).find((card) => card.id === articleId);
  if (!articleCard) throw new DistError("That article is not on the site yet.");
  const listed = articleListingCards(publishedCards, articleCard, blogPath, articlePath);
  await writeHtml(articleFile, replaceArticleCards(articleHtml, listed));

  const blogNext = insertPublishedBlogCard(blogHtml, relocateBlogCard(articleCard, articlePath, blogPath));
  if (blogNext !== blogHtml) await writeHtml(publishedHtmlFile(target.publishDir, blogPath), blogNext);
  const indexNext = insertPublishedBlogCard(indexHtml, relocateBlogCard(articleCard, articlePath, indexPath));
  if (indexNext !== indexHtml) await writeHtml(publishedHtmlFile(target.publishDir, indexPath), indexNext);

  const written = [...rendered.paths];
  for (const rel of [publishedHtmlPath(blogPath), publishedHtmlPath(indexPath)]) {
    if (!written.includes(rel)) written.push(rel);
  }
  return { paths: written };
}
