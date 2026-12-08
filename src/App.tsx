import { Component, Suspense, lazy, useState, useEffect, useRef, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import { CampaignSetupHost } from "@/components/CampaignSetupHost";
import { SupportSessionBanner } from "@/components/SupportSessionBanner";
import { isSupportSessionActive } from "@/lib/support-session";
import { CookieConsentBanner } from "@/components/landing/CookieConsentBanner";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { isPostHogEnabled, posthog } from "@/lib/posthog";
import { capturePageview } from "@/lib/analytics-events";
import { analytics as heycatch } from "@/lib/heycatch";
import { isChunkLoadErrorMessage, recoverFromStaleChunk } from "@/lib/chunk-reload";
import { settingsLocationFromLegacy } from "@/lib/legacy-settings-route";
import { crashReference, crashScreenCopy, revealCrashDetail } from "@/lib/render-error";
import { supabase } from "@/integrations/supabase/client";


import Index from "./pages/Index";

// Public marketing routes that should NOT trigger Supabase/auth/white-label loads
const PUBLIC_LANDING_PREFIXES = [
  "/", "/pricing", "/api-docs", "/api-status", "/request-integration",
  "/privacy", "/terms", "/security", "/help", "/install", "/unsubscribe", "/blog",
  "/sales-operations-software", "/apollo-alternative", "/alternatives", "/guides",
  "/cold-email-software",
  // /ai-sdr-agent was missing from this list while being prerendered and
  // given sitemap priority 0.8: a crawler-facing marketing page that loaded
  // Supabase, auth and white-label on every visit for nothing.
  "/ai-sdr-agent", "/prospect-research", "/stop-emails-going-to-spam", "/ai-agent-skills",
  "/vs-apollo", "/vs-instantly", "/vs-lusha", "/vs-zoominfo", "/vs-rocketreach", "/partners",
];
const isPublicLandingPath = (pathname: string) => {
  if (pathname === "/") return true;
  return PUBLIC_LANDING_PREFIXES.some(
    (p) => p !== "/" && (pathname === p || pathname.startsWith(p + "/")),
  );
};

// Lazy load non-critical pages
const Auth = lazy(() => import("./pages/Auth"));
const AppSumoRedemption = lazy(() => import("./pages/AppSumoRedemption"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
const Leads = lazy(() => import("./pages/Leads"));
const Accounts = lazy(() => import("./pages/Accounts"));
const Visitors = lazy(() => import("./pages/Visitors"));
const SavedLeads = lazy(() => import("./pages/SavedLeads"));
const Coach = lazy(() => import("./pages/Coach"));
const LiveCoaching = lazy(() => import("./pages/LiveCoaching"));
const Playbooks = lazy(() => import("./pages/Playbooks"));
const WhatsNew = lazy(() => import("./pages/WhatsNew"));
const Pipeline = lazy(() => import("./pages/Pipeline"));
const Outreach = lazy(() => import("./pages/Outreach"));
const Calendar = lazy(() => import("./pages/Calendar"));
const Analytics = lazy(() => import("./pages/Analytics"));
const SequenceDetail = lazy(() => import("./pages/SequenceDetail"));
const DashboardIntegrations = lazy(() => import("./pages/DashboardIntegrations"));
const PricingPage = lazy(() => import("./pages/PricingPage"));
const SalesOperationsSoftware = lazy(() => import("./pages/SalesOperationsSoftware"));
const AiSdrAgent = lazy(() => import("./pages/AiSdrAgent"));
const ColdEmailSoftware = lazy(() => import("./pages/ColdEmailSoftware"));
const ProspectResearch = lazy(() => import("./pages/ProspectResearch"));
const StopEmailsGoingToSpam = lazy(() => import("./pages/StopEmailsGoingToSpam"));
const AgentSkills = lazy(() => import("./pages/AgentSkills"));
const ApolloAlternative = lazy(() => import("./pages/ApolloAlternative"));
const AlternativeTo = lazy(() => import("./pages/AlternativeTo"));
const VsApollo = lazy(() => import("./pages/VsApollo"));
const VsInstantly = lazy(() => import("./pages/VsInstantly"));
const VsLusha = lazy(() => import("./pages/VsLusha"));
const VsZoomInfo = lazy(() => import("./pages/VsZoomInfo"));
const VsRocketReach = lazy(() => import("./pages/VsRocketReach"));
const Partners = lazy(() => import("./pages/Partners"));

const ApiDocs = lazy(() => import("./pages/DeveloperDocsRedirect"));
const ApiStatus = lazy(() => import("./pages/ApiStatus"));
const RequestIntegration = lazy(() => import("./pages/RequestIntegration"));
const Settings = lazy(() => import("./pages/Settings"));
const Admin = lazy(() => import("./pages/Admin"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Terms = lazy(() => import("./pages/Terms"));
const Security = lazy(() => import("./pages/Security"));
const Accessibility = lazy(() => import("./pages/Accessibility"));
const Confirmation = lazy(() => import("./pages/Confirmation"));
const HelpCenter = lazy(() => import("./pages/HelpCenter"));
const Install = lazy(() => import("./pages/Install"));
const Checkout = lazy(() => import("./pages/Checkout"));
const ICP = lazy(() => import("./pages/ICP"));
const Inbox = lazy(() => import("./pages/Inbox"));
const Deliverability = lazy(() => import("./pages/Deliverability"));
const Sequences = lazy(() => import("./pages/Sequences"));
const MessageBlocks = lazy(() => import("./pages/MessageBlocks"));
const ClientPortal = lazy(() => import("./pages/ClientPortal"));
const Blog = lazy(() => import("./pages/Blog"));
const BlogPost = lazy(() => import("./pages/BlogPost"));
const NotFound = lazy(() => import("./pages/NotFound"));
const OnboardingStatus = lazy(() => import("./pages/OnboardingStatus"));
const Agent = lazy(() => import("./pages/Agent"));
const AgentChat = lazy(() => import("./pages/AgentChat"));
const OAuthConsent = lazy(() => import("./pages/OAuthConsent"));
const Connect = lazy(() => import("./pages/Connect"));

const queryClient = new QueryClient();
const getBackend = () => import("@/integrations/supabase/client").then((mod) => mod.supabase);

// Simple loading fallback
const PageLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-background">
    <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
  </div>
);

const isChunkLoadError = (error: unknown) =>
  isChunkLoadErrorMessage(String(error instanceof Error ? error.message : error));

async function lookupCrashViewerIsAdmin(): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return false;
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error || !data) return false;
  return true;
}

class ChunkErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; chunkError: boolean; message: string; reference: string; revealDetail: boolean }
> {
  state = { hasError: false, chunkError: false, message: "", reference: "", revealDetail: false };

  static getDerivedStateFromError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    return {
      hasError: true,
      chunkError: isChunkLoadError(error),
      message,
      reference: crashReference(error),
      revealDetail: import.meta.env.DEV === true,
    };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    const reference = this.state.reference || crashReference(error);
    console.error(`App render error ${reference}:`, error, errorInfo);
    if (isChunkLoadError(error)) {
      recoverFromStaleChunk();
      return;
    }
    if (this.state.revealDetail) return;
    void revealCrashDetail({ dev: import.meta.env.DEV === true, lookupAdmin: lookupCrashViewerIsAdmin }).then((reveal) => {
      if (reveal) this.setState((current) => (current.hasError ? { ...current, revealDetail: true } : current));
    });
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    const chunkError = this.state.chunkError;
    const copy = crashScreenCopy({
      error: new Error(this.state.message),
      dev: this.state.revealDetail,
      admin: false,
      now: new Date(),
    });

    return (
      <main className="min-h-screen flex items-center justify-center bg-background px-6 text-foreground">
        <div className="max-w-md space-y-4 text-center">
          <h1 className="text-2xl font-semibold">{chunkError ? "Refresh required" : "Something went wrong"}</h1>
          <p className="text-muted-foreground">
            {chunkError ? "A new version is available. Refresh to continue." : copy.body}
          </p>
          {!chunkError && this.state.reference ? (
            <p className="font-mono text-xs text-muted-foreground">Reference {this.state.reference}</p>
          ) : null}
          {!chunkError && this.state.revealDetail && copy.rawMessage ? (
            <p className="font-mono text-xs text-muted-foreground">{copy.rawMessage}</p>
          ) : null}
          <button
            type="button"
            onClick={() => chunkError ? window.location.reload() : this.setState({ hasError: false, chunkError: false, message: "", reference: "", revealDetail: false })}
            aria-label={chunkError ? "Refresh the page to load the new version" : "Try loading the page again"}
            className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            {chunkError ? "Refresh" : "Try again"}
          </button>
        </div>
      </main>
    );
  }
}

/** Old emails link /dashboard/settings?tab=support-access. Keep the query. */
function LegacySettingsRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={settingsLocationFromLegacy(search, hash)} replace />;
}

/**
 * Deferred UI shell — loads Toasters and WhiteLabel side-effects AFTER the
 * first paint to reduce Total Blocking Time on the landing page.
 *
 * IMPORTANT: children are ALWAYS rendered at the same structural position
 * (direct children of the fragment). Previously the shell wrapped children in
 * a TooltipProvider, which caused React to unmount + remount the entire tree
 * ~100 ms after mount — producing the visible "auto-refresh" glitch.
 * Toasters render as portals appended to document.body, so they work fine as
 * siblings. Each component that needs tooltip context already carries its own
 * local <TooltipProvider>.
 */
const DeferredUIShell = ({ children }: { children: ReactNode }) => {
  const [SideEffects, setSideEffects] = useState<ComponentType | null>(null);

  useEffect(() => {
    const isPublic = isPublicLandingPath(window.location.pathname);

    const load = () => {
      const toasterPromise = import("@/components/ui/toaster");
      const sonnerPromise = import("@/components/ui/sonner");
      const whiteLabelPromise = !isPublic
        ? import("@/hooks/use-white-label")
        : Promise.resolve(null);

      Promise.all([toasterPromise, sonnerPromise, whiteLabelPromise])
        .then(([toasterMod, sonnerMod, whiteLabelMod]) => {
          const Toaster = toasterMod?.Toaster;
          const SonnerToaster = sonnerMod?.Toaster;
          const useWhiteLabel = whiteLabelMod?.useWhiteLabel ?? null;

          if (!Toaster || !SonnerToaster) {
            console.error("DeferredUIShell: missing Toaster export", {
              hasToaster: !!Toaster,
              hasSonner: !!SonnerToaster,
            });
            return;
          }

          // Stable component rendered once — provides toasts + white-label CSS vars.
          // Never wraps children so the children tree is never remounted.
          const Providers = () => {
            if (useWhiteLabel) {
              try { useWhiteLabel(); } catch (e) { console.error("WhiteLabel init error:", e); }
            }
            return <><Toaster /><SonnerToaster /></>;
          };

          setSideEffects(() => Providers);
        })
        .catch((err) => {
          console.error("DeferredUIShell: failed to load UI shell", err);
        });
    };


    const delay = isPublic ? 1500 : 100;
    if ('requestIdleCallback' in window) {
      (window as any).requestIdleCallback(load, { timeout: isPublic ? 4000 : 2000 });
    } else {
      setTimeout(load, delay);
    }
  }, []);

  // Children are always at the same tree level — no structural change ever.
  return (
    <>
      {children}
      {SideEffects && <SideEffects />}
    </>
  );
};

const MaintenancePage = ({ message }: { message: string }) => {
  const handleAdminSignIn = async () => {
    // Sign out any current session so the admin gets a clean login
    const supabase = await getBackend();
    await supabase.auth.signOut();
    window.location.href = "/auth";
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground px-6 text-center">
      <div className="max-w-md space-y-4">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-primary/10 flex items-center justify-center">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-8 h-8 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l5.654-4.654m5.292-5.292l4.654-5.654a2.548 2.548 0 013.586 3.586l-5.653 4.655M16.124 6.88l-4.655 5.653" />
          </svg>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Under Maintenance</h1>
        <p className="text-muted-foreground">{message}</p>
        <p className="text-xs text-muted-foreground">
          <button
            type="button"
            onClick={handleAdminSignIn}
            className="underline hover:text-muted-foreground cursor-pointer"
          >
            Admin sign in
          </button>
        </p>
      </div>
    </div>
  );
};

// Wraps app-only routes (dashboard, settings, etc.) — not landing or admin.
// Reads maintenance status via a security-definer RPC so any user can query it.
// Fails open: if the RPC doesn't exist yet (migration not run), lets users through.
type MaintenanceState = { loading: boolean; active: boolean; message: string; isAdmin: boolean };
const MAINT_TTL_MS = 60_000;
let maintCache: { at: number; state: MaintenanceState } | null = null;
let maintInflight: Promise<MaintenanceState> | null = null;

const fetchMaintenance = async (): Promise<MaintenanceState> => {
  if (maintCache && Date.now() - maintCache.at < MAINT_TTL_MS) return maintCache.state;
  if (maintInflight) return maintInflight;
  maintInflight = (async () => {
    try {
      const supabase = await getBackend();
      const { data: { session } } = await supabase.auth.getSession();
      const user = session ? (await supabase.auth.getUser()).data.user : null;

      const [{ data: active }, { data: msg }, { data: roles }] = await Promise.all([
        supabase.rpc('get_maintenance_status'),
        supabase.rpc('get_maintenance_message'),
        user
          ? supabase.from('user_roles').select('role').eq('user_id', user.id).eq('role', 'admin').limit(1)
          : Promise.resolve({ data: [] as { role: string }[] }),
      ]);
      const next: MaintenanceState = {
        loading: false,
        active: active === true,
        message: typeof msg === 'string' ? msg.replace(/^"|"$/g, '') : "We're performing scheduled maintenance.",
        isAdmin: !!(roles?.length),
      };
      maintCache = { at: Date.now(), state: next };
      return next;
    } catch {
      const next: MaintenanceState = { loading: false, active: false, message: '', isAdmin: false };
      maintCache = { at: Date.now(), state: next };
      return next;
    } finally {
      maintInflight = null;
    }
  })();
  return maintInflight;
};

const MaintenanceGuard = ({ children }: { children: ReactNode }) => {
  // If we already have a cached result, use it synchronously — no spinner flash on navigation.
  const [state, setState] = useState<MaintenanceState>(() =>
    maintCache && Date.now() - maintCache.at < MAINT_TTL_MS
      ? maintCache.state
      : { loading: true, active: false, message: "We're performing scheduled maintenance. We'll be back shortly.", isAdmin: false }
  );

  useEffect(() => {
    let cancelled = false;
    fetchMaintenance().then(next => { if (!cancelled) setState(next); });
    return () => { cancelled = true; };
  }, []);

  if (state.loading) return <PageLoader />;
  if (state.active && !state.isAdmin) return <MaintenancePage message={state.message} />;
  return <>{children}</>;
};

// One-time sanity check: if a stored session has a JWT without a `sub` claim
// (stale token from a prior auth-config change / signing-key rotation), Supabase
// Auth rejects every /user call with 403 bad_jwt and the client falls back to
// anon, breaking has_role/get_user_plan and every RLS-protected query. Detect
// this and force a clean sign-out so the user can re-authenticate.
let jwtSanityRan = false;
const useJwtSanityCheck = (pathname: string) => {
  useEffect(() => {
    // Public marketing pages never need an auth session. Avoid loading and
    // initializing the full backend SDK during their critical render path.
    // Re-evaluated on every navigation, so a visitor who lands on the
    // marketing site and then moves into the app still gets checked.
    if (isPublicLandingPath(pathname)) return;
    if (jwtSanityRan) return;
    jwtSanityRan = true;
    (async () => {
      try {
        const supabase = await getBackend();
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) return;
        let hasSub = false;
        let decodeFailed = false;
        try {
          const seg = session.access_token.split('.')[1] ?? '';
          // JWT payload is base64url — convert to base64 before atob().
          const b64url = seg.replace(/-/g, '+').replace(/_/g, '/');
          const padded = b64url + '='.repeat((4 - (b64url.length % 4)) % 4);
          const payload = JSON.parse(atob(padded));
          hasSub = typeof payload?.sub === 'string' && payload.sub.length > 0;
        } catch { decodeFailed = true; }
        // Only force sign-out when we successfully decoded and confirmed `sub`
        // is missing. If decoding itself failed, do NOT wipe a potentially
        // valid session — let the server-side getUser() check below decide.
        const recover = async () => {
          try { await supabase.auth.signOut(); } catch { /* noop */ }
          try {
            Object.keys(localStorage)
              .filter(k => k.startsWith('sb-') && k.endsWith('-auth-token'))
              .forEach(k => localStorage.removeItem(k));
          } catch { /* noop */ }
          // Other hooks (admin role, credits, maintenance) may already be
          // holding the rejected session. Reloading once is the only reliable
          // way to get every one of them back onto a clean anon state instead
          // of leaving the user on empty, erroring screens.
          try { window.location.reload(); } catch { /* noop */ }
        };

        if (!hasSub && !decodeFailed) {
          await recover();
          return;
        }
        // Token has a sub — confirm the server accepts THIS token. Pass it
        // explicitly: right after a Google sign-in the client can still be
        // mid-handoff and send the anon key instead, which the server answers
        // with "missing sub claim" — that used to wipe the brand-new session
        // and bounce the user back to the sign-in page.
        const token = session.access_token;
        const { error } = await supabase.auth.getUser(token);
        const msg = error?.message || '';
        const rejected =
          !!error &&
          /jwt|signature|invalid claim/i.test(msg) &&
          !/missing sub claim/i.test(msg);
        if (rejected) {
          // Only wipe if the session we checked is still the current one.
          const { data: { session: current } } = await supabase.auth.getSession();
          if (current?.access_token === token) await recover();
        }

      } catch { /* noop */ }
    })();
  }, [pathname]);
};

let identitySubscribed = false;
const usePostHogIdentity = (pathname: string) => {
  useEffect(() => {
    if (isPublicLandingPath(pathname)) return;
    if (identitySubscribed) return;
    identitySubscribed = true;
    let unsubscribe: (() => void) | undefined;
    void getBackend().then((supabase) => {
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        if (isPostHogEnabled) posthog.reset();
        heycatch.resetIdentity();
        return;
      }

      // An admin signed in as a customer must not be recorded as that customer.
      if (isSupportSessionActive(session?.access_token)) {
        if (isPostHogEnabled) posthog.reset();
        heycatch.resetIdentity();
        return;
      }

      if ((event === "INITIAL_SESSION" || event === "SIGNED_IN") && session?.user.id) {
        if (isPostHogEnabled) {
          posthog.identify(session.user.id, {
            ...(session.user.email ? { email: session.user.email } : {}),
            ...(session.user.created_at ? { signup_date: session.user.created_at } : {}),
          });
          // Plan/account properties come from the subscription row so every
          // funnel, insight and replay can be sliced by tier.
          void (async () => {
            try {
              const { data } = await supabase
                .from("subscriptions")
                .select("plan, status, account_status, trial_end_date")
                .eq("user_id", session.user.id)
                .maybeSingle();
              if (!data) return;
              const trialEnd = data.trial_end_date;
              posthog.setPersonProperties({
                plan: data.plan,
                subscription_status: data.status,
                account_status: data.account_status,
                is_trial: !!trialEnd && new Date(trialEnd).getTime() > Date.now(),
                trial_end_date: trialEnd ?? null,
              });

              if (data.plan) posthog.group("plan", String(data.plan), { name: String(data.plan) });
            } catch { /* analytics must never break auth */ }
          })();
        }
        heycatch.setIdentity(
          session.user.id,
          {
            ...(session.user.email ? { email: session.user.email } : {}),
            ...(session.user.user_metadata?.full_name
              ? { name: session.user.user_metadata.full_name as string }
              : {}),
          },
          ...(session.user.created_at ? [{ signup_date: session.user.created_at }] : []),
        );
      }
      });
      unsubscribe = () => subscription.unsubscribe();
    });

    return () => unsubscribe?.();
  }, [pathname]);
};

/**
 * SPA pageviews. Without this a visitor going landing -> pricing -> auth counts
 * as one pageview, which wrecks bounce rate and session duration.
 */
const RouteAnalytics = () => {
  const location = useLocation();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    const path = location.pathname + location.search;
    if (lastPath.current === path) return;
    lastPath.current = path;
    capturePageview(path, { referrer: document.referrer || undefined });
  }, [location.pathname, location.search]);

  return null;
};

/**
 * Scrolls to the top of the page on every route change. Without this, clicking
 * a footer link navigates to the new page but keeps the scroll position — so
 * the new page opens scrolled to the bottom (where the footer was).
 */
const ScrollToTop = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
};



/** Auth-dependent analytics/session side effects, re-evaluated on navigation. */
const AuthSideEffects = () => {
  const { pathname } = useLocation();
  useJwtSanityCheck(pathname);
  usePostHogIdentity(pathname);
  return null;
};

const App = () => {
  return (
  <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} storageKey="outreign-theme">
  <QueryClientProvider client={queryClient}>
    <DeferredUIShell>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ScrollToTop />
          <RouteAnalytics />
          <AuthSideEffects />
          <CookieConsentBanner />
          <CampaignSetupHost />
          <SupportSessionBanner />
        <ChunkErrorBoundary>

          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/appsumo" element={<AppSumoRedemption />} />
              <Route path="/.lovable/oauth/consent" element={<OAuthConsent />} />
              <Route path="/connect" element={<Connect />} />
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/sales-operations-software" element={<SalesOperationsSoftware />} />
              <Route path="/ai-sdr-agent" element={<AiSdrAgent />} />
              <Route path="/cold-email-software" element={<ColdEmailSoftware />} />
              <Route path="/prospect-research" element={<ProspectResearch />} />
              <Route path="/stop-emails-going-to-spam" element={<StopEmailsGoingToSpam />} />
              <Route path="/ai-agent-skills" element={<AgentSkills />} />
              <Route path="/apollo-alternative" element={<ApolloAlternative />} />
              <Route path="/alternatives/:slug" element={<AlternativeTo />} />
              <Route path="/vs-apollo" element={<VsApollo />} />
              <Route path="/vs-instantly" element={<VsInstantly />} />
              <Route path="/vs-lusha" element={<VsLusha />} />
              <Route path="/vs-zoominfo" element={<VsZoomInfo />} />
              <Route path="/vs-rocketreach" element={<VsRocketReach />} />
              <Route path="/partners" element={<Partners />} />
              <Route path="/guides" element={<Navigate to="/blog" replace />} />
              <Route path="/guides/email-warmup" element={<Navigate to="/blog/email-warmup" replace />} />
              <Route path="/guides/b2b-icp-criteria-template" element={<Navigate to="/blog/b2b-icp-criteria-template" replace />} />
              
              {/* The old /demo page is gone; the demo is a video popup on the
                  homepage now. Old links land on /?demo=1, which auto-opens it. */}
              <Route path="/demo" element={<Navigate to="/?demo=1" replace />} />
              <Route path="/api-docs" element={<ApiDocs />} />
              <Route path="/api-status" element={<ApiStatus />} />
              <Route path="/request-integration" element={<RequestIntegration />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/security" element={<Security />} />
              <Route path="/accessibility" element={<Accessibility />} />
              <Route path="/confirmation" element={<Confirmation />} />
              <Route path="/help" element={<HelpCenter />} />
              <Route path="/help/category/:category" element={<HelpCenter />} />
              <Route path="/help/article/:slug" element={<HelpCenter />} />
              <Route path="/install" element={<Install />} />
               <Route path="/checkout" element={<Checkout />} />
               <Route path="/onboarding" element={<Onboarding />} />
               <Route path="/dashboard" element={<MaintenanceGuard><Dashboard /></MaintenanceGuard>} />
              <Route path="/dashboard/whats-new" element={<MaintenanceGuard><WhatsNew /></MaintenanceGuard>} />
              <Route path="/dashboard/bulk-runs" element={<Navigate to="/dashboard/agent?tab=bulk-runs" replace />} />
              <Route path="/dashboard/leads" element={<MaintenanceGuard><Leads /></MaintenanceGuard>} />
              <Route path="/dashboard/leads/saved" element={<MaintenanceGuard><SavedLeads /></MaintenanceGuard>} />
              <Route path="/dashboard/accounts" element={<MaintenanceGuard><Accounts /></MaintenanceGuard>} />
              <Route path="/dashboard/visitors" element={<MaintenanceGuard><Visitors /></MaintenanceGuard>} />
              <Route path="/dashboard/coach" element={<MaintenanceGuard><Coach /></MaintenanceGuard>} />
              <Route path="/dashboard/coach/live" element={<MaintenanceGuard><LiveCoaching /></MaintenanceGuard>} />
              <Route path="/dashboard/coach/playbooks" element={<MaintenanceGuard><Playbooks /></MaintenanceGuard>} />
              <Route path="/dashboard/pipeline" element={<MaintenanceGuard><Pipeline /></MaintenanceGuard>} />
              <Route path="/dashboard/outreach" element={<MaintenanceGuard><Outreach /></MaintenanceGuard>} />
              <Route path="/dashboard/sequence-builder" element={<Navigate to="/dashboard/outreach?tab=sequences" replace />} />
              <Route path="/dashboard/playbook" element={<Navigate to="/dashboard/coach/playbooks" replace />} />
              <Route path="/dashboard/calendar" element={<MaintenanceGuard><Calendar /></MaintenanceGuard>} />
              <Route path="/dashboard/analytics" element={<MaintenanceGuard><Analytics /></MaintenanceGuard>} />
              <Route path="/dashboard/automations" element={<Navigate to="/dashboard/agent" replace />} />
              <Route path="/dashboard/sequences/:id" element={<MaintenanceGuard><SequenceDetail /></MaintenanceGuard>} />
              <Route path="/dashboard/sequences" element={<MaintenanceGuard><Sequences /></MaintenanceGuard>} />
              <Route path="/dashboard/message-blocks" element={<MaintenanceGuard><MessageBlocks /></MaintenanceGuard>} />
              <Route path="/dashboard/icp" element={<MaintenanceGuard><ICP /></MaintenanceGuard>} />
              <Route path="/dashboard/inbox" element={<MaintenanceGuard><Inbox /></MaintenanceGuard>} />
              <Route path="/dashboard/deliverability" element={<MaintenanceGuard><Deliverability /></MaintenanceGuard>} />
              <Route path="/integrations" element={<MaintenanceGuard><DashboardIntegrations /></MaintenanceGuard>} />
              <Route path="/settings" element={<MaintenanceGuard><Settings /></MaintenanceGuard>} />
              <Route path="/dashboard/settings" element={<LegacySettingsRedirect />} />
              <Route path="/onboarding-status" element={<MaintenanceGuard><OnboardingStatus /></MaintenanceGuard>} />
              <Route path="/dashboard/onboarding-status" element={<MaintenanceGuard><OnboardingStatus /></MaintenanceGuard>} />
              <Route path="/dashboard/agent" element={<MaintenanceGuard><Agent /></MaintenanceGuard>} />
              <Route path="/dashboard/missions" element={<Navigate to="/dashboard/agent?tab=configuration" replace />} />
              <Route path="/dashboard/agent/chat" element={<MaintenanceGuard><AgentChat /></MaintenanceGuard>} />
              <Route path="/dashboard/agent/chat/:threadId" element={<MaintenanceGuard><AgentChat /></MaintenanceGuard>} />
              <Route path="/admin/*" element={<MaintenanceGuard><Admin /></MaintenanceGuard>} />
              <Route path="/client-portal/:token" element={<ClientPortal />} />
              <Route path="/blog" element={<Blog />} />
              <Route path="/blog/:slug" element={<BlogPost />} />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </ChunkErrorBoundary>
      </BrowserRouter>
    </DeferredUIShell>
  </QueryClientProvider>
  </ThemeProvider>
  );
};

export default App;
