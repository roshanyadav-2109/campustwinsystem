"use server";
import { revalidatePath } from "next/cache";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { serviceClient } from "@/lib/service";
import { renderTemplate, type TemplateRow, type Vars } from "@/lib/mail/render";
import { send, type ProviderCreds } from "@/lib/mail/sender";
import type { ActionResult } from "@/components/action-form";

/* eslint-disable @typescript-eslint/no-explicit-any */
async function admin() {
  const ctx = await getCtx();
  return ctx.isOwner || ctx.isDeskAdmin ? ctx : null;
}
const NOPE: ActionResult = { error: "Only the account owner or a desk admin can change email settings." };
const done = (msg: string): ActionResult => { revalidatePath("/settings/email", "layout"); return { ok: msg }; };

export async function addAlias(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const local = String(f.get("local_part") ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9.-]{1,38}[a-z0-9]$/.test(local)) return { error: "Use 3 to 40 letters, numbers, dots or dashes (for example registrar or examcell)." };
  const { error } = await loose(ctx.db).from("mail_alias").insert({
    org_id: ctx.org.id, local_part: local, label: String(f.get("label") ?? "").trim().slice(0, 120),
    team_id: Number(f.get("team_id")) || null, type_id: Number(f.get("type_id")) || null, confidential: f.get("confidential") === "on",
  });
  if (error) return { error: /duplicate|unique/.test(error.message) ? "That address name is already used." : friendly(error.message) };
  return done("Address added.");
}

export async function setAlias(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const id = Number(f.get("id"));
  if (!id) return { error: "Not found." };
  if (f.get("remove") === "1") {
    const { error } = await loose(ctx.db).from("mail_alias").delete().eq("id", id).eq("org_id", ctx.org.id);
    return error ? { error: friendly(error.message) } : done("Address removed.");
  }
  const { error } = await loose(ctx.db).from("mail_alias").update({ enabled: f.get("enabled") === "1" }).eq("id", id).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function saveMailSettings(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const cap = Number(f.get("hourly_cap")), keep = Number(f.get("keep_raw_days"));
  if (!(cap >= 1 && cap <= 500) || !(keep >= 7 && keep <= 365)) return { error: "Check the numbers: mails per sender per hour 1 to 500, keep copies 7 to 365 days." };
  const { error } = await loose(ctx.db).from("mail_settings").upsert({ org_id: ctx.org.id, hourly_cap: cap, keep_raw_days: keep, send_ack: f.get("send_ack") === "on", updated_at: new Date().toISOString() });
  return error ? { error: friendly(error.message) } : done("Saved.");
}

export async function addListEntry(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const kind = String(f.get("kind")) === "allow" ? "allow" : "block";
  const raw = String(f.get("value") ?? "").trim().toLowerCase().replace(/^@/, "");
  const isEmail = raw.includes("@");
  if (!isEmail && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(raw)) return { error: "Enter an email address or a domain such as example.com." };
  const { error } = await loose(ctx.db).from("mail_block").insert({ org_id: ctx.org.id, kind, match_type: isEmail ? "email" : "domain", value: raw, reason: String(f.get("reason") ?? "").slice(0, 200) || null, created_by: ctx.userId });
  if (error) return { error: /duplicate|unique/.test(error.message) ? "Already on the list." : friendly(error.message) };
  return done(kind === "allow" ? "Added to the allow list." : "Added to the block list.");
}

export async function removeListEntry(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const { error } = await loose(ctx.db).from("mail_block").delete().eq("id", Number(f.get("id"))).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Removed.");
}

export async function saveProvider(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const kind = String(f.get("kind"));
  const config: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  if (kind === "ses") { config.region = String(f.get("region") ?? "").trim(); secrets.access_key_id = String(f.get("access_key_id") ?? ""); secrets.secret_access_key = String(f.get("secret_access_key") ?? ""); }
  else if (kind === "resend") secrets.api_key = String(f.get("api_key") ?? "");
  else if (kind === "http") { config.url = String(f.get("url") ?? "").trim(); secrets.token = String(f.get("token") ?? ""); }
  else return { error: "Choose a provider." };
  const { error } = await loose(ctx.db).rpc("mail_provider_save", {
    p_org: ctx.org.id, p_kind: kind, p_from_name: String(f.get("from_name") ?? ""), p_from_address: String(f.get("from_address") ?? ""),
    p_config: config, p_secrets: secrets, p_domain_verified: f.get("domain_verified") === "on", p_enabled: f.get("enabled") === "on", p_daily_cap: Number(f.get("daily_cap")) || 500,
  });
  return error ? { error: friendly(error.message) } : done("Saved. Sending stays off until you tick the box and the sending domain is confirmed.");
}

export async function disconnectProvider(_: ActionResult): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const { error } = await loose(ctx.db).rpc("mail_provider_disconnect", { p_org: ctx.org.id });
  return error ? { error: friendly(error.message) } : done("Disconnected. Keys removed.");
}

export async function removeSuppression(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const { error } = await loose(ctx.db).from("mail_suppression").delete().eq("id", Number(f.get("id"))).eq("org_id", ctx.org.id);
  return error ? { error: friendly(error.message) } : done("Removed.");
}

// ---------------------------------------------------------------- templates
export async function installTemplates(_: ActionResult): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const { error } = await loose(ctx.db).rpc("install_templates", { p_org: ctx.org.id });
  return error ? { error: friendly(error.message) } : done("Templates are ready to edit.");
}

export async function saveTemplate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const { error } = await loose(ctx.db).rpc("mail_template_save", {
    p_org: ctx.org.id, p_key: String(f.get("key")), p_subject: String(f.get("subject") ?? ""), p_heading: String(f.get("heading") ?? ""), p_body: String(f.get("body") ?? ""),
    p_button: String(f.get("button_label") ?? ""), p_timeline: f.get("show_timeline") === "on", p_enabled: f.get("enabled") === "on",
  });
  return error ? { error: friendly(error.message) } : done("Template saved.");
}

export async function resetTemplate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  const { error } = await loose(ctx.db).rpc("install_templates", { p_org: ctx.org.id, p_reset: String(f.get("key")) });
  return error ? { error: friendly(error.message) } : done("Back to the standard wording.");
}

const SAMPLE: Vars = {
  ref: "MIT-26-0048213", subject: "Bonafide certificate for a bank loan", requester_name: "Asha", agent_name: "Priya (Registrar office)",
  message: "Your certificate is ready. Please collect it from the registrar office between 10 am and 4 pm with your ID card.",
  expected_by: "3 Dec 2026", track_url: "https://desk.campustwin.org/t/example", reopen_url: "https://desk.campustwin.org/t/example?reopen=1",
  csat_url: "https://desk.campustwin.org/t/example?rate=1", address: "", support_email: "support@example.edu", reopen_days: "7",
};

async function branding(ctx: Awaited<ReturnType<typeof getCtx>>) {
  const { data: s } = await loose(ctx.db).from("settings").select("brand_name, display_name, colour").eq("org_id", ctx.org.id).maybeSingle();
  return { name: String(s?.brand_name ?? s?.display_name ?? ctx.org.name), color: s?.colour ?? null };
}

// Live preview while editing. Nothing is saved or sent.
export async function previewTemplate(f: FormData): Promise<{ html: string; text: string; subject: string } | { error: string }> {
  const ctx = await admin(); if (!ctx) return { error: "Not allowed" };
  const t: TemplateRow = {
    key: String(f.get("key") ?? "ack"), subject: String(f.get("subject") ?? ""), heading: String(f.get("heading") ?? ""), body: String(f.get("body") ?? ""),
    button_label: String(f.get("button_label") ?? "") || null, show_timeline: f.get("show_timeline") === "on", enabled: true,
  };
  const b = await branding(ctx);
  return renderTemplate(t, { vars: { ...SAMPLE, institution: b.name }, branding: b, status: "in_progress", statusLabel: "In progress", confidential: f.get("confidential") === "1" });
}

// Send the preview to the signed-in person. Works only when a sender is on and verified.
export async function sendTestTemplate(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await admin(); if (!ctx) return NOPE;
  if (!ctx.email) return { error: "Your login has no email address." };
  const sb = serviceClient("desk") as any;
  const { data: creds } = await sb.rpc("mail_provider_creds", { p_org: ctx.org.id });
  if (!creds?.enabled) return { error: "Sending is off. Turn it on under Sending first; until then a test cannot be sent." };
  const pv = await previewTemplate(f);
  if ("error" in pv) return { error: pv.error };
  const r = await send(creds as ProviderCreds, { from: { name: creds.from_name, address: creds.from_address }, to: ctx.email, subject: "[Test] " + pv.subject, html: pv.html, text: pv.text, headers: { "Auto-Submitted": "auto-generated" } });
  await loose(ctx.db).rpc("mail_provider_note_test", { p_org: ctx.org.id, p_ok: r.ok });
  return r.ok ? { ok: `Test sent to ${ctx.email}.` } : { error: "The provider refused it: " + r.error.slice(0, 160) };
}
