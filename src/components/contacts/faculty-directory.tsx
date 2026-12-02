"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/field";
import { setFacultyDirectory } from "@/app/dashboard/contacts/actions";
import type { FacultyRow } from "@/lib/data/contacts";

const tel = (p: string) => `tel:${p.replace(/[^0-9+]/g, "")}`;
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

// Teaching staff grouped by department. Courses come from the teaching allocation; everything else is what the person chose to show.
export function FacultyDirectory({ rows, enabled, canSwitch, student }: { rows: FacultyRow[]; enabled: boolean; canSwitch: boolean; student: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const hit = (r: FacultyRow) => !needle || r.full_name.toLowerCase().includes(needle) || r.dept.toLowerCase().includes(needle)
      || r.courses.some((c) => c.code.toLowerCase().includes(needle) || c.name.toLowerCase().includes(needle));
    const m = new Map<string, FacultyRow[]>();
    for (const r of rows) if (hit(r)) m.set(r.dept, [...(m.get(r.dept) ?? []), r]);
    return [...m.entries()];
  }, [rows, q]);
  return (
    <div className="space-y-4">
      {canSwitch && (
        <label className="flex items-center gap-2 text-[13px] text-ink-900">
          <input type="checkbox" checked={enabled} disabled={pending} onChange={(e) => start(async () => {
            const r = await setFacultyDirectory(e.target.checked); setErr(r.ok ? null : r.error); router.refresh();
          })} />
          Show the faculty directory to students and parents (staff always see it)
        </label>
      )}
      {err && <p role="alert" className="text-[13px] font-medium text-down">{err}</p>}
      {student && !enabled ? (
        <p className="text-[13px] text-ink-500">The faculty directory is not available. Please contact the institution office.</p>
      ) : (
        <>
          <Input aria-label="Search faculty by name, department or course" placeholder="Search by name, department or course" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-md" />
          {!groups.length && <p className="text-[13px] text-ink-500">{rows.length ? "No one matches." : "No faculty are listed yet."}</p>}
          {groups.map(([dept, list]) => (
            <section key={dept} aria-label={dept}>
              <h2 className="mb-2 text-[13px] font-semibold text-ink-900">{dept} <span className="font-normal text-ink-500">({list.length})</span></h2>
              <ul className="grid gap-3 md:grid-cols-2">
                {list.map((r) => {
                  const on = open === r.staff_id;
                  return (
                    <li key={r.staff_id} className="rounded-sm border border-hair bg-surface p-3 text-[13px]">
                      <div className="flex items-start gap-3">
                        {r.photo
                          ? <img src={r.photo} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" /> // eslint-disable-line @next/next/no-img-element
                          : <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#EBF3FC] text-[13px] font-semibold text-[#0F6CBD]">{initials(r.full_name)}</span>}
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-ink-900">{r.full_name}</p>
                          <p className="text-ink-700">{r.designation}, {r.dept}</p>
                          {r.courses.length > 0 && <p className="mt-1 text-ink-700">Teaches this semester: {r.courses.map((c) => `${c.code} ${c.name}`).join("; ")}</p>}
                          {(r.office_room || r.hours) && <p className="mt-1 text-ink-500">{[r.office_room && `Cabin: ${r.office_room}`, r.hours && `Office hours: ${r.hours}`].filter(Boolean).join(" · ")}</p>}
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {r.work_email && <a href={`mailto:${r.work_email}`} className="rounded-sm border border-[#0F6CBD] px-3 py-1.5 font-medium text-[#0F6CBD] hover:bg-[#EBF3FC]">Contact</a>}
                        {r.work_phone && <a href={tel(r.work_phone)} className="rounded-sm border border-hair px-3 py-1.5 font-medium text-ink-900 hover:bg-panel">Call {r.work_phone}</a>}
                        <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.staff_id)} className="rounded-sm px-2 py-1.5 font-medium text-[#0F6CBD] hover:underline">{on ? "Hide profile" : "View profile"}</button>
                      </div>
                      {on && (
                        <dl className="mt-2 space-y-1 border-t border-hair pt-2">
                          <div><dt className="inline font-medium text-ink-900">Qualifications: </dt><dd className="inline text-ink-700">{r.qualifications ?? "Not added"}</dd></div>
                          <div><dt className="inline font-medium text-ink-900">Specialisation: </dt><dd className="inline text-ink-700">{r.specialisation ?? "Not added"}</dd></div>
                          <div><dt className="inline font-medium text-ink-900">About: </dt><dd className="inline text-ink-700">{r.bio ?? "Not added"}</dd></div>
                          {r.work_email && <div><dt className="inline font-medium text-ink-900">Work email: </dt><dd className="inline text-ink-700">{r.work_email}</dd></div>}
                        </dl>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
