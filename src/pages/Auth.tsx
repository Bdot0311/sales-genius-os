import { useEffect, useMemo, useRef, useState } from "react";
import {
  OAUTH_START_KEY,
  brokerErrorMessage,
  classifyBrokerError,
  classifyOAuthReturn,
  silentFailureMessage,
} from "@/lib/oauth-return";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { AuthForm } from "@/components/auth/AuthForm";
import { AnimatedBackground } from "@/components/ui/AnimatedBackground";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { SEOHead } from "@/components/seo/SEOHead";
import { useWhiteLabel } from "@/hooks/use-white-label";

const Auth = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { settings: wlSettings, isCustomDomain } = useWhiteLabel();

  // Capture agency invite/referral params before the user signs up.
  // Store in sessionStorage so they survive email-verification redirects.
  const inviteToken = useMemo(() => new URLSearchParams(location.search).get("invite"), [location.search]);
  const refCode = useMemo(() => new URLSearchParams(location.search).get("ref"), [location.search]);

  // Post-auth return target (e.g. the OAuth consent URL). Same-origin relative paths only.
  const nextPath = useMemo(() => {
    const raw = new URLSearchParams(location.search).get("next");
    if (!raw) return null;
    if (!raw.startsWith("/") || raw.startsWith("//")) return null;
    return raw;
  }, [location.search]);

  useEffect(() => {
    if (inviteToken) sessionStorage.setItem("agency_invite_token", inviteToken);
    if (refCode) sessionStorage.setItem("agency_ref_code", refCode);
    // Persist the post-auth return target so full-page OAuth (Google) that lands
    // on `/` can still bounce the user back to the consent screen.
    if (nextPath) sessionStorage.setItem("post_auth_next", nextPath);
  }, [inviteToken, refCode, nextPath]);

  // After sign-in or sign-up, attempt to link user to agency if params were present.
  const linkAgency = async (token: string) => {
    const invite = sessionStorage.getItem("agency_invite_token");
    const ref = sessionStorage.getItem("agency_ref_code");
    if (!invite && !ref) return;
    try {
      await supabase.functions.invoke("link-agency-client", {
        body: invite ? { invite_token: invite } : { ref_code: ref },
        headers: { Authorization: `Bearer ${token}` },
      });
      sessionStorage.removeItem("agency_invite_token");
      sessionStorage.removeItem("agency_ref_code");
    } catch (e) {
      console.warn("Agency link failed:", e);
    }
  };

  // Supabase recovery redirects often encode `type=recovery` in the URL hash (after #)
  // not in the query string. We must check BOTH.
  const recoveryType = useMemo(() => {
    const fromQuery = new URLSearchParams(location.search).get("type");
    const hash = location.hash?.startsWith("#") ? location.hash.slice(1) : location.hash;
    const fromHash = new URLSearchParams(hash || "").get("type");
    return fromQuery || fromHash;
  }, [location.search, location.hash]);

  const isRecoveryFlow = recoveryType === "recovery";

  // When Google sign-in fails on the server side, the sign-in service sends
  // the person back here with an error in the URL instead of a session. Show
  // it, rather than silently re-displaying the sign-in form as if nothing
  // happened.
  /*
   * A return that carries nothing is still a failure.
   *
   * The handler below reports an `error` the broker names, and the effect
   * after it establishes a session from tokens. Neither fires when the
   * browser comes back with a bare /auth — which is what a real failure
   * looked like — so the sign-in page simply renders again and the user sees
   * exactly what pressing cancel would have shown them.
   */
  useEffect(() => {
    let startedAt: number | null = null;
    try {
      const raw = sessionStorage.getItem(OAUTH_START_KEY);
      startedAt = raw ? Number(raw) : null;
      if (raw) sessionStorage.removeItem(OAUTH_START_KEY);
    } catch {
      startedAt = null;
    }
    if (startedAt == null || Number.isNaN(startedAt)) return;

    const verdict = classifyOAuthReturn({
      startedAt,
      now: Date.now(),
      search: location.search,
      hash: location.hash ?? "",
    });
    if (verdict.outcome !== "silent-failure") return;

    console.error(
      "[auth] Google sign-in returned without a session or an error.",
      { carried: verdict.carried, elapsedMs: verdict.elapsedMs },
    );
    toast({
      title: "Google sign-in didn't complete",
      description: silentFailureMessage(verdict.carried),
      variant: "destructive",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const hash = location.hash?.startsWith("#") ? location.hash.slice(1) : location.hash;
    const q = new URLSearchParams(location.search);
    const h = new URLSearchParams(hash || "");
    const err = q.get("error") || h.get("error");
    if (!err) return;
    const desc = q.get("error_description") || h.get("error_description") || err;
    const failure = classifyBrokerError(err, desc);
    console.error("Sign-in returned an error:", err, desc, { failure });
    toast({
      // A configuration failure is not something the user can outwait, so it
      // does not get a title that implies the attempt merely fell short.
      title: failure === "config" ? "Google sign-in is unavailable" : "Google sign-in didn't finish",
      description: brokerErrorMessage(err, desc),
      variant: "destructive",
    });
    window.history.replaceState(null, "", location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetting, setResetting] = useState(false);
  const [checkingRecovery, setCheckingRecovery] = useState(isRecoveryFlow);
  
  // Track if we've already handled the recovery to prevent double-processing
  const recoveryHandled = useRef(false);
  // And whether this page has already consumed the link it arrived with.
  const linkHandled = useRef(false);

  /*
   * Claim a Supabase auth link, and nothing else.
   *
   * The client is created with detectSessionInUrl: false. It used to do this
   * itself, and that is what broke Google sign-in: it took the `?code=` Google
   * returns to /auth — Lovable's code, exchangeable only with Lovable's
   * verifier — failed, and spent it, so the real exchange that followed got
   * "failed to exchange authorization code".
   *
   * Which means a recovery or confirmation link now has to be picked up here,
   * and only when the URL actually carries one. The test is `type`: Supabase
   * puts it on every link it sends, in the query or the hash, and Lovable's
   * OAuth return never has one. A bare `?code=` is therefore not ours and is
   * left strictly alone.
   */
  useEffect(() => {
    if (linkHandled.current) return;

    const rawHash = location.hash?.startsWith("#") ? location.hash.slice(1) : (location.hash ?? "");
    const hashParams = new URLSearchParams(rawHash);
    const queryParams = new URLSearchParams(location.search);

    /*
     * Tokens from either place.
     *
     * Supabase's own links put them after the '#', which is why this only read
     * the hash. Lovable's OAuth broker redirects back here with the session on
     * success, and nothing in its published client says which half of the URL
     * it uses — its redirect path is server-side and the only shape visible
     * from the package is the postMessage one. Reading both costs a line and
     * removes a way for sign-in to break silently after the broker succeeded,
     * which is the one failure nothing here would report.
     */
    const accessToken = hashParams.get("access_token") ?? queryParams.get("access_token");
    const refreshToken = hashParams.get("refresh_token") ?? queryParams.get("refresh_token");
    const code = queryParams.get("code");
    // Read from both: recovery redirects often put this in the hash.
    const linkType = queryParams.get("type") ?? hashParams.get("type");

    const hashLink = !!(accessToken && refreshToken);
    const codeLink = !!(code && linkType);
    if (!hashLink && !codeLink) return;

    linkHandled.current = true;

    void (async () => {
      const { error } = hashLink
        ? await supabase.auth.setSession({
            access_token: accessToken as string,
            refresh_token: refreshToken as string,
          })
        : await supabase.auth.exchangeCodeForSession(code as string);

      if (error) {
        // A reset link opened in a different browser from the one that asked
        // for it cannot be completed, and saying so beats an idle spinner.
        setCheckingRecovery(false);
        toast({
          title: linkType === "recovery" ? "That reset link didn't work" : "That link didn't work",
          description: `${error.message}. Request a new one and open it in this browser.`,
          variant: "destructive",
        });
        return;
      }

      // Take the credentials out of the address bar once they are spent, which
      // is what detectSessionInUrl did for the hash before this. The query is
      // left as it is: `type` is read from it, and useLocation would not see
      // this change anyway.
      if (hashLink && typeof window !== "undefined") {
        window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}`);
      }
    })();
  }, [location.hash, location.search, toast]);

  useEffect(() => {
    // Keep checking state in sync if the URL changes (e.g., hash-only changes)
    setCheckingRecovery(isRecoveryFlow);

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {

      if (isRecoveryFlow) {
        // In recovery flow, DO NOT redirect to dashboard on SIGNED_IN.
        // Supabase commonly emits SIGNED_IN after verifying the recovery token.
        if ((event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") && session && !recoveryHandled.current) {
          recoveryHandled.current = true;
          setShowPasswordReset(true);
          setCheckingRecovery(false);
        }
        return;
      }

      // Normal flow: link agency if needed, then redirect to dashboard (or `next`)
      if (event === "SIGNED_IN" && session) {
        await linkAgency(session.access_token);
        const stored = sessionStorage.getItem("post_auth_next");
        const target = nextPath ?? (stored && stored.startsWith("/") && !stored.startsWith("//") ? stored : null);
        if (stored) sessionStorage.removeItem("post_auth_next");
        navigate(target ?? "/dashboard");
      }
    });

    // Check for existing session (handles refresh / already-authenticated states)
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (isRecoveryFlow) {
        if (session && !recoveryHandled.current) {
          recoveryHandled.current = true;
          setShowPasswordReset(true);
        }
        setCheckingRecovery(false);
        return;
      }

      if (session) {
        const stored = sessionStorage.getItem("post_auth_next");
        const target = nextPath ?? (stored && stored.startsWith("/") && !stored.startsWith("//") ? stored : null);
        if (stored) sessionStorage.removeItem("post_auth_next");
        navigate(target ?? "/dashboard");
      }
    });

    return () => subscription.unsubscribe();
  }, [navigate, isRecoveryFlow, nextPath]);

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (newPassword !== confirmPassword) {
      toast({
        title: "Passwords don't match",
        description: "Please make sure both passwords are the same.",
        variant: "destructive",
      });
      return;
    }

    if (newPassword.length < 8) {
      toast({
        title: "Password too short",
        description: "Password must be at least 8 characters.",
        variant: "destructive",
      });
      return;
    }

    setResetting(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword
      });

      if (error) throw error;

      toast({
        title: "Password updated!",
        description: "Your password has been successfully reset. Please sign in with your new password.",
      });

      // Sign out and redirect to clean auth page
      await supabase.auth.signOut();
      setShowPasswordReset(false);
      recoveryHandled.current = false;
      navigate("/auth", { replace: true });
    } catch (error: any) {
      console.error("Password update error:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to update password. Please try again.",
        variant: "destructive",
      });
    } finally {
      setResetting(false);
    }
  };

  // Show loading while checking recovery state
  if (checkingRecovery) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center p-4 sm:p-6 relative">
        <AnimatedBackground />
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-muted-foreground">Verifying reset link...</p>
        </div>
      </div>
    );
  }

  // Show password reset form when in recovery mode
  if (showPasswordReset) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center p-4 sm:p-6 relative">
        <AnimatedBackground />

        <Button
          variant="ghost"
          size="sm"
          asChild
          className="absolute top-[calc(1rem+env(safe-area-inset-top,0px))] left-[calc(1rem+env(safe-area-inset-left,0px))] z-20 text-muted-foreground hover:text-foreground"
        >
          <Link to="/">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Home
          </Link>
        </Button>

        <div className="relative z-10 w-full max-w-md mx-auto">
          <div className="bg-card/80 backdrop-blur-xl border border-border/50 rounded-2xl p-8 shadow-2xl shadow-primary/5">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-bold mb-2">Reset Your Password</h2>
              <p className="text-muted-foreground">
                Enter your new password below
              </p>
            </div>

            <form onSubmit={handlePasswordUpdate} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="new-password">New Password</Label>
                <Input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  placeholder="Enter new password"
                  minLength={8}
                  autoComplete="new-password"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirm Password</Label>
                <Input
                  id="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  placeholder="Confirm new password"
                  minLength={8}
                  autoComplete="new-password"
                />
                <p className="text-xs text-muted-foreground">Minimum 8 characters</p>
              </div>

              <Button
                type="submit"
                variant="hero"
                className="w-full"
                disabled={resetting}
              >
                {resetting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Update Password
              </Button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // Default: show sign in / sign up form
  return (
    <div className="min-h-screen w-full flex items-center justify-center px-[var(--mobile-page-gutter)] pt-20 pb-8 sm:p-6 relative">
      <SEOHead
        title="Sign in or create your account"
        description="Sign in to OutReign or create an account to start finding qualified B2B leads with AI-drafted outreach."
        noIndex
      />
      <AnimatedBackground />

      <Button
        variant="ghost"
        size="sm"
        asChild
        className="absolute top-[calc(1.25rem+env(safe-area-inset-top,0px))] left-[calc(var(--mobile-page-gutter)+env(safe-area-inset-left,0px))] z-20 text-muted-foreground hover:text-foreground"
      >
        <Link to="/">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Home
        </Link>
      </Button>

      <main className="relative z-10 w-full max-w-md mx-auto space-y-4">
        {/* Show agency branding on custom domains, OutReign branding on own domain */}
        {isCustomDomain && wlSettings ? (
          <div className="flex flex-col items-center gap-3 mb-2">
            {wlSettings.logo_url ? (
              <img src={wlSettings.logo_url} alt={`${wlSettings.company_name || "OutReign"} company logo`} className="h-10 object-contain" />
            ) : (
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-lg"
                style={{ background: wlSettings.primary_color || "#8B5CF6" }}
              >
                {(wlSettings.company_name || "A").charAt(0).toUpperCase()}
              </div>
            )}
            {wlSettings.company_name && (
              <h1 className="text-xl font-semibold">{wlSettings.company_name}</h1>
            )}
          </div>
        ) : null}
        <div className="text-center px-0 space-y-2">
          {!wlSettings?.company_name && (
            <h1 className="text-2xl font-semibold tracking-tight">
              {authMode === "signup" ? "Sign up for OutReign" : "Sign in to OutReign"}
            </h1>
          )}
          <p className="text-sm text-muted-foreground max-w-sm mx-auto leading-relaxed">
            {authMode === "signup"
              ? "Create your account below. You can explore the workflow first, then choose the plan that fits your outbound needs."
              : "Already have access? Sign in below. New here? You can explore the workflow first, then choose the plan that fits your outbound needs."}
          </p>

          <p className="text-xs text-muted-foreground/80 max-w-sm mx-auto leading-relaxed">
            If your account needs a paid plan to continue, OutReign will point you to pricing during setup.
          </p>
        </div>
        <AuthForm onModeChange={setAuthMode} />
      </main>
    </div>
  );
};

export default Auth;
