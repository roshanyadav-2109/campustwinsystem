"use client";
// Scholarships as a student (colleges) or a parent (schools) uses them: what can be applied for now, the government portals,
// what was applied for, and awards. Applying and the portal number are in the side panel. The office works in Eternity Finance.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Btn, Note } from "@/ui/parts";
import { Icon, Sign, StateButton } from "@/ui/kit";
import { Facts, Records, useClosePanel } from "@/components/student/record-list";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { APP_STATUS, GOVT_STATUS, SCHEME_KIND, type FamilyView, type OpenScheme, type PortalOpen } from "@/lib/scholarships-shared";
import { applyScholarship, reportPortalId, withdrawApplication } from "@/app/dashboard/scholarships/actions";

type Said = { ok: boolean; text: string } | null;
const amountText = (s: Pick<OpenScheme, "amountKind" | "amount">) => (s.amountKind === "percent" ? `${s.amount}% of the fee` : fmtMoney(s.amount));
const warn = (words: React.ReactNode) => <span className="kc-word"><Icon name="warning-circle" size={18} />{words}</span>;
const mark = (s: string, words: string) => (s === "approved" || s === "credited" ? <span className="kc-word"><Sign kind="ok" size={18} />{words}</span> : s === "rejected" ? <span className="kc-word"><Sign kind="no" size={18} />{words}</span> : words);
const last = (d: number) => (d < 0 ? "Closed" : d === 0 ? "Last day today" : `${d} ${d === 1 ? "day" : "days"} left`);

function Apply({ scheme, studentId }: { scheme: OpenScheme; studentId: number }) {
  const router = useRouter();
  const [statement, setStatement] = useState("");
  const [docs, setDocs] = useState("");
  const [msg, setMsg] = useState<Said>(null);
  const [pending, start] = useTransition();
  if (scheme.applied || msg?.ok) return <Note ok>{msg?.text ?? "You have applied for this."}</Note>;
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const r = await applyScholarship({ schemeId: scheme.id, studentId, statement, docsNote: docs });
      setMsg(r.ok ? { ok: true, text: "Your application is sent." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    }); }}>
      <Field label="Why this scholarship" htmlFor="sc-why"><Textarea id="sc-why" rows={3} maxLength={1000} value={statement} onChange={(e) => setStatement(e.target.value)} /></Field>
      {scheme.docs.length > 0 && <Field label="Documents you will bring to the office" htmlFor="sc-docs" hint={scheme.docs.join(", ")}><Input id="sc-docs" maxLength={500} value={docs} placeholder="All ready, income certificate by Friday" onChange={(e) => setDocs(e.target.value)} /></Field>}
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Send application" working="Sending" done="Sent" />
      {msg && <Note ok={false}>{msg.text}</Note>}
    </form>
  );
}

function Withdraw({ id }: { id: number }) {
  const router = useRouter();
  const close = useClosePanel();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <Btn kind="danger" disabled={pending} onClick={() => start(async () => { const r = await withdrawApplication(id); if (r.ok) { router.refresh(); close(); } else setMsg(r.error); })}>{pending ? "Withdrawing" : "Withdraw"}</Btn>
      {msg && <Note ok={false}>{msg}</Note>}
    </div>
  );
}

// 0983: give the portal application id (NSP / state); the office verifies it before the institute's date
function PortalId({ p, studentId }: { p: PortalOpen; studentId: number }) {
  const router = useRouter();
  const [v, setV] = useState(p.reported?.portalAppId ?? "");
  const [msg, setMsg] = useState<Said>(null);
  const [pending, start] = useTransition();
  if (p.reported && p.reported.status !== "applied") return null;
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const r = await reportPortalId({ windowId: p.id, studentId, appId: v });
      setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    }); }}>
      <Field label="Your application number on the portal" htmlFor="sc-portal"><Input id="sc-portal" required maxLength={60} value={v} onChange={(e) => { setV(e.target.value); setMsg(null); }} placeholder="As the portal shows it" /></Field>
      <StateButton type="submit" state={pending ? "working" : "ready"} ready={p.reported ? "Change" : "Save"} working="Saving" done="Saved" disabled={!v.trim()} />
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
    </form>
  );
}

export function FamilyScholarships({ studentId, view }: { studentId: number; view: FamilyView }) {
  return (
    <div className="space-y-9">
      {view.warnings.length > 0 && (
        <section className="space-y-2">
          <h2 className="t-h2 text-ink-900">Renewal at risk</h2>
          {view.warnings.map((w) => <p key={`${w.scheme}-${w.kind}`} className="kc-warn"><Icon name="warning-circle" size={18} />{w.message}</p>)}
          <p className="text-[14px] text-ink-900">There is still time. Speak to your mentor or the scholarship office.</p>
        </section>
      )}
      <Records label="Open for applications" title="Open for applications" none="No scholarship is open right now."
        columns={[{ label: "Scholarship" }, { label: "Kind", width: "14%", wide: true }, { label: "Amount", width: "16%" }, { label: "Seats", width: "9%", wide: true }, { label: "Apply by", width: "15%" }, { label: "Status", width: "14%" }]}
        rows={view.open.map((s) => ({
          id: s.id, name: s.name, cells: [s.name, SCHEME_KIND[s.kind], amountText(s), s.seats ?? "", s.closesOn ? fmtDay(s.closesOn) : "No closing date", s.applied ? <span key="a" className="kc-word"><Sign kind="ok" size={18} />Applied</span> : "Not applied"],
          body: <><Facts facts={[["Kind", SCHEME_KIND[s.kind]], ["Year", s.fy], ["Amount", amountText(s)], ["Seats", s.seats], ["Apply by", s.closesOn ? fmtDay(s.closesOn) : "No closing date"], ["Who can apply", s.eligibility]]} /><Apply scheme={s} studentId={studentId} /></>,
        }))} />
      {view.portals.length > 0 && (
        <Records label="Government scholarship dates" title="Government scholarship dates"
          columns={[{ label: "Scheme" }, { label: "Portal", width: "22%" }, { label: "Apply by", width: "15%" }, { label: "Time left", width: "15%" }, { label: "My number", width: "18%" }]}
          rows={view.portals.map((p) => {
            const time = p.daysLeft <= 7 && p.daysLeft >= 0 && !p.reported ? <span key="t">{warn(last(p.daysLeft))}</span> : last(p.daysLeft);
            return {
              id: p.id, name: p.schemeName, cells: [p.schemeName, p.portal, fmtDay(p.applyBy), time, p.reported?.portalAppId ?? "Not given"],
              body: <><Facts facts={[["Portal", p.link ? <a key="l" href={p.link} target="_blank" rel="noopener noreferrer" className="underline underline-offset-3">{p.portal}</a> : p.portal], ["Year", p.fy], ["Apply by", fmtDay(p.applyBy)], ["Time left", last(p.daysLeft)], ["My number", p.reported?.portalAppId], ["Status", p.reported && mark(p.reported.status, GOVT_STATUS[p.reported.status])], ["Note", p.note]]} /><PortalId p={p} studentId={studentId} /></>,
            };
          })} />
      )}
      <Records label="My applications" title="My applications" none="Nothing applied for yet."
        columns={[{ label: "Scholarship" }, { label: "Applied", width: "15%" }, { label: "Awarded", width: "14%" }, { label: "Received", width: "14%" }, { label: "Status", width: "18%" }]}
        rows={view.mine.map((a) => ({
          id: a.id, name: a.scheme, cells: [a.scheme, fmtDay(a.createdAt), a.status === "approved" && a.awarded != null ? fmtMoney(a.awarded) : "", a.status === "approved" && a.awarded != null ? fmtMoney(a.paid) : "", <span key="s">{mark(a.status, APP_STATUS[a.status])}</span>],
          body: (
            <>
              <Facts facts={[["Status", mark(a.status, APP_STATUS[a.status])], ["Applied", fmtDay(a.createdAt)], ["Awarded", a.status === "approved" && a.awarded != null && fmtMoney(a.awarded)], ["Received", a.status === "approved" && a.awarded != null && fmtMoney(a.paid)], ["Reason", a.reason]]} />
              {a.payments.length > 0 && (
                <table className="w-full" aria-label="Payments"><thead><tr><th scope="col">Date</th><th scope="col">Amount</th><th scope="col">Where it went</th></tr></thead>
                  <tbody>{a.payments.map((p) => <tr key={`${p.createdAt}-${p.amount}`}><th scope="row">{fmtDay(p.createdAt)}</th><td>{fmtMoney(p.amount)}</td><td>{p.mode === "fee_credit" ? `Taken off ${p.bill ?? "your fee bill"}` : `Your bank account${p.reference ? `, reference ${p.reference}` : ""}`}</td></tr>)}</tbody></table>
              )}
            </>
          ),
          foot: a.status === "submitted" || a.status === "shortlisted" ? <Withdraw id={a.id} /> : undefined,
        }))} />
      {view.govt.length > 0 && (
        <Records label="Government scholarship" title="Government scholarship"
          columns={[{ label: "Scheme" }, { label: "Portal", width: "18%", wide: true }, { label: "Number", width: "16%" }, { label: "Sanctioned", width: "14%" }, { label: "Status", width: "20%" }]}
          rows={view.govt.map((g) => ({
            id: g.id, name: g.scheme ?? g.portal, cells: [g.scheme ?? g.portal, g.portal, g.portalAppId ?? "", g.sanctioned != null ? fmtMoney(g.sanctioned) : "", <span key="s">{mark(g.status, GOVT_STATUS[g.status])}</span>],
            body: <Facts facts={[["Status", mark(g.status, GOVT_STATUS[g.status])], ["Portal", g.portal], ["Number", g.portalAppId], ["Year", g.fy], ["Sanctioned", g.sanctioned != null && fmtMoney(g.sanctioned)], ["Credited", g.creditedOn && fmtDay(g.creditedOn)], ["Note", g.note]]} />,
          }))} />
      )}
    </div>
  );
}
