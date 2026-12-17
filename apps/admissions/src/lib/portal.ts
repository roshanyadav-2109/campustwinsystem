import "server-only";
import { cookies } from "next/headers";
import { serviceClient } from "@/lib/service";

// The applicant portal (1042). Applicants have no Eternity login: a session is a random token from adm.portal_sign_in, kept in an
// httpOnly cookie scoped to /apply/<code>; the database keeps only its SHA-256. Every call goes through the service key and the
// portal functions, which check the token and the institution's public code themselves.
export const CODE_RE = /^[a-z0-9]{6,20}$/;
const COOKIE = "adm_portal";

export async function portalToken(): Promise<string | null> {
  const v = (await cookies()).get(COOKIE)?.value ?? "";
  return /^[0-9a-f]{64}$/.test(v) ? v : null;
}
export async function setPortalToken(code: string, token: string | null) {
  const jar = await cookies();
  if (token) jar.set(COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: `/apply/${code}`, maxAge: 7 * 86400 });
  else jar.set(COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: `/apply/${code}`, maxAge: 0 });
}
export async function portalRpc<T>(fn: string, args: Record<string, unknown>): Promise<{ data: T | null; error: string | null }> {
  const { data, error } = await serviceClient("adm").rpc(fn, args);
  return { data: (data ?? null) as T | null, error: error?.message ?? null };
}

export type PortalProgramme = { id: number; name: string; campus: string | null; fee: number | null; eligibility?: string | null };
export type PortalPublic = { name: string; consent_text: string; contact_email: string | null; phone: string | null; forms: { id: number; name: string; closes_on: string | null; programmes: PortalProgramme[] }[] };
export type PortalMe = { email: string; applications: { id: number; form_id: number; form: string; app_no: string | null; status: string; programme: string | null; submitted_at: string | null; review_note: string | null; fee_status?: string; fee_due?: number | null; docs_ok?: boolean; docs_returned?: number }[] };
export type Question = { key: string; label: string; type: "text" | "textarea" | "number" | "date" | "select" | "yesno" | "section"; required?: boolean; options?: string[];
  show_if?: import("@/lib/conditions").Cond | null; required_if?: import("@/lib/conditions").Cond | null };
export type PortalForm = {
  form: { id: number; name: string; instructions: string | null; fields: Question[]; documents: { kind: string; label: string; required?: boolean; show_if?: import("@/lib/conditions").Cond | null }[]; fee: number | null; closes_on: string | null };
  programmes: PortalProgramme[];
  application: Record<string, unknown> | null;
  email: string;
};
export const APP_STATUS: Record<string, string> = {
  draft: "Draft (not sent)", submitted: "Submitted", returned: "Returned to you for changes", under_review: "Being checked",
  verified: "Checked", rejected: "Not accepted", withdrawn: "Withdrawn",
};
export const CATEGORIES: [string, string][] = [["general", "General"], ["obc", "OBC"], ["sc", "SC"], ["st", "ST"], ["ews", "EWS"]];
