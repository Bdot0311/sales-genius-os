import type { GhostClient } from './newsletter.ts';

export interface SignupImport {
  user_id: string;
  email: string;
  updated_at: string;
  attempts: number;
}

export async function importSignup(email: string, ghost: GhostClient, newsletterId: string) {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@'"]+@[^\s@'"]+\.[^\s@'"]+$/.test(normalized)) throw new Error('Invalid signup email');
  const found = await ghost<{ members: { status: string }[] }>(`/members/?filter=email:'${normalized}'&limit=1`);
  // Existing members keep their own subscription choices.
  if (found.members?.length) return 'existing';
  const created = await ghost<{ members: { status: string }[] }>('/members/', 'POST', {
    members: [{ email: normalized, labels: ['outreign-signup'], newsletters: [{ id: newsletterId }] }],
  });
  if (!created.members?.[0]) throw new Error('Ghost member missing');
  return 'subscribed';
}

export async function processSignupImports(options: {
  claim: () => Promise<SignupImport | undefined>;
  save: (job: SignupImport, status: 'synced' | 'pending' | 'failed', memberStatus: string | null, error: string | null) => Promise<void>;
  ghost: GhostClient;
  newsletterId: string;
}) {
  let synced = 0;
  let failed = 0;
  for (let i = 0; i < 20; i++) {
    const job = await options.claim();
    if (!job) break;
    try {
      const status = await importSignup(job.email, options.ghost, options.newsletterId);
      await options.save(job, 'synced', status, null);
      synced++;
    } catch (error) {
      // Retries are safe: an existing member is detected before any create.
      const message = error instanceof Error ? error.message : String(error);
      const transient = /\[(429|5\d\d)\]|fetch|network|timeout/i.test(message);
      await options.save(job, transient && job.attempts < 3 ? 'pending' : 'failed', null, message.split(job.email).join('[email]').slice(0, 2000));
      failed++;
      if (transient) break;
    }
  }
  return { synced, failed };
}
