import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { 
  getCanonicalUrl, 
  formatPageTitle, 
  truncateText,
  calculateReadingTime,
  formatSchemaDate,
  shouldIndexPage,
  withSocialVersion,
  SOCIAL_CARD_VERSION,
  DEFAULT_OG_IMAGE,
  CANONICAL_DOMAIN 
} from '@/lib/seo-utils';

// Author interface for articles
interface Author {
  name: string;
  url?: string;
  image?: string;
}

interface SEOHeadProps {
  title?: string;
  description?: string;
  canonicalUrl?: string;
  ogImage?: string;
  /**
   * Title for og:title and twitter:title, when social should say something
   * different from the search result.
   *
   * One string used to drive <title>, og:title and twitter:title together, so
   * the page's positioning line and its search keywords could not both be
   * served: fixing the share preview meant gambling the ranking. They are
   * different jobs — search wants the words people type, social wants the line
   * that makes someone stop scrolling — and now they can differ. Defaults to
   * `title`, so every page that does not care is unaffected.
   */
  socialTitle?: string;
  /** og:description and twitter:description, when social should differ. Defaults to `description`. */
  socialDescription?: string;
  ogType?: 'website' | 'article' | 'product';
  noIndex?: boolean;
  keywords?: string;
  author?: string | Author | Author[];
  publishedTime?: string;
  modifiedTime?: string;
  section?: string;
  tags?: string[];
  locale?: string;
  alternateLocales?: string[];
  preloadImages?: string[];
  // Article-specific
  articleContent?: string; // For reading time calculation
}



export const SEOHead = ({
  title = "OutReign — The AI SDR That Runs Your Entire Outbound Pipeline",
  description = "OutReign is the AI SDR that replaces prospecting. Describe your customer, get ranked leads with verified emails, and let AI handle replies from Gmail.",
  canonicalUrl,
  ogImage = DEFAULT_OG_IMAGE,
  socialTitle,
  socialDescription,
  ogType = "website",
  noIndex = false,
  keywords = "sales automation, AI sales, lead generation, CRM, sales intelligence, email automation, sales coaching, SaaS sales, B2B sales, sales pipeline, AI lead scoring, sales productivity, outreach automation",
  author = "OutReign",
  publishedTime,
  modifiedTime,
  section,
  tags = [],
  locale = "en_US",
  alternateLocales = [],
  preloadImages = [],
  articleContent
}: SEOHeadProps) => {
  // Skipped during the homepage prerender (import.meta.env.SSR): the per-route
  // <head> is baked into index.html at build time by vite-plugin-seo-routes, so
  // emitting these hoistable tags into the server markup would only pollute the
  // #root string that hydrateRoot() adopts. React 19 re-applies them on the
  // client on mount. Dead-code-eliminated from the client bundle (SSR === false).
  if (import.meta.env.SSR) return null;

  const location = useLocation();

  // Generate full title with site name
  const fullTitle = formatPageTitle(title);
  const fullSocialTitle = socialTitle ? formatPageTitle(socialTitle) : fullTitle;
  
  // Truncate description to 160 chars
  const safeDescription = truncateText(description, 160);
  const safeSocialDescription = socialDescription ? truncateText(socialDescription, 160) : safeDescription;
  
  // Generate canonical URL from current path if not provided
  const fullCanonicalUrl = canonicalUrl || getCanonicalUrl(location.pathname);
  
  // Determine if page should be indexed
  const shouldIndex = !noIndex && shouldIndexPage(location.pathname);
  
  // Calculate reading time for articles
  const readingTime = articleContent ? calculateReadingTime(articleContent) : null;
  
  // Generate expanded keywords
  const expandedKeywords = [
    keywords,
    "best sales automation software",
    "AI sales tools",
    "sales CRM alternative",
    "lead generation software",
    "B2B sales platform",
    "sales engagement platform",
    "email outreach tool",
    "sales intelligence platform",
    "revenue operations software"
  ].join(', ');

  // Noindex when served from a preview/staging domain (e.g. outreign.lovable.app)
  // so Google doesn't mark those URLs as "Alternate pages with proper canonical tag"
  const onNonCanonicalDomain = typeof window !== 'undefined' &&
    window.location.hostname !== 'outreign.io' &&
    window.location.hostname !== 'localhost' &&
    !window.location.hostname.startsWith('127.');

  const robotsContent = (shouldIndex && !onNonCanonicalDomain)
    ? "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
    : "noindex, nofollow";
  
  // Normalize author(s) to array
  const authors: Author[] = Array.isArray(author) 
    ? author 
    : typeof author === 'string' 
      ? [{ name: author }]
      : [author];

  // Cache-bust social images so scrapers (X, LinkedIn, Facebook) treat
  // a bumped SOCIAL_CARD_VERSION as a brand-new URL and re-fetch.
  const versionedOgImage = withSocialVersion(ogImage);

  /*
   * The head is UPDATED, not re-rendered.
   *
   * These tags used to be returned as JSX and left to React 19's automatic
   * head hoisting. Hoisting appends: it does not reconcile against the tags
   * already in index.html, which vite-plugin-seo-routes has baked with this
   * route's real title, description, canonical and og:/twitter: values. So
   * every page shipped one set from the static shell and grew a second set on
   * hydration -- two of each robots, googlebot, description, og:* and
   * twitter:* tag. A crawler reading both descriptions returned them joined,
   * which is how the live homepage came to describe itself as
   * "...Start free., Give your outbound...".
   *
   * react-helmet-async was in package.json and imported nowhere, so it was
   * not deduping anything either.
   *
   * Upserting by selector gives exactly one of each: the baked tag is edited
   * in place on first load, and client-side navigation rewrites the same
   * nodes instead of stacking new ones. What this component adds, it also
   * removes when a later route stops needing it -- otherwise an article's
   * article:* tags would outlive the article.
   */
  const managed = useRef<Set<string>>(new Set());

  useEffect(() => {
    const head = document.head;

    /** One entry per tag this component owns, keyed by its selector. */
    const next = new Map<string, { selector: string; create: () => HTMLElement; content: string }>();

    const meta = (attr: 'name' | 'property', key: string, content: string | undefined | null) => {
      if (content === undefined || content === null || content === '') return;
      const selector = `meta[${attr}="${CSS.escape(key)}"]`;
      next.set(selector, {
        selector,
        content,
        create: () => {
          const el = document.createElement('meta');
          el.setAttribute(attr, key);
          return el;
        },
      });
    };

    const link = (rel: string, href: string) => {
      const selector = `link[rel="${CSS.escape(rel)}"]`;
      next.set(selector, {
        selector,
        content: href,
        create: () => {
          const el = document.createElement('link');
          el.setAttribute('rel', rel);
          return el;
        },
      });
    };

    document.title = fullTitle;

    meta('name', 'title', fullTitle);
    meta('name', 'description', safeDescription);
    meta('name', 'keywords', expandedKeywords);
    meta('name', 'author', authors.map((a) => a.name).join(', '));
    meta('name', 'robots', robotsContent);
    meta('name', 'googlebot', robotsContent);
    meta('name', 'bingbot', shouldIndex ? 'index, follow' : 'noindex, nofollow');
    meta('name', 'language', 'English');
    meta('name', 'geo.region', 'US');
    meta('name', 'geo.placename', 'United States');
    link('canonical', fullCanonicalUrl);

    meta('property', 'og:type', ogType);
    meta('property', 'og:url', fullCanonicalUrl);
    meta('property', 'og:title', fullSocialTitle);
    meta('property', 'og:description', safeSocialDescription);
    meta('property', 'og:image', versionedOgImage);
    meta('property', 'og:image:secure_url', versionedOgImage);
    meta('property', 'og:image:type', 'image/png');
    meta('property', 'og:updated_time', String(SOCIAL_CARD_VERSION));
    meta('property', 'og:image:width', '1200');
    meta('property', 'og:image:height', '630');
    meta('property', 'og:site_name', 'OutReign');
    meta('property', 'og:locale', locale);

    meta('name', 'twitter:card', 'summary_large_image');
    meta('name', 'twitter:site', '@buildwitbrandon');
    meta('name', 'twitter:creator', '@buildwitbrandon');
    meta('name', 'twitter:title', fullSocialTitle);
    meta('name', 'twitter:description', safeSocialDescription);
    meta('name', 'twitter:image', versionedOgImage);

    if (readingTime) {
      meta('name', 'twitter:label1', 'Reading time');
      meta('name', 'twitter:data1', readingTime.text);
    }

    if (ogType === 'article') {
      if (publishedTime) meta('property', 'article:published_time', formatSchemaDate(publishedTime));
      if (modifiedTime) meta('property', 'article:modified_time', formatSchemaDate(modifiedTime));
      if (section) meta('property', 'article:section', section);
    }

    meta('name', 'theme-color', '#8B5CF6');
    meta('name', 'application-name', 'OutReign');
    meta('name', 'referrer', 'origin-when-cross-origin');
    meta('name', 'format-detection', 'telephone=no');
    meta('name', 'ai-content-declaration', 'human-created');

    for (const entry of next.values()) {
      const existing = head.querySelector<HTMLElement>(entry.selector);
      const el = existing ?? entry.create();
      if (el.tagName === 'LINK') el.setAttribute('href', entry.content);
      else el.setAttribute('content', entry.content);
      if (!existing) head.appendChild(el);
      el.setAttribute('data-seo-head', '');
    }

    /*
     * Anything this component set on a previous route and no longer wants.
     * Only tags it created are removed -- a baked tag it merely edited keeps
     * its last value rather than disappearing, which is what a crawler
     * arriving mid-navigation should still see.
     */
    for (const selector of managed.current) {
      if (next.has(selector)) continue;
      const stale = head.querySelector<HTMLElement>(selector);
      if (stale?.hasAttribute('data-seo-head')) stale.remove();
    }
    managed.current = new Set(next.keys());
  });

  /*
   * Nothing is rendered. Returning head elements is what caused the
   * duplication; the effect above owns every tag this component manages.
   */
  return null;
};
