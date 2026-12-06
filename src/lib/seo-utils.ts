import { BRAND } from "./brand";
// Canonical domain for all absolute URLs
export const CANONICAL_DOMAIN = 'https://outreign.io';

/**
 * What OutReign is, in the one form every surface uses.
 *
 * The site title, homepage, llms.txt and schema used to describe the product
 * four ways ("outbound superpowers", "sales operations software", "B2B
 * outbound platform", "lead discovery platform"). Search engines and AI
 * answers trust an entity more when every source says the same thing, so this
 * sentence is copied verbatim into index.html, public/llms.txt,
 * public/llms-full.txt and the llms-txt function; seo-positioning.test.ts
 * fails if any of them drifts.
 */
export const OUTREIGN_DESCRIPTION =
  'OutReign is an AI SDR and cold email platform for founders and small B2B sales teams. ' +
  'Describe your ideal customer in plain English, get ranked prospects with verified emails, ' +
  'and let AI draft the outreach and work the replies.';

// Social card version. Bump this when the social preview image changes so
// X/LinkedIn/Facebook see a brand-new og:image URL and re-scrape it.
export const SOCIAL_CARD_VERSION = '8';

/**
 * The social card, in one place.
 *
 * This URL used to be written out by hand in ten page components, in
 * getOGImageUrl below, and as SEOHead's default. Changing the default alone
 * therefore did nothing: every page that matters passed its own copy of the
 * old value, so a new card would have shipped and appeared nowhere. A constant
 * removes the way that happens.
 */
export const DEFAULT_OG_IMAGE = 'https://outreign.io/outreign-social-card.png';

/**
 * Appends a stable version query param to social images for cache busting.
 */
export function withSocialVersion(url: string, version = SOCIAL_CARD_VERSION): string {
  if (!url || !version) return url;

  try {
    const parsed = new URL(url, CANONICAL_DOMAIN);
    parsed.searchParams.set('v', version);
    return parsed.toString();
  } catch {
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}v=${encodeURIComponent(version)}`;
  }
}

// Query params to strip from canonical URLs (tracking/duplicate content)
const TRACKING_PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'ref', 'fbclid', 'gclid', 'msclkid', 'mc_cid', 'mc_eid', '_ga'
];

/**
 * Generate a canonical URL from a path
 * Strips tracking parameters and normalizes the URL
 */
export function getCanonicalUrl(path: string, params?: Record<string, string>): string {
  // Ensure path starts with /
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  
  // Remove trailing slash (except for root)
  const cleanPath = normalizedPath === '/' ? '/' : normalizedPath.replace(/\/$/, '');
  
  // Build URL
  let url = `${CANONICAL_DOMAIN}${cleanPath}`;
  
  // Add non-tracking params if provided
  if (params) {
    const filteredParams = Object.entries(params)
      .filter(([key]) => !TRACKING_PARAMS.includes(key.toLowerCase()))
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
    
    if (filteredParams.length > 0) {
      url += `?${filteredParams.join('&')}`;
    }
  }
  
  return url.toLowerCase();
}

/**
 * Strip tracking parameters from current URL
 */
export function stripTrackingParams(url: string): string {
  try {
    const urlObj = new URL(url);
    TRACKING_PARAMS.forEach(param => urlObj.searchParams.delete(param));
    return urlObj.toString();
  } catch {
    return url;
  }
}

/**
 * Calculate reading time for content
 * Average reading speed: 200-250 words per minute
 */
export function calculateReadingTime(content: string, wordsPerMinute = 225): {
  minutes: number;
  text: string;
  words: number;
} {
  const words = content.trim().split(/\s+/).length;
  const minutes = Math.ceil(words / wordsPerMinute);
  
  return {
    minutes,
    text: minutes === 1 ? '1 min read' : `${minutes} min read`,
    words
  };
}

/**
 * Truncate text to a maximum length with ellipsis
 * Useful for meta descriptions (max 160 chars)
 */
export function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 3).trim() + '...';
}

/**
 * Longest <title> worth sending. Bing's Site Scan reports anything over 70
 * characters as "Title too long", and both engines cut the result line there.
 */
export const SEARCH_TITLE_MAX = 70;

/** Words a shortened title must not end on, because the sentence reads cut off. */
const DANGLING_WORDS = new Set([
  'a', 'an', 'and', 'or', 'the', 'to', 'of', 'for', 'with', 'in', 'on', 'vs', 'by', 'from', 'your',
]);

/**
 * Bring a title under SEARCH_TITLE_MAX without an ellipsis: drop a trailing
 * parenthetical, then cut on a word boundary and trim any connecting word or
 * punctuation left hanging at the end.
 */
export function clampTitle(title: string, max = SEARCH_TITLE_MAX): string {
  let clean = title.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  clean = clean.replace(/\s*\([^)]*\)\s*$/, '').trim();
  if (clean.length <= max) return clean;
  const words = clean.slice(0, max + 1).split(' ');
  if (clean.length > max) words.pop();
  while (words.length > 1 && DANGLING_WORDS.has(words[words.length - 1].toLowerCase().replace(/[^a-z]/g, ''))) {
    words.pop();
  }
  return words.join(' ').replace(/[\s:;,.\-–—|]+$/, '');
}

/**
 * Generate page title with site name suffix.
 *
 * The suffix is added only when it fits under SEARCH_TITLE_MAX. A long article
 * title keeps its own words instead, because those are what people search for.
 */
export function formatPageTitle(title: string, siteName = 'OutReign'): string {
  const lowerTitle = title.toLowerCase().trim();
  if (lowerTitle.includes(siteName.toLowerCase())) {
    return clampTitle(title);
  }
  // If the title is already the brand tagline, keep it as the exact homepage title.
  if (lowerTitle === BRAND.tagline.toLowerCase()) {
    return title;
  }
  const branded = `${title} | ${siteName}`;
  if (branded.length <= SEARCH_TITLE_MAX) return branded;
  return clampTitle(title);
}

/**
 * Search titles for articles whose own headline is too long to shorten by
 * cutting words. Keyed by slug; the on-page headline is unchanged.
 */
export const ARTICLE_SEARCH_TITLES: Record<string, string> = {
  'b2b-email-verification-guide': 'B2B Email Verification: Clean Data, Better Deliverability',
  'b2b-buying-intent-signals': "B2B Buying Intent Signals: Spot Who's Ready to Buy",
  'apollo-vs-instantly-vs-salesloft': 'Apollo vs Instantly vs Salesloft: Which Should You Use?',
  'what-is-icp-scoring': 'What Is ICP Scoring? Why It Replaces Manual Qualification',
};

/** The <title> for an article: its search title if one is set, then formatPageTitle. */
export function articleSearchTitle(post: { slug: string; title: string }): string {
  return formatPageTitle(ARTICLE_SEARCH_TITLES[post.slug] ?? post.title);
}

/**
 * Validate meta description length
 */
export function validateMetaDescription(description: string): {
  isValid: boolean;
  length: number;
  message: string;
} {
  const length = description.length;
  
  if (length < 50) {
    return { isValid: false, length, message: 'Too short (min 50 chars)' };
  }
  if (length > 160) {
    return { isValid: false, length, message: 'Too long (max 160 chars)' };
  }
  return { isValid: true, length, message: 'Good length' };
}

/**
 * Generate breadcrumb items from URL path
 */
export function generateBreadcrumbsFromPath(path: string): Array<{ name: string; url: string }> {
  const segments = path.split('/').filter(Boolean);
  const breadcrumbs: Array<{ name: string; url: string }> = [
    { name: 'Home', url: CANONICAL_DOMAIN }
  ];
  
  let currentPath = '';
  segments.forEach(segment => {
    currentPath += `/${segment}`;
    // Convert slug to readable name
    const name = segment
      .replace(/-/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());
    
    breadcrumbs.push({
      name,
      url: `${CANONICAL_DOMAIN}${currentPath}`
    });
  });
  
  return breadcrumbs;
}

/**
 * Format ISO date for schema.org
 */
export function formatSchemaDate(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toISOString();
}

/**
 * Generate excerpt from content for meta description
 */
export function generateExcerpt(content: string, maxLength = 160): string {
  // Remove HTML tags if present
  const textOnly = content.replace(/<[^>]*>/g, '');
  // Remove multiple spaces
  const cleaned = textOnly.replace(/\s+/g, ' ').trim();
  return truncateText(cleaned, maxLength);
}

/**
 * Check if current page should be indexed
 * Returns true for public pages, false for authenticated/admin pages
 */
export function shouldIndexPage(path: string): boolean {
  const noIndexPaths = [
    '/dashboard',
    '/admin',
    '/settings',
    '/auth',
    '/pipeline',
    '/leads',
    '/analytics',
    '/outreach',
    '/calendar',
    '/coach',
    '/saved-leads',
    '/integrations',
    '/confirmation'
  ];
  
  return !noIndexPaths.some(p => path.startsWith(p));
}

/**
 * OG Image URL - returns page-specific or default
 */
export function getOGImageUrl(pageName?: string): string {
  const defaultOG = DEFAULT_OG_IMAGE;

  // Add custom OG images here as they're created
  const ogImages: Record<string, string> = {
    home: defaultOG,
    pricing: defaultOG,
    // Add more as custom OG images are created
  };

  return pageName && ogImages[pageName] ? ogImages[pageName] : defaultOG;
}
