"use client";
// "Who to contact" as a student or parent uses it: three views, each one table with the phone number in the row and the way to
// call or write in the side panel. Staff see the same three views, with their own card and the switch from staff-contacts.tsx.
import { useState } from "react";
import { showPhone, telHref } from "@/lib/phone";
import { Phone } from "@/ui/phone";
import type { ChartNode, Contact, FacultyRow } from "@/lib/data/contacts";
import { Btn, Face } from "@/ui/parts";
import { Facts, None, Records, type RecordFilter } from "@/components/student/record-list";

const GROUPS = ["For you", "Leadership", "Offices", "Administration", "Exams", "Academic", "Campus life", "Transport", "Health"];
const rank = (g: string) => { const i = GROUPS.indexOf(g); return i < 0 ? 99 : i; };
const tel = telHref;
const NOBODY = "No one is listed yet. Contact the institution office.";
const pick = (label: string, key: string, values: string[]): RecordFilter[] => (values.length > 1 ? [{ key, label, options: [{ value: "", label: "All" }, ...values.map((v) => ({ value: v, label: v }))] }] : []);

function Copyable({ value, href }: { value: string; href: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="flex items-center gap-2">
      <a href={href} className="min-w-0 break-all underline underline-offset-3">{value}</a>
      <Btn size={28} className="ml-auto" aria-label={`Copy ${value}`} onClick={() => { navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }).catch(() => {}); }}>{done ? "Copied" : "Copy"}</Btn>
    </span>
  );
}

type Reach = { work_phone: string | null; work_email: string | null };
const reachFacts = (c: Reach & { office_room: string | null; hours: string | null }, office: string | null): [string, React.ReactNode][] => [
  ["Phone", c.work_phone && <Copyable key="p" value={showPhone(c.work_phone)} href={tel(c.work_phone)} />], ["Email", c.work_email && <Copyable key="e" value={c.work_email} href={`mailto:${c.work_email}`} />],
  ["Room", c.office_room], ["Hours", c.hours],
  ["Reach them", !c.work_phone && !c.work_email && (office ? <a key="o" href={tel(office)} className="underline underline-offset-3">Through the office, {showPhone(office)}</a> : "Through the institution office")],
];
const reachFoot = (c: Reach) => (c.work_phone || c.work_email) && (
  <div className="flex gap-2">
    {c.work_phone && <a href={tel(c.work_phone)} className="kc-btn kc-btn-primary kc-btn-md flex-1">Call</a>}
    {c.work_email && <a href={`mailto:${c.work_email}`} className={`kc-btn kc-btn-md flex-1 ${c.work_phone ? "kc-btn-subtle" : "kc-btn-primary"}`}>Write an email</a>}
  </div>
);
const phone = (c: Reach) => (c.work_phone ? <Phone key="p" value={c.work_phone} /> : "Through the office");

export function ForYou({ contacts, office }: { contacts: Contact[]; office: string | null }) {
  const kids = [...new Map(contacts.filter((c) => c.for_student != null).map((c) => [String(c.for_student), c.student_name ?? "Child"])).entries()];
  const list = contacts.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c.grp) - rank(b.c.grp) || a.i - b.i);
  const groups = [...new Set(list.map((x) => x.c.grp))];
  if (!list.length) return <None>{NOBODY}</None>;
  return (
    <Records label="Who to contact" size={40} search="Fees, bus, exams, a name"
      columns={[{ label: "Contact for", width: "30%" }, { label: "Person" }, { label: "Role", width: "24%" }, { label: "Phone", width: "17%" }]}
      filters={[...(kids.length > 1 ? [{ key: "child", label: "Child", start: kids[0][0], options: kids.map(([value, label]) => ({ value, label })) }] : []), ...pick("Office", "grp", groups)]}
      rows={list.map(({ c, i }) => {
        const where = [c.unit, c.campus].filter(Boolean).join(", ");
        return {
          id: `${c.staff_id}-${i}`, name: c.person, cells: [c.handles, <span key="n" className="flex items-center gap-3"><Face name={c.person} photo={c.photo} gender={c.gender} size={28} />{c.person}</span>, where ? `${c.role}, ${where}` : c.role, phone(c)], find: `${c.role} ${c.handles} ${where}`,
          tags: { grp: c.grp, child: c.for_student == null ? kids.map((k) => k[0]).join("|") : String(c.for_student) },
          body: <Facts facts={[["Contact for", c.handles], ["Role", c.role], ["Where", where], ...reachFacts(c, office)]} />, foot: reachFoot(c),
        };
      })} />
  );
}

export function Faculty({ rows, enabled, office }: { rows: FacultyRow[]; enabled: boolean; office: string | null }) {
  if (!enabled) return <None>The faculty directory is off. Contact the institution office.</None>;
  return (
    <Records label="Faculty directory" none="No faculty are listed yet." search="Name, department or course"
      columns={[{ label: "Name", width: "24%" }, { label: "Department", width: "20%" }, { label: "Teaches this semester" }, { label: "Cabin", width: "13%" }, { label: "Office hours", width: "16%" }]}
      filters={pick("Department", "dept", [...new Set(rows.map((r) => r.dept))])}
      rows={rows.map((r) => ({
        id: r.staff_id, name: r.full_name, tags: { dept: r.dept }, find: `${r.dept} ${r.designation} ${r.courses.map((c) => `${c.code} ${c.name}`).join(" ")}`,
        cells: [<span key="n" className="flex items-center gap-3"><Face name={r.full_name} photo={r.photo} gender={r.gender} size={28} />{r.full_name}</span>, r.dept, r.courses.map((c) => c.name).join(", "), r.office_room ?? "", r.hours ?? ""],
        body: (
          <>
            <Facts facts={[["Role", r.designation], ["Department", r.dept], ...reachFacts(r, office)]} />
            {r.courses.length > 0 && <Facts facts={r.courses.map((c): [string, string] => [c.code, c.name])} />}
            <Facts facts={[["Qualifications", r.qualifications ?? "Not added"], ["Specialisation", r.specialisation ?? "Not added"], ["About", r.bio ?? "Not added"]]} />
          </>
        ),
        foot: reachFoot(r),
      }))} />
  );
}

// the order of the institution, from the top
const LEVELS = ["University", "Management", "Head of the institution", "Offices", "Academic", "Departments", "Classes", "Other campuses"];
function level(n: ChartNode) {
  if (n.tier === "campus") return "Other campuses";
  if (n.university_level) return "University";
  if (n.tier === "top") return "Management";
  if (n.tier === "head") return "Head of the institution";
  if (n.tier === "office") return "Offices";
  if (n.tier === "class") return "Classes";
  return n.dept_id != null ? "Departments" : "Academic";
}

export function Everyone({ nodes, office }: { nodes: ChartNode[]; office: string | null }) {
  const seen = new Set<string>();
  const list = nodes.filter((n) => { const k = `${n.role}|${n.staff_id}|${n.dept_id}|${n.section_id}|${n.campus_id}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((n) => ({ n, l: level(n), where: [n.section, n.dept, n.campus].filter(Boolean).join(", ") }))
    .sort((a, b) => LEVELS.indexOf(a.l) - LEVELS.indexOf(b.l) || a.where.localeCompare(b.where, undefined, { numeric: true }) || a.n.sort - b.n.sort || a.n.person.localeCompare(b.n.person));
  if (!list.length) return <None>{NOBODY}</None>;
  const levels = LEVELS.filter((l) => list.some((x) => x.l === l));
  return (
    <Records label="The whole institution" size={40} search="Fees, bus, hall ticket, a name"
      columns={[{ label: "Level", width: "18%", wide: true }, { label: "Person", width: "24%" }, { label: "Role", width: "20%" }, { label: "Class or department" }, { label: "Phone", width: "16%" }]}
      filters={pick("Level", "level", levels)}
      rows={list.map(({ n, l, where }, i) => ({
        id: `${n.staff_id}-${i}`, name: n.person, group: l, tags: { level: l }, find: `${n.role} ${n.handles} ${where} ${n.faculty_unit ?? ""}`,
        cells: [l, <span key="n" className="flex items-center gap-3"><Face name={n.person} photo={n.photo} gender={n.gender} size={28} />{n.person}</span>, n.role, where, phone(n)],
        body: <Facts facts={[["Contact for", n.handles], ["Role", n.role], ["Faculty", n.faculty_unit], ["Department", n.dept], ["Class", n.section], ["Campus", n.campus], ...reachFacts(n, office)]} />,
        foot: reachFoot(n),
      }))} />
  );
}
