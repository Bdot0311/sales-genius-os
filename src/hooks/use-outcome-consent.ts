import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Whether this account agreed to its outbound outcomes being used to improve
 * the lead scoring.
 *
 * Three states, and the third is not a "no": `null` means nobody has been
 * asked yet. Every screen that shows this has to say which of the three it is,
 * because a toggle that reads off when the question was never put is a lie
 * about what the account agreed to.
 *
 * Read and written through the outcome-consent function rather than the table,
 * so the answer is timestamped by the server and recorded in a history that
 * cannot be edited afterwards.
 */
export type OutcomeConsent = boolean | null;

export interface OutcomeConsentState {
  consent: OutcomeConsent;
  decidedAt: string | null;
}

export const OUTCOME_CONSENT_KEY = ["outcome-consent"] as const;

class ConsentSessionError extends Error {
  constructor() { super("Please sign in again to manage your lead-scoring preference."); }
}

// Check at invocation time too: sign-out can happen after a query was enabled.
async function consentSession(expectedUserId?: string) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session?.access_token || !session.user.id ||
      (expectedUserId && session.user.id !== expectedUserId)) throw new ConsentSessionError();
  return session;
}

export async function readConsent(userId: string): Promise<OutcomeConsentState> {
  const session = await consentSession(userId);
  const { data, error } = await supabase.functions.invoke("outcome-consent", {
    body: { action: "read" },
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (error) throw error;
  const body = (data ?? {}) as { consent?: unknown; decided_at?: unknown; error?: string };
  if (body.error) throw new Error(body.error);
  return {
    consent: typeof body.consent === "boolean" ? body.consent : null,
    decidedAt: typeof body.decided_at === "string" ? body.decided_at : null,
  };
}

export function useOutcomeConsent(enabled = true) {
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let authChanged = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      authChanged = true;
      if (active) setUserId(session?.user.id ?? null);
    });
    void supabase.auth.getSession().then(({ data }) => {
      if (active && !authChanged) setUserId(data.session?.user.id ?? null);
    }).catch(() => { if (active && !authChanged) setUserId(null); });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);
  return useQuery({
    queryKey: [...OUTCOME_CONSENT_KEY, userId],
    queryFn: () => {
      if (!userId) throw new ConsentSessionError();
      return readConsent(userId);
    },
    enabled: enabled && !!userId,
    staleTime: 5 * 60 * 1000,
    retry: (count, error) => count < 1 && !(error instanceof ConsentSessionError) &&
      !("context" in error && error.context instanceof Response && error.context.status === 401),
  });
}

export async function saveConsent(input: { consent: boolean; source: "prompt" | "settings" }) {
  const session = await consentSession();
  const { data, error } = await supabase.functions.invoke("outcome-consent", {
    body: { action: "set", consent: input.consent, source: input.source },
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (error) throw error;
  const body = (data ?? {}) as { consent?: unknown; decided_at?: unknown; error?: string };
  if (body.error) throw new Error(body.error);
  return {
    userId: session.user.id,
    state: {
      consent: typeof body.consent === "boolean" ? body.consent : input.consent,
      decidedAt: typeof body.decided_at === "string" ? body.decided_at : null,
    } satisfies OutcomeConsentState,
  };
}

export function useSetOutcomeConsent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveConsent,
    onSuccess: ({ userId, state }) => {
      // Written straight in, so the Settings row and the prompt agree at once
      // rather than one of them showing the old answer until a refetch.
      queryClient.setQueryData([...OUTCOME_CONSENT_KEY, userId], state);
    },
  });
}

/** What a person should see for each of the three states, never an implied no. */
export function describeConsent(state: OutcomeConsentState | undefined): string {
  if (!state || state.consent === null) return "Not set";
  const when = state.decidedAt
    ? new Date(state.decidedAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })
    : null;
  const verb = state.consent ? "On" : "Off";
  return when ? `${verb} since ${when}` : verb;
}
