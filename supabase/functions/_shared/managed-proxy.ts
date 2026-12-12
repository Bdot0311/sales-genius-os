// Managed proxies: the paid add-on (MULTICHANNEL_SPEC.md D2, proxy_source
// 'managed'). Outreign buys one dedicated static ISP address per WhatsApp or
// LinkedIn account from ProxyWing (api.proxywing.com/v1, paid from the
// ProxyWing account balance) and bills the workspace for it on its Stripe
// subscription. Shared addresses are never used: LinkedIn flags accounts that
// sign in from an address strangers also use.
//
// Lifecycle:
//   connect     reuse an unheld address in the pool (same country, not about
//               to expire) or order a new one, hold it for the workspace,
//               raise the Stripe quantity and charge the prorated amount.
//               Nothing connects unless that charge is paid.
//   disconnect  the address goes back to the pool (user_id NULL) and the
//               quantity drops; the month already paid is not refunded.
//   invoice     each paid subscription invoice renews the workspace's held
//               addresses for the period it paid for.
//   expiry      an address nobody renews lapses at ProxyWing; its row is
//               dropped the next time the pool is read.
//
// Pure helpers here are tested in src/lib/managed-proxy.test.ts.

export const MANAGED_PROXY_PROVIDER = "proxywing";
export const PROXYWING_BASE = "https://api.proxywing.com/v1";

/** What the customer pays per account, in cents. */
export const MANAGED_PROXY_PRICE_CENTS = { month: 900, year: 10800 } as const;
export const MANAGED_PROXY_LOOKUP_KEY = {
  month: "outreign_managed_proxy_monthly",
  year: "outreign_managed_proxy_yearly",
} as const;
export type BillingInterval = keyof typeof MANAGED_PROXY_PRICE_CENTS;

/** Countries ProxyWing sells ISP addresses in. */
export const MANAGED_PROXY_COUNTRIES = ["US", "GB", "CA", "DE", "FR", "NL", "ES", "IT", "AU"] as const;
export type ManagedProxyCountry = typeof MANAGED_PROXY_COUNTRIES[number];

/** A pool address with less than this left isn't handed out again. */
export const POOL_MIN_REMAINING_MS = 3 * 24 * 60 * 60 * 1000;

export function isManagedProxyCountry(cc: string): cc is ManagedProxyCountry {
  return (MANAGED_PROXY_COUNTRIES as readonly string[]).includes(cc.toUpperCase());
}

export interface ProxyWingProduct {
  product_id: string;
  category?: string;
  group?: string;
  name: string;
  price_monthly: number;
}

/**
 * The single-address ISP product for a country. Product names read like
 * "1 Proxy ISP US"; ProxyWing may write the UK as UK or GB. Among matches the
 * single-address product wins, then the cheapest.
 */
export function productForCountry(products: readonly ProxyWingProduct[], country: string): ProxyWingProduct | null {
  const cc = country.toUpperCase();
  const codes = cc === "GB" ? ["GB", "UK"] : [cc];
  const matches = products.filter((p) => {
    if (p.category && p.category.toLowerCase() !== "isp") return false;
    return codes.some((c) => new RegExp(`\\b${c}\\b`).test(p.name.toUpperCase()));
  });
  if (matches.length === 0) return null;
  const single = (p: ProxyWingProduct) => /^\s*1\s+proxy\b/i.test(p.name);
  return [...matches].sort((a, b) => Number(single(b)) - Number(single(a)) || a.price_monthly - b.price_monthly)[0];
}

export interface ProxyWingProxy {
  id: string | number;
  ip: string;
  http_port: number | null;
  socks_port: number | null;
  username: string | null;
  password: string | null;
  location: string | null;
  expires_at: string | null;
}
export interface ProxyWingOrder {
  id: string;
  location: string | null;
  status: string | null;
  expires_at: string | null;
  proxies: ProxyWingProxy[];
}

/** The credentials the gateway opens, in the same shape as a BYOP proxy. */
export interface ManagedProxySecret {
  protocol: "http" | "socks5";
  host: string;
  port: number;
  username: string | null;
  password: string | null;
}

/** HTTP first (what the gateway's Playwright and Baileys agents use most), SOCKS5 if that's all there is. */
export function secretFromOrder(order: ProxyWingOrder): ManagedProxySecret | null {
  const p = order.proxies?.[0];
  if (!p || !p.ip) return null;
  if (p.http_port) return { protocol: "http", host: p.ip, port: p.http_port, username: p.username, password: p.password };
  if (p.socks_port) return { protocol: "socks5", host: p.ip, port: p.socks_port, username: p.username, password: p.password };
  return null;
}

/** Usable from a ProxyWing order list: active (or paid) and carrying credentials. */
export function orderReady(order: ProxyWingOrder): boolean {
  const s = (order.status ?? "").toLowerCase();
  if (s && !["active", "paid", "running"].includes(s)) return false;
  return secretFromOrder(order) !== null;
}

/** Months a paid invoice covers, from its subscription's billing interval. */
export function renewalMonths(interval: BillingInterval): 1 | 12 {
  return interval === "year" ? 12 : 1;
}

/**
 * Whether a held address needs extending after a paid invoice. It's renewed
 * when it would run out before the period just paid for ends, plus a few days
 * of margin, and never pushed more than one period past that.
 */
export function needsRenewal(expiresAt: string | null, periodEnd: Date, now = new Date()): boolean {
  if (!expiresAt) return true;
  const exp = new Date(expiresAt).getTime();
  if (Number.isNaN(exp)) return true;
  const target = Math.max(periodEnd.getTime(), now.getTime()) + POOL_MIN_REMAINING_MS;
  return exp < target;
}

/** The ProxyWing error code, from detail.error.code, if there is one. */
export function proxyWingErrorCode(body: unknown): string | null {
  const d = (body as { detail?: unknown } | null)?.detail;
  const code = (d as { error?: { code?: unknown } } | null)?.error?.code;
  return typeof code === "string" ? code : null;
}

/** A sentence for the person connecting, never ProxyWing's raw text. */
export function managedProxyErrorSentence(code: string | null, status: number): string {
  if (code && /balance|insufficient|funds/i.test(code)) {
    return "Managed proxies are unavailable right now. Try again later, or connect without one.";
  }
  if (status === 429) return "Too many proxy requests at once. Try again in a minute.";
  return "A managed proxy couldn't be set up right now. Try again, or connect without one.";
}

export class ProxyWingError extends Error {
  constructor(public status: number, public code: string | null) {
    super(`ProxyWing ${status}${code ? ` ${code}` : ""}`);
  }
}

export function proxyWingClient(apiKey: string, fetchImpl: typeof fetch = fetch) {
  const call = async <T>(method: string, path: string, body?: unknown, idempotencyKey?: string): Promise<T> => {
    const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}`, Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    const res = await fetchImpl(`${PROXYWING_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ProxyWingError(res.status, proxyWingErrorCode(data));
    return data as T;
  };
  return {
    products: async () => (await call<{ products?: ProxyWingProduct[] }>("GET", "/isp/products")).products ?? [],
    order: (productId: string, idempotencyKey: string) =>
      call<{ order_id: string; status?: string; total?: number }>(
        "POST", "/isp/orders", { product_id: productId, billing_cycle: "monthly" }, idempotencyKey),
    proxies: async () => (await call<{ orders?: ProxyWingOrder[] }>("GET", "/isp/proxies")).orders ?? [],
    extend: (orderId: string, months: 1 | 3 | 6 | 12, idempotencyKey: string) =>
      call<{ order_id: string; status?: string; next_due_date?: string }>(
        "POST", `/isp/orders/${encodeURIComponent(orderId)}/extend`, { cycle: months, cycle_type: "monthly" }, idempotencyKey),
  };
}
export type ProxyWingClient = ReturnType<typeof proxyWingClient>;
