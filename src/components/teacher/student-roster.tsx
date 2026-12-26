"use client";
// The students of one class, for its teachers, the head and the office. The row opens the student at the side: contact first, then progress, the full profile and,
// for the class teacher (a limited form) and the office, Edit.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Btn, Chip, Face, Note, fmtNum } from "@/ui/parts";
import { FactsRow, OpenButton, SidePanel } from "@/ui/kit";
import { ContactCard, type ContactRow } from "@/ui/contact-card";
import { Dialog, StudentForm, type FormStudent } from "@/components/students/student-form";
import { saveStudent, updateStudentDetails } from "@/app/dashboard/students/manage/actions";
import type { SectionRef } from "@/app/dashboard/students/manage/rules";
import { genderLabel } from "@/lib/gender";
import { onControl } from "./go-row";
import tb from "./teacher.module.css";

type Item = { id: number; name: string; admissionNo: string; roll: number | null; photo?: string | null; gender?: string | null };
const age = (dob: string) => { const d = new Date(dob), n = new Date(); return n.getFullYear() - d.getFullYear() - (n < new Date(n.getFullYear(), d.getMonth(), d.getDate()) ? 1 : 0); };
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function StudentRoster({ roster, records, sectionId, yearId, canEdit, office, higherEd, sections, filters }: {
  roster: Item[]; records: FormStudent[]; sectionId: number; yearId: number; canEdit: boolean; /** the office and the principal edit the whole record, a class teacher the limited form */ office?: boolean; higherEd: boolean; sections: SectionRef[]; filters: React.ReactNode;
}) {
  const router = useRouter();
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<FormStudent | null>(null);
  const [saved, setSaved] = useState(false);
  const byId = new Map(records.map((r) => [r.id, r]));
  const phoneOf = (r?: FormStudent) => r?.guardian?.phone || r?.phone || null;
  const sex = (g: string | null | undefined) => (g === "female" ? (higherEd ? "Female" : "Girl") : g === "male" ? (higherEd ? "Male" : "Boy") : genderLabel(g));
  const count = (g: string) => records.filter((r) => r.gender === g).length;
  const photos = roster.filter((r) => r.photo).length, noPhone = records.filter((r) => !phoneOf(r)).length;
  // a gap every student shares is said once above the table, not on every row
  const somePhone = noPhone < records.length;
  const s = roster.find((r) => r.id === openId), rec = s && byId.get(s.id), g = rec?.guardian;

  return (
    <>
      <FactsRow facts={[
        ["Students", fmtNum(roster.length)],
        [higherEd ? "Female" : "Girls", count("female") || null], [higherEd ? "Male" : "Boys", count("male") || null],
        ["With photo", `${photos}/${roster.length}`],
        ["No phone", records.length ? <span className={noPhone ? "text-[var(--k-alert)]" : ""}>{noPhone}</span> : null],
      ]} />
      {filters}
      {saved && <div className="mb-3"><Note ok>Changes saved</Note></div>}
      <table className={`kc-stick w-full text-left ${tb.table}`}>
        <thead>
          <tr>
            <th className="w-px whitespace-nowrap">Roll</th><th>Student</th><th className="max-lg:hidden">Admission no</th>
            {records.length > 0 && <><th className="max-lg:hidden">Gender</th><th className="max-lg:hidden">Date of birth</th><th className="max-lg:hidden">Age</th><th className="max-lg:hidden">Parent</th><th className="max-lg:hidden">Phone</th></>}
            <th className="kc-go"><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        <tbody>
          {roster.map((r) => {
            const x = byId.get(r.id), phone = phoneOf(x);
            return (
              <tr key={r.id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) { setSaved(false); setOpenId(r.id); } }}>
                <td className="whitespace-nowrap tabular-nums">{r.roll ?? ""}</td>
                <th scope="row" className="font-normal"><span className="flex min-w-0 items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} official={false} size={30} /><span className="min-w-0">{r.name}</span></span></th>
                <td className="whitespace-nowrap max-lg:hidden">{r.admissionNo}</td>
                {records.length > 0 && <>
                  <td className="whitespace-nowrap max-lg:hidden">{sex(x?.gender)}</td>
                  <td className="whitespace-nowrap tabular-nums max-lg:hidden">{x?.dob ? longDay(x.dob) : ""}</td>
                  <td className="whitespace-nowrap tabular-nums max-lg:hidden">{x?.dob ? `${age(x.dob)} years` : ""}</td>
                  <td className="max-lg:hidden">{x?.guardian?.fullName ?? ""}</td>
                  <td className="whitespace-nowrap tabular-nums max-lg:hidden">{phone ?? (somePhone && x ? <Chip tone="bad">No phone</Chip> : "")}</td>
                </>}
                <td className="kc-go"><OpenButton label={`Open ${r.name}`} open={openId === r.id} onClick={() => { setSaved(false); setOpenId(r.id); }} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <SidePanel open={!!s} onClose={() => setOpenId(null)} title={s?.name ?? "Student"} foot={s && <>
        <Btn kind="primary" href={`/dashboard/progress?studentId=${s.id}&section=${sectionId}&year=${yearId}`}>Progress</Btn>
        <Btn href={`/dashboard/students/${s.id}`}>Full profile</Btn>
        {canEdit && rec && <Btn icon="edit" onClick={() => { setOpenId(null); setEditing(rec); }}>Edit</Btn>}
      </>}>
        {s && (() => {
          // like a phone contact (owner, 26 Dec 2026): picture, name, class line, quick actions, then the details in groups;
          // each parent on their own (Father, Mother, Guardian), never one "Parent"
          const ps = rec?.guardians?.length ? rec.guardians : g ? [g] : [];
          const word = (rel: string | null, i: number) => (rel ? rel.charAt(0).toUpperCase() + rel.slice(1) : i === 0 ? "Parent" : "Guardian");
          const main = ps.find((x) => x.phone) ?? null, mail = ps.find((x) => x.email) ?? null;
          return (
            <ContactCard name={s.name} photo={s.photo} gender={s.gender}
              sub={[s.roll != null ? `Roll ${s.roll}` : null, s.admissionNo].filter(Boolean).join(", ")}
              actions={[
                main?.phone ? { icon: "phone", label: "Call", href: `tel:${main.phone}` } : null,
                main?.phone ? { icon: "chat-text", label: "Message", href: `sms:${main.phone}` } : null,
                mail?.email ? { icon: "envelope-simple", label: "Email", href: `mailto:${mail.email}` } : null,
              ]}
              groups={[
                ...ps.map((x, i) => [
                  [word(x.relation, i), x.fullName],
                  ["Phone", x.phone ? <a href={`tel:${x.phone}`}>{x.phone}</a> : null],
                  ["Email", x.email ? <a href={`mailto:${x.email}`}>{x.email}</a> : null],
                ] as ContactRow[]),
                [
                  ["Date of birth", rec?.dob ? longDay(rec.dob) : null],
                  ["Gender", rec?.gender ? sex(rec.gender) : null],
                  ["Student phone", rec?.phone ? <a href={`tel:${rec.phone}`}>{rec.phone}</a> : null],
                  ["Student email", rec?.email],
                ],
              ]} />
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
