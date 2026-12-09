import Link from "next/link";
import { getCtx } from "@/lib/context";
import { todayIST, fmtDate } from "@/lib/format";
import {
  RELATIONS, NOMINEE_FOR, QUAL_LEVELS, SERVICE_KINDS, SERVICE_LABEL, DOC_KINDS, LETTER_KINDS, extraFields, humanField, label,
} from "@/lib/people";
import { storageReady } from "@/lib/r2";
import { Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Reveal } from "@/components/people/reveal";
import { DocUpload } from "@/components/people/doc-upload";
import {
  saveStatutory, requestStatutoryChange, decideStatutoryChange, addFamily, addQualification, addPastJob, removeRow,
  addServiceEvent, removeDocument, verifyDocument, issueLetter, seedTemplates,
} from "../people-actions";
import type { TabProps } from "./record-types";
import { loose } from "@/lib/loose";
import { setServiceContinuity, setSuspensionBackPay } from "../conditions-actions";

const Field = ({ id, label: l, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) => (
  <div>
    <label htmlFor={id} className={labelCls}>{l}</label>
    {children}
    {hint && <p className="mt-1 text-[12px] text-cx-faint">{hint}</p>}
  </div>
);

const Dl = ({ items }: { items: [string, React.ReactNode][] }) => (
  <dl className="grid gap-x-6 gap-y-3 text-[14px] sm:grid-cols-2 lg:grid-cols-3">
    {items.map(([k, v]) => (
      <div key={k}><dt className="text-[12.5px] text-cx-muted">{k}</dt><dd className="text-cx-text">{v || <span className="text-cx-faint">Not given</span>}</dd></div>
    ))}
  </dl>
);

function RemoveButton({ table, id }: { table: string; id: number }) {
  return (
    <ActionForm action={removeRow} className="inline">
      <input type="hidden" name="table" value={table} />
      <input type="hidden" name="id" value={id} />
      <button className={btnQuiet}>Remove</button>
    </ActionForm>
  );
}

// ------------------------------------------------------------ statutory
export async function StatutoryTab({ e, canEdit, isSelf, orgId }: TabProps) {
  const { db, roles } = await getCtx();
  const taxForm = isSelf || roles.some((r) => ["payroll", "hr_head", "accounts"].includes(r));
  // Opening this page is itself recorded.
  await db.rpc("note_private_view", { p_org: orgId, p_employee: e.id, p_what: "statutory" });
  const [priv, reqs, reveal] = await Promise.all([
    db.from("employee_private").select("*").eq("employee_id", e.id).maybeSingle(),
    db.from("private_change_request").select("*").eq("employee_id", e.id).order("id", { ascending: false }).limit(5),
    db.rpc("can_reveal", { p_org: orgId, p_employee: e.id }),
  ]);
  const p = priv.data;
  const pending = reqs.data?.find((r) => r.status === "pending");

  return (
    <div className="space-y-4">
      <Section title="Statutory and bank details" desc="PAN and bank details are stored encrypted and shown masked. Aadhaar is never kept in full.">
        {taxForm && (
          <p className="mb-3 text-[13px] text-cx-text-2">
            Yearly tax certificate (Form 130): <a href={`/print/form130/${encodeURIComponent(e.code)}`} className={linkCls}>open for {e.code}</a>
            {" "}or <a href={`/print/form130a/${encodeURIComponent(e.code)}`} className={linkCls}>with challan details (Part A)</a>. Opening it is logged.
          </p>
        )}
        <Dl items={[
          ["UAN", p?.uan], ["ESI number", p?.esi_ip],
          ["Aadhaar", p?.aadhaar_last4 ? `XXXX XXXX ${p.aadhaar_last4}${p.aadhaar_verified ? " (verified)" : ""}` : ""],
          ["PAN", p?.pan_masked], ["Bank account", p?.bank_account_masked], ["IFSC", p?.ifsc_masked],
          ["Bank", p?.bank_name], ["Account holder", p?.account_holder],
          ["Deductions that apply", [e.pf_applicable && "PF", e.esi_applicable && "ESI", e.pt_applicable && "Professional tax", e.gratuity_applicable && "Gratuity"].filter(Boolean).join(", ")],
        ]} />
        {reveal.data === true && (p?.pan_masked || p?.bank_account_masked) && <div className="mt-4 border-t border-cx-line pt-4"><Reveal employeeId={e.id} /></div>}
      </Section>

      {pending && (
        <Section title="Change waiting for HR">
          <Dl items={[["New PAN", pending.pan_masked], ["New account", pending.bank_account_masked], ["New IFSC", pending.ifsc_masked], ["Bank", pending.bank_name], ["Account holder", pending.account_holder]]} />
          {canEdit && !isSelf ? (
            <ActionForm action={decideStatutoryChange} className="mt-4 flex flex-wrap items-end gap-2">
              <input type="hidden" name="id" value={pending.id} />
              <div className="min-w-[220px] flex-1"><label htmlFor="dc-note" className="sr-only">Note</label><input id="dc-note" name="note" maxLength={300} placeholder="Note (for example, cheque seen)" className={inputCls} /></div>
              <button name="decision" value="approve" className={btnPrimary}>Approve</button>
              <button name="decision" value="reject" className={btnGhost}>Decline</button>
            </ActionForm>
          ) : <p className="mt-3 text-[13px] text-cx-muted">HR will look at it. Until then the old details stay in use.</p>}
        </Section>
      )}

      {canEdit && (
        <Section title="Edit details">
          <ActionForm action={saveStatutory} className="space-y-4">
            <input type="hidden" name="employee_id" value={e.id} />
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="s-uan" label="UAN" hint="12 digits"><input id="s-uan" name="uan" inputMode="numeric" maxLength={12} defaultValue={p?.uan ?? ""} className={inputCls} /></Field>
              <Field id="s-esi" label="ESI number" hint="10 or 17 digits"><input id="s-esi" name="esi_ip" inputMode="numeric" maxLength={17} defaultValue={p?.esi_ip ?? ""} className={inputCls} /></Field>
              <Field id="s-aad" label="Aadhaar, last 4 digits" hint="Only the last 4. The full number is never kept."><input id="s-aad" name="aadhaar_last4" inputMode="numeric" maxLength={4} defaultValue={p?.aadhaar_last4 ?? ""} className={inputCls} /></Field>
            </div>
            <label className="flex items-center gap-2 text-[13.5px] text-cx-text">
              <input type="checkbox" name="aadhaar_verified" defaultChecked={p?.aadhaar_verified ?? false} className="h-4 w-4 rounded border-cx-line-strong" /> Aadhaar checked against the original
            </label>
            <div className="grid gap-4 border-t border-cx-line pt-4 sm:grid-cols-3">
              <Field id="s-pan" label="PAN" hint="Leave blank to keep what is stored."><input id="s-pan" name="pan" autoComplete="off" maxLength={10} placeholder={p?.pan_masked ?? ""} className={`${inputCls} uppercase`} /></Field>
              <Field id="s-acc" label="Bank account number" hint="Leave blank to keep."><input id="s-acc" name="bank_account" autoComplete="off" inputMode="numeric" maxLength={20} placeholder={p?.bank_account_masked ?? ""} className={inputCls} /></Field>
              <Field id="s-ifsc" label="IFSC" hint="Leave blank to keep."><input id="s-ifsc" name="ifsc" autoComplete="off" maxLength={11} placeholder={p?.ifsc_masked ?? ""} className={`${inputCls} uppercase`} /></Field>
              <Field id="s-bank" label="Bank name"><input id="s-bank" name="bank_name" maxLength={100} defaultValue={p?.bank_name ?? ""} className={inputCls} /></Field>
              <Field id="s-holder" label="Account holder"><input id="s-holder" name="account_holder" maxLength={150} defaultValue={p?.account_holder ?? ""} className={inputCls} /></Field>
            </div>
            <label className="flex items-center gap-2 text-[13px] text-cx-muted">
              <input type="checkbox" name="clear_secret" className="h-4 w-4 rounded border-cx-line-strong" /> Remove PAN and bank details that I leave blank above
            </label>
            <Submit className={btnPrimary}>Save</Submit>
          </ActionForm>
        </Section>
      )}

      {isSelf && !canEdit && !pending && (
        <Section title="Ask HR to change PAN or bank details" desc="Changes to these are checked by HR before they take effect.">
          <ActionForm action={requestStatutoryChange} reset className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="r-pan" label="PAN"><input id="r-pan" name="pan" autoComplete="off" maxLength={10} className={`${inputCls} uppercase`} /></Field>
              <Field id="r-acc" label="Bank account number"><input id="r-acc" name="bank_account" autoComplete="off" inputMode="numeric" maxLength={20} className={inputCls} /></Field>
              <Field id="r-ifsc" label="IFSC"><input id="r-ifsc" name="ifsc" autoComplete="off" maxLength={11} className={`${inputCls} uppercase`} /></Field>
              <Field id="r-bank" label="Bank name"><input id="r-bank" name="bank_name" maxLength={100} className={inputCls} /></Field>
              <Field id="r-holder" label="Account holder"><input id="r-holder" name="account_holder" maxLength={150} className={inputCls} /></Field>
            </div>
            <Submit className={btnPrimary} pending="Sending">Send to HR</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}

// ------------------------------------------------------------ family
export async function FamilyTab({ e, orgId }: TabProps) {
  const { db } = await getCtx();
  const { data: rows } = await db.from("family_member").select("*").eq("org_id", orgId).eq("employee_id", e.id).order("id");
  return (
    <div className="space-y-4">
      <Section title="Family and nominees" flush>
        {rows?.length ? (
          <Table head={[{ label: "Name" }, { label: "Relation" }, { label: "Born" }, { label: "Nominee for" }, { label: "Share", right: true }, { label: "" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} text-cx-text`}>{r.name}</td>
                <td className={td}>{label(RELATIONS, r.relation)}</td>
                <td className={td}>{fmtDate(r.date_of_birth)}</td>
                <td className={td}>{Number(r.nominee_share) > 0 ? label(NOMINEE_FOR, r.nominee_for) : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{Number(r.nominee_share) > 0 ? `${Number(r.nominee_share)}%` : ""}</td>
                <td className={`${td} text-right`}><RemoveButton table="family_member" id={r.id} /></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No family members recorded.</Empty>}
      </Section>
      <Section title="Add a family member or nominee">
        <ActionForm action={addFamily} reset className="grid gap-4 sm:grid-cols-3">
          <input type="hidden" name="employee_id" value={e.id} />
          <Field id="f-name" label="Name"><input id="f-name" name="name" required maxLength={150} className={inputCls} /></Field>
          <Field id="f-rel" label="Relation"><select required id="f-rel" name="relation" className={inputCls}>{RELATIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field id="f-dob" label="Date of birth"><input id="f-dob" name="date_of_birth" type="date" className={inputCls} /></Field>
          <Field id="f-for" label="Nominee for"><select required id="f-for" name="nominee_for" className={inputCls}>{NOMINEE_FOR.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field id="f-share" label="Share (percent)" hint="0 if not a nominee. Shares for one purpose add up to 100 at most."><input id="f-share" name="nominee_share" type="number" min={0} max={100} step="0.01" defaultValue={0} className={inputCls} /></Field>
          <div className="flex items-end"><Submit className={btnPrimary} pending="Adding">Add</Submit></div>
        </ActionForm>
      </Section>
    </div>
  );
}

// ------------------------------------------------------------ qualifications and past jobs
export async function QualificationsTab({ e, canEdit, orgId }: TabProps) {
  const { db } = await getCtx();
  const [q, past] = await Promise.all([
    db.from("qualification").select("*").eq("org_id", orgId).eq("employee_id", e.id).order("year_passed", { ascending: false, nullsFirst: false }),
    db.from("past_employment").select("*").eq("org_id", orgId).eq("employee_id", e.id).order("from_date", { ascending: false, nullsFirst: false }),
  ]);
  return (
    <div className="space-y-4">
      <Section title="Qualifications" desc="Degrees, NET, SET, Ph.D and the like." flush>
        {q.data?.length ? (
          <Table head={[{ label: "Qualification" }, { label: "Level" }, { label: "Institution" }, { label: "Year" }, { label: "Result" }, { label: "Checked" }, { label: "" }]}>
            {q.data.map((r) => (
              <tr key={r.id}>
                <td className={`${td} text-cx-text`}>{r.title}</td>
                <td className={td}>{label(QUAL_LEVELS, r.level)}</td>
                <td className={td}>{r.institution}</td>
                <td className={td}>{r.year_passed}</td>
                <td className={td}>{r.result}</td>
                <td className={td}>{r.verified ? "Yes" : ""}</td>
                <td className={`${td} text-right`}>{canEdit && <RemoveButton table="qualification" id={r.id} />}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No qualifications recorded.</Empty>}
        {canEdit && (
          <div className="border-t border-cx-line p-5">
            <ActionForm action={addQualification} reset className="grid gap-4 sm:grid-cols-3">
              <input type="hidden" name="employee_id" value={e.id} />
              <Field id="q-level" label="Level"><select required id="q-level" name="level" defaultValue="graduate" className={inputCls}>{QUAL_LEVELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <Field id="q-title" label="Qualification and subject"><input id="q-title" name="title" required maxLength={200} className={inputCls} /></Field>
              <Field id="q-inst" label="Institution or university"><input id="q-inst" name="institution" maxLength={200} className={inputCls} /></Field>
              <Field id="q-year" label="Year passed"><input id="q-year" name="year_passed" inputMode="numeric" maxLength={4} className={inputCls} /></Field>
              <Field id="q-res" label="Result"><input id="q-res" name="result" maxLength={60} className={inputCls} /></Field>
              <div className="flex items-end gap-4">
                <label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="verified" className="h-4 w-4 rounded border-cx-line-strong" /> Checked against the certificate</label>
              </div>
              <div><Submit className={btnPrimary} pending="Adding">Add qualification</Submit></div>
            </ActionForm>
          </div>
        )}
      </Section>

      <Section title="Past employment" desc="Earlier jobs. Teaching experience counts towards promotion." flush>
        {past.data?.length ? (
          <Table head={[{ label: "Employer" }, { label: "Role" }, { label: "From" }, { label: "To" }, { label: "Teaching" }, { label: "" }]}>
            {past.data.map((r) => (
              <tr key={r.id}>
                <td className={`${td} text-cx-text`}>{r.employer}</td>
                <td className={td}>{r.designation}</td>
                <td className={td}>{fmtDate(r.from_date)}</td>
                <td className={td}>{fmtDate(r.to_date)}</td>
                <td className={td}>{r.is_teaching ? "Yes" : ""}</td>
                <td className={`${td} text-right`}>{canEdit && <RemoveButton table="past_employment" id={r.id} />}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No past employment recorded.</Empty>}
        {canEdit && (
          <div className="border-t border-cx-line p-5">
            <ActionForm action={addPastJob} reset className="grid gap-4 sm:grid-cols-3">
              <input type="hidden" name="employee_id" value={e.id} />
              <Field id="j-emp" label="Employer"><input id="j-emp" name="employer" required maxLength={200} className={inputCls} /></Field>
              <Field id="j-role" label="Role"><input id="j-role" name="designation" maxLength={120} className={inputCls} /></Field>
              <Field id="j-reason" label="Reason for leaving"><input id="j-reason" name="reason_left" maxLength={300} className={inputCls} /></Field>
              <Field id="j-from" label="From"><input id="j-from" name="from_date" type="date" className={inputCls} /></Field>
              <Field id="j-to" label="To"><input id="j-to" name="to_date" type="date" className={inputCls} /></Field>
              <div className="flex items-end"><label className="flex items-center gap-2 text-[13.5px] text-cx-text"><input type="checkbox" name="is_teaching" className="h-4 w-4 rounded border-cx-line-strong" /> Teaching experience</label></div>
              <div><Submit className={btnPrimary} pending="Adding">Add</Submit></div>
            </ActionForm>
          </div>
        )}
      </Section>
    </div>
  );
}

// ------------------------------------------------------------ service book
export async function ServiceTab({ e, canEdit, orgId }: TabProps) {
  const { db, roles } = await getCtx();
  const head = roles.includes("hr_head");
  // 0662/0663: earlier service of a rehired person, and suspensions (pay follows them)
  const [{ data: svc }, { data: susp }] = await Promise.all([
    loose(db).from("employee").select("previous_employee_id, service_from").eq("id", e.id).maybeSingle(),
    loose(db).from("suspension").select("id, from_date, to_date, order_ref, back_pay, back_pay_ref").eq("employee_id", e.id).order("from_date", { ascending: false }),
  ]) as [{ data: { previous_employee_id: number | null; service_from: string | null } | null }, { data: { id: number; from_date: string; to_date: string | null; order_ref: string | null; back_pay: boolean; back_pay_ref: string | null }[] | null }];
  const [events, desigs, depts, locs] = await Promise.all([
    db.from("service_event").select("*").eq("org_id", orgId).eq("employee_id", e.id).order("effective_on", { ascending: false }).order("id", { ascending: false }),
    canEdit ? db.from("designation").select("id, name").eq("org_id", orgId).order("name") : Promise.resolve({ data: [] }),
    canEdit ? db.from("department").select("id, name").eq("org_id", orgId).order("name") : Promise.resolve({ data: [] }),
    canEdit ? db.from("location").select("id, name").eq("org_id", orgId).order("name") : Promise.resolve({ data: [] }),
  ]);
  return (
    <div className="space-y-4">
      <Section title="Service book" desc="Appointments, increments, promotions, transfers, leave without pay, awards and punishments. Entries are never edited or removed." flush>
        {events.data?.length ? (
          <Table head={[{ label: "Date" }, { label: "Entry" }, { label: "Details" }, { label: "Order" }]}>
            {events.data.map((r) => (
              <tr key={r.id}>
                <td className={`${td} whitespace-nowrap text-cx-text`}>{fmtDate(r.effective_on)}{r.until_on ? ` to ${fmtDate(r.until_on)}` : ""}</td>
                <td className={`${td} text-cx-text`}>{SERVICE_LABEL[r.kind] ?? r.kind}{r.title && r.title !== SERVICE_LABEL[r.kind] ? <div className="text-[12.5px] text-cx-muted">{r.title}</div> : null}</td>
                <td className={td}>{r.from_value || r.to_value ? <span>{r.from_value}{r.from_value && r.to_value ? " to " : ""}{r.to_value}</span> : null}{r.note && <div className="text-[12.5px] text-cx-muted">{r.note}</div>}</td>
                <td className={td}>{r.order_ref}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Nothing in the service book yet.</Empty>}
      </Section>

      {svc?.previous_employee_id && (
        <Section title="Earlier service here" desc={svc.service_from ? `Service is continuous: gratuity counts from ${fmtDate(svc.service_from)}.` : "Rehired. Service counts from the latest joining date unless the HR Head makes it continuous (break condoned)."}>
          <p className="mb-3 text-[13px]"><Link href={`/employees/${svc.previous_employee_id}`} className={linkCls}>Earlier record</Link></p>
          {head && canEdit && (
            <ActionForm action={setServiceContinuity} className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)_auto] sm:items-end">
              <input type="hidden" name="employee_id" value={e.id} />
              <div><label className={labelCls}>Service</label><select required name="continuous" defaultValue={svc.service_from ? "yes" : "no"} className={inputCls}><option value="yes">Continuous</option><option value="no">Counted afresh</option></select></div>
              <div><label className={labelCls}>Order or reason</label><input name="reason" required maxLength={300} className={inputCls} /></div>
              <Submit className={btnGhost} pending="Saving">Save</Submit>
            </ActionForm>
          )}
        </Section>
      )}

      {!!susp?.length && (
        <Section title="Suspensions" desc="Payroll pays subsistence allowance (50%, then 75% after 90 days) while suspended. Full back pay on reinstatement refunds what was deducted.">
          {susp.map((x) => (
            <div key={x.id} className="mb-3 text-[13px]">
              <div className="text-cx-text">{fmtDate(x.from_date)} to {x.to_date ? fmtDate(x.to_date) : "now"}{x.order_ref ? ` · order ${x.order_ref}` : ""}{x.back_pay ? ` · full back pay (${x.back_pay_ref ?? ""})` : ""}</div>
              {head && canEdit && x.to_date && (
                <ActionForm action={setSuspensionBackPay} className="mt-2 grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)_auto] sm:items-end">
                  <input type="hidden" name="id" value={x.id} />
                  <div><label className={labelCls}>Back pay</label><select required name="full" defaultValue={x.back_pay ? "yes" : "no"} className={inputCls}><option value="yes">Full back pay</option><option value="no">No back pay</option></select></div>
                  <div><label className={labelCls}>Reinstatement order</label><input name="order_ref" defaultValue={x.back_pay_ref ?? ""} maxLength={100} className={inputCls} /></div>
                  <Submit className={btnGhost} pending="Saving">Save</Submit>
                </ActionForm>
              )}
            </div>
          ))}
        </Section>
      )}

      {canEdit && (
        <Section title="Add an entry" desc="A promotion changes the designation, a transfer the department or location, a confirmation the confirmation date, all together with the entry.">
          <ActionForm action={addServiceEvent} reset className="grid gap-4 sm:grid-cols-3">
            <input type="hidden" name="employee_id" value={e.id} />
            <Field id="sv-kind" label="Entry"><select required id="sv-kind" name="kind" defaultValue="increment" className={inputCls}>{SERVICE_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field id="sv-on" label="Takes effect on"><input id="sv-on" name="effective_on" type="date" required defaultValue={todayIST()} className={inputCls} /></Field>
            <Field id="sv-until" label="Until" hint="For leave without pay, suspension, or the new probation end."><input id="sv-until" name="until_on" type="date" className={inputCls} /></Field>
            <Field id="sv-title" label="Title"><input id="sv-title" name="title" maxLength={200} className={inputCls} /></Field>
            <Field id="sv-order" label="Order number"><input id="sv-order" name="order_ref" maxLength={100} className={inputCls} /></Field>
            <div className="hidden sm:block" />
            <Field id="sv-desig" label="New designation" hint="For a promotion."><select id="sv-desig" name="designation_id" defaultValue="" className={inputCls}><option value="">No change</option>{(desigs.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            <Field id="sv-dept" label="New department" hint="For a transfer."><select id="sv-dept" name="department_id" defaultValue="" className={inputCls}><option value="">No change</option>{(depts.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            <Field id="sv-loc" label="New location" hint="For a transfer."><select id="sv-loc" name="location_id" defaultValue="" className={inputCls}><option value="">No change</option>{(locs.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            <Field id="sv-from" label="From" hint="For example, the old pay or level."><input id="sv-from" name="from_value" maxLength={200} className={inputCls} /></Field>
            <Field id="sv-to" label="To" hint="For example, the new pay or level."><input id="sv-to" name="to_value" maxLength={200} className={inputCls} /></Field>
            <div className="hidden sm:block" />
            <div className="sm:col-span-3"><Field id="sv-note" label="Note"><textarea id="sv-note" name="note" rows={2} maxLength={1000} className={inputCls} /></Field></div>
            <div><Submit className={btnPrimary} pending="Adding">Add to the service book</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}

// ------------------------------------------------------------ documents
export async function DocumentsTab({ e, canEdit, isSelf, orgId }: TabProps) {
  const { db } = await getCtx();
  await db.rpc("note_private_view", { p_org: orgId, p_employee: e.id, p_what: "documents" });
  const { data: docs } = await db.from("document").select("*").eq("org_id", orgId).eq("employee_id", e.id).order("id", { ascending: false });
  const today = todayIST();
  const ready = storageReady();
  return (
    <div className="space-y-4">
      <Section title="Documents" desc="Kept in private storage. Each file opens through a short-lived link, and each opening is logged." flush>
        {docs?.length ? (
          <Table head={[{ label: "Document" }, { label: "Kind" }, { label: "Added" }, { label: "Expires" }, { label: "Status" }, { label: "" }]}>
            {docs.map((d) => (
              <tr key={d.id}>
                <td className={td}><Link href={`/employees/${e.id}/doc/${d.id}`} target="_blank" className={linkCls}>{d.title || "File"}</Link></td>
                <td className={td}>{label(DOC_KINDS, d.kind)}</td>
                <td className={td}>{fmtDate(d.created_at.slice(0, 10))}</td>
                <td className={td}>{d.expires_on ? <Status tone={d.expires_on < today ? "bad" : "off"}>{fmtDate(d.expires_on)}{d.expires_on < today ? " (expired)" : ""}</Status> : ""}</td>
                <td className={td}>{d.verified_by ? <Status tone="ok">Verified</Status> : "Not checked"}</td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  {canEdit && !isSelf && (
                    <ActionForm action={verifyDocument} className="mr-3 inline">
                      <input type="hidden" name="id" value={d.id} />
                      <input type="hidden" name="verified" value={d.verified_by ? "0" : "1"} />
                      <button className={btnQuiet}>{d.verified_by ? "Unverify" : "Verify"}</button>
                    </ActionForm>
                  )}
                  {(canEdit || (isSelf && !d.verified_by)) && (
                    <ActionForm action={removeDocument} className="inline">
                      <input type="hidden" name="id" value={d.id} />
                      <button className={btnQuiet}>Remove</button>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No documents yet.</Empty>}
      </Section>
      {(canEdit || isSelf) && (
        <Section title="Add a document">
          {ready ? <DocUpload employeeId={e.id} /> : <p className="text-[13.5px] text-cx-muted">File storage is not set up yet, so files cannot be added.</p>}
          <p className="mt-3 text-[12.5px] text-cx-muted">Do not upload a photo of the full Aadhaar card unless the law or a government form requires it.</p>
        </Section>
      )}
    </div>
  );
}

// ------------------------------------------------------------ letters
export async function LettersTab({ e, canEdit, orgId }: TabProps) {
  const { db } = await getCtx();
  const [letters, templates] = await Promise.all([
    db.from("letter").select("id, kind, number, issued_on, subject").eq("org_id", orgId).eq("employee_id", e.id).order("id", { ascending: false }),
    canEdit ? db.from("letter_template").select("id, kind, name, subject, body").eq("org_id", orgId).eq("active", true).order("name") : Promise.resolve({ data: [] }),
  ]);
  return (
    <div className="space-y-4">
      <Section title="Letters issued" flush>
        {letters.data?.length ? (
          <Table head={[{ label: "Number" }, { label: "Letter" }, { label: "Date" }, { label: "" }]}>
            {letters.data.map((l) => (
              <tr key={l.id}>
                <td className={`${td} text-cx-text`}>{l.number}</td>
                <td className={td}>{l.subject || LETTER_KINDS[l.kind] || l.kind}</td>
                <td className={td}>{fmtDate(l.issued_on)}</td>
                <td className={`${td} text-right`}><Link href={`/print/letter/${l.id}`} target="_blank" className={linkCls}>Open and print</Link></td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No letters issued yet.</Empty>}
      </Section>

      {canEdit && (
        <Section title="Issue a letter" desc="Pick a template. Details come from the record; fill in anything the letter asks for.">
          {templates.data?.length ? (
            <ul className="divide-y divide-cx-line">
              {templates.data.map((t) => {
                const extras = extraFields(t.body, t.subject);
                return (
                  <li key={t.id} className="py-2">
                    <details>
                      <summary className="cursor-pointer text-[14px] font-medium text-cx-text">{t.name}</summary>
                      <ActionForm action={issueLetter} className="mt-3 grid gap-3 sm:grid-cols-2">
                        <input type="hidden" name="employee_id" value={e.id} />
                        <input type="hidden" name="template_id" value={t.id} />
                        <Field id={`il-${t.id}-on`} label="Date of the letter"><input id={`il-${t.id}-on`} name="issued_on" type="date" defaultValue={todayIST()} className={inputCls} /></Field>
                        {extras.map((x) => (
                          <Field key={x} id={`il-${t.id}-${x}`} label={humanField(x)}><input id={`il-${t.id}-${x}`} name={`x_${x}`} maxLength={500} className={inputCls} /></Field>
                        ))}
                        <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Issuing">Issue and open</Submit></div>
                      </ActionForm>
                    </details>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex items-center gap-3">
              <p className="text-[13.5px] text-cx-muted">No letter templates yet.</p>
              <ActionForm action={seedTemplates}><Submit className={btnGhost} pending="Adding">Add the standard letters</Submit></ActionForm>
            </div>
          )}
          <p className="mt-3 text-[12.5px]"><Link href="/letters" className={linkCls}>Edit letter templates</Link></p>
        </Section>
      )}
    </div>
  );
}
