import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { needsAnswer, onConsentChange, readChoice, saveChoices, type Choice, type Purpose } from "@/lib/consent";
import { vendorsFor } from "@/lib/consent-vendors";
import {
  acceptVisitorCookies,
  declineVisitorCookies,
  isAppRoute,
  readCookieChoice,
  visitorSdkFrom,
  type VisitorSdk,
} from "@/lib/cookie-consent";

const PURPOSES: Purpose[] = ["analytics", "advertising"];

function gpcOn(): boolean {
  return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

/** Keeps the first-party visitor collector (v.js) in step with the analytics answer. */
function syncVisitorCollector(choice: Choice) {
  const sdk: VisitorSdk | null = visitorSdkFrom(window as Window & { OutReign?: VisitorSdk });
  if (choice === "granted") acceptVisitorCookies({ storage: window.localStorage, sdk });
  else declineVisitorCookies({ storage: window.localStorage, sdk });
}

/** One-time carry-over of the earlier single Accept/Decline answer to analytics. */
function migrateLegacyAnswer() {
  try {
    if (readChoice("analytics") !== null) return;
    const old = readCookieChoice(window.localStorage);
    if (old) saveChoices({ analytics: old === "accept" ? "granted" : "denied" });
  } catch { /* storage may be locked */ }
}

export function CookieConsentBanner() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draft, setDraft] = useState<Record<Purpose, boolean>>({ analytics: false, advertising: false });
  const panelRef = useRef<HTMLElement>(null);
  const gpc = typeof navigator !== "undefined" && gpcOn();

  useEffect(() => {
    migrateLegacyAnswer();
    if (gpcOn()) syncVisitorCollector("denied");
  }, []);

  const check = useCallback(() => {
    if (isAppRoute(pathname)) return setOpen(false);
    void needsAnswer(PURPOSES).then(setOpen).catch(() => setOpen(false));
  }, [pathname]);

  useEffect(() => {
    check();
    return onConsentChange(check);
  }, [check]);

  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const openSettings = () => {
      setDraft({ analytics: readChoice("analytics") === "granted", advertising: readChoice("advertising") === "granted" });
      setSettingsOpen(true);
    };
    window.addEventListener("open-cookie-settings", openSettings);
    return () => window.removeEventListener("open-cookie-settings", openSettings);
  }, []);

  const save = (choices: Record<Purpose, Choice>) => {
    saveChoices(choices);
    syncVisitorCollector(gpcOn() ? "denied" : choices.analytics);
    setOpen(false);
    setSettingsOpen(false);
  };
  const all = (choice: Choice) => save({ analytics: choice, advertising: choice });

  const openSettingsFromBanner = () => window.dispatchEvent(new Event("open-cookie-settings"));

  return (
    <>
      {open && !settingsOpen ? (
        <div
          className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pt-4 sm:px-6"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        >
          <section
            ref={panelRef}
            tabIndex={-1}
            aria-label="Cookie choices"
            className="consent-sheet pointer-events-auto mx-auto w-full max-w-3xl overflow-hidden rounded-2xl focus:outline-none"
          >
            <div className="consent-accent h-px w-full" aria-hidden="true" />
            <div className="flex flex-col gap-4 p-4 sm:p-5">
              <div className="space-y-1.5">
                <h2 className="consent-strong text-base font-semibold tracking-tight">Your privacy choices</h2>
                <p className="consent-muted text-sm leading-relaxed">
                  We count visits without cookies. If you accept, we also use cookies to measure clicks and other
                  actions and to understand which companies visit our site.{" "}
                  <Link
                    to="/privacy"
                    className="consent-strong font-medium underline underline-offset-4 transition-colors hover:text-primary"
                  >
                    Privacy policy
                  </Link>
                </p>
              </div>
              {/*
                * Reject is as easy to reach as Accept, and neither is hidden
                * behind the settings link. A consent choice that takes more
                * clicks to refuse than to give is not a free choice.
                */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="consent-muted min-h-10 justify-start px-0 hover:bg-transparent hover:text-primary sm:mr-auto sm:px-3"
                  onClick={openSettingsFromBanner}
                >
                  Cookie settings
                </Button>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                  <Button type="button" variant="outline" size="sm" className="min-h-10 px-5" onClick={() => all("denied")}>
                    Reject all
                  </Button>
                  <Button type="button" size="sm" className="cta-pill-glow min-h-10 px-5" onClick={() => all("granted")}>
                    Accept all
                  </Button>
                </div>
              </div>
            </div>
          </section>
        </div>
      ) : null}

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="consent-sheet max-w-lg overflow-hidden border-0 p-0">
          <div className="consent-accent h-px w-full" aria-hidden="true" />
          <div className="space-y-4 p-6">
          <DialogHeader className="space-y-1.5 text-left">
            <DialogTitle className="consent-strong tracking-tight">Cookie settings</DialogTitle>
            <DialogDescription className="consent-muted">
              Choose what we may use. You can change this anytime from "Cookie settings" in the footer.
            </DialogDescription>
          </DialogHeader>
          {gpc ? (
            <p className="consent-row consent-muted rounded-lg border bg-primary/5 p-3 text-sm">
              Your browser's privacy signal (Global Privacy Control) is on, so analytics and advertising stay off.
            </p>
          ) : null}
          <div className="consent-row overflow-hidden rounded-xl border">
            <div className="consent-row flex items-start justify-between gap-4 p-4">
              <div className="space-y-0.5">
                <p className="consent-strong text-sm font-medium">Necessary</p>
                <p className="consent-muted text-sm">Keeps the site working, signed in and secure. Always on.</p>
              </div>
              <span className="consent-muted shrink-0 rounded-full border border-current/20 px-2 py-0.5 text-[0.6875rem] font-medium">
                Always on
              </span>
            </div>
            {/*
              * The companies are listed from the registry, not written out
              * here. The sentence that used to live in this file had already
              * drifted from what the site loads, and a wrong list of who
              * receives personal data is worse than no list.
              */}
            {([
              ["analytics", "Analytics", "Measures visits, clicks and how the site performs."],
              ["advertising", "Advertising and visitor insights", "Ad measurement, and identifying which companies visit."],
            ] as const).map(([key, label, desc]) => {
              const vendors = vendorsFor(key);
              return (
                <div key={key} className="consent-row p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-0.5">
                      <label htmlFor={`consent-${key}`} className="consent-strong text-sm font-medium">{label}</label>
                      <p className="consent-muted text-sm">{desc}</p>
                    </div>
                    <Switch
                      id={`consent-${key}`}
                      checked={!gpc && draft[key]}
                      disabled={gpc}
                      onCheckedChange={(v) => setDraft((d) => ({ ...d, [key]: v }))}
                    />
                  </div>
                  <details className="group mt-3">
                    <summary className="consent-muted cursor-pointer list-none text-xs underline underline-offset-4 hover:text-primary">
                      {vendors.length} {vendors.length === 1 ? "company" : "companies"} receive this
                    </summary>
                    <ul className="mt-2 space-y-2">
                      {vendors.map((vendor) => (
                        <li key={vendor.id} className="text-xs">
                          <a
                            href={vendor.policy}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="consent-strong font-medium underline underline-offset-4 hover:text-primary"
                          >
                            {vendor.name}
                          </a>
                          <span className="consent-muted"> · {vendor.what}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
              );
            })}
          </div>
          {/*
            * Reject all and Accept all belong here too, not only on the
            * banner. Reaching the settings from the footer link and then
            * finding Save as the only action makes withdrawing consent the
            * longest path on the page, which is the thing consent rules are
            * most specific about.
            */}
          <DialogFooter className="flex-col gap-2 sm:flex-row sm:items-center">
            <div className="grid grid-cols-2 gap-2 sm:mr-auto sm:flex">
              <Button type="button" variant="ghost" size="sm" className="consent-muted min-h-10 hover:text-primary" onClick={() => all("denied")}>
                Reject all
              </Button>
              <Button type="button" variant="ghost" size="sm" className="consent-muted min-h-10 hover:text-primary" onClick={() => all("granted")}>
                Accept all
              </Button>
            </div>
            <Button
              type="button"
              className="cta-pill-glow min-h-10 w-full px-6 sm:w-auto"
              onClick={() => save({
                analytics: draft.analytics ? "granted" : "denied",
                advertising: draft.advertising ? "granted" : "denied",
              })}
            >
              Save choices
            </Button>
          </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
