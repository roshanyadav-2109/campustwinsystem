"use client";
import { useState, useTransition } from "react";
import { createEnquiry } from "@/app/dashboard/admissions/actions";
import { DateField, NoteField, PickField, TextField } from "@/components/admissions/fields";
import { SaveLine } from "@/components/admissions/ct-parts";
import {
  EMAIL_RE, LIMITS, SOURCES, SOURCE_LABEL, cleanPhone, type ClassRef, type StaffRef,
} from "@/components/admissions/shared";

type Values = {
  childName: string; dateOfBirth: string; classId: string; guardianName: string; phone: string; email: string;
  address: string; previousSchool: string; message: string; source: string; assignedTo: string; nextFollowUp: string;
};

const BLANK: Values = {
  childName: "", dateOfBirth: "", classId: "", guardianName: "", phone: "", email: "",
  address: "", previousSchool: "", message: "", source: "walk_in", assignedTo: "", nextFollowUp: "",
};

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mt-5 first:mt-0">
      <legend className="mb-3 text-[14px] font-semibold">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

// The office's form for a new enquiry (walk-in, phone call, referral). Only the four
// fields the office always has are required; everything else can be filled in later.
export function EnquiryForm({
  classes, staff, onDone, onCancel,
}: {
  classes: ClassRef[];
  staff: StaffRef[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState<Values>(BLANK);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof Values) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  const today = new Date().toISOString().slice(0, 10);

  function check(): string | null {
    if (!v.childName.trim()) return "Enter the child's name.";
    if (!v.classId) return "Choose the class sought.";
    if (!v.guardianName.trim()) return "Enter the parent or guardian's name.";
    if (!cleanPhone(v.phone)) return "Enter a phone number with 8 to 15 digits.";
    if (v.email.trim() && !EMAIL_RE.test(v.email.trim())) return "Enter a valid email address, or leave it empty.";
    return null;
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = check();
    if (problem) { setError(problem); return; }
    setError(null);
    start(async () => {
      const res = await createEnquiry({
        ...v,
        classId: Number(v.classId) || null,
        assignedTo: Number(v.assignedTo) || null,
      });
      if (!res.ok) { setError(res.error); return; }
      onDone();
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Group title="Child">
        <div className="sm:col-span-2"><TextField label="Child's name" value={v.childName} max={LIMITS.name} onChange={set("childName")} autoFocus /></div>
        <PickField label="Class sought" value={v.classId} onChange={set("classId")} options={classes.map((c) => ({ value: String(c.id), label: c.name }))} />
        <DateField label="Date of birth" value={v.dateOfBirth} max={today} onChange={set("dateOfBirth")} optional />
        <div className="sm:col-span-2"><TextField label="Previous school" value={v.previousSchool} max={LIMITS.school} onChange={set("previousSchool")} optional /></div>
      </Group>

      <Group title="Parent or guardian">
        <TextField label="Name" value={v.guardianName} max={LIMITS.name} onChange={set("guardianName")} />
        <TextField label="Phone" type="tel" inputMode="tel" value={v.phone} max={20} onChange={set("phone")} />
        <TextField label="Email" type="email" value={v.email} max={LIMITS.email} onChange={set("email")} optional />
        <TextField label="Address" value={v.address} max={LIMITS.address} onChange={set("address")} optional />
      </Group>

      <Group title="Enquiry">
        <PickField label="Came by" value={v.source} onChange={set("source")} options={SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} />
        <PickField label="Looked after by" value={v.assignedTo} onChange={set("assignedTo")} none="No one yet" options={staff.map((s) => ({ value: String(s.id), label: s.name }))} />
        <DateField label="Next call" value={v.nextFollowUp} onChange={set("nextFollowUp")} optional />
        <div className="sm:col-span-2"><NoteField label="Note" value={v.message} max={LIMITS.message} onChange={set("message")} optional /></div>
      </Group>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <button type="submit" className="ct-btn ct-btn-primary" disabled={pending}>{pending ? "Saving…" : "Add enquiry"}</button>
        <button type="button" className="ct-btn ct-btn-quiet" onClick={onCancel} disabled={pending}>Cancel</button>
        <SaveLine m={error ? { ok: false, text: error } : null} className="ml-2" />
      </div>
    </form>
  );
}
