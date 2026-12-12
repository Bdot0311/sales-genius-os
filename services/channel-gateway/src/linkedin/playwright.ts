import type { Browser, BrowserContext, Page } from "playwright";
import type {
  ActionResult, ActionTarget, AdapterContext, ChannelActionRecord, ChannelAdapter, SignInInput,
} from "../adapters/types.ts";
import { inboxPollDelayMs, randomBetween, sleep, typingDelayMs } from "../timing.ts";
import { log } from "../log.ts";
import { playwrightProxy } from "../proxy.ts";
import { parseStored, verdictFromUrl } from "./verdict.ts";

/** D6: memory-saving Chromium flags. The browser itself is launched by the supervisor. */
export const CHROMIUM_ARGS = [
  "--disable-dev-shm-usage", "--disable-gpu", "--disk-cache-size=10485760",
  "--disable-blink-features=AutomationControlled",
];

/** Headless Chromium says "HeadlessChrome" in its user agent, and LinkedIn serves that a page without the sign-in form. */
export function desktopUserAgent(browserVersion: string): string {
  const major = /^(\d+)/.exec(browserVersion)?.[1] ?? "131";
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

export const LOGIN_EMAIL = '#username, input[name="session_key"], input[autocomplete="username"]';
export const LOGIN_PASSWORD = '#password, input[name="session_password"], input[type="password"]';

const BASE = "https://www.linkedin.com";

/**
 * One LinkedIn account in its own Chromium context (Playwright, Apache 2.0).
 * The password is held only for the sign-in call and overwritten after it.
 * What is stored is the context's storage state (cookies), sealed.
 */
export class PlaywrightAdapter implements ChannelAdapter {
  readonly channel = "linkedin" as const;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private active = false;
  private stopped = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private seenMessageIds = new Set<string>();
  private busy: Promise<unknown> = Promise.resolve();

  constructor(private readonly ctx: AdapterContext, private readonly browser: Browser) {}

  get ready() { return this.active; }

  private emitStatus(status: string, extra: Record<string, unknown> = {}) {
    this.ctx.emit({ type: "session_status", connection_id: this.ctx.conn.id, status, ...extra });
  }

  /** Run page work one step at a time: a context has one page. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.busy.then(fn, fn);
    this.busy = next.catch(() => undefined);
    return next;
  }

  async start(signIn?: SignInInput): Promise<{ pairing_code?: string | null }> {
    this.stopped = false;
    const stored = parseStored(this.ctx.session);
    this.context = await this.browser.newContext({
      proxy: playwrightProxy(this.ctx.proxy),
      storageState: stored?.kind === "storage_state" ? stored.state as never : undefined,
      locale: "en-US",
      timezoneId: this.ctx.conn.timezone || "America/New_York",
      viewport: { width: 1280, height: 800 },
      userAgent: desktopUserAgent(this.browser.version()),
    });
    this.context.setDefaultTimeout(30_000);
    if (stored?.kind === "li_at") {
      await this.context.addCookies([{
        name: "li_at", value: stored.li_at, domain: ".linkedin.com", path: "/", httpOnly: true, secure: true, sameSite: "None",
      }]);
    }
    this.page = await this.context.newPage();

    await this.serial(async () => {
      if (signIn?.method === "credentials" && signIn.email && signIn.password) {
        let password: string | null = signIn.password;
        try {
          await this.signInWithPassword(signIn.email, password);
        } finally {
          password = null;
          signIn.password = null; // the caller's copy too
        }
      } else {
        await this.page!.goto(`${BASE}/feed/`, { waitUntil: "domcontentloaded" });
      }
      await this.settle();
    });
    return {};
  }

  private async signInWithPassword(email: string, password: string) {
    const page = this.page!;
    await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
    const emailBox = page.locator(LOGIN_EMAIL).first();
    const found = await emailBox.waitFor({ state: "visible", timeout: 20_000 }).then(() => true, () => false);
    if (!found) {
      // Already signed in, or a check stands in front of the form: settle() reports it.
      const v = verdictFromUrl(page.url());
      if (v.status !== "unknown" && v.status !== "logged_out") return;
      let path = "";
      try { path = new URL(page.url()).pathname; } catch { /* ignore */ }
      log.warn("linkedin sign-in form missing", { path, title: (await page.title().catch(() => "")).slice(0, 80) });
      throw new SignInFormMissing();
    }
    await emailBox.fill(email);
    await sleep(randomBetween(400, 1200));
    await page.locator(LOGIN_PASSWORD).first().fill(password);
    await sleep(randomBetween(300, 900));
    await Promise.all([
      page.waitForLoadState("domcontentloaded").catch(() => undefined),
      page.click('button[type="submit"]'),
    ]);
    await page.waitForTimeout(4000);
  }

  /** Read where we landed and report it. */
  private async settle() {
    const page = this.page!;
    const hasPin = await page.locator('input[name="pin"], input#input__email_verification_pin, input#input__phone_verification_pin').count().catch(() => 0);
    const hasCaptcha = await page.locator('iframe[src*="captcha"], #captcha-internal').count().catch(() => 0);
    const v = verdictFromUrl(page.url(), hasPin > 0, hasCaptcha > 0);
    if (v.status === "active") {
      this.active = true;
      await this.flush();
      this.emitStatus("active", { display_name: await this.ownName() });
      this.schedulePoll();
    } else if (v.status === "pending_verification") {
      this.active = false;
      this.emitStatus("pending_verification", { verification_kind: v.verification_kind });
    } else if (v.status === "restricted") {
      this.active = false;
      this.emitStatus("restricted", { detail: "LinkedIn restricted this account" });
    } else if (v.status === "logged_out") {
      this.active = false;
      this.emitStatus("logged_out", { detail: "LinkedIn asked to sign in again" });
    } else {
      this.active = false;
      this.emitStatus("error", { detail: "LinkedIn showed a page we didn't expect" });
    }
  }

  private async ownName(): Promise<string | null> {
    try {
      const res = await this.voyager("/voyager/api/me");
      const mini = (res as { miniProfile?: { firstName?: string; lastName?: string } } | null)?.miniProfile;
      return mini ? [mini.firstName, mini.lastName].filter(Boolean).join(" ") || null : null;
    } catch {
      return null;
    }
  }

  async submitVerification(code: string): Promise<void> {
    await this.serial(async () => {
      const page = this.page;
      if (!page) throw new Error("No sign-in in progress");
      const input = page.locator('input[name="pin"], input#input__email_verification_pin, input#input__phone_verification_pin').first();
      await input.fill(code.trim());
      await Promise.all([
        page.waitForLoadState("domcontentloaded").catch(() => undefined),
        page.locator('button[type="submit"], #email-pin-submit-button, #pin-submit-button').first().click(),
      ]);
      await page.waitForTimeout(4000);
      await this.settle();
    });
  }

  /** A Voyager API call with the session's CSRF token. Best effort: LinkedIn changes these. */
  private async voyager(path: string): Promise<unknown> {
    const ctx = this.context;
    if (!ctx) throw new Error("No context");
    const cookies = await ctx.cookies(BASE);
    const jsession = cookies.find((c) => c.name === "JSESSIONID")?.value?.replace(/"/g, "");
    if (!jsession) throw new Error("No CSRF token");
    const res = await ctx.request.get(`${BASE}${path}`, {
      headers: { "csrf-token": jsession, "x-restli-protocol-version": "2.0.0", accept: "application/json" },
      timeout: 20_000,
    });
    if (res.status() === 401 || res.status() === 403) {
      this.active = false;
      this.emitStatus("logged_out", { detail: "LinkedIn ended the session" });
      throw new Error("Session ended");
    }
    if (!res.ok()) throw new Error(`Voyager ${res.status()}`);
    return await res.json();
  }

  private schedulePoll() {
    if (this.pollTimer || this.stopped) return;
    const tick = async () => {
      this.pollTimer = null;
      if (this.stopped || !this.active) return;
      await this.serial(() => this.pollInbox()).catch((e) => log.warn("linkedin inbox poll failed", { connection: this.ctx.conn.id, error: e }));
      if (!this.stopped && this.active) this.pollTimer = setTimeout(tick, inboxPollDelayMs());
    };
    this.pollTimer = setTimeout(tick, inboxPollDelayMs());
  }

  /**
   * New messages in the newest conversations. Ingest drops duplicates on
   * (connection, message id), so a repeat after a restart is harmless.
   */
  private async pollInbox() {
    const data = await this.voyager("/voyager/api/messaging/conversations?keyVersion=LEGACY_INBOX&count=20") as {
      elements?: Array<Record<string, unknown>>;
    } | null;
    for (const conv of data?.elements ?? []) {
      const threadUrn = String(conv.entityUrn ?? "");
      const events = (conv.events as Array<Record<string, unknown>> | undefined) ?? [];
      for (const ev of events) {
        const id = String(ev.entityUrn ?? ev.dashEntityUrn ?? "");
        if (!id || this.seenMessageIds.has(id)) continue;
        this.seenMessageIds.add(id);
        const content = ev.eventContent as Record<string, unknown> | undefined;
        const msg = content?.["com.linkedin.voyager.messaging.event.MessageEvent"] as Record<string, unknown> | undefined;
        const text = (msg?.attributedBody as { text?: string } | undefined)?.text ?? (msg?.body as string | undefined) ?? null;
        if (!text) continue;
        const from = ev.from as Record<string, unknown> | undefined;
        const member = from?.["com.linkedin.voyager.messaging.MessagingMember"] as Record<string, unknown> | undefined;
        const mini = member?.miniProfile as { publicIdentifier?: string; firstName?: string; lastName?: string } | undefined;
        const slug = mini?.publicIdentifier?.toLowerCase();
        if (!slug) continue;
        const own = await this.ownSlug();
        // Our own sends are recorded from the action result; LinkedIn gives
        // them no id we could match, so polling them back would double them.
        if (own && slug === own) continue;
        const outbound = false;
        const other = slug;
        this.ctx.emit({
          type: "message",
          connection_id: this.ctx.conn.id,
          direction: outbound ? "outbound" : "inbound",
          external_thread_id: threadUrn || null,
          external_message_id: id,
          sender: {
            external_id: other,
            profile_url: `${BASE}/in/${other}/`,
            display_name: outbound ? null : [mini?.firstName, mini?.lastName].filter(Boolean).join(" ") || null,
          },
          body_text: text,
          attachments: [],
          occurred_at: typeof ev.createdAt === "number" ? new Date(ev.createdAt).toISOString() : new Date().toISOString(),
        });
      }
    }
    if (this.seenMessageIds.size > 5000) this.seenMessageIds = new Set([...this.seenMessageIds].slice(-2000));
  }

  private ownSlugCache: string | null = null;
  private async ownSlug(): Promise<string | null> {
    if (this.ownSlugCache) return this.ownSlugCache;
    try {
      const me = await this.voyager("/voyager/api/me") as { miniProfile?: { publicIdentifier?: string } };
      this.ownSlugCache = me.miniProfile?.publicIdentifier?.toLowerCase() ?? null;
    } catch { /* ignore */ }
    return this.ownSlugCache;
  }

  async perform(action: ChannelActionRecord, target: ActionTarget): Promise<ActionResult> {
    if (!this.active || !this.page) return { ok: false, error: "LinkedIn is not connected" };
    if (!target.linkedin_url) return { ok: false, error: "The lead has no LinkedIn profile" };
    return await this.serial(async () => {
      const page = this.page!;
      try {
        await page.goto(target.linkedin_url!, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(randomBetween(2500, 6000));
        const v = verdictFromUrl(page.url());
        if (v.status === "restricted" || v.status === "logged_out" || v.status === "pending_verification") {
          this.active = false;
          await this.settle();
          return { ok: false, error: "LinkedIn stopped the session", restricted: v.status === "restricted" };
        }
        // Scroll a little, as a reader would.
        await page.mouse.wheel(0, randomBetween(300, 900));
        await page.waitForTimeout(randomBetween(1500, 4000));

        if (action.kind === "linkedin_profile_view") return { ok: true };
        if (action.kind === "linkedin_connect") return await this.connect(page, action.body_text);
        if (action.kind === "linkedin_dm") return await this.message(page, action.body_text ?? "");
        return { ok: false, error: `LinkedIn can't do ${action.kind}` };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "LinkedIn action failed" };
      } finally {
        await this.flush().catch(() => undefined);
      }
    });
  }

  private async connect(page: Page, note: string | null): Promise<ActionResult> {
    const main = page.locator("main");
    let button = main.locator('button[aria-label^="Invite"][aria-label$="to connect"]').first();
    if (!(await button.count())) {
      const more = main.locator('button[aria-label="More actions"]').first();
      if (await more.count()) {
        await more.click();
        await page.waitForTimeout(800);
        button = page.locator('div[aria-label^="Invite"][aria-label$="to connect"]').first();
      }
    }
    if (!(await button.count())) {
      if (await main.locator('button[aria-label^="Pending"], button:has-text("Pending")').count()) {
        return { ok: false, error: "An invitation is already pending" };
      }
      return { ok: false, error: "No Connect button on this profile (already connected, or LinkedIn hides it)" };
    }
    await button.click();
    await page.waitForTimeout(randomBetween(800, 1800));
    const text = (note ?? "").trim();
    if (text) {
      const add = page.locator('button[aria-label="Add a note"]').first();
      if (await add.count()) {
        await add.click();
        await page.locator('textarea[name="message"]').first().pressSequentially(text, { delay: Math.round(typingDelayMs(text) / Math.max(text.length, 1) / 4) });
      } else {
        return { ok: false, error: "LinkedIn didn't offer a note (the account may be out of personalized invites)" };
      }
      await page.locator('button[aria-label="Send invitation"], button[aria-label="Send now"]').first().click();
    } else {
      await page.locator('button[aria-label="Send without a note"], button[aria-label="Send now"]').first().click();
    }
    await page.waitForTimeout(2000);
    if (await page.locator('text=/weekly invitation limit|reached the weekly limit/i').count()) {
      return { ok: false, error: "LinkedIn's weekly invitation limit was reached" };
    }
    return { ok: true };
  }

  private async message(page: Page, body: string): Promise<ActionResult> {
    const text = body.trim();
    if (!text) return { ok: false, error: "The message is empty" };
    const btn = page.locator('main button[aria-label^="Message"]').first();
    if (!(await btn.count())) return { ok: false, error: "No Message button (not connected to this person)" };
    await btn.click();
    const box = page.locator("div.msg-form__contenteditable").last();
    await box.waitFor({ timeout: 15_000 });
    await box.click();
    await box.pressSequentially(text, { delay: Math.round(typingDelayMs(text) / Math.max(text.length, 1) / 4) });
    await page.waitForTimeout(randomBetween(600, 1500));
    await page.locator("button.msg-form__send-button").last().click();
    await page.waitForTimeout(2000);
    // Close the chat bubble so the next action starts clean.
    await page.locator('button:has-text("Close your conversation")').last().click().catch(() => undefined);
    return { ok: true };
  }

  async flush(): Promise<void> {
    if (!this.context || !this.active) return;
    try {
      const state = await this.context.storageState();
      await this.ctx.saveSession(JSON.stringify({ kind: "storage_state", state }));
    } catch (e) {
      log.error("linkedin session save failed", { connection: this.ctx.conn.id, error: e });
    }
  }

  async stop(_reason: string): Promise<void> {
    this.stopped = true;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
    await this.flush();
    await this.context?.close().catch(() => undefined);
    this.context = null;
    this.page = null;
    this.active = false;
  }
}

/** LinkedIn didn't show its sign-in form, so the sign-in can't go on. */
export class SignInFormMissing extends Error {
  readonly status = 502;
  constructor() {
    super("LinkedIn didn't show its sign-in form to our server. Try the li_at cookie tab, or try again in a few minutes.");
  }
}
