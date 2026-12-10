"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { setExamMode, setProgrammeExamsByUniversity } from "@/app/dashboard/settings/evaluation/actions";

type Mode = "own" | "university" | "mixed";
const MODES: [Mode, string, string][] = [
  ["own", "We do", "Autonomous college or university: question papers, valuation, results and grade cards here."],
  ["university", "Our university does", "Affiliated college: internal marks, attendance and eligibility here; the university's results are imported; it prints the grade cards."],
  ["mixed", "Depends on the programme", "Tick the programmes whose exams the university runs."],
];

// Settings, Evaluation (0942): who runs our exams. It decides which exam screens show and stops us publishing results
// the university publishes.
export function ExamRunner({ mode, universityProgrammes, programmes, canEdit }: { mode: Mode; universityProgrammes: number[]; programmes: { id: number; label: string }[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const act = (f: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) router.refresh(); });
  const uni = new Set(universityProgrammes);
  return (
    <Card>
      <CardHeader title="Who runs our exams" />
      <CardBody className="space-y-3 text-[13.5px]">
        <label className="block max-w-md"><span className="t-label mb-1.5 block">Exams are run by<span className="text-down" aria-hidden> *</span></span>
          <Select required value={mode} disabled={!canEdit || pending} onChange={(e) => act(() => setExamMode(e.target.value as Mode))}>
            {MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select></label>
        <p className="text-ink-500">{MODES.find(([k]) => k === mode)?.[2]}</p>
        {mode === "mixed" && (
          <div className="space-y-1.5">
            {programmes.map((p) => (
              <label key={p.id} className="flex items-center gap-2">
                <input type="checkbox" checked={uni.has(p.id)} disabled={!canEdit || pending} onChange={(e) => act(() => setProgrammeExamsByUniversity(p.id, e.target.checked))} />
                {p.label}: the university runs the exams
              </label>
            ))}
            {!programmes.length && <p className="text-ink-500">No programmes yet.</p>}
          </div>
        )}
        {mode !== "own" && <p className="text-ink-500">Where the university runs the exams: question papers, script coding, valuation and publishing are left out, and our grade card and transcript are not offered to students. Internal marks export, the university result import and revaluation requests (sent on to the university) stay.</p>}
        {!canEdit && <p className="text-ink-500">The head, the office or the Controller of Examinations changes this.</p>}
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
      </CardBody>
    </Card>
  );
}
