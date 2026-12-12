// The database and billing half of managed proxies. The rules and the
// ProxyWing client are in managed-proxy.ts; read that file's header first.
import Stripe from "https://esm.sh/stripe@18.5.0";
import type { SupabaseClient } from "npm:@supabase/supabase-js@^2.76.1";
import { seal, sealedToRow } from "./channel-crypto.ts";
import {
  MANAGED_PROXY_LOOKUP_KEY,
  MANAGED_PROXY_PRICE_CENTS,
  MANAGED_PROXY_PROVIDER,
  POOL_MIN_REMAINING_MS,
  ProxyWingError,
  managedProxyErrorSentence,
  needsRenewal,
  orderReady,
  productForCountry,
  proxyWingClient,
  renewalMonths,
  secretFromOrder,
  type BillingInterval,
  type ProxyWingClient,
  type ProxyWingOrder,
} from "./managed-proxy.ts";

type Result<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string };

const log = (s: string, d?: unknown) => console.log(`[managed-proxy] ${s}${d ? " " + JSON.stringify(d) : ""}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function managedProxyConfigured(): boolean {
  return Boolean(Deno.env.get("PROXYWING_API_KEY") && Deno.env.get("STRIPE_SECRET_KEY"));
}

export function newStripe(): Stripe {
  return new Stripe(Deno.env.get("STRIPE_SECRET_KEY") ?? "", { apiVersion: "2025-08-27.basil" });
}

function client(): ProxyWingClient {
  return proxyWingClient(Deno.env.get("PROXYWING_API_KEY") ?? "");
}

function sameCountry(location: string | null, cc: string): boolean {
  const l = (location ?? "").toUpperCase();
  return l === cc || (cc === "GB" && l === "UK");
}

/** Store a ProxyWing order as a sealed managed proxy held by this workspace. */
async function storeOrder(
  admin: SupabaseClient, order: ProxyWingOrder, ownerId: string, country: string, kek: Uint8Array, kekVersion: number,
): Promise<string | null> {
  const secret = secretFromOrder(order);
  if (!secret) return null;
  const id = crypto.randomUUID();
  const sealed = await seal(JSON.stringify(secret), kek, kekVersion, id);
  const expires = order.expires_at ?? order.proxies[0]?.expires_at ?? null;
  const { error } = await admin.from("channel_proxies").insert({
    id,
    user_id: ownerId,
    source: "managed",
    protocol: secret.protocol,
    label: "Managed proxy",
    country_code: country,
    host_hint: `${secret.host.slice(0, 3)}…:${secret.port}`,
    provider: MANAGED_PROXY_PROVIDER,
    provider_order_id: String(order.id),
    expires_at: expires,
    ...sealedToRow(sealed),
  });
  if (error) {
    log("store failed", { order: order.id, error: error.message });
    return null;
  }
  return id;
}

/**
 * Hold one managed address for the workspace: an unheld one from the pool in
 * that country, else a ProxyWing order nobody holds yet (an earlier connect
 * that timed out), else a new order. The row comes back held (user_id set)
 * but not yet attached to a connection.
 */
export async function acquireManagedProxy(
  admin: SupabaseClient,
  ownerId: string,
  country: string,
  kek: Uint8Array,
  kekVersion: number,
): Promise<Result<{ proxyId: string; reused: boolean }>> {
  const cc = country.toUpperCase();
  const now = Date.now();

  // Lapsed and unheld: ProxyWing no longer serves them.
  await admin.from("channel_proxies").delete()
    .eq("source", "managed").is("user_id", null).is("assigned_connection_id", null)
    .lt("expires_at", new Date(now).toISOString());

  const { data: pool } = await admin.from("channel_proxies").select("id")
    .eq("source", "managed").is("user_id", null).is("assigned_connection_id", null)
    .eq("country_code", cc).eq("healthy", true)
    .gt("expires_at", new Date(now + POOL_MIN_REMAINING_MS).toISOString())
    .order("expires_at", { ascending: false }).limit(5);
  for (const row of (pool ?? []) as Array<{ id: string }>) {
    const { data: held } = await admin.from("channel_proxies").update({ user_id: ownerId })
      .eq("id", row.id).is("user_id", null).is("assigned_connection_id", null).select("id").maybeSingle();
    if (held) return { ok: true, proxyId: row.id, reused: true };
  }

  const pw = client();
  try {
    const known = async () => {
      const { data } = await admin.from("channel_proxies").select("provider_order_id")
        .eq("provider", MANAGED_PROXY_PROVIDER).not("provider_order_id", "is", null);
      return new Set(((data ?? []) as Array<{ provider_order_id: string }>).map((r) => r.provider_order_id));
    };

    // An order we paid for but never stored (a connect that timed out).
    const orders = await pw.proxies();
    const stored = await known();
    const orphan = orders.find((o) => !stored.has(String(o.id)) && sameCountry(o.location, cc) && orderReady(o)
      && (!o.expires_at || new Date(o.expires_at).getTime() > now + POOL_MIN_REMAINING_MS));
    if (orphan) {
      const id = await storeOrder(admin, orphan, ownerId, cc, kek, kekVersion);
      if (id) return { ok: true, proxyId: id, reused: true };
    }

    const product = productForCountry(await pw.products(), cc);
    if (!product) return { ok: false, error: "Managed proxies aren't sold in that country. Pick another one.", code: "country_unavailable" };
    const placed = await pw.order(product.product_id, crypto.randomUUID());
    log("ordered", { order: placed.order_id, product: product.product_id, status: placed.status });

    // Provisioning is usually quick; give it about 25 seconds.
    for (let i = 0; i < 8; i++) {
      const list = i === 0 ? await pw.proxies() : (await sleep(3000), await pw.proxies());
      const mine = list.find((o) => String(o.id) === String(placed.order_id));
      if (mine && orderReady(mine)) {
        const id = await storeOrder(admin, mine, ownerId, cc, kek, kekVersion);
        if (id) return { ok: true, proxyId: id, reused: false };
        break;
      }
    }
    // Paid for but not ready: the next connect in this country adopts it.
    return { ok: false, error: "Your proxy is still being set up. Try connecting again in a minute.", code: "provisioning" };
  } catch (e) {
    if (e instanceof ProxyWingError) {
      log("proxywing error", { status: e.status, code: e.code });
      return { ok: false, error: managedProxyErrorSentence(e.code, e.status), code: e.code ?? "proxywing_error" };
    }
    log("acquire failed", { error: e instanceof Error ? e.message : String(e) });
    return { ok: false, error: managedProxyErrorSentence(null, 500) };
  }
}

/** Back to the pool: unheld, unattached, still paid up at ProxyWing until it lapses. */
export async function releaseManagedProxy(admin: SupabaseClient, proxyId: string): Promise<void> {
  await admin.from("channel_proxies").update({ user_id: null, assigned_connection_id: null })
    .eq("id", proxyId).eq("source", "managed");
}

/** Release every managed address this connection holds (used on disconnect and failed starts). */
export async function releaseManagedProxiesFor(admin: SupabaseClient, connectionId: string): Promise<number> {
  const { data } = await admin.from("channel_proxies").select("id")
    .eq("source", "managed").eq("assigned_connection_id", connectionId);
  const rows = (data ?? []) as Array<{ id: string }>;
  for (const r of rows) await releaseManagedProxy(admin, r.id);
  return rows.length;
}

async function heldCount(admin: SupabaseClient, ownerId: string): Promise<number> {
  const { count } = await admin.from("channel_proxies").select("id", { count: "exact", head: true })
    .eq("source", "managed").eq("user_id", ownerId);
  return count ?? 0;
}

const isProxyPrice = (price: Stripe.Price) =>
  Object.values(MANAGED_PROXY_LOOKUP_KEY).includes(price.lookup_key as typeof MANAGED_PROXY_LOOKUP_KEY.month)
  || price.metadata?.outreign_addon === "managed_proxy";

/**
 * True for a prorated invoice made only of managed proxy lines (a proxy added
 * or removed mid-cycle). Anything else, or a line list Stripe cut short,
 * counts as a normal invoice.
 */
export async function isManagedProxyOnlyInvoice(stripe: Stripe, invoice: Stripe.Invoice): Promise<boolean> {
  const reason = (invoice as unknown as { billing_reason?: string }).billing_reason;
  if (reason !== "subscription_update") return false;
  const lines = invoice.lines?.data ?? [];
  if (lines.length === 0 || invoice.lines?.has_more) return false;
  const known = await stripe.prices.list({ lookup_keys: Object.values(MANAGED_PROXY_LOOKUP_KEY), limit: 10 });
  const ids = new Set(known.data.map((p: Stripe.Price) => p.id));
  if (ids.size === 0) return false;
  return lines.every((line: Stripe.InvoiceLineItem) => {
    const l = line as unknown as {
      price?: { id?: string } | string | null;
      pricing?: { price_details?: { price?: string | { id?: string } } } | null;
    };
    const legacy = typeof l.price === "string" ? l.price : l.price?.id;
    const pd = l.pricing?.price_details?.price;
    const current = typeof pd === "string" ? pd : pd?.id;
    const id = current ?? legacy;
    return Boolean(id && ids.has(id));
  });
}

/** The add-on's Stripe price for this interval, created the first time it's needed. */
export async function ensureManagedProxyPrice(stripe: Stripe, interval: BillingInterval): Promise<string> {
  const key = MANAGED_PROXY_LOOKUP_KEY[interval];
  const found = await stripe.prices.list({ lookup_keys: [key], active: true, limit: 1 });
  if (found.data[0]) return found.data[0].id;
  const other = await stripe.prices.list({
    lookup_keys: [MANAGED_PROXY_LOOKUP_KEY[interval === "month" ? "year" : "month"]], limit: 1, expand: ["data.product"],
  });
  const productId = other.data[0]
    ? (typeof other.data[0].product === "string" ? other.data[0].product : other.data[0].product.id)
    : (await stripe.products.create({
        name: "Managed proxy",
        description: "A dedicated proxy address for one WhatsApp or LinkedIn account",
        metadata: { outreign_addon: "managed_proxy" },
      })).id;
  const price = await stripe.prices.create({
    product: productId,
    currency: "usd",
    unit_amount: MANAGED_PROXY_PRICE_CENTS[interval],
    recurring: { interval },
    lookup_key: key,
    metadata: { outreign_addon: "managed_proxy" },
  });
  return price.id;
}

/** The workspace's paid subscription, from its row first, then by the owner's email. */
async function findSubscription(stripe: Stripe, admin: SupabaseClient, ownerId: string): Promise<Stripe.Subscription | null> {
  const { data: row } = await admin.from("subscriptions")
    .select("stripe_customer_id, stripe_subscription_id").eq("user_id", ownerId).maybeSingle();
  const r = row as { stripe_customer_id?: string | null; stripe_subscription_id?: string | null } | null;
  if (r?.stripe_subscription_id) {
    try {
      const sub = await stripe.subscriptions.retrieve(r.stripe_subscription_id);
      if (sub.status === "active") return sub;
    } catch { /* fall through */ }
  }
  let customerId = r?.stripe_customer_id ?? null;
  if (!customerId) {
    const { data: u } = await admin.auth.admin.getUserById(ownerId);
    const email = u?.user?.email;
    if (!email) return null;
    customerId = (await stripe.customers.list({ email, limit: 1 })).data[0]?.id ?? null;
  }
  if (!customerId) return null;
  return (await stripe.subscriptions.list({ customer: customerId, status: "active", limit: 1 })).data[0] ?? null;
}

function baseInterval(sub: Stripe.Subscription): BillingInterval {
  const base = sub.items.data.find((i: Stripe.SubscriptionItem) => !isProxyPrice(i.price)) ?? sub.items.data[0];
  return base?.price.recurring?.interval === "year" ? "year" : "month";
}

/**
 * Set the add-on's Stripe quantity to the addresses the workspace holds.
 * charge: an increase is invoiced now and must be paid, or nothing changes.
 * credit: a decrease leaves a prorated credit (a start that never connected).
 * none:   a decrease takes effect at renewal; the month already paid stands.
 */
export async function syncManagedProxyBilling(
  admin: SupabaseClient, ownerId: string, mode: "charge" | "credit" | "none",
): Promise<Result<{ quantity: number }>> {
  const stripe = newStripe();
  try {
    const quantity = await heldCount(admin, ownerId);
    const sub = await findSubscription(stripe, admin, ownerId);
    if (!sub) {
      return quantity === 0
        ? { ok: true, quantity }
        : { ok: false, error: "Managed proxies need an active paid plan.", code: "no_subscription" };
    }
    const priceId = await ensureManagedProxyPrice(stripe, baseInterval(sub));
    const item = sub.items.data.find((i: Stripe.SubscriptionItem) => isProxyPrice(i.price));
    const proration = mode === "charge" ? "always_invoice" : mode === "credit" ? "create_prorations" : "none";
    if (item && (item.quantity ?? 0) === quantity && item.price.id === priceId) return { ok: true, quantity };

    let items: Stripe.SubscriptionUpdateParams.Item[];
    if (quantity === 0) {
      if (!item) return { ok: true, quantity };
      items = [{ id: item.id, deleted: true }];
    } else if (item) {
      items = [{ id: item.id, price: priceId, quantity }];
    } else {
      items = [{ price: priceId, quantity }];
    }
    const updated = await stripe.subscriptions.update(sub.id, {
      items,
      proration_behavior: proration,
      ...(mode === "charge" ? { payment_behavior: "error_if_incomplete" as const } : {}),
      expand: ["latest_invoice"],
      metadata: { ...sub.metadata, managed_proxies: String(quantity) },
    });
    if (mode === "charge") {
      const inv = updated.latest_invoice as Stripe.Invoice | string | null;
      const status = inv && typeof inv !== "string" ? inv.status : null;
      if (status && status !== "paid") {
        log("charge not paid", { sub: sub.id, status });
        return { ok: false, error: "The $9 proxy charge didn't go through. Check the card on your plan and try again.", code: "payment_failed" };
      }
    }
    return { ok: true, quantity };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log("billing failed", { mode, error: msg });
    return mode === "charge"
      ? { ok: false, error: "The $9 proxy charge didn't go through. Check the card on your plan and try again.", code: "payment_failed" }
      : { ok: false, error: msg };
  }
}

/**
 * A paid subscription invoice renews the workspace's held addresses for the
 * period it covers. The idempotency key is the invoice and the address, so a
 * webhook retry never buys the same month twice. Failures are reported, not
 * thrown: the plan side of the invoice has already been applied.
 */
export async function renewManagedProxiesForInvoice(
  admin: SupabaseClient, sub: Stripe.Subscription, ownerId: string, invoiceId: string, periodEndSec: number,
): Promise<{ renewed: number; failed: number }> {
  if (!Deno.env.get("PROXYWING_API_KEY")) return { renewed: 0, failed: 0 };
  if (!sub.items.data.some((i: Stripe.SubscriptionItem) => isProxyPrice(i.price))) return { renewed: 0, failed: 0 };
  const { data } = await admin.from("channel_proxies").select("id, provider_order_id, expires_at")
    .eq("source", "managed").eq("user_id", ownerId).eq("provider", MANAGED_PROXY_PROVIDER)
    .not("provider_order_id", "is", null);
  const months = renewalMonths(baseInterval(sub));
  const periodEnd = new Date(periodEndSec * 1000);
  const pw = client();
  let renewed = 0, failed = 0;
  for (const row of (data ?? []) as Array<{ id: string; provider_order_id: string; expires_at: string | null }>) {
    if (!needsRenewal(row.expires_at, periodEnd)) continue;
    try {
      const res = await pw.extend(row.provider_order_id, months, `${invoiceId}:${row.id}`);
      const next = res.next_due_date ? new Date(res.next_due_date) : null;
      await admin.from("channel_proxies").update({
        expires_at: next && !Number.isNaN(next.getTime()) ? next.toISOString() : row.expires_at,
      }).eq("id", row.id);
      renewed++;
    } catch (e) {
      failed++;
      log("renew failed", { proxy: row.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { renewed, failed };
}
