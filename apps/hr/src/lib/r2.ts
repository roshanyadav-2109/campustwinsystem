import "server-only";
import { AwsClient } from "aws4fetch";

// Private storage for HR documents. The bucket has no public address: files are
// written by a short-lived link the browser uses directly and read only through
// a short-lived link made after the app has checked who is asking.
// Settings come from the Worker's environment; nothing is set in code.

const ACCOUNT = process.env.R2_ACCOUNT_ID || "";
const BUCKET = process.env.HR_R2_BUCKET || "eternity-hr-private";
const ENDPOINT = `https://${ACCOUNT}.r2.cloudflarestorage.com/${BUCKET}`;

export const storageReady = () =>
  !!(ACCOUNT && process.env.HR_R2_ACCESS_KEY_ID && process.env.HR_R2_SECRET_ACCESS_KEY);

let _client: AwsClient | null = null;
function client() {
  if (!_client) {
    _client = new AwsClient({
      accessKeyId: process.env.HR_R2_ACCESS_KEY_ID || "",
      secretAccessKey: process.env.HR_R2_SECRET_ACCESS_KEY || "",
      service: "s3",
      region: "auto",
    });
  }
  return _client;
}

const EXT: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};

// hr/<organisation>/<employee>/<random>.<ext>: one listable, deletable branch per person.
export const documentKey = (org: string, employee: number, contentType: string) =>
  `hr/${org}/${employee}/${crypto.randomUUID()}.${EXT[contentType] ?? "bin"}`;
export const keyBelongsTo = (key: string, org: string, employee: number) =>
  key.startsWith(`hr/${org}/${employee}/`) && !key.includes("..");

export async function presignPut(key: string, expiresSec = 300): Promise<string> {
  const u = new URL(`${ENDPOINT}/${key}`);
  u.searchParams.set("X-Amz-Expires", String(expiresSec));
  return (await client().sign(u.toString(), { method: "PUT", aws: { signQuery: true } })).url;
}

export async function presignGetNamed(key: string, filename: string, expiresSec = 120): Promise<string> {
  const u = new URL(`${ENDPOINT}/${key}`);
  u.searchParams.set("X-Amz-Expires", String(expiresSec));
  const safe = filename.replace(/["\\\r\n]/g, "_");
  u.searchParams.set(
    "response-content-disposition",
    `inline; filename="${safe.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
  );
  return (await client().sign(u.toString(), { method: "GET", aws: { signQuery: true } })).url;
}

// What actually landed: its size and type, or null when nothing is there.
export async function headObject(key: string): Promise<{ size: number; contentType: string } | null> {
  try {
    const r = await client().fetch(`${ENDPOINT}/${key}`, { method: "HEAD" });
    if (!r.ok) return null;
    return { size: Number(r.headers.get("content-length") ?? 0), contentType: r.headers.get("content-type") ?? "" };
  } catch {
    return null;
  }
}

export async function deleteObject(key: string | null | undefined): Promise<void> {
  if (!key) return;
  try {
    await client().fetch(`${ENDPOINT}/${key}`, { method: "DELETE" });
  } catch {
    /* best-effort cleanup */
  }
}

// Writes a file from the server (the careers form, where there is no signed-in person to hand a
// upload link to). The caller has already checked size and type.
export async function putObject(key: string, body: ArrayBuffer, contentType: string): Promise<boolean> {
  try {
    const r = await client().fetch(`${ENDPOINT}/${key}`, {
      method: "PUT", body, headers: { "Content-Type": contentType, "X-Amz-Content-Sha256": "UNSIGNED-PAYLOAD" },
    });
    return r.ok;
  } catch {
    return false;
  }
}
