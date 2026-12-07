"use client";
import { useId, useState, useTransition } from "react";
import { Btn, Card, Fld, Input, Note, Textarea } from "@/ui/parts";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import { APP_STATUS, GOVT_STATUS, SCHEME_KIND, type FamilyView, type Scheme } from "@/lib/data/scholarships";
import { applyScholarship, withdrawApplication } from "@/app/dashboard/scholarships/actions";

const amountText = (s: Pick<Scheme, "amountKind" | "amount">) => (s.amountKind === "percent" ? `${s.amount}% of the fee` : fmtMoney(s.amount));
const statusClass = (s: string) => (s === "approved" || s === "credited" ? "ct-status ct-ok" : s === "rejected" ? "text-[var(--ct-bad)]" : "ct-meta");

function Apply({ scheme, studentId, onDone }: { scheme: Scheme; studentId: number; onDone: () => void }) {
  const uid = useId();
  const [statement, setStatement] = useState("");
  const [docs, setDocs] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const send = () => start(async () => {
    setMsg(null);
    const r = await applyScholarship({ schemeId: scheme.id, studentId, statement, docsNote: docs });
    if (r.ok) onDone(); else setMsg({ ok: false, text: r.error });
  });
  return (
    <div className="mt-3 rounded-[8px] border border-[var(--ct-line)] p-4">
      <Fld label="Why this scholarship (optional)" htmlFor={`${uid}-s`}><Textarea id={`${uid}-s`} rows={3} maxLength={1000} value={statement} onChange={(e) => setStatement(e.target.value)} /></Fld>
      {scheme.docs.length > 0 && (
        <Fld label={`Documents you will bring to the office: ${scheme.docs.join(", ")}`} htmlFor={`${uid}-d`} className="mt-3">
          <Input id={`${uid}-d`} value={docs} maxLength={500} placeholder="For example: all ready, income certificate by Friday" onChange={(e) => setDocs(e.target.value)} />
        </Fld>
      )}
      <div className="mt-3 flex gap-2">
        <Btn kind="primary" disabled={pending} onClick={send}>{pending ? "Sending" : "Send application"}</Btn>
        <Btn kind="quiet" disabled={pending} onClick={onDone}>Cancel</Btn>
      </div>
      {msg && <div className="mt-2"><Note ok={msg.ok}>{msg.text}</Note></div>}
    </div>
  );
}

function Withdraw({ id }: { id: number }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <Btn size={28} kind="quiet" disabled={pending} onClick={() => start(async () => { const r = await withdrawApplication(id); if (!r.ok) setMsg(r.error); })}>{pending ? "Withdrawing" : "Withdraw"}</Btn>
      {msg && <Note ok={false}>{msg}</Note>}
    </>
  );
}

// A student (colleges) or a parent (schools): schemes open now, what was applied for, awards and government portal records.
export function FamilyScholarships({ studentId, view }: { studentId: number; view: FamilyView }) {
  const [applying, setApplying] = useState<number | null>(null);
  const applied = new Set(view.mine.filter((a) => a.status !== "withdrawn").map((a) => a.schemeId));
  const open = view.open;
  return (
    <div className="flex flex-col gap-4">
      <Card title="Open for applications">
        {open.length === 0 ? <p className="ct-meta mt-2">No scholarship is open right now.</p> : (
          <ul className="mt-2">
            {open.map((s) => (
              <li key={s.id} className="border-t border-[var(--ct-line)] py-3 first:border-t-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-[15px] font-medium">{s.name}</div>
                    <div className="ct-meta">{[SCHEME_KIND[s.kind], s.yearName, amountText(s), s.seats ? `${s.seats} seats` : null].filter(Boolean).join(", ")}</div>
                    <div className="ct-meta">{s.closesOn ? `Apply by ${fmtDay(s.closesOn)}` : "No closing date"}</div>
                  </div>
                  {applied.has(s.id) ? <span className="ct-meta">Applied</span>
                    : applying === s.id ? null : <Btn size={28} kind="primary" onClick={() => setApplying(s.id)}>Apply</Btn>}
                </div>
                {s.eligibility && <p className="mt-1 text-[13px] text-[var(--ct-text-2)]">{s.eligibility}</p>}
                {applying === s.id && <Apply scheme={s} studentId={studentId} onDone={() => setApplying(null)} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="My applications">
        {view.mine.length === 0 ? <p className="ct-meta mt-2">Nothing applied for yet.</p> : (
          <ul className="mt-2">
            {view.mine.map((a) => {
              const mine = view.payouts.filter((p) => p.applicationId === a.id);
              return (
                <li key={a.id} className="border-t border-[var(--ct-line)] py-3 first:border-t-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[15px] font-medium">{a.schemeName}</div>
                      <div className="ct-meta">Applied {fmtDay(a.createdAt)}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`text-[13px] ${statusClass(a.status)}`}>{APP_STATUS[a.status]}</span>
                      {(a.status === "submitted" || a.status === "shortlisted") && <Withdraw id={a.id} />}
                    </div>
                  </div>
                  {a.status === "approved" && a.awarded != null && <p className="mt-1 text-[13px]">Awarded {fmtMoney(a.awarded)}, received {fmtMoney(a.disbursed)}</p>}
                  {a.reason && <p className="ct-meta mt-1">{a.reason}</p>}
                  {mine.length > 0 && (
                    <ul className="mt-1">{mine.map((p) => (
                      <li key={p.id} className="ct-meta">{fmtDay(p.createdAt)}: {fmtMoney(p.amount)} {p.mode === "fee_credit" ? `taken off ${p.invoiceTitle ?? "your fee bill"}` : `paid to your bank account${p.reference ? `, ref ${p.reference}` : ""}`}</li>
                    ))}</ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {view.govt.length > 0 && (
        <Card title="Government scholarship">
          <ul className="mt-2">
            {view.govt.map((g) => (
              <li key={g.id} className="border-t border-[var(--ct-line)] py-3 first:border-t-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[15px] font-medium">{g.schemeName ?? g.portal}</div>
                    <div className="ct-meta">{[g.portal, g.portalAppId ? `Application ${g.portalAppId}` : null, g.yearName].filter(Boolean).join(", ")}</div>
                  </div>
                  <span className={`text-[13px] ${statusClass(g.status)}`}>{GOVT_STATUS[g.status]}</span>
                </div>
                {g.sanctioned != null && <p className="mt-1 text-[13px]">Sanctioned {fmtMoney(g.sanctioned)}{g.creditedOn ? `, credited ${fmtDay(g.creditedOn)}` : ""}</p>}
                {g.note && <p className="ct-meta mt-1">{g.note}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
