import { DOC_STATE, PAY_STATUS, feeText, type DocRow, type DocsView, type FeesView } from "@/lib/docs";
import { fmtDate, todayIST } from "@/lib/format";
import { when } from "@/lib/leads";
import { Section, Chip, inputCls, labelCls, btnPrimary, linkCls, type Tone } from "@/components/ui";
import { Panel } from "@/components/panel";
import { ActionForm, Submit } from "@/components/action-form";
import { DocUpload } from "@/components/doc-upload";
import { checkDocument, officeUploadFinish, officeUploadStart, recordFee } from "./doc-actions";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const TONE: Record<string, Tone> = { approved: "ok", returned: "bad", pending: "warn", replaced: "off" };
const DOC_SHORT: Record<string, string> = { pending: "To check", approved: "Approved", returned: "Sent back", replaced: "Replaced" };

function FileLine({ d }: { d: DocRow }) {
  return (
    <p className="break-words text-[12.5px] text-cx-muted">
      <a href={`/files/doc/${d.id}`} target="_blank" rel="noopener" className={linkCls}>{d.file_name ?? "Open file"}</a>, {kb(d.size)}, {d.added_by_kind === "office" ? "added by the office" : "from the applicant"} {when(d.created_at)}
    </p>
  );
}

function CheckForm({ d, application }: { d: DocRow; application: number }) {
  return (
    <ActionForm action={checkDocument} className="space-y-4">
      <input type="hidden" name="doc" value={d.id} /><input type="hidden" name="application" value={application} />
      <FileLine d={d} />
      <div><label htmlFor={`st${d.id}`} className={labelCls}>Decision<Req /></label>
        <select id={`st${d.id}`} name="status" required defaultValue="approved" className={inputCls}><option value="approved">Approve</option><option value="returned">Send back to the applicant</option></select></div>
      <div><label htmlFor={`vu${d.id}`} className={labelCls}>Valid until</label><input id={`vu${d.id}`} name="valid_until" type="date" defaultValue={d.valid_until ?? ""} className={inputCls} /></div>
      <div><label htmlFor={`nt${d.id}`} className={labelCls}>Note to the applicant</label>
        <input id={`nt${d.id}`} name="note" maxLength={500} defaultValue={d.status === "returned" ? d.note ?? "" : ""} data-req-if="status=returned" className={inputCls} /></div>
      <label className="flex items-center gap-2 text-[13px] text-cx-text"><input type="checkbox" name="original_seen" defaultChecked={d.original_seen} className="h-4 w-4 accent-[#1f74dd]" /> Original seen</label>
      <Submit className={btnPrimary} pending="Saving">Save</Submit>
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
    <div key={k.kind} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5">
      <div className="min-w-0 flex-1 basis-[220px]">
        <p className="text-[13.5px] font-medium text-cx-text">{k.label}{!k.required && <span className="font-normal text-cx-muted"> (optional)</span>}</p>
        {d ? <FileLine d={d} /> : <p className="text-[12.5px] text-cx-muted">Not uploaded</p>}
        {d && d.status === "returned" && d.note && <p className="text-[12.5px] text-cx-bad">{d.note}</p>}
        {d?.checked_by && <p className="text-[12.5px] text-cx-muted">Checked by {d.checked_by} {d.checked_at ? when(d.checked_at) : ""}</p>}
        {d?.valid_until && <p className="text-[12.5px] text-cx-muted">Valid until {fmtDate(d.valid_until)}</p>}
        {d?.original_seen ? <p className="text-[12.5px] text-cx-ok">Original seen</p> : k.needs_original && <p className="text-[12.5px] text-cx-warn">See the original</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        {d ? <Chip tone={TONE[d.status] ?? "off"}>{DOC_SHORT[d.status] ?? DOC_STATE[d.status]}</Chip> : <Chip tone="off">Missing</Chip>}
        {canCheck && d && <Panel button={d.status === "approved" ? "Change" : "Check"} title={k.label} label={`${d.status === "approved" ? "Change the decision on" : "Check"} ${k.label}`}><CheckForm d={d} application={application} /></Panel>}
        {canCheck && (!d || d.status !== "approved") && <DocUpload kind={k.kind} label={k.label} start={officeUploadStart.bind(null, application)} finish={officeUploadFinish.bind(null, application)} />}
      </div>
    </div>
  );
  return (
    <Section title="Documents" right={<Chip tone={docs.docs_ok ? "ok" : "warn"}>{docs.docs_ok ? "Complete" : "Not complete"}</Chip>} flush>
      <div className="divide-y divide-cx-line">
        {docs.checklist.map((c) => row(c, current(c.kind)))}
        {extra.map((d) => row({ kind: d.kind, label: d.label, required: false, needs_original: false }, d))}
        {canCheck && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <p className="text-[13.5px] text-cx-text-2">Another document</p>
            <DocUpload kind="other" label="another document" start={officeUploadStart.bind(null, application)} finish={officeUploadFinish.bind(null, application)} />
          </div>
        )}
        {!docs.checklist.length && !extra.length && !canCheck && <p className="px-5 py-5 text-[13.5px] text-cx-muted">No documents asked for</p>}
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
  const open = canRecord && !settled && !!fees.application_fee;
  return (
    <Section title="Fees" right={open ? (
      <>
        {isHead && (
          <Panel button="Waive" title="Waive the fee">
            <ActionForm action={recordFee} reset className="space-y-4">
              <input type="hidden" name="application" value={application} /><input type="hidden" name="how" value="waived" />
              <div><label htmlFor="fee-why" className={labelCls}>Reason<Req /></label><input id="fee-why" name="note" required maxLength={300} className={inputCls} /></div>
              <Submit className={btnPrimary} pending="Saving">Waive the fee</Submit>
            </ActionForm>
          </Panel>
        )}
        <Panel button="Record payment" title="Fee paid at the office">
          <ActionForm action={recordFee} reset className="space-y-4">
            <input type="hidden" name="application" value={application} /><input type="hidden" name="how" value="office" />
            <div><label htmlFor="fee-ref" className={labelCls}>Receipt or UPI reference<Req /></label><input id="fee-ref" name="reference" required maxLength={120} className={inputCls} /></div>
            <div><label htmlFor="fee-amt" className={labelCls}>Amount (₹)</label><input id="fee-amt" name="amount" type="number" min={0} step={1} defaultValue={fees.application_fee ?? ""} className={inputCls} /></div>
            <div><label htmlFor="fee-on" className={labelCls}>Paid on</label><input id="fee-on" name="paid_on" type="date" defaultValue={todayIST()} className={inputCls} /></div>
            <Submit className={btnPrimary} pending="Saving">Record fee</Submit>
          </ActionForm>
        </Panel>
      </>
    ) : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13.5px] text-cx-text-2">Application fee <span className="ml-1 text-[18px] font-semibold text-cx-text">{fees.application_fee ? `₹${fees.application_fee.toLocaleString("en-IN")}` : "None"}</span></p>
        {!!fees.application_fee && <Chip tone={settled ? (fees.fee_status === "paid" ? "ok" : "off") : "bad"}>{feeText(fees.fee_status, fees.application_fee)}</Chip>}
      </div>
      {fees.payments.length > 0 && (
        <ul className="mt-3 divide-y divide-cx-line border-t border-cx-line text-[13.5px]">
          {fees.payments.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="font-medium text-cx-text">₹{p.amount.toLocaleString("en-IN")} <span className="font-normal text-cx-text-2">{p.how === "online" ? "online" : p.how === "office" ? "at the office" : "waived"}{p.mode === "test" ? " (test, no money moved)" : ""}</span></p>
                <p className="break-words text-[12.5px] text-cx-muted">{[when(p.created_at), p.receipt_no ? `Receipt ${p.receipt_no}` : "", p.reference ? `Reference ${p.reference}` : "", p.note ?? ""].filter(Boolean).join(", ")}</p>
              </div>
              <Chip tone={p.status === "paid" ? "ok" : p.status === "failed" ? "bad" : "off"}>{PAY_STATUS[p.status] ?? p.status}</Chip>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
