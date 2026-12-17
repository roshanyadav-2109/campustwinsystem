"use server";
import { redirect } from "next/navigation";
import { CODE_RE, portalRpc, portalToken } from "@/lib/portal";
import { friendly } from "@/lib/format";

// Scholarships in the portal (1057). The session token and the public code decide whose application it is.
export async function applyScholarship(f: FormData): Promise<void> {
  const code = String(f.get("code") ?? ""), app = Number(f.get("application")), form = Number(f.get("form")), sch = Number(f.get("scholarship"));
  const token = await portalToken();
  if (!CODE_RE.test(code) || !Number.isInteger(app) || app <= 0 || !Number.isInteger(form) || form <= 0) redirect("/");
  if (!token) redirect(`/apply/${code}`);
  const back = `/apply/${code}/form/${form}`;
  const { error } = await portalRpc("portal_scholarship_apply", { p_code: code, p_token: token, p_app: app, p_scholarship: sch, p_statement: String(f.get("statement") ?? "").slice(0, 2000) });
  redirect(`${back}?sch=${encodeURIComponent(error ? friendly(error) : "Applied. Upload its documents in the Documents section.")}`);
}

export async function withdrawScholarship(f: FormData): Promise<void> {
  const code = String(f.get("code") ?? ""), app = Number(f.get("application")), form = Number(f.get("form")), id = Number(f.get("id"));
  const token = await portalToken();
  if (!CODE_RE.test(code) || !token) redirect("/");
  const { error } = await portalRpc("portal_scholarship_withdraw", { p_code: code, p_token: token, p_app: app, p_id: id });
  redirect(`/apply/${code}/form/${form}?sch=${encodeURIComponent(error ? friendly(error) : "Withdrawn.")}`);
}
