"use client";
// Sends one homework's marks to the marks register (database function homework_send_marks, 1081). The same marks list is updated
// when it is sent again.
import { markTerms } from "@/lib/terms";
import { useState } from "react";
import { sendHomeworkMarks } from "@/app/dashboard/homework/actions";
import { useAct } from "@/components/student/records";
import { Field } from "@/components/ui/field";
import { Btn, Input, Note, Select } from "@/ui/parts";

export type MarksForm = { term: number | null; type: number | null; max: number; sent_at: string | null; types: { id: number; name: string }[] };

export function SendHomeworkMarks({ id, title, form, higherEd, terms: perYear = 2, notHandedIn }: { id: number; title: string; form: MarksForm; higherEd: boolean; terms?: number; notHandedIn: number }) {
  const [type, setType] = useState(String(form.type ?? ""));
  const [term, setTerm] = useState(String(form.term ?? ""));
  const [max, setMax] = useState(String(form.max));
  const [name, setName] = useState("");
  const [missing, setMissing] = useState<"leave" | "zero" | "absent">("leave");
  const { pending, run, problem, said } = useAct();
  const terms = higherEd ? markTerms(perYear) : ["Term 1", "Term 2", "Term 3"];
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => sendHomeworkMarks({ id, type: Number(type), term: Number(term), max: Number(max), name, missing })); }}>
      <Field label="Kind of assessment *" htmlFor="hm-type">
        <Select id="hm-type" required value={type} onChange={(e) => setType(e.target.value)}><option value="" disabled>Choose</option>{form.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
      </Field>
      <Field label={higherEd ? "Semester *" : "Term *"} htmlFor="hm-term">
        <Select id="hm-term" required value={term} onChange={(e) => setTerm(e.target.value)}><option value="" disabled>Choose</option>{terms.map((t, i) => <option key={t} value={i + 1}>{t}</option>)}</Select>
      </Field>
      <Field label="Out of *" htmlFor="hm-max"><Input id="hm-max" required inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} /></Field>
      <Field label="Name of the marks list" htmlFor="hm-name"><Input id="hm-name" maxLength={160} placeholder={title} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {notHandedIn > 0 && (
        <Field label={`Not handed in (${notHandedIn}) *`} htmlFor="hm-miss">
          <Select id="hm-miss" value={missing} onChange={(e) => setMissing(e.target.value as typeof missing)}><option value="leave">Leave empty</option><option value="zero">Give 0</option><option value="absent">Mark absent</option></Select>
        </Field>
      )}
      {problem ? <Note ok={false}>{problem}</Note> : said && <Note ok>{said.text}</Note>}
      <Btn type="submit" kind="primary" disabled={pending || !type || !term || !max.trim()}>{pending ? "Sending" : form.sent_at ? "Send again" : "Send"}</Btn>
    </form>
  );
}
