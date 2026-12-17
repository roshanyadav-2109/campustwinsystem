"use server";
import { redirect } from "next/navigation";
import { CODE_RE, portalRpc, portalToken } from "@/lib/portal";
import { friendly } from "@/lib/format";

// The applicant books (or moves to) a test or interview slot (1045). The session token and the public code decide whose application it is.
export async function bookSlotForm(f: FormData): Promise<void> {
  const code = String(f.get("code") ?? ""), app = Number(f.get("application")), form = Number(f.get("form")), slot = Number(f.get("slot"));
  const back = `/apply/${code}/form/${form}`;
  const token = await portalToken();
  if (!CODE_RE.test(code) || !Number.isInteger(app) || app <= 0 || !Number.isInteger(form) || form <= 0) redirect("/");
  if (!token) redirect(`/apply/${code}`);
  if (!Number.isInteger(slot) || slot <= 0) redirect(`${back}?sel=${encodeURIComponent("Choose a slot.")}`);
  const { error } = await portalRpc("portal_book", { p_code: code, p_token: token, p_app: app, p_slot: slot });
  redirect(`${back}?sel=${encodeURIComponent(error ? friendly(error) : "Your slot is booked.")}`);
}
