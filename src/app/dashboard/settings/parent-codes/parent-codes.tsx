"use client";
import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import qrcode from "qrcode-generator";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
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

function statusOf(c: CodeRow): { text: string; tone: string } {
  if (c.used_at) return { text: `Used ${day(c.used_at)}${c.guardian_name ? ` by ${c.guardian_name}` : ""}${c.used_how === "password" ? " (password)" : ""}`, tone: "text-up" };
  if (c.revoked_at) return { text: `Revoked ${day(c.revoked_at)}`, tone: "text-ink-500" };
  if (new Date(c.expires_at) <= new Date()) return { text: `Expired ${day(c.expires_at)}`, tone: "text-ink-500" };
  return { text: `Open until ${day(c.expires_at)}`, tone: "text-ink-900" };
}

export function ParentCodes({ site, school, sections, codes }: { site: string; school: string; sections: { id: number; label: string }[]; codes: CodeRow[] }) {
  const router = useRouter();
  const id = useId();
  const [section, setSection] = useState<number>(0);
  const [students, setStudents] = useState<{ id: number; full_name: string; admission_no: string; roll_no: number | null }[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [days, setDays] = useState(14);
  const [made, setMade] = useState<NewCode[] | null>(null);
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
      setMade(r.codes);
      router.refresh();
    });
  }
  function revoke(cid: number) {
    start(async () => { const r = await revokeCode(cid); if (!r.ok) setProblem(r.error); else router.refresh(); });
  }

  if (made) {
    return (
      <div>
        <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
          <Button onClick={() => window.print()}>Print {made.length} {made.length === 1 ? "slip" : "slips"}</Button>
          <button type="button" className="text-[13px] font-medium text-gold-700" onClick={() => setMade(null)}>Done</button>
          <p className="w-full text-[13px] text-down">Print now: the codes are shown only this once. A lost slip can be revoked and a new one made.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2 print:gap-2">
          {made.map((c) => {
            const link = `${site}/parent-join?c=${encodeURIComponent(c.code)}`;
            return (
              <div key={c.code} className="break-inside-avoid rounded-sm border border-hair bg-surface p-4">
                <p className="text-[12px] text-ink-500">{school}</p>
                <p className="mt-0.5 text-[15px] font-semibold text-ink-900">Parent sign-up for {c.full_name}</p>
                <p className="text-[12px] text-ink-700">{c.class_label ? `Class ${c.class_label} · ` : ""}Admission no {c.admission_no}</p>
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
    <div className="space-y-5">
      <Card>
        <CardHeader title="Make codes for a class" />
        <CardBody>
          <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
            <Field label="Class" htmlFor={`${id}-s`}>
              <Select id={`${id}-s`} value={section} onChange={(e) => load(Number(e.target.value))}>
                <option value={0}>Choose a class</option>
                {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </Select>
            </Field>
            <Field label="Valid for" htmlFor={`${id}-d`}>
              <Select id={`${id}-d`} value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
              </Select>
            </Field>
          </div>
          {students && (
            <div className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] text-ink-700">{picked.size} of {students.length} chosen. Each makes one slip; make a second one for the other parent if needed.</p>
                <div className="flex gap-3 text-[13px]">
                  <button type="button" className="font-medium text-gold-700" onClick={() => setPicked(new Set(students.map((s) => s.id)))}>All</button>
                  <button type="button" className="font-medium text-gold-700" onClick={() => setPicked(new Set())}>None</button>
                </div>
              </div>
              <ul className="mt-2 max-h-72 divide-y divide-hair overflow-y-auto rounded-sm border border-hair">
                {students.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-3 py-1.5 text-[13px]">
                    <input type="checkbox" id={`${id}-${s.id}`} checked={picked.has(s.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(s.id); else n.delete(s.id); setPicked(n); }} />
                    <label htmlFor={`${id}-${s.id}`} className="flex-1 text-ink-900">{s.roll_no ? `${s.roll_no}. ` : ""}{s.full_name}</label>
                    <span className="tabular text-ink-500">{s.admission_no}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3"><Button disabled={!picked.size || pending} onClick={make}>{pending ? "Making…" : `Make ${picked.size} ${picked.size === 1 ? "code" : "codes"}`}</Button></div>
            </div>
          )}
          {problem && <p role="alert" className="mt-3 text-[13px] font-medium text-down">{problem}</p>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Codes made" />
        <CardBody>
          {codes.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13px]">
                <thead><tr className="text-left text-ink-700"><th className="py-2 font-semibold">Student</th><th className="py-2 font-semibold">Code ends</th><th className="py-2 font-semibold">Made</th><th className="py-2 font-semibold">Status</th><th /></tr></thead>
                <tbody>
                  {codes.map((c) => {
                    const st = statusOf(c);
                    const open = !c.used_at && !c.revoked_at && new Date(c.expires_at) > new Date();
                    return (
                      <tr key={c.id} className="border-t border-hair">
                        <td className="py-1.5 text-ink-900">{c.full_name} <span className="text-ink-500">({c.admission_no})</span></td>
                        <td className="py-1.5 font-mono">…{c.hint}</td>
                        <td className="py-1.5 tabular text-ink-700">{day(c.created_at)}</td>
                        <td className={`py-1.5 ${st.tone}`}>{st.text}</td>
                        <td className="py-1.5 text-right">{open && <button type="button" disabled={pending} className="font-medium text-down" onClick={() => revoke(c.id)}>Revoke</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p className="text-[13px] text-ink-500">No codes yet.</p>}
        </CardBody>
      </Card>
    </div>
  );
}
