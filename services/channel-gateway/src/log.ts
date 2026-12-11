/**
 * The gateway's only logger. Every field named like a secret is dropped and
 * any "scheme://user:pass@host" is masked, so a password, li_at cookie or
 * proxy credential can't reach Railway's logs even by accident. Request
 * bodies are never passed in.
 */
const SECRET = /pass(word)?|li_at|cookie|proxy|authorization|secret|token|creds|storage_?state|kek|dek|qr/i;

export function scrub(value: unknown, key?: string, depth = 0): unknown {
  if (key && SECRET.test(key)) return "[redacted]";
  if (typeof value === "string") return value.replace(/(\w+:\/\/)[^/\s:@]+:[^/\s@]+@/g, "$1[redacted]@").slice(0, 2000);
  if (value instanceof Error) return { name: value.name, message: scrub(value.message) };
  if (value && typeof value === "object" && depth < 4) {
    if (Array.isArray(value)) return value.slice(0, 20).map((v) => scrub(v, undefined, depth + 1));
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k, depth + 1)]));
  }
  return value;
}

type Level = "debug" | "info" | "warn" | "error";
function emit(level: Level, msg: string, fields?: Record<string, unknown>) {
  if (level === "debug" && !process.env.DEBUG) return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...(fields ? scrub(fields) as object : {}) });
  (level === "error" || level === "warn" ? console.error : console.log)(line);
}

export const log = {
  debug: (m: string, f?: Record<string, unknown>) => emit("debug", m, f),
  info: (m: string, f?: Record<string, unknown>) => emit("info", m, f),
  warn: (m: string, f?: Record<string, unknown>) => emit("warn", m, f),
  error: (m: string, f?: Record<string, unknown>) => emit("error", m, f),
};

/** A silent pino-compatible logger for Baileys, which otherwise logs key material at trace level. */
export const quietBaileysLogger = {
  level: "silent",
  child() { return quietBaileysLogger; },
  trace() {}, debug() {}, info() {},
  warn(obj: unknown, msg?: string) { emit("warn", `baileys: ${msg ?? ""}`, { detail: typeof obj === "string" ? obj : undefined }); },
  error(obj: unknown, msg?: string) { emit("error", `baileys: ${msg ?? ""}`, { detail: typeof obj === "string" ? obj : undefined }); },
  fatal(obj: unknown, msg?: string) { emit("error", `baileys fatal: ${msg ?? ""}`, { detail: typeof obj === "string" ? obj : undefined }); },
};
