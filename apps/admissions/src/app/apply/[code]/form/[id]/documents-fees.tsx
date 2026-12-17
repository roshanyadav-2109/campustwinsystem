import { portalRpc } from "@/lib/portal";
import { DOC_STATE, PAY_STATUS, type DocRow, type FeesView, type PortalDocs } from "@/lib/docs";
import { DocUpload } from "@/components/doc-upload";
import { btnPrimary, btnQuiet } from "@/components/ui";
import { portalUploadFinish, portalUploadStart, removeDocForm, startPayment } from "../../doc-actions";

const card = "rounded-[10px] border border-cx-line bg-cx-card";
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function stateText(d: DocRow | undefined) {
  if (!d) return { text: "Not uploaded", tone: "text-cx-muted" };
  if (d.status === "approved") return { text: DOC_STATE.approved + (d.valid_until ? ` (valid until ${d.valid_until})` : ""), tone: "text-cx-ok" };
  if (d.status === "returned") return { text: `Returned: ${d.note ?? "please upload it again"}`, tone: "text-cx-bad" };
  return { text: DOC_STATE.pending, tone: "text-cx-text-2" };
}

// The applicant's documents and application fee on one application (1044).
export async function DocumentsAndFees({ code, token, application, formId, status, pay }: { code: string; token: string; application: number; formId: number; status: string; pay?: string }) {
  const [{ data: docs }, { data: fees }] = await Promise.all([
    portalRpc<PortalDocs>("portal_docs", { p_code: code, p_token: token, p_app: application }),
    status === "draft" ? Promise.resolve({ data: null as FeesView | null }) : portalRpc<FeesView>("portal_fees", { p_code: code, p_token: token, p_app: application }),
  ]);
  return (
    <div className="mt-8 space-y-6">
      {pay && <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text">{pay}</p>}
      {docs && (
        <section>
          <h2 className="text-[16px] font-semibold text-cx-text">Documents</h2>
          <p className="mt-1 text-[13px] text-cx-muted">PDF, JPG, PNG or WebP, up to 10 MB each. Files you upload are seen only by the admissions office.</p>
          <div className={`${card} mt-3 divide-y divide-cx-line`}>
            {docs.checklist.length ? docs.checklist.map((c) => {
              const d = docs.docs.find((x) => x.kind === c.kind && x.status !== "replaced");
              const st = stateText(d);
              return (
                <div key={c.kind} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-cx-text">{c.label}{c.required ? "" : " (optional)"}</p>
                    <p className={`text-[13px] ${st.tone}`}>{st.text}</p>
                    {c.needs_original && <p className="text-[12.5px] text-cx-muted">Bring the original to the office to be seen.</p>}
                    {d && <p className="mt-0.5 text-[12.5px] text-cx-muted"><a href={`/apply/${code}/doc/${d.id}`} target="_blank" rel="noopener" className="font-medium text-cx-link hover:underline">{d.file_name ?? "View file"}</a> · {kb(d.size)}</p>}
                  </div>
                  {docs.can_upload && (!d || d.status !== "approved") && (
                    <div className="flex flex-col items-end gap-2">
                      <DocUpload kind={c.kind} label={c.label} start={portalUploadStart.bind(null, code, application)} finish={portalUploadFinish.bind(null, code, application)} />
                      {d && d.status !== "approved" && d.added_by_kind === "applicant" && (
                        <form action={removeDocForm}>
                          <input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="doc" value={d.id} /><input type="hidden" name="form" value={formId} />
                          <button className={btnQuiet}>Remove file</button>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              );
            }) : <p className="px-5 py-5 text-[13.5px] text-cx-muted">No documents are asked for.</p>}
          </div>
        </section>
      )}
      {fees && (
        <section>
          <h2 className="text-[16px] font-semibold text-cx-text">Application fee</h2>
          <div className={`${card} mt-3 p-5`}>
            {!fees.application_fee || fees.fee_status === "none" ? <p className="text-[14px] text-cx-text-2">There is no application fee.</p> : (
              <>
                <p className="text-[14px] text-cx-text">Fee: ₹{fees.application_fee.toLocaleString("en-IN")} · {fees.fee_status === "paid" ? "Paid" : fees.fee_status === "waived" ? "Waived" : "Not paid yet"}</p>
                {fees.fee_status === "unpaid" && (fees.online ? (
                  <form action={startPayment} className="mt-3">
                    <input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} />
                    <button className={btnPrimary}>Pay ₹{fees.application_fee.toLocaleString("en-IN")} online</button>
                  </form>
                ) : <p className="mt-2 text-[13.5px] text-cx-text-2">{fees.offline_note || "Pay at the admissions office."}</p>)}
                {fees.fee_status === "unpaid" && fees.online && fees.offline_note && <p className="mt-2 text-[13px] text-cx-muted">Or at the office: {fees.offline_note}</p>}
              </>
            )}
            {fees.payments.length > 0 && (
              <ul className="mt-4 divide-y divide-cx-line border-t border-cx-line text-[13.5px]">
                {fees.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-cx-text">₹{p.amount.toLocaleString("en-IN")} · {p.how === "online" ? "Online" : p.how === "office" ? "At the office" : "Waived"}{p.mode === "test" ? " · TEST (no money moved)" : ""}</span>
                    <span className="text-cx-text-2">{PAY_STATUS[p.status] ?? p.status}{p.receipt_no ? ` · Receipt ${p.receipt_no}` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
