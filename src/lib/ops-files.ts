import "server-only";
import { AwsClient } from "aws4fetch";

// Files CampusTwin puts into Eternity Operations' private bucket (no public address; Ops reads them through
// short-lived links after its own checks). Today: the photo on a "report a problem" (0320 maintenance_set_photo).
// Uploads go through CampusTwin's server, so the bucket needs no browser access from CampusTwin's addresses.
const ACCOUNT = process.env.R2_ACCOUNT_ID || "";
const BUCKET = process.env.OPS_R2_BUCKET || "eternity-ops-private";
const ENDPOINT = `https://${ACCOUNT}.r2.cloudflarestorage.com/${BUCKET}`;

let _client: AwsClient | null = null;
function client() {
  if (!_client) {
    _client = new AwsClient({
      accessKeyId: process.env.R2_ACCESS_KEY_ID || "",
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || "",
      service: "s3",
      region: "auto",
    });
  }
  return _client;
}
export const opsStorageReady = () => !!(ACCOUNT && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY);

// The same key shape and safety rule as apps/ops/src/lib/r2.ts: ops/<campus>/<area>/<unit or 0>/<random>.<ext>
const SAFE_KEY = /^ops\/[0-9]+\/[a-z_]+\/[0-9]+\/[A-Za-z0-9._-]+$/;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const opsKey = (school: number, area: string, unit: number | null, contentType: string) =>
  `ops/${Math.trunc(school)}/${area.replace(/[^a-z_]/g, "")}/${unit ? Math.trunc(unit) : 0}/${crypto.randomUUID()}.${EXT[contentType] ?? "bin"}`;
const url = (key: string) => {
  if (!SAFE_KEY.test(key) || key.includes("..")) throw new Error("Unsafe storage key");
  return `${ENDPOINT}/${key}`;
};

export async function putOpsObject(key: string, body: ArrayBuffer, contentType: string): Promise<boolean> {
  try {
    const r = await client().fetch(url(key), { method: "PUT", body, headers: { "Content-Type": contentType, "X-Amz-Content-Sha256": "UNSIGNED-PAYLOAD" } });
    return r.ok;
  } catch {
    return false;
  }
}

export async function deleteOpsObject(key: string | null | undefined): Promise<boolean> {
  if (!key) return true;
  try {
    const r = await client().fetch(url(key), { method: "DELETE" });
    return r.ok || r.status === 404;
  } catch {
    return false;
  }
}
