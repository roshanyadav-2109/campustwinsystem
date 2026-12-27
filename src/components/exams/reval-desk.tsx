"use client";
// Revaluation, retotalling and photocopy requests of a college or university. What waits on the exam cell is on top; a row opens at
// the side with the marks as they stand and the decision. Rules as before: a revised result replaces the issued one and the old one
// is kept; where the university runs the exams the request is sent on to it.
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { decideRevaluation, forwardRevaluation, closeForwardedRevaluation } from "@/app/dashboard/results/actions";
import { signPhotocopy, supplyPhotocopy } from "@/app/dashboard/exam-cell/actions";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Face, Btn, Chip, Empty, Filter, FilterBar, Fld, Input, Note, inr } from "@/ui/parts";
import { Bar, FactsTable, Insight, InsightRow, OpenButton, SidePanel } from "@/ui/kit";
import { count, day, num } from "./fmt";

export type RevalRow = { id: number; kind: string; status: string; old_ese: number | null; new_ese: number | null; old_grade: string | null; new_grade: string | null; note: string | null; created_at: string;
  invoice: { status: string; amount: number; paid_amount: number } | null; student: { full_name: string; admission_no: string; photo_path?: string | null; gender?: string | null } | null;
  result: { ese: number | null; ese_max: number | null; attempt: number; course: { code: string; name: string } | null } | null };
type ExamMode = "own" | "university" | "mixed";
type Say = { ok: boolean; text: string } | null;
const n = (v: number | null | undefined) => (v == null ? "" : Number.isInteger(Number(v)) ? String(Number(v)) : Number(v).toFixed(2));
const KIND: Record<string, string> = { revaluation: "Revaluation", retotalling: "Retotalling", photocopy: "Photocopy" };
const kindOf = (k: string) => KIND[k] ?? `${k[0]?.toUpperCase() ?? ""}${k.slice(1).replaceAll("_", " ")}`;
const unpaid = (r: RevalRow) => !!r.invoice && (r.invoice.status === "due" || r.invoice.status === "part");

type State = "act" | "unpaid" | "sent" | "done";
const stateOf = (r: RevalRow): State => (r.status === "forwarded" ? "sent" : r.status !== "requested" ? "done" : unpaid(r) ? "unpaid" : "act");
const LABEL: Record<State, string> = { act: "To decide", unpaid: "Fee not paid", sent: "With the university", done: "Decided" };
const RANK: Record<State, number> = { act: 0, sent: 1, unpaid: 2, done: 3 };
const outcome = (r: RevalRow) => (r.status === "revised" ? `Revised to ${n(r.new_ese)} ${r.new_grade ?? ""}`.trim() : r.status === "supplied" ? "Photocopy supplied" : `${r.status[0]?.toUpperCase() ?? ""}${r.status.slice(1).replaceAll("_", " ")}`);
const StateWord = ({ r }: { r: RevalRow }) => { const s = stateOf(r); return s === "act" ? <Chip tone="bad">{r.kind === "photocopy" ? "To supply" : LABEL.act}</Chip> : s === "done" ? <Chip tone={r.status === "revised" || r.status === "supplied" ? "ok" : "neutral"}>{outcome(r)}</Chip> : <Chip>{LABEL[s]}</Chip>; };

export function RevaluationDesk({ rows, canDecide, mode }: { rows: RevalRow[]; canDecide: boolean; mode: ExamMode }) {
  const [state, setState] = useState(""), [kind, setKind] = useState("");
  const [limit, setLimit] = useState(50);
  const [openId, setOpenId] = useState<number | null>(null);
  if (!rows.length) return <Empty art="no-requests" icon="exams" title="No requests yet" />;
  const of = (s: State) => rows.filter((r) => stateOf(r) === s).length;
  const share = (k: number) => (k / rows.length) * 100;
  const list = rows.filter((r) => (!state || stateOf(r) === state) && (!kind || r.kind === kind))
    // to decide first, the one waiting longest on top; decided ones by the newest
    .sort((a, b) => RANK[stateOf(a)] - RANK[stateOf(b)] || (stateOf(a) === "done" ? b.created_at.localeCompare(a.created_at) : a.created_at.localeCompare(b.created_at)));
  const cur = rows.find((r) => r.id === openId);
  const shownStates = (Object.keys(LABEL) as State[]).filter((s) => s !== "sent" || mode !== "own" || of("sent") > 0);
  return (
    <>
      <InsightRow className="[&>section]:min-h-0!">
        {shownStates.map((s) => <Insight key={s} title={LABEL[s]} figure={num(of(s))} word={`/${count(rows.length, "request")}`}><Bar pct={share(of(s))} label={`${of(s)} of ${rows.length} requests: ${LABEL[s]}`} /></Insight>)}
      </InsightRow>
      <FilterBar clear={state || kind ? () => { setState(""); setKind(""); } : undefined}>
        <Filter label="Status" value={state} changed={!!state} onChange={setState} options={[{ value: "", label: "All" }, ...shownStates.map((s) => ({ value: s, label: LABEL[s] }))]} />
        <Filter label="Asked for" value={kind} changed={!!kind} onChange={setKind} options={[{ value: "", label: "All" }, ...[...new Set(rows.map((r) => r.kind))].map((k) => ({ value: k, label: kindOf(k) }))]} />
      </FilterBar>
      {!list.length ? <Empty art="no-results" icon="exams" title="No requests match" /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>Student</th><th className="max-lg:hidden">Admission no</th><th>Course</th><th className="max-lg:hidden">Asked for</th><th className="max-lg:hidden">Asked on</th><th className="text-center max-lg:hidden">Marks</th><th className="text-center max-lg:hidden">Grade</th><th>Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{list.slice(0, limit).map((r) => (
            <tr key={r.id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) setOpenId(r.id); }}>
              <th scope="row"><span className="flex items-center gap-3"><Face name={r.student?.full_name ?? ""} photo={r.student?.photo_path} gender={r.student?.gender} size={28} /><span>{r.student?.full_name}<span className="block text-[12px] font-normal lg:hidden">{kindOf(r.kind)}</span></span></span></th>
              <td className="whitespace-nowrap max-lg:hidden">{r.student?.admission_no}</td>
              <td>{r.result?.course?.code}<span className="max-lg:hidden"> {r.result?.course?.name}</span></td>
              <td className="max-lg:hidden">{kindOf(r.kind)}</td><td className="whitespace-nowrap tabular-nums max-lg:hidden">{day(r.created_at)}</td>
              <td className="whitespace-nowrap text-center tabular-nums max-lg:hidden">{r.old_ese == null ? "" : `${n(r.old_ese)}/${n(r.result?.ese_max)}`}</td><td className="text-center max-lg:hidden">{r.old_grade}</td>
              <td><StateWord r={r} /></td>
              <td className="kc-go"><OpenButton label={`${kindOf(r.kind)}, ${r.student?.full_name}`} open={openId === r.id} onClick={() => setOpenId(r.id)} /></td>
            </tr>))}
          </tbody>
        </table>
      )}
      {list.length > limit && <div className="more-row"><Btn size={28} onClick={() => setLimit(limit + 100)}>Show more</Btn></div>}
      <SidePanel open={!!cur} onClose={() => setOpenId(null)} title={cur?.student?.full_name ?? "Request"}>{cur && <Request key={cur.id} r={cur} canDecide={canDecide} mode={mode} />}</SidePanel>
    </>
  );
}

function Request({ r, canDecide, mode }: { r: RevalRow; canDecide: boolean; mode: ExamMode }) {
  // start from the marks as they stand now (an earlier revision may have changed them)
  const now = r.result?.ese ?? r.old_ese;
  const [ese, setEse] = useState(now == null ? "" : String(Number(now)));
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<Say>(null);
  const [pending, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) => start(async () => { setMsg(null); const x = await fn(); setMsg(x.ok ? { ok: true, text: x.message ?? "Saved" } : { ok: false, text: x.error }); if (x.ok) router.refresh(); });
  const upload = (f: File) => run(async () => {
    const t = await signPhotocopy(r.id, f.type, f.size);
    if (!t.ok) return t;
    const put = await fetch(t.uploadUrl, { method: "PUT", body: f, headers: { "Content-Type": f.type } });
    return put.ok ? supplyPhotocopy(r.id, t.key) : { ok: false, error: "Upload failed. Try again." };
  });
  const s = stateOf(r), copy = r.kind === "photocopy";
  const decides = s === "act" && !copy && canDecide, here = decides && mode !== "university";
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Asked for", kindOf(r.kind)], ["Asked on", day(r.created_at)], ["Admission no", r.student?.admission_no], ["Course", `${r.result?.course?.code ?? ""} ${r.result?.course?.name ?? ""}`.trim()], ["Attempt", (r.result?.attempt ?? 1) > 1 ? r.result?.attempt : null],
        ["End-semester", r.old_ese == null ? null : `${n(r.old_ese)}/${n(r.result?.ese_max)}`], ["Grade", r.old_grade], ["Fee", r.invoice ? unpaid(r) ? `${inr(r.invoice.amount - r.invoice.paid_amount)} not paid` : "Paid" : null],
        ["Status", <StateWord key="s" r={r} />], ["Note", r.note]]} />
      {copy && s === "act" && <div>
        <input ref={file} type="file" className="sr-only" tabIndex={-1} aria-hidden accept="application/pdf,image/jpeg,image/png" disabled={pending} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
        <Btn kind="primary" icon="upload-simple" disabled={pending} onClick={() => file.current?.click()}>{pending ? "Uploading…" : "Upload the scanned script"}</Btn>
        <p className="mt-2 text-[12px]">PDF, JPG or PNG, up to 20 MB</p>
      </div>}
      {decides && mode !== "own" && <div>
        <Btn kind="primary" disabled={pending} onClick={() => run(() => forwardRevaluation(r.id))}>Sent to the university</Btn>
        {here && <h3 className="mt-7 text-[15.5px] font-semibold">Or decide here</h3>}
      </div>}
      {here && <>
        <Fld label={`End-semester marks /${n(r.result?.ese_max)}`} htmlFor="rv-ese"><Input id="rv-ese" inputMode="decimal" className="w-32!" value={ese} onChange={(e) => setEse(e.target.value)} /></Fld>
        <Fld label="Note" htmlFor="rv-note"><Input id="rv-note" value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
        <div className="flex flex-wrap gap-2">
          <Btn kind={mode === "own" ? "primary" : "secondary"} disabled={pending} onClick={() => run(() => decideRevaluation(r.id, ese, note))}>Save marks</Btn>
          {mode === "own" && <Btn disabled={pending} onClick={() => run(() => decideRevaluation(r.id, "", note || "No change"))}>No change</Btn>}
        </div>
      </>}
      {s === "sent" && canDecide && <>
        <p>Import the university&apos;s revised result first.</p>
        <Fld label="Note" htmlFor="rv-fnote"><Input id="rv-fnote" value={note} onChange={(e) => setNote(e.target.value)} /></Fld>
        <div className="flex flex-wrap gap-2">
          <Btn kind="primary" disabled={pending} onClick={() => run(() => closeForwardedRevaluation(r.id, true, note))}>Revised</Btn>
          <Btn disabled={pending} onClick={() => run(() => closeForwardedRevaluation(r.id, false, note))}>No change</Btn>
        </div>
      </>}
      {s === "act" && !copy && !canDecide && <p>Waiting for the Controller of Examinations</p>}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </div>
  );
}
