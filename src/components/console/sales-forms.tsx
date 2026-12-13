"use client";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createLead, updateLead, setLeadStatus, assignLead, addLeadNote, runFeeLookup, confirmFee, setQuoteStatus, decideApproval, type LeadForm } from "@/app/console/sales-actions";
import { btnPrimary, btnGhost, inputCls, labelCls } from "@/components/console/ui";
import type { Lead, Lookup } from "@/lib/sales";

const Req = () => <span aria-hidden className="text-cx-bad"> *</span>;
const PRODUCTS = ["CampusTwin", "HR", "Finance", "Alumni", "Desk", "Operations", "Placement"];
const STATUSES: [string, string][] = [["new", "New"], ["contacted", "Contacted"], ["demo_done", "Demo done"], ["quote_sent", "Quote sent"], ["won", "Won"], ["lost", "Lost"]];

function Err({ e }: { e: string | null | undefined }) { return e ? <p role="alert" className="text-[13px] text-cx-bad">{e}</p> : null; }

// One small action button with its error line.
function useDo() {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) =>
    start(async () => { const r = await fn(); if (r.ok) { setErr(null); after?.(); router.refresh(); } else setErr(r.error ?? "Could not do that."); });
  return { err, pending, run };
}

export function LeadFields({ lead, officers, isOwner }: { lead?: Lead; officers: { id: number; name: string }[]; isOwner: boolean }) {
  const [type, setType] = useState(lead?.type ?? "college");
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2"><label className={labelCls} htmlFor="l-inst">Institution<Req /></label><input id="l-inst" name="institution" required defaultValue={lead?.institution} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="l-type">Type<Req /></label>
          <select id="l-type" name="type" value={type} onChange={(e) => setType(e.target.value as typeof type)} className={inputCls}><option value="school">School</option><option value="college">College</option><option value="university">University</option></select></div>
        <div><label className={labelCls} htmlFor="l-city">City</label><input id="l-city" name="city" defaultValue={lead?.city ?? ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="l-state">State</label><input id="l-state" name="state" defaultValue={lead?.state ?? ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="l-camp">Campuses</label><input id="l-camp" name="campuses" type="number" min={1} defaultValue={lead?.campuses ?? 1} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="l-stu">Students</label><input id="l-stu" name="students" type="number" min={0} defaultValue={lead?.students ?? ""} className={inputCls} /></div>
        {!lead && <div><label className={labelCls} htmlFor="l-fee">Average yearly fee per student, if known</label><input id="l-fee" name="avg_fee" inputMode="numeric" className={inputCls} /></div>}
        <div><label className={labelCls} htmlFor="l-fu">Next follow-up</label><input id="l-fu" name="next_follow_up" type="date" defaultValue={lead?.next_follow_up ?? ""} className={inputCls} /></div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className={labelCls} htmlFor="l-cn">Contact name</label><input id="l-cn" name="contact_name" defaultValue={lead?.contact_name ?? ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="l-ce">Contact email</label><input id="l-ce" name="contact_email" type="email" defaultValue={lead?.contact_email ?? ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="l-cp">Contact phone</label><input id="l-cp" name="contact_phone" defaultValue={lead?.contact_phone ?? ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="l-erp">Current ERP</label><input id="l-erp" name="current_erp" defaultValue={lead?.current_erp ?? ""} className={inputCls} /></div>
        <div><label className={labelCls} htmlFor="l-spend">What they pay it, per year in total</label><input id="l-spend" name="current_erp_spend" inputMode="numeric" defaultValue={lead?.current_erp_spend ?? ""} className={inputCls} /></div>
        {isOwner && !lead && (
          <div><label className={labelCls} htmlFor="l-own">CSM</label>
            <select id="l-own" name="owner_officer_id" className={inputCls} defaultValue=""><option value="">Not assigned yet</option>{officers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
        )}
      </div>
      <fieldset><legend className={labelCls}>Products of interest</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">{PRODUCTS.map((p) => (
          <label key={p} className="inline-flex items-center gap-1.5 text-[13.5px] text-cx-text-2"><input type="checkbox" name="products" value={p} defaultChecked={lead?.products.includes(p) ?? p === "CampusTwin"} />{p}</label>))}</div>
      </fieldset>
    </div>
  );
}

export function NewLeadForm({ officers, isOwner }: { officers: { id: number; name: string }[]; isOwner: boolean }) {
  const [r, act, pending] = useActionState<LeadForm, FormData>(createLead, null);
  return (
    <form action={act} className="space-y-4">
      <LeadFields officers={officers} isOwner={isOwner} />
      <div className="flex items-center gap-3"><button className={btnPrimary} disabled={pending}>{pending ? "Saving" : "Add lead"}</button><Err e={r?.error} /></div>
    </form>
  );
}
export function EditLeadForm({ lead, officers, isOwner }: { lead: Lead; officers: { id: number; name: string }[]; isOwner: boolean }) {
  const [r, act, pending] = useActionState<LeadForm, FormData>(updateLead.bind(null, lead.id), null);
  return (
    <form action={act} className="space-y-4">
      <LeadFields lead={lead} officers={officers} isOwner={isOwner} />
      <div className="flex items-center gap-3"><button className={btnPrimary} disabled={pending}>{pending ? "Saving" : "Save changes"}</button><Err e={r?.error} /></div>
    </form>
  );
}

export function LeadControls({ lead, officers, isOwner }: { lead: Lead; officers: { id: number; name: string }[]; isOwner: boolean }) {
  const st = useDo(); const as = useDo(); const nt = useDo();
  const [status, setStatus] = useState(lead.status); const [reason, setReason] = useState(""); const [note, setNote] = useState("");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div><label className={labelCls} htmlFor="s-status">Status</label>
          <select id="s-status" value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        {status === "lost" && <div className="min-w-[220px] flex-1"><label className={labelCls} htmlFor="s-reason">Why it was lost<Req /></label><input id="s-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></div>}
        <button type="button" className={btnGhost} disabled={st.pending || status === lead.status} onClick={() => st.run(() => setLeadStatus(lead.id, status, reason))}>Change status</button>
        <Err e={st.err} />
      </div>
      {isOwner && (
        <div className="flex flex-wrap items-end gap-2">
          <div><label className={labelCls} htmlFor="s-own">CSM</label>
            <select id="s-own" defaultValue={lead.owner_officer_id ?? ""} onChange={(e) => as.run(() => assignLead(lead.id, e.target.value ? Number(e.target.value) : null))} className={inputCls}>
              <option value="">Not assigned (owners only)</option>{officers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
          <Err e={as.err} />
        </div>
      )}
      <div>
        <label className={labelCls} htmlFor="s-note">Add a note</label>
        <textarea id="s-note" rows={2} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} className={`${inputCls} h-auto py-2`} />
        <div className="mt-2 flex items-center gap-3"><button type="button" className={btnGhost} disabled={nt.pending || !note.trim()} onClick={() => nt.run(() => addLeadNote(lead.id, note), () => setNote(""))}>Add note</button><Err e={nt.err} /></div>
      </div>
    </div>
  );
}

export function FeeBox({ lead, lookups, canLookup }: { lead: Lead; lookups: Lookup[]; canLookup: boolean }) {
  const lk = useDo(); const cf = useDo();
  const [manual, setManual] = useState(lead.avg_fee ? String(lead.avg_fee) : "");
  const open = lookups.find((l) => l.status === "suggested");
  const [val, setVal] = useState(open?.value ? String(open.value) : "");
  return (
    <div className="space-y-4">
      <div className="text-[13.5px] text-cx-text-2">
        {lead.avg_fee
          ? <p>Confirmed average yearly fee per student: <strong className="text-cx-text">₹{Number(lead.avg_fee).toLocaleString("en-IN")}</strong> (by {lead.avg_fee_by}). Quotes use this.</p>
          : <p>No confirmed fee yet. A quote needs one: confirm the suggestion below or type the fee in.</p>}
      </div>
      {open && (
        <div className="space-y-2 rounded-lg border border-cx-line p-3">
          <p className="text-[13.5px] text-cx-text">Suggested: <strong>₹{Number(open.value).toLocaleString("en-IN")}</strong> a year per student{open.confidence ? `, confidence ${open.confidence}` : ""}. Found {new Date(open.found_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} by {open.model}. Check the sources before you confirm.</p>
          {typeof (open.detail as { basis?: string } | null)?.basis === "string" && <p className="text-[13px] text-cx-muted">{(open.detail as { basis: string }).basis}</p>}
          <ul className="space-y-0.5 text-[13px]">{open.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer" className="text-cx-link hover:underline">{s.title || s.url}</a></li>)}</ul>
          <div className="flex flex-wrap items-end gap-2">
            <div><label className={labelCls} htmlFor="f-val">Fee to use (edit if needed)<Req /></label><input id="f-val" inputMode="numeric" value={val} onChange={(e) => setVal(e.target.value)} className={inputCls} /></div>
            <button type="button" className={btnPrimary} disabled={cf.pending} onClick={() => cf.run(() => confirmFee(lead.id, open.id, val))}>Confirm this fee</button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {canLookup && <button type="button" className={btnGhost} disabled={lk.pending} onClick={() => lk.run(() => runFeeLookup(lead.id))}>{lk.pending ? "Searching" : "Find the fee online"}</button>}
        <div><label className={labelCls} htmlFor="f-man">Or type the fee in</label><input id="f-man" inputMode="numeric" value={manual} onChange={(e) => setManual(e.target.value)} className={inputCls} /></div>
        <button type="button" className={btnGhost} disabled={cf.pending || !manual.trim()} onClick={() => cf.run(() => confirmFee(lead.id, null, manual))}>Use this fee</button>
      </div>
      <Err e={lk.err} /><Err e={cf.err} />
      {lookups.filter((l) => l.id !== open?.id).length > 0 && (
        <details className="text-[13px] text-cx-muted"><summary className="cursor-pointer">Earlier lookups</summary>
          <ul className="mt-1 space-y-0.5">{lookups.filter((l) => l.id !== open?.id).map((l) => <li key={l.id}>{new Date(l.found_at).toLocaleDateString("en-IN")}: {l.value ? `₹${Number(l.value).toLocaleString("en-IN")}` : "nothing found"} ({l.status}{l.confirmed_by ? `, ${l.confirmed_by}` : ""})</li>)}</ul></details>
      )}
    </div>
  );
}

export function QuoteActions({ id, status, approval, latest }: { id: number; status: string; approval: string; latest: boolean }) {
  const d = useDo(); const [reason, setReason] = useState(""); const [lost, setLost] = useState(false);
  if (!latest) return <p className="text-[13px] text-cx-muted">An older revision. Open the latest one to act on it.</p>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {status === "draft" && <button type="button" className={btnPrimary} disabled={d.pending || approval === "rejected" || approval === "pending"} onClick={() => d.run(() => setQuoteStatus(id, "sent", ""))}>Mark as sent</button>}
        {status === "sent" && <button type="button" className={btnPrimary} disabled={d.pending} onClick={() => d.run(() => setQuoteStatus(id, "accepted", ""))}>Mark accepted</button>}
        {["draft", "sent", "awaiting_approval", "expired"].includes(status) && <button type="button" className={btnGhost} onClick={() => setLost(!lost)}>Mark lost</button>}
      </div>
      {lost && <div className="flex flex-wrap items-end gap-2"><div className="min-w-[240px] flex-1"><label className={labelCls} htmlFor="q-lost">Reason<Req /></label><input id="q-lost" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></div>
        <button type="button" className={btnGhost} disabled={d.pending} onClick={() => d.run(() => setQuoteStatus(id, "lost", reason))}>Save as lost</button></div>}
      {approval === "rejected" && <p className="text-[13px] text-cx-muted">The owner refused the discount. Make a new revision with a lower discount.</p>}
      <Err e={d.err} />
    </div>
  );
}

export function ApprovalButtons({ id }: { id: number }) {
  const d = useDo(); const [note, setNote] = useState("");
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-[200px] flex-1"><label className="sr-only" htmlFor={`ap-${id}`}>Note</label><input id={`ap-${id}`} placeholder="Note (needed to refuse)" value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></div>
      <button type="button" className={btnPrimary} disabled={d.pending} onClick={() => d.run(() => decideApproval(id, true, note))}>Approve</button>
      <button type="button" className={btnGhost} disabled={d.pending} onClick={() => d.run(() => decideApproval(id, false, note))}>Refuse</button>
      <Err e={d.err} />
    </div>
  );
}
