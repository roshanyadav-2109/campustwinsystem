"use server";
import { serviceClient } from "@/lib/service";
import { friendly } from "@/lib/format";
import { clientIp, failed, lockedFor } from "@/lib/throttle";
import { gatewayStatus, startPayment } from "@/lib/payments";
import type { ActionResult } from "@/components/action-form";

// Public event page actions. No sign-in: a guest gives a name and an email. Each attempt counts against a per-address limit, and the
// database refuses anything that is not a public event, a guest ticket, or a second registration with the same email.
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function registerGuest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const slug = str(f, "slug");
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(slug)) return { error: "Event not found." };
  const key = `evguest:${await clientIp()}`;
  if (await lockedFor(key)) return { error: "Too many attempts. Please try again in a little while." };
  await failed(key, 12);
  const svc = serviceClient("alum");
  const ticket = /^\d+$/.test(str(f, "ticket_id")) ? Number(str(f, "ticket_id")) : null;
  const guests = /^\d+$/.test(str(f, "guests")) ? Number(str(f, "guests")) : 0;
  const name = str(f, "name"); const email = str(f, "email").toLowerCase();
  const { data, error } = await svc.rpc("event_register_guest", { p_slug: slug, p_ticket: ticket, p_name: name, p_email: email, p_phone: str(f, "phone") || null, p_guests: guests });
  if (error) return { error: friendly(error.message) };
  const row = (data as { registration_id: number; status: string; qr_token: string }[])?.[0];
  if (!row) return { error: "The registration could not be made." };
  const ticketPath = `/e/${slug}/t/${row.qr_token}`;
  if (row.status === "pending_payment") {
    const { data: info } = await svc.rpc("event_public", { p_slug: slug });
    const orgId = (info as { org_id?: string } | null)?.org_id;
    if (!orgId || !(await gatewayStatus(orgId)).on) return { ok: "Registered. The alumni office will contact you about payment.", go: ticketPath };
    const pay = await startPayment({ guest: true, orgId, purpose: "ticket", refId: row.registration_id, amount: 0, payer: { name, email }, returnPath: ticketPath });
    if (!pay.ok) return { error: pay.error };
    return { ok: "Taking you to the payment page.", go: pay.redirectUrl };
  }
  return { ok: row.status === "waitlisted" ? "You are on the waiting list." : "You are registered.", go: ticketPath };
}

export async function payGuest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = str(f, "token");
  if (!/^[0-9a-f]{32}$/.test(token)) return { error: "Ticket not found." };
  const svc = serviceClient("alum");
  const { data } = await svc.rpc("event_ticket_public", { p_token: token });
  const t = data as { registration_id: number; org_id: string; slug: string; status: string; name: string } | null;
  if (!t || t.status !== "pending_payment") return { error: "There is nothing to pay for this ticket." };
  const pay = await startPayment({ guest: true, orgId: t.org_id, purpose: "ticket", refId: t.registration_id, amount: 0, payer: { name: t.name, email: str(f, "email") || undefined }, returnPath: `/e/${t.slug}/t/${token}` });
  return pay.ok ? { ok: "Taking you to the payment page.", go: pay.redirectUrl } : { error: pay.error };
}

export async function cancelGuest(_: ActionResult, f: FormData): Promise<ActionResult> {
  const token = str(f, "token");
  if (!/^[0-9a-f]{32}$/.test(token)) return { error: "Ticket not found." };
  const { error } = await serviceClient("alum").rpc("event_cancel_by_token", { p_token: token });
  return error ? { error: friendly(error.message) } : { ok: "Your registration is cancelled.", go: /^[a-z0-9][a-z0-9-]{0,80}$/.test(str(f, "slug")) ? `/e/${str(f, "slug")}/t/${token}` : undefined };
}
