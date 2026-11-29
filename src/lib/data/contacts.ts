import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isolateCache } from "@/lib/isolate-cache";
import type { Session } from "@/lib/session";

// "Who to contact" (0266): one database call returns the right chain for the caller.
export type Contact = {
  for_student: number | null; student_name: string | null; grp: string; role: string; handles: string; person: string;
  staff_id: number; unit: string | null; campus: string | null; work_email: string | null; work_phone: string | null;
  office_room: string | null; hours: string | null; sort: number;
};
export type Office = { name: string; phone: string | null; email: string | null } | null;
type Card = { staff_id: number; full_name: string; work_email: string | null; work_phone: string | null; office_room: string | null; hours: string | null };

async function load(): Promise<Contact[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("contacts_for_me" as never);
  return ((data ?? []) as Contact[])
    .map((c) => ({ ...c, staff_id: Number(c.staff_id), for_student: c.for_student == null ? null : Number(c.for_student), sort: Number(c.sort) }))
    .sort((a, b) => a.sort - b.sort || a.role.localeCompare(b.role) || a.person.localeCompare(b.person));
}
// the staff chart is the same for every staff member of an institution: kept a minute per institution
const staffChart = isolateCache<number, Contact[]>(60_000, () => load());

export async function getContacts(session: Session): Promise<Contact[]> {
  return session.staffId ? staffChart(session.schoolId) : load();
}

export async function getInstitutionOffice(): Promise<Office> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("institution_contact" as never);
  return ((data ?? []) as Office[])[0] ?? null;
}

export async function getMyCard(): Promise<Card | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_contact_card" as never);
  const r = ((data ?? []) as Card[])[0];
  return r ? { ...r, staff_id: Number(r.staff_id) } : null;
}

// The few entries that matter most to this person, for the dashboard card.
export function topContacts(all: Contact[], staff: boolean, n = 6): Contact[] {
  const seen = new Set<string>();
  if (!staff) {
    const child = all[0]?.for_student ?? null;
    return all.filter((c) => {
      if (c.for_student !== child || c.role.startsWith("Subject teacher")) return false;
      const k = `${c.role}-${c.staff_id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, n);
  }
  return all.filter((c) => {
    if (c.role === "Class teacher") return false;
    if (seen.has(c.role)) return false;
    seen.add(c.role);
    return true;
  }).slice(0, n);
}
