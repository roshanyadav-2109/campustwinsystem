import "server-only";
import { fileStore } from "@/lib/files/store";

// Files CampusTwin puts into Eternity Operations' private store (no public address; Ops opens them through short signed
// links after its own checks). Today: the photo on a "report a problem" (0320 maintenance_set_photo). Uploads go through
// CampusTwin's server into the store's R2 binding (FILES_OPS; the demo: the ops folder of eternity-sandbox-files).
export const opsStorageReady = async () => !!(await fileStore("ops"));

// The same key shape and safety rule as apps/ops/src/lib/r2.ts: ops/<campus>/<area>/<unit or 0>/<random>.<ext>
const SAFE_KEY = /^ops\/[0-9]+\/[a-z_]+\/[0-9]+\/[A-Za-z0-9._-]+$/;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const opsKey = (school: number, area: string, unit: number | null, contentType: string) =>
  `ops/${Math.trunc(school)}/${area.replace(/[^a-z_]/g, "")}/${unit ? Math.trunc(unit) : 0}/${crypto.randomUUID()}.${EXT[contentType] ?? "bin"}`;
const safe = (key: string) => {
  if (!SAFE_KEY.test(key) || key.includes("..")) throw new Error("Unsafe storage key");
  return key;
};

export async function putOpsObject(key: string, body: ArrayBuffer, contentType: string): Promise<boolean> {
  try { return (await (await fileStore("ops"))?.put(safe(key), body, contentType)) ?? false; } catch { return false; }
}

export async function deleteOpsObject(key: string | null | undefined): Promise<boolean> {
  if (!key) return true;
  try { return (await (await fileStore("ops"))?.del(safe(key))) ?? false; } catch { return false; }
}
