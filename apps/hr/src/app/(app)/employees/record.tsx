import Link from "next/link";
import { notFound } from "next/navigation";
import { getCtx } from "@/lib/context";
import { EarlierDetails } from "@/components/import/earlier-details";
import { isEditor } from "@/lib/editor";
import { fmtDate, fmtDays, employmentLabel, STATUS_LABEL, LEAVE_STATUS_LABEL } from "@/lib/format";
import { STAFF_CATEGORIES, POST_TYPES, MARITAL, BLOOD_GROUPS, label } from "@/lib/people";
import { PageHeader, Section, Empty, Table, td, inputCls, labelCls, btnPrimary, btnGhost, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { EmployeeFields } from "@/components/employee-fields";
import { Avatar } from "@/components/people/avatar";
import { PhotoUpload } from "@/components/people/photo-upload";
import { LoginAccess } from "@/components/people/login-access";
import { DeviceAdmin } from "./device-admin";
import { adjustLeave } from "../actions";
import { saveEmployee, savePersonal } from "../people-actions";
import { StatutoryTab, FamilyTab, QualificationsTab, ServiceTab, DocumentsTab, LettersTab } from "./record-tabs";
import type { TabProps } from "./record-types";

export type Tab = "overview" | "personal" | "job" | "statutory" | "family" | "qualifications" | "service" | "documents" | "letters";
const TAB_LABEL: Record<Tab, string> = {
  overview: "Overview", personal: "Personal", job: "Job", statutory: "PF, tax and bank", family: "Family",
  qualifications: "Qualifications", service: "Work history", documents: "Documents", letters: "Letters",
};

const Dl = ({ items }: { items: [string, React.ReactNode][] }) => (
  <dl className="grid gap-x-6 gap-y-3 text-[14px] sm:grid-cols-2 lg:grid-cols-3">
    {items.map(([k, v]) => (
      <div key={k}><dt className="text-[12.5px] text-cx-muted">{k}</dt><dd className="text-cx-text">{v || <span className="text-cx-faint">Not given</span>}</dd></div>
    ))}
  </dl>
);

// One employee's record, in tabs. Used by the employee page (HR and managers)
// and by "My profile" (the person themselves). What each viewer gets is decided
// here for the screen and, underneath, by row security and database functions.
export async function EmployeeRecord({ employeeId, tab: wanted, self, added }: { employeeId: number; tab?: string; self?: boolean; added?: boolean }) {
  const ctx = await getCtx();
  const { db, org } = ctx;
  const canEdit = await isEditor();

  // Row security returns nothing for someone this person may not see.
  const { data: e } = await db.from("employee").select("*").eq("org_id", org.id).eq("id", employeeId).maybeSingle();
  if (!e) notFound();
  const isSelf = ctx.employeeId === e.id;
  const full = canEdit || isSelf;

  const tabs: Tab[] = canEdit
    ? ["overview", "personal", "job", "statutory", "family", "qualifications", "service", "documents", "letters"]
    : isSelf
      ? ["overview", "personal", "statutory", "family", "qualifications", "service", "documents", "letters"]
      : ["overview"];
  const tab: Tab = tabs.includes(wanted as Tab) ? (wanted as Tab) : "overview";
  const base = self ? "/profile" : `/employees/${e.id}`;
  const href = (t: Tab) => (t === "overview" ? base : `${base}?tab=${t}`);

  const ctxArgs = { e, canEdit, isSelf, orgId: org.id, base };

  return (
    <div>
      <PageHeader title={e.full_name} sub={`${e.code}, ${employmentLabel(e.employment_type)}`}>
        <Status tone={e.status === "active" ? "ok" : e.status === "on_notice" ? "warn" : "off"}>{STATUS_LABEL[e.status]}</Status>
      </PageHeader>
      {(e.photo_key || canEdit || isSelf) && (
        <div className="mb-4 flex items-center gap-3">
          <Avatar id={e.id} name={e.full_name} has={!!e.photo_key} size={56} />
          {(canEdit || isSelf) && <PhotoUpload employeeId={e.id} has={!!e.photo_key} />}
        </div>
      )}
      {(ctx.isHrHead || ctx.isOwner) && !isSelf && !self && e.user_id && <><LoginAccess employeeId={e.id} /><DeviceAdmin ctx={ctx} employeeId={e.id} /></>}
      {added && <p role="status" className="mb-3 text-[13.5px] text-cx-ok">Added.{e.user_id ? " Their login is linked, so they can open HR now." : e.email ? " They can open HR once they sign in with this email." : ""}</p>}

      {tabs.length > 1 && (
        <nav aria-label="Sections" className="mb-4 flex gap-1 overflow-x-auto border-b border-cx-line">
          {tabs.map((t) => (
            <Link key={t} href={href(t)} aria-current={t === tab ? "page" : undefined}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-[13.5px] ${t === tab ? "border-cx-text font-medium text-cx-text" : "border-transparent text-cx-muted hover:text-cx-text"}`}>
              {TAB_LABEL[t]}
            </Link>
          ))}
        </nav>
      )}

      {tab === "overview" && <Overview {...ctxArgs} />}
      {tab === "overview" && full && <EarlierDetails employeeId={e.id} canEdit={canEdit && !self} />}
      {tab === "personal" && full && <Personal {...ctxArgs} />}
      {tab === "job" && canEdit && <Job {...ctxArgs} />}
      {tab === "statutory" && full && <StatutoryTab {...ctxArgs} />}
      {tab === "family" && full && <FamilyTab {...ctxArgs} />}
      {tab === "qualifications" && full && <QualificationsTab {...ctxArgs} />}
      {tab === "service" && full && <ServiceTab {...ctxArgs} />}
      {tab === "documents" && full && <DocumentsTab {...ctxArgs} />}
      {tab === "letters" && full && <LettersTab {...ctxArgs} />}
    </div>
  );
}

// ------------------------------------------------------------ overview
async function Overview({ e, canEdit, orgId }: TabProps) {
  const { db } = await getCtx();
  const [depts, desigs, locs, mgr, types, balances, requests] = await Promise.all([
    e.department_id ? db.from("department").select("name").eq("id", e.department_id).maybeSingle() : Promise.resolve({ data: null }),
    e.designation_id ? db.from("designation").select("name").eq("id", e.designation_id).maybeSingle() : Promise.resolve({ data: null }),
    e.location_id ? db.from("location").select("name").eq("id", e.location_id).maybeSingle() : Promise.resolve({ data: null }),
    e.manager_id ? db.from("employee").select("full_name").eq("id", e.manager_id).maybeSingle() : Promise.resolve({ data: null }),
    db.from("leave_type").select("id, name, is_paid").eq("org_id", orgId).order("name"),
    db.rpc("leave_balances", { p_org: orgId, p_employee: e.id }),
    db.from("leave_request").select("id, leave_type_id, from_date, to_date, days, status").eq("employee_id", e.id).order("from_date", { ascending: false }).limit(10),
  ]);
  const bal = new Map((balances.data ?? []).map((b) => [b.leave_type_id, Number(b.remaining ?? 0)]));
  const typeName = new Map((types.data ?? []).map((t) => [t.id, t.name]));

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        <Section title="Summary">
          <Dl items={[
            ["Department", depts.data?.name], ["Designation", desigs.data?.name], ["Location", locs.data?.name],
            ["Reports to", mgr.data?.full_name], ["Staff category", label(STAFF_CATEGORIES, e.staff_category)], ["Post type", label(POST_TYPES, e.post_type)],
            ["Joined", fmtDate(e.date_of_joining)], ["Probation ends", fmtDate(e.probation_end)], ["Confirmed on", fmtDate(e.confirmation_date)],
            ["Work email", e.email], ["Phone", e.phone], ["Grade", e.grade],
          ]} />
        </Section>
        <Section title="Recent leave" flush>
          {requests.data?.length ? (
            <Table head={[{ label: "Dates" }, { label: "Type" }, { label: "Days", right: true }, { label: "Status" }]}>
              {requests.data.map((r) => (
                <tr key={r.id}>
                  <td className={`${td} text-cx-text`}>{fmtDate(r.from_date)}{r.to_date !== r.from_date && ` to ${fmtDate(r.to_date)}`}</td>
                  <td className={td}>{typeName.get(r.leave_type_id)}</td>
                  <td className={`${td} text-right tabular-nums`}>{Number(r.days)}</td>
                  <td className={td}>{LEAVE_STATUS_LABEL[r.status]}</td>
                </tr>
              ))}
            </Table>
          ) : <Empty>No leave taken yet.</Empty>}
        </Section>
      </div>

      <Section title="Leave balance" flush>
        {types.data?.length ? (
          <ul className="divide-y divide-cx-line">
            {types.data.filter((t) => t.is_paid).map((t) => (
              <li key={t.id} className="flex items-center justify-between px-5 py-2.5 text-[14px]">
                <span className="text-cx-text">{t.name}</span>
                <span className="tabular-nums text-cx-text-2">{fmtDays(bal.get(t.id) ?? 0)}</span>
              </li>
            ))}
          </ul>
        ) : <Empty>No leave types yet.</Empty>}
        {canEdit && !!types.data?.length && (
          <div className="border-t border-cx-line p-5">
            <p className="mb-2 text-[13px] font-medium text-cx-text">Correct the balance</p>
            <ActionForm action={adjustLeave} reset className="space-y-2.5">
              <input type="hidden" name="employee_id" value={e.id} />
              <label htmlFor="adj-type" className="sr-only">Leave type</label>
              <select required id="adj-type" name="leave_type_id" className={inputCls} defaultValue="">
                <option value="" disabled>Leave type</option>
                {types.data.filter((t) => t.is_paid).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <label htmlFor="adj-days" className="sr-only">Days</label>
              <input required id="adj-days" name="days" type="number" step="0.5" placeholder="Days, e.g. 2 or -1" className={inputCls} />
              <label htmlFor="adj-note" className="sr-only">Reason</label>
              <input required id="adj-note" name="note" maxLength={300} placeholder="Reason" className={inputCls} />
              <Submit className={btnGhost}>Save</Submit>
            </ActionForm>
          </div>
        )}
      </Section>
    </div>
  );
}

// ------------------------------------------------------------ personal
async function Personal({ e }: TabProps) {
  const { db } = await getCtx();
  const { data: p } = await db.from("employee_private").select("*").eq("employee_id", e.id).maybeSingle();
  return (
    <Section title="Personal and contact" desc="They can change these themselves too.">
      <ActionForm action={savePersonal} className="space-y-5">
        <input type="hidden" name="employee_id" value={e.id} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="p-phone" className={labelCls}>Phone</label><input id="p-phone" name="phone" type="tel" maxLength={20} defaultValue={e.phone ?? ""} className={inputCls} /></div>
          <div><label htmlFor="p-email" className={labelCls}>Personal email</label><input id="p-email" name="personal_email" type="email" defaultValue={e.personal_email ?? ""} className={inputCls} /></div>
          <div>
            <label htmlFor="p-blood" className={labelCls}>Blood group</label>
            <select id="p-blood" name="blood_group" defaultValue={e.blood_group ?? ""} className={inputCls}>
              <option value="">Not given</option>
              {BLOOD_GROUPS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="p-marital" className={labelCls}>Marital status</label>
            <select id="p-marital" name="marital_status" defaultValue={e.marital_status ?? ""} className={inputCls}>
              <option value="">Not given</option>
              {MARITAL.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2"><label htmlFor="p-cur" className={labelCls}>Current address</label><textarea id="p-cur" name="address_current" rows={2} maxLength={400} defaultValue={p?.address_current ?? ""} className={inputCls} /></div>
          <div className="sm:col-span-2"><label htmlFor="p-perm" className={labelCls}>Permanent address</label><textarea id="p-perm" name="address_permanent" rows={2} maxLength={400} defaultValue={p?.address_permanent ?? ""} className={inputCls} /></div>
          <div><label htmlFor="p-pin" className={labelCls}>Pincode</label><input id="p-pin" name="pincode" inputMode="numeric" maxLength={6} defaultValue={p?.pincode ?? ""} className={inputCls} /></div>
        </div>
        <div className="grid gap-4 border-t border-cx-line pt-4 sm:grid-cols-3">
          <div><label htmlFor="p-en" className={labelCls}>Emergency contact</label><input id="p-en" name="emergency_name" maxLength={150} defaultValue={p?.emergency_name ?? ""} className={inputCls} /></div>
          <div><label htmlFor="p-ep" className={labelCls}>Their phone</label><input id="p-ep" name="emergency_phone" type="tel" maxLength={20} defaultValue={p?.emergency_phone ?? ""} className={inputCls} /></div>
          <div><label htmlFor="p-er" className={labelCls}>Relation</label><input id="p-er" name="emergency_relation" maxLength={60} defaultValue={p?.emergency_relation ?? ""} className={inputCls} /></div>
        </div>
        <Dl items={[["Date of birth", fmtDate(e.date_of_birth)], ["Gender", e.gender ? e.gender[0].toUpperCase() + e.gender.slice(1) : ""]]} />
        <Submit className={btnPrimary}>Save</Submit>
      </ActionForm>
    </Section>
  );
}

// ------------------------------------------------------------ job (HR)
async function Job({ e, orgId }: TabProps) {
  const { db } = await getCtx();
  const [depts, desigs, locs, people] = await Promise.all([
    db.from("department").select("id, name").eq("org_id", orgId).order("name"),
    db.from("designation").select("id, name").eq("org_id", orgId).order("name"),
    db.from("location").select("id, name").eq("org_id", orgId).order("name"),
    db.from("employee").select("id, full_name").eq("org_id", orgId).neq("status", "left").neq("id", e.id).order("full_name"),
  ]);
  return (
    <Section title="Details and job">
      <ActionForm action={saveEmployee} className="space-y-5">
        <input type="hidden" name="id" value={e.id} />
        <EmployeeFields
          v={e}
          departments={depts.data ?? []}
          designations={desigs.data ?? []}
          locations={locs.data ?? []}
          managers={(people.data ?? []).map((p) => ({ id: p.id, name: p.full_name }))}
        />
        <div className="grid gap-4 border-t border-cx-line pt-4 sm:grid-cols-2">
          <div>
            <label htmlFor="status" className={labelCls}>Status</label>
            <select required id="status" name="status" defaultValue={e.status} className={inputCls}>
              <option value="active">Active</option>
              <option value="on_notice">Leaving soon</option>
              <option value="left">Left</option>
            </select>
          </div>
          <div>
            <label htmlFor="date_of_leaving" className={labelCls}>Date of leaving</label>
            <input id="date_of_leaving" name="date_of_leaving" type="date" defaultValue={e.date_of_leaving ?? ""} className={inputCls} />
          </div>
        </div>
        <p className="text-[12.5px] text-cx-muted">Record a promotion, transfer or confirmation in the Work history, so the history is kept.</p>
        <Submit className={btnPrimary}>Save changes</Submit>
      </ActionForm>
    </Section>
  );
}
