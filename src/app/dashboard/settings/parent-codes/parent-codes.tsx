"use client";
// Parent sign-up codes: every code made, newest first, in one table. "Make codes" chooses a class and its students in the side panel;
// the slips then take the page, to print once.
import { StudentName } from "@/ui/student-name";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import qrcode from "qrcode-generator";
import { Face, Btn } from "@/ui/parts";
import { Field, Select } from "@/components/ui/field";
import { Checkbox, Choices, ConfirmDialog, Icon, StateButton } from "@/ui/kit";
import { Facts, PanelButton, Records } from "@/components/student/record-list";
import { Line, Notice, State, useAct, type StateKind } from "@/components/student/records";
import { SettingsHead } from "@/components/settings/kit";
import { issueCodes, revokeCode, studentsOfSection, type NewCode } from "./actions";

export type CodeRow = { id: number; student_id: number; full_name: string; admission_no: string; hint: string; created_at: string; expires_at: string;
  used_at: string | null; used_how: string | null; revoked_at: string | null; guardian_name: string | null };

const day = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function Qr({ text, size = 116 }: { text: string; size?: number }) {
  const { d, n } = useMemo(() => {
    const q = qrcode(0, "M"); q.addData(text); q.make();
    const n = q.getModuleCount(); let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return <svg width={size} height={size} viewBox={`-2 -2 ${n + 4} ${n + 4}`} role="img" aria-label="QR code to join"><rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" /><path d={d} fill="#000" /></svg>;
}

function statusOf(c: CodeRow): { key: string; kind: StateKind; word: string; more?: string } {
  if (c.used_at) return { key: "used", kind: "ok", word: "Used", more: `${day(c.used_at)}${c.guardian_name ? ` by ${c.guardian_name}` : ""}${c.used_how === "password" ? ", with a password" : ""}` };
  if (c.revoked_at) return { key: "over", kind: "word", word: "Cancelled", more: day(c.revoked_at) };
  if (new Date(c.expires_at) <= new Date()) return { key: "over", kind: "word", word: "Expired", more: day(c.expires_at) };
  return { key: "open", kind: "word", word: "Not used yet", more: `Works until ${day(c.expires_at)}` };
}

function MakeCodes({ sections, onMade }: { sections: { id: number; label: string }[]; onMade: (codes: NewCode[]) => void }) {
  const [section, setSection] = useState<number>(0);
  const [students, setStudents] = useState<{ id: number; full_name: string; admission_no: string; roll_no: number | null; photo_path: string | null; gender: string | null }[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [days, setDays] = useState(14);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  function load(sec: number) {
    setSection(sec); setStudents(null); setPicked(new Set()); setProblem(null);
    if (!sec) return;
    start(async () => {
      const r = await studentsOfSection(sec);
      if (!r.ok) { setProblem(r.error); return; }
      setStudents(r.students); setPicked(new Set(r.students.map((s) => s.id)));
    });
  }
  function make() {
    setProblem(null);
    start(async () => {
      const r = await issueCodes([...picked], days);
      if (!r.ok) { setProblem(r.error); return; }
      onMade(r.codes);
    });
  }
  const all = !!students && picked.size === students.length;
  return (
    <div className="space-y-6">
      <Field label="Class" htmlFor="codes-class">
        <Select id="codes-class" required value={section || ""} onChange={(e) => load(Number(e.target.value))}><option value="">Choose a class</option>{sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>
      </Field>
      <div><p className="kc-label mb-2 font-semibold">Each code works for</p><Choices label="Each code works for" value={String(days)} onChange={([d]) => setDays(Number(d))} options={[3, 7, 14, 30].map((d) => ({ value: String(d), label: `${d} days` }))} /></div>
      {pending && !students && <p role="status">Reading the class</p>}
      {students && students.length === 0 && <p>No students in this class yet.</p>}
      {students && students.length > 0 && (
        <div>
          <Checkbox label={`All ${students.length} students`} checked={all} some={!all && picked.size > 0} onChange={() => setPicked(all ? new Set() : new Set(students.map((s) => s.id)))} />
          <ul className="mt-1 max-h-72 overflow-y-auto rounded-[8px] bg-panel px-4 py-2">
            {students.map((s) => (
              <li key={s.id} className="flex items-center gap-3"><Face name={s.full_name} photo={s.photo_path} gender={s.gender} size={28} /><Checkbox className="w-full" checked={picked.has(s.id)} label={`${s.roll_no ? `${s.roll_no}. ` : ""}${s.full_name}`} help={s.admission_no}
                onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(s.id); else n.delete(s.id); setPicked(n); }} /></li>
            ))}
          </ul>
          <p className="mt-3">One slip for each student. For the other parent, make codes once more.</p>
        </div>
      )}
      {problem && <p role="alert" className="kc-warn"><Icon name="warning-circle" size={18} />{problem}</p>}
      <StateButton state={pending && !!students ? "working" : "ready"} ready={`Make ${picked.size || ""} ${picked.size === 1 ? "code" : "codes"}`.replace("  ", " ")} working="Making" done="Made" disabled={!picked.size} onClick={make} />
    </div>
  );
}

export function ParentCodes({ site, school, sections, codes }: { site: string; school: string; sections: { id: number; label: string }[]; codes: CodeRow[] }) {
  const router = useRouter();
  const [made, setMade] = useState<NewCode[] | null>(null);
  const [asking, setAsking] = useState<CodeRow | null>(null);
  const act = useAct();

  if (made) {
    return (
      <div>
        <div className="print:hidden">
          <SettingsHead title={`${made.length} ${made.length === 1 ? "slip" : "slips"} ready`} back={{ href: "/dashboard/settings/parent-codes", label: "Parent sign-up codes" }} actions={<><Btn kind="quiet" onClick={() => setMade(null)}>Done</Btn><Btn kind="primary" icon="printer" onClick={() => window.print()}>Print</Btn></>} />
          <Line bad>Print now. The codes are shown only this once. If a slip is lost, cancel its code and make a new one.</Line>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2 print:gap-2">
          {made.map((c) => {
            const link = `${site}/parent-join?c=${encodeURIComponent(c.code)}`;
            return (
              <div key={c.code} className="break-inside-avoid rounded-sm border border-hair bg-surface p-4">
                <p className="text-[12px] text-ink-500">{school}</p>
                <p className="mt-0.5 text-[15px] font-semibold text-ink-900">Parent sign-up for {c.full_name}</p>
                <p className="text-[12px] text-ink-700">{c.class_label ? `Class ${c.class_label} ` : ""}Admission no {c.admission_no}</p>
                <div className="mt-3 flex items-start gap-4">
                  <Qr text={link} />
                  <div className="min-w-0 text-[12.5px] leading-5 text-ink-900">
                    <p>Scan the QR with your phone, or open <span className="break-all font-medium">{site.replace(/^https?:\/\//, "")}/parent-join</span> and type:</p>
                    <p className="mt-1 font-mono text-[17px] font-semibold tracking-wider">{c.code}</p>
                    <p className="mt-1 text-ink-700">Works once, until {day(c.expires_at)}. Keep it private: whoever uses it becomes this child&apos;s parent on CampusTwin.</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div>
      <SettingsHead title="Parent sign-up codes" actions={<PanelButton label="Make codes" title="Make codes for a class" icon="plus"><MakeCodes sections={sections} onMade={(c) => { setMade(c); router.refresh(); }} /></PanelButton>} />
      <Records label="Codes made" search="Student or admission number" none="No codes yet. Make them for a class, print the slips and give one to each family." onOpen={() => act.setProblem(null)}
        filters={[{ key: "state", label: "Show", options: [{ value: "", label: "All" }, { value: "open", label: "Not used yet" }, { value: "used", label: "Used" }, { value: "over", label: "Cancelled or expired" }] }]}
        columns={[{ label: "Student", width: "30%" }, { label: "Admission number" }, { label: "Code ends in", wide: true }, { label: "Made" }, { label: "Status" }]}
        rows={codes.map((c) => {
          const st = statusOf(c);
          return { id: c.id, name: c.full_name, find: c.admission_no, tags: { state: st.key }, cells: [<StudentName key="n" id={c.student_id} name={c.full_name} />, c.admission_no, c.hint, day(c.created_at), st.kind === "ok" ? <State key="s" kind="ok" word="Used" /> : st.word],
            body: <Facts facts={[["Admission number", c.admission_no], ["Code ends in", c.hint], ["Made", day(c.created_at)], ["Status", <State key="s" kind={st.kind} word={st.word} full />], ["Details", st.more]]} />,
            foot: st.key === "open" ? <Btn kind="danger" icon="trash" onClick={() => setAsking(c)}>Cancel this code</Btn> : undefined };
        })} />
      <ConfirmDialog open={!!asking} onClose={() => { act.setProblem(null); setAsking(null); }} title={`Cancel the code for ${asking?.full_name ?? ""}?`} confirm="Cancel the code" keep="Keep it" busy={act.pending} error={act.problem}
        onConfirm={() => asking && act.run(() => revokeCode(asking.id), () => setAsking(null), "Code cancelled")}>The printed slip stops working.</ConfirmDialog>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
