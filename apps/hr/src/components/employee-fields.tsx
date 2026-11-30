import { inputCls, labelCls } from "@/components/ui";
import { EMPLOYMENT_TYPES } from "@/lib/format";
import { STAFF_CATEGORIES, POST_TYPES } from "@/lib/people";

type Opt = { id: number; name: string };
type Values = {
  code?: string; full_name?: string; email?: string | null; phone?: string | null;
  department_id?: number | null; designation_id?: number | null; manager_id?: number | null; location_id?: number | null;
  employment_type?: string; staff_category?: string | null; post_type?: string | null; grade?: string | null;
  date_of_joining?: string | null; probation_end?: string | null; confirmation_date?: string | null; notice_days?: number | null;
  gender?: string | null; date_of_birth?: string | null;
  pf_applicable?: boolean; esi_applicable?: boolean; pt_applicable?: boolean; gratuity_applicable?: boolean;
};

const field = (id: string, label: string, input: React.ReactNode, hint?: string) => (
  <div>
    <label htmlFor={id} className={labelCls}>{label}</label>
    {input}
    {hint && <p className="mt-1 text-[12px] text-cx-faint">{hint}</p>}
  </div>
);

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-[13px] font-semibold text-cx-text">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Tick({ name, label, checked }: { name: string; label: string; checked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-[13.5px] text-cx-text">
      <input type="checkbox" name={name} defaultChecked={checked} className="h-4 w-4 rounded border-cx-line-strong" />
      {label}
    </label>
  );
}

// Fields shared by the add and edit forms: who they are, the job, and the statutory switches.
export function EmployeeFields({ v = {}, departments, designations, managers, locations = [] }: {
  v?: Values; departments: Opt[]; designations: Opt[]; managers: Opt[]; locations?: Opt[];
}) {
  return (
    <div className="space-y-6">
      <Group title="Who they are">
        {field("full_name", "Full name", <input id="full_name" name="full_name" required maxLength={150} defaultValue={v.full_name ?? ""} className={inputCls} />)}
        {field("code", "Employee number", <input id="code" name="code" required maxLength={30} defaultValue={v.code ?? ""} className={inputCls} />)}
        {field("email", "Work email", <input id="email" name="email" type="email" defaultValue={v.email ?? ""} className={inputCls} />, "Their sign-in email. They can open HR once it matches their login.")}
        {field("phone", "Phone", <input id="phone" name="phone" type="tel" maxLength={20} defaultValue={v.phone ?? ""} className={inputCls} />)}
        {field("date_of_birth", "Date of birth", <input id="date_of_birth" name="date_of_birth" type="date" defaultValue={v.date_of_birth ?? ""} className={inputCls} />)}
        {field("gender", "Gender", (
          <select id="gender" name="gender" defaultValue={v.gender ?? ""} className={inputCls}>
            <option value="">Not stated</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </select>
        ))}
      </Group>

      <Group title="The job">
        {field("department_id", "Department", (
          <select id="department_id" name="department_id" defaultValue={v.department_id ?? ""} className={inputCls}>
            <option value="">None</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        ))}
        {field("designation_id", "Designation", (
          <select id="designation_id" name="designation_id" defaultValue={v.designation_id ?? ""} className={inputCls}>
            <option value="">None</option>
            {designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        ))}
        {field("location_id", "Location", (
          <select id="location_id" name="location_id" defaultValue={v.location_id ?? ""} className={inputCls}>
            <option value="">None</option>
            {locations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        ), "Campus or branch. Professional Tax follows its state.")}
        {field("manager_id", "Reports to", (
          <select id="manager_id" name="manager_id" defaultValue={v.manager_id ?? ""} className={inputCls}>
            <option value="">Nobody</option>
            {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        ), "Their manager sees their attendance and approves their leave.")}
        {field("staff_category", "Staff category", (
          <select id="staff_category" name="staff_category" defaultValue={v.staff_category ?? ""} className={inputCls}>
            <option value="">Not set</option>
            {STAFF_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        ))}
        {field("post_type", "Post type", (
          <select id="post_type" name="post_type" defaultValue={v.post_type ?? ""} className={inputCls}>
            <option value="">Not set</option>
            {POST_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        ), "Aided, self-financing, contract or guest.")}
        {field("employment_type", "Employment type", (
          <select id="employment_type" name="employment_type" defaultValue={v.employment_type ?? "permanent"} className={inputCls}>
            {EMPLOYMENT_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        ))}
        {field("grade", "Grade or pay level", <input id="grade" name="grade" maxLength={60} defaultValue={v.grade ?? ""} className={inputCls} />)}
        {field("date_of_joining", "Date of joining", <input id="date_of_joining" name="date_of_joining" type="date" defaultValue={v.date_of_joining ?? ""} className={inputCls} />)}
        {field("probation_end", "Probation ends", <input id="probation_end" name="probation_end" type="date" defaultValue={v.probation_end ?? ""} className={inputCls} />)}
        {field("confirmation_date", "Confirmed on", <input id="confirmation_date" name="confirmation_date" type="date" defaultValue={v.confirmation_date ?? ""} className={inputCls} />)}
        {field("notice_days", "Notice period (days)", <input id="notice_days" name="notice_days" type="number" min={0} max={365} defaultValue={v.notice_days ?? ""} className={inputCls} />)}
      </Group>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-[13px] font-semibold text-cx-text">Statutory deductions apply</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Tick name="pf_applicable" label="Provident fund" checked={v.pf_applicable ?? true} />
          <Tick name="esi_applicable" label="ESI" checked={v.esi_applicable ?? false} />
          <Tick name="pt_applicable" label="Professional tax" checked={v.pt_applicable ?? true} />
          <Tick name="gratuity_applicable" label="Gratuity" checked={v.gratuity_applicable ?? true} />
        </div>
      </fieldset>
    </div>
  );
}
