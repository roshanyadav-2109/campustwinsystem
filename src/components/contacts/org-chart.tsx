// "Who to contact" > Hierarchy (owner, 25 Dec 2026): the institution as a chart. Management, then the head of the
// institution, then one column per office, department and the classes, each with its head first and the people under it.
// The columns wrap onto more rows; the page never scrolls sideways.
import type { ChartNode } from "@/lib/data/contacts";
import { Face } from "@/ui/parts";

type Person = { key: string; name: string; role: string; photo: string | null; gender?: string | null; phone: string | null; email: string | null; where?: string | null };

const person = (n: ChartNode, where?: string | null): Person => ({
  key: `${n.staff_id}-${n.role}-${n.dept_id ?? ""}-${n.section_id ?? ""}`, name: n.person, role: n.role, photo: n.photo, gender: n.gender,
  phone: n.work_phone, email: n.work_email, where,
});

function uniq(list: Person[]) {
  const seen = new Set<string>();
  return list.filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)));
}

function Card({ p, lead }: { p: Person; lead?: boolean }) {
  return (
    <div className={`flex min-w-0 items-center gap-3 rounded-[10px] border bg-white px-3 py-2.5 ${lead ? "border-[#17181b]" : "border-[#e3e5e8]"}`}>
      <Face name={p.name} photo={p.photo} gender={p.gender} size={32} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-semibold leading-5">{p.name}</p>
        <p className="truncate text-[12.5px] leading-[18px] text-[var(--ct-muted,#6b7078)]">{p.role}{p.where ? `, ${p.where}` : ""}</p>
      </div>
      {p.phone && <a href={`tel:${p.phone.replace(/[^0-9+]/g, "")}`} className="shrink-0 text-[12.5px] underline underline-offset-2" aria-label={`Call ${p.name}`}>Call</a>}
    </div>
  );
}

function Tier({ people }: { people: Person[] }) {
  return (
    <div className="flex flex-wrap justify-center gap-3">
      {people.map((p) => <div key={p.key} className="w-[280px] max-w-full"><Card p={p} lead /></div>)}
    </div>
  );
}

const Down = () => <div className="mx-auto h-6 w-px bg-[#c9ccd1]" aria-hidden />;

export function OrgChart({ nodes }: { nodes: ChartNode[] }) {
  const local = nodes.filter((n) => n.tier !== "campus");
  const top = uniq(local.filter((n) => n.tier === "top" || n.university_level).map((n) => person(n)));
  const head = uniq(local.filter((n) => n.tier === "head" && !n.university_level).map((n) => person(n)));

  // the branches under the head: each office, each department, general academic posts, and the classes
  const branches = new Map<string, { title: string; people: Person[] }>();
  const add = (k: string, title: string, p: Person) => { const b = branches.get(k) ?? { title, people: [] }; b.people.push(p); branches.set(k, b); };
  const sorted = local.slice().sort((a, b) => a.sort - b.sort || a.person.localeCompare(b.person));
  for (const n of sorted) {
    if (n.tier === "top" || n.tier === "head" || n.university_level) continue;
    if (n.tier === "office") add(`o:${n.grp || n.role}`, n.grp || n.role, person(n));
    else if (n.tier === "class") add("classes", "Classes", person(n, n.section));
    else if (n.dept_id != null) add(`d:${n.dept_id}`, n.dept ?? "Department", person(n));
    else add("academic", "Academic", person(n));
  }
  const cols = [...branches.entries()]
    .sort(([a], [b]) => (a[0] === b[0] ? 0 : a.startsWith("o:") ? -1 : b.startsWith("o:") ? 1 : a === "classes" ? 1 : b === "classes" ? -1 : 0))
    .map(([k, b]) => ({ k, title: b.title, people: uniq(b.people) }));
  const campuses = uniq(nodes.filter((n) => n.tier === "campus").map((n) => person(n, n.campus)));

  if (!top.length && !head.length && !cols.length) return <p className="text-[14px] text-[var(--ct-muted,#6b7078)]">No one is listed yet</p>;

  return (
    <div className="pb-4" aria-label="Hierarchy of the institution">
      {top.length > 0 && <><Tier people={top} />{(head.length > 0 || cols.length > 0) && <Down />}</>}
      {head.length > 0 && <><Tier people={head} />{cols.length > 0 && <Down />}</>}
      {cols.length > 0 && (
        <div className="grid gap-x-4 gap-y-6 border-t border-[#c9ccd1] pt-6 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
          {cols.map((c) => (
            <section key={c.k} className="min-w-0" aria-label={c.title}>
              <h3 className="mb-2.5 flex items-baseline gap-2 text-[14px] font-semibold">{c.title}<span className="text-[12.5px] font-normal text-[var(--ct-muted,#6b7078)]">{c.people.length}</span></h3>
              <div className="space-y-2">
                {c.people[0] && <Card p={c.people[0]} lead={c.k !== "classes"} />}
                {c.people.length > 1 && (
                  <ul className="ml-4 space-y-2 border-l border-[#c9ccd1] pl-4">
                    {c.people.slice(1).map((p) => <li key={p.key} className="relative before:absolute before:-left-4 before:top-1/2 before:h-px before:w-4 before:bg-[#c9ccd1]"><Card p={p} /></li>)}
                  </ul>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
      {campuses.length > 0 && (
        <section className="mt-8" aria-label="Other campuses">
          <h3 className="mb-2.5 text-[14px] font-semibold">Other campuses</h3>
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">{campuses.map((p) => <Card key={p.key} p={p} />)}</div>
        </section>
      )}
    </div>
  );
}
