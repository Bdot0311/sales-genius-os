import { describe, expect, it } from "vitest";
import {
  enrichmentEmployer,
  isPlatformCompany,
  isPlatformDomain,
  keepProviderEmail,
  sameCompany,
} from "../../supabase/functions/_shared/email-rules.ts";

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

describe("platform rules apply only to creator leads", () => {
  it("keeps the company, domain and address of a Google employee", () => {
    const lead = {
      company_name: "Google",
      company_website: "https://google.com",
      job_title: "Account Executive",
    };
    const got = enrichmentEmployer(lead);
    expect(got.creator).toBe(false);
    expect(got.companyName).toBe("Google");
    expect(got.companyDomain).toBe("google.com");
    expect(keepProviderEmail(lead, "jane@google.com")).toBe(true);
  });

  it("keeps employees of the other platform companies", () => {
    const leads: Array<[string, string, string]> = [
      ["Meta", "https://www.meta.com", "a@meta.com"],
      ["LinkedIn", "https://www.linkedin.com", "bob@linkedin.com"],
      ["Apple", "https://www.apple.com", "ada@apple.com"],
      ["Spotify", "https://spotify.com", "c@spotify.com"],
      ["TikTok", "https://www.tiktok.com", "d@tiktok.com"],
      ["X", "https://x.com", "e@x.com"],
      ["Twitter", "https://twitter.com", "f@twitter.com"],
      ["Facebook", "https://facebook.com", "g@fb.com"],
      ["Medium", "https://medium.com", "h@medium.com"],
      ["Udemy", "https://udemy.com", "i@udemy.com"],
      ["Twitch", "https://twitch.tv", "j@twitch.tv"],
      ["Instagram", "https://instagram.com", "k@instagram.com"],
    ];
    for (const [company, website, email] of leads) {
      const lead = { company_name: company, company_website: website, job_title: "Engineer" };
      const got = enrichmentEmployer(lead);
      expect(got.creator, company).toBe(false);
      expect(got.companyName, company).toBe(company);
      expect(got.companyDomain, company).toBe(
        website.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/.*$/, ""),
      );
      expect(keepProviderEmail(lead, email), email).toBe(true);
    }
  });

  it("does not treat a LinkedIn profile or a corporate path as a creator", () => {
    const profile = {
      company_name: "LinkedIn",
      company_website: "https://www.linkedin.com/in/jane",
      job_title: "Account Executive",
    };
    expect(enrichmentEmployer(profile).companyName).toBe("LinkedIn");
    expect(enrichmentEmployer(profile).companyDomain).toBe("linkedin.com");
    expect(keepProviderEmail(profile, "jane@linkedin.com")).toBe(true);

    const creative = {
      company_name: "Google",
      company_website: "https://google.com/about",
      job_title: "Creative Director",
    };
    expect(enrichmentEmployer(creative).companyName).toBe("Google");
    expect(keepProviderEmail(creative, "jane@google.com")).toBe(true);

    const partnerships = {
      company_name: "Google",
      company_website: "https://google.com",
      job_title: "Creator Partnerships Manager",
    };
    expect(enrichmentEmployer(partnerships).creator).toBe(false);
    expect(keepProviderEmail(partnerships, "jane@google.com")).toBe(true);
  });

  it("drops a platform company, channel link and platform address for a creator", () => {
    const byCompany = { company_name: "YouTube", company_website: "https://google.com" };
    expect(enrichmentEmployer(byCompany).companyName).toBeNull();
    expect(enrichmentEmployer(byCompany).companyDomain).toBe("");
    expect(keepProviderEmail(byCompany, "talisha@google.com")).toBe(false);

    const kajabi = { company_name: "Kajabi", company_website: "https://kajabi.com" };
    expect(enrichmentEmployer(kajabi).companyName).toBeNull();
    expect(enrichmentEmployer(kajabi).companyDomain).toBe("");
    expect(keepProviderEmail(kajabi, "someone@kajabi.com")).toBe(false);

    const bySite = { company_name: "YouTube", company_website: "https://www.youtube.com/@coach" };
    expect(enrichmentEmployer(bySite).companyName).toBeNull();
    expect(enrichmentEmployer(bySite).companyDomain).toBe("");
    expect(keepProviderEmail(bySite, "talisha@google.com")).toBe(false);

    const bySource = {
      source: "youtube",
      company_name: "Google",
      company_website: "https://google.com",
      job_title: "Account Executive",
    };
    expect(enrichmentEmployer(bySource).companyName).toBeNull();
    expect(enrichmentEmployer(bySource).companyDomain).toBe("");
    expect(keepProviderEmail(bySource, "jane@google.com")).toBe(false);
  });

  it("treats a profile or channel URL as a creator and keeps a real company name", () => {
    for (const website of [
      "https://youtube.com/@coach",
      "https://www.youtube.com/channel/UC123",
      "https://instagram.com/coach",
      "https://www.tiktok.com/@coach",
      "https://linktr.ee/coach",
      "https://medium.com/@coach",
    ]) {
      const lead = { company_name: "Acme Coaching", company_website: website };
      const got = enrichmentEmployer(lead);
      expect(got.creator, website).toBe(true);
      expect(got.companyName, website).toBe("Acme Coaching");
      expect(got.companyDomain, website).toBe("");
      expect(keepProviderEmail(lead, "talisha@google.com"), website).toBe(false);
      expect(keepProviderEmail(lead, "jane@acmecoaching.com"), website).toBe(true);
    }
  });

  it("keeps a saved channel's own name and address, and drops a stranger's", () => {
    const saved = {
      source: "YouTube",
      company_name: "Sales Daily",
      company_website: "https://www.youtube.com/@salesdaily",
    };
    expect(enrichmentEmployer(saved).companyName).toBe("Sales Daily");
    expect(enrichmentEmployer(saved).companyDomain).toBe("");
    expect(keepProviderEmail(saved, "team@salesdaily.co")).toBe(true);
    expect(keepProviderEmail(saved, "talisha@google.com")).toBe(false);
  });

  it("still treats creator-only company words as no employer", () => {
    for (const company_name of [
      "Self-employed",
      "Freelance",
      "Freelancer",
      "Independent",
      "Content creator",
      "YouTuber",
      "YouTube channel",
      "Podcast",
      "Apple Podcasts",
    ]) {
      const lead = { company_name, company_website: "https://acme.example", job_title: "Consultant" };
      expect(enrichmentEmployer(lead).companyName, company_name).toBeNull();
      expect(enrichmentEmployer(lead).companyDomain, company_name).toBe("acme.example");
      expect(keepProviderEmail(lead, "a@acme.example"), company_name).toBe(true);
    }
  });

  it("drops a platform employer when the job title is the creator role", () => {
    const lead = {
      company_name: "Google",
      company_website: "https://google.com",
      job_title: "Senior Content Creator",
    };
    expect(enrichmentEmployer(lead).companyName).toBeNull();
    expect(enrichmentEmployer(lead).companyDomain).toBe("");
    expect(keepProviderEmail(lead, "jane@google.com")).toBe(false);
  });
});
