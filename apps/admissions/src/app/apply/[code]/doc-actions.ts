"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { CODE_RE, portalRpc, portalToken } from "@/lib/portal";
import { DOC_TYPES, MAX_BYTES, NO_STORAGE, deleteObject, docKey, headObject, keyBelongs, presignPut, storageReady } from "@/lib/r2";
import { friendly } from "@/lib/format";
import type { PortalDocs } from "@/lib/docs";

// The applicant's documents, fees and payments (1044). The session token and the public code decide whose application it is.
export type Step = { error?: string; ok?: string; url?: string; key?: string };
const KIND = /^[a-z][a-z0-9_]{0,39}$/;
const SIGN_IN = "Your session has ended. Sign in again.";

async function docsOf(code: string, app: number) {
  const token = await portalToken();
  if (!CODE_RE.test(code) || !Number.isInteger(app) || app <= 0) return { token: null, docs: null };
  if (!token) return { token: null, docs: null };
  const { data } = await portalRpc<PortalDocs>("portal_docs", { p_code: code, p_token: token, p_app: app });
  return { token, docs: data };
}

export async function portalUploadStart(code: string, app: number, a: { kind: string; name: string; type: string; size: number }): Promise<Step> {
  const { token, docs } = await docsOf(code, app);
  if (!token) return { error: SIGN_IN };
  if (!docs) return { error: "Application not found." };
  if (!docs.can_upload) return { error: "Documents cannot be added to this application now." };
  if (!KIND.test(a.kind)) return { error: "Choose which document this is." };
  if (!DOC_TYPES.includes(a.type)) return { error: "Upload a PDF, JPG, PNG or WebP file." };
  if (!Number.isInteger(a.size) || a.size < 1 || a.size > MAX_BYTES) return { error: "A file can be at most 10 MB." };
  if (!storageReady()) return { error: NO_STORAGE };
  const key = docKey(docs.org_id, app, a.type);
  try { return { url: await presignPut(key, a.type, a.size), key }; } catch { return { error: NO_STORAGE }; }
}

export async function portalUploadFinish(code: string, app: number, a: { kind: string; key: string; name: string }): Promise<Step> {
  const { token, docs } = await docsOf(code, app);
  if (!token) return { error: SIGN_IN };
  if (!docs || !keyBelongs(a.key, docs.org_id, app)) return { error: "This upload is not valid. Try again." };
  const head = await headObject(a.key);
  if (!head || head.size < 1 || head.size > MAX_BYTES || !DOC_TYPES.includes(head.contentType)) {
    await deleteObject(a.key);
    return { error: "The file is not an allowed type or is too large." };
  }
  const { error } = await portalRpc("portal_doc_add", { p_code: code, p_token: token, p_app: app, p_kind: a.kind, p_key: a.key, p_name: a.name.slice(0, 180), p_type: head.contentType, p_size: head.size });
  if (error) { await deleteObject(a.key); return { error: friendly(error) }; }
  revalidatePath(`/apply/${code}`);
  return { ok: "Uploaded. The office will check it." };
}

export async function portalRemoveDoc(code: string, app: number, doc: number): Promise<Step> {
  const token = await portalToken();
  if (!CODE_RE.test(code) || !token) return { error: SIGN_IN };
  const { data, error } = await portalRpc<string>("portal_doc_remove", { p_code: code, p_token: token, p_doc: doc });
  if (error) return { error: friendly(error) };
  if (data) await deleteObject(data);
  revalidatePath(`/apply/${code}`);
  return { ok: "File removed." };
}

export async function removeDocForm(f: FormData): Promise<void> {
  const code = String(f.get("code") ?? ""), app = Number(f.get("application")), doc = Number(f.get("doc"));
  if (CODE_RE.test(code) && Number.isInteger(doc) && doc > 0) await portalRemoveDoc(code, app, doc);
  redirect(`/apply/${code}/form/${Number(f.get("form"))}`);
}

// "Pay online": starts (or reuses) the payment and goes to the page for the gateway the institution uses.
export async function startPayment(f: FormData): Promise<void> {
  const code = String(f.get("code") ?? ""), app = Number(f.get("application")), form = Number(f.get("form"));
  const back = `/apply/${code}/form/${form}`;
  const token = await portalToken();
  if (!CODE_RE.test(code) || !Number.isInteger(app) || app <= 0) redirect("/");
  if (!token) redirect(`/apply/${code}`);
  const { data, error } = await portalRpc<{ public_id: string; provider: string; mode: string; amount: number }>("portal_pay_start", { p_code: code, p_token: token, p_app: app, p_purpose: "application" });
  if (error || !data) redirect(`${back}?pay=${encodeURIComponent(friendly(error))}`);
  if (data.provider === "test") redirect(`/apply/${code}/pay/test/${data.public_id}`);
  if (data.provider === "razorpay") redirect(`/apply/${code}/pay/razorpay/${data.public_id}`);
  if (["payu", "cashfree", "easebuzz", "ccavenue", "hdfc", "paytm", "sabpaisa", "instamojo"].includes(data.provider)) redirect(`/apply/${code}/pay/go/${data.public_id}`);
  redirect(`${back}?pay=${encodeURIComponent("Online payment opens here soon. Please pay at the admissions office.")}`);
}

export async function testPay(f: FormData): Promise<void> {
  const code = String(f.get("code") ?? ""), publicId = String(f.get("public_id") ?? ""), ok = f.get("ok") === "1", form = Number(f.get("form"));
  const token = await portalToken();
  if (!CODE_RE.test(code) || !/^[a-f0-9]{24}$/.test(publicId)) redirect("/");
  if (!token) redirect(`/apply/${code}`);
  const { error } = await portalRpc("portal_pay_test", { p_code: code, p_token: token, p_public_id: publicId, p_ok: ok });
  const msg = error ? friendly(error) : ok ? "Test payment done. No real money moved." : "Payment cancelled.";
  redirect(`/apply/${code}/form/${form}?pay=${encodeURIComponent(msg)}`);
}
