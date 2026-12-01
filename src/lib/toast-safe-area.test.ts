import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Toasts rendered under the status bar on a phone.
 *
 * The radix viewport is `fixed top-0` with a flat 1rem of padding, so on any
 * device with a notch or a dynamic island the first toast sat beneath the
 * status bar and its title was cut off the top of the screen. Sonner's stack
 * had the same problem at the bottom, against the home indicator.
 *
 * The rest of the app already allows for this, and index.html sets
 * viewport-fit=cover, which is what makes env(safe-area-inset-*) non-zero.
 * These two were simply missed.
 */
const TOAST = readFileSync("src/components/ui/toast.tsx", "utf8");
const SONNER = readFileSync("src/components/ui/sonner.tsx", "utf8");
const INDEX_HTML = readFileSync("index.html", "utf8");

describe("toasts stay on screen", () => {
  it("keeps viewport-fit=cover, without which every inset below is zero", () => {
    expect(INDEX_HTML).toMatch(/name="viewport"[^>]*viewport-fit=cover/);
  });

  it("pads the radix viewport out of the status bar on mobile", () => {
    // Top on mobile, where the stack is top-anchored.
    expect(TOAST).toContain("pt-[calc(1rem+env(safe-area-inset-top,0px))]");
  });

  it("pads it out of the home indicator once it moves to the corner", () => {
    // From sm up the viewport is bottom-right, so the bottom is what clips.
    expect(TOAST).toContain("sm:pb-[calc(1rem+env(safe-area-inset-bottom,0px))]");
    // ...and the top padding is back to a plain 1rem there, since the stack
    // is no longer against the status bar.
    expect(TOAST).toContain("sm:pt-4");
  });

  it("allows for the notch in landscape too", () => {
    expect(TOAST).toContain("pl-[calc(1rem+env(safe-area-inset-left,0px))]");
    expect(TOAST).toContain("pr-[calc(1rem+env(safe-area-inset-right,0px))]");
  });

  it("gives sonner the same offsets, on mobile as well as desktop", () => {
    // Sonner's own offsets are flat pixel values. mobileOffset is a separate
    // prop: setting only `offset` leaves the phone case unchanged, which is
    // the case that was broken.
    expect(SONNER).toContain("mobileOffset");
    for (const side of ["top", "bottom", "left", "right"]) {
      expect(SONNER, side).toContain(`env(safe-area-inset-${side}, 0px)`);
    }
    expect(SONNER.match(/env\(safe-area-inset-/g) ?? []).toHaveLength(8);
  });

  it("always carries a fallback, so a browser without env() still gets padding", () => {
    const envUses = [...TOAST.matchAll(/env\(safe-area-inset-[a-z]+([^)]*)\)/g)].map((m) => m[1]);
    expect(envUses.length).toBeGreaterThan(0);
    for (const args of envUses) expect(args, "missing ,0px fallback").toContain("0px");
  });
});
