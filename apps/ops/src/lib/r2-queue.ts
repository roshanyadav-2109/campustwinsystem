import "server-only";
import { deleteObject, storageReady } from "@/lib/r2";
import type { Loose } from "@/lib/loose";

// Stored-file clean-up (0314 section 10, public.ops_file_purge). The database cannot call the file store, so:
//   - a delete that failed is queued (deleteOrQueue) and retried with a growing wait, up to 8 tries;
//   - every upload link handed out is noted (noteUpload); unless a saved row's RPC calls app.ops_file_used(key),
//     it is removed after 24 hours as an unfinished upload;
//   - sweepSoon runs on page loads of Ops admins and area heads (at most every 5 minutes per campus per server).
const db = (x: unknown) => x as Loose;

/** Delete a file now; if the store refuses, queue it. Returns whether it is gone. */
export async function deleteOrQueue(client: unknown, key: string | null | undefined): Promise<boolean> {
  if (!key) return true;
  const r = await deleteObject(key);
  if (r.ok) return true;
  try { await db(client).rpc("ops_file_note", { p_key: key, p_kind: "delete", p_error: r.error ?? null }); } catch { /* best effort */ }
  return false;
}

/** An upload link was handed out for this key (best effort). */
export async function noteUpload(client: unknown, key: string): Promise<void> {
  try { await db(client).rpc("ops_file_note", { p_key: key, p_kind: "upload" }); } catch { /* best effort */ }
}

/** A saved row now uses this uploaded file: call after the save, or the sweep removes it after 24 hours. */
export async function fileUsed(client: unknown, key: string): Promise<void> {
  try { await db(client).rpc("ops_file_used", { p_key: key }); } catch { /* best effort */ }
}

/** One batch for the current campus (the database refuses anyone but admins and area heads). */
export async function sweep(client: unknown, limit = 25): Promise<number> {
  if (!storageReady()) return 0;
  const { data } = await db(client).rpc("ops_file_due", { p_limit: limit });
  const keys = ((data as string[] | null) ?? []).filter((k) => typeof k === "string");
  if (!keys.length) return 0;
  const done: string[] = []; const failed: string[] = []; let error: string | null = null;
  const res = await Promise.all(keys.map(async (k) => ({ k, r: await deleteObject(k) })));
  for (const { k, r } of res) { if (r.ok) done.push(k); else { failed.push(k); error = r.error ?? error; } }
  await db(client).rpc("ops_file_done", { p_done: done, p_failed: failed, p_error: error });
  return done.length;
}

const lastSweep = new Map<number, number>();
export async function sweepSoon(client: unknown, school: number): Promise<void> {
  const now = Date.now();
  if ((lastSweep.get(school) ?? 0) > now - 5 * 60_000) return;
  lastSweep.set(school, now);
  if (lastSweep.size > 500) lastSweep.clear();
  try { await sweep(client); } catch { /* never block a page */ }
}
