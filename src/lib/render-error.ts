/**
 * What a crashed page may show.
 *
 * The boundary used to print error.message to everyone. That string is a
 * stack-adjacent detail (a column name, a query, a file path). Customers get
 * a reference they can quote. The raw text stays in the console, and on
 * screen only for an admin or a dev build.
 */

const SAFE_NAME = /^[A-Za-z][A-Za-z0-9]{0,40}$/;

export function crashReference(error: unknown, now = new Date()): string {
  const rawName = error instanceof Error ? error.name : "Error";
  const name = SAFE_NAME.test(rawName) ? rawName : "Error";
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return `${name}-${stamp}`;
}

/** Dev builds and admins may read the exception. Everyone else may not. */
export function crashShowsRawMessage(opts: { dev: boolean; admin: boolean }): boolean {
  return opts.dev === true || opts.admin === true;
}

export function crashScreenCopy(input: {
  error: unknown;
  dev: boolean;
  admin: boolean;
  now?: Date;
}): { body: string; reference: string; rawMessage: string | null } {
  const message = input.error instanceof Error ? input.error.message : String(input.error ?? "");
  return {
    body: "This page hit an unexpected problem. Try loading it again.",
    reference: crashReference(input.error, input.now),
    rawMessage: crashShowsRawMessage(input) ? message : null,
  };
}

/**
 * Fail closed. A lookup error is the same as "not an admin": the raw text
 * stays off the screen. The console already has it.
 */
export async function revealCrashDetail(input: {
  dev: boolean;
  lookupAdmin: () => Promise<boolean>;
}): Promise<boolean> {
  if (input.dev) return true;
  try {
    return (await input.lookupAdmin()) === true;
  } catch {
    return false;
  }
}
