"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { friendly } from "@/lib/format";
import { serviceClient } from "@/lib/service";
import { PROVIDER_BY_ID } from "@/lib/connectors";
import { sendMessage, isDemoBuild } from "@/lib/senders";
import { drainOutbox } from "@/lib/sender-run";
import type { ActionResult } from "@/components/action-form";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const idOf = (f: FormData) => { const v = str(f, "id"); return /^\d{1,18}$/.test(v) ? Number(v) : null; };

// Save a connector. Secret fields are only sent when typed (blank keeps what is saved); the database keeps them in the vault.
export async function saveConnector(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = idOf(f);
  const prov = PROVIDER_BY_ID[str(f, "provider")];
  if (!prov) return { error: "Choose a provider." };
  const config: Record<string, string> = {}, secret: Record<string, string> = {};
  for (const fl of prov.fields) {
    const v = String(f.get(`f_${fl.name}`) ?? "");
    if (fl.secret) { if (v.trim()) secret[fl.name] = v.trim(); } else if (v.trim()) config[fl.name] = v.trim();
  }
  const rate = str(f, "rate_per_min"), cap = str(f, "daily_cap");
  if (rate && !/^\d{1,4}$/.test(rate)) return { error: "Messages a minute is a number." };
  if (cap && !/^\d{1,8}$/.test(cap)) return { error: "The daily limit is a number." };
  const { error } = await loose(ctx.db).rpc("connector_save", { p_org: ctx.org.id, p: { id, provider: prov.id, label: str(f, "label"), config, secret, rate_per_min: rate || null, daily_cap: cap || null } });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/connectors");
  return { ok: id ? "Saved. Keys you left blank are kept." : "Added. Send a test, then switch it on." };
}

export async function activateConnector(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = idOf(f);
  if (!id) return { error: "Connector not found." };
  const on = str(f, "on") === "1";
  const { data, error } = await loose(ctx.db).rpc("connector_activate", { p_org: ctx.org.id, p_id: id, p_on: on });
  if (error) return { error: friendly(error.message) };
  if (on && Number(data) > 0) after(() => drainOutbox(2).then(() => undefined));
  revalidatePath("/settings/connectors");
  return { ok: on ? (Number(data) > 0 ? `Switched on. ${data} waiting message${Number(data) === 1 ? "" : "s"} will go now.` : "Switched on.") : "Switched off. New messages wait until a provider is on." };
}

export async function removeConnector(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = idOf(f);
  if (!id) return { error: "Connector not found." };
  const { error } = await loose(ctx.db).rpc("connector_remove", { p_org: ctx.org.id, p_id: id });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/connectors");
  return { ok: "Removed. Its keys were deleted." };
}

// A test message to an address the head types. The keys are fetched for this one send with a one-time ticket (2 minutes).
export async function testConnector(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const id = idOf(f);
  const to = str(f, "to"), ref = str(f, "template_ref");
  if (!id) return { error: "Connector not found." };
  if (to.length < 5 || to.length > 160) return { error: "Type the email address or mobile number to send the test to." };
  if (ref && !/^[A-Za-z0-9_-]{1,512}$/.test(ref)) return { error: "The template id or name has letters, digits, _ and - only." };
  const { data: ticket, error } = await loose(ctx.db).rpc("connector_ticket", { p_org: ctx.org.id, p_id: id });
  if (error || !ticket) return { error: friendly(error?.message ?? "Not allowed") };
  const svc = serviceClient("adm");
  const { data: c } = await svc.rpc("connector_load", { p_ticket: ticket });
  const k = c as { id: number; channel: "email" | "sms" | "whatsapp" | "calls"; provider: string; config: Record<string, unknown>; secret: string; demo: boolean } | null;
  if (!k) return { error: "The test could not start. Try again." };
  if (k.channel === "calls") return { error: "Calling connectors are tested with Call from an enquiry's page." };
  if (k.channel === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { error: "Type an email address." };
  if (k.channel !== "email" && to.replace(/\D/g, "").length < 10) return { error: "Type a mobile number with 10 digits or more." };
  if (isDemoBuild() || k.demo) {
    await svc.rpc("connector_tested", { p_id: k.id, p_ok: false, p_note: "Demo: nothing is sent from the demo." });
    revalidatePath("/settings/connectors");
    return { ok: "Demo: the keys were read, but the demo never sends." };
  }
  const r = await sendMessage({ channel: k.channel, provider: k.provider, to, subject: `Test from ${ctx.brand.name}`, body: `This is a test message from ${ctx.brand.name} admissions (Eternity Admissions).`,
    templateRef: ref || null, config: k.config, secret: k.secret });
  await svc.rpc("connector_tested", { p_id: k.id, p_ok: r.ok, p_note: r.ok ? `Sent to ${to.slice(0, 60)} (${r.ref})` : r.error });
  revalidatePath("/settings/connectors");
  return r.ok ? { ok: "Test sent. Check that it arrived." } : { error: r.error };
}

// A counsellor's calling line (1050): their own (My devices), or anyone's for a head (Settings, Connectors). Blank removes it.
export async function setLine(_: ActionResult, f: FormData): Promise<ActionResult> {
  const ctx = await getCtx();
  const user = str(f, "user");
  if (user && !/^[0-9a-f-]{36}$/i.test(user)) return { error: "Person not found." };
  const phone = str(f, "phone"), ref = str(f, "agent_ref");
  if (phone && phone.replace(/\D/g, "").length < 10) return { error: "Type a phone number with 10 digits or more." };
  if (ref && !/^[A-Za-z0-9_.@+-]{1,80}$/.test(ref)) return { error: "The agent id has letters, digits and . _ @ + - only." };
  const { error } = await loose(ctx.db).rpc("set_agent_line", { p_org: ctx.org.id, p_user: user || null, p_phone: phone, p_agent_ref: ref });
  if (error) return { error: friendly(error.message) };
  revalidatePath("/settings/connectors");
  revalidatePath("/devices");
  return { ok: phone ? "Calling line saved." : "Calling line removed." };
}
