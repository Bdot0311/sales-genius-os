/**
 * Which of a user's connected Google mailboxes holds a Gmail thread.
 *
 * Thread ids are per-mailbox, and mail logged from Gmail outside OutReign
 * (sent_by gmail_manual) carries no sending_account_id. A follow-up into such
 * a thread has to go out from the mailbox that holds it, so this asks each
 * connected mailbox in turn. When found, the thread's rows with no sending
 * account are tied to it, so the next lookup needs no probing.
 */
export async function sendingAccountHoldingThread(
  supabase: any,
  userId: string,
  threadId: string,
): Promise<string | null> {
  const { data: rows } = await supabase
    .from("integrations")
    .select("id, config")
    .eq("user_id", userId)
    .eq("integration_id", "google")
    .eq("is_active", true)
    .order("updated_at", { ascending: false });
  for (const row of rows ?? []) {
    const config = (row.config ?? {}) as Record<string, any>;
    let token: string | null = config.accessToken || config.provider_token || null;
    if (config.expiresAt && Date.now() >= config.expiresAt && config.refreshToken) {
      const clientId = config.clientId || Deno.env.get("GOOGLE_CLIENT_ID");
      const clientSecret = config.clientSecret || Deno.env.get("GOOGLE_CLIENT_SECRET");
      if (!clientId || !clientSecret) continue;
      try {
        const res = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: config.refreshToken,
            grant_type: "refresh_token",
          }).toString(),
        });
        if (!res.ok) { await res.text().catch(() => ""); continue; }
        const tokens = await res.json();
        token = tokens.access_token;
        await supabase.from("integrations").update({
          config: { ...config, accessToken: tokens.access_token, expiresAt: Date.now() + tokens.expires_in * 1000 },
        }).eq("id", row.id).eq("user_id", userId);
      } catch {
        continue;
      }
    }
    if (!token) continue;
    try {
      const res = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=minimal`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      await res.text().catch(() => "");
      if (!res.ok) continue;
    } catch {
      continue;
    }
    const { data: account } = await supabase
      .from("sending_accounts")
      .select("id")
      .eq("user_id", userId)
      .eq("integration_id", row.id)
      .maybeSingle();
    if (!account?.id) return null;
    await supabase
      .from("sent_emails")
      .update({ sending_account_id: account.id })
      .eq("user_id", userId)
      .eq("gmail_thread_id", threadId)
      .is("sending_account_id", null);
    return String(account.id);
  }
  return null;
}
