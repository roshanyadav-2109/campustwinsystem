"use client";
import { markTerms } from "@/lib/terms";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Fld, Input, Note, Select } from "@/ui/parts";
import { SidePanel, StateButton } from "@/ui/kit";
import { useT } from "@/i18n/provider";
import { createClassExam } from "@/app/dashboard/marks/actions";

export type ExamClass = { classId: number; className: string; subjects: { id: number; name: string }[] };

// Teacher/office creates a new exam for a class and subject. It fans out to every section
// of the class (create_class_exam), so it appears in all sections. The form is in the side panel.
export function NewExamButton({ classes, classId: firstClass, subjectId: firstSubject, yearId, higherEd = false, terms = 2 }: {
  classes: ExamClass[]; classId?: number; subjectId?: number; yearId: number;
  /** colleges and universities: semester (1 = odd, 2 = even), not term */
  higherEd?: boolean; terms?: number;
}) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [classId, setClassId] = useState(classes.find((c) => c.classId === firstClass)?.classId ?? classes[0]?.classId ?? 0);
  const cls = classes.find((c) => c.classId === classId);
  const [picked, setPicked] = useState(firstSubject ?? 0);
  const subjectId = cls?.subjects.some((s) => s.id === picked) ? picked : cls?.subjects[0]?.id ?? 0;
  const [name, setName] = useState("");
  const [term, setTerm] = useState("1");
  const [max, setMax] = useState("20");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!classes.length) return null;

  function submit() {
    if (pending) return;
    setErr(null); setMsg(null);
    if (!name.trim()) { setErr(t("x.examNameRequired")); return; }
    start(async () => {
      const res = await createClassExam({ classId, subjectId, name: name.trim(), term: Number(term), max: Number(max), date, yearId });
      if (res.ok) { setMsg(t("x.examCreated", { n: res.created, cls: cls?.className ?? "" })); setName(""); router.refresh(); setTimeout(() => { setOpen(false); setMsg(null); }, 1400); }
      else setErr(res.error);
    });
  }

  return (
    <>
      <Btn kind="primary" icon="new" aria-expanded={open} onClick={() => { setErr(null); setMsg(null); setOpen(true); }}>{t("x.newExam")}</Btn>
      <SidePanel open={open} onClose={() => setOpen(false)} title={t("x.newExam")}
        foot={<>
          <StateButton state={pending ? "working" : msg ? "done" : "ready"} ready={t("x.createExam")} working={t("common.saving")} done="Created" disabled={!subjectId} onClick={submit} />
          <Btn kind="quiet" onClick={() => setOpen(false)} disabled={pending}>{t("common.cancel")}</Btn>
        </>}>
        <div className="grid grid-cols-2 gap-x-4 gap-y-6">
          <Fld label={t("common.class")} htmlFor="new-exam-class" hint="Every section of the class gets it" className="col-span-2">
            <Select id="new-exam-class" required value={classId} onChange={(e) => setClassId(Number(e.target.value))}>
              {classes.map((c) => <option key={c.classId} value={c.classId}>{c.className}</option>)}
            </Select>
          </Fld>
          <Fld label={t("common.subject")} htmlFor="new-exam-subject" className="col-span-2">
            <Select id="new-exam-subject" required value={subjectId} onChange={(e) => setPicked(Number(e.target.value))}>
              {cls?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Fld>
          <Fld label={t("x.examName")} htmlFor="new-exam-name" className="col-span-2" error={err && !name.trim() ? err : null}>
            <Input id="new-exam-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder={t("x.examNamePh")} maxLength={60}
              aria-invalid={(err && !name.trim()) || undefined} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }} />
          </Fld>
          <Fld label={higherEd ? "Semester" : t("common.term")} htmlFor="new-exam-term">
            <Select id="new-exam-term" required value={term} onChange={(e) => setTerm(e.target.value)}>
              {(higherEd ? markTerms(terms) : [t("x.term1"), t("x.term2")]).map((name, i) => <option key={i} value={i + 1}>{name}</option>)}
            </Select>
          </Fld>
          <Fld label={t("x.maxMarks")} htmlFor="new-exam-max">
            <Input id="new-exam-max" required type="number" min={1} max={100} value={max} onChange={(e) => setMax(e.target.value)} />
          </Fld>
          <Fld label={t("attendance.date")} htmlFor="new-exam-date" className="col-span-2">
            <Input id="new-exam-date" required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Fld>
          {(msg || (err && !!name.trim())) && <div className="col-span-2"><Note ok={!!msg}>{msg ?? err}</Note></div>}
        </div>
      </SidePanel>
    </>
  );
}
