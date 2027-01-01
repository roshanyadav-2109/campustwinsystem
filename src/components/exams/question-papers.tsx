"use client";
// Question papers, in two tables. "Yours": what this teacher sets or moderates. The exam's papers: the confidential section (or
// central administration) names a setter and a moderator, sees how far each paper is, and opens an approved one near the start.
// A row opens at the side. Who may open a paper, and when, is decided by the database, and each opening is recorded.
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { assignSetter, moderatePaper, signPaperUpload, submitPaper, paperLink, paperLog } from "@/app/dashboard/question-papers/actions";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Chip, Empty, Filter, FilterBar, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Bar, FactsTable, Insight, InsightRow, OpenButton, SidePanel } from "@/ui/kit";
import { TableHead, useAct } from "./desk-parts";
import { count, day, daysTo, hm, inDays } from "./fmt";
import { StaffName } from "@/ui/student-name";

export type SessionPaper = { paper_id: number; subject: string; class_name: string | null; exam_date: string; starts_at: string; ends_at: string | null; central: boolean;
  qp_id: number | null; setter_id: number | null; setter: string | null; moderator_id: number | null; moderator: string | null; status: string | null; note: string | null; release_minutes: number | null; has_file: boolean; can_manage: boolean };
export type MyPaper = { qp_id: number; role: "setter" | "moderator"; institution: string; exam: string; subject: string; class_name: string | null; exam_date: string; status: string; note: string | null; has_file: boolean };
type Msg = { ok: boolean; text: string } | null;
const STATUS: Record<string, string> = { assigned: "Being set", submitted: "With the moderator", returned: "Sent back", approved: "Approved" };
const State = ({ status }: { status: string | null }) => !status ? <Chip tone="bad">No setter</Chip> : <Chip tone={status === "approved" ? "ok" : status === "returned" ? "bad" : "neutral"}>{STATUS[status] ?? status}</Chip>;

// The tab is opened at the click (so a pop-up blocker allows it), then sent to the paper.
async function open(qpId: number, paperId: number | null, setMsg: (m: Msg) => void) {
  const w = window.open("about:blank", "_blank");
  const r = await paperLink(qpId, paperId);
  if (r.ok && w) { w.opener = null; w.location.href = r.url; }
  else { w?.close(); setMsg({ ok: false, text: r.ok ? "Allow pop-ups to open the paper." : r.error }); }
}

// ---------------------------------------------------------------- papers this teacher sets or moderates
const todo = (r: MyPaper) => (r.role === "setter" ? r.status === "assigned" || r.status === "returned" : r.status === "submitted");
const nextWord = (r: MyPaper) => (r.role === "moderator" ? "Check it" : r.has_file ? "Upload again" : "Upload it");

export function MyQuestionPapers({ rows, titled }: { rows: MyPaper[]; titled?: boolean }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const keyOf = (r: MyPaper) => `${r.role}-${r.qp_id}`;
  const list = [...rows].sort((a, b) => Number(todo(b)) - Number(todo(a)) || a.exam_date.localeCompare(b.exam_date));
  const cur = rows.find((r) => keyOf(r) === openKey);
  const campuses = new Set(rows.map((r) => r.institution)).size > 1;
  return (
    <section aria-label="Papers you set or moderate">
      {titled && <TableHead title="Papers you set or moderate" />}
      <table className={`w-full text-left ${tb.table}`}>
        <thead><tr><th>Subject</th><th className="max-lg:hidden">Class</th><th className="max-lg:hidden">Exam</th>{campuses && <th className="max-lg:hidden">Institution</th>}<th>Exam date</th><th className="max-lg:hidden">You</th><th>Status</th><th className="max-lg:hidden">To do</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>{list.map((r) => (
          <tr key={keyOf(r)} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) setOpenKey(keyOf(r)); }}>
            <th scope="row">{r.subject}<span className="block text-[12px] font-normal lg:hidden">{r.class_name}</span></th>
            <td className="max-lg:hidden">{r.class_name ?? ""}</td><td className="max-lg:hidden">{r.exam}</td>{campuses && <td className="max-lg:hidden">{r.institution}</td>}
            <td className="whitespace-nowrap tabular-nums">{day(r.exam_date)}</td>
            <td className="max-lg:hidden">{r.role === "setter" ? "Setter" : "Moderator"}</td>
            <td><State status={r.status} /></td>
            <td className="font-semibold max-lg:hidden">{todo(r) ? nextWord(r) : ""}</td>
            <td className="kc-go"><OpenButton label={`${r.subject}, ${r.class_name ?? r.exam}`} open={openKey === keyOf(r)} onClick={() => setOpenKey(keyOf(r))} /></td>
          </tr>))}
        </tbody>
      </table>
      <SidePanel open={!!cur} onClose={() => setOpenKey(null)} title={cur?.subject ?? "Question paper"}>{cur && <Mine key={openKey} r={cur} />}</SidePanel>
    </section>
  );
}

function Mine({ r }: { r: MyPaper }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const upload = (f: File) => start(async () => {
    setMsg(null);
    const s = await signPaperUpload(r.qp_id, f.type, f.size);
    if (!s.ok) { setMsg({ ok: false, text: s.error }); return; }
    const put = await fetch(s.uploadUrl, { method: "PUT", body: f, headers: { "Content-Type": f.type } });
    if (!put.ok) { setMsg({ ok: false, text: "Upload failed. Please try again." }); return; }
    const x = await submitPaper(r.qp_id, s.key);
    setMsg(x.ok ? { ok: true, text: x.message } : { ok: false, text: x.error });
    router.refresh();
  });
  const decide = (approve: boolean) => start(async () => { const x = await moderatePaper(r.qp_id, approve, note); setMsg(x.ok ? { ok: true, text: x.message } : { ok: false, text: x.error }); router.refresh(); });
  const sets = r.role === "setter" && r.status !== "approved", checks = r.role === "moderator" && r.status === "submitted";
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Class", r.class_name], ["Exam", r.exam], ["Institution", r.institution], ["Exam date", day(r.exam_date)], ["You", r.role === "setter" ? "Setter" : "Moderator"], ["Status", <State key="s" status={r.status} />], ["Moderator's note", r.note]]} />
      {checks && <Fld label="What should change" htmlFor="qp-note" hint="Needed to send it back"><Textarea id="qp-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Fld>}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      <div className="flex flex-wrap gap-2">
        {sets && <>
          <input ref={file} type="file" className="sr-only" tabIndex={-1} aria-hidden accept="application/pdf,.docx" disabled={pending} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
          <Btn kind={todo(r) ? "primary" : "secondary"} icon="upload-simple" disabled={pending} onClick={() => file.current?.click()}>{pending ? "Uploading…" : r.has_file ? "Upload a new version" : "Upload the paper"}</Btn>
        </>}
        {checks && <><Btn kind="primary" disabled={pending} onClick={() => decide(true)}>Approve</Btn><Btn disabled={pending || !note.trim()} onClick={() => decide(false)}>Send back</Btn></>}
        {r.has_file && <Btn icon="external" disabled={pending} onClick={() => start(() => open(r.qp_id, null, setMsg))}>Open paper</Btn>}
      </div>
      {sets && <p className="-mt-3 text-[12px]">PDF or Word, up to 20 MB</p>}
    </div>
  );
}

// ---------------------------------------------------------------- the papers of an exam
export function SessionQuestionPapers({ rows, staff, today, filter, titled }: { rows: SessionPaper[]; staff: { id: number; name: string }[]; today: string; filter: React.ReactNode; titled?: boolean }) {
  const [state, setState] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const has = (s: string) => rows.filter((r) => (r.status ?? "none") === s).length;
  const approved = has("approved"), none = has("none"), setting = has("assigned") + has("returned"), checking = has("submitted");
  const ready = (r: SessionPaper) => r.status === "approved";
  // what is not ready comes first, the nearest exam on top; papers that are over come last
  const list = rows.filter((r) => !state || (r.status ?? "none") === state)
    .sort((a, b) => Number(a.exam_date < today) - Number(b.exam_date < today) || Number(ready(a)) - Number(ready(b)) || a.exam_date.localeCompare(b.exam_date) || a.starts_at.localeCompare(b.starts_at));
  const cur = rows.find((r) => r.paper_id === openId);
  const share = (n: number) => (rows.length ? (n / rows.length) * 100 : 0);
  return (
    <section aria-label="Papers of the exam">
      {titled && <TableHead title="Papers of the exam" />}
      {rows.length > 0 && (
        <InsightRow className="[&>section]:min-h-0!">
          <Insight title="No setter" figure={none} bad={none > 0} word={`/${count(rows.length, "paper")}`}><Bar pct={share(none)} bad={none > 0} label={`${none} of ${rows.length} papers without a setter`} /></Insight>
          <Insight title="Being set" figure={setting} word={`/${count(rows.length, "paper")}`}><Bar pct={share(setting)} label={`${setting} of ${rows.length} papers being set`} /></Insight>
          <Insight title="With moderators" figure={checking} word={`/${count(rows.length, "paper")}`}><Bar pct={share(checking)} label={`${checking} of ${rows.length} papers with moderators`} /></Insight>
          <Insight title="Approved" figure={approved} word={`/${count(rows.length, "paper")}`}><Bar pct={share(approved)} label={`${approved} of ${rows.length} papers approved`} /></Insight>
        </InsightRow>
      )}
      <FilterBar clear={state ? () => setState("") : undefined}>
        {filter}
        {rows.length > 0 && <Filter label="Status" value={state} changed={!!state} onChange={setState} options={[{ value: "", label: "All" }, { value: "none", label: "No setter" }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label }))]} />}
      </FilterBar>
      {!list.length ? <Empty art="no-results" icon="exams" title={rows.length ? "No papers match" : "No papers in this exam yet"} /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>Subject</th><th className="max-lg:hidden">Class</th><th>Exam date</th><th className="max-lg:hidden">Time</th><th className="max-lg:hidden">Setter</th><th className="max-lg:hidden">Moderator</th><th>Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{list.map((r) => {
            const left = daysTo(today, r.exam_date), late = !ready(r) && left >= 0 && left <= 7;
            return (
              <tr key={r.paper_id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) setOpenId(r.paper_id); }}>
                <th scope="row">{r.subject}<span className="block text-[12px] font-normal lg:hidden">{r.class_name}</span></th>
                <td className="max-lg:hidden">{r.class_name ?? ""}</td>
                <td className="whitespace-nowrap tabular-nums">{day(r.exam_date)}{late && <span className="block text-[var(--k-alert)]">{inDays(left)}</span>}</td>
                <td className="tabular-nums max-lg:hidden">{hm(r.starts_at)}</td>
                <td className="max-lg:hidden">{r.setter && <StaffName id={r.setter_id} name={r.setter} />}</td><td className="max-lg:hidden">{r.moderator && <StaffName id={r.moderator_id} name={r.moderator} />}</td>
                <td><State status={r.status} /></td>
                <td className="kc-go"><OpenButton label={`${r.subject}, ${r.class_name ?? ""}`} open={openId === r.paper_id} onClick={() => setOpenId(r.paper_id)} /></td>
              </tr>);
          })}</tbody>
        </table>
      )}
      <SidePanel open={!!cur} onClose={() => setOpenId(null)} title={cur?.subject ?? "Question paper"}>{cur && <Manage key={cur.paper_id} r={cur} staff={staff} />}</SidePanel>
    </section>
  );
}

function Manage({ r, staff }: { r: SessionPaper; staff: { id: number; name: string }[] }) {
  const [setter, setSetter] = useState(String(r.setter_id ?? ""));
  const [moderator, setModerator] = useState(String(r.moderator_id ?? ""));
  const [release, setRelease] = useState(String(r.release_minutes ?? 60));
  const [log, setLog] = useState<{ at: string; campus: string | null; who: string }[] | null>(null);
  const [loading, start] = useTransition();
  const { note, setMsg, pending, run } = useAct();
  const manages = r.can_manage && staff.length > 0, changed = setter !== String(r.setter_id ?? "") || moderator !== String(r.moderator_id ?? "") || release !== String(r.release_minutes ?? 60);
  const people = staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>);
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Class", r.class_name], ["Exam date", `${day(r.exam_date)}, ${hm(r.starts_at)}`], ["Set by", r.central ? "The university" : null], ["Setter", manages ? null : r.setter && <StaffName key="s" id={r.setter_id} name={r.setter} />], ["Moderator", manages ? null : r.moderator],
        ["Status", <State key="s" status={r.status} />]]} />
      {manages && <div className="flex flex-col gap-4">
        <Fld label="Setter" htmlFor="qp-set"><Select id="qp-set" required value={setter} onChange={(e) => setSetter(e.target.value)}><option value="">Choose a teacher</option>{people}</Select></Fld>
        <Fld label="Moderator" htmlFor="qp-mod"><Select id="qp-mod" value={moderator} onChange={(e) => setModerator(e.target.value)}><option value="">Choose a teacher</option>{people}</Select></Fld>
        <Fld label="Opens for the exam cell, minutes before" htmlFor="qp-min"><Input id="qp-min" inputMode="numeric" className="w-28!" value={release} onChange={(e) => setRelease(e.target.value)} /></Fld>
        <Btn kind="primary" className="self-start" disabled={pending || !setter || !changed} onClick={() => run(() => assignSetter(r.paper_id, Number(setter), moderator ? Number(moderator) : null, Number(release) || 60))}>{pending ? "Saving…" : "Save"}</Btn>
      </div>}
      {note}
      {r.qp_id && r.has_file && <div>
        <div className="flex flex-wrap gap-2">
          <Btn icon="external" disabled={loading} onClick={() => start(() => open(r.qp_id!, r.paper_id, setMsg))}>Open paper</Btn>
          {r.can_manage && <Btn disabled={loading} aria-expanded={!!log} onClick={() => start(async () => setLog(await paperLog(r.qp_id!)))}>Who opened it</Btn>}
        </div>
        <p className="mt-2 text-[12px]">Opens only shortly before the exam. Each opening is recorded.</p>
      </div>}
      {log && (!log.length ? <p>Not opened yet</p> : (
        <table className="w-full text-left"><thead><tr><th>Opened by</th><th>When</th></tr></thead>
          <tbody>{log.map((x, i) => <tr key={i}><td>{x.who}{x.campus ? `, ${x.campus}` : ""}</td><td className="tabular-nums">{new Date(x.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td></tr>)}</tbody></table>))}
    </div>
  );
}
