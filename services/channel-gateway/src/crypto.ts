// Copy of supabase/functions/_shared/channel-crypto.ts (edge functions and the
// gateway must seal and open the same way). src/lib/channel-gateway.test.ts
// fails if the two drift apart.

/**
 * Envelope encryption for channel secrets (MULTICHANNEL_SPEC.md §4.2, D2).
 *
 * Each secret (a BYOP proxy's credentials, a WhatsApp or LinkedIn session) is
 * encrypted with its own random 256-bit data key using AES-256-GCM. The data
 * key is itself encrypted ("wrapped") with the key-encryption key, which lives
 * in Supabase Vault and in the gateway's environment, never in the repo, the
 * database rows or the browser. Rotating the KEK re-wraps data keys without
 * touching the ciphertext; key_version says which KEK wrapped a row.
 *
 * Uses Web Crypto only, so the same module runs in edge functions (Deno), the
 * gateway (Node 22) and the tests.
 */

export interface SealedSecret {
  key_version: number;
  wrapped_dek: Uint8Array; // 12-byte IV || ciphertext+tag of the data key
  ciphertext: Uint8Array;
  iv: Uint8Array;
  auth_tag: Uint8Array;
}

const GCM_TAG_BYTES = 16;

function subtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) throw new Error("Web Crypto is not available");
  return c.subtle;
}

/** Decode a base64 KEK (32 bytes) as held in Vault / env. */
export function decodeKek(base64: string): Uint8Array {
  const bin = atob(base64.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (bytes.length !== 32) throw new Error("The channel KEK must be 32 bytes");
  return bytes;
}

async function aesKey(raw: Uint8Array): Promise<CryptoKey> {
  // Copy into a fresh ArrayBuffer-backed view: Web Crypto takes BufferSource,
  // which a Uint8Array over ArrayBufferLike does not satisfy in Deno's types.
  return await subtle().importKey("raw", new Uint8Array(raw), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

function randomBytes(n: number) {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

/**
 * additionalData binds a sealed blob to its row (e.g. the connection id), so
 * a ciphertext copied onto another connection fails to decrypt.
 */
export async function seal(
  plaintext: string,
  kek: Uint8Array,
  keyVersion: number,
  additionalData: string,
): Promise<SealedSecret> {
  const dek = randomBytes(32);
  const aad = new TextEncoder().encode(additionalData);

  const iv = randomBytes(12);
  const sealed = new Uint8Array(await subtle().encrypt(
    { name: "AES-GCM", iv, additionalData: aad, tagLength: 128 },
    await aesKey(dek),
    new TextEncoder().encode(plaintext),
  ));

  const wrapIv = randomBytes(12);
  const wrapped = new Uint8Array(await subtle().encrypt(
    { name: "AES-GCM", iv: wrapIv, additionalData: aad, tagLength: 128 },
    await aesKey(kek),
    dek,
  ));
  dek.fill(0);

  const wrapped_dek = new Uint8Array(wrapIv.length + wrapped.length);
  wrapped_dek.set(wrapIv, 0);
  wrapped_dek.set(wrapped, wrapIv.length);

  return {
    key_version: keyVersion,
    wrapped_dek,
    ciphertext: sealed.slice(0, sealed.length - GCM_TAG_BYTES),
    iv,
    auth_tag: sealed.slice(sealed.length - GCM_TAG_BYTES),
  };
}

export async function open(
  secret: SealedSecret,
  kek: Uint8Array,
  additionalData: string,
): Promise<string> {
  const aad = new TextEncoder().encode(additionalData);
  const wrapIv = secret.wrapped_dek.slice(0, 12);
  const dek = new Uint8Array(await subtle().decrypt(
    { name: "AES-GCM", iv: wrapIv, additionalData: aad, tagLength: 128 },
    await aesKey(kek),
    secret.wrapped_dek.slice(12),
  ));
  const joined = new Uint8Array(secret.ciphertext.length + secret.auth_tag.length);
  joined.set(secret.ciphertext, 0);
  joined.set(secret.auth_tag, secret.ciphertext.length);
  try {
    const plain = await subtle().decrypt(
      { name: "AES-GCM", iv: new Uint8Array(secret.iv), additionalData: aad, tagLength: 128 },
      await aesKey(dek),
      joined,
    );
    return new TextDecoder().decode(plain);
  } finally {
    dek.fill(0);
  }
}

/**
 * Rotation: open the data key with the KEK that wrapped it and wrap it again
 * with the new KEK. The ciphertext, IV and tag stay exactly as they were, so
 * the secret itself is never decrypted.
 */
export async function rewrap(
  secret: SealedSecret,
  oldKek: Uint8Array,
  newKek: Uint8Array,
  newVersion: number,
  additionalData: string,
): Promise<SealedSecret> {
  const aad = new TextEncoder().encode(additionalData);
  const dek = new Uint8Array(await subtle().decrypt(
    { name: "AES-GCM", iv: secret.wrapped_dek.slice(0, 12), additionalData: aad, tagLength: 128 },
    await aesKey(oldKek),
    secret.wrapped_dek.slice(12),
  ));
  try {
    const wrapIv = randomBytes(12);
    const wrapped = new Uint8Array(await subtle().encrypt(
      { name: "AES-GCM", iv: wrapIv, additionalData: aad, tagLength: 128 },
      await aesKey(newKek),
      dek,
    ));
    const wrapped_dek = new Uint8Array(wrapIv.length + wrapped.length);
    wrapped_dek.set(wrapIv, 0);
    wrapped_dek.set(wrapped, wrapIv.length);
    return { ...secret, key_version: newVersion, wrapped_dek };
  } finally {
    dek.fill(0);
  }
}

/**
 * The KEKs this process can open: the current one (CHANNEL_KEK and
 * CHANNEL_KEK_VERSION) and, during a rotation, the one before it
 * (CHANNEL_KEK_PREVIOUS and CHANNEL_KEK_PREVIOUS_VERSION). New secrets are
 * always sealed with the current one.
 */
export interface Keyring {
  current: { version: number; kek: Uint8Array };
  previous: { version: number; kek: Uint8Array } | null;
}

export function keyringFrom(get: (name: string) => string | undefined): Keyring | null {
  const cur = (get("CHANNEL_KEK") ?? "").trim();
  if (!cur) return null;
  const version = Number(get("CHANNEL_KEK_VERSION") ?? "1") || 1;
  const prevB64 = (get("CHANNEL_KEK_PREVIOUS") ?? "").trim();
  const prevVersion = Number(get("CHANNEL_KEK_PREVIOUS_VERSION") ?? String(version - 1)) || version - 1;
  if (prevB64 && prevVersion === version) throw new Error("CHANNEL_KEK_PREVIOUS_VERSION must differ from CHANNEL_KEK_VERSION");
  return {
    current: { version, kek: decodeKek(cur) },
    previous: prevB64 ? { version: prevVersion, kek: decodeKek(prevB64) } : null,
  };
}

/** The KEK for a row's key_version, or an error naming the missing version. */
export function kekFor(ring: Keyring, keyVersion: number): Uint8Array {
  if (keyVersion === ring.current.version) return ring.current.kek;
  if (ring.previous && keyVersion === ring.previous.version) return ring.previous.kek;
  throw new Error(`No channel KEK is set for key version ${keyVersion}`);
}

/** Open a sealed secret with whichever KEK of the ring wrapped it. */
export async function openWithRing(secret: SealedSecret, ring: Keyring, additionalData: string): Promise<string> {
  return await open(secret, kekFor(ring, secret.key_version), additionalData);
}

/** bytea for PostgREST: "\x" + hex. */
export function toBytea(bytes: Uint8Array): string {
  return "\\x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** bytea from PostgREST ("\x..." hex) back to bytes. */
export function fromBytea(value: string): Uint8Array {
  const hex = value.startsWith("\\x") ? value.slice(2) : value;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** The row shape for channel_proxies / channel_sessions. */
export function sealedToRow(secret: SealedSecret) {
  return {
    key_version: secret.key_version,
    wrapped_dek: toBytea(secret.wrapped_dek),
    ciphertext: toBytea(secret.ciphertext),
    iv: toBytea(secret.iv),
    auth_tag: toBytea(secret.auth_tag),
  };
}

export function rowToSealed(row: {
  key_version: number; wrapped_dek: string; ciphertext: string; iv: string; auth_tag: string;
}): SealedSecret {
  return {
    key_version: row.key_version,
    wrapped_dek: fromBytea(row.wrapped_dek),
    ciphertext: fromBytea(row.ciphertext),
    iv: fromBytea(row.iv),
    auth_tag: fromBytea(row.auth_tag),
  };
}

/** Keys whose values never reach a log line or an error message. */
const SECRET_KEYS = /^(password|pass|li_at|cookie|cookies|proxy|proxy_url|authorization|storage_?state|creds|auth_?state|username)$/i;

/**
 * A copy of an object safe to log: secret-named fields replaced, and any
 * "scheme://user:pass@host" credentials masked inside strings.
 */
export function redact<T>(value: T): T {
  const seen = new WeakSet<object>();
  const walk = (v: unknown, key?: string): unknown => {
    if (key && SECRET_KEYS.test(key)) return "[redacted]";
    if (typeof v === "string") return v.replace(/(\w+:\/\/)[^/\s:@]+:[^/\s@]+@/g, "$1[redacted]@");
    if (v && typeof v === "object") {
      if (seen.has(v as object)) return "[circular]";
      seen.add(v as object);
      if (Array.isArray(v)) return v.map((x) => walk(x));
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x, k)]));
    }
    return v;
  };
  return walk(value) as T;
}
