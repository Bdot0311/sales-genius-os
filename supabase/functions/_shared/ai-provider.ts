// Single entry point for every model call in the product.
//
// Why this exists: every AI feature used to hit the Lovable AI Gateway, which
// bills the workspace's Lovable credits. That made customer-facing features
// depend on one shared balance that only the operator can top up — when it hit
// zero, ICP analysis, email generation and the SDR broke for real paying users.
//
// This layer routes calls to a DIRECT provider account first (Google AI Studio
// or OpenAI, billed on our own provider invoice, which scales with revenue) and
// only falls back to the Lovable gateway when no direct key is configured. Every
// call is metered: token usage is priced and recorded in `ai_usage_events`, and
// the equivalent in-app credits are deducted from the user's balance so AI cost
// tracks the customer who caused it.
//
// Call sites keep the exact `fetch` shape they had before — the response body is
// the OpenAI chat-completions shape on all three routes, including streaming.

import { AI_CALL_DEADLINE_MS, runWithAiRetries, withAttemptTimeout } from "./ai-retry.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import {
  bedrockChat,
  bedrockChatAsStream,
  bedrockChatStream,
  bedrockConfigured,
  bedrockDefaultModel,
  bedrockPrice,
  bedrockProModel,
  bedrockTierForRequest,
  sendIfPriced,
  usdForBedrockModel,
} from "./bedrock.ts";

import {
  azureClaudeChat,
  azureClaudeConfigured,
  azureClaudeFastModel,
  azureClaudePrice,
  azureClaudeProModel,
  usdForAzureClaude,
} from "./azure-claude.ts";
import { completionAsStream } from "./completion-stream.ts";

import { DEFAULT_FALLBACK_ENDPOINT } from "./ai-gateway.ts";

const GATEWAY_URL = DEFAULT_FALLBACK_ENDPOINT;

export type AiProvider = "azure" | "bedrock" | "lovable";


/** USD per 1M tokens. Unknown models fall back to a mid-range Flash estimate. */
const PRICING: Record<string, { in: number; out: number }> = {
  "gemini-2.5-flash": { in: 0.3, out: 2.5 },
  "gemini-2.5-flash-lite": { in: 0.1, out: 0.4 },
  "gemini-2.5-pro": { in: 1.25, out: 10 },
  "gemini-2.0-flash": { in: 0.1, out: 0.4 },
  "gpt-5-mini": { in: 0.25, out: 2 },
  "gpt-5-nano": { in: 0.05, out: 0.4 },
  "gpt-5": { in: 1.25, out: 10 },
};
const DEFAULT_PRICE = { in: 0.3, out: 2.5 };

/**
 * Which account will serve a given gateway model id.
 * Amazon Bedrock is the only connected AI provider; the Lovable gateway is the
 * fallback used only when Bedrock is not configured.
 */
/**
 * The two tiers, named.
 *
 * Bedrock serves none of the gateway model ids, so `routeFor` collapses
 * whatever a caller asks for onto one of two models — and the test it applies
 * is an exact allowlist of server tier ids. A request string that merely
 * contains "pro", "sonnet", or "opus" stays on the cheap model. Twenty-four call sites wrote
 * "google/gemini-2.5-flash" and silently ran on Haiku, including the one that
 * writes the emails and the two that grade them.
 *
 * Asking for a tier by name instead makes the choice visible in the diff. The
 * values are still real gateway ids, because when Bedrock is unconfigured the
 * requested id is passed through to the fallback gateway verbatim.
 */
/** The cheap workhorse. Extraction, classification, structured rewrites. */
export const AI_FAST = "google/gemini-2.5-flash";
/**
 * The stronger model, for calls where the output *is* the product.
 *
 * Costs about three times as much per token (3/15 per million against 1/5),
 * which is the whole reason it is not the default everywhere.
 */
export const AI_SMART = "google/gemini-2.5-pro";

export function routeFor(model: string): { provider: AiProvider; url: string; model: string; key: string } {
  const gatewayId = model || "google/gemini-2.5-flash";

  /*
   * Claude on Microsoft Foundry, ahead of Bedrock when it is configured.
   *
   * Same two tiers and the same collapsing rule: Foundry serves none of the
   * gateway model ids either, so a requested id picks a tier rather than a
   * model. First because it is the provider that actually serves Opus 5.5 --
   * the Bedrock Pro tier sits on Sonnet 4.6 only because the AWS account was
   * never entitled to Opus, and naming the id does not grant it.
   *
   * Configured means endpoint AND key. Set neither and nothing about the
   * existing Bedrock route changes.
   */
  if (azureClaudeConfigured()) {
    const wantsPro = bedrockTierForRequest(gatewayId) === "pro";
    return {
      provider: "azure",
      url: "",
      model: wantsPro ? azureClaudeProModel() : azureClaudeFastModel(),
      key: "azure",
    };
  }
  // Amazon Bedrock, billed on our own AWS account. Bedrock serves none of the
  // gateway model ids, so requested ids collapse onto two tiers: "pro"-class
  // requests get the stronger model, everything else the cheap workhorse.
  if (bedrockConfigured()) {
    const wantsPro = bedrockTierForRequest(gatewayId) === "pro";
    return {
      provider: "bedrock",
      url: "",
      model: wantsPro ? bedrockProModel() : bedrockDefaultModel(),
      key: "bedrock",
    };
  }
  // Bedrock unavailable — fall back to the platform gateway.
  return {
    provider: "lovable",
    url: GATEWAY_URL,
    model: gatewayId,
    key: Deno.env.get("LOVABLE_API_KEY") || "",
  };
}


export function chargeUsd(model: string, promptTokens: number, completionTokens: number): number {
  // Foundry deployment names carry no provider prefix, so they are checked
  // before the Bedrock table, whose ids are geo-prefixed ("us.anthropic...").
  if (azureClaudeConfigured() && azureClaudePrice(model)) {
    return usdForAzureClaude(model, promptTokens, completionTokens);
  }
  if (model.includes("claude-opus-5-5") || bedrockPrice(model)) {
    return usdForBedrockModel(model, promptTokens, completionTokens);
  }
  const p = PRICING[model] ?? DEFAULT_PRICE;
  return (promptTokens / 1_000_000) * p.in + (completionTokens / 1_000_000) * p.out;
}

/**
 * Meter one completed call. Never throws and never blocks the caller — the
 * generation already happened, so a metering failure must not fail the feature.
 */
async function meter(opts: {
  fn: string;
  provider: AiProvider;
  model: string;
  userId?: string | null;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  /** Same key on a retry records nothing and charges nothing. */
  idempotencyKey?: string | null;
}) {
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) return;
    const promptTokens = Number(opts.usage?.prompt_tokens ?? 0) || 0;
    const completionTokens = Number(opts.usage?.completion_tokens ?? 0) || 0;
    if (!promptTokens && !completionTokens) return;
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const args = {
      p_fn: opts.fn,
      p_provider: opts.provider,
      p_model: opts.model,
      p_prompt_tokens: promptTokens,
      p_completion_tokens: completionTokens,
      p_cost_usd: chargeUsd(opts.model, promptTokens, completionTokens),
      p_user_id: opts.userId ?? null,
    };
    if (opts.idempotencyKey) {
      const keyed = await admin.rpc("record_ai_usage", { ...args, p_idempotency_key: opts.idempotencyKey });
      if (!keyed.error) return;
    }
    await admin.rpc("record_ai_usage", args);
  } catch (err) {
    console.error("[ai-provider] metering failed", err instanceof Error ? err.message : err);
  }
}

export interface AiCallContext {
  /** Edge function name, used for cost attribution. */
  fn?: string;
  /** The customer whose action triggered the call, when known. */
  userId?: string | null;
  /**
   * Stable for one lead's draft. A worker retry of the same draft does not
   * charge again until release_ai_usage clears the key.
   */
  idempotencyKey?: string | null;
}

/**
 * Drop-in replacement for `fetch("https://ai.gateway.lovable.dev/v1/chat/completions", init)`.
 *
 * The first argument is ignored (kept so call sites read naturally); routing is
 * decided from the `model` in the request body plus the configured provider keys.
 * Timeout of 120 seconds is applied to prevent hanging functions.
 */
export async function aiFetch(
  _endpoint: string,
  init: RequestInit,
  ctx: AiCallContext = {},
): Promise<Response> {
  let body: Record<string, unknown> = {};
  try {
    body = typeof init.body === "string" ? JSON.parse(init.body) : {};
  } catch {
    body = {};
  }

  const route = routeFor(String(body.model ?? ""));
  if (!route.key) {
    return new Response(JSON.stringify({ error: { message: "No AI provider key configured" } }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
  body.model = route.model;
  const fnName = ctx.fn ?? _endpoint ?? "unknown";

  // The call dies at 120s. Early attempts die at the short bound so a stall is
  // retried. The last attempt is allowed the time still left.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), AI_CALL_DEADLINE_MS);

  try {
    // Merge with existing signal if present
    const signal = init.signal ? 
      AbortSignal.any([init.signal, controller.signal]) : 
      controller.signal;

    if (route.provider === "azure") {
      const completion = await azureClaudeChat(route.model, body, signal);
      if (!completion.ok) return completion;
      const parsed = await completion.json() as Record<string, unknown>;
      void meter({
        fn: fnName,
        provider: "azure",
        model: route.model,
        userId: ctx.userId,
        idempotencyKey: ctx.idempotencyKey,
        usage: parsed.usage as { prompt_tokens?: number; completion_tokens?: number },
      });
      /*
       * Buffered, then re-emitted as SSE when the caller asked to stream.
       *
       * Foundry streams Claude over SSE in Anthropic's own event shape, which
       * is a different translation from the one above and cannot be checked
       * against anything here without a live deployment. Writing it blind
       * would put an untested parser on the path every agent turn takes.
       * The caller's wire format is identical either way; only the
       * token-by-token arrival is missing, and the same fallback already
       * exists for Bedrock models without ConverseStream.
       */
      return body.stream === true
        ? completionAsStream(parsed)
        : new Response(JSON.stringify(parsed), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
    }

    if (route.provider === "bedrock") {
      return sendIfPriced(route.model, async () => {
      const wantsStream = body.stream === true;
      if (wantsStream) {
        // Real token-by-token streaming: usage arrives in the stream's metadata
        // event and is metered from there, so nothing has to be buffered.
        const streamed = await Promise.race([
          bedrockChatStream(route.model, body, (usage) => {
            void meter({
              fn: fnName,
              provider: "bedrock",
              model: route.model,
              userId: ctx.userId,
              idempotencyKey: ctx.idempotencyKey,
              usage,
            });
          }),
          new Promise<Response>((_, reject) =>
            setTimeout(() => reject(new Error("Timeout")), AI_CALL_DEADLINE_MS)
          ),
        ]);
        if (streamed.ok) return streamed;
        // Streaming unavailable (e.g. model without ConverseStream support): fall
        // back to a buffered completion re-emitted as SSE so the feature still works.
        console.error(`[ai-provider] ${fnName} bedrock stream unavailable -> buffered fallback`);
      }
      // A stall is cancelled at the short bound. The next attempt is the last
      // and receives the time still left, so a generation of about 70s finishes
      // inside the deadline after one cutoff. A 429 still retries on its own.
      // The in-flight request is cancelled before the retry. The gateway
      // fallback below is not the path production uses.
      const res = await runWithAiRetries(
        (budget) => withAttemptTimeout(
          (attemptSignal) => bedrockChat(route.model, body, attemptSignal),
          budget,
          signal,
        ),
        { signal },
      );
      if (!res.ok) return res;
      const completion = await res.json() as {
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      await meter({
        fn: fnName,
        provider: "bedrock",
        model: route.model,
        userId: ctx.userId,
        idempotencyKey: ctx.idempotencyKey,
        usage: completion.usage,
      });
      if (!wantsStream) {
        return new Response(JSON.stringify(completion), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return bedrockChatAsStream(route.model, body, completion as Record<string, unknown>);
      });
    }

    // Lovable gateway fallback.
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${route.key}`,
      "X-Lovable-AIG-SDK": "fetch",
    };

    /*
     * Retried on 429, 5xx and a timeout, inside the same overall timeout
     * budget. A streamed request is sent once: the callers that stream are
     * interactive and would rather fail fast than wait.
     */
    const sendOnce = (budget: number) => withAttemptTimeout(
      (attemptSignal) => fetch(route.url, {
        ...init,
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: attemptSignal,
      }),
      budget,
      signal,
    );

    const res = body.stream === true
      ? await sendOnce(AI_CALL_DEADLINE_MS)
      : await runWithAiRetries(sendOnce, { signal });

    clearTimeout(timeoutId);

    // Streaming responses are passed through untouched; usage arrives in-stream and
    // is not worth buffering the whole answer for.
    if (body.stream === true || !res.ok) {
      if (!res.ok) {
        console.error(
          `[ai-provider] ${fnName} ${route.provider}/${route.model} -> ${res.status}`,
        );
      }
      return res;
    }

    // Non-streaming: read the JSON once, meter it, and hand the caller an
    // identical response it can still `.json()`.
    const text = await res.text();
    try {
      const parsed = JSON.parse(text) as { usage?: { prompt_tokens?: number; completion_tokens?: number } };
      await meter({
        fn: fnName,
        provider: route.provider,
        model: route.model,
        userId: ctx.userId,
        idempotencyKey: ctx.idempotencyKey,
        usage: parsed.usage,
      });
    } catch {
      // Non-JSON body — nothing to meter.
    }

    return new Response(text, {
      status: res.status,
      statusText: res.statusText,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof Error && error.message === "Timeout") {
      console.error(`[ai-provider] ${fnName} request timed out after ${AI_CALL_DEADLINE_MS}ms`);
      return new Response(
        JSON.stringify({ error: { message: "AI request timed out. Please try again." } }),
        { status: 504, headers: { "Content-Type": "application/json" } }
      );
    }
    throw error;
  }
}
