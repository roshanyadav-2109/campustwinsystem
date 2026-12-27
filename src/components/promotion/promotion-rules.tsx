"use client";
// Colleges and universities (0941): propose outcomes from results by the programme's rules, review, then confirm.
import { StudentName } from "@/ui/student-name";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  savePromotionRule, removePromotionRule, saveTimeLimit, proposePromotion, loadRun, setRunOutcome, confirmRun, recheckRun,
  type PromRule, type TimeLimit, type RunRow, type Outcome,
} from "@/app/dashboard/promotion/actions";
import { Figures } from "@/components/lead/figures";
import { PickOne } from "@/components/lead/pick";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, num, useAct } from "@/components/student/records";
import { Btn, BtnRow, Empty, Filter, FilterBar, Fld, Input, Note, Select } from "@/ui/parts";
import { Choices, ConfirmDialog, SidePanel } from "@/ui/kit";

export type ProgOpt = { id: number; label: string; years: number | null };
export type YearClass = { id: number; label: string; programme_id: number; year_no: number };
export type RunInfo = { id: number; class_id: number; status: "proposed" | "confirmed" };
const WORDS: Record<Outcome, string> = { promote: "Promote", atkt: "Promote with backlogs (ATKT)", provisional: "Provisional (results pending)", year_back: "Year back" };
const KINDS = Object.keys(WORDS) as Outcome[];

export function PromotionRun({ classes, runs, fromYear, toYear, initialClass }: { classes: YearClass[]; runs: RunInfo[]; fromYear: number; toYear: number; initialClass?: number }) {
  const router = useRouter();
  const [cls, setCls] = useState<number>(classes.find((c) => c.id === initialClass)?.id ?? classes[0]?.id ?? 0);
  const run = runs.find((r) => r.class_id === cls) ?? null;
  const [rows, setRows] = useState<RunRow[] | null>(null);
  const [show, setShow] = useState("");
  const [on, setOn] = useState<Set<string>>(new Set());
  const [open, setOpen] = usePanelOpen<string>(null);        // a student, or "many" for the ticked ones
  const [f, setF] = useState<{ outcome: Outcome; note: string }>({ outcome: "year_back", note: "" });
  const [sure, setSure] = useState(false);
  const { pending, run: act, make, problem, setProblem, said, setSaid, hush } = useAct();
  const read = async (id: number) => { const r = await loadRun(id); if (!r.ok) return r.error; setRows(r.rows); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (run) make(() => read(run.id)); }, [run?.id]);
  if (!classes.length) return <Empty icon="classes" title="No programme years yet. Classes need a programme and a year number, in Settings, Programmes and courses." />;

  const n = (o: Outcome) => rows?.filter((r) => r.outcome === o).length ?? 0;
  const waiting = rows?.filter((r) => !r.applied).length ?? 0, review = rows?.filter((r) => r.recheck === "now_fails").length ?? 0;
  const shown = (rows ?? []).filter((r) => !show || (show === "review" ? r.recheck === "now_fails" : r.outcome === show));
  const now = rows?.find((r) => String(r.student_id) === open);
  const propose = () => make(async () => {
    const r = await proposePromotion(cls, fromYear, toYear);
    if (!r.ok) return r.error;
    setSaid({ ok: true, text: "Outcomes proposed from results. Check them, change any, then confirm." });
    const no = await read(r.runId); router.refresh(); return no;
  });
  const pick = (id: string) => { const r = rows?.find((x) => String(x.student_id) === id); setProblem(null); setF({ outcome: r?.outcome ?? "year_back", note: r?.note ?? "" }); setOpen(id); };
  const ids = open === "many" ? [...on].map(Number) : now ? [now.student_id] : [];
  const change = () => act(() => setRunOutcome(run!.id, ids, f.outcome, f.note), () => { setOn(new Set()); setOpen(null); void read(run!.id); });
  const proposeBtn = (kind: "primary" | "secondary", word: string) => <Btn kind={kind} disabled={pending} onClick={propose}>{pending ? "Working" : word}</Btn>;
  const bar = on.size ? (
    <div role="group" aria-label="For the chosen ones" className="mb-4 flex min-h-[44px] flex-wrap items-center gap-3"><span className="font-semibold">{on.size} chosen</span><Btn kind="primary" size={28} onClick={() => { setF({ outcome: "year_back", note: "" }); setProblem(null); setOpen("many"); }}>Change the outcome</Btn><Btn kind="quiet" size={28} onClick={() => setOn(new Set())}>Clear</Btn></div>
  ) : (
    <FilterBar label="Promotion filters" clear={show ? () => setShow("") : null} right={run && rows && <BtnRow>
      {run.status === "proposed" ? proposeBtn("secondary", "Propose again") : <Btn disabled={pending} onClick={() => make(async () => { const r = await recheckRun(run.id); if (!r.ok) return r.error; setSaid({ ok: true, text: r.message || "Checked again." }); return read(run.id); })}>Check provisional students again</Btn>}
      {waiting > 0 && <Btn kind="primary" disabled={pending} onClick={() => { setProblem(null); setSure(true); }}>Confirm and move {waiting}</Btn>}</BtnRow>}>
      <Filter label="Programme year" value={String(cls)} onChange={(v) => { setCls(Number(v)); setRows(null); setOn(new Set()); setOpen(null); setShow(""); setProblem(null); }} options={classes.map((c) => ({ value: String(c.id), label: c.label }))} />
      {rows && rows.length > 0 && <Filter label="Outcome" value={show} changed={!!show} onChange={setShow} options={[{ value: "", label: "All" }, ...KINDS.map((k) => ({ value: k, label: WORDS[k] })), ...(review ? [{ value: "review", label: "To review" }] : [])]} />}
    </FilterBar>
  );
  return (
    <>
      {rows && rows.length > 0 && <Figures items={[{ title: "Promote", value: n("promote") }, { title: "With backlogs", value: n("atkt") }, { title: "Provisional", value: n("provisional"), word: review ? `${review} to review` : undefined }, { title: "Year back", value: n("year_back"), bad: n("year_back") > 0 }]} />}
      {problem && !open && !sure && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      {!run && !rows ? <>{bar}<Empty icon="exams" title="No outcomes proposed yet" line="They are worked out from results by the programme's rules. Nobody moves until you confirm." action={proposeBtn("primary", "Propose from results")} /></>
        : !rows ? <>{bar}<p role="status">Opening the students</p></>
        : rows.length > 0 && !shown.length ? <>{bar}<p>Nobody here.</p></>
        : <Records art="no-students" title="Promotion from results" rows={shown} rowKey={(r) => String(r.student_id)} name={(r) => r.full_name} none="No students in this year" page={70} open={open} onOpen={pick} tick={{ can: () => true, on, set: setOn }} bar={bar}
          cols={[{ head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.full_name} />, lead: true }, { head: "Admission no.", cell: (r) => r.admission_no, width: "14%" }, { head: "Credits", cell: (r) => Number(r.credits).toFixed(1), align: "r", width: "8%" }, { head: "Backlogs", cell: (r) => <span className={r.backlogs ? "text-down" : ""}>{r.backlogs || ""}</span>, align: "r", width: "9%" },
            { head: "Outcome", cell: (r) => (r.recheck === "now_fails" ? <State kind="act" word="Review" /> : WORDS[r.outcome]), width: "26%" }, { head: "Moved", cell: (r) => (r.applied ? <State kind="ok" word="Moved" /> : ""), align: "c", width: "8%" }]} />}
      <SidePanel open={open === "many" || !!now} onClose={() => setOpen(null)} title={now?.full_name ?? `${on.size} students`} foot={<Btn kind="primary" disabled={pending || !run || !ids.length} onClick={change}>{pending ? "Saving" : "Save the outcome"}</Btn>}>
        <div className="space-y-6">
          {now && <Facts facts={[["Admission number", now.admission_no], ["Section", now.section_name], ["Entry", now.entry], ["Credits", num(now.credits)], ["Backlogs", now.backlogs], ["Proposed", WORDS[now.proposed]], ["Why", [...now.reasons, ...now.pending].join("; ") || "All clear"], ["Moved", now.applied ? "Yes" : "Not yet"],
            ["New results", now.recheck === "cleared" ? "Cleared" : now.recheck === "now_fails" ? "Came in short: review" : null]]} />}
          <Fld label="Outcome"><Choices label="Outcome" value={f.outcome} onChange={([o]) => setF({ ...f, outcome: o as Outcome })} options={KINDS.map((k) => ({ value: k, label: WORDS[k] }))} /></Fld>
          <Fld label="Note" htmlFor="pr-note"><Input id="pr-note" value={f.note} placeholder="Principal's decision, medical case" onChange={(e) => setF({ ...f, note: e.target.value })} /></Fld>
          {problem && <Note ok={false}>{problem}</Note>}
        </div>
      </SidePanel>
      <ConfirmDialog open={sure} onClose={() => setSure(false)} title={`Move ${waiting} student${waiting === 1 ? "" : "s"}?`} confirm="Confirm and move" busy={pending} error={problem} onConfirm={() => act(() => confirmRun(run!.id), () => { setSure(false); void read(run!.id); })}>
        Provisional students move up now and are checked again by themselves when their results change.</ConfirmDialog>
      <Notice said={said} onClose={hush} />
    </>
  );
}

/** The rules of each programme and the time limit to finish, at the side. */
export function PromotionRulesCard({ programmes, rules, limits }: { programmes: ProgOpt[]; rules: PromRule[]; limits: TimeLimit[] }) {
  const [prog, setProg] = useState(programmes.length === 1 ? String(programmes[0].id) : "");
  const { pending, run, problem, said, hush, setProblem } = useAct();
  const p = programmes.find((x) => String(x.id) === prog);
  const mine = rules.filter((r) => String(r.programme_id) === prog).sort((a, b) => a.year_no - b.year_no);
  if (!programmes.length) return <p>No programmes yet.</p>;
  return (
    <div className="space-y-7">
      <PickOne label="Programme" placeholder="Programme name" options={programmes.map((x) => ({ value: String(x.id), label: x.label }))} value={prog} onChange={(v) => { hush(); setProblem(null); setProg(v); }} />
      {p && <>
        <section><h3 className="mb-3 text-[16px] font-semibold">Rules now</h3>
          {mine.length ? <ul className="space-y-3">{mine.map((r) => (
            <li key={r.id} className="flex items-start gap-3 rounded-[8px] bg-panel p-4"><div className="min-w-0 flex-1"><b className="font-semibold">From year {r.year_no}</b><p>{r.min_credits != null ? `At least ${r.min_credits} credits` : "Any credits"}</p>
              <p>{r.max_backlogs == null ? "Any number of backlogs carried" : r.max_backlogs === 0 ? "No backlogs (no ATKT)" : `At most ${r.max_backlogs} backlogs carried (ATKT)`}</p>{r.must_clear_year ? <p>Every course passed up to year {r.must_clear_year}</p> : null}</div>
              <Btn size={28} disabled={pending} onClick={() => run(() => removePromotionRule(r.id))}>Remove</Btn></li>))}</ul> : <p>None yet: students move up with any backlogs.</p>}</section>
        {problem ? <Note ok={false}>{problem}</Note> : said && <Note ok>{said.text}</Note>}
        <RuleForm key={prog} years={p.years} pending={pending} onSave={(x) => run(() => savePromotionRule({ programmeId: p.id, ...x }))} />
        <LimitForm key={`l${prog}`} limit={limits.find((l) => l.programme_id === p.id) ?? null} years={p.years} pending={pending} onSave={(y, w) => run(() => saveTimeLimit(p.id, y, w))} />
      </>}
    </div>
  );
}

function RuleForm({ years, pending, onSave }: { years: number | null; pending: boolean; onSave: (x: { yearNo: number; minCredits: string; maxBacklogs: string; mustClearYear: string }) => void }) {
  const [f, setF] = useState({ year: 1, min: "", max: "", clear: "" });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ yearNo: f.year, minCredits: f.min, maxBacklogs: f.max, mustClearYear: f.clear }); }}>
      <h3 className="text-[16px] font-semibold">Set a rule</h3>
      <div className="grid grid-cols-2 gap-4">
        <Fld label="Moving up from" htmlFor="rl-y"><Select required id="rl-y" value={f.year} onChange={(e) => setF({ ...f, year: Number(e.target.value) })}>{Array.from({ length: Math.max(1, (years ?? 4) - 1) }, (_, i) => i + 1).map((y) => <option key={y} value={y}>Year {y}</option>)}</Select></Fld>
        <Fld label="Fewest credits" hint="All years so far" htmlFor="rl-c"><Input id="rl-c" inputMode="decimal" placeholder="Any" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Fld>
        <Fld label="Backlogs allowed (ATKT)" hint="0: repeats the year" htmlFor="rl-b"><Input id="rl-b" inputMode="numeric" placeholder="Any" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></Fld>
        <Fld label="All passed up to year" htmlFor="rl-p"><Input id="rl-p" inputMode="numeric" placeholder="None" value={f.clear} onChange={(e) => setF({ ...f, clear: e.target.value })} /></Fld>
      </div>
      <Btn type="submit" kind="primary" disabled={pending}>Save rule</Btn>
    </form>
  );
}
function LimitForm({ limit, years, pending, onSave }: { limit: TimeLimit | null; years: number | null; pending: boolean; onSave: (years: string, warn: string) => void }) {
  const [max, setMax] = useState(limit ? String(limit.max_years) : "");
  const [warn, setWarn] = useState(limit ? String(limit.warn_months) : "6");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(max, warn); }}>
      <h3 className="text-[16px] font-semibold">Time to finish</h3>
      <div className="grid grid-cols-2 gap-4"><Fld label="Years allowed" htmlFor="rl-m"><Input id="rl-m" inputMode="numeric" placeholder={years ? `${years + 2} (usual)` : "Years + 2"} value={max} onChange={(e) => setMax(e.target.value)} /></Fld><Fld label="Warn months before" htmlFor="rl-w"><Input id="rl-w" inputMode="numeric" value={warn} onChange={(e) => setWarn(e.target.value)} /></Fld></div>
      <Btn type="submit" disabled={pending}>Save time limit</Btn>
    </form>
  );
}
