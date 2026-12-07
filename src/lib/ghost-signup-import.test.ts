import { describe, expect, it } from 'vitest';
import { importSignup, processSignupImports, type SignupImport } from '../../supabase/functions/send-blog-newsletter/signup-import';
import type { GhostClient } from '../../supabase/functions/send-blog-newsletter/newsletter';

describe('consented signup Ghost import', () => {
  it('creates a new member subscribed to the newsletter', async () => {
    const calls: unknown[][] = [];
    const ghost: GhostClient = async <T>(...args: [string, string?, unknown?]) => { calls.push(args); return (args[1] === 'POST' ? { members: [{ status: 'free' }] } : { members: [] }) as T; };
    expect(await importSignup(' New@Example.org ', ghost, 'nl')).toBe('subscribed');
    expect(calls[0][0]).toBe("/members/?filter=email:'new@example.org'&limit=1");
    expect(calls[1]).toEqual(['/members/', 'POST', { members: [{ email: 'new@example.org', labels: ['outreign-signup'], newsletters: [{ id: 'nl' }] }] }]);
  });
  it('leaves an existing member untouched', async () => {
    const ghost: GhostClient = async <T>(_p: string, method?: string) => { expect(method ?? 'GET').toBe('GET'); return { members: [{ status: 'free' }] } as T; };
    expect(await importSignup('old@example.org', ghost, 'nl')).toBe('existing');
  });
  it('stops and defers on rate limits', async () => {
    const job: SignupImport = { user_id: 'u', email: 'new@example.org', updated_at: 'now', attempts: 1 };
    const results: unknown[][] = [];
    const ghost: GhostClient = async () => { throw new Error('Ghost [429]: slow down'); };
    expect(await processSignupImports({ claim: async () => job, save: async (...a) => { results.push(a); }, ghost, newsletterId: 'nl' })).toEqual({ synced: 0, failed: 1 });
    expect(results[0]?.[1]).toBe('pending');
  });
});
