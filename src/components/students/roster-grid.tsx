"use client";
import Link from "@/components/ui/hover-link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightIcon } from "@/components/icons";
import { Dialog, StudentForm, type FormStudent } from "@/components/students/student-form";
import { saveStudent, updateStudentDetails } from "@/app/dashboard/students/manage/actions";
import type { SectionRef } from "@/app/dashboard/students/manage/rules";

type RosterItem = { id: number; name: string; admissionNo: string; roll: number | null; photo?: string | null };

// The student's photo, or their initials on a soft grey disc when there is none.
function Face({ name, photo, size }: { name: string; photo?: string | null; size: number }) {
  const initials = name.split(" ").filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return photo ? (
    // eslint-disable-next-line @next/next/no-img-element -- small stored photo, sized here
    <img src={photo} alt="" width={size} height={size} loading="lazy" className="shrink-0 rounded-full bg-[#e9e9eb] object-cover" style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full bg-[#e9e9eb] font-semibold text-ink-700" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>{initials}</span>
  );
}

// A section's students as cards. When the viewer may edit (the class teacher
// of this section, or the office) each card gets an Edit button.
export function RosterGrid({
  roster, records, sectionId, yearId, mode, sections,
}: {
  roster: RosterItem[];
  records: FormStudent[];
  sectionId: number;
  yearId: number;
  mode: "none" | "teacher" | "office";
  sections: SectionRef[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<FormStudent | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const byId = new Map(records.map((r) => [r.id, r]));
  // Columns with nothing in them for this section are left out, not filled with dashes.
  const hasGuardian = records.some((r) => r.guardian?.fullName);
  const hasPhone = records.some((r) => r.guardian?.phone || r.phone);

  return (
    <div>
      {note && <p role="status" className="mb-3 text-[13px] font-medium text-up">{note}</p>}
      {/* Desktop: the section as a register, one ruled line per student (docs/design/campustwin/desktop.md) */}
      <table className="t-register hidden w-full text-[14px] lg:table">
        <thead>
          <tr className="border-b border-ink-900 text-left text-[12px] font-normal text-muted">
            <th className="w-14 py-2 pr-3 font-medium">Roll</th>
            <th className="py-2 pr-4 font-medium">Student</th>
            {hasGuardian && <th className="py-2 pr-4 font-medium">Guardian</th>}
            {hasPhone && <th className="py-2 pr-4 font-medium">Phone</th>}
            <th className="py-2 font-medium"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {roster.map((s) => {
            const rec = byId.get(s.id);
            const g = rec?.guardian;
            const phone = g?.phone || rec?.phone;
            return (
              <tr key={s.id} className="group border-b border-[#ececee] transition-colors hover:bg-[#f6f6f7]">
                <td className="py-2 pr-3 tabular text-muted">{s.roll ?? "–"}</td>
                <td className="py-2 pr-4">
                  <span className="flex items-center gap-3">
                    <Face name={s.name} photo={s.photo} size={36} />
                    <span className="min-w-0">
                      <Link prefetch={false} href={`/dashboard/progress?studentId=${s.id}&section=${sectionId}&year=${yearId}`}
                        className="font-medium text-ink-900 hover:underline">{s.name}</Link>
                      <span className="block text-[12px] tabular text-muted">{s.admissionNo}</span>
                    </span>
                  </span>
                </td>
                {hasGuardian && <td className="py-2 pr-4 text-ink-700">
                  {g ? <>{g.fullName}{g.relation && <span className="block text-[12px] text-muted">{g.relation}</span>}</> : <span className="text-[#a1a1aa]">—</span>}
                </td>}
                {hasPhone && <td className="py-2 pr-4 tabular text-ink-700">{phone || <span className="text-[#a1a1aa]">—</span>}</td>}
                <td className="py-2 text-right whitespace-nowrap">
                  <span className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                    <Link prefetch={false} href={`/dashboard/students/${s.id}`} aria-label={`Profile of ${s.name}`}
                      className="rounded-sm px-2 py-1 text-[13px] font-medium text-[#0b57d0] hover:bg-[#e8f0fe]">Profile</Link>
                    {mode !== "none" && rec && (
                      <button type="button" onClick={() => { setNote(null); setEditing(rec); }} aria-label={`Edit ${s.name}`}
                        className="ml-1 rounded-sm px-2 py-1 text-[13px] font-medium text-[#0b57d0] hover:bg-[#e8f0fe]">Edit</button>
                    )}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {/* Phone: cards */}
      <div className="grid gap-1.5 sm:grid-cols-2 lg:hidden">
        {roster.map((s) => {
          const rec = byId.get(s.id);
          return (
            <div key={s.id} className="flex items-center gap-1 rounded-sm border border-hair bg-surface pr-1.5 transition-colors hover:border-[#0F6CBD]">
              <Link prefetch={false} href={`/dashboard/progress?studentId=${s.id}&section=${sectionId}&year=${yearId}`}
                className="group flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2">
                <Face name={s.name} photo={s.photo} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-ink-900">{s.name}</span>
                  <span className="block truncate text-[12px] text-muted tabular">Roll {s.roll ?? "–"} · {s.admissionNo}</span>
                </span>
                <ArrowRightIcon size={15} className="text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink-900" />
              </Link>
              <Link prefetch={false} href={`/dashboard/students/${s.id}`} aria-label={`Profile of ${s.name}`}
                className="shrink-0 rounded-sm px-2 py-1 text-[12px] font-medium text-[#0F6CBD] hover:bg-panel">Profile</Link>
              {mode !== "none" && rec && (
                <button type="button" onClick={() => { setNote(null); setEditing(rec); }}
                  className="shrink-0 rounded-sm px-2 py-1 text-[12px] font-medium text-[#0F6CBD] hover:bg-[#EBF3FC]"
                  aria-label={`Edit ${s.name}`}>
                  Edit
                </button>
              )}
            </div>
          );
        })}
      </div>

      {editing && (
        <Dialog title={`Edit ${editing.fullName}`} onClose={() => setEditing(null)}>
          <StudentForm
            student={editing}
            sections={sections}
            limited={mode === "teacher"}
            onSave={mode === "office" ? saveStudent : updateStudentDetails}
            onCancel={() => setEditing(null)}
            onDone={() => { setEditing(null); setNote("Changes saved."); router.refresh(); }}
          />
        </Dialog>
      )}
    </div>
  );
}
