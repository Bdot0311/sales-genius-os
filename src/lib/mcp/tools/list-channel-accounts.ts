import { defineTool } from "@lovable.dev/mcp-js";
import { err, notAuthed, ok, planGate, supabaseForUser } from "./_supabase";

/** The WhatsApp and LinkedIn accounts this workspace sends from. Read only. */
export default defineTool({
  name: "list_channel_accounts",
  title: "List WhatsApp and LinkedIn accounts",
  description:
    "List the WhatsApp and LinkedIn accounts connected to this workspace: status, today's usage and daily limits. Read only; connecting accounts happens in the app's Integrations page.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (_args, ctx) => {
    if (!ctx.isAuthenticated()) return notAuthed();
    { const blocked = await planGate(ctx, "list_channel_accounts"); if (blocked) return blocked; }
    // A column list, never *: the session and lease columns are server-only.
    const { data, error } = await supabaseForUser(ctx)
      .from("channel_connections" as never)
      .select("id, channel, display_name, status, status_detail, daily_limits, counters_date, counters, warmup_started_at, created_at")
      .order("created_at", { ascending: true });
    if (error) return err(error.message);
    return ok(data ?? [], "accounts");
  },
});
