"use server";
import { redirect } from "next/navigation";
import { CODE_RE, portalRpc, portalToken } from "@/lib/portal";
import { friendly } from "@/lib/format";

// The online entrance test in the portal (1052). The session token and the public code decide whose application it is.
export async function startTestForm(f: FormData): Promise<void> {
  const code = String(f.get("code") ?? ""), app = Number(f.get("application")), form = Number(f.get("form")), booking = Number(f.get("booking"));
  const token = await portalToken();
  if (!CODE_RE.test(code) || !Number.isInteger(app) || app <= 0 || !Number.isInteger(booking) || booking <= 0) redirect("/");
  if (!token) redirect(`/apply/${code}`);
  const { error } = await portalRpc("portal_test_start", { p_code: code, p_token: token, p_app: app, p_booking: booking });
  if (error) redirect(`/apply/${code}/form/${form}?sel=${encodeURIComponent(friendly(error))}`);
  redirect(`/apply/${code}/test/${app}`);
}

export type SaveAnswer = { status: string; seconds_left: number; tab_switches: number; end_reason: string | null } | { error: string };

export async function saveTestAnswers(code: string, app: number, answers: Record<string, unknown>, events: { e: string; at: string }[], submit: boolean): Promise<SaveAnswer> {
  const token = await portalToken();
  if (!CODE_RE.test(code) || !Number.isInteger(app) || app <= 0 || !token) return { error: "Your session has ended. Sign in again." };
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(answers ?? {}).slice(0, 400)) if (/^\d{1,18}$/.test(k)) clean[k] = v;
  const ev = (Array.isArray(events) ? events : []).slice(0, 50).filter((e) => ["tab", "fullscreen", "copy", "paste", "blur"].includes(e?.e)).map((e) => ({ e: e.e, at: String(e.at ?? "").slice(0, 40) }));
  const { data, error } = await portalRpc<{ status: string; seconds_left: number; tab_switches: number; end_reason: string | null }>("portal_test_save", {
    p_code: code, p_token: token, p_app: app, p_answers: clean, p_events: ev, p_submit: !!submit,
  });
  if (error || !data) return { error: friendly(error ?? "Could not save") };
  return data;
}
