"use client";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { PhoneInput } from "@/ui/phone-input";
import { Btn, Note } from "@/ui/parts";
import { Field, Input, Label, Select } from "@/components/ui/field";
import { SidePanel, StateButton } from "@/ui/kit";
import { checkStudentInput, type Gender, type SectionRef, type StudentInput } from "@/app/dashboard/students/manage/rules";
import type { Result } from "@/app/dashboard/students/manage/actions";
import { GENDER_OPTIONS } from "@/lib/gender";
import { INCOME_BANDS, OCCUPATIONS } from "@/lib/data/profile-options";

// The student's details as the form needs them (from StudentRecord).
export type FormStudent = {
  id: number;
  fullName: string;
  admissionNo: string;
  dob: string | null;
  gender: Gender | null;
  photo?: string | null;
  email: string | null;
  phone: string | null;
  sectionId: number | null;
  classSection: string | null;
  rollNo: number | null;
  guardian: { id: number; fullName: string; relation: string | null; phone: string | null; email: string | null; occupation?: string | null; organisation?: string | null; incomeBand?: string | null } | null;
  guardians?: { id: number; fullName: string; relation: string | null; phone: string | null; email: string | null }[];
};

const RELATIONS = ["Father", "Mother", "Guardian", "Grandparent", "Uncle", "Aunt", "Brother", "Sister"];

function blank(sectionId: number | null): StudentInput {
  return {
    id: null, fullName: "", admissionNo: "", dob: "", gender: "", sectionId, rollNo: "", studentEmail: "", studentPhone: "",
    guardian: { id: null, fullName: "", relation: "Father", phone: "", email: "", occupation: "", organisation: "", incomeBand: "" },
    second: { id: null, fullName: "", relation: "Mother", phone: "", email: "" },
  };
}

function fromStudent(s: FormStudent): StudentInput {
  const other = s.guardians?.find((x) => x.id !== s.guardian?.id);
  const main = s.guardian?.relation?.trim().toLowerCase();
  return {
    id: s.id,
    fullName: s.fullName,
    admissionNo: s.admissionNo,
    dob: s.dob ?? "",
    gender: s.gender ?? "",
    sectionId: s.sectionId,
    rollNo: s.rollNo == null ? "" : String(s.rollNo),
    studentEmail: s.email ?? "",
    studentPhone: s.phone ?? "",
    guardian: {
      id: s.guardian?.id ?? null,
      fullName: s.guardian?.fullName ?? "",
      relation: s.guardian?.relation ?? (s.guardian ? "" : "Father"),
      phone: s.guardian?.phone ?? "",
      email: s.guardian?.email ?? "",
      occupation: s.guardian?.occupation ?? "",
      organisation: s.guardian?.organisation ?? "",
      incomeBand: s.guardian?.incomeBand ?? "",
    },
    second: { id: other?.id ?? null, fullName: other?.fullName ?? "", relation: other ? other.relation ?? "" : main === "mother" ? "Father" : "Mother", phone: other?.phone ?? "", email: other?.email ?? "" },
  };
}

// Add or edit one student. `limited` is the class teacher's version: the
// admission no and class are shown but cannot be changed.
export function StudentForm({
  student, sections, defaultSectionId = null, limited = false, onSave, onDone, onCancel, onSuggest, onDoneAnother,
}: {
  student: FormStudent | null;
  sections: SectionRef[];
  defaultSectionId?: number | null;
  limited?: boolean;
  onSave: (input: StudentInput) => Promise<Result>;
  onDone: () => void;
  onCancel: () => void;
  /** New student: the next free admission number, filled in if the box is still empty. */
  onSuggest?: () => Promise<string>;
  /** New student: "Add and add another" saves, then asks for a fresh form in the same class. */
  onDoneAnother?: (sectionId: number | null) => void;
}) {
  const id = useId();
  const [v, setV] = useState<StudentInput>(() => (student ? fromStudent(student) : blank(defaultSectionId)));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const another = useRef(false);
  useEffect(() => {
    if (student || !onSuggest) return;
    let live = true;
    void onSuggest().then((no) => { if (live && no) setV((p) => (p.admissionNo ? p : { ...p, admissionNo: no })); });
    return () => { live = false; };
  }, [student, onSuggest]);

  const set = <K extends keyof StudentInput>(k: K, val: StudentInput[K]) => setV((p) => ({ ...p, [k]: val }));
  const setG = (k: "fullName" | "relation" | "phone" | "email" | "occupation" | "organisation" | "incomeBand", val: string) => setV((p) => ({ ...p, guardian: { ...p.guardian, [k]: val } }));
  const setS = (k: "fullName" | "relation" | "phone" | "email", val: string) => setV((p) => ({ ...p, second: { ...p.second!, [k]: val } }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = checkStudentInput(v, limited);
    if (problem) { setError(problem); return; }
    setError(null);
    start(async () => {
      const res = await onSave(v);
      if (!res.ok) { setError(res.error); return; }
      if (another.current && onDoneAnother) onDoneAnother(v.sectionId); else onDone();
    });
  }

  const today = new Date().toISOString().slice(0, 10);
  // A class teacher can't add a parent record, only correct the one on file.
  const parentLocked = limited && !v.guardian.id;

  return (
    <form onSubmit={submit} noValidate>
      <h3 className="t-h2 text-ink-900">Student</h3>
      <div className="mt-4 grid gap-x-3 gap-y-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Full name" htmlFor={`${id}-name`}>
            <Input required id={`${id}-name`} value={v.fullName} autoFocus maxLength={120}
              onChange={(e) => set("fullName", e.target.value)} />
          </Field>
        </div>
        <Field label="Admission no" htmlFor={`${id}-adm`} hint={limited ? "Only the office can change this." : undefined}>
          <Input required={!limited} id={`${id}-adm`} value={v.admissionNo} disabled={limited} maxLength={40}
            onChange={(e) => set("admissionNo", e.target.value)} />
        </Field>
        <Field label="Class and section" htmlFor={`${id}-sec`} hint={limited ? "Only the office can change this." : undefined}>
          {limited ? (
            <Input id={`${id}-sec`} value={student?.classSection ?? "Not given"} disabled />
          ) : (
            <Select required id={`${id}-sec`} value={v.sectionId ?? ""} onChange={(e) => set("sectionId", Number(e.target.value) || null)}>
              <option value="">Choose</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Date of birth" htmlFor={`${id}-dob`}>
          <Input id={`${id}-dob`} type="date" value={v.dob} max={today} onChange={(e) => set("dob", e.target.value)} />
        </Field>
        <Field label="Gender" htmlFor={`${id}-gender`}>
          <Select required id={`${id}-gender`} value={v.gender} onChange={(e) => set("gender", e.target.value as Gender | "")}>
            <option value="">Choose</option>
            {GENDER_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <Field label="Roll no" htmlFor={`${id}-roll`}>
          <Input id={`${id}-roll`} inputMode="numeric" value={v.rollNo} maxLength={4}
            onChange={(e) => set("rollNo", e.target.value.replace(/\D/g, ""))} />
        </Field>
        <div className="sm:col-span-2"><Field label="Student's email" htmlFor={`${id}-semail`}>
          <Input id={`${id}-semail`} type="email" value={v.studentEmail} maxLength={120}
            onChange={(e) => set("studentEmail", e.target.value)} />
        </Field></div>
        <div className="sm:col-span-2"><Field label="Primary phone" htmlFor={`${id}-sphone`} hint="The number to call first. The father's or the mother's phone is needed too.">
          <PhoneInput id={`${id}-sphone`} required value={v.studentPhone} onChange={(x) => set("studentPhone", x)} />
        </Field></div>
      </div>

      <h3 className="t-h2 mt-9 text-ink-900">{v.guardian.relation.trim() || "Parent or guardian"}</h3>
      {parentLocked && (
        <p className="mt-2">No parent on record. Ask the office.</p>
      )}
      <div className="mt-4 grid gap-x-3 gap-y-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor={`${id}-pname`}>Name{(v.guardian.phone.trim() || v.guardian.email.trim()) && !parentLocked ? <span className="text-down"> *</span> : null}</Label>
          <Input id={`${id}-pname`} value={v.guardian.fullName} disabled={parentLocked} maxLength={120}
            onChange={(e) => setG("fullName", e.target.value)} />
        </div>
        <Field label="Relation" htmlFor={`${id}-rel`}>
          <Input id={`${id}-rel`} list={`${id}-rel-list`} value={v.guardian.relation} disabled={parentLocked} maxLength={40}
            placeholder="Father" onChange={(e) => setG("relation", e.target.value)} />
          <datalist id={`${id}-rel-list`}>
            {RELATIONS.map((r) => <option key={r} value={r} />)}
          </datalist>
        </Field>
        <div className="sm:col-span-2"><Field label="Phone" htmlFor={`${id}-phone`}>
          <PhoneInput id={`${id}-phone`} required={!parentLocked && !v.second?.phone} value={v.guardian.phone} disabled={parentLocked} onChange={(x) => setG("phone", x)} />
        </Field></div>
        <div className="sm:col-span-2"><Field label="Email" htmlFor={`${id}-email`}>
          <Input id={`${id}-email`} type="email" value={v.guardian.email} disabled={parentLocked} maxLength={120}
            onChange={(e) => setG("email", e.target.value)} />
        </Field></div>
        <Field label="Occupation" htmlFor={`${id}-occ`}>
          <Input id={`${id}-occ`} list={`${id}-occ-list`} value={v.guardian.occupation ?? ""} disabled={parentLocked} maxLength={80}
            onChange={(e) => setG("occupation", e.target.value)} />
          <datalist id={`${id}-occ-list`}>{OCCUPATIONS.map((o) => <option key={o} value={o} />)}</datalist>
        </Field>
        <div className="sm:col-span-2"><Field label="Organisation or employer" htmlFor={`${id}-org`}>
          <Input id={`${id}-org`} value={v.guardian.organisation ?? ""} disabled={parentLocked} maxLength={120}
            onChange={(e) => setG("organisation", e.target.value)} />
        </Field></div>
        <Field label="Annual income" htmlFor={`${id}-inc`}>
          <Input id={`${id}-inc`} list={`${id}-inc-list`} value={v.guardian.incomeBand ?? ""} disabled={parentLocked} maxLength={40}
            onChange={(e) => setG("incomeBand", e.target.value)} />
          <datalist id={`${id}-inc-list`}>{INCOME_BANDS.map((o) => <option key={o} value={o} />)}</datalist>
        </Field>
      </div>

      {(() => {
        const g = v.second!, off = limited && !g.id; // a class teacher corrects a parent on record; the office adds one
        if (off) return null;
        return <>
          <h3 className="t-h2 mt-9 text-ink-900">{g.relation.trim() || "Other parent"}</h3>
          <div className="mt-4 grid gap-x-3 gap-y-5 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Name" htmlFor={`${id}-p2name`}><Input id={`${id}-p2name`} required={!!(g.phone || g.email.trim())} value={g.fullName} maxLength={120} onChange={(e) => setS("fullName", e.target.value)} /></Field></div>
            <div className="sm:col-span-2"><Field label="Relation" htmlFor={`${id}-p2rel`}><Input id={`${id}-p2rel`} list={`${id}-rel-list`} value={g.relation} maxLength={40} onChange={(e) => setS("relation", e.target.value)} /></Field></div>
            <div className="sm:col-span-2"><Field label="Phone" htmlFor={`${id}-p2phone`}><PhoneInput id={`${id}-p2phone`} required={!v.guardian.phone} value={g.phone} onChange={(x) => setS("phone", x)} /></Field></div>
            <div className="sm:col-span-2"><Field label="Email" htmlFor={`${id}-p2email`}><Input id={`${id}-p2email`} type="email" value={g.email} maxLength={120} onChange={(e) => setS("email", e.target.value)} /></Field></div>
          </div>
        </>;
      })()}

      {error && <div className="mt-5"><Note ok={false}>{error}</Note></div>}
      <div className="mt-7 flex flex-wrap gap-2">
        <StateButton type="submit" state={pending ? "working" : "ready"} ready={student ? "Save changes" : "Add student"} working="Saving" done="Saved" onClick={() => { another.current = false; }} />
        {!student && onDoneAnother && <Btn type="submit" disabled={pending} onClick={() => { another.current = true; }}>Add and add another</Btn>}
        <Btn kind="quiet" onClick={onCancel} disabled={pending}>Cancel</Btn>
      </div>
    </form>
  );
}

// A form beside the page: the same side panel as everywhere. Closes on Escape or the close button.
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <SidePanel open onClose={onClose} title={title}>{children}</SidePanel>;
}
