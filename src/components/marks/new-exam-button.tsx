"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, BtnRow, Fld, Info, Input, Note, Select } from "@/ui/parts";
import { useT } from "@/i18n/provider";
import { createClassExam } from "@/app/dashboard/marks/actions";

// Teacher/office creates a new exam column for the class+subject. It fans out to
// every section of the class (create_class_exam), so it appears in all sections.
// A button in the title row; the form opens as a small panel under it.
export function NewExamButton({ classId, subjectId, yearId, className, higherEd = false }: {
  classId: number; subjectId: number; yearId: number; className: string;
  /** colleges and universities: semester (1 = odd, 2 = even), not term */
  higherEd?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [term, setTerm] = useState("1");
  const [max, setMax] = useState("20");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  function submit() {
    setErr(null); setMsg(null);
    if (!name.trim()) { setErr(t("x.examNameRequired")); return; }
    start(async () => {
      const res = await createClassExam({ classId, subjectId, name: name.trim(), term: Number(term), max: Number(max), date, yearId });
      if (res.ok) { setMsg(t("x.examCreated", { n: res.created, cls: className })); setName(""); router.refresh(); setTimeout(() => setOpen(false), 1400); }
      else setErr(res.error);
    });
  }

  return (
    <div className="relative">
      <Btn icon="new" aria-expanded={open} aria-controls="new-exam-panel" onClick={() => setOpen((v) => !v)}>{t("x.newExam")}</Btn>
      {open && (
        <div id="new-exam-panel" role="dialog" aria-label={t("x.newExamFor", { cls: className })}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
          className="ct-card absolute right-0 top-[calc(100%+8px)] z-30 w-[min(360px,calc(100vw-32px))] text-left shadow-[var(--ct-shadow-pop)]">
          <div className="ct-card-head">
            <h2>{t("x.newExamFor", { cls: className })}</h2>
            <span className="ml-auto"><Info text={t("x.newExamHint")} /></span>
          </div>
          <div className="grid grid-cols-2 gap-4 p-5">
            <Fld label={t("x.examName")} htmlFor="new-exam-name" className="col-span-2">
              <Input id="new-exam-name" required autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t("x.examNamePh")} maxLength={60}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }} />
            </Fld>
            <Fld label={higherEd ? "Semester" : t("common.term")} htmlFor="new-exam-term">
              <Select id="new-exam-term" required value={term} onChange={(e) => setTerm(e.target.value)}>
                <option value="1">{higherEd ? "Odd semester" : t("x.term1")}</option>
                <option value="2">{higherEd ? "Even semester" : t("x.term2")}</option>
              </Select>
            </Fld>
            <Fld label={t("x.maxMarks")} htmlFor="new-exam-max">
              <Input id="new-exam-max" required type="number" min={1} max={100} value={max} onChange={(e) => setMax(e.target.value)} />
            </Fld>
            <Fld label={t("attendance.date")} htmlFor="new-exam-date" className="col-span-2">
              <Input id="new-exam-date" required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Fld>
            {(msg || err) && <div className="col-span-2"><Note ok={!!msg}>{msg ?? err}</Note></div>}
            <BtnRow className="col-span-2">
              <Btn kind="quiet" onClick={() => setOpen(false)} disabled={pending}>{t("common.cancel")}</Btn>
              <Btn kind="primary" onClick={submit} disabled={pending}>{pending ? t("common.saving") : t("x.createExam")}</Btn>
            </BtnRow>
          </div>
        </div>
      )}
    </div>
  );
}
