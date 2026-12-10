"use server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { coreService, adminAuth } from "@/lib/auth/service";
import type { ActionResult } from "@/components/action-form";

// Sign-in help by the IT coordinator (0970/0978). The database decides first, on the coordinator's own session
// (public.it_may_help: the login belongs to this institution, and is not the head, the main admin, an owner login, another
// coordinator or the coordinator); only then does the server act with the service role, and writes one line to the IT log.
export type HelpResult = { error?: string; ok?: string; link?: string } | null;
const UUID = /^[0-9a-f-]{36}$/i;

async function allowed(user: string): Promise<{ ctx: Awaited<ReturnType<typeof getCtx>>; error?: string }> {
  const ctx = await getCtx();
  if (!UUID.test(user)) return { ctx, error: "Not found." };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (ctx.db as any).schema("public").rpc("it_may_help", { p_org: ctx.org.id, p_user: user });
  if (error) return { ctx, error: "That could not be checked. Try again." };
  const r = data as { ok?: boolean; error?: string } | null;
  if (!r?.ok) return { ctx, error: r?.error ?? "Not allowed." };
  return { ctx };
}

async function log(orgId: string, actor: string, action: string, target: string, label: string) {
  await coreService().rpc("it_log", { p_org: orgId, p_actor: actor, p_action: action, p_target: target, p_label: label.slice(0, 300) });
}

async function nameOf(user: string): Promise<string> {
  const { data } = await adminAuth().getUserById(user);
  return (data.user?.user_metadata?.full_name as string | undefined)?.trim() || data.user?.email || "this person";
}

export async function helpPerson(_: HelpResult, f: FormData): Promise<HelpResult> {
  const user = String(f.get("user_id") ?? "");
  const action = String(f.get("action") ?? "");
  if (!["set_password_link", "reset_2step"].includes(action)) return { error: "Not found." };
  const { ctx, error } = await allowed(user);
  if (error) return { error };
  const svc = coreService();
  const who = await nameOf(user);
  if (action === "set_password_link") {
    const { data: st } = await svc.rpc("app_person_state", { p_users: [user] });
    const s = ((st ?? []) as { has_password: boolean; via_provider: boolean }[])[0];
    if (s?.has_password) return { error: "This person already has a password. If they lost their device, reset their 2-step instead." };
    const { data: token, error: e } = await svc.rpc("password_set_issue", { p_user: user, p_by: ctx.userId });
    if (e || !token) return { error: "The link could not be made." };
    const host = (await headers()).get("host") ?? "";
    await log(ctx.org.id, ctx.userId, "password link made", user, `Placement: set-your-password link made for ${who} (valid 24 hours)`);
    return { ok: "Link made. It works once, for 24 hours. Give it to them yourself.", link: `${host.startsWith("localhost") ? "http" : "https"}://${host}/set-password/${token}` };
  }
  const { error: e2 } = await svc.rpc("mfa_reset", { p_user: user, p_keep: null });
  if (e2) return { error: "The reset could not be done." };
  await log(ctx.org.id, ctx.userId, "2-step reset", user, `Placement: 2-step reset for ${who}`);
  return { ok: "2-step removed. They set it up again at their next sign-in." };
}

export async function signOutPersonDevice(_: ActionResult, f: FormData): Promise<ActionResult> {
  const user = String(f.get("user_id") ?? ""), device = String(f.get("device") ?? "");
  if (!UUID.test(device)) return { error: "Device not found." };
  const { ctx, error } = await allowed(user);
  if (error) return { error };
  const svc = coreService();
  const { data: list } = await svc.rpc("device_list", { p_user: user, p_this: "" });
  const dev = ((list ?? []) as { id: string; name: string | null; browser: string | null }[]).find((d) => d.id === device);
  if (!dev) return { error: "That device isn't on this login." };
  const { error: e } = await svc.rpc("device_revoke", { p_user: user, p_device: device });
  if (e) return { error: "The device couldn't be signed out. Try again." };
  await log(ctx.org.id, ctx.userId, "device signed out", user, `Placement: device ${dev.name ?? dev.browser ?? "unnamed"} signed out of ${await nameOf(user)}'s login`);
  revalidatePath("/it/sign-in-help");
  return { ok: "Signed out." };
}
