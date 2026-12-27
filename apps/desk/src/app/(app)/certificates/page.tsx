import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtDate, fmtWhen } from "@/lib/format";
import { storageReady } from "@/lib/r2";
import { PageHeader, Section, Table, td, Empty, Status, inputCls, labelCls, btnPrimary, btnGhost, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { AttachmentPicker } from "@/components/attachment-picker";
import { DetailsForm } from "@/components/import/details-form";
import { ReceivedButton } from "@/components/import/received-button";
import { RegisterImport } from "./register-import";
import { billFee, issueCertificate, presignCertificate, recordCertificate, rejectRequest, startRequest, withdrawCertificate } from "./actions";

export const metadata = { title: "Certificates" };

type Req = { id: number; ref: string | null; campus: string; student: string; admission_no: string; class: string | null; student_status: string; label: string;
  copies: number; purpose: string | null; filed_by: string; status: string; fee: number | null; fee_status: string | null; reply: string | null;
  created_at: string; decided_at: string | null; certificate: { id: number; number: string | null; issued_on: string; has_file: boolean } | null; has_tc: boolean };
type Queue = { can_work: boolean; campuses: number; open: number; rows: Req[] };
type Cert = { id: number; campus: string; student: string; admission_no: string; label: string; number: string | null; issued_on: string; source: string; status: string;
  cancel_reason: string | null; has_file: boolean; file_store: string; issued_by: string | null; token: string };
type Campus = { id: number; name: string; kinds: string[] };

const KIND: Record<string, string> = { transfer: "Transfer certificate (TC)", bonafide: "Bonafide certificate", character: "Character certificate", conduct: "Conduct certificate",
  fee: "Fee certificate", migration: "Migration certificate", provisional_degree: "Provisional degree certificate", medium_of_instruction: "Medium of instruction certificate" };
const STATUS: Record<string, [string, "ok" | "warn" | "bad" | "off"]> = {
  requested: ["New", "warn"], in_progress: ["Being prepared", "warn"], issued: ["Issued", "ok"], rejected: ["Not issued", "bad"], withdrawn: ["Withdrawn", "off"] };
const SOURCE: Record<string, string> = { issued: "Numbered here", uploaded: "Uploaded", imported: "From the old register" };
const tab = (on: boolean) => `rounded-md border px-2.5 py-1 text-[13px] ${on ? "border-cx-text bg-cx-raised font-medium" : "border-cx-line text-cx-text-2 hover:border-cx-line-strong"}`;

// Certificates (0946): students and parents ask in CampusTwin (never here); the office prepares and issues them here, with a
// fee as a bill on the student when there is one; the issued certificate and the reply go back to CampusTwin, and the request
// closes by itself. The register holds every certificate of the campuses this help desk serves, old ones included.
export default async function Certificates({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const ctx = await requireSetUp();
  const sp = await searchParams;
  const at = sp.tab === "done" || sp.tab === "register" ? sp.tab : "open";
  const db = loose(ctx.db);
  const [{ data: qd }, { data: cd }, reg] = await Promise.all([
    db.rpc("cert_queue", { p_org: ctx.org.id, p_status: at === "done" ? "done" : "open" }),
    db.rpc("cert_campuses", { p_org: ctx.org.id }),
    at === "register" ? db.rpc("cert_register", { p_org: ctx.org.id, p_q: sp.q ?? null, p_limit: 300 }) : Promise.resolve({ data: [] }),
  ]);
  const q = (qd ?? { can_work: false, campuses: 0, open: 0, rows: [] }) as Queue;
  const campuses = (cd ?? []) as Campus[];
  const certs = (reg.data ?? []) as Cert[];
  // columns of an earlier software's register (1158)
  const [{ data: dd }, { data: fd }, { data: md }] = at === "register" ? await Promise.all([
    certs.length ? db.from("cert_detail").select("id, certificate_id, heading, value").eq("org_id", ctx.org.id).in("certificate_id", certs.map((c) => c.id)).order("id").limit(3000) : Promise.resolve({ data: [] }),
    db.from("kept_file").select("id, file_name, created_at").eq("org_id", ctx.org.id).eq("kind", "certificates").order("id", { ascending: false }).limit(10),
    db.from("import_map").select("heading, target").eq("org_id", ctx.org.id).eq("kind", "certificates"),
  ]) : [{ data: [] }, { data: [] }, { data: [] }];
  const details = new Map<number, { id: number; heading: string; value: string }[]>();
  for (const d of (dd ?? []) as { id: number; certificate_id: number; heading: string; value: string }[]) details.set(d.certificate_id, [...(details.get(d.certificate_id) ?? []), d]);
  const files = (fd ?? []) as { id: number; file_name: string | null; created_at: string }[];
  const remembered = Object.fromEntries(((md ?? []) as { heading: string; target: string }[]).map((m) => [m.heading, m.target]));
  const work = q.can_work && ctx.canWork;
  const upload = storageReady();
  const kinds = [...new Set(campuses.flatMap((c) => c.kinds))];
  return (
    <div>
      <PageHeader title="Certificates" />
      {q.campuses === 0 && <p className="mb-4 text-[13.5px] text-cx-muted">This help desk is not linked to a campus yet. The main admin does this in Settings, Campus links. Then students can ask for certificates.</p>}
      <div className="mb-4 flex flex-wrap gap-1.5">
        <Link href="/certificates" className={tab(at === "open")}>Requests{q.open ? ` (${q.open})` : ""}</Link>
        <Link href="/certificates?tab=done" className={tab(at === "done")}>Done</Link>
        <Link href="/certificates?tab=register" className={tab(at === "register")}>Register</Link>
      </div>

      {at !== "register" ? (
        q.rows.length === 0 ? <Section><Empty>{at === "open" ? "No certificates to issue." : "Nothing done yet."}</Empty></Section> : (
          <div className="space-y-3">
            {q.rows.map((r) => (
              <Section key={r.id} title={`${r.label}${r.copies > 1 ? `, ${r.copies} copies` : ""}`}
                desc={`${r.student} (${r.admission_no})${r.class ? `, ${r.class}` : ""}${q.campuses > 1 ? `, ${r.campus}` : ""}. Asked by the ${r.filed_by} ${fmtWhen(r.created_at)}${r.ref ? `, ${r.ref}` : ""}.`}
                right={<Status tone={STATUS[r.status]?.[1] ?? "off"}>{STATUS[r.status]?.[0] ?? r.status}</Status>}>
                <div className="space-y-3 text-[13.5px] text-cx-text-2">
                  {r.purpose && <p>For: {r.purpose}</p>}
                  {r.student_status !== "active" && <p>Student status: {r.student_status.replace(/_/g, " ")}.</p>}
                  {r.fee != null && <p>Fee ₹{Number(r.fee).toLocaleString("en-IN")}: {r.fee_status === "paid" ? "paid" : "not paid yet"}.</p>}
                  {r.certificate && <p>Issued {r.certificate.number ? `No. ${r.certificate.number}, ` : ""}{fmtDate(r.certificate.issued_on)}{r.certificate.has_file && <> <a className={linkCls} href={`/api/certificates/${r.certificate.id}`}>Open file</a></>}</p>}
                  {r.reply && <p>Reply: {r.reply}</p>}
                  {work && (r.status === "requested" || r.status === "in_progress") && (
                    <div className="grid gap-4 lg:grid-cols-2">
                      <ActionForm action={issueCertificate} className="space-y-3 rounded-md border border-cx-line p-3">
                        <input type="hidden" name="id" value={r.id} />
                        <p className="text-[13px] font-medium text-cx-text">Issue</p>
                        {r.has_tc && <p className="text-[12.5px] text-cx-muted">This student already has a TC from here: type the duplicate&apos;s number and date.</p>}
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div><label htmlFor={`n-${r.id}`} className={labelCls}>Number (leave empty for the next one)</label><input id={`n-${r.id}`} name="number" maxLength={40} className={inputCls} /></div>
                          <div><label htmlFor={`d-${r.id}`} className={labelCls}>Date of issue (if you typed a number)</label><input id={`d-${r.id}`} name="issued_on" type="date" className={inputCls} /></div>
                        </div>
                        {upload ? <div><p className={labelCls}>The certificate (PDF, JPG or PNG)</p><AttachmentPicker presign={presignCertificate} max={1} /></div>
                          : <p className="text-[12.5px] text-cx-muted">Files cannot be uploaded yet. The student collects it from the office.</p>}
                        <div><label htmlFor={`m-${r.id}`} className={labelCls}>Message to the student (optional)</label><input id={`m-${r.id}`} name="note" maxLength={300} placeholder="Collect the signed copy from the office" className={inputCls} /></div>
                        <Submit className={btnPrimary} pending="Issuing">Issue</Submit>
                      </ActionForm>
                      <div className="space-y-3">
                        {r.status === "requested" && (
                          <ActionForm action={startRequest}><input type="hidden" name="id" value={r.id} /><Submit className={btnGhost} pending="Saving">Mark as being prepared</Submit></ActionForm>
                        )}
                        {r.fee == null && (
                          <ActionForm action={billFee} className="flex flex-wrap items-end gap-2 rounded-md border border-cx-line p-3">
                            <input type="hidden" name="id" value={r.id} />
                            <div className="w-36"><label htmlFor={`f-${r.id}`} className={labelCls}>Fee (₹)</label><input id={`f-${r.id}`} name="amount" inputMode="decimal" required className={inputCls} /></div>
                            <Submit className={btnGhost} pending="Billing">Add the fee</Submit>
                          </ActionForm>
                        )}
                        <ActionForm action={rejectRequest} className="flex flex-wrap items-end gap-2 rounded-md border border-cx-line p-3">
                          <input type="hidden" name="id" value={r.id} />
                          <div className="min-w-56 flex-1"><label htmlFor={`r-${r.id}`} className={labelCls}>Why it cannot be issued</label><input id={`r-${r.id}`} name="reason" required maxLength={300} className={inputCls} /></div>
                          <Submit className={btnGhost} pending="Saving">Close without issuing</Submit>
                        </ActionForm>
                      </div>
                    </div>
                  )}
                </div>
              </Section>
            ))}
          </div>
        )
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0 space-y-3">
            <form className="flex gap-2" action="/certificates">
              <input type="hidden" name="tab" value="register" />
              <input name="q" defaultValue={sp.q ?? ""} placeholder="Student, admission number or certificate number" aria-label="Search" className={inputCls} />
              <button type="submit" className={btnGhost}>Search</button>
            </form>
            <Section flush>
              {certs.length ? (
                <Table head={[{ label: "Certificate" }, { label: "Student" }, { label: "Issued" }, { label: "" }]}>
                  {certs.map((c) => (
                    <tr key={c.id}>
                      <td className={td}><span className="font-medium text-cx-text">{c.label}</span><span className="block text-[12.5px] text-cx-muted">{c.number ?? "No number"}, {SOURCE[c.source] ?? c.source}</span>
                        {c.status === "cancelled" && <span className="block"><Status tone="bad">Withdrawn{c.cancel_reason ? `: ${c.cancel_reason}` : ""}</Status></span>}
                        {details.has(c.id) && <details className="mt-1"><summary className="cursor-pointer text-[12.5px] text-cx-muted">Other details</summary><div className="mt-2"><DetailsForm kind="certificate" record={c.id} rows={details.get(c.id)!} canEdit={work} /></div></details>}</td>
                      <td className={td}>{c.student}<span className="block text-[12.5px] text-cx-muted">{c.admission_no}{campuses.length > 1 ? `, ${c.campus}` : ""}</span></td>
                      <td className={td}>{fmtDate(c.issued_on)}{c.issued_by && <span className="block text-[12.5px] text-cx-muted">{c.issued_by}</span>}</td>
                      <td className={`${td} text-right`}>
                        {c.has_file && c.file_store === "desk" && <a className={linkCls} href={`/api/certificates/${c.id}`}>Open file</a>}
                        {work && c.status === "issued" && (
                          <details className="mt-1 text-left"><summary className="cursor-pointer text-[12.5px] text-cx-muted">Withdraw</summary>
                            <ActionForm action={withdrawCertificate} className="mt-2 space-y-2">
                              <input type="hidden" name="id" value={c.id} />
                              <label htmlFor={`w-${c.id}`} className={labelCls}>Why</label><input id={`w-${c.id}`} name="reason" required maxLength={300} className={inputCls} />
                              <Submit className={btnGhost} pending="Saving">Withdraw</Submit>
                            </ActionForm>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty>{sp.q ? "Nothing matches." : "No certificates yet."}</Empty>}
            </Section>
          </div>
          {work && campuses.length > 0 && (
            <div className="space-y-4">
              <Section title="Add an older certificate" desc="For one issued earlier or outside Desk.">
                <ActionForm action={recordCertificate} className="space-y-3">
                  {campuses.length > 1 ? (
                    <div><label htmlFor="rc-campus" className={labelCls}>Campus</label>
                      <select id="rc-campus" name="campus" required defaultValue="" className={inputCls}><option value="" disabled>Choose</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                  ) : <input type="hidden" name="campus" value={campuses[0].id} />}
                  <div><label htmlFor="rc-adm" className={labelCls}>Admission number</label><input id="rc-adm" name="admission_no" required maxLength={40} className={inputCls} /></div>
                  <div><label htmlFor="rc-kind" className={labelCls}>Certificate</label>
                    <select id="rc-kind" name="kind" required defaultValue="" className={inputCls}><option value="" disabled>Choose</option>{kinds.map((k) => <option key={k} value={k}>{KIND[k] ?? k}</option>)}</select></div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div><label htmlFor="rc-no" className={labelCls}>Number</label><input id="rc-no" name="number" maxLength={40} className={inputCls} /></div>
                    <div><label htmlFor="rc-on" className={labelCls}>Date of issue</label><input id="rc-on" name="issued_on" type="date" required className={inputCls} /></div>
                  </div>
                  {upload && <AttachmentPicker presign={presignCertificate} max={1} />}
                  <Submit className={btnPrimary} pending="Saving">Add</Submit>
                </ActionForm>
              </Section>
              <Section title="Add the old register" desc="A file from any software, or one on each line: admission number, kind, number, date. Kinds: transfer, bonafide, character, conduct, fee, migration, provisional degree, medium of instruction.">
                <RegisterImport campuses={campuses} remembered={remembered} />
                {files.length > 0 && (
                  <ul className="mt-4 space-y-3 text-[12.5px] text-cx-text-2">
                    {files.map((f) => (
                      <li key={f.id}>{f.file_name ?? "Pasted rows"}, {fmtWhen(f.created_at)}
                        <div className="mt-1 flex flex-wrap gap-2"><ReceivedButton file={f.id} /><ReceivedButton file={f.id} notes /></div></li>
                    ))}
                  </ul>
                )}
              </Section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
