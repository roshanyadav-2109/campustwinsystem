import "server-only";
import { deleteObject, storageReady } from "@/lib/r2";
import type { Loose } from "@/lib/loose";

// Stored-file clean-up. The database cannot call the file store, so it keeps a queue (hr.storage_purge) and the app works through it:
//   - a delete that failed is queued (deleteOrQueue) and retried later with a growing wait, up to 8 tries;
//   - every upload link handed out is noted (noteUpload); one that no row uses after 24 hours is swept;
//   - sweepOrg runs for an HR admin on a page load (at most every few minutes), sweepAll from the Eternity console.
const db = (x: unknown) => x as Loose;

// Delete a file now; if the store refuses, queue it. Returns whether it is gone.
export async function deleteOrQueue(client: unknown, org: string, key: string | null | undefined): Promise<boolean> {
  if (!key) return true;
  const r = await deleteObject(key);
  if (r.ok) return true;
  try { await db(client).rpc("queue_file_delete", { p_org: org, p_key: key, p_error: r.error ?? null }); } catch { /* the sweep of unfinished uploads still catches it */ }
  return false;
}

// An upload link was handed out for this key (best effort).
export async function noteUpload(client: unknown, org: string, key: string): Promise<void> {
  try { await db(client).rpc("note_upload", { p_org: org, p_key: key }); } catch { /* best effort */ }
}

async function removeAll(keys: string[]): Promise<{ done: string[]; failed: string[]; error: string | null }> {
  const done: string[] = []; const failed: string[] = []; let error: string | null = null;
  const res = await Promise.all(keys.map(async (k) => ({ k, r: await deleteObject(k) })));
  for (const { k, r } of res) { if (r.ok) done.push(k); else { failed.push(k); error = r.error ?? error; } }
  return { done, failed, error };
}

// One organisation's batch (an HR Head or HR Executive; the database refuses anyone else).
export async function sweepOrg(client: unknown, org: string, limit = 25): Promise<number> {
  if (!storageReady()) return 0;
  const { data } = await db(client).rpc("pending_purge", { p_org: org, p_limit: limit });
  const keys = (data as string[] | null) ?? [];
  if (!keys.length) return 0;
  const { done, failed, error } = await removeAll(keys);
  await db(client).rpc("finish_purge", { p_org: org, p_done: done, p_failed: failed, p_error: error });
  return done.length;
}

// Eternity team: a batch across all organisations.
export async function sweepAll(client: unknown, limit = 40): Promise<{ removed: number; failed: number }> {
  if (!storageReady()) return { removed: 0, failed: 0 };
  const { data } = await db(client).rpc("console_purge_batch", { p_limit: limit });
  const keys = ((data as { storage_key: string }[] | null) ?? []).map((x) => x.storage_key);
  if (!keys.length) return { removed: 0, failed: 0 };
  const { done, failed, error } = await removeAll(keys);
  await db(client).rpc("console_finish_purge", { p_done: done, p_failed: failed, p_error: error });
  return { removed: done.length, failed: failed.length };
}

// Run on an admin's page load: at most once every 5 minutes per organisation in this server process.
const lastSweep = new Map<string, number>();
export async function sweepSoon(client: unknown, org: string): Promise<void> {
  const now = Date.now();
  if ((lastSweep.get(org) ?? 0) > now - 5 * 60_000) return;
  lastSweep.set(org, now);
  if (lastSweep.size > 500) lastSweep.clear();
  try { await sweepOrg(client, org); } catch { /* never block a page */ }
}
