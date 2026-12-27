"use client";
// The degree audit of one batch: who is eligible, who is not yet and what is missing. A row opens at the side with every
// requirement; ticked students can have a condition (internship, project) recorded together.
import { StudentName } from "@/ui/student-name";
import { useState } from "react";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { saveCsv } from "@/components/accreditation/csv";
import { num } from "@/components/graduation/bits";
import type { Batch } from "@/components/graduation/staff-graduation";
import { Loading, matches, useDesk, type Act, type Head } from "@/components/graduation/frame";
import { loadAudit, setExtra, type AuditRow } from "@/app/dashboard/graduation/actions";
import { Btn, Chip, Empty, Filter, FilterBar, Fld, Input, Note, Select, fmtNum } from "@/ui/parts";
import { Bar, FactsTable, Insight, InsightRow, OpenButton, SidePanel } from "@/ui/kit";

export function AuditDesk({ batch, admin, head, picker, addBatch, adding, onPanel, onRules }: { batch: Batch; admin: boolean; head: Head; picker: React.ReactNode; addBatch: React.ReactNode; adding: boolean; onPanel: () => void; onRules: () => void }) {
  const { data, error, msg, setMsg, pending, act, reload, note } = useDesk(() => loadAudit(batch.id), batch.id);
  const [state, setState] = useState(""), [q, setQ] = useState("");
  const [open, setOpen] = useState<"extra" | number | null>(null);
  const panel = adding ? null : open; // one panel at a time: adding a batch takes its place
  const setPanel = (p: typeof open) => { onPanel(); setOpen(p); };
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const rows = data?.rows ?? [];
  const shown = rows.filter((r) => (!state || (state === "eligible") === r.eligible) && matches(q, r.full_name, r.admission_no, r.reg_no));
  const extras = rows.find((r) => r.extras.length)?.extras ?? [];
  const eligible = rows.filter((r) => r.eligible).length, backlog = rows.filter((r) => r.backlogs > 0).length;
  const noRule = rows.length > 0 && rows.every((r) => r.reasons.includes("No graduation rules for this programme yet"));
  const ticks = admin && extras.length > 0;
  const cur = typeof panel === "number" ? rows.find((r) => r.student_id === panel) : undefined;
  const tick = (id: number, on: boolean) => { const n = new Set(picked); if (on) n.add(id); else n.delete(id); setPicked(n); };
  const csv = () => saveCsv(`degree-audit-${batch.name}.csv`, ["Name", "Admission no", "Register no", "Programme", "Award", "Credits earned", "Credits required", "CGPA", "Backlogs", "Status", "What is missing"],
    shown.map((r) => [r.full_name, r.admission_no, r.reg_no ?? "", r.programme_code ?? "", r.degree_title ?? "", r.credits_earned, r.credits_required ?? "", r.cgpa ?? "", r.backlogs, r.eligible ? "Eligible" : "Not yet", r.reasons.join("; ")]));
  return (
    <>
      {head(<>{rows.length > 0 && <Btn icon="download-simple" onClick={csv}>Download CSV</Btn>}<Btn disabled={pending} onClick={reload}>{pending && data ? "Checking…" : "Check again"}</Btn>{addBatch}</>)}
      {error ? <>{picker}<Note ok={false}>{error}</Note></> : !data ? <>{picker}<Loading /></> : !rows.length ? <>{picker}<Empty art="no-students" icon="students" title="No students in this batch" line="Check the class and year of the batch." /></> : <>
        <InsightRow className="[&>section]:min-h-0!">
          <Insight title="Eligible" figure={fmtNum(eligible)} word={`/${fmtNum(rows.length)} students`}><Bar pct={(eligible / rows.length) * 100} label={`${eligible} of ${rows.length} students are eligible`} /></Insight>
          <Insight title="Not yet" figure={fmtNum(rows.length - eligible)} />
          <Insight title="With open backlogs" figure={fmtNum(backlog)} bad={backlog > 0} />
        </InsightRow>
        {noRule && <div className="mb-4 flex flex-wrap items-center gap-3"><Note ok={false}>This programme has no graduation rules yet.{admin ? "" : " The Registrar sets them."}</Note>{admin && <Btn onClick={onRules}>Set the rules</Btn>}</div>}
        <FilterBar clear={state || q ? () => { setState(""); setQ(""); } : undefined}>
          {picker}
          <Filter label="Status" value={state} changed={!!state} onChange={setState} options={[{ value: "", label: "Everyone" }, { value: "eligible", label: "Eligible" }, { value: "not", label: "Not yet" }]} />
          <Input type="search" aria-label="Find a student" placeholder="Name or number" className="w-56!" value={q} onChange={(e) => setQ(e.target.value)} />
        </FilterBar>
        {msg?.ok && !panel && <div className="mb-4">{note}</div>}
        {!shown.length ? <Empty art="no-results" icon="students" title="Nobody matches" /> : (
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr>
              {ticks && <th className="w-10"><input type="checkbox" aria-label="Tick everyone shown" checked={shown.every((r) => picked.has(r.student_id))} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((r) => r.student_id)) : new Set())} /></th>}
              <th>Student</th><th className="max-lg:hidden">Admission no</th><th className="text-right max-lg:hidden">Credits</th><th className="text-center max-lg:hidden">CGPA</th><th className="text-center max-lg:hidden">Backlogs</th><th>Status</th><th className="max-lg:hidden">What is missing</th><th className="kc-go"><span className="sr-only">Open</span></th>
            </tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.student_id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) setPanel(r.student_id); }}>
                {ticks && <td><input type="checkbox" aria-label={`Tick ${r.full_name}`} checked={picked.has(r.student_id)} onChange={(e) => tick(r.student_id, e.target.checked)} /></td>}
                <th scope="row"><StudentName id={r.student_id} name={r.full_name} /></th><td className="whitespace-nowrap max-lg:hidden">{r.admission_no}</td>
                <td className="whitespace-nowrap text-right tabular-nums max-lg:hidden">{num(r.credits_earned)}{r.credits_required != null && ` of ${num(r.credits_required)}`}</td><td className="text-center tabular-nums max-lg:hidden">{r.cgpa}</td><td className="text-center tabular-nums max-lg:hidden">{r.backlogs || ""}</td>
                <td>{r.eligible ? <Chip tone="ok">Eligible</Chip> : <Chip>Not yet</Chip>}</td><td className="max-w-[320px] truncate max-lg:hidden" title={r.reasons.join("; ")}>{r.reasons.join("; ")}</td>
                <td className="kc-go"><OpenButton label={`Degree audit of ${r.full_name}`} open={panel === r.student_id} onClick={() => setPanel(r.student_id)} /></td>
              </tr>))}</tbody>
          </table>
        )}
        {ticks && picked.size > 0 && <div className={`kc-save ${tb.save}`} role="region" aria-label="Ticked students">
          <p>{fmtNum(picked.size)} ticked</p><Btn onClick={() => setPicked(new Set())}>Clear</Btn><Btn kind="primary" onClick={() => { setMsg(null); setPanel("extra"); }}>Record a condition</Btn>
        </div>}
      </>}
      <SidePanel open={panel === "extra" ? ticks : !!cur} onClose={() => setPanel(null)} title={cur?.full_name ?? "Record a condition"}>
        {cur && <Audit r={cur} />}
        {panel === "extra" && ticks && <Condition extras={extras} picked={[...picked]} pending={pending} act={act} note={note} onDone={() => { setPicked(new Set()); setPanel(null); }} />}
      </SidePanel>
    </>
  );
}

const Met = ({ met, no = "Not met" }: { met: boolean; no?: string }) => (met ? <Chip tone="ok">Met</Chip> : <Chip tone="bad">{no}</Chip>);
const H = ({ children }: { children: string }) => <h3 className="mb-3 text-[15.5px] font-semibold">{children}</h3>;

function Audit({ r }: { r: AuditRow }) {
  return (
    <div className="flex flex-col gap-7">
      <FactsTable facts={[["Status", r.eligible ? <Chip key="s" tone="ok">Eligible</Chip> : <Chip key="s">Not yet</Chip>], ["What is missing", r.reasons.length ? r.reasons.join(". ") : null], ["Admission no", r.admission_no], ["Register no", r.reg_no], ["Programme", r.programme_code], ["Award", r.degree_title],
        ["Credits", `${num(r.credits_earned)}${r.credits_required != null ? ` of ${num(r.credits_required)}` : ""}`], ["CGPA", r.cgpa == null ? null : `${r.cgpa}${r.min_cgpa != null ? `, at least ${r.min_cgpa} needed` : ""}`], ["Backlogs", r.backlogs || null]]} />
      {r.categories.length > 0 && <section><H>Credits by category</H>
        <table className="kc-table w-full"><tbody>{r.categories.map((c) => <tr key={c.name}><th scope="row">{c.name}</th>
          {/* lateral entry exemption or transferred credits: counted in the total, nothing required */}
          <td className="whitespace-nowrap tabular-nums">{num(c.earned)}{c.match === "entry" ? "" : ` of ${num(c.required)}`}</td><td>{c.match !== "entry" && <Met met={Number(c.earned) >= Number(c.required)} no="Short" />}</td></tr>)}</tbody></table></section>}
      {r.missing_courses.length > 0 && <section><H>Compulsory courses not passed</H>
        <table className="kc-table w-full"><tbody>{r.missing_courses.map((c) => <tr key={c.course_id}><th scope="row" className="w-32">{c.code}</th><td>{c.name}</td></tr>)}</tbody></table></section>}
      {r.extras.length > 0 && <section><H>Other conditions</H>
        <table className="kc-table w-full"><tbody>{r.extras.map((x) => <tr key={x.id}><th scope="row">{x.label}</th><td><Met met={x.met} /></td><td>{x.note}</td></tr>)}</tbody></table></section>}
    </div>
  );
}

function Condition({ extras, picked, pending, act, note, onDone }: { extras: AuditRow["extras"]; picked: number[]; pending: boolean; act: Act; note: React.ReactNode; onDone: () => void }) {
  const [extra, setExtraId] = useState(extras[0].id);
  const [text, setText] = useState("");
  return (
    <div className="flex flex-col gap-5">
      <Fld label="Condition" htmlFor="ex-c"><Select id="ex-c" value={extra} onChange={(e) => setExtraId(Number(e.target.value))}>{extras.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></Fld>
      <Fld label="Note" htmlFor="ex-n"><Input id="ex-n" placeholder="Certificate seen" value={text} onChange={(e) => setText(e.target.value)} /></Fld>
      <div className="flex flex-wrap gap-2">
        <Btn kind="primary" disabled={pending || !picked.length} onClick={() => act(() => setExtra(extra, picked, true, text), onDone)}>{`Met by ${fmtNum(picked.length)} student${picked.length === 1 ? "" : "s"}`}</Btn>
        <Btn disabled={pending || !picked.length} onClick={() => act(() => setExtra(extra, picked, false, text), onDone)}>Not met</Btn>
      </div>
      {note}
    </div>
  );
}
