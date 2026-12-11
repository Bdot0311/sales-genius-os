/** One generator invocation per recipient; never distribute a preview as campaign copy. */
export async function personalizedOutreach(
  invoke: (body: Record<string, unknown>) => Promise<{ data: any; error?: unknown }>,
  input: Record<string, unknown> & { lead: { id: string } },
  options: { allowWeakScore?: boolean } = {},
): Promise<{ subject: string; body: string }> {
  const { data, error } = await invoke({ ...input, saveDraft: false });
  if (error || data?.error) throw new Error(String(data?.error || "Personalized generation failed. Please retry."));
  if (!data?.evidence_id) {
    throw new Error("Research did not approve this recipient's email (no evidence record).");
  }
  if (data?.quality_status !== "clear") {
    const rules = Array.isArray(data?.quality_findings)
      ? data.quality_findings.map((f: { rule?: unknown }) => String(f?.rule ?? "")).filter(Boolean)
      : [];
    throw new Error(`Quality checks flagged this email${rules.length ? `: ${rules.join(", ")}` : ""}.`);
  }
  /*
   * A low rubric score alone is not a safety problem: the hard checks above
   * (placeholders, invented facts, unsupported claims) all passed. An
   * automatic follow-up on Full autonomy may go out on a low score, because
   * holding it forever and retrying every 30 minutes sent nothing at all.
   */
  const weak = data?.quality_weak === true;
  if (weak && !options.allowWeakScore) {
    const score = typeof data?.rubric?.overall === "number" ? ` (${data.rubric.overall}/100)` : "";
    throw new Error(`The email scored too low on the reply rubric${score}.`);
  }
  const text = String(data?.email ?? "").trim();
  const match = text.match(/^subject\s*:\s*([^\n]+)\n+([\s\S]+)$/i);
  if (!match?.[1]?.trim() || !match?.[2]?.trim()) {
    throw new Error("The personalized email is missing a subject or body.");
  }
  return { subject: match[1].trim(), body: match[2].trim() };
}

export function selectLeadCount<T extends { id: string }>(leads: T[], count: number | "all"): string[] {
  return [...new Set((count === "all" ? leads : leads.slice(0, Math.max(0, count))).map(l => l.id))];
}