"use client";
// Transcripts of a college or university: what students asked for, what was issued, and issuing one by admission number.
// Rules as before: an unpaid fee is shown, only the examinations head can waive it, and a withdrawn transcript fails its QR check.
import { useState } from "react";
import { downloadPdf } from "@/lib/pdf";
import { consolidatedPdf } from "@/components/courses/grade-card-pdf";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Face, Btn, Chip, Empty, Filter, FilterBar, Fld, Input, PageHead, Select, inr } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, FactsTable, OpenButton, SidePanel } from "@/ui/kit";
import { useAct } from "@/components/exams/desk-parts";
import { day } from "@/components/exams/fmt";
import { issueTranscript, revokeTranscript, reprintTranscript, decideTranscriptRequest, setTranscriptFee, requestTranscriptFor } from "@/app/dashboard/returns/actions";

type Person = { full_name: string; admission_no: string; photo_path?: string | null; gender?: string | null } | null;
export type Issued = { id: number; serial: string | null; issued_at: string; revoked_at: string | null; cgpa: number | null; student: Person };
export type TRequest = { id: number; copies: number; purpose: string | null; sealed: boolean; status: string; created_at: string; delivery: string; address: string | null; note: string | null; student: Person; invoice: { status: string } | null };
type Print = { signers: string[]; verifyBase: string };
type Panel = { kind: "issue" | "add" | "fee" } | { kind: "request" | "issued"; id: number } | null;

const cap = (s: string) => `${s[0]?.toUpperCase() ?? ""}${s.slice(1).replaceAll("_", " ")}`;
const unpaid = (r: TRequest) => !!r.invoice && r.invoice.status !== "paid";
const sent = (r: TRequest) => (r.delivery === "collect" ? "To collect" : `By ${r.delivery}`);
const matches = (p: Person, q: string) => !q || `${p?.full_name ?? ""} ${p?.admission_no ?? ""}`.toLowerCase().includes(q.trim().toLowerCase());
const RequestStatus = ({ r }: { r: TRequest }) => (r.status !== "requested" ? <Chip tone={r.status === "issued" ? "ok" : "neutral"}>{cap(r.status)}</Chip> : unpaid(r) ? <Chip>Fee not paid</Chip> : <Chip tone="bad">To issue</Chip>);

export function Transcripts({ issued, signers, verifyBase, requests = [], fee = null, canWaive = false }: { issued: Issued[]; signers: string[]; verifyBase: string; requests?: TRequest[]; fee?: number | null; canWaive?: boolean }) {
  const waiting = requests.filter((r) => r.status === "requested");
  const [view, setView] = useState<"requests" | "issued">("requests");
  const [panel, setPanel] = useState<Panel>(null);
  const [status, setStatus] = useState(""), [q, setQ] = useState("");
  const req = panel?.kind === "request" ? requests.find((r) => r.id === panel.id) : undefined;
  const done = panel?.kind === "issued" ? issued.find((t) => t.id === panel.id) : undefined;
  const rank = (r: TRequest) => (r.status !== "requested" ? 2 : unpaid(r) ? 1 : 0);
  const list = requests.filter((r) => (!status || r.status === status) && matches(r.student, q)).sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.created_at.localeCompare(a.created_at) : a.created_at.localeCompare(b.created_at)));
  const papers = issued.filter((t) => matches(t.student, q));
  const open = (e: React.MouseEvent, p: Panel) => { if (!onControl(e) && !window.getSelection()?.toString()) setPanel(p); };
  const has = view === "requests" ? requests.length > 0 : issued.length > 0;
  return (
    <div>
      <PageHead title="Transcripts">
        <Btn onClick={() => setPanel({ kind: "fee" })}>{fee == null ? "Set the fee" : `Fee ${inr(Number(fee))} a copy`}</Btn>
        <Btn onClick={() => setPanel({ kind: "add" })}>Add a request</Btn>
        <Btn kind="primary" onClick={() => setPanel({ kind: "issue" })}>Issue a transcript</Btn>
      </PageHead>
      <div className="mb-4"><Choices label="Show" value={view} onChange={([v]) => { setView(v as typeof view); setStatus(""); }} options={[{ value: "requests", label: waiting.length ? `Requests, ${waiting.length} waiting` : "Requests" }, { value: "issued", label: "Issued" }]} /></div>
      {has && <FilterBar clear={status || q ? () => { setStatus(""); setQ(""); } : undefined}>
        <Input type="search" aria-label="Find a student" placeholder="Name or admission number" className="w-64!" value={q} onChange={(e) => setQ(e.target.value)} />
        {view === "requests" && <Filter label="Status" value={status} changed={!!status} onChange={setStatus} options={[{ value: "", label: "All" }, ...[...new Set(requests.map((r) => r.status))].map((s) => ({ value: s, label: s === "requested" ? "Waiting" : cap(s) }))]} />}
      </FilterBar>}
      {view === "requests" ? !list.length ? <Empty art="no-results" icon="exams" title={requests.length ? "No requests match" : "No requests yet"} /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>Student</th><th className="max-lg:hidden">Admission no</th><th className="text-center max-lg:hidden">Copies</th><th className="max-lg:hidden">For</th><th className="max-lg:hidden">Delivery</th><th className="max-lg:hidden">Asked on</th><th>Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id} data-row="" onClick={(e) => open(e, { kind: "request", id: r.id })}>
              <th scope="row"><span className="flex items-center gap-3"><Face name={r.student?.full_name ?? ""} photo={r.student?.photo_path} gender={r.student?.gender} size={28} />{r.student?.full_name}</span></th><td className="whitespace-nowrap max-lg:hidden">{r.student?.admission_no}</td><td className="text-center tabular-nums max-lg:hidden">{r.copies}</td><td className="max-w-[260px] truncate max-lg:hidden" title={r.purpose ?? undefined}>{r.purpose}</td>
              <td className="whitespace-nowrap max-lg:hidden">{sent(r)}{r.sealed ? ", sealed" : ""}</td><td className="whitespace-nowrap tabular-nums max-lg:hidden">{day(r.created_at)}</td><td><RequestStatus r={r} /></td>
              <td className="kc-go"><OpenButton label={`Request of ${r.student?.full_name}`} open={req?.id === r.id} onClick={() => setPanel({ kind: "request", id: r.id })} /></td>
            </tr>))}</tbody>
        </table>
      ) : !papers.length ? <Empty art="no-results" icon="exams" title={issued.length ? "No transcripts match" : "No transcripts issued yet"} /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>Student</th><th className="max-lg:hidden">Admission no</th><th>Transcript no</th><th className="text-center max-lg:hidden">CGPA</th><th className="max-lg:hidden">Issued on</th><th className="max-lg:hidden">Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{papers.map((t) => (
            <tr key={t.id} data-row="" onClick={(e) => open(e, { kind: "issued", id: t.id })}>
              <th scope="row"><span className="flex items-center gap-3"><Face name={t.student?.full_name ?? ""} photo={t.student?.photo_path} gender={t.student?.gender} size={28} />{t.student?.full_name}</span></th><td className="whitespace-nowrap max-lg:hidden">{t.student?.admission_no}</td><td className="whitespace-nowrap tabular-nums">{t.serial}</td><td className="text-center tabular-nums max-lg:hidden">{t.cgpa}</td><td className="whitespace-nowrap tabular-nums max-lg:hidden">{day(t.issued_at)}</td>
              <td className="max-lg:hidden">{t.revoked_at ? <Chip>Withdrawn</Chip> : <Chip tone="ok">Valid</Chip>}</td>
              <td className="kc-go"><OpenButton label={`Transcript of ${t.student?.full_name}`} open={done?.id === t.id} onClick={() => setPanel({ kind: "issued", id: t.id })} /></td>
            </tr>))}</tbody>
        </table>
      )}
      <SidePanel open={!!panel && (panel.kind === "request" ? !!req : panel.kind === "issued" ? !!done : true)} onClose={() => setPanel(null)}
        title={req?.student?.full_name ?? done?.student?.full_name ?? (panel?.kind === "fee" ? "Transcript fee" : panel?.kind === "add" ? "Add a request" : "Issue a transcript")}>
        {panel?.kind === "fee" && <FeeForm fee={fee} />}
        {panel?.kind === "add" && <AddRequest />}
        {panel?.kind === "issue" && <IssueForm signers={signers} verifyBase={verifyBase} />}
        {req && <RequestPanel key={req.id} r={req} canWaive={canWaive} />}
        {done && <IssuedPanel key={done.id} t={done} signers={signers} verifyBase={verifyBase} />}
      </SidePanel>
    </div>
  );
}

function RequestPanel({ r, canWaive }: { r: TRequest; canWaive: boolean }) {
  const [why, setWhy] = useState("");
  const { pending, run, note } = useAct();
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Admission no", r.student?.admission_no], ["Copies", `${r.copies}${r.sealed ? ", sealed" : ""}`], ["For", r.purpose], ["Delivery", sent(r)], ["Address", r.address], ["Asked on", day(r.created_at)], ["Fee", r.invoice ? unpaid(r) ? "Not paid" : "Paid" : null], ["Status", <RequestStatus key="s" r={r} />], ["Note", r.note]]} />
      {r.status === "requested" && <>
        <Btn kind="primary" className="self-start" disabled={pending} onClick={() => run(() => decideTranscriptRequest(r.id, true, "", ""))}>Issue</Btn>
        <section className="flex flex-col gap-4">
          <h3 className="text-[15.5px] font-semibold">{canWaive ? "Decline, or issue without the fee" : "Decline"}</h3>
          <Fld label="Reason" htmlFor="tr-why"><Input id="tr-why" required value={why} onChange={(e) => setWhy(e.target.value)} /></Fld>
          <div className="flex flex-wrap gap-2">
            <Btn disabled={pending || !why.trim()} onClick={() => run(() => decideTranscriptRequest(r.id, false, why))}>Decline</Btn>
            {canWaive && <Btn disabled={pending || !why.trim()} onClick={() => run(() => decideTranscriptRequest(r.id, true, "", why))}>Issue, waiving dues</Btn>}
          </div>
        </section>
      </>}
      {note}
    </div>
  );
}

function IssuedPanel({ t, signers, verifyBase }: { t: Issued } & Print) {
  const [asking, setAsking] = useState(false);
  const { msg, setMsg, pending, run, note } = useAct();
  const reprint = () => run(async () => {
    const r = await reprintTranscript(t.id);
    if (!r.ok) return r;
    await downloadPdf(consolidatedPdf(r.student, r.rows, r.standing, r.percent, { verifyUrl: verifyBase + r.token, signers, serial: r.serial }, r.external));
    return { ok: true, message: "Downloaded" };
  });
  return (
    <div className="flex flex-col gap-6">
      <FactsTable facts={[["Admission no", t.student?.admission_no], ["Transcript no", t.serial], ["CGPA", t.cgpa], ["Issued on", day(t.issued_at)], ["Withdrawn on", t.revoked_at && day(t.revoked_at)], ["Status", t.revoked_at ? <Chip key="s">Withdrawn</Chip> : <Chip key="s" tone="ok">Valid</Chip>]]} />
      {!t.revoked_at && <div className="flex gap-2"><Btn kind="primary" icon="download-simple" disabled={pending} onClick={reprint}>{pending ? "Preparing…" : "Reprint"}</Btn><Btn disabled={pending} onClick={() => { setMsg(null); setAsking(true); }}>Withdraw</Btn></div>}
      {!asking && note}
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} busy={pending} error={msg && !msg.ok ? msg.text : null} title={`Withdraw transcript ${t.serial ?? ""}?`} confirm="Withdraw" onConfirm={() => run(() => revokeTranscript(t.id), () => setAsking(false))}>Anyone who scans its QR will see it isn&apos;t valid.</ConfirmDialog>
    </div>
  );
}

function IssueForm({ signers, verifyBase }: Print) {
  const [adm, setAdm] = useState("");
  const { pending, run, note } = useAct();
  const issue = () => run(async () => {
    const r = await issueTranscript(adm);
    if (!r.ok) return r;
    await downloadPdf(consolidatedPdf(r.student, r.rows, r.standing, r.percent, { verifyUrl: verifyBase + r.token, signers, serial: r.serial }, r.external));
    return { ok: true, message: `Issued for ${r.student.name}` };
  }, () => setAdm(""));
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); issue(); }}>
      <Fld label="Admission number" htmlFor="ti-adm"><Input id="ti-adm" required autoComplete="off" value={adm} onChange={(e) => setAdm(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" icon="download-simple" className="self-start" disabled={pending || !adm.trim()}>{pending ? "Issuing…" : "Issue and download"}</Btn>
      {note}
    </form>
  );
}

// For a student or a former student who asks at the office.
function AddRequest() {
  const blank = { adm: "", copies: "1", purpose: "", sealed: false, delivery: "collect", address: "" };
  const [f, setF] = useState(blank);
  const { pending, run, note } = useAct();
  const copies = Number(f.copies);
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); run(() => requestTranscriptFor(f.adm, copies || 1, f.purpose, f.sealed, f.delivery, f.address), () => setF(blank)); }}>
      <Fld label="Admission number" htmlFor="ta-adm" hint="A former student's works too"><Input id="ta-adm" required autoComplete="off" value={f.adm} onChange={(e) => setF({ ...f, adm: e.target.value })} /></Fld>
      <Fld label="Copies" htmlFor="ta-n"><Input id="ta-n" inputMode="numeric" className="w-28!" value={f.copies} onChange={(e) => setF({ ...f, copies: e.target.value })} /></Fld>
      <Fld label="What do you need it for?" htmlFor="ta-p"><Input id="ta-p" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></Fld>
      <Fld label="Delivery" htmlFor="ta-d"><Select id="ta-d" value={f.delivery} onChange={(e) => setF({ ...f, delivery: e.target.value })}><option value="collect">To collect</option><option value="post">Post</option><option value="courier">Courier</option><option value="email">Email</option></Select></Fld>
      {f.delivery !== "collect" && <Fld label={f.delivery === "email" ? "Email" : "Address"} htmlFor="ta-a"><Input id="ta-a" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Fld>}
      <Checkbox label="In a sealed envelope" checked={f.sealed} onChange={(e) => setF({ ...f, sealed: e.target.checked })} />
      <Btn type="submit" kind="primary" className="self-start" disabled={pending || !f.adm.trim()}>{pending ? "Adding…" : "Add request"}</Btn>
      {note}
    </form>
  );
}

function FeeForm({ fee }: { fee: number | null }) {
  const [v, setV] = useState(fee == null ? "" : String(Number(fee)));
  const { pending, run, note } = useAct();
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); run(() => setTranscriptFee(v)); }}>
      <Fld label="Fee a copy, ₹" htmlFor="tf-v" hint="Leave empty for no fee"><Input id="tf-v" inputMode="decimal" className="w-32!" value={v} onChange={(e) => setV(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={pending}>{pending ? "Saving…" : "Save"}</Btn>
      {note}
    </form>
  );
}
