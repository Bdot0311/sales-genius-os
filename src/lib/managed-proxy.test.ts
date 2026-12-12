import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MANAGED_PROXY_COUNTRIES,
  MANAGED_PROXY_PRICE_CENTS,
  isManagedProxyCountry,
  managedProxyErrorSentence,
  needsRenewal,
  orderReady,
  productForCountry,
  proxyWingClient,
  proxyWingErrorCode,
  renewalMonths,
  secretFromOrder,
  type ProxyWingOrder,
} from "../../supabase/functions/_shared/managed-proxy";
import { proxyPriceLabel } from "./channels";

const products = [
  { product_id: "prod_10", category: "isp", name: "10 Proxy ISP US", price_monthly: 29.1 },
  { product_id: "prod_368", category: "isp", name: "1 Proxy ISP US", price_monthly: 3 },
  { product_id: "prod_400", category: "isp", name: "1 Proxy ISP UK", price_monthly: 3 },
  { product_id: "prod_500", category: "isp", name: "1 Proxy ISP DE", price_monthly: 3 },
  { product_id: "prod_900", category: "residential", name: "1 Proxy Residential US", price_monthly: 1 },
];

const order = (over: Partial<ProxyWingOrder> = {}): ProxyWingOrder => ({
  id: "ord_1",
  location: "US",
  status: "active",
  expires_at: "2027-01-12T00:00:00Z",
  proxies: [{
    id: 1, ip: "203.0.113.20", http_port: 8080, socks_port: 1080,
    username: "u", password: "p", location: "US", expires_at: "2027-01-12T00:00:00Z",
  }],
  ...over,
});

describe("managed proxy pricing", () => {
  it("is $9 a month, $108 a year", () => {
    expect(MANAGED_PROXY_PRICE_CENTS.month).toBe(900);
    expect(MANAGED_PROXY_PRICE_CENTS.year).toBe(10800);
    expect(proxyPriceLabel(900)).toBe("$9/month");
    expect(proxyPriceLabel(950)).toBe("$9.50/month");
  });
});

describe("productForCountry", () => {
  it("picks the single-address ISP product for the country", () => {
    expect(productForCountry(products, "US")?.product_id).toBe("prod_368");
    expect(productForCountry(products, "de")?.product_id).toBe("prod_500");
  });
  it("matches the UK for GB", () => {
    expect(productForCountry(products, "GB")?.product_id).toBe("prod_400");
  });
  it("never picks a shared residential product", () => {
    expect(productForCountry(products.filter((p) => p.category === "residential"), "US")).toBeNull();
  });
  it("returns null for a country with no product", () => {
    expect(productForCountry(products, "FR")).toBeNull();
  });
});

describe("orders", () => {
  it("uses the HTTP port first", () => {
    expect(secretFromOrder(order())).toEqual({ protocol: "http", host: "203.0.113.20", port: 8080, username: "u", password: "p" });
  });
  it("falls back to SOCKS5", () => {
    const o = order();
    o.proxies[0].http_port = null;
    expect(secretFromOrder(o)?.protocol).toBe("socks5");
  });
  it("isn't ready without credentials or while pending", () => {
    expect(orderReady(order({ proxies: [] }))).toBe(false);
    expect(orderReady(order({ status: "pending" }))).toBe(false);
    expect(orderReady(order())).toBe(true);
  });
});

describe("renewal", () => {
  const periodEnd = new Date("2027-02-01T00:00:00Z");
  const now = new Date("2027-01-01T00:00:00Z");
  it("renews an address that would run out before the paid period ends", () => {
    expect(needsRenewal("2027-01-12T00:00:00Z", periodEnd, now)).toBe(true);
    expect(needsRenewal(null, periodEnd, now)).toBe(true);
  });
  it("leaves one already paid past the period", () => {
    expect(needsRenewal("2027-03-01T00:00:00Z", periodEnd, now)).toBe(false);
  });
  it("matches the plan's interval", () => {
    expect(renewalMonths("month")).toBe(1);
    expect(renewalMonths("year")).toBe(12);
  });
});

describe("errors", () => {
  it("reads ProxyWing's coded errors", () => {
    expect(proxyWingErrorCode({ detail: { error: { code: "insufficient_balance" } } })).toBe("insufficient_balance");
    expect(proxyWingErrorCode({ detail: "nope" })).toBeNull();
  });
  it("never shows ProxyWing's text or our balance to a customer", () => {
    const s = managedProxyErrorSentence("insufficient_balance", 409);
    expect(s).not.toMatch(/balance|ProxyWing/i);
  });
  it("only sells countries ProxyWing serves", () => {
    expect(MANAGED_PROXY_COUNTRIES).toContain("US");
    expect(isManagedProxyCountry("gb")).toBe(true);
    expect(isManagedProxyCountry("BR")).toBe(false);
  });
});

describe("ProxyWing client", () => {
  it("sends an Idempotency-Key on orders and extensions", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ order_id: "ord_9", status: "paid" }), { status: 200 });
    }) as unknown as typeof fetch;
    const pw = proxyWingClient("pk_test", fake);
    await pw.order("prod_368", "key-1");
    await pw.extend("ord_9", 1, "inv_1:proxy");
    expect(calls[0].url).toBe("https://api.proxywing.com/v1/isp/orders");
    expect((calls[0].init.headers as Record<string, string>)["Idempotency-Key"]).toBe("key-1");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ product_id: "prod_368", billing_cycle: "monthly" });
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ cycle: 1, cycle_type: "monthly" });
    expect((calls[1].init.headers as Record<string, string>)["Idempotency-Key"]).toBe("inv_1:proxy");
  });
  it("throws a coded error and keeps the key out of it", async () => {
    const fake = (async () => new Response(JSON.stringify({ detail: { error: { code: "insufficient_balance" } } }), { status: 409 })) as unknown as typeof fetch;
    const pw = proxyWingClient("pk_live_secret", fake);
    await expect(pw.order("prod_368", "k")).rejects.toMatchObject({ status: 409, code: "insufficient_balance" });
    await expect(pw.order("prod_368", "k")).rejects.not.toThrow(/pk_live_secret/);
  });
});

describe("wiring", () => {
  const connect = readFileSync("supabase/functions/channel-connect/index.ts", "utf8");
  it("charges before the connection row exists and releases on failure", () => {
    const charge = connect.indexOf('syncManagedProxyBilling(admin, ownerId, "charge")');
    const insert = connect.indexOf('from("channel_connections").insert({\n        id: connectionId');
    expect(charge).toBeGreaterThan(0);
    expect(insert).toBeGreaterThan(charge);
    expect(connect).toContain("releaseManagedProxiesFor(admin, conn.id)");
  });
  it("renews on a paid invoice without throwing", () => {
    const ev = readFileSync("supabase/functions/_shared/process-stripe-event.ts", "utf8");
    expect(ev).toContain("renewManagedProxiesForInvoice(supabase, sub, userId, invoice.id ?? event.id, period.endSec)");
  });
  it("journals the migration", () => {
    const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8"));
    expect(journal.entries.some((e: { tag: string }) => e.tag === "0162_managed_proxies")).toBe(true);
  });
});
