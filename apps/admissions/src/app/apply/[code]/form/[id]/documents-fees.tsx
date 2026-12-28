import { portalRpc } from "@/lib/portal";
import { DOC_STATE, PAY_STATUS, type DocRow, type FeesView, type PortalDocs } from "@/lib/docs";
import { DocUpload } from "@/components/doc-upload";
import { btnQuiet, Chip, Section } from "@/components/ui";
import { portalUploadFinish, portalUploadStart, removeDocForm, startPayment } from "../../doc-actions";
import { bigBtn, Note } from "../../portal-frame";

const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function State({ d }: { d: DocRow | undefined }) {
  if (!d) return <Chip tone="off">Not uploaded</Chip>;
  if (d.status === "approved") return <Chip tone="ok">{DOC_STATE.approved}{d.valid_until ? ` till ${d.valid_until}` : ""}</Chip>;
  if (d.status === "returned") return <Chip tone="bad">Returned</Chip>;
  return <Chip tone="info">{DOC_STATE.pending}</Chip>;
}

type Props = { code: string; application: number; formId: number; pay?: string };

// The applicant's documents and application fee on one application (1044).
export async function DocumentsAndFees({ code, token, application, formId, status, pay }: Props & { token: string; status: string }) {
  const [{ data: docs }, { data: fees }] = await Promise.all([
    portalRpc<PortalDocs>("portal_docs", { p_code: code, p_token: token, p_app: application }),
    status === "draft" ? Promise.resolve({ data: null as FeesView | null }) : portalRpc<FeesView>("portal_fees", { p_code: code, p_token: token, p_app: application }),
  ]);
  return <DocumentsAndFeesView code={code} application={application} formId={formId} pay={pay} docs={docs} fees={fees} />;
}

export function DocumentsAndFeesView({ code, application, formId, pay, docs, fees }: Props & { docs: PortalDocs | null; fees: FeesView | null }) {
  return (
    <div className="mt-4 space-y-4">
      {pay && <Note>{pay}</Note>}
      {docs && (
        <Section title="Documents">
          {docs.checklist.length ? (
            <>
              <p className="mb-1 text-[13px] text-cx-muted">PDF or photo, up to 10 MB</p>
              <ul className="divide-y divide-cx-line">
                {docs.checklist.map((c) => {
                  const d = docs.docs.find((x) => x.kind === c.kind && x.status !== "replaced");
                  return (
                    <li key={c.kind} className="flex items-start justify-between gap-3 py-3.5 last:pb-0">
                      <div className="min-w-0 space-y-1.5">
                        <p className="text-[14.5px] font-medium">{c.label}{c.required && <span className="text-cx-bad"> *</span>}</p>
                        <State d={d} />
                        {d?.status === "returned" && <p className="text-[13.5px] text-cx-bad">{d.note ?? "Please upload it again"}</p>}
                        {c.needs_original && <p className="text-[13px] text-cx-muted">Bring the original to the office</p>}
                        {d && <p className="break-all text-[13px] text-cx-muted"><a href={`/apply/${code}/doc/${d.id}`} target="_blank" rel="noopener" className="font-medium text-cx-link hover:underline">{d.file_name ?? "View file"}</a> {kb(d.size)}</p>}
                      </div>
                      {docs.can_upload && (!d || d.status !== "approved") && (
                        <div className="flex max-w-[45%] shrink-0 flex-col items-end gap-2 text-right">
                          <DocUpload kind={c.kind} label={c.label} start={portalUploadStart.bind(null, code, application)} finish={portalUploadFinish.bind(null, code, application)} />
                          {d && d.added_by_kind === "applicant" && (
                            <form action={removeDocForm}>
                              <input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="doc" value={d.id} /><input type="hidden" name="form" value={formId} />
                              <button className={btnQuiet}>Remove file</button>
                            </form>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : <p className="text-[14px] text-cx-muted">No documents are asked for.</p>}
        </Section>
      )}
      {fees && (
        <Section title="Application fee" right={fees.fee_status === "paid" ? <Chip tone="ok">Paid</Chip> : fees.fee_status === "waived" ? <Chip tone="ok">Waived</Chip> : fees.application_fee && fees.fee_status === "unpaid" ? <Chip tone="warn">Not paid</Chip> : undefined}>
          {!fees.application_fee || fees.fee_status === "none" ? <p className="text-[14px] text-cx-text-2">No application fee.</p> : (
            <>
              <p className="text-center text-[30px] font-semibold tracking-[-0.02em] tabular-nums">₹{fees.application_fee.toLocaleString("en-IN")}</p>
              {fees.fee_status === "unpaid" && (fees.online ? (
                <form action={startPayment} className="mt-3">
                  <input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} />
                  <button className={bigBtn}>Pay online</button>
                </form>
              ) : <p className="mt-2 text-center text-[14px] text-cx-text-2">{fees.offline_note || "Pay at the admissions office."}</p>)}
              {fees.fee_status === "unpaid" && fees.online && fees.offline_note && <p className="mt-2 text-center text-[13px] text-cx-muted">Or at the office: {fees.offline_note}</p>}
            </>
          )}
          {fees.payments.length > 0 && (
            <ul className="mt-4 divide-y divide-cx-line border-t border-cx-line text-[13.5px]">
              {fees.payments.map((p) => (
                <li key={p.id} className="flex items-start justify-between gap-3 py-3 last:pb-0">
                  <span><span className="block font-medium">₹{p.amount.toLocaleString("en-IN")}</span><span className="block text-[13px] text-cx-muted">{p.how === "online" ? "Online" : p.how === "office" ? "At the office" : "Waived"}{p.mode === "test" ? " (test, no money moved)" : ""}</span></span>
                  <span className="text-right"><span className="block">{PAY_STATUS[p.status] ?? p.status}</span>{p.receipt_no && <span className="block text-[13px] text-cx-muted">Receipt {p.receipt_no}</span>}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}
