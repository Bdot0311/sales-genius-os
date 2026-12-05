import { blogDbSnapshot } from "./blog-db-snapshot";
import { blogPosts } from "./blog-posts";
import { searchGuides } from "./search-guides";
import type { BlogPost } from "./blog-posts";
import { isRetired, rewriteRetiredLinks } from "./retired-posts";

/**
 * One list of live articles, earlier sources winning on a shared slug.
 *
 * Retired articles (see retired-posts.ts) are left out, and links inside the
 * remaining bodies that point at a retired article are repointed to the page
 * that replaced it, so neither the prerendered HTML nor the sitemap mentions
 * a URL that only redirects.
 */
export function mergePublicPosts(...sources: BlogPost[][]): BlogPost[] {
  const bySlug = new Map<string, BlogPost>();
  for (const posts of sources) {
    for (const post of posts) {
      if (isRetired(post.slug) || bySlug.has(post.slug) || !post.content.trim()) continue;
      bySlug.set(post.slug, { ...post, content: rewriteRetiredLinks(post.content) });
    }
  }
  return [...bySlug.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/** Public editorial content only; never serialize authenticated account data. */
export const publicBlogPosts = mergePublicPosts(searchGuides, blogDbSnapshot, blogPosts);