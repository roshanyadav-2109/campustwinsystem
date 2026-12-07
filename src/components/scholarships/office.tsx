"use client";
import { useId, useState, useTransition } from "react";
import { Btn, Card, Fld, Input, Metric, Note, Select, Textarea } from "@/ui/parts";
import { CsvButton } from "@/components/courses/csv-button";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import {
  APP_STATUS, GOVT_STATUS, SCHEME_KIND, SPONSOR_KIND, type Application, type Desk, type GovtRecord, type GovtStatus, type Scheme, type SchemeKind, type Sponsor,
} from "@/lib/data/scholarships";
import {
  decideApplication, disburseApplication, findStudents, saveGovt, saveScheme, saveSponsor, setSchemeStatus, withdrawApplication, type SchemeInput,
} from "@/app/dashboard/scholarships/actions";

type Msg = { ok: boolean; text: string } | null;
const money = (n: number) => fmtMoney(n);
const amountText = (s: Pick<Scheme, "amountKind" | "amount">) => (s.amountKind === "percent" ? `${s.amount}% of fee` : money(s.amount));
const window_ = (s: Pick<Scheme, "opensOn" | "closesOn">) => (s.opensOn || s.closesOn ? `${s.opensOn ? fmtDay(s.opensOn) : "now"} to ${s.closesOn ? fmtDay(s.closesOn) : "further notice"}` : "No dates set");
const statusClass = (s: string) => (s === "approved" || s === "credited" ? "ct-status ct-ok" : s === "rejected" ? "text-[var(--ct-bad)]" : "ct-meta");
const Empty_ = ({ text }: { text: string }) => <p className="ct-meta py-2">{text}</p>;

function useAct() {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) => {
    setMsg(null);
    start(async () => {
      const r = await fn();
      if (r.ok) { setMsg(r.message ? { ok: true, text: r.message } : null); after?.(); } else setMsg({ ok: false, text: r.error ?? "That could not be saved. Try again." });
    });
  };
  return { msg, setMsg, pending, run };
}

// ---------------------------------------------------------------------------------------------------------------- schemes
const blank = (years: Desk["years"]): SchemeInput => ({
  name: "", kind: "merit", sponsorId: "", yearId: String(years.find((y) => y.current)?.id ?? ""), amountKind: "amount", amount: "", seats: "", fund: "",
  eligibility: "", docs: "", opensOn: "", closesOn: "",
});
const fromScheme = (s: Scheme): SchemeInput => ({
  id: s.id, name: s.name, kind: s.kind, sponsorId: s.sponsorId ? String(s.sponsorId) : "", yearId: s.yearId ? String(s.yearId) : "", amountKind: s.amountKind, amount: String(s.amount),
  seats: s.seats ? String(s.seats) : "", fund: s.fund != null ? String(s.fund) : "", eligibility: s.eligibility ?? "", docs: s.docs.join("\n"), opensOn: s.opensOn ?? "", closesOn: s.closesOn ?? "",
});

function SchemeForm({ init, desk, onDone }: { init: SchemeInput; desk: Desk; onDone: () => void }) {
  const uid = useId();
  const [f, setF] = useState(init);
  const { msg, pending, run } = useAct();
  const set = (k: keyof SchemeInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <div className="rounded-[8px] border border-[var(--ct-line)] p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Fld label="Scheme name" htmlFor={`${uid}-n`} className="sm:col-span-2"><Input id={`${uid}-n`} value={f.name} maxLength={120} onChange={set("name")} /></Fld>
        <Fld label="Type" htmlFor={`${uid}-k`}>
          <Select id={`${uid}-k`} value={f.kind} onChange={set("kind")}>{(Object.keys(SCHEME_KIND) as SchemeKind[]).map((k) => <option key={k} value={k}>{SCHEME_KIND[k]}</option>)}</Select>
        </Fld>
        <Fld label="Sponsor" htmlFor={`${uid}-s`}>
          <Select id={`${uid}-s`} value={f.sponsorId} onChange={set("sponsorId")}><option value="">None (the institution)</option>{desk.sponsors.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        </Fld>
        <Fld label="Academic year" htmlFor={`${uid}-y`}>
          <Select id={`${uid}-y`} value={f.yearId} onChange={set("yearId")}><option value="">Any year</option>{desk.years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</Select>
        </Fld>
        <Fld label="Given as" htmlFor={`${uid}-ak`}>
          <Select id={`${uid}-ak`} value={f.amountKind} onChange={set("amountKind")}><option value="amount">A fixed amount</option><option value="percent">A percent of the fee</option></Select>
        </Fld>
        <Fld label={f.amountKind === "percent" ? "Percent of fee" : "Amount (rupees)"} htmlFor={`${uid}-a`}><Input id={`${uid}-a`} inputMode="decimal" value={f.amount} onChange={set("amount")} /></Fld>
        <Fld label="Seats (blank: no limit)" htmlFor={`${uid}-se`}><Input id={`${uid}-se`} inputMode="numeric" value={f.seats} onChange={set("seats")} /></Fld>
        <Fld label="Fund pledged (rupees, blank: none)" htmlFor={`${uid}-fu`}><Input id={`${uid}-fu`} inputMode="decimal" value={f.fund} onChange={set("fund")} /></Fld>
        <Fld label="Applications open" htmlFor={`${uid}-o`}><Input id={`${uid}-o`} type="date" value={f.opensOn} onChange={set("opensOn")} /></Fld>
        <Fld label="Applications close" htmlFor={`${uid}-c`}><Input id={`${uid}-c`} type="date" value={f.closesOn} onChange={set("closesOn")} /></Fld>
        <Fld label="Who can apply" htmlFor={`${uid}-e`} className="sm:col-span-2"><Textarea id={`${uid}-e`} rows={2} maxLength={1000} value={f.eligibility} onChange={set("eligibility")} /></Fld>
        <Fld label="Documents required (one per line)" htmlFor={`${uid}-d`}><Textarea id={`${uid}-d`} rows={2} value={f.docs} onChange={set("docs")} /></Fld>
      </div>
      <div className="mt-3 flex gap-2">
        <Btn kind="primary" disabled={pending} onClick={() => run(() => saveScheme(f), onDone)}>{pending ? "Saving" : "Save scheme"}</Btn>
        <Btn kind="quiet" disabled={pending} onClick={onDone}>Cancel</Btn>
      </div>
      {msg && <div className="mt-2"><Note ok={msg.ok}>{msg.text}</Note></div>}
    </div>
  );
}

export function SchemesView({ desk, canManage }: { desk: Desk; canManage: boolean }) {
  const [editing, setEditing] = useState<SchemeInput | null>(null);
  const { msg, pending, run } = useAct();
  return (
    <div className="flex flex-col gap-4">
      {canManage && (editing
        ? <SchemeForm key={editing.id ?? "new"} init={editing} desk={desk} onDone={() => setEditing(null)} />
        : <div><Btn kind="primary" onClick={() => setEditing(blank(desk.years))}>New scheme</Btn></div>)}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      {desk.schemes.length === 0 ? (
        <Card><p className="ct-meta">No scholarship schemes yet.</p></Card>
      ) : desk.schemes.map((s) => (
        <Card key={s.id} title={s.name}
          meta={[SCHEME_KIND[s.kind], s.sponsorName, s.yearName, amountText(s), s.seats ? `${s.seats} seats` : "No seat limit"].filter(Boolean).join(", ")}
          right={canManage && (
            <div className="flex gap-2">
              <Btn size={28} onClick={() => setEditing(fromScheme(s))}>Edit</Btn>
              {s.status === "open"
                ? <Btn size={28} disabled={pending} onClick={() => run(() => setSchemeStatus(s.id, "closed"))}>Close applications</Btn>
                : <Btn size={28} kind="primary" disabled={pending} onClick={() => run(() => setSchemeStatus(s.id, "open"))}>{s.status === "draft" ? "Open applications" : "Reopen"}</Btn>}
            </div>
          )}>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Metric label="Status" value={s.status === "open" ? "Open" : s.status === "closed" ? "Closed" : "Draft"} size={18} kind={s.status === "open" ? "in" : "neutral"} />
            <Metric label="Applied" value={s.applicants} zero={!s.applicants} size={18} />
            <Metric label="Approved" value={s.approved} zero={!s.approved} size={18} />
            <Metric label="Awarded" value={s.awarded ? money(s.awarded) : 0} zero={!s.awarded} size={18} />
            <Metric label="Paid out" value={s.disbursed ? money(s.disbursed) : 0} zero={!s.disbursed} size={18} />
          </div>
          <div className="ct-meta mt-3">{window_(s)}{s.fund != null ? `, fund ${money(s.fund)}` : ""}</div>
          {s.eligibility && <p className="mt-1 text-[13px] text-[var(--ct-text-2)]">{s.eligibility}</p>}
          {s.docs.length > 0 && <p className="ct-meta mt-1">Documents: {s.docs.join(", ")}</p>}
        </Card>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- applications
function Decide({ a, canManage }: { a: Application; canManage: boolean }) {
  const uid = useId();
  const suggested = a.amountKind === "percent" ? (a.feeBase > 0 ? String(Math.round(a.feeBase * a.schemeAmount) / 100) : "") : String(a.schemeAmount);
  const [amount, setAmount] = useState(suggested);
  const [reason, setReason] = useState("");
  const [docsOk, setDocsOk] = useState(a.docsVerified);
  const { msg, pending, run } = useAct();
  if (!canManage) return null;
  return (
    <div className="mt-3 rounded-[8px] border border-[var(--ct-line)] p-3">
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={docsOk} onChange={(e) => setDocsOk(e.target.checked)} /> Documents checked{a.docsRequired.length ? ` (${a.docsRequired.join(", ")})` : ""}</label>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Fld label="Amount awarded (rupees)" htmlFor={`${uid}-a`} hint={a.amountKind === "percent" ? `${a.schemeAmount}% of ${money(a.feeBase)} billed` : undefined}>
          <Input id={`${uid}-a`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Fld>
        <Fld label="Reason (needed to reject)" htmlFor={`${uid}-r`} className="sm:col-span-2"><Input id={`${uid}-r`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Fld>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {a.status === "submitted" && <Btn size={28} disabled={pending} onClick={() => run(() => decideApplication({ id: a.id, status: "shortlisted", reason, amount, docsOk }))}>Shortlist</Btn>}
        <Btn size={28} kind="primary" disabled={pending} onClick={() => run(() => decideApplication({ id: a.id, status: "approved", reason, amount, docsOk }))}>Approve</Btn>
        <Btn size={28} kind="danger" disabled={pending} onClick={() => run(() => decideApplication({ id: a.id, status: "rejected", reason, amount, docsOk }))}>Reject</Btn>
      </div>
      {msg && <div className="mt-2"><Note ok={msg.ok}>{msg.text}</Note></div>}
    </div>
  );
}

function Payout({ a, canManage, payouts }: { a: Application; canManage: boolean; payouts: Desk["payouts"] }) {
  const uid = useId();
  const left = Math.max(0, (a.awarded ?? 0) - a.disbursed);
  const [mode, setMode] = useState<"fee_credit" | "paid_out">(a.openBills.length ? "fee_credit" : "paid_out");
  const [amount, setAmount] = useState(String(left));
  const [invoice, setInvoice] = useState(String(a.openBills[0]?.id ?? ""));
  const [ref, setRef] = useState("");
  const [paidOn, setPaidOn] = useState("");
  const [note, setNote] = useState("");
  const { msg, pending, run } = useAct();
  const mine = payouts.filter((p) => p.applicationId === a.id);
  return (
    <div className="mt-3">
      <div className="text-[13px]">Awarded {money(a.awarded ?? 0)}, paid out {money(a.disbursed)}{left > 0 ? `, ${money(left)} to pay` : ", fully paid"}</div>
      {mine.length > 0 && (
        <table className="ct-table mt-2 text-[13px]!"><tbody>
          {mine.map((p) => (
            <tr key={p.id}>
              <td className="tabular-nums">{fmtDay(p.createdAt)}</td>
              <td>{p.mode === "fee_credit" ? `Credited to ${p.invoiceTitle ?? "a fee bill"}` : `Paid out, ref ${p.reference ?? ""}${p.paidOn ? ` on ${fmtDay(p.paidOn)}` : ""}`}{p.note ? `, ${p.note}` : ""}</td>
              <td className="text-right tabular-nums">{money(p.amount)}</td>
            </tr>
          ))}
        </tbody></table>
      )}
      {canManage && left > 0 && (
        <div className="mt-3 rounded-[8px] border border-[var(--ct-line)] p-3">
          <div className="grid gap-3 sm:grid-cols-4">
            <Fld label="How" htmlFor={`${uid}-m`}>
              <Select id={`${uid}-m`} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="fee_credit">Credit to a fee bill</option><option value="paid_out">Paid out (bank transfer)</option></Select>
            </Fld>
            <Fld label="Amount (rupees)" htmlFor={`${uid}-a`}><Input id={`${uid}-a`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Fld>
            {mode === "fee_credit" ? (
              <Fld label="Fee bill" htmlFor={`${uid}-i`} className="sm:col-span-2">
                <Select id={`${uid}-i`} value={invoice} onChange={(e) => setInvoice(e.target.value)}>
                  {a.openBills.length === 0 && <option value="">No open bill</option>}
                  {a.openBills.map((b) => <option key={b.id} value={b.id}>{b.title}, {money(b.balance)} due</option>)}
                </Select>
              </Fld>
            ) : (<>
              <Fld label="Transfer reference" htmlFor={`${uid}-r`}><Input id={`${uid}-r`} value={ref} maxLength={80} onChange={(e) => setRef(e.target.value)} /></Fld>
              <Fld label="Paid on" htmlFor={`${uid}-d`}><Input id={`${uid}-d`} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Fld>
            </>)}
          </div>
          <Fld label="Note (optional)" htmlFor={`${uid}-n`} className="mt-3"><Input id={`${uid}-n`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Fld>
          <div className="mt-3"><Btn kind="primary" size={28} disabled={pending} onClick={() => run(() => disburseApplication({ applicationId: a.id, mode, amount, invoiceId: invoice, reference: ref, paidOn, note }))}>{pending ? "Saving" : "Record payment"}</Btn></div>
          {msg && <div className="mt-2"><Note ok={msg.ok}>{msg.text}</Note></div>}
        </div>
      )}
    </div>
  );
}

const FILTERS = ["all", "submitted", "shortlisted", "approved", "rejected"] as const;
export function ApplicationsView({ desk, canManage }: { desk: Desk; canManage: boolean }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>(desk.applications.some((a) => a.status === "submitted" || a.status === "shortlisted") ? "submitted" : "all");
  const [scheme, setScheme] = useState("");
  const { msg, pending, run } = useAct();
  const rows = desk.applications.filter((a) => a.status !== "withdrawn" && (filter === "all" || (filter === "submitted" ? a.status === "submitted" || a.status === "shortlisted" : a.status === filter)) && (!scheme || String(a.schemeId) === scheme));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((k) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
            className={`rounded-sm border px-2.5 py-1 text-[13px] ${filter === k ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>
            {k === "all" ? "All" : k === "submitted" ? "To decide" : APP_STATUS[k]}
          </button>
        ))}
        <Select className="ml-auto max-w-[260px]" aria-label="Scheme" value={scheme} onChange={(e) => setScheme(e.target.value)}>
          <option value="">All schemes</option>{desk.schemes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </div>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      {rows.length === 0 ? <Card><p className="ct-meta">No applications here.</p></Card> : rows.map((a) => (
        <Card key={a.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-[15px] font-medium">{a.studentName} <span className="ct-meta">{[a.classLabel, a.admissionNo].filter(Boolean).join(", ")}</span></div>
              <div className="ct-meta mt-0.5">{a.schemeName} ({SCHEME_KIND[a.schemeKind]}), applied {fmtDay(a.createdAt)}{a.appliedName ? ` by ${a.appliedName}` : ""}</div>
            </div>
            <div className="flex items-center gap-2">
              <span className={`text-[13px] ${statusClass(a.status)}`}>{APP_STATUS[a.status]}</span>
              {canManage && (a.status === "submitted" || a.status === "shortlisted") && <Btn size={28} kind="quiet" disabled={pending} onClick={() => run(() => withdrawApplication(a.id))}>Withdraw</Btn>}
            </div>
          </div>
          {a.statement && <p className="mt-2 text-[13px]">“{a.statement}”</p>}
          {a.docsNote && <p className="ct-meta mt-1">Documents: {a.docsNote}{a.docsVerified ? " (checked by the office)" : ""}</p>}
          {a.reason && <p className="ct-meta mt-1">{a.status === "rejected" ? "Reason" : "Note"}: {a.reason}</p>}
          {(a.status === "submitted" || a.status === "shortlisted") && <Decide key={`${a.id}-${a.status}`} a={a} canManage={canManage} />}
          {a.status === "approved" && <Payout a={a} canManage={canManage} payouts={desk.payouts} />}
        </Card>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- government portals
const PORTALS = ["NSP", "State portal", "Other"];
function GovtForm({ rec, desk, onDone }: { rec: GovtRecord | null; desk: Desk; onDone: () => void }) {
  const uid = useId();
  const [student, setStudent] = useState<{ id: number; name: string } | null>(rec ? { id: rec.studentId, name: rec.studentName } : null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: number; name: string; admissionNo: string }[]>([]);
  const [f, setF] = useState({
    yearId: String(rec?.yearId ?? desk.years.find((y) => y.current)?.id ?? ""), portal: rec?.portal ?? "NSP", schemeName: rec?.schemeName ?? "", portalAppId: rec?.portalAppId ?? "",
    status: (rec?.status ?? "applied") as string, sanctioned: rec?.sanctioned != null ? String(rec.sanctioned) : "", creditedOn: rec?.creditedOn ?? "", note: rec?.note ?? "",
  });
  const { msg, pending, run } = useAct();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <div className="rounded-[8px] border border-[var(--ct-line)] p-4">
      {!rec && (
        <Fld label={student ? `Student: ${student.name}` : "Find the student (name or admission number)"} htmlFor={`${uid}-q`}>
          <Input id={`${uid}-q`} value={q} placeholder={student ? "Search again to change" : ""} onChange={async (e) => { setQ(e.target.value); setFound(await findStudents(e.target.value)); }} />
          {found.length > 0 && <div className="mt-1 flex flex-col rounded-[8px] border border-[var(--ct-line)]">{found.map((s) => (
            <button key={s.id} type="button" className="px-3 py-1.5 text-left text-[13px] hover:bg-[var(--ct-hover,#f4f5f5)]" onClick={() => { setStudent(s); setFound([]); setQ(""); }}>{s.name} <span className="ct-meta">{s.admissionNo}</span></button>
          ))}</div>}
        </Fld>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Fld label="Portal" htmlFor={`${uid}-p`}><Select id={`${uid}-p`} value={f.portal} onChange={set("portal")}>{PORTALS.map((p) => <option key={p}>{p}</option>)}</Select></Fld>
        <Fld label="Scheme on the portal" htmlFor={`${uid}-s`}><Input id={`${uid}-s`} value={f.schemeName} maxLength={160} placeholder="Post Matric Scholarship" onChange={set("schemeName")} /></Fld>
        <Fld label="Portal application id" htmlFor={`${uid}-i`}><Input id={`${uid}-i`} value={f.portalAppId} maxLength={60} onChange={set("portalAppId")} /></Fld>
        <Fld label="Academic year" htmlFor={`${uid}-y`}><Select id={`${uid}-y`} value={f.yearId} onChange={set("yearId")}><option value="">Not set</option>{desk.years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</Select></Fld>
        <Fld label="Status" htmlFor={`${uid}-t`}><Select id={`${uid}-t`} value={f.status} onChange={set("status")}>{(Object.keys(GOVT_STATUS) as GovtStatus[]).map((k) => <option key={k} value={k}>{GOVT_STATUS[k]}</option>)}</Select></Fld>
        <Fld label="Amount sanctioned (rupees)" htmlFor={`${uid}-a`}><Input id={`${uid}-a`} inputMode="decimal" value={f.sanctioned} onChange={set("sanctioned")} /></Fld>
        <Fld label="Credited on" htmlFor={`${uid}-c`}><Input id={`${uid}-c`} type="date" value={f.creditedOn} onChange={set("creditedOn")} /></Fld>
        <Fld label="Note" htmlFor={`${uid}-n`} className="sm:col-span-2"><Input id={`${uid}-n`} value={f.note} maxLength={300} onChange={set("note")} /></Fld>
      </div>
      <div className="mt-3 flex gap-2">
        <Btn kind="primary" disabled={pending || !student} onClick={() => run(() => saveGovt({ id: rec?.id, studentId: student!.id, ...f }), onDone)}>{pending ? "Saving" : "Save"}</Btn>
        <Btn kind="quiet" disabled={pending} onClick={onDone}>Cancel</Btn>
      </div>
      {msg && <div className="mt-2"><Note ok={msg.ok}>{msg.text}</Note></div>}
    </div>
  );
}

export function GovtView({ desk, canManage }: { desk: Desk; canManage: boolean }) {
  const [editing, setEditing] = useState<GovtRecord | "new" | null>(null);
  const [status, setStatus] = useState("");
  const rows = desk.govt.filter((g) => !status || g.status === status);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {canManage && !editing && <Btn kind="primary" onClick={() => setEditing("new")}>Add a portal record</Btn>}
        <Select className="ml-auto max-w-[220px]" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>{(Object.keys(GOVT_STATUS) as GovtStatus[]).map((k) => <option key={k} value={k}>{GOVT_STATUS[k]}</option>)}
        </Select>
      </div>
      {editing && canManage && <GovtForm key={editing === "new" ? "new" : editing.id} rec={editing === "new" ? null : editing} desk={desk} onDone={() => setEditing(null)} />}
      {rows.length === 0 ? <Card><p className="ct-meta">No government scholarship records yet. Add the portal application id of each student who applied on NSP or a state portal, and keep its status here.</p></Card> : (
        <Card flush>
          <table className="ct-table">
            <thead><tr><th>Student</th><th>Portal</th><th>Application id</th><th>Status</th><th className="text-right">Sanctioned</th><th>Credited</th><th /></tr></thead>
            <tbody>
              {rows.map((g) => (
                <tr key={g.id}>
                  <td>{g.studentName}<div className="ct-meta">{[g.classLabel, g.yearName].filter(Boolean).join(", ")}</div></td>
                  <td>{g.portal}{g.schemeName && <div className="ct-meta">{g.schemeName}</div>}</td>
                  <td className="tabular-nums">{g.portalAppId ?? <span className="ct-meta">n/a</span>}</td>
                  <td><span className={statusClass(g.status)}>{GOVT_STATUS[g.status]}</span>{g.note && <div className="ct-meta">{g.note}</div>}</td>
                  <td className="text-right tabular-nums">{g.sanctioned != null ? money(g.sanctioned) : <span className="ct-meta">n/a</span>}</td>
                  <td className="tabular-nums">{g.creditedOn ? fmtDay(g.creditedOn) : <span className="ct-meta">n/a</span>}</td>
                  <td className="text-right">{canManage && <Btn size={28} onClick={() => setEditing(g)}>Update</Btn>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- sponsors
function SponsorForm({ rec, onDone }: { rec: Sponsor | null; onDone: () => void }) {
  const uid = useId();
  const [f, setF] = useState({ name: rec?.name ?? "", kind: rec?.kind ?? "trust", contact: rec?.contact ?? "", note: rec?.note ?? "", active: rec?.active ?? true });
  const { msg, pending, run } = useAct();
  return (
    <div className="rounded-[8px] border border-[var(--ct-line)] p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Fld label="Sponsor name" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></Fld>
        <Fld label="Type" htmlFor={`${uid}-k`}><Select id={`${uid}-k`} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(SPONSOR_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Fld>
        <Fld label="Contact" htmlFor={`${uid}-c`}><Input id={`${uid}-c`} value={f.contact} maxLength={200} onChange={(e) => setF({ ...f, contact: e.target.value })} /></Fld>
        <Fld label="Note" htmlFor={`${uid}-t`} className="sm:col-span-2"><Input id={`${uid}-t`} value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} /></Fld>
        {rec && <label className="flex items-end gap-2 pb-2 text-[13px]"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Still sponsoring</label>}
      </div>
      <div className="mt-3 flex gap-2">
        <Btn kind="primary" disabled={pending} onClick={() => run(() => saveSponsor({ id: rec?.id, ...f }), onDone)}>{pending ? "Saving" : "Save sponsor"}</Btn>
        <Btn kind="quiet" disabled={pending} onClick={onDone}>Cancel</Btn>
      </div>
      {msg && <div className="mt-2"><Note ok={msg.ok}>{msg.text}</Note></div>}
    </div>
  );
}

export function SponsorsView({ desk, canManage }: { desk: Desk; canManage: boolean }) {
  const [editing, setEditing] = useState<Sponsor | "new" | null>(null);
  return (
    <div className="flex flex-col gap-4">
      {canManage && !editing && <div><Btn kind="primary" onClick={() => setEditing("new")}>Add a sponsor</Btn></div>}
      {editing && canManage && <SponsorForm key={editing === "new" ? "new" : editing.id} rec={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}
      {desk.sponsors.length === 0 ? <Card><p className="ct-meta">No sponsors yet.</p></Card> : (
        <Card flush>
          <table className="ct-table">
            <thead><tr><th>Sponsor</th><th>Type</th><th className="text-right">Schemes</th><th className="text-right">Pledged</th><th className="text-right">Awarded</th><th className="text-right">Paid out</th><th /></tr></thead>
            <tbody>
              {desk.sponsors.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}{!s.active && <span className="ct-meta"> (stopped)</span>}{s.contact && <div className="ct-meta">{s.contact}</div>}</td>
                  <td>{SPONSOR_KIND[s.kind] ?? s.kind}</td>
                  <td className="text-right tabular-nums">{s.schemes}</td>
                  <td className="text-right tabular-nums">{s.pledged ? money(s.pledged) : <span className="ct-meta">n/a</span>}</td>
                  <td className="text-right tabular-nums">{money(s.awarded)}</td>
                  <td className="text-right tabular-nums">{money(s.disbursed)}</td>
                  <td className="text-right">{canManage && <Btn size={28} onClick={() => setEditing(s)}>Edit</Btn>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- reports
export function ReportsView({ desk }: { desk: Desk }) {
  const live = desk.applications.filter((a) => a.status !== "withdrawn");
  const approved = live.filter((a) => a.status === "approved");
  const awarded = approved.reduce((n, a) => n + (a.awarded ?? 0), 0);
  const paid = desk.payouts.reduce((n, p) => n + p.amount, 0);
  const byClass = new Map<string, { applied: number; approved: number; awarded: number; paid: number }>();
  for (const a of live) {
    const k = a.classLabel || "No class";
    const r = byClass.get(k) ?? { applied: 0, approved: 0, awarded: 0, paid: 0 };
    r.applied += 1;
    if (a.status === "approved") { r.approved += 1; r.awarded += a.awarded ?? 0; r.paid += a.disbursed; }
    byClass.set(k, r);
  }
  const classRows = [...byClass.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  return (
    <div className="flex flex-col gap-4">
      <Card flush>
        <div className="grid grid-cols-2 gap-5 p-5 sm:grid-cols-4">
          <Metric label="Applications" value={live.length} zero={!live.length} />
          <Metric label="Approved" value={approved.length} zero={!approved.length} kind="in" />
          <Metric label="Awarded" value={awarded ? money(awarded) : 0} zero={!awarded} />
          <Metric label="Paid out" value={paid ? money(paid) : 0} zero={!paid} kind="in" />
        </div>
      </Card>
      <Card title="By scheme" right={<CsvButton filename="scholarships-by-scheme.csv" headers={["Scheme", "Type", "Sponsor", "Year", "Applied", "Approved", "Awarded", "Paid out"]}
        rows={desk.schemes.map((s) => [s.name, SCHEME_KIND[s.kind], s.sponsorName, s.yearName, s.applicants, s.approved, s.awarded, s.disbursed])} />}>
        {desk.schemes.length === 0 ? <Empty_ text="No schemes yet." /> : (
          <table className="ct-table mt-2"><thead><tr><th>Scheme</th><th className="text-right">Applied</th><th className="text-right">Approved</th><th className="text-right">Awarded</th><th className="text-right">Paid out</th></tr></thead>
            <tbody>{desk.schemes.map((s) => <tr key={s.id}><td>{s.name}<div className="ct-meta">{[SCHEME_KIND[s.kind], s.sponsorName, s.yearName].filter(Boolean).join(", ")}</div></td>
              <td className="text-right tabular-nums">{s.applicants}</td><td className="text-right tabular-nums">{s.approved}</td><td className="text-right tabular-nums">{money(s.awarded)}</td><td className="text-right tabular-nums">{money(s.disbursed)}</td></tr>)}</tbody></table>
        )}
      </Card>
      <Card title="By class or programme" right={<CsvButton filename="scholarships-by-class.csv" headers={["Class", "Applied", "Approved", "Awarded", "Paid out"]} rows={classRows.map(([k, r]) => [k, r.applied, r.approved, r.awarded, r.paid])} />}>
        {classRows.length === 0 ? <Empty_ text="No applications yet." /> : (
          <table className="ct-table mt-2"><thead><tr><th>Class</th><th className="text-right">Applied</th><th className="text-right">Approved</th><th className="text-right">Awarded</th><th className="text-right">Paid out</th></tr></thead>
            <tbody>{classRows.map(([k, r]) => <tr key={k}><td>{k}</td><td className="text-right tabular-nums">{r.applied}</td><td className="text-right tabular-nums">{r.approved}</td><td className="text-right tabular-nums">{money(r.awarded)}</td><td className="text-right tabular-nums">{money(r.paid)}</td></tr>)}</tbody></table>
        )}
      </Card>
      <Card title="Payments" right={<CsvButton filename="scholarship-payments.csv" headers={["Date", "Student", "Scheme", "How", "Bill or reference", "Amount"]}
        rows={desk.payouts.map((p) => [p.createdAt.slice(0, 10), p.studentName, p.schemeName, p.mode === "fee_credit" ? "Fee credit" : "Paid out", p.mode === "fee_credit" ? p.invoiceTitle : p.reference, p.amount])} />}>
        {desk.payouts.length === 0 ? <Empty_ text="Nothing paid out yet." /> : (
          <table className="ct-table mt-2"><tbody>{desk.payouts.slice(0, 50).map((p) => (
            <tr key={p.id}><td className="tabular-nums">{fmtDay(p.createdAt)}</td><td>{p.studentName}</td><td>{p.schemeName}</td>
              <td>{p.mode === "fee_credit" ? `Credit to ${p.invoiceTitle ?? "a bill"}` : `Paid out, ${p.reference ?? ""}`}</td><td className="text-right tabular-nums">{money(p.amount)}</td></tr>))}</tbody></table>
        )}
      </Card>
    </div>
  );
}
