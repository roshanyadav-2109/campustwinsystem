import "server-only";
import { deleteObject, storageReady } from "@/lib/r2";
import type { Loose } from "@/lib/loose";

// Stored-file clean-up. The database cannot call the file store, so it keeps a queue (alum.file_purge) and the app works through it:
// a delete that failed is queued (deleteOrQueue) and retried later with a growing wait, up to 8 tries; an office admin's page load works
// through a batch (sweepSoon, at most every 5 minutes per organisation in this server process).
const db = (x: unknown) => x as Loose;

export async function deleteOrQueue(client: unknown, org: string, key: string | null | undefined): Promise<boolean> {
  if (!key) return true;
  const r = await deleteObject(key);
  if (r.ok) return true;
  try { await db(client).rpc("queue_file_delete", { p_org: org, p_key: key, p_error: r.error ?? null }); } catch { /* the file stays private either way */ }
  return false;
}

export async function sweepOrg(client: unknown, org: string, limit = 25): Promise<number> {
  if (!storageReady()) return 0;
  const { data } = await db(client).rpc("pending_purge", { p_org: org, p_limit: limit });
  const keys = (data as string[] | null) ?? [];
  if (!keys.length) return 0;
  const done: string[] = []; const failed: string[] = []; let error: string | null = null;
  const res = await Promise.all(keys.map(async (k) => ({ k, r: await deleteObject(k) })));
  for (const { k, r } of res) { if (r.ok) done.push(k); else { failed.push(k); error = r.error ?? error; } }
  await db(client).rpc("finish_purge", { p_org: org, p_done: done, p_failed: failed, p_error: error });
  return done.length;
}

const lastSweep = new Map<string, number>();
export async function sweepSoon(client: unknown, org: string): Promise<void> {
  const now = Date.now();
  if ((lastSweep.get(org) ?? 0) > now - 5 * 60_000) return;
  lastSweep.set(org, now);
  if (lastSweep.size > 500) lastSweep.clear();
  try { await sweepOrg(client, org); } catch { /* never block a page */ }
}
