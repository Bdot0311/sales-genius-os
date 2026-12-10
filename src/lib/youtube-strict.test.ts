import { describe, expect, it } from "vitest";
import {
  atMost,
  inCountries,
  relevanceLanguageFor,
  offerEvidence,
  isoDurationSeconds,
  formatSplit,
  uploadsPlaylistId,
  videoIdsFromPlaylist,
  type Creator,
} from "../../supabase/functions/_shared/youtube-creators";

const base: Creator = {
  channel_id: "UCabcdefghijklmnopqrstuv", title: "T", handle: null, url: "u", description: "",
  thumbnail: null, country: "US", subscribers: 50_000, videos: 100, views: 1, emails: [], links: [],
};
const ch = (o: Partial<Creator>): Creator => ({ ...base, ...o });

describe("strict YouTube fit checks", () => {
  it("drops channels over the ceiling or hiding their count", () => {
    const out = atMost([ch({ subscribers: 150_000 }), ch({ subscribers: 235_000 }), ch({ subscribers: null })], 200_000);
    expect(out.map((c) => c.subscribers)).toEqual([150_000]);
  });

  it("keeps only the countries asked for, reads UK as GB and drops unset", () => {
    const out = inCountries([ch({ country: "IN" }), ch({ country: "GB" }), ch({ country: null }), ch({ country: "ca" })], ["US", "CA", "UK"]);
    expect(out.map((c) => c.country)).toEqual(["GB", "ca"]);
  });

  it("asks YouTube for English results only for English-speaking countries", () => {
    expect(relevanceLanguageFor(["US", "CA", "UK"])).toBe("en");
    expect(relevanceLanguageFor(["US", "IN"])).toBeNull();
    expect(relevanceLanguageFor([])).toBeNull();
  });

  it("counts a link to a course or booking site as an offer", () => {
    expect(offerEvidence(ch({ links: ["https://jane.mykajabi.com/offer"] })).sells).toBe(true);
    expect(offerEvidence(ch({ links: ["https://calendly.com/jane/intro"] })).sells).toBe(true);
  });

  it("needs offer words and the creator's own site together", () => {
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://janedoe.com"] })).sells).toBe(true);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://instagram.com/jane"] })).sells).toBe(false);
    expect(offerEvidence(ch({ description: "Business coach vlogs", links: ["https://janedoe.com"] })).sells).toBe(false);
  });

  it("reads ISO durations", () => {
    expect(isoDurationSeconds("PT1H2M3S")).toBe(3723);
    expect(isoDurationSeconds("PT45S")).toBe(45);
    expect(isoDurationSeconds("bad")).toBeNull();
  });

  const v = (duration: string, views: number) => ({ contentDetails: { duration }, statistics: { viewCount: String(views) } });

  it("calls long-form strong when it beats Shorts by at least twice", () => {
    const items = [...Array(6)].map(() => v("PT12M", 10_000)).concat([...Array(4)].map(() => v("PT40S", 2_000)));
    expect(formatSplit({ items }).long_form_strong).toBe(true);
  });

  it("is not strong when Shorts do as well, or there are too few long videos", () => {
    const even = [...Array(6)].map(() => v("PT12M", 3_000)).concat([...Array(4)].map(() => v("PT40S", 2_000)));
    expect(formatSplit({ items: even }).long_form_strong).toBe(false);
    const few = [...Array(3)].map(() => v("PT12M", 30_000));
    expect(formatSplit({ items: few }).long_form_strong).toBe(false);
  });

  it("finds the uploads playlist and its video ids", () => {
    expect(uploadsPlaylistId("UCabcdefghijklmnopqrstuv")).toBe("UUabcdefghijklmnopqrstuv");
    expect(uploadsPlaylistId("bad")).toBeNull();
    expect(videoIdsFromPlaylist({ items: [{ contentDetails: { videoId: "a" } }, { contentDetails: { videoId: "a" } }, { snippet: { resourceId: { videoId: "b" } } }] })).toEqual(["a", "b"]);
  });
});
