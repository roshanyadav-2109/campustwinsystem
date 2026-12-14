"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import {
  savePromotionRule, removePromotionRule, saveTimeLimit, proposePromotion, loadRun, setRunOutcome, confirmRun, recheckRun,
  type PromRule, type TimeLimit, type RunRow, type Outcome,
} from "@/app/dashboard/promotion/actions";

export type ProgOpt = { id: number; label: string; years: number | null };
export type YearClass = { id: number; label: string; programme_id: number; year_no: number };
export type RunInfo = { id: number; class_id: number; status: "proposed" | "confirmed" };

const WORDS: Record<Outcome, string> = { promote: "Promote", atkt: "Promote with backlogs (ATKT)", provisional: "Provisional (results pending)", year_back: "Year back" };
const TONE: Record<Outcome, string> = { promote: "text-up", atkt: "text-watch", provisional: "text-watch", year_back: "text-down" };
const Req = () => <span data-req className="text-down" aria-hidden> *</span>;
type Msg = { ok: boolean; text: string } | null;

// Colleges and universities (0941): propose outcomes from results by the programme's rules, review, then confirm.
export function PromotionRun({ classes, runs, fromYear, toYear, toYearName, initialClass }: {
  classes: YearClass[]; runs: RunInfo[]; fromYear: number; toYear: number; toYearName: string; initialClass?: number;
}) {
  const router = useRouter();
  const [cls, setCls] = useState<number>(classes.find((c) => c.id === initialClass)?.id ?? classes[0]?.id ?? 0);
  const run = runs.find((r) => r.class_id === cls) ?? null;
  const [rows, setRows] = useState<RunRow[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [outcome, setOutcome] = useState<Outcome>("year_back");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const reload = (id: number) => start(async () => { const r = await loadRun(id); if (r.ok) setRows(r.rows); else setMsg({ ok: false, text: r.error }); });
  useEffect(() => { if (run) reload(run.id); }, [run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!classes.length) return <p className="text-[13px] text-ink-500">No programme years yet. Classes need a programme and a year number (Settings, Programmes and courses).</p>;
  const count = (o: Outcome) => rows?.filter((r) => r.outcome === o).length ?? 0;
  const waiting = rows?.filter((r) => !r.applied).length ?? 0;
  const review = rows?.filter((r) => r.recheck === "now_fails").length ?? 0;
  return (
    <Card>
      <CardHeader eyebrow={`Into ${toYearName}`} title="Promotion from results" />
      <CardBody className="space-y-3 text-[13.5px]">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-64"><span className="t-label mb-1.5 block">Programme year<Req /></span>
            <Select required value={cls} onChange={(e) => { setCls(Number(e.target.value)); setRows(null); setPicked(new Set()); setMsg(null); }}>{classes.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></label>
          {(!run || run.status === "proposed") && (
            <Button size="sm" disabled={pending} onClick={() => start(async () => {
              const r = await proposePromotion(cls, fromYear, toYear);
              if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
              setMsg({ ok: true, text: "Outcomes proposed from results. Check them, change any, then confirm." });
              const x = await loadRun(r.runId); if (x.ok) setRows(x.rows); router.refresh();
            })}>{run ? "Propose again from results" : "Propose from results"}</Button>
          )}
          {run?.status === "confirmed" && <Button size="sm" variant="subtle" disabled={pending} onClick={() => start(async () => { const r = await recheckRun(run.id); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); const x = await loadRun(run.id); if (x.ok) setRows(x.rows); })}>Check provisional students again</Button>}
        </div>
        <p className="text-ink-500">Nothing moves until you confirm. Provisional students move up now and are checked again by themselves when their results change.</p>
        {rows && (
          <>
            <div className="flex flex-wrap gap-2 text-[12px]">
              {(["promote", "atkt", "provisional", "year_back"] as Outcome[]).map((o) => <span key={o} className={cn("rounded-sm bg-panel px-2 py-1 font-semibold tabular", TONE[o])}>{count(o)} {WORDS[o]}</span>)}
              {review > 0 && <span className="rounded-sm bg-down-soft px-2 py-1 font-semibold text-down">{review} to review: results came in short</span>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="text-left text-ink-500"><tr>
                  <th className="w-8 py-1"><input type="checkbox" aria-label="Tick everyone" checked={rows.length > 0 && picked.size === rows.length} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.student_id)) : new Set())} /></th>
                  <th className="py-1 font-medium">Student</th><th className="py-1 text-right font-medium">Credits</th><th className="py-1 text-right font-medium">Backlogs</th>
                  <th className="py-1 font-medium">Why</th><th className="py-1 font-medium">Outcome</th></tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.student_id} className="border-t border-hair align-top">
                    <td className="py-1.5"><input type="checkbox" aria-label={`Tick ${r.full_name}`} checked={picked.has(r.student_id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(r.student_id); else n.delete(r.student_id); setPicked(n); }} /></td>
                    <td className="py-1.5">{r.full_name} <span className="text-ink-500">{r.admission_no}{r.section_name ? `, ${r.section_name}` : ""}</span>{r.entry ? <span className="block text-[12px] text-ink-500">{r.entry}</span> : null}</td>
                    <td className="py-1.5 text-right tabular">{Number(r.credits).toFixed(1)}</td>
                    <td className="py-1.5 text-right tabular">{r.backlogs}</td>
                    <td className="py-1.5 text-ink-700">{[...r.reasons, ...r.pending].join("; ") || "All clear"}{r.note ? <span className="block text-[12px] text-ink-500">Note: {r.note}</span> : null}</td>
                    <td className="py-1.5">
                      <span className={cn("font-medium", TONE[r.outcome])}>{WORDS[r.outcome]}</span>
                      {r.outcome !== r.proposed && <span className="block text-[12px] text-ink-500">Proposed: {WORDS[r.proposed]}</span>}
                      <span className="block text-[12px] text-ink-500">{r.applied ? "Moved" : "Not moved yet"}{r.recheck === "cleared" ? ", cleared by new results" : r.recheck === "now_fails" ? ", results came in short: review" : ""}</span>
                    </td>
                  </tr>))}</tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
              <label className="block"><span className="t-label mb-1.5 block">Change ticked to</span>
                <Select value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>{(Object.keys(WORDS) as Outcome[]).map((o) => <option key={o} value={o}>{WORDS[o]}</option>)}</Select></label>
              <label className="block w-64"><span className="t-label mb-1.5 block">Note</span><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Principal's decision, medical case..." /></label>
              <Button size="sm" variant="subtle" disabled={pending || !picked.size || !run} onClick={() => start(async () => {
                const r = await setRunOutcome(run!.id, [...picked], outcome, note); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error });
                if (r.ok) { setPicked(new Set()); setNote(""); const x = await loadRun(run!.id); if (x.ok) setRows(x.rows); }
              })}>Change</Button>
              <span className="flex-1" />
              <Button size="sm" disabled={pending || !run || waiting === 0} onClick={() => start(async () => {
                const r = await confirmRun(run!.id); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error });
                const x = await loadRun(run!.id); if (x.ok) setRows(x.rows); router.refresh();
              })}>{waiting ? `Confirm and move ${waiting} student${waiting === 1 ? "" : "s"}` : "Everyone moved"}</Button>
            </div>
          </>
        )}
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
      </CardBody>
    </Card>
  );
}

// The rules per programme and year, and the time limit to finish.
export function PromotionRulesCard({ programmes, rules, limits }: { programmes: ProgOpt[]; rules: PromRule[]; limits: TimeLimit[] }) {
  const router = useRouter();
  const [prog, setProg] = useState<number>(programmes[0]?.id ?? 0);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const p = programmes.find((x) => x.id === prog);
  const mine = rules.filter((r) => r.programme_id === prog).sort((a, b) => a.year_no - b.year_no);
  const limit = limits.find((l) => l.programme_id === prog);
  const act = (f: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) router.refresh(); });
  if (!programmes.length) return null;
  return (
    <Card>
      <CardHeader title="Promotion rules" />
      <CardBody className="space-y-3 text-[13.5px]">
        <label className="block max-w-md"><span className="t-label mb-1.5 block">Programme<Req /></span>
          <Select required value={prog} onChange={(e) => setProg(Number(e.target.value))}>{programmes.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></label>
        {mine.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hair pb-2">
            <span>From year {r.year_no}: {r.min_credits != null ? `at least ${r.min_credits} credits` : "any credits"}; {r.max_backlogs == null ? "any number of backlogs carried" : r.max_backlogs === 0 ? "no backlogs (no ATKT)" : `at most ${r.max_backlogs} backlogs carried (ATKT)`}
              {r.must_clear_year ? `; every course of year ${r.must_clear_year} and before passed` : ""}</span>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => removePromotionRule(r.id))}>Remove</Button>
          </div>
        ))}
        {!mine.length && <p className="text-ink-500">No rules yet: students move up with any backlogs.</p>}
        <RuleForm key={prog} years={p?.years ?? null} pending={pending} onSave={(x) => act(() => savePromotionRule({ programmeId: prog, ...x }))} />
        <LimitForm key={`l${prog}`} limit={limit ?? null} years={p?.years ?? null} pending={pending} onSave={(y, w) => act(() => saveTimeLimit(prog, y, w))} />
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
      </CardBody>
    </Card>
  );
}

function RuleForm({ years, pending, onSave }: { years: number | null; pending: boolean; onSave: (x: { yearNo: number; minCredits: string; maxBacklogs: string; mustClearYear: string }) => void }) {
  const [year, setYear] = useState(1);
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [clear, setClear] = useState("");
  const yearOpts = Array.from({ length: Math.max(1, (years ?? 4) - 1) }, (_, i) => i + 1);
  return (
    <div className="space-y-2 border-t border-hair pt-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="t-label mb-1.5 block">Moving up from<Req /></span>
          <Select required value={year} onChange={(e) => setYear(Number(e.target.value))}>{yearOpts.map((y) => <option key={y} value={y}>Year {y}</option>)}</Select></label>
        <label className="block w-36"><span className="t-label mb-1.5 block">Minimum credits</span><Input inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} placeholder="Any" /></label>
        <label className="block w-40"><span className="t-label mb-1.5 block">Backlogs allowed (ATKT)</span><Input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} placeholder="Any" /></label>
        <label className="block w-44"><span className="t-label mb-1.5 block">All courses passed up to year</span><Input inputMode="numeric" value={clear} onChange={(e) => setClear(e.target.value)} placeholder="None" /></label>
        <Button size="sm" variant="subtle" disabled={pending} onClick={() => onSave({ yearNo: year, minCredits: min, maxBacklogs: max, mustClearYear: clear })}>Save rule</Button>
      </div>
      <p className="text-[12px] text-ink-500">Credits count every year so far, with lateral entry and transfer credits. 0 backlogs allowed means no ATKT: anyone with a backlog repeats the year.</p>
    </div>
  );
}

function LimitForm({ limit, years, pending, onSave }: { limit: TimeLimit | null; years: number | null; pending: boolean; onSave: (years: string, warn: string) => void }) {
  const [max, setMax] = useState(limit ? String(limit.max_years) : "");
  const [warn, setWarn] = useState(limit ? String(limit.warn_months) : "6");
  return (
    <div className="flex flex-wrap items-end gap-3 border-t border-hair pt-3">
      <label className="block w-44"><span className="t-label mb-1.5 block">Years allowed to finish</span><Input inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} placeholder={years ? `${years + 2} (usual)` : "Years + 2"} /></label>
      <label className="block w-44"><span className="t-label mb-1.5 block">Warn months before</span><Input inputMode="numeric" value={warn} onChange={(e) => setWarn(e.target.value)} /></label>
      <Button size="sm" variant="subtle" disabled={pending} onClick={() => onSave(max, warn)}>Save time limit</Button>
    </div>
  );
}
