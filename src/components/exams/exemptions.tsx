"use client";
// Exemptions and extensions of a college or university: attendance relaxation, more time for fees, and unlocking a lecture's attendance.
// What waits for the person looking is on top; a row opens at the side with every approver's answer and the decision. The students
// held back this semester are the second tab, ready to print.
import { StaffFace, StudentName } from "@/ui/student-name";
import { useState } from "react";
import { askFeeExtension, decideRelaxation, cancelRelaxation, revokeRelaxation, approveMany } from "@/app/dashboard/relaxations/actions";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Face, Btn, Chip, Empty, Filter, FilterBar, Fld, Input, PageHead, Tabs } from "@/ui/parts";
import { Checkbox, ConfirmDialog, FactsTable, OpenButton, Sign, SidePanel } from "@/ui/kit";
import { useAct } from "./desk-parts";
import { count, day } from "./fmt";

type Kind = "attendance" | "fees" | "unlock";
export type RelaxRow = {
  id: number; kind: Kind; status: string; step: number; chain: string[]; requested_by: string | null; reason: string; until: string | null; on_date: string | null; created_at: string;
  semester_id: number; student_id: number | null; subject_id: number | null; section_id: number | null;
  student: { full_name: string; admission_no: string; photo_path?: string | null; gender?: string | null } | null; subject: { name: string } | null; section: { name: string; class: { name: string } | null } | null;
  steps: { step_no: number; as_type: string; decision: string; note: string | null; at: string; staff_id: number | null; staff: { full_name: string } | null }[];
};
export type HoldRow = { student_id: number; student_name: string; admission_no: string; section_label: string; kind: string; reason: string };
type Labels = Record<string, string | null>;
const WHO: Record<string, string> = { advisor: "Class teacher", hod: "Head of Department", dean: "Dean", head: "Principal", office: "Office", exams: "Examinations head", override: "Approved directly" };
const KIND: Record<Kind, string> = { attendance: "Attendance relaxation", fees: "Fee extension", unlock: "Unlock attendance" };
const MANY: Record<Kind, string> = { attendance: "attendance relaxations", fees: "fee extensions", unlock: "attendance unlocks" };
const cap = (s: string) => `${s[0]?.toUpperCase() ?? ""}${s.slice(1)}`;
const sectionOf = (r: RelaxRow) => (r.section ? `${r.section.class?.name ?? ""}-${r.section.name}` : "");
const who = (r: RelaxRow) => r.student?.full_name ?? sectionOf(r);
const about = (r: RelaxRow) => (r.kind === "fees" ? `Pay by ${r.until ? day(r.until) : ""}` : r.kind === "unlock" ? [r.subject?.name, r.on_date ? day(r.on_date) : ""].filter(Boolean).join(", ") : r.subject?.name ?? "");

function StatusWord({ r, mine, label }: { r: RelaxRow; mine: boolean; label: (t: string) => string }) {
  if (r.status === "pending") return mine ? <Chip tone="bad">Waiting for you</Chip> : <Chip>{`Waiting for ${label(r.chain[r.step])}`}</Chip>;
  return <Chip tone={r.status === "approved" ? "ok" : "neutral"}>{cap(r.status)}</Chip>;
}

export function Exemptions({ rows, mine, holds, labels, me, office, canRevoke, view }: { rows: RelaxRow[]; mine: number[]; holds: HoldRow[]; labels: Labels; me: string; office: boolean; canRevoke: boolean; view: "requests" | "held" }) {
  const [panel, setPanel] = useState<"ask" | number | null>(null);
  const cur = typeof panel === "number" ? rows.find((r) => r.id === panel) : undefined;
  const label = (t: string) => labels[t] ?? WHO[t] ?? t;
  const held = new Set(holds.map((h) => h.student_id)).size;
  return (
    <div>
      <PageHead title="Exemptions and extensions">
        {view === "held" && holds.length > 0 && <Btn icon="printer" onClick={() => window.print()}>Print</Btn>}
        {office && <Btn kind="primary" icon="plus" onClick={() => setPanel("ask")}>Fee extension</Btn>}
      </PageHead>
      <div className="no-print"><Tabs label="Exemptions" items={[{ href: "?view=requests", label: "Requests", active: view === "requests", needs: mine.length || undefined }, { href: "?view=held", label: "Held back", active: view === "held" }]} /></div>
      {view === "held" ? <Held rows={holds} students={held} /> : <Requests rows={rows} mine={mine} label={label} openId={cur?.id ?? null} onOpen={setPanel} />}
      <SidePanel open={panel === "ask" || !!cur} onClose={() => setPanel(null)} title={cur ? KIND[cur.kind] : "Fee extension"}>
        {panel === "ask" && <AskExtension />}
        {cur && <Request key={cur.id} r={cur} mine={mine.includes(cur.id)} me={me} canRevoke={canRevoke} label={label} />}
      </SidePanel>
    </div>
  );
}

function Requests({ rows, mine, label, openId, onOpen }: { rows: RelaxRow[]; mine: number[]; label: (t: string) => string; openId: number | null; onOpen: (id: number) => void }) {
  const [status, setStatus] = useState(""), [kind, setKind] = useState("");
  const [limit, setLimit] = useState(50);
  const [all, setAll] = useState<Kind | null>(null);
  const { msg, setMsg, pending, run, note } = useAct();
  if (!rows.length) return <Empty art="no-requests" icon="chat-text" title="No requests yet" />;
  const isMine = (r: RelaxRow) => mine.includes(r.id);
  const rank = (r: RelaxRow) => (isMine(r) ? 0 : r.status === "pending" ? 1 : 2);
  const list = rows.filter((r) => (!kind || r.kind === kind) && (!status || (status === "mine" ? isMine(r) : r.status === status)))
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.created_at.localeCompare(a.created_at) : a.created_at.localeCompare(b.created_at)));
  const waiting = (k: Kind) => rows.filter((r) => r.kind === k && isMine(r));
  const many = (Object.keys(KIND) as Kind[]).filter((k) => (!kind || k === kind) && waiting(k).length > 1);
  return (
    <>
      <FilterBar clear={status || kind ? () => { setStatus(""); setKind(""); } : undefined}>
        <Filter label="Status" value={status} changed={!!status} onChange={setStatus} options={[{ value: "", label: "All" }, ...(mine.length ? [{ value: "mine", label: "Waiting for you" }] : []), ...[...new Set(rows.map((r) => r.status))].map((s) => ({ value: s, label: s === "pending" ? "Waiting" : cap(s) }))]} />
        <Filter label="Type" value={kind} changed={!!kind} onChange={setKind} options={[{ value: "", label: "All" }, ...(Object.keys(KIND) as Kind[]).map((k) => ({ value: k, label: KIND[k] }))]} />
        {many.map((k) => <Btn key={k} onClick={() => { setMsg(null); setAll(k); }}>{`Approve all ${waiting(k).length} ${MANY[k]}`}</Btn>)}
      </FilterBar>
      {!all && msg && <div className="mb-4">{note}</div>}
      {!list.length ? <Empty art="no-results" icon="chat-text" title="No requests match" /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>For</th><th className="max-lg:hidden">Type</th><th className="max-lg:hidden">About</th><th className="max-lg:hidden">Reason</th><th className="max-lg:hidden">Asked on</th><th>Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{list.slice(0, limit).map((r) => (
            <tr key={r.id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) onOpen(r.id); }}>
              <th scope="row"><span className="flex items-center gap-3">{r.student && <Face name={r.student?.full_name ?? ""} photo={r.student?.photo_path} gender={r.student?.gender} size={28} />}<span>{who(r)}<span className="block text-[12px] font-normal lg:hidden">{KIND[r.kind]}</span></span></span></th>
              <td className="whitespace-nowrap max-lg:hidden">{KIND[r.kind]}</td><td className="max-lg:hidden">{about(r)}</td>
              <td className="max-w-[320px] truncate max-lg:hidden" title={r.reason}>{r.reason}</td>
              <td className="whitespace-nowrap tabular-nums max-lg:hidden">{day(r.created_at)}</td>
              <td><StatusWord r={r} mine={isMine(r)} label={label} /></td>
              <td className="kc-go"><OpenButton label={`${KIND[r.kind]}, ${who(r)}`} open={openId === r.id} onClick={() => onOpen(r.id)} /></td>
            </tr>))}
          </tbody>
        </table>
      )}
      {list.length > limit && <div className="more-row"><Btn size={28} onClick={() => setLimit(limit + 100)}>Show more</Btn></div>}
      {all && <ConfirmDialog open onClose={() => { setAll(null); setMsg(null); }} busy={pending} error={msg && !msg.ok ? msg.text : null} title={`Approve all ${waiting(all).length} ${MANY[all]}?`} confirm="Approve all" keep="Not now"
        onConfirm={() => run(() => approveMany(waiting(all).map((r) => r.id)), () => setAll(null))}>{waiting(all).slice(0, 5).map(who).join(", ")}{waiting(all).length > 5 ? ` and ${waiting(all).length - 5} more` : ""}</ConfirmDialog>}
    </>
  );
}

function Request({ r, mine, me, canRevoke, label }: { r: RelaxRow; mine: boolean; me: string; canRevoke: boolean; label: (t: string) => string }) {
  const [text, setText] = useState(""), [why, setWhy] = useState("");
  const { pending, run, note } = useAct();
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Student", r.student && <StudentName key="st" id={r.student_id} name={r.student.full_name} />], ["Admission no", r.student?.admission_no], ["Section", sectionOf(r)], ["Course", r.subject?.name], ["Day", r.on_date && day(r.on_date)], ["Will pay by", r.until && day(r.until)],
        ["Reason", r.reason], ["Asked on", day(r.created_at)], ["Status", <StatusWord key="s" r={r} mine={mine} label={label} />]]} />
      <section>
        <h3 className="mb-3 text-[15.5px] font-semibold">Approvals</h3>
        <ol className="flex flex-col gap-3">
          {r.chain.map((t, i) => {
            const s = r.steps.find((x) => x.step_no === i + 1);
            return (
              <li key={i} className="flex items-start gap-2.5">
                <span className="mt-0.5 w-[18px] shrink-0">{s ? <Sign kind={s.decision === "approved" ? "ok" : "no"} size={18} /> : <span className="block text-center tabular-nums">{i + 1}</span>}</span>
                <span className="min-w-0"><b className="block font-semibold">{label(t)}</b>{s ? <>{cap(s.decision)}{s.staff?.full_name ? <> by <StaffFace id={s.staff_id} name={s.staff.full_name} size={20} /> {s.staff.full_name}</> : ""}{s.note ? <span className="block">{s.note}</span> : null}</> : r.status === "pending" ? "Waiting" : "Not asked"}</span>
              </li>);
          })}
        </ol>
      </section>
      {mine && <>
        <Fld label="Note, if any" htmlFor="rx-note"><Input id="rx-note" value={text} onChange={(e) => setText(e.target.value)} /></Fld>
        <div className="flex gap-2">
          <Btn kind="primary" disabled={pending} onClick={() => run(() => decideRelaxation(r.id, true, text))}>Approve</Btn>
          <Btn disabled={pending} onClick={() => run(() => decideRelaxation(r.id, false, text))}>Reject</Btn>
        </div>
      </>}
      {!mine && r.status === "pending" && r.requested_by === me && <Btn className="self-start" disabled={pending} onClick={() => run(() => cancelRelaxation(r.id))}>Cancel request</Btn>}
      {!mine && canRevoke && r.status === "approved" && <section className="flex flex-col gap-3">
        <h3 className="text-[15.5px] font-semibold">Withdraw this approval</h3>
        <Fld label="Reason" htmlFor="rx-why" hint="The hold applies again"><Input id="rx-why" required value={why} onChange={(e) => setWhy(e.target.value)} /></Fld>
        <Btn className="self-start" disabled={pending || why.trim().length < 3} onClick={() => run(() => revokeRelaxation(r.id, why), () => setWhy(""))}>Withdraw</Btn>
      </section>}
      {note}
    </div>
  );
}

// The office asks for a fee extension for a student, by admission number.
function AskExtension() {
  const [adm, setAdm] = useState(""), [until, setUntil] = useState(""), [reason, setReason] = useState("");
  const [direct, setDirect] = useState(false);
  const { pending, run, note } = useAct();
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); run(() => askFeeExtension(adm, until, reason, direct), () => { setReason(""); setAdm(""); setDirect(false); }); }}>
      <Fld label="Admission number" htmlFor="fx-adm"><Input id="fx-adm" required autoComplete="off" value={adm} onChange={(e) => setAdm(e.target.value)} /></Fld>
      <Fld label="Will pay by" htmlFor="fx-by" hint="The hall ticket and results are released until this date"><Input id="fx-by" required type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></Fld>
      <Fld label="Reason" htmlFor="fx-why"><Input id="fx-why" required value={reason} onChange={(e) => setReason(e.target.value)} /></Fld>
      <Checkbox label="Approve directly, without the other approvers" checked={direct} onChange={(e) => setDirect(e.target.checked)} />
      {note}
      <Btn type="submit" kind="primary" className="self-start" disabled={pending}>{pending ? "Sending…" : direct ? "Approve" : "Send for approval"}</Btn>
    </form>
  );
}

// Every row is drawn, never "Show more": this list is printed.
function Held({ rows, students }: { rows: HoldRow[]; students: number }) {
  const [section, setSection] = useState("");
  if (!rows.length) return <Empty icon="students" title="Nobody is held back" />;
  const list = section ? rows.filter((r) => r.section_label === section) : rows;
  const sections = [...new Set(rows.map((r) => r.section_label))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  return (
    <>
      <div className="no-print"><FilterBar clear={section ? () => setSection("") : undefined}><Filter label="Section" value={section} changed={!!section} onChange={setSection} options={[{ value: "", label: "All" }, ...sections.map((s) => ({ value: s, label: s }))]} /></FilterBar></div>
      <p className="mb-3 font-semibold">{count(section ? new Set(list.map((r) => r.student_id)).size : students, "student")} held back this semester</p>
      <table className={`kc-stick w-full text-left ${tb.table}`}>
        <thead><tr><th>Student</th><th>Admission no</th><th className="max-lg:hidden">Section</th><th>Why</th></tr></thead>
        <tbody>{list.map((r, i) => <tr key={`${r.student_id}-${r.kind}-${i}`}><th scope="row"><StudentName id={r.student_id} name={r.student_name} /></th><td className="whitespace-nowrap tabular-nums">{r.admission_no}</td><td className="whitespace-nowrap max-lg:hidden">{r.section_label}</td><td>{r.reason}</td></tr>)}</tbody>
      </table>
    </>
  );
}
