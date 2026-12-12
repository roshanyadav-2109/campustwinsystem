"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { getOpsCtx } from "@/lib/context";
import { serviceClient } from "@/lib/service";

// Sign-in help by the IT coordinator in Operations (0970/0975). Operations people sign in with their CampusTwin login, so the
// help is the same as CampusTwin's. The database decides first with the person's OWN session (public.it_may_help on the campus
// organisation: coordinator or main admin; never the head, the main admin, owner logins, other coordinators or themselves); only
// then does the server act with the service role, and writes one line to core.it_action_log.
export type HelpDevice = { id: string; name: string | null; browser: string | null; os: string | null; ip: string | null; city: string | null; last_seen: string; signed_in: number };
export type HelpResult = { error?: string; ok?: string; link?: string; devices?: HelpDevice[] } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

async function check(user: string): Promise<{ error: string } | { org: string; actor: string; email: string; school: number; slug: string }> {
  if (!UUID.test(user)) return { error: "Person not found." };
  const ctx = await getOpsCtx();
  if (!ctx.orgId) return { error: "This campus has no organisation record yet." };
  const { data, error } = await (ctx.db as any).schema("public").rpc("it_may_help", { p_org: ctx.orgId, p_user: user });
  if (error) return { error: "That could not be done. Try again." };
  if (!data?.ok) return { error: String(data?.error ?? "Not allowed.") };
  const { data: u } = await serviceClient("core").auth.admin.getUserById(user);
  return { org: ctx.orgId, actor: ctx.userId, email: u?.user?.email ?? "this login", school: ctx.school.id, slug: ctx.school.slug };
}

async function note(org: string, actor: string, action: string, target: string, label: string) {
  await serviceClient("core").rpc("it_log", { p_org: org, p_actor: actor, p_action: action, p_target: target, p_label: label });
}

export async function help(_: HelpResult, f: FormData): Promise<HelpResult> {
  const user = String(f.get("user") ?? "");
  const action = String(f.get("action") ?? "");
  const who = await check(user);
  if ("error" in who) return { error: who.error };
  const svc = serviceClient("core");

  if (action === "link") {
    // a CampusTwin set-password link (the campus's own address), as CampusTwin's sign-in help makes
    const { data: token, error } = await svc.rpc("password_set_issue", { p_user: user, p_by: who.actor, p_school: who.school });
    if (error || !token) return { error: /already has a password/i.test(error?.message ?? "") ? "This person already has a password. If they lost their device, reset their 2-step instead." : "The link could not be made. Try again." };
    await note(who.org, who.actor, "password link made", user, `Set-password link made for ${who.email} in Operations (valid 24 hours)`);
    return { ok: "Link made. It works once, for 24 hours. Give it to them yourself.", link: `https://${who.slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE}/set-password/${token}` };
  }
  if (action === "reset") {
    const { error } = await svc.rpc("mfa_reset", { p_user: user, p_keep: null });
    if (error) return { error: "The reset did not go through. Try again." };
    await note(who.org, who.actor, "2-step reset", user, `2-step reset for ${who.email} in Operations`);
    return { ok: "2-step removed. They set it up again at their next sign-in." };
  }
  if (action === "devices") {
    const { data } = await svc.rpc("device_list", { p_user: user, p_this: "" });
    return { devices: (data ?? []) as HelpDevice[] };
  }
  if (action === "signout") {
    const device = String(f.get("device") ?? "");
    if (!UUID.test(device)) return { error: "Device not found." };
    const { data: list } = await svc.rpc("device_list", { p_user: user, p_this: "" });
    const dev = ((list ?? []) as HelpDevice[]).find((d) => d.id === device);
    if (!dev) return { error: "That device is not on this login." };
    const { error } = await svc.rpc("device_revoke", { p_user: user, p_device: device });
    if (error) return { error: "The device could not be signed out. Try again." };
    await note(who.org, who.actor, "device signed out", user, `Device ${dev.name ?? dev.browser ?? "unnamed"} signed out of ${who.email} (Operations)`);
    const { data: again } = await svc.rpc("device_list", { p_user: user, p_this: "" });
    return { ok: "Signed out. It can stay open for a few minutes at most.", devices: (again ?? []) as HelpDevice[] };
  }
  return { error: "Not found." };
}
