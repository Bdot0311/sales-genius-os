/**
 * Settings lives at /settings. Campaign-setup emails and a few older links
 * still open /dashboard/settings, which the router used to send to Not Found.
 */

export const LEGACY_SETTINGS_PATH = "/dashboard/settings";
export const SETTINGS_PATH = "/settings";
export const CAMPAIGN_ACCESS_SEARCH = "?tab=support-access";

/** Keep the query and hash. A bare Navigate to "/settings" drops ?tab=. */
export function settingsLocationFromLegacy(search = "", hash = ""): string {
  const query = search && !search.startsWith("?") ? `?${search}` : search;
  const fragment = hash && !hash.startsWith("#") ? `#${hash}` : hash;
  return `${SETTINGS_PATH}${query}${fragment}`;
}
