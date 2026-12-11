import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { err, notAuthed, ok, planGate, supabaseForUser } from "./_supabase";

/** WhatsApp and LinkedIn messages, newest first, optionally for one lead. Read only. */
export default defineTool({
  name: "list_channel_messages",
  title: "List WhatsApp and LinkedIn messages",
  description:
    "List WhatsApp and LinkedIn messages captured for this workspace, newest first. Pass lead_id for one lead's conversation, or inbound_only for replies. Read only.",
  inputSchema: {
    lead_id: z.string().uuid().optional().describe("Only this lead's messages."),
    channel: z.enum(["whatsapp", "linkedin"]).optional().describe("Only one channel."),
    inbound_only: z.boolean().optional().describe("Only messages from leads."),
    limit: z.number().int().min(1).max(100).optional().describe("Max results (default 30)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ lead_id, channel, inbound_only, limit }, ctx) => {
    if (!ctx.isAuthenticated()) return notAuthed();
    { const blocked = await planGate(ctx, "list_channel_messages"); if (blocked) return blocked; }
    let q = supabaseForUser(ctx)
      .from("channel_messages" as never)
      .select("id, lead_id, channel, direction, kind, body_text, classification, read, occurred_at")
      .order("occurred_at", { ascending: false })
      .limit(Math.min(limit ?? 30, 100));
    if (lead_id) q = q.eq("lead_id", lead_id);
    if (channel) q = q.eq("channel", channel);
    if (inbound_only) q = q.eq("direction", "inbound");
    const { data, error } = await q;
    if (error) return err(error.message);
    return ok(data ?? [], "messages");
  },
});
