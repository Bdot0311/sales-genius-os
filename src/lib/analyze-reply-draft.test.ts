import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { saveReplyDraft, type ReplyDraftStore } from "../../supabase/functions/_shared/reply-draft-save.ts";

/*
 * email_drafts_user_lead_key is a partial unique index (WHERE lead_id IS NOT
 * NULL). An upsert with onConflict "user_id,lead_id" cannot match it, so every
 * answer analyze-reply drafted was dropped with a logged error. Not one reply
 * draft had ever been stored when this was found on Dec 8.
 */
describe("analyze-reply stores its drafted answer", () => {
  const src = readFileSync("supabase/functions/analyze-reply/index.ts", "utf8");

  it("does not upsert into email_drafts on the partial index", () => {
    expect(src).not.toMatch(/onConflict:\s*['"]user_id,lead_id['"]/);
  });

  it("updates the lead's existing draft or inserts a new one", () => {
    expect(src).toContain("saveReplyDraft");
    expect(src).toMatch(/\.insert\(\{ \.\.\.draftRow, user_id: user\.id, lead_id: ownedLeadId \}\)/);
  });

  it("scopes every draft query to the user, including the conflict retry", () => {
    const start = src.indexOf("findLeadDraft: async () => {");
    const end = src.indexOf("if (draftError)", start);
    const block = src.slice(start, end);
    const queries = block.split(".from('email_drafts')").slice(1);
    expect(queries).toHaveLength(3);
    for (const query of queries) expect(query).toContain("user.id");
    expect(block).toContain(".eq('user_id', user.id)");
    expect(block).toContain(".eq('lead_id', ownedLeadId)");
    expect(block).toContain("lead_id: ownedLeadId");
    // One user.id per query. The 23505 retry calls these same closures.
    expect(block.match(/user\.id/g)?.length).toBe(3);
  });
});

describe("a reply draft lost to a concurrent insert", () => {
  const conflict = { code: "23505", message: 'duplicate key value violates unique constraint "email_drafts_user_lead_key"' };

  it("updates the row the other call stored when the insert hits 23505", async () => {
    let visible: { id: string } | null = null;
    const calls: string[] = [];
    const result = await saveReplyDraft({
      findLeadDraft: async () => {
        calls.push("find");
        return { data: visible, error: null };
      },
      updateLeadDraft: async (id) => {
        calls.push(`update:${id}`);
        return { data: { id }, error: null };
      },
      insertLeadDraft: async () => {
        calls.push("insert");
        visible = { id: "theirs" };
        return { data: null, error: conflict };
      },
    });
    expect(result.error).toBeNull();
    expect(result.data).toEqual({ id: "theirs" });
    expect(calls).toEqual(["find", "insert", "find", "update:theirs"]);
  });

  it("updates an existing draft and does not insert", async () => {
    const calls: string[] = [];
    const result = await saveReplyDraft(recording({ id: "existing" }, calls));
    expect(result.data).toEqual({ id: "existing" });
    expect(calls).toEqual(["find", "update:existing"]);
  });

  it("inserts when the lead has no draft", async () => {
    const calls: string[] = [];
    const result = await saveReplyDraft(recording(null, calls, { id: "created" }));
    expect(result.data).toEqual({ id: "created" });
    expect(calls).toEqual(["find", "insert"]);
  });

  it("does not retry an insert error that is not a unique violation", async () => {
    const calls: string[] = [];
    const result = await saveReplyDraft({
      findLeadDraft: async () => {
        calls.push("find");
        return { data: null, error: null };
      },
      updateLeadDraft: async (id) => {
        calls.push(`update:${id}`);
        return { data: { id }, error: null };
      },
      insertLeadDraft: async () => {
        calls.push("insert");
        return { data: null, error: { code: "42501", message: "permission denied" } };
      },
    });
    expect(calls).toEqual(["find", "insert"]);
    expect(result.error?.code).toBe("42501");
    expect(result.data).toBeNull();
  });

  it("does not insert when the first read fails", async () => {
    const calls: string[] = [];
    const result = await saveReplyDraft({
      findLeadDraft: async () => {
        calls.push("find");
        return { data: null, error: { code: "08006", message: "connection failure" } };
      },
      updateLeadDraft: async (id) => {
        calls.push(`update:${id}`);
        return { data: { id }, error: null };
      },
      insertLeadDraft: async () => {
        calls.push("insert");
        return { data: { id: "nope" }, error: null };
      },
    });
    expect(calls).toEqual(["find"]);
    expect(result.error?.code).toBe("08006");
  });

  it("does not loop when the conflicting row is not visible", async () => {
    const calls: string[] = [];
    const result = await saveReplyDraft({
      findLeadDraft: async () => {
        calls.push("find");
        return { data: null, error: null };
      },
      updateLeadDraft: async (id) => {
        calls.push(`update:${id}`);
        return { data: { id }, error: null };
      },
      insertLeadDraft: async () => {
        calls.push("insert");
        return { data: null, error: conflict };
      },
    });
    expect(calls).toEqual(["find", "insert", "find"]);
    expect(result.data).toBeNull();
    expect(result.error?.code).toBe("23505");
  });

  it("returns the re-read error instead of updating a row it could not see", async () => {
    let finds = 0;
    const calls: string[] = [];
    const result = await saveReplyDraft({
      findLeadDraft: async () => {
        calls.push("find");
        finds += 1;
        return finds === 1
          ? { data: null, error: null }
          : { data: null, error: { message: "read failed" } };
      },
      updateLeadDraft: async (id) => {
        calls.push(`update:${id}`);
        return { data: { id }, error: null };
      },
      insertLeadDraft: async () => {
        calls.push("insert");
        return { data: null, error: conflict };
      },
    });
    expect(calls).toEqual(["find", "insert", "find"]);
    expect(result.error?.message).toBe("read failed");
  });
});

function recording(
  existing: { id: string } | null,
  calls: string[],
  created: { id: string } = { id: "created" },
): ReplyDraftStore {
  return {
    findLeadDraft: async () => {
      calls.push("find");
      return { data: existing, error: null };
    },
    updateLeadDraft: async (id) => {
      calls.push(`update:${id}`);
      return { data: { id }, error: null };
    },
    insertLeadDraft: async () => {
      calls.push("insert");
      return { data: created, error: null };
    },
  };
}
