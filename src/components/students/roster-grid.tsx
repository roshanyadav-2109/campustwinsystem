"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { RowBlock, Chip, IconBtn, Note, Kv } from "@/ui/parts";
import { Dialog, StudentForm, type FormStudent } from "@/components/students/student-form";
import { saveStudent, updateStudentDetails } from "@/app/dashboard/students/manage/actions";
import type { SectionRef } from "@/app/dashboard/students/manage/rules";

type RosterItem = { id: number; name: string; admissionNo: string; roll: number | null; photo?: string | null };

// A section's students as row blocks (rule 9): roll, photo, name (opens progress), admission no in mono,
// chips only for problems, the parent's phone, and icon actions. When the viewer may edit (the class
// teacher of this section, or the office) each row gets an Edit action.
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
  // A problem every student shares is said once in the summary, not on every row.
  const somePhoto = roster.some((s) => s.photo);
  const somePhone = records.some((r) => r.guardian?.phone || r.phone);
  const yrs = (dob: string) => { const d = new Date(dob), n = new Date(); return n.getFullYear() - d.getFullYear() - (n < new Date(n.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0); };

  return (
    <div>
      {note && <div className="px-5 pt-3"><Note ok>{note}</Note></div>}
      {roster.map((s) => {
        const rec = byId.get(s.id);
        const g = rec?.guardian;
        const phone = g?.phone || rec?.phone;
        const who = g ? `${g.fullName}${g.relation ? ` (${g.relation})` : ""}` : undefined;
        return (
          <RowBlock key={s.id} name={s.name} photo={s.photo} lead={s.roll ?? "–"} code={<Kv k="Adm no" v={s.admissionNo} />}
            href={`/dashboard/progress?studentId=${s.id}&section=${sectionId}&year=${yearId}`}
            chips={<>
              {somePhoto && !s.photo && <Chip tone="bad">No photo</Chip>}
              {somePhone && rec && !phone && <Chip tone="bad">No phone</Chip>}
            </>}
            aside={rec ? (
              // fixed-width columns so every row lines up: who they are, the parent, how to reach them
              <span className="hidden items-center gap-6 text-[14px] font-normal text-[var(--ct-text)] md:flex">
                <span className="w-24">{rec.gender === "female" ? "Girl" : rec.gender === "male" ? "Boy" : ""}{rec.dob ? ` ${yrs(rec.dob)} yrs` : ""}</span>
                <span className="w-44 truncate" title={who}>{g?.fullName ?? ""}</span>
                <span className="w-32 tabular-nums text-[var(--ct-muted)]">{phone ?? ""}</span>
              </span>
            ) : undefined}
            actions={<>
              <IconBtn icon="person" label={`Profile of ${s.name}`} href={`/dashboard/students/${s.id}`} />
              {mode !== "none" && rec && (
                <IconBtn icon="edit" label={`Edit ${s.name}`} title="Edit" onClick={() => { setNote(null); setEditing(rec); }} />
              )}
            </>} />
        );
      })}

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
