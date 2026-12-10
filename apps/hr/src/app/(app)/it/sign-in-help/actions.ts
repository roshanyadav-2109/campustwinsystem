"use server";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { headers } from "next/headers";
import { getItCtx } from "@/lib/context";
import { serviceClient } from "@/lib/service";

// Sign-in help by the IT coordinator (0970/0974). The database decides first with the person's OWN session
// (public.it_may_help: coordinator or main admin of this institution; never the head, the main admin, owner logins, other
// coordinators or themselves); only then does the server act with the service role, and writes one line to core.it_action_log.
export type HelpDevice = { id: string; name: string | null; browser: string | null; os: string | null; ip: string | null; city: string | null; last_seen: string; signed_in: number };
export type HelpResult = { error?: string; ok?: string; link?: string; devices?: HelpDevice[] } | null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function check(user: string): Promise<{ error: string } | { org: string; actor: string; email: string }> {
  if (!UUID.test(user)) return { error: "Person not found." };
  const ctx = await getItCtx();
  const { data, error } = await (ctx.db as any).schema("public").rpc("it_may_help", { p_org: ctx.org.id, p_user: user });
  if (error) return { error: "That could not be done. Try again." };
  if (!data?.ok) return { error: String(data?.error ?? "Not allowed.") };
  const { data: u } = await serviceClient("core").auth.admin.getUserById(user);
  return { org: ctx.org.id, actor: ctx.userId, email: u?.user?.email ?? "this login" };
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
    // HR's own set-password links (hr.setpw_issue), which HR's /set-password page takes
    const { data: token, error } = await serviceClient("hr").rpc("setpw_issue" as never, { p_user: user, p_by: who.actor } as never);
    if (error || !token) return { error: /already has a password/i.test(error?.message ?? "") ? "This person already has a password. If they lost their device, reset their 2-step instead." : "The link could not be made. Try again." };
    const host = (await headers()).get("host") ?? "";
    await note(who.org, who.actor, "password link made", user, `Set-password link made for ${who.email} in HR (valid 24 hours)`);
    return { ok: "Link made. It works once, for 24 hours. Give it to them yourself.", link: `${host.startsWith("localhost") ? "http" : "https"}://${host}/set-password/${token}` };
  }
  if (action === "reset") {
    const { error } = await svc.rpc("mfa_reset", { p_user: user, p_keep: null });
    if (error) return { error: "The reset did not go through. Try again." };
    await note(who.org, who.actor, "2-step reset", user, `2-step reset for ${who.email} in HR`);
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
    await note(who.org, who.actor, "device signed out", user, `Device ${dev.name ?? dev.browser ?? "unnamed"} signed out of ${who.email} (HR)`);
    const { data: again } = await svc.rpc("device_list", { p_user: user, p_this: "" });
    return { ok: "Signed out. It can stay open for a few minutes at most.", devices: (again ?? []) as HelpDevice[] };
  }
  return { error: "Not found." };
}
