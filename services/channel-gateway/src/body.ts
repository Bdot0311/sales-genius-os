export type JsonBody =
  | { ok: true; value: unknown }
  | { ok: false; status: 400; error: string };

/** Parse a signed request body. Invalid JSON is a client error, not a 500. */
export function parseJsonBody(body: string): JsonBody {
  if (!body) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(body) };
  } catch {
    return { ok: false, status: 400, error: "Body is not JSON" };
  }
}
