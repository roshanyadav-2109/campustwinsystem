"use client";
import { useMemo, useState } from "react";
import type { Contact } from "@/lib/data/contacts";
import { Input } from "@/components/ui/field";

const GROUP_ORDER = ["For you", "Leadership", "Offices", "Administration", "Exams", "Academic", "Campus life", "Transport", "Health"];
const rank = (g: string) => { const i = GROUP_ORDER.indexOf(g); return i < 0 ? 99 : i; };
const tel = (p: string) => `tel:${p.replace(/[^0-9+]/g, "")}`;

function Line({ c }: { c: Contact }) {
  const where = [c.unit, c.campus].filter(Boolean).join(" · ");
  return (
    <li className="rounded-sm border border-hair bg-surface p-3">
      <div className="text-[13px] font-semibold text-ink-900">{c.role}{where ? <span className="font-normal text-ink-500"> · {where}</span> : null}</div>
      <div className="text-[12.5px] text-ink-500">{c.handles}</div>
      <div className="mt-1 text-[13.5px] text-ink-900">{c.person}</div>
      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px]">
        {c.work_phone && <a href={tel(c.work_phone)} className="text-[#0F6CBD] hover:underline">{c.work_phone}</a>}
        {c.work_email && <a href={`mailto:${c.work_email}`} className="break-all text-[#0F6CBD] hover:underline">{c.work_email}</a>}
        {c.office_room && <span className="text-ink-700">{c.office_room}</span>}
        {c.hours && <span className="text-ink-700">{c.hours}</span>}
        {!c.work_phone && !c.work_email && <span className="text-ink-500">Reach them through the institution office</span>}
      </div>
    </li>
  );
}

// The full chart: grouped columns that stack on a phone, with a search box (name, role or what they handle).
export function ContactsChart({ contacts }: { contacts: Contact[] }) {
  const [q, setQ] = useState("");
  const children = useMemo(() => [...new Map(contacts.filter((c) => c.for_student != null).map((c) => [c.for_student as number, c.student_name ?? "Child"])).entries()], [contacts]);
  const [child, setChild] = useState<number | null>(children[0]?.[0] ?? null);
  const groups = useMemo(() => {
    const t = q.trim().toLowerCase();
    const m = new Map<string, Contact[]>();
    for (const c of contacts) {
      if (child != null && c.for_student != null && c.for_student !== child) continue;
      if (t && !`${c.role} ${c.handles} ${c.person} ${c.unit ?? ""} ${c.campus ?? ""}`.toLowerCase().includes(t)) continue;
      m.set(c.grp, [...(m.get(c.grp) ?? []), c]);
    }
    return [...m.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [contacts, q, child]);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input id="contacts-search" aria-label="Search by name, role or what they handle" placeholder="Search: fees, bus, exams, a name" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" />
        {children.length > 1 && children.map(([id, name]) => (
          <button key={id} type="button" onClick={() => setChild(id)} aria-pressed={child === id}
            className={`h-9 rounded-sm border px-3 text-[13px] ${child === id ? "border-[#0F6CBD] bg-[#EBF3FC] font-semibold text-[#0F6CBD]" : "border-hair bg-surface text-ink-700"}`}>{name}</button>
        ))}
      </div>
      {!groups.length && <p className="text-[13px] text-ink-500">Nobody matches that search.</p>}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {groups.map(([g, list]) => (
          <section key={g} aria-label={g} className="min-w-0">
            <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-500">{g}</h2>
            <ul className="grid gap-2">{list.map((c, i) => <Line key={`${c.role}-${c.staff_id}-${i}`} c={c} />)}</ul>
          </section>
        ))}
      </div>
    </div>
  );
}
