import { DOC_STATE, PAY_STATUS, feeText, type DocRow, type DocsView, type FeesView } from "@/lib/docs";
import { fmtDate, todayIST } from "@/lib/format";
import { when } from "@/lib/leads";
import { Section, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { DocUpload } from "@/components/doc-upload";
import { checkDocument, officeUploadFinish, officeUploadStart, recordFee } from "./doc-actions";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const TONE: Record<string, string> = { approved: "text-cx-ok", returned: "text-cx-bad", pending: "text-cx-text-2", replaced: "text-cx-muted" };

function FileLine({ d }: { d: DocRow }) {
  return (
    <p className="text-[12.5px] text-cx-muted">
      <a href={`/files/doc/${d.id}`} target="_blank" rel="noopener" className={linkCls}>{d.file_name ?? "Open file"}</a> · {kb(d.size)} · {d.added_by_kind === "office" ? "added by the office" : "uploaded by the applicant"} {when(d.created_at)}
    </p>
  );
}

function CheckForm({ d, application }: { d: DocRow; application: number }) {
  return (
    <ActionForm action={checkDocument} className="mt-2 grid gap-2 rounded-md border border-cx-line p-3 sm:grid-cols-2">
      <input type="hidden" name="doc" value={d.id} /><input type="hidden" name="application" value={application} />
      <div><label htmlFor={`st${d.id}`} className={labelCls}>Decision<Req /></label>
        <select id={`st${d.id}`} name="status" required defaultValue="approved" className={inputCls}><option value="approved">Approve</option><option value="returned">Return to the applicant</option></select></div>
      <div><label htmlFor={`vu${d.id}`} className={labelCls}>Valid until</label><input id={`vu${d.id}`} name="valid_until" type="date" defaultValue={d.valid_until ?? ""} className={inputCls} /></div>
      <div className="sm:col-span-2"><label htmlFor={`nt${d.id}`} className={labelCls}>Note to the applicant (needed to return)</label>
        <input id={`nt${d.id}`} name="note" maxLength={500} defaultValue={d.status === "returned" ? d.note ?? "" : ""} data-req-if="status=returned" className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13px] text-cx-text"><input type="checkbox" name="original_seen" defaultChecked={d.original_seen} className="h-4 w-4 accent-cx-text" /> Original seen</label>
      <div className="sm:text-right"><Submit className={btnPrimary} pending="Saving">Save</Submit></div>
    </ActionForm>
  );
}

// Documents and fees of one application, for the office (1044).
export function OfficeDocuments({ application, docs, canCheck }: { application: number; docs: DocsView | null; canCheck: boolean }) {
  if (!docs) return null;
  const current = (kind: string) => docs.docs.find((x) => x.kind === kind && x.status !== "replaced");
  const listed = new Set(docs.checklist.map((c) => c.kind));
  const extra = docs.docs.filter((d) => !listed.has(d.kind) && d.status !== "replaced");
  const history = docs.docs.filter((d) => d.status === "replaced");
  const row = (k: { kind: string; label: string; required: boolean; needs_original: boolean }, d: DocRow | undefined) => (
    <div key={k.kind} className="px-5 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-cx-text">{k.label}{k.required ? "" : " (optional)"}{k.needs_original ? " · original to be seen" : ""}</p>
          {d ? (
            <>
              <p className={`text-[13px] ${TONE[d.status]}`}>{DOC_STATE[d.status]}{d.status === "returned" && d.note ? `: ${d.note}` : ""}{d.checked_by ? ` · by ${d.checked_by}` : ""}{d.checked_at ? ` ${when(d.checked_at)}` : ""}</p>
              <FileLine d={d} />
              {(d.original_seen || d.valid_until) && <p className="text-[12.5px] text-cx-muted">{d.original_seen ? "Original seen" : ""}{d.original_seen && d.valid_until ? " · " : ""}{d.valid_until ? `Valid until ${fmtDate(d.valid_until)}` : ""}</p>}
            </>
          ) : <p className="text-[13px] text-cx-muted">Not uploaded</p>}
        </div>
        {canCheck && (!d || d.status !== "approved") && <DocUpload kind={k.kind} label={k.label} start={officeUploadStart.bind(null, application)} finish={officeUploadFinish.bind(null, application)} />}
      </div>
      {canCheck && d && (d.status === "pending" || d.status === "returned") && <CheckForm d={d} application={application} />}
      {canCheck && d && d.status === "approved" && (
        <details className="mt-1"><summary className="cursor-pointer text-[12.5px] text-cx-muted">Change the decision</summary><CheckForm d={d} application={application} /></details>
      )}
    </div>
  );
  return (
    <Section title="Documents" desc={docs.docs_ok ? "All needed documents approved" : "Documents not complete"} flush>
      <div className="divide-y divide-cx-line">
        {docs.checklist.map((c) => row(c, current(c.kind)))}
        {extra.map((d) => row({ kind: d.kind, label: d.label, required: false, needs_original: false }, d))}
        {canCheck && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <p className="text-[13px] text-cx-muted">Another document the applicant handed in</p>
            <DocUpload kind="other" label="another document" start={officeUploadStart.bind(null, application)} finish={officeUploadFinish.bind(null, application)} />
          </div>
        )}
        {!docs.checklist.length && !extra.length && <p className="px-5 py-5 text-[13.5px] text-cx-muted">No documents are asked for.</p>}
      </div>
      {history.length > 0 && (
        <details className="border-t border-cx-line px-5 py-3">
          <summary className="cursor-pointer text-[13px] text-cx-muted">Replaced files ({history.length})</summary>
          <ul className="mt-2 space-y-2">{history.map((d) => <li key={d.id}><p className="text-[13px] text-cx-text-2">{d.label}</p><FileLine d={d} /></li>)}</ul>
        </details>
      )}
    </Section>
  );
}

export function OfficeFees({ application, fees, canRecord, isHead }: { application: number; fees: FeesView | null; canRecord: boolean; isHead: boolean }) {
  if (!fees) return null;
  const settled = fees.fee_status === "paid" || fees.fee_status === "waived";
  return (
    <Section title="Fees" desc={fees.application_fee ? `Application fee ₹${fees.application_fee.toLocaleString("en-IN")} · ${feeText(fees.fee_status, fees.application_fee)}` : "No application fee"}>
      {fees.payments.length > 0 ? (
        <ul className="divide-y divide-cx-line text-[13.5px]">
          {fees.payments.map((p) => (
            <li key={p.id} className="py-2">
              <p className="text-cx-text">₹{p.amount.toLocaleString("en-IN")} · {p.how === "online" ? "Online" : p.how === "office" ? "At the office" : "Waived"}{p.mode === "test" ? " · TEST (no money moved)" : ""} · {PAY_STATUS[p.status] ?? p.status}</p>
              <p className="text-[12.5px] text-cx-muted">{when(p.created_at)}{p.receipt_no ? ` · Receipt ${p.receipt_no}` : ""}{p.reference ? ` · Reference ${p.reference}` : ""}{p.note ? ` · ${p.note}` : ""}</p>
            </li>
          ))}
        </ul>
      ) : <p className="text-[13.5px] text-cx-muted">No payments yet.</p>}
      {canRecord && !settled && !!fees.application_fee && (
        <div className="mt-4 space-y-4 border-t border-cx-line pt-4">
          <ActionForm action={recordFee} reset className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="application" value={application} /><input type="hidden" name="how" value="office" />
            <p className="text-[13.5px] font-medium text-cx-text sm:col-span-3">Record a fee paid at the office</p>
            <div><label htmlFor="fee-ref" className={labelCls}>Receipt or UPI reference<Req /></label><input id="fee-ref" name="reference" required maxLength={120} className={inputCls} /></div>
            <div><label htmlFor="fee-amt" className={labelCls}>Amount (₹)</label><input id="fee-amt" name="amount" type="number" min={0} step={1} defaultValue={fees.application_fee ?? ""} className={inputCls} /></div>
            <div><label htmlFor="fee-on" className={labelCls}>Paid on</label><input id="fee-on" name="paid_on" type="date" defaultValue={todayIST()} className={inputCls} /></div>
            <div className="sm:col-span-3"><Submit className={btnPrimary} pending="Saving">Record fee</Submit></div>
          </ActionForm>
          {isHead && (
            <ActionForm action={recordFee} reset className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <input type="hidden" name="application" value={application} /><input type="hidden" name="how" value="waived" />
              <div><label htmlFor="fee-why" className={labelCls}>Waive the fee: reason<Req /></label><input id="fee-why" name="note" required maxLength={300} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Waive the fee</Submit>
            </ActionForm>
          )}
        </div>
      )}
    </Section>
  );
}
