"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getItContext } from "@/lib/it";

// The IT area (0970-0972). Every action asks the database, which refuses anyone but the IT coordinator, the head and
// the main admin, and only for their own institution.

type Fail = { ok: false; error: string };
const plain = (d: unknown, fallback: string): string | null => {
  const e = (d as { error?: string } | null)?.error;
  return e ? e : d ? null : fallback;
};

export type CheckRow = { key: string; ok: boolean | null; label: string; why: string | null; action: { kind: "fix" | "send" | "raise"; owner: Record<string, unknown> | null; area: string | null } | null };
export type CheckResult = { ok: true; person: string; thing: string; verdict: "blocked" | "clear"; checks: CheckRow[] } | Fail;

export async function runCheck(kind: string, personKind: string, personId: number, ref: Record<string, unknown>): Promise<CheckResult> {
  if (!(await getItContext())) return { ok: false, error: "Not allowed." };
  if (!Number.isInteger(personId) || personId <= 0) return { ok: false, error: "Choose a person." };
  const { data, error } = await (await createClient()).rpc("it_check" as never, { p_kind: kind, p_person_kind: personKind, p_person_id: personId, p_ref: ref } as never);
  if (error) return { ok: false, error: "The check didn't run. Try again." };
  const bad = plain(data, "The check didn't run. Try again.");
  if (bad) return { ok: false, error: bad };
  return data as unknown as CheckResult;
}

export type Person = { id: number; name: string; sub: string; /** students only */ face?: { photo: string | null; gender: string | null } };
export async function findPeople(personKind: "student" | "guardian" | "staff", q: string): Promise<{ ok: true; rows: Person[] } | Fail> {
  const ctx = await getItContext();
  if (!ctx) return { ok: false, error: "Not allowed." };
  const term = q.replace(/[%_,()]/g, " ").trim();
  if (term.length < 2) return { ok: true, rows: [] };
  const db = await createClient();
  const school = ctx.session.schoolId;
  if (personKind === "student") {
    const { data } = await db.from("student").select("id, full_name, admission_no, photo_path, gender").eq("school_id", school)
      .or(`full_name.ilike.%${term}%,admission_no.ilike.%${term}%`).order("full_name").limit(10);
    return { ok: true, rows: ((data ?? []) as { id: number; full_name: string; admission_no: string | null; photo_path: string | null; gender: string | null }[]).map((r) => ({ id: r.id, name: r.full_name, sub: r.admission_no ?? "", face: { photo: r.photo_path, gender: r.gender } })) };
  }
  if (personKind === "guardian") {
    const { data } = await db.from("guardian").select("id, full_name, phone").eq("school_id", school).ilike("full_name", `%${term}%`).order("full_name").limit(10);
    return { ok: true, rows: ((data ?? []) as { id: number; full_name: string }[]).map((r) => ({ id: r.id, name: r.full_name, sub: "Parent" })) };
  }
  const { data } = await db.from("staff").select("id, full_name, role").eq("school_id", school).is("left_on", null).ilike("full_name", `%${term}%`).order("full_name").limit(10);
  return { ok: true, rows: ((data ?? []) as { id: number; full_name: string; role: string }[]).map((r) => ({ id: r.id, name: r.full_name, sub: r.role.replace(/_/g, " ") })) };
}

/** The children of a parent, to pick which child's record is checked. */
export async function childrenOf(guardianId: number): Promise<Person[]> {
  if (!(await getItContext())) return [];
  const db = await createClient();
  const { data } = await db.from("guardian_student").select("student:student_id(id, full_name, admission_no, photo_path, gender)" as never).eq("guardian_id", guardianId);
  return ((data ?? []) as unknown as { student: { id: number; full_name: string; admission_no: string | null; photo_path: string | null; gender: string | null } | null }[])
    .filter((r) => r.student).map((r) => ({ id: r.student!.id, name: r.student!.full_name, sub: r.student!.admission_no ?? "", face: { photo: r.student!.photo_path, gender: r.student!.gender } }));
}

export async function subjectsHere(): Promise<{ id: number; name: string }[]> {
  const ctx = await getItContext();
  if (!ctx) return [];
  const { data } = await (await createClient()).from("subject").select("id, name").eq("school_id", ctx.session.schoolId).order("name").limit(400);
  return (data ?? []) as { id: number; name: string }[];
}

export async function sendToOwner(owner: Record<string, unknown>, title: string, reason: string): Promise<{ ok: true; sent: number } | Fail> {
  const ctx = await getItContext();
  if (!ctx) return { ok: false, error: "Not allowed." };
  const { data, error } = await (await createClient()).rpc("it_send_to_owner" as never, { p_org: ctx.org, p_owner: owner, p_title: title.slice(0, 140), p_reason: reason.slice(0, 400) } as never);
  if (error) return { ok: false, error: "Could not send. Try again." };
  const bad = plain(data, "Could not send. Try again.");
  if (bad) return { ok: false, error: bad };
  return { ok: true, sent: Number((data as { sent?: number }).sent ?? 0) };
}

export type TicketState = { ok?: string; error?: string; id?: number } | null;
export async function raiseTicket(_prev: TicketState, formData: FormData): Promise<TicketState> {
  const ctx = await getItContext();
  if (!ctx) return { error: "Not allowed." };
  const title = String(formData.get("title") || "").replace(/\s+/g, " ").trim();
  const body = String(formData.get("body") || "").trim();
  const product = String(formData.get("product") || "other");
  const priority = String(formData.get("priority") || "normal");
  const idem = String(formData.get("idem") || "") || null;
  let context: unknown = null;
  const raw = String(formData.get("context") || "");
  if (raw) { try { context = JSON.parse(raw); } catch { context = null; } }
  if (title.length < 3) return { error: "Write a short title." };
  const { data, error } = await (await createClient()).rpc("it_ticket_new" as never, {
    p_org: ctx.org, p_title: title, p_body: body, p_product: product, p_priority: priority, p_context: context, p_idem: idem,
  } as never);
  if (error) return { error: "Could not send. Try again." };
  const bad = plain(data, "Could not send. Try again.");
  if (bad) return { error: bad };
  const d = data as { id: number; ref: string };
  revalidatePath("/dashboard/it/tickets");
  return { ok: `Sent to Eternity as ${d.ref}.`, id: Number(d.id) };
}

export async function replyTicket(id: number, body: string): Promise<{ ok: true } | Fail> {
  const ctx = await getItContext();
  if (!ctx) return { ok: false, error: "Not allowed." };
  const { data, error } = await (await createClient()).rpc("it_ticket_reply" as never, { p_org: ctx.org, p_id: id, p_body: body } as never);
  if (error) return { ok: false, error: "Could not send. Try again." };
  const bad = plain(data, "Could not send. Try again.");
  if (bad) return { ok: false, error: bad };
  revalidatePath(`/dashboard/it/tickets/${id}`);
  return { ok: true };
}

export async function setTicketStatus(id: number, status: "resolved" | "open"): Promise<{ ok: true } | Fail> {
  const ctx = await getItContext();
  if (!ctx) return { ok: false, error: "Not allowed." };
  const { data, error } = await (await createClient()).rpc("it_ticket_set_status" as never, { p_org: ctx.org, p_id: id, p_status: status } as never);
  if (error) return { ok: false, error: "Could not change it. Try again." };
  const bad = plain(data, "Could not change it. Try again.");
  if (bad) return { ok: false, error: bad };
  revalidatePath(`/dashboard/it/tickets/${id}`);
  revalidatePath("/dashboard/it/tickets");
  return { ok: true };
}
