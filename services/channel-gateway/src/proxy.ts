import { HttpsProxyAgent } from "https-proxy-agent";
import { SocksProxyAgent } from "socks-proxy-agent";
import type { Agent } from "node:http";
import type { ProxySettings } from "./adapters/types.ts";

/** The proxy as a URL. Never log this: it carries the password. */
export function proxyUrl(p: ProxySettings): string {
  const scheme = p.protocol === "socks5" ? "socks5" : p.protocol;
  const auth = p.username
    ? `${encodeURIComponent(p.username)}${p.password ? `:${encodeURIComponent(p.password)}` : ""}@`
    : "";
  return `${scheme}://${auth}${p.host}:${p.port}`;
}

export function proxyAgent(p: ProxySettings | null): Agent | undefined {
  if (!p) return undefined;
  const url = proxyUrl(p);
  return (p.protocol === "socks5" ? new SocksProxyAgent(url) : new HttpsProxyAgent(url)) as unknown as Agent;
}

/** Playwright takes the server and the credentials apart. */
export function playwrightProxy(p: ProxySettings | null) {
  if (!p) return undefined;
  return {
    server: `${p.protocol === "socks5" ? "socks5" : p.protocol}://${p.host}:${p.port}`,
    username: p.username ?? undefined,
    password: p.password ?? undefined,
  };
}
