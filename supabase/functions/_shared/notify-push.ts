// Fire-and-forget Web Push delivery for in-app events (agent activity, new
// replies, pipeline changes). Never throws — notifications must not break the
// work that triggered them.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
// Taken as a namespace with a default fallback, because @types/web-push
// declares no default export while esm.sh's build may or may not provide one.
// Whichever exists is the module, so this is the same object at runtime that a
// default import resolved to — which matters: this is the live push path.
import * as webpushModule from "https://esm.sh/web-push@3.6.7";
const webpush = (webpushModule as unknown as { default?: typeof webpushModule }).default ?? webpushModule;

const VAPID_PUBLIC =
  "BMAMGlEpD2D7JcjZfJJSGz-6FYFxOa9ZDgubA56oUVl_K00evvZerDCknZoCStVUNAQ6uXXf3kvMFeLoepJCUFU";

export interface PushPayload {
  title: string;
  body?: string;
  url?: string;
  tag?: string;
  /**
   * Something they should act on now (a reply, a mailbox that stopped being
   * read). Sent with high urgency so a phone in battery saver shows it at
   * once instead of holding it until the next time it wakes up.
   */
  urgent?: boolean;
}

/**
 * How long the push service keeps trying a device that is offline. web-push's
 * default is four weeks, which is how a notification about a reply from
 * yesterday turns up out of nowhere when a laptop is opened. Twelve hours
 * covers a night away; anything older is in the inbox, not on the lock screen.
 */
export const PUSH_TTL_SECONDS = 12 * 60 * 60;

export async function notifyUserPush(userId: string, payload: PushPayload): Promise<number> {
  try {
    const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
    if (!privateKey || !userId) return 0;
    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT") || "mailto:support@bdotindustries.com",
      VAPID_PUBLIC,
      privateKey,
    );

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh_key, auth_key")
      .eq("user_id", userId);
    if (!subs || subs.length === 0) return 0;

    const body = JSON.stringify({
      title: payload.title,
      body: payload.body ?? "",
      url: payload.url ?? "/dashboard",
      icon: "/pwa-192x192.png",
      tag: payload.tag,
    });

    let sent = 0;
    const stale: string[] = [];
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh_key, auth: s.auth_key } },
            body,
            { TTL: PUSH_TTL_SECONDS, urgency: payload.urgent ? "high" : "normal" },
          );
          sent++;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) stale.push(s.id);
          console.error("notifyUserPush failed", status, (err as Error).message);
        }
      }),
    );
    if (stale.length) await admin.from("push_subscriptions").delete().in("id", stale);
    return sent;
  } catch (e) {
    console.error("notifyUserPush error", (e as Error).message);
    return 0;
  }
}
