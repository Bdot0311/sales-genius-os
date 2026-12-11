import { useEffect, useRef, useState } from "react";
import { OAUTH_START_KEY, clearOAuthStart } from "@/lib/oauth-return";
import {
  GOOGLE_CLIENT_ID,
  loadGoogleIdentity,
  looksLikeGoogleClientId,
} from "@/lib/google-identity";
import { supabase } from "@/integrations/supabase/client";
import { HONEYPOT_FIELD, botRejectionMessage, botSignals } from "../../../supabase/functions/_shared/bot-signals";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Loader2 } from "lucide-react";
import outReignLogo from "@/assets/outreign-logo.webp";
import { TurnstileWidget, TURNSTILE_SITE_KEY } from "./TurnstileWidget";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PLAN_SEARCH_LIMITS } from "../../../supabase/functions/_shared/plan-limits.ts";

interface AuthFormProps {
  onSuccess?: () => void;
  // Lets the page heading follow the Sign In / Sign Up tab.
  onModeChange?: (mode: "signin" | "signup") => void;
}

export const AuthForm = ({ onSuccess, onModeChange }: AuthFormProps) => {
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [showResetDialog, setShowResetDialog] = useState(false);
  // "Start free" links pass ?mode=signup so a new visitor lands on the form
  // that creates an account, not on "Welcome back". Everything else (Log in,
  // expired sessions, invites) keeps opening on Sign In.
  const [mode, setMode] = useState<"signin" | "signup">(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("mode") === "signup"
      ? "signup"
      : "signin",
  );
  useEffect(() => {
    onModeChange?.(mode);
  }, [mode, onModeChange]);
  // Anti-automation for the signup form. Supabase Auth is the endpoint here, so
  // unlike the campaign-setup form these can only be checked in the browser —
  // they stop scripted form fillers, not a bot posting straight to the API.
  // The server-side control for that is Supabase's own CAPTCHA setting.
  const [signupHoneypot, setSignupHoneypot] = useState("");
  // Cloudflare Turnstile: the one check that is actually verified server-side.
  const [captchaToken, setCaptchaToken] = useState("");
  // Set when Cloudflare's script/widget can't load. We then fail open, matching
  // the server verifier, rather than dead-ending signup with nothing to tick.
  const [captchaUnavailable, setCaptchaUnavailable] = useState(false);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  const signupFormOpenedAt = useRef(Date.now());
  const [googleLoading, setGoogleLoading] = useState(false);
  // Where Google renders its own button, and whether it managed to.
  const googleButtonRef = useRef<HTMLDivElement | null>(null);
  const [gisReady, setGisReady] = useState(false);
  const { toast } = useToast();
  // Set when a sign-in is refused because the address was never verified, so we
  // can offer the link again instead of leaving the person stuck.
  const [unconfirmedEmail, setUnconfirmedEmail] = useState("");
  const [resendLoading, setResendLoading] = useState(false);

  const handleResendConfirmation = async () => {
    setResendLoading(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: unconfirmedEmail,
        // Land on /auth: only that page claims Supabase links now (the shared
        // client has detectSessionInUrl: false), and it signs the user in.
        options: { emailRedirectTo: `${window.location.origin}/auth` },
      });
      if (error) throw error;
      toast({
        title: "Verification email sent",
        description: `We sent a new link to ${unconfirmedEmail}. It can take a minute to arrive.`,
      });
    } catch (err: any) {
      toast({
        title: "Couldn't resend the email",
        description: err?.message || "Please try again in a moment.",
        variant: "destructive",
      });
    } finally {
      setResendLoading(false);
    }
  };


  const handleGoogleAuth = async () => {
    setGoogleLoading(true);
    try {
      /*
       * Recorded before the page is gone. signInWithOAuth sets
       * window.location.href and this origin is unloaded, so nothing in
       * memory survives to tell /auth that a sign-in was in flight — which is
       * why a broker that returns nothing is indistinguishable from a user
       * who changed their mind.
       */
      try {
        sessionStorage.setItem(OAUTH_START_KEY, String(Date.now()));
      } catch {
        // Private mode or blocked storage. The sign-in still works; only the
        // diagnosis on an empty return is lost.
      }
      /*
       * Supabase's own Google provider, not Lovable's OAuth broker.
       *
       * The broker was the only path here and it has been failing for days:
       * Google issues the authorization code fine and the broker's exchange
       * of it does not, so every attempt ends on /auth with "failed to
       * exchange authorization code". That exchange happens on Lovable's
       * servers with a secret stored in their configuration, so no amount of
       * rotating ours reaches it, and nothing in this repository can.
       *
       * It was never the only way. This project's Supabase instance already
       * has Google configured and live — it redirects to
       * accounts.google.com with the same client id and its own
       * /auth/v1/callback — so the session can be obtained directly, with no
       * third party in the middle of the exchange.
       *
       * Worth saying plainly: the broker package describes itself as
       * "Lovable legacy OAuth broker JS", and its own code carries a
       * `legacy_flow` error branch. We were on a path its authors call legacy.
       *
       * The destination is unchanged: back to /auth (not "/"), because the
       * homepage defers loading the auth client and dropped the returned
       * session there, bouncing users back signed-out.
       */
      const result = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth`,
          queryParams: { access_type: "offline", prompt: "consent" },
        },
      });
      /*
       * Checked first, and it is the only outcome that keeps the flag.
       *
       * `redirected` means the page is on its way out and the diagnosis has
       * to survive to the other side. Every other outcome happens right here
       * — the popup path inside an iframe, an error, a throw — and leaving
       * the flag set on those makes the next visit to /auth report a failure
       * that already finished.
       */
      /*
       * Unlike the broker, this returns no `redirected` flag: on success the
       * browser is already navigating to Google, so there is nothing to do
       * and the start marker must SURVIVE for /auth to read on the way back.
       * Only a failure retracts it.
       */
      if (!result.error) return;
      clearOAuthStart();
      if (result.error) {
        toast({
          title: "Google sign-in failed",
          description: result.error.message || "Please try again or use email instead.",
          variant: "destructive",
        });
        setGoogleLoading(false);
        return;
      }
      onSuccess?.();
    } catch (err: any) {
      // A throw never leaves the page either.
      clearOAuthStart();
      toast({
        title: "Google sign-in failed",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setGoogleLoading(false);
    }
  };



  /*
   * Sign in from the ID token Google just handed this page.
   *
   * No authorization code, so nothing to exchange and no client secret in
   * play — which is the whole point, since the secret held by the auth
   * provider is what "Unable to exchange external code" was about.
   *
   * If Supabase refuses the token the user is not left on a dead button:
   * they go down the redirect flow, which is what shipped before this.
   */
  const handleGoogleCredential = async (credential?: string) => {
    if (!credential) {
      // Google closed without issuing one. Treat it as "use the other path"
      // rather than as an error, because a dismissed chooser is not a fault.
      return;
    }
    setGoogleLoading(true);
    try {
      const { error } = await supabase.auth.signInWithIdToken({
        provider: "google",
        token: credential,
      });
      if (!error) {
        onSuccess?.();
        return;
      }
      console.error("Google ID token sign-in refused:", error.message);
      await handleGoogleAuth();
    } catch (err: any) {
      console.error("Google ID token sign-in threw:", err?.message ?? err);
      await handleGoogleAuth();
    } finally {
      setGoogleLoading(false);
    }
  };

  /*
   * Offer Google's own button, and only once it is genuinely usable.
   *
   * Everything here is allowed to fail. A blocked script, a privacy
   * extension, an environment variable holding half a client id: each one
   * leaves gisReady false, and the form keeps the button that was already
   * there. There is no state in which this removes a way to sign in.
   */
  useEffect(() => {
    if (!looksLikeGoogleClientId(GOOGLE_CLIENT_ID)) return;
    let cancelled = false;

    void (async () => {
      const gis = await loadGoogleIdentity();
      const parent = googleButtonRef.current;
      if (cancelled || !gis || !parent) return;
      try {
        gis.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => {
            void handleGoogleCredential(response?.credential);
          },
          // Never sign someone in because a browser remembered them. This is
          // a sign-in page they navigated to on purpose.
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        gis.renderButton(parent, {
          type: "standard",
          theme: "filled_black",
          size: "large",
          text: "continue_with",
          shape: "pill",
          logo_alignment: "left",
          // Google requires a number in [200, 400]. offsetWidth is 0 before
          // layout, so the clamp has to survive that too.
          width: Math.min(400, Math.max(200, parent.offsetWidth || 320)),
        });
        if (!cancelled) setGisReady(true);
      } catch (err: any) {
        console.error("Google Identity Services failed to render:", err?.message ?? err);
      }
    })();

    return () => {
      cancelled = true;
    };
    // Mounted once. handleGoogleCredential is read through the closure and
    // only touches setState and the module-scope client.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetLoading(true);

    try {
      const { error } = await supabase.functions.invoke('reset-password', {
        body: { email: resetEmail }
      });

      if (error) throw error;

      toast({
        title: "Password reset email sent",
        description: "Check your email for the password reset link.",
      });

      setShowResetDialog(false);
      setResetEmail("");
    } catch (error: any) {
      console.error("Password reset error:", error);
      toast({
        title: "Error",
        description: "Failed to send password reset email. Please try again.",
        variant: "destructive",
      });
    } finally {
      setResetLoading(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      // First, try to sign in
      const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (signInError) {
        if (signInError.message.includes("Invalid login credentials")) {
          toast({
            title: "Sign in failed",
            description:
              "That email and password don't match an account. If you just signed up, please verify your email first, or use \"Forgot Password\" to reset it.",
            variant: "destructive",
          });
          return;
        }
        if (signInError.message.toLowerCase().includes("email not confirmed")) {
          setUnconfirmedEmail(email);
          toast({
            title: "Verify your email",
            description:
              "Please click the verification link we sent to your inbox before signing in.",
            variant: "destructive",
          });
          return;
        }

        throw signInError;
      }

      // After successful sign in, check if user is admin (skip subscription check for admins)
      const { data: { session } } = await supabase.auth.getSession();

      if (session) {
        // Record login in history (fire-and-forget)
        void supabase.rpc('record_user_login', {
          p_user_id: session.user.id,
          p_user_email: session.user.email ?? '',
          p_login_method: 'password',
          p_status: 'success',
        }).then(null, () => {/* non-critical */});

        // First check if user is an admin
        const { data: adminCheck } = await supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', session.user.id)
          .eq('role', 'admin')
          .single();

        // If admin, skip subscription check entirely
        if (adminCheck?.role === 'admin') {
          toast({
            title: "Welcome back, Admin!",
            description: "You have successfully signed in.",
          });
          onSuccess?.();
          return;
        }

        // For non-admin users, allow login regardless of subscription status.
        // The dashboard and feature gates handle access control.
      }

      toast({
        title: "Welcome back!",
        description: "You have successfully signed in.",
      });

      onSuccess?.();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();

    const automation = botSignals({
      honeypot: signupHoneypot,
      elapsedMs: Date.now() - signupFormOpenedAt.current,
    });
    if (automation.length > 0) {
      // Deliberately the same wording a real mistake would get: naming the
      // check teaches whoever is probing how to pass it next time.
      toast({
        title: "Couldn't create your account",
        description: botRejectionMessage(automation),
        variant: "destructive",
      });
      return;
    }

    if (!captchaToken) {
      toast({
        title: "Please complete the verification",
        description: captchaUnavailable
          ? "The human-verification box didn't load. Refresh the page and try again, or continue with Google."
          : "Tick the human-verification box below the password field, then try again.",
        variant: "destructive",
      });
      return;
    }

    setLoading(true);

    try {
      // Server-side CAPTCHA check. A good token earns a short-lived pass for
      // this email, and the database refuses an email sign-up without one
      // (guard_bot_signup, 0153), so this step can't be skipped by posting
      // straight to the auth API.
      let passed = false;
      try {
        const { data: cData, error: cErr } = await supabase.functions.invoke("verify-turnstile", {
          body: { token: captchaToken, email: email.trim().toLowerCase() },
        });
        passed = !cErr && cData?.success === true && cData?.pass === true;
      } catch (err) {
        console.warn("Turnstile verifier unreachable:", err);
      }
      if (!passed) {
        setCaptchaToken("");
        setCaptchaResetKey((k) => k + 1);
        toast({
          title: "Verification failed",
          description: "Please complete the human-verification box again.",
          variant: "destructive",
        });
        setLoading(false);
        return;
      }

      // Capture signup source from URL params or referrer
      const urlParams = new URLSearchParams(window.location.search);
      const utmSource = urlParams.get('utm_source');
      const utmMedium = urlParams.get('utm_medium');
      const utmCampaign = urlParams.get('utm_campaign');
      const ref = urlParams.get('ref');
      const referrer = document.referrer;

      let signupSource = 'Direct';
      if (utmSource) {
        signupSource = utmSource + (utmMedium ? ` / ${utmMedium}` : '') + (utmCampaign ? ` (${utmCampaign})` : '');
      } else if (ref) {
        signupSource = `Ref: ${ref}`;
      } else if (referrer) {
        try {
          const refHost = new URL(referrer).hostname.replace('www.', '');
          if (!refHost.includes(window.location.hostname.replace('www.', ''))) {
            signupSource = refHost;
          }
        } catch { /* ignore invalid referrer */ }
      }

      // Validate the email is real (syntax, disposable check, MX lookup) before
      // creating the account. We fail-OPEN on validator unreachable / network
      // hiccup: blocking real users out of signup because a side service is
      // down is a worse outcome than letting one suspicious signup through —
      // the trial / credit limits already cap abuse.
      try {
        const { data: vData, error: vErr } = await supabase.functions.invoke('validate-email', {
          body: { email },
        });
        if (!vErr && vData && vData.valid === false) {
          toast({
            title: "Please use a valid email",
            description: vData?.reason || "That email address can't be used to sign up. Please use a real business address.",
            variant: "destructive",
          });
          setLoading(false);
          return;
        }
        if (vErr) {
          console.warn('Email validator returned an error; allowing signup to proceed:', vErr);
        }
      } catch (err) {
        console.warn('Email validation unreachable; allowing signup to proceed:', err);
      }

      // Create the account — the DB trigger (handle_new_user_subscription)
      // will automatically provision a free-tier subscription.
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          // Confirmation link must land on /auth, where Supabase links are
          // claimed and the user is signed straight in.
          emailRedirectTo: `${window.location.origin}/auth`,
          // handle_new_user copies full_name, company_name and job_title to profiles (0129).
          data: {
            signup_source: signupSource,
            full_name: fullName.trim(),
            company_name: companyName.trim(),
            ...(jobTitle.trim() ? { job_title: jobTitle.trim() } : {}),
          },
        },
      });

      if (error) {
        // The database rejects disposable / automated addresses during signup.
        // Supabase surfaces that as a generic "Database error saving new user".
        if (/database error/i.test(error.message)) {
          throw new Error(
            "We couldn't create an account with that email address. Complete the human check again, use a permanent work address, or if several people from your company just signed up, try again in an hour.",
          );
        }
        throw error;
      }

      if (data.user) {
        // Track signup conversion in Google Analytics
        if (typeof window !== 'undefined' && (window as any).gtag) {
          (window as any).gtag('event', 'sign_up', {
            method: 'email',
            user_id: data.user.id,
          });
        }

        // Welcome email + founder note are sent server-side by the
        // notify-new-signup edge function (triggered by the DB on new user).
        // Client-side invocation was removed because it required a session
        // that doesn't exist yet during signup (email confirmation pending).

        toast({
          title: "Account created!",
          description: "Please check your email to verify your account.",
        });
        setMode("signin");
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md animate-fade-in">
      <div className="bg-card/80 backdrop-blur-xl border border-border/50 rounded-2xl p-5 shadow-2xl shadow-primary/5 sm:p-8">
        {/* Logo with staggered animation */}
        <div className="text-center mb-8">
          <div 
            className="flex items-center justify-center gap-2 mb-4 animate-scale-in"
            style={{ animationDelay: '0.1s', animationFillMode: 'both' }}
          >
            <img 
              src={outReignLogo} 
              alt="OutReign product logo"

              className="w-10 h-10 transition-transform duration-300 hover:scale-110"
            />
            <span className="text-2xl font-semibold">
              <span className="text-foreground">Out</span><span className="text-primary">Reign</span>
            </span>
          </div>
          <h2
            className="text-2xl font-bold mb-2 animate-fade-in"
            style={{ animationDelay: '0.2s', animationFillMode: 'both' }}
          >
            {mode === "signin" ? "Welcome back" : "Get started with OutReign"}
          </h2>
          <p 
            className="text-muted-foreground animate-fade-in"
            style={{ animationDelay: '0.3s', animationFillMode: 'both' }}
          >
            {mode === "signin" 
              ? "Sign in to your account — no subscription required"
              : "Free plan: 100 lead searches a month, no card needed."
            }
          </p>
        </div>

        <div className="mb-5 space-y-3">
          {/*
            Google's button when Identity Services loaded, ours when it did
            not. Both sign the same person in; only the first keeps the
            account chooser reading "to continue to outreign.io".
          */}
          <div
            ref={googleButtonRef}
            className={`flex justify-center ${gisReady ? "" : "hidden"} ${
              googleLoading ? "pointer-events-none opacity-60" : ""
            }`}
          />
          {gisReady && googleLoading ? (
            <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              Signing you in…
            </p>
          ) : null}
          {gisReady ? null : (
          <Button
            type="button"
            variant="outline"
            className="w-full bg-card hover:bg-muted border-border/60"
            onClick={handleGoogleAuth}
            disabled={googleLoading}
          >
            {googleLoading ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <svg className="mr-2 h-4 w-4" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.4 29.3 35.5 24 35.5c-6.4 0-11.5-5.1-11.5-11.5S17.6 12.5 24 12.5c2.9 0 5.6 1.1 7.7 2.9l5.7-5.7C33.6 6.3 29 4.5 24 4.5 13.2 4.5 4.5 13.2 4.5 24S13.2 43.5 24 43.5 43.5 34.8 43.5 24c0-1.2-.1-2.4-.3-3.5z"/>
                <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 16.1 19 13 24 13c2.9 0 5.6 1.1 7.7 2.9l5.7-5.7C33.6 6.8 29 5 24 5 16.3 5 9.7 9 6.3 14.7z"/>
                <path fill="#4CAF50" d="M24 43c5 0 9.5-1.9 12.9-5l-6-5.1C29 34.4 26.6 35.5 24 35.5c-5.3 0-9.7-3.1-11.3-7.5l-6.5 5C9.6 38.9 16.2 43 24 43z"/>
                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4-4 5.4l6 5.1C40.9 35.5 43.5 30.2 43.5 24c0-1.2-.1-2.4-.3-3.5z"/>
              </svg>
            )}
            Continue with Google
          </Button>
          )}
          <div className="relative">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-border/50" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-card px-2 text-muted-foreground">or continue with email</span>
            </div>
          </div>
        </div>


        <Tabs 
          value={mode} 
          onValueChange={(v) => setMode(v as "signin" | "signup")} 
          className="w-full animate-fade-in"
          style={{ animationDelay: '0.4s', animationFillMode: 'both' }}
        >
          <TabsList className="grid w-full grid-cols-2 mb-6 overflow-hidden bg-muted/50">
            <TabsTrigger value="signin" className="transition-all duration-200">Sign In</TabsTrigger>
            <TabsTrigger value="signup" className="transition-all duration-200">Sign Up</TabsTrigger>
          </TabsList>

          <TabsContent value="signin">
            <div className="space-y-4">
              <form onSubmit={handleSignIn} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="signin-email">Email</Label>
                  <Input
                    id="signin-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="you@company.com"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="signin-password">Password</Label>
                  <Input
                    id="signin-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    placeholder="••••••••"
                    minLength={8}
                  />
                  <p className="text-xs text-muted-foreground">Minimum 8 characters</p>
                </div>

                <Button
                  type="submit"
                  variant="hero"
                  className="w-full"
                  disabled={loading}
                >
                  {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Sign In
                </Button>
              </form>

              {unconfirmedEmail && (
                <div className="rounded-lg border border-border/60 bg-muted/40 p-3 text-sm">
                  <p className="text-muted-foreground">
                    Your email isn't verified yet. Check your inbox for the link we sent to{" "}
                    <span className="text-foreground">{unconfirmedEmail}</span>.
                  </p>
                  <button
                    type="button"
                    onClick={handleResendConfirmation}
                    disabled={resendLoading}
                    className="mt-2 text-primary hover:underline disabled:opacity-60"
                  >
                    {resendLoading ? "Sending…" : "Send the verification email again"}
                  </button>
                </div>
              )}


              <div className="text-center">
                <Dialog open={showResetDialog} onOpenChange={setShowResetDialog}>
                  <DialogTrigger asChild>
                    <button type="button" className="text-sm text-primary hover:underline">
                      Forgot Password?
                    </button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Reset Password</DialogTitle>
                      <DialogDescription>
                        Enter your email address and we'll send you a link to reset your password.
                      </DialogDescription>
                    </DialogHeader>
                    <form
                      onSubmit={(e) => {
                        e.stopPropagation();
                        handleResetPassword(e);
                      }}
                      className="space-y-4"
                    >
                      <div className="space-y-2">
                        <Label htmlFor="reset-email">Email</Label>
                        <Input
                          id="reset-email"
                          type="email"
                          value={resetEmail}
                          onChange={(e) => setResetEmail(e.target.value)}
                          required
                          placeholder="you@company.com"
                        />
                      </div>
                      <Button type="submit" className="w-full" disabled={resetLoading}>
                        {resetLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Send Reset Link
                      </Button>
                    </form>
                  </DialogContent>
                </Dialog>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="signup">
            <form onSubmit={handleSignUp} className="space-y-4">
              {/* Not a real field. Hidden from people and from screen readers;
                  anything in it came from a script filling every input. */}
              <div aria-hidden="true" className="absolute h-0 w-0 overflow-hidden opacity-0">
                <label htmlFor={`signup-${HONEYPOT_FIELD}`}>Fax</label>
                <input
                  id={`signup-${HONEYPOT_FIELD}`}
                  name={HONEYPOT_FIELD}
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={signupHoneypot}
                  onChange={(e) => setSignupHoneypot(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="signup-name">Full name</Label>
                <Input
                  id="signup-name"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  maxLength={120}
                  placeholder="Jane Smith"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="signup-email">Work email</Label>
                <Input
                  id="signup-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="you@company.com"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="signup-company">Company name</Label>
                <Input
                  id="signup-company"
                  type="text"
                  autoComplete="organization"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  required
                  maxLength={160}
                  placeholder="Acme Inc."
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="signup-title">
                  Job title <span className="text-muted-foreground font-normal">(optional)</span>
                </Label>
                <Input
                  id="signup-title"
                  type="text"
                  autoComplete="organization-title"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  maxLength={120}
                  placeholder="Founder, Head of Sales"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="signup-password">Password</Label>
                <Input
                  id="signup-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="Create a secure password (8+ chars)"
                  minLength={8}
                />
                <p className="text-xs text-muted-foreground">Minimum 8 characters required</p>
              </div>

              <TurnstileWidget
                onVerify={(t) => {
                  setCaptchaUnavailable(false);
                  setCaptchaToken(t);
                }}
                onExpire={() => setCaptchaToken("")}
                onUnavailable={() => setCaptchaUnavailable(true)}
                resetKey={captchaResetKey}
              />


              <Button
                type="submit"
                variant="hero"
                className="w-full"
                disabled={loading}
              >
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create Account
              </Button>

              <p className="text-xs text-muted-foreground text-center leading-relaxed">
                Free forever — no credit card required. Includes {PLAN_SEARCH_LIMITS.free.monthlySearchCredits} free lead searches to try the platform.
              </p>

            </form>
          </TabsContent>
        </Tabs>

        <div 
          className="mt-6 text-center animate-fade-in"
          style={{ animationDelay: '0.5s', animationFillMode: 'both' }}
        >
          <p className="text-sm text-muted-foreground">
            Curious about paid plans?{" "}
            <a href="/pricing" className="text-primary hover:underline transition-colors duration-200">
              View pricing
            </a>
          </p>
        </div>
      </div>
    </div>
  );
};
