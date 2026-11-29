"use client";
import { useMemo, useState } from "react";
import type { ChartNode } from "@/lib/data/contacts";
import { Input } from "@/components/ui/field";

// The whole hierarchy chart (0268): a top-down org chart of who handles what, with "contact for" tags and the work
// contact each person chose to show. On a phone the same tree reads as an indented list; big groups (a section's
// teachers, a department's faculty, another campus's offices) start collapsed and open on tap or on a search match.

const OFFICE_GROUPS = ["Administration", "Exams", "Campus life", "Transport", "Health", "Leadership"];
const tel = (p: string) => `tel:${p.replace(/[^0-9+]/g, "")}`;
const tags = (h: string) => [...new Set(h.split(/,|;|:| and |\//).map((t) => t.trim()).filter((t) => t && t.length <= 40))].slice(0, 5);
const initials = (n: string) => n.replace(/^(Dr|Mr|Mrs|Ms|Prof)\.?\s+/i, "").split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase();
const textOf = (n: ChartNode) => `${n.person} ${n.role} ${n.handles} ${n.dept ?? ""} ${n.section ?? ""} ${n.campus ?? ""} ${n.faculty_unit ?? ""}`.toLowerCase();

function CopyBtn({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={`Copy ${value}`} className="text-[11.5px] text-ink-500 hover:text-ink-900"
      onClick={() => { navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }).catch(() => {}); }}>
      {done ? "Copied" : "Copy"}
    </button>
  );
}

function NodeCard({ n, office, hit }: { n: ChartNode; office: string | null; hit: boolean }) {
  const where = [n.section, n.dept, n.campus].filter(Boolean).join(" · ");
  return (
    <div className={`w-full min-w-0 rounded-sm border bg-surface p-3 text-left sm:w-[260px] ${hit ? "border-[#0F6CBD] ring-2 ring-[#B4D6FA]" : "border-hair"}`}>
      <div className="flex items-start gap-2.5">
        {n.photo
          ? <img src={n.photo} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" /> // eslint-disable-line @next/next/no-img-element
          : <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EBF3FC] text-[12px] font-semibold text-[#0F6CBD]">{initials(n.person)}</span>}
        <div className="min-w-0">
          <div className="truncate text-[13.5px] font-semibold text-ink-900">{n.person}</div>
          <div className="text-[12.5px] text-ink-700">{n.role}{where ? <span className="text-ink-500"> · {where}</span> : null}</div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1" aria-label="Contact for">
        {tags(n.handles).map((t) => <span key={t} className="rounded-full border border-hair bg-panel px-2 py-0.5 text-[11.5px] text-ink-700">{t}</span>)}
      </div>
      <div className="mt-2 grid gap-0.5 text-[12.5px]">
        {n.work_phone && <div className="flex items-center gap-2"><a href={tel(n.work_phone)} className="text-[#0F6CBD] hover:underline">{n.work_phone}</a><CopyBtn value={n.work_phone} /></div>}
        {n.work_email && <div className="flex min-w-0 items-center gap-2"><a href={`mailto:${n.work_email}`} className="truncate text-[#0F6CBD] hover:underline">{n.work_email}</a><CopyBtn value={n.work_email} /></div>}
        {(n.office_room || n.hours) && <div className="text-ink-700">{[n.office_room, n.hours].filter(Boolean).join(" · ")}</div>}
        {!n.work_phone && !n.work_email && <div className="text-ink-500">Through the office{office ? <>: <a href={tel(office)} className="text-[#0F6CBD] hover:underline">{office}</a></> : null}</div>}
      </div>
    </div>
  );
}

// One level of the tree: a label, then its cards side by side (stacked on a phone), joined to the level above by a line.
function Level({ label, nodes, office, hits, first }: { label: string; nodes: ChartNode[]; office: string | null; hits: Set<ChartNode>; first?: boolean }) {
  if (!nodes.length) return null;
  return (
    <div className="flex flex-col items-center">
      {!first && <span aria-hidden className="h-5 w-px bg-hair" />}
      <div className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-ink-500">{label}</div>
      <div className="flex w-full flex-wrap justify-center gap-2.5">
        {nodes.map((n, i) => <NodeCard key={`${n.role}-${n.staff_id}-${n.dept_id}-${n.section_id}-${i}`} n={n} office={office} hit={hits.has(n)} />)}
      </div>
    </div>
  );
}

// A collapsible group (a section, a department, another campus). Opens itself when a search matches inside it.
function Group({ title, sub, count, forced, children }: { title: string; sub?: string; count: number; forced: boolean; children: React.ReactNode }) {
  const [toggled, setToggled] = useState(false);
  const open = forced || toggled;
  return (
    <div className="w-full rounded-sm border border-hair bg-surface">
      <button type="button" onClick={() => setToggled(!open)} aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-panel">
        <span className="min-w-0">
          <span className="block truncate text-[13.5px] font-semibold text-ink-900">{title}</span>
          {sub && <span className="block truncate text-[12px] text-ink-500">{sub}</span>}
        </span>
        <span className="shrink-0 text-[12px] text-ink-500">{count} {count === 1 ? "person" : "people"} {open ? "▴" : "▾"}</span>
      </button>
      {open && <div className="flex flex-wrap gap-2.5 border-t border-hair p-3">{children}</div>}
    </div>
  );
}

function dedupe(list: ChartNode[]) {
  const seen = new Set<string>();
  return list.filter((n) => { const k = `${n.role}|${n.staff_id}|${n.dept_id}|${n.section_id}|${n.campus_id}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
const byGroupThenSort = (a: ChartNode, b: ChartNode) =>
  OFFICE_GROUPS.indexOf(a.grp) - OFFICE_GROUPS.indexOf(b.grp) || a.sort - b.sort || a.person.localeCompare(b.person);

export function HierarchyChart({ nodes, institution, office }: { nodes: ChartNode[]; institution: string; office: string | null }) {
  const [q, setQ] = useState("");
  const all = useMemo(() => dedupe(nodes), [nodes]);
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase();
    return new Set(t.length >= 2 ? all.filter((n) => textOf(n).includes(t)) : []);
  }, [all, q]);
  const searching = q.trim().length >= 2;

  const uni = all.filter((n) => n.university_level && n.tier !== "campus");
  const own = all.filter((n) => !n.university_level && n.tier !== "campus");
  const sorted = (tier: ChartNode["tier"], list: ChartNode[]) => list.filter((n) => n.tier === tier).sort(byGroupThenSort);

  // schools: sections; colleges: departments (faculty + HoD/coordinators with that department)
  const sections = useMemo(() => {
    const m = new Map<number, { name: string; list: ChartNode[] }>();
    for (const n of own) if (n.tier === "class" && n.section_id != null) {
      const g = m.get(n.section_id) ?? { name: n.section ?? "Class", list: [] };
      g.list.push(n); m.set(n.section_id, g);
    }
    return [...m.values()].map((g) => ({ ...g, list: g.list.sort((a, b) => a.sort - b.sort || a.person.localeCompare(b.person)) }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [own]);
  const departments = useMemo(() => {
    const m = new Map<number, { name: string; unit: string | null; list: ChartNode[] }>();
    for (const n of own) if ((n.tier === "faculty" || n.tier === "academic") && n.dept_id != null) {
      const g = m.get(n.dept_id) ?? { name: n.dept ?? "Department", unit: n.faculty_unit, list: [] };
      g.list.push(n); m.set(n.dept_id, g);
    }
    return [...m.values()].map((g) => ({ ...g, list: g.list.sort((a, b) => a.sort - b.sort || a.person.localeCompare(b.person)) }))
      .sort((a, b) => (a.unit ?? "").localeCompare(b.unit ?? "") || a.name.localeCompare(b.name));
  }, [own]);
  const campuses = useMemo(() => {
    const m = new Map<number, { name: string; list: ChartNode[] }>();
    for (const n of all) if (n.tier === "campus" && n.campus_id != null) {
      const g = m.get(n.campus_id) ?? { name: n.campus ?? "Campus", list: [] };
      g.list.push(n); m.set(n.campus_id, g);
    }
    return [...m.values()].map((g) => ({ ...g, list: g.list.sort(byGroupThenSort) })).sort((a, b) => a.name.localeCompare(b.name));
  }, [all]);
  const academicNoDept = own.filter((n) => n.tier === "academic" && n.dept_id == null).sort(byGroupThenSort);
  const offices = sorted("office", own);
  const anyHit = (list: ChartNode[]) => searching && list.some((n) => hits.has(n));

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Input id="chart-search" aria-label="Search the chart by name, role or what they handle" placeholder="Search: fees, bus, hall ticket, a name"
          value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" />
        {searching && <span className="text-[12.5px] text-ink-500">{hits.size ? `${hits.size} match${hits.size === 1 ? "" : "es"} highlighted` : "Nobody matches that search."}</span>}
      </div>

      {uni.length > 0 && (
        <section aria-label="University" className="mb-8 rounded-sm border border-hair bg-panel p-4">
          <h2 className="mb-3 text-center text-[13px] font-semibold text-ink-900">University</h2>
          <Level first label="Governing" nodes={sorted("top", uni)} office={office} hits={hits} />
          <Level first={!sorted("top", uni).length} label="Leadership" nodes={sorted("head", uni)} office={office} hits={hits} />
          <Level label="University offices" nodes={[...sorted("office", uni), ...sorted("academic", uni)]} office={office} hits={hits} />
        </section>
      )}

      <section aria-label={institution}>
        {uni.length > 0 && <h2 className="mb-3 text-center text-[13px] font-semibold text-ink-900">{institution}</h2>}
        <Level first label="Management" nodes={sorted("top", own)} office={office} hits={hits} />
        <Level first={!sorted("top", own).length} label="Head of the institution" nodes={sorted("head", own)} office={office} hits={hits} />
        <Level label="Offices: contact for fees, records, exams, hostel, transport, health" nodes={offices} office={office} hits={hits} />
        <Level label="Academic" nodes={academicNoDept} office={office} hits={hits} />

        {departments.length > 0 && (
          <div className="flex flex-col items-center">
            <span aria-hidden className="h-5 w-px bg-hair" />
            <div className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-ink-500">Departments</div>
            <div className="grid w-full gap-2 md:grid-cols-2">
              {departments.map((d) => (
                <Group key={d.name} title={d.name} sub={[d.unit, d.list.filter((n) => n.tier === "academic").map((n) => `${n.role}: ${n.person}`).join(" · ")].filter(Boolean).join(" · ")}
                  count={new Set(d.list.map((n) => n.staff_id)).size} forced={anyHit(d.list)}>
                  {d.list.map((n, i) => <NodeCard key={`${n.role}-${n.staff_id}-${i}`} n={n} office={office} hit={hits.has(n)} />)}
                </Group>
              ))}
            </div>
          </div>
        )}

        {sections.length > 0 && (
          <div className="flex flex-col items-center">
            <span aria-hidden className="h-5 w-px bg-hair" />
            <div className="mb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-ink-500">Classes: class teacher and subject teachers</div>
            <div className="grid w-full gap-2 md:grid-cols-2 xl:grid-cols-3">
              {sections.map((s) => {
                const ct = s.list.find((n) => n.access === "class_teacher");
                return (
                  <Group key={s.name} title={s.name} sub={ct ? `Class teacher: ${ct.person}` : "No class teacher yet"}
                    count={new Set(s.list.map((n) => n.staff_id)).size} forced={anyHit(s.list)}>
                    {s.list.map((n, i) => <NodeCard key={`${n.role}-${n.staff_id}-${i}`} n={n} office={office} hit={hits.has(n)} />)}
                  </Group>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {campuses.length > 0 && (
        <section aria-label="Other campuses" className="mt-8">
          <h2 className="mb-2 text-[13px] font-semibold text-ink-900">Other campuses</h2>
          <div className="grid gap-2 md:grid-cols-2">
            {campuses.map((c) => (
              <Group key={c.name} title={c.name} sub="Offices" count={new Set(c.list.map((n) => n.staff_id)).size} forced={anyHit(c.list)}>
                {c.list.map((n, i) => <NodeCard key={`${n.role}-${n.staff_id}-${i}`} n={n} office={office} hit={hits.has(n)} />)}
              </Group>
            ))}
          </div>
        </section>
      )}

      {!all.length && <p className="text-[13px] text-ink-500">No one is listed yet. Contact the institution office.</p>}
    </div>
  );
}
