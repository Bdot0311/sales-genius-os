import { describe, expect, it } from "vitest";
import { isPlatformCompany, isPlatformDomain, sameCompany } from "../../supabase/functions/_shared/email-rules.ts";

// A creator lead whose company reads "YouTube" came back as a Google employee,
// and a coach matched by name alone came back as a museum employee. Neither
// lookup should keep what it found.
describe("creator leads in enrichment", () => {
  it("treats publishing platforms as no company", () => {
    for (const v of ["YouTube", "youtube channel", "Instagram", "TikTok", "Self-employed", "Kajabi", "Google"]) {
      expect(isPlatformCompany(v), v).toBe(true);
    }
    for (const v of ["Acme Coaching", "YouTube Growth Lab", "Meta Analytics Partners", ""]) {
      expect(isPlatformCompany(v), v).toBe(false);
    }
  });

  it("knows platform domains and addresses", () => {
    expect(isPlatformDomain("https://www.youtube.com/@coachjane")).toBe(true);
    expect(isPlatformDomain("talisha@google.com")).toBe(true);
    expect(isPlatformDomain("jane@coachjane.com")).toBe(false);
    expect(isPlatformDomain("jane@gmail.com")).toBe(false);
  });

  it("rejects a same-name match at another company", () => {
    expect(sameCompany("Rozo Coaching", "The Metropolitan Museum of Art", "janie.rozo@metmuseum.org")).toBe(false);
  });

  it("keeps a match at the company asked about", () => {
    expect(sameCompany("Acme Inc", "ACME Corporation", "bob@acme.com")).toBe(true);
    expect(sameCompany("Acme", "", "bob@acme.io")).toBe(true);
    expect(sameCompany("International Business Machines", "International Business Machines Corp", "x@ibm.com")).toBe(true);
    expect(sameCompany("Acme", undefined, undefined)).toBe(true);
    expect(sameCompany("Acme", undefined, "bob@gmail.com")).toBe(true);
  });
});
