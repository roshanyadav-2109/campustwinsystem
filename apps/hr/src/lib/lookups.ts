import "server-only";
import type { Loose } from "@/lib/loose";

export type Opt = { id: number; name: string };
export type Person = { id: number; code: string; full_name: string };

// Lists the phase 6 forms choose from. One round trip, in parallel.
export async function loadLookups(db: Loose, org: string, withPeople = false) {
  const [d, g, l, e] = await Promise.all([
    db.from("department").select("id, name").eq("org_id", org).order("name"),
    db.from("designation").select("id, name").eq("org_id", org).order("name"),
    db.from("location").select("id, name").eq("org_id", org).order("name"),
    withPeople ? db.from("employee").select("id, code, full_name").eq("org_id", org).neq("status", "left").order("full_name").limit(1500) : Promise.resolve({ data: [] }),
  ]);
  return {
    departments: (d.data ?? []) as Opt[],
    designations: (g.data ?? []) as Opt[],
    locations: (l.data ?? []) as Opt[],
    people: (e.data ?? []) as Person[],
  };
}

export const nameOf = (list: Opt[], id: number | null | undefined) => (id == null ? null : list.find((x) => x.id === id)?.name ?? null);
