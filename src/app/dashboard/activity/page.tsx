import { guardTab } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";
import { Btn, Filter, FilterBar, Input, PageHead } from "@/ui/parts";
import { None, Records } from "@/components/student/record-list";
import { ActivityList } from "@/components/activity/activity-list";
import { ACTIVITY_PAGE, type ActivityRow } from "@/lib/activity-words";

type Group = { grp: string; grp_label: string; n: number };
type Person = { user_id: string; name: string; who: string; grp: string; grp_label: string; total: number };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHO: Record<string, string> = { student: "Student", staff: "Staff", parent: "Parent" };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

// Activity (1063): the person's own history of actions from their first sign-in; people higher up (class teacher, HoD,
// head, IT coordinator, main admin) also pick someone below them. The database decides who may see whom.
export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const denied = await guardTab("/dashboard/activity");
  if (denied) return denied;
  const sp = await searchParams;
  const q = one(sp.q)?.trim().slice(0, 80) ?? "";
  const g = one(sp.g)?.slice(0, 40) ?? "";
  const p = one(sp.p) ?? "";
  const person = UUID.test(p) ? p : null;
  const db = await createClient();
  const [groupsRes, chosenRes, historyRes, foundRes] = await Promise.all([
    db.rpc("activity_groups" as never),
    person ? db.rpc("activity_people" as never, { p_person: person, p_limit: 1 } as never) : Promise.resolve({ data: [] }),
    db.rpc("activity_of" as never, { p_person: person, p_limit: ACTIVITY_PAGE } as never),
    !person && (q || g) ? db.rpc("activity_people" as never, { p_q: q || null, p_group: g || null, p_limit: 50 } as never) : Promise.resolve({ data: [] }),
  ]);
  const groups = (groupsRes.data ?? []) as unknown as Group[];
  const chosen = ((chosenRes.data ?? []) as unknown as Person[])[0] ?? null;
  const found = (foundRes.data ?? []) as unknown as Person[];
  const history = (historyRes.data ?? []) as unknown as ActivityRow[];
  const refused = !!historyRes.error;
  const link = (o: { q?: string; g?: string }) => {
    const u = new URLSearchParams();
    if (o.q) u.set("q", o.q);
    if (o.g) u.set("g", o.g);
    const t = u.toString();
    return `/dashboard/activity${t ? `?${t}` : ""}`;
  };

  return (
    <div>
      <PageHead title={person ? `Activity of ${chosen?.name ?? "this person"}` : "My activity"}
        back={person ? { href: link({ q, g }), label: q || g ? "People" : "My activity" } : undefined} />
      {groups.length > 0 && !person && (
        <div className="mb-6">
          <form method="get" action="/dashboard/activity">
            <FilterBar label="Find a person" clear={q || g ? "/dashboard/activity" : null}>
              <Input type="search" name="q" defaultValue={q} aria-label="Search by name" placeholder="Search by name" maxLength={80} className="h-9 max-sm:w-full sm:w-64!" />
              {g && <input type="hidden" name="g" value={g} />}
              {groups.length > 1 && (
                <Filter label="Class or department" changed={!!g}
                  items={[{ href: link({ q }), label: "Everyone", active: !g }, ...groups.map((x) => ({ href: link({ q, g: x.grp }), label: x.grp_label, active: x.grp === g }))]} />
              )}
              <Btn type="submit" size={32}>Find</Btn>
            </FilterBar>
          </form>
          {(q || g) && (
            <div className="mt-4">
              <Records art="no-results" label="People" none="Nobody matches."
                columns={[{ label: "Name" }, { label: "Class or department", width: "30%" }, { label: "Role", width: "16%" }]}
                rows={found.map((x) => ({ id: x.user_id, name: x.name, href: `/dashboard/activity?p=${x.user_id}${q ? `&q=${encodeURIComponent(q)}` : ""}${g ? `&g=${encodeURIComponent(g)}` : ""}`,
                  cells: [x.name, x.grp_label, WHO[x.who] ?? ""] }))} />
              {found.length > 0 && Number(found[0].total) > found.length && (
                <p className="mt-3 text-[13px] text-ink-900">Showing {found.length} of {Number(found[0].total)}. Type more of the name to find someone.</p>
              )}
            </div>
          )}
        </div>
      )}
      {refused ? <None>You cannot see this person&apos;s activity.</None> : (
        <ActivityList key={person ?? "me"} person={person} first={history}
          none={person ? "Nothing yet. Their sign-ins and actions will show here." : "Nothing yet. Your sign-ins and actions will show here."} />
      )}
    </div>
  );
}
