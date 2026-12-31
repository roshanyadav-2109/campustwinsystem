"use client";
// The students of one class, for its teachers, the head and the office. The row opens the student at the side: contact first, then progress, the full profile and,
// for the class teacher (a limited form) and the office, Edit.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Btn, Chip, Face, Note } from "@/ui/parts";
import { OpenButton, SidePanel } from "@/ui/kit";
import { Phone } from "@/ui/phone";
import { SmartTable } from "@/ui/smart-table";
import { RosterSummary, pickPupils, type Marks, type Ticks } from "./roster-summary";
import { ContactCard } from "@/ui/contact-card";
import { Dialog, StudentForm, type FormStudent } from "@/components/students/student-form";
import { saveStudent, updateStudentDetails } from "@/app/dashboard/students/manage/actions";
import type { SectionRef } from "@/app/dashboard/students/manage/rules";
import { genderLabel } from "@/lib/gender";
import { parentsOf } from "@/lib/parents";
import tb from "./teacher.module.css";

type Item = { id: number; name: string; admissionNo: string; roll: number | null; photo?: string | null; gender?: string | null };
const age = (dob: string) => { const d = new Date(dob), n = new Date(); return n.getFullYear() - d.getFullYear() - (n < new Date(n.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0); };
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function StudentRoster({ roster, records, sectionId, yearId, canEdit, office, higherEd, sections, filters, today = {}, marks = {} }: {
  /** every student's mark on the last marked days */
  marks?: Marks;
  /** today's mark for each student (present, absent, late, leave); empty before attendance is taken */
  today?: Record<number, string>;
  roster: Item[]; records: FormStudent[]; sectionId: number; yearId: number; canEdit: boolean; /** the office and the principal edit the whole record, a class teacher the limited form */ office?: boolean; higherEd: boolean; sections: SectionRef[]; filters: React.ReactNode;
}) {
  const router = useRouter();
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<FormStudent | null>(null);
  const [saved, setSaved] = useState(false);
  const byId = new Map(records.map((r) => [r.id, r]));
  const phoneOf = (r?: FormStudent) => r?.phone || r?.guardians?.find((x) => x.phone)?.phone || r?.guardian?.phone || null;
  const sex = (g: string | null | undefined) => (g === "female" ? (higherEd ? "Female" : "Girl") : g === "male" ? (higherEd ? "Male" : "Boy") : genderLabel(g));
  const noPhone = records.filter((r) => !phoneOf(r)).length;
  const mark = (m?: string) => (m === "present" ? "Present" : m === "absent" ? "Absent" : m === "late" ? "Late" : m === "leave" ? "On leave" : m ? m.charAt(0).toUpperCase() + m.slice(1) : "Not marked");
  const [ticks, setTicks] = useState<Ticks>({ gender: [], today: [], gap: [] });
  const gaps = [
    { key: "photo", label: "Photo", no: (r: FormStudent) => !roster.find((x) => x.id === r.id)?.photo }, { key: "phone", label: "Phone", no: (r: FormStudent) => !phoneOf(r) },
    { key: "father", label: "Father", no: (r: FormStudent) => { const p = parentsOf(r); return !p.father && !p.guardian; } }, { key: "mother", label: "Mother", no: (r: FormStudent) => { const p = parentsOf(r); return !p.mother && !p.guardian; } }, { key: "dob", label: "Born", no: (r: FormStudent) => !r.dob },
  ];
  const pupils = roster.map((r) => { const x = byId.get(r.id); return { id: r.id, gender: x?.gender ?? r.gender ?? "", gaps: x ? gaps.filter((q) => q.no(x)).map((q) => q.key) : [] }; });
  const left = new Set(pickPupils(pupils, ticks, today).map((p) => p.id));
  // a gap every student shares is said once above the table, not on every row
  const somePhone = noPhone < records.length;
  const s = roster.find((r) => r.id === openId), rec = s && byId.get(s.id), g = rec?.guardian;

  return (
    <>
      {filters}
      {saved && <div className="mb-3"><Note ok>Changes saved</Note></div>}
      <RosterSummary pupils={pupils} marks={marks} today={today} ticks={ticks} onTicks={setTicks} gaps={records.length ? gaps : []}
        genders={[{ key: "male", label: higherEd ? "Male" : "Boys" }, { key: "female", label: higherEd ? "Female" : "Girls" }, { key: "other", label: "Other" }]} />
      {/* a sheet-like table (owner, 26 Dec 2026): the ticks in the blocks filter the rows, every heading sorts and filters, headings drag */}
      <SmartTable id={`students-${office ? "office" : "staff"}`} rows={roster.filter((r) => left.has(r.id))} rowKey={(r) => r.id} className={tb.table}
        onOpen={(r) => { setSaved(false); setOpenId(r.id); }}
        cols={[
          { key: "roll", label: "Roll", text: (r) => (r.roll ?? "").toString(), sortBy: (r) => r.roll ?? 9999, cell: (r) => r.roll ?? "", className: "w-px whitespace-nowrap tabular-nums" },
          { key: "name", label: "Student", head: true, text: (r) => r.name, cell: (r) => <span className="flex min-w-0 items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} official={false} size={30} /><span className="min-w-0 lg:whitespace-nowrap">{r.name}</span></span>, noFilter: true },
          { key: "adm", label: "Admission no", text: (r) => r.admissionNo, cell: (r) => r.admissionNo, className: "whitespace-nowrap max-lg:hidden", noFilter: true },
          ...(Object.keys(today).length ? [{ key: "today", label: "Today", text: (r: Item) => mark(today[r.id]), cell: (r: Item) => <span className={today[r.id] === "absent" ? "text-[var(--k-alert)]" : ""}>{mark(today[r.id])}</span>, className: "whitespace-nowrap" }] : []),
          ...(records.length ? [
            { key: "gender", label: "Gender", text: (r: Item) => sex(byId.get(r.id)?.gender), cell: (r: Item) => sex(byId.get(r.id)?.gender), className: "whitespace-nowrap max-lg:hidden" },
            { key: "dob", label: "Date of birth", text: (r: Item) => { const d = byId.get(r.id)?.dob; return d ? longDay(d) : ""; }, sortBy: (r: Item) => byId.get(r.id)?.dob ?? "", cell: (r: Item) => { const d = byId.get(r.id)?.dob; return d ? longDay(d) : ""; }, className: "whitespace-nowrap tabular-nums max-lg:hidden", noFilter: true },
            // a Guardian column only when someone in this class has one
            ...(["father", "mother", "guardian"] as const).filter((k) => k !== "guardian" || records.some((r) => parentsOf(r).guardian)).map((k) => ({
              key: k, label: k.charAt(0).toUpperCase() + k.slice(1), text: (r: Item) => parentsOf(byId.get(r.id))[k]?.fullName ?? "", cell: (r: Item) => parentsOf(byId.get(r.id))[k]?.fullName ?? "", className: "whitespace-nowrap max-lg:hidden", noFilter: true,
            })),
            { key: "phone", label: "Phone", text: (r: Item) => phoneOf(byId.get(r.id)) ?? "", cell: (r: Item) => phoneOf(byId.get(r.id)) ? <Phone value={phoneOf(byId.get(r.id))} /> : (somePhone ? <Chip tone="bad">No phone</Chip> : ""), className: "whitespace-nowrap tabular-nums max-lg:hidden", noFilter: true },
          ] : []),
        ]}
        tail={(r) => <OpenButton label={`Open ${r.name}`} open={openId === r.id} onClick={() => { setSaved(false); setOpenId(r.id); }} />} />

      <SidePanel open={!!s} onClose={() => setOpenId(null)} title={s?.name ?? "Student"} foot={s && <>
        <Btn kind="primary" href={`/dashboard/progress?studentId=${s.id}&section=${sectionId}&year=${yearId}`}>Progress</Btn>
        <Btn href={`/dashboard/students/${s.id}`}>Full profile</Btn>
        {canEdit && rec && <Btn icon="edit" onClick={() => { setOpenId(null); setEditing(rec); }}>Edit</Btn>}
      </>}>
        {s && (() => {
          // the person at the top, then short sections on the white panel (owner, 26 Dec 2026: no boxes, no call buttons);
          // each parent on their own (Father, Mother, Guardian), never one "Parent"
          const ps = rec?.guardians?.length ? rec.guardians : g ? [g] : [];
          const word = (rel: string | null) => (rel ? rel.charAt(0).toUpperCase() + rel.slice(1) : "Guardian");
          return (
            <ContactCard name={s.name} photo={s.photo} gender={s.gender}
              sub={[rec?.classSection, s.roll != null ? `Roll ${s.roll}` : null].filter(Boolean).join(", ")}
              people={ps.map((x) => ({
                name: x.fullName, role: word(x.relation),
                lines: [x.phone ? <Phone value={x.phone} /> : null, x.email ? <a href={`mailto:${x.email}`}>{x.email}</a> : null],
              }))}
              sections={[{ title: "Student", rows: [
                ["Admission no", s.admissionNo],
                ["Date of birth", rec?.dob ? `${longDay(rec.dob)} (${age(rec.dob)} years)` : null],
                ["Gender", rec?.gender ? sex(rec.gender) : null],
                ["Primary phone", rec?.phone ? <Phone value={rec.phone} /> : null],
                ["Email", rec?.email],
              ] }]} />
          );
        })()}
      </SidePanel>

      {editing && (
        <Dialog title={`Edit ${editing.fullName}`} onClose={() => setEditing(null)}>
          <StudentForm student={editing} sections={sections} limited={!office} onSave={office ? saveStudent : updateStudentDetails} onCancel={() => setEditing(null)}
            onDone={() => { setEditing(null); setSaved(true); router.refresh(); }} />
        </Dialog>
      )}
    </>
  );
}
