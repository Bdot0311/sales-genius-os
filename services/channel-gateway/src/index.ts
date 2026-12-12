import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { loadConfig } from "./config.ts";
import { log } from "./log.ts";
import { parseJsonBody } from "./body.ts";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from "./signing.ts";
import { HttpError, Supervisor } from "./supervisor.ts";
import type { SignInInput } from "./adapters/types.ts";
import { SignInFormMissing } from "./linkedin/playwright.ts";

const cfg = loadConfig();
const supervisor = new Supervisor(cfg);
const app = new Hono();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

app.get("/healthz", (c) => c.json({ ok: true, ...supervisor.stats }));

// Every other route is signed by the edge functions with CHANNEL_GATEWAY_SECRET.
app.use("*", async (c, next) => {
  if (c.req.path === "/healthz") return next();
  const body = await c.req.text();
  if (!verify(cfg.gatewaySecret, body, c.req.header(TIMESTAMP_HEADER), c.req.header(SIGNATURE_HEADER))) {
    return c.json({ error: "Bad signature" }, 401);
  }
  const parsed = parseJsonBody(body);
  if (!parsed.ok) return c.json({ error: parsed.error }, parsed.status);
  c.set("body" as never, parsed.value as never);
  await next();
});

const bodyOf = (c: { get: (k: never) => unknown }) => (c.get("body" as never) ?? {}) as Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.length ? v : null);

function fail(c: { json: (b: unknown, s: number) => Response }, e: unknown) {
  if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
  if (e instanceof SignInFormMissing) return c.json({ error: e.message }, 502);
  log.error("request failed", { error: e });
  return c.json({ error: "The gateway could not do that" }, 500);
}

app.post("/connect/:channel{whatsapp|linkedin}", async (c) => {
  const b = bodyOf(c);
  const channel = c.req.param("channel") as "whatsapp" | "linkedin";
  const connectionId = str(b.connection_id);
  const method = str(b.sign_in_method) as SignInInput["method"] | null;
  if (!connectionId || !UUID.test(connectionId) || !method) return c.json({ error: "connection_id and sign_in_method are required" }, 400);
  const signIn: SignInInput = {
    method,
    phone_number: str(b.phone_number),
    email: str(b.email),
    password: str(b.password),
  };
  b.password = null;
  try {
    const out = await supervisor.connect(channel, connectionId, signIn);
    return c.json({ ok: true, pairing_code: out.pairing_code ?? null });
  } catch (e) {
    return fail(c, e);
  } finally {
    signIn.password = null;
  }
});

app.post("/connect/:id/verification", async (c) => {
  const id = c.req.param("id");
  const code = str(bodyOf(c).code);
  if (!UUID.test(id) || !code) return c.json({ error: "code is required" }, 400);
  try {
    await supervisor.verification(id, code);
    return c.json({ ok: true });
  } catch (e) {
    return fail(c, e);
  }
});

app.post("/sessions/:id/stop", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.json({ error: "Bad id" }, 400);
  const stopped = await supervisor.stopConnection(id, str(bodyOf(c).reason) ?? "stopped");
  return c.json({ ok: true, stopped });
});

const server = serve({ fetch: app.fetch, port: cfg.port }, (info) => {
  log.info("channel gateway listening", { port: info.port, worker: cfg.workerId, pool: cfg.workerPool });
});
supervisor.start();

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.once(sig, async () => {
    log.info("shutting down", { signal: sig });
    await supervisor.shutdown(10_000);
    server.close();
    process.exit(0);
  });
}
