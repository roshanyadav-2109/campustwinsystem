"use client";
// The staff list: everyone in one table with a search, a person's details in the side panel (photo, duties, sign-in help, the form).
// A login is a separate step. canGrantManagement: false once the institution has a head (Management) and the viewer is not that
// head; the database refuses the change anyway. transportTick and coordinatorTick: schools choose these people here, colleges by post.
import { useState } from "react";
import { Phone } from "@/ui/phone";
import { PhoneInput } from "@/ui/phone-input";
import { Field, Input, Select } from "@/components/ui/field";
import { Icon, Sign } from "@/ui/kit";
import { Facts, Records } from "@/components/student/record-list";
import { LiveSwitch, PanelForm, SettingRow } from "@/components/settings/kit";
import { SignInTools } from "@/components/settings/sign-in-tools";
import { day, type useAct } from "@/components/student/records";
import type { StaffRole } from "@/lib/session";
import { GENDER_OPTIONS } from "@/lib/gender";
import { Face } from "@/ui/parts";
import { updateStaff, signStaffPhotoUpload, saveStaffPhoto, removeStaffPhoto, setTransportHead, setMedicalOfficer, setErpCoordinator, type StaffInput } from "@/app/dashboard/settings/teachers/actions";
import { PhotoUpload } from "@/components/photo-upload";
import { StaffExtraDetails } from "@/components/students/extra-details";

export type StaffRow = {
  id: number; fullName: string; role: StaffRole; employeeCode: string; email: string; phone: string; hasLogin: boolean; photoUrl: string | null;
  titles?: string | null; gender?: string | null; qualification?: string | null; appointment?: string | null; joinedOn?: string | null; leftOn?: string | null;
  /** Schools: runs the transport module (0257). */ transportHead?: boolean;
  medicalOfficer?: boolean;
  /** Schools: runs the institution's CampusTwin setup (0263). */ erpCoordinator?: boolean;
  /** Linked to an Eternity HR employee (0570): name, phone and leaving date come from HR and are read-only here. */
  fromHr?: { designation: string | null; department: string | null } | null;
};
type Act = ReturnType<typeof useAct>;

export const ROLE_LABEL: Record<StaffRole, string> = {
  subject_teacher: "Subject teacher", class_teacher: "Class teacher", principal: "Principal", office: "Office", transport: "Transport staff",
  support: "Non-teaching staff (nurse, clerk, helper)", management: "Management (head of the institution)",
};
const SHORT: Partial<Record<StaffRole, string>> = { support: "Non-teaching staff", management: "Management" };
const roleWord = (r: StaffRole) => SHORT[r] ?? ROLE_LABEL[r];
const QUALIFICATIONS = [["phd", "PhD"], ["mphil", "MPhil"], ["net", "NET"], ["set", "SET/SLET"], ["pg", "Postgraduate"], ["ug", "Graduate"], ["diploma", "Diploma"], ["other", "Other"]];
const APPOINTMENTS = [["permanent", "Permanent"], ["contract", "Contract"], ["adhoc", "Ad hoc"], ["guest", "Guest"], ["visiting", "Visiting"]];

export function StaffList({ staff, act, teaches, canGrantManagement = true, transportTick = false, coordinatorTick = false, signInHelp = false }: {
  staff: StaffRow[]; act: Act; /** what each person teaches this year, in words */ teaches: Map<number, string>;
  canGrantManagement?: boolean; transportTick?: boolean; coordinatorTick?: boolean; signInHelp?: boolean;
}) {
  const roles = [...new Set(staff.map((s) => s.role))];
  const duties = (s: StaffRow) => [s.titles, s.fromHr && [s.fromHr.designation, s.fromHr.department].filter(Boolean).join(", "), s.transportHead && "Transport in-charge", s.medicalOfficer && "School nurse", s.erpCoordinator && "IT coordinator"].filter(Boolean).join("; ");
  return (
    <Records art="no-staff" label="Staff" search="Name, code, email or phone" none="No staff yet." onOpen={() => act.setProblem(null)}
      filters={roles.length > 1 ? [{ key: "role", label: "Role", options: [{ value: "", label: "Everyone" }, ...roles.map((r) => ({ value: r, label: roleWord(r) }))] }, { key: "login", label: "Login", options: [{ value: "", label: "With or without a login" }, { value: "yes", label: "Has a login" }, { value: "no", label: "No login yet" }] }] : []}
      columns={[{ label: "Name", width: "22%" }, { label: "Role" }, { label: "Post" }, { label: "Employee code", wide: true }, { label: "Phone" }, { label: "Login", align: "center" }]}
      rows={staff.map((s) => ({
        id: s.id, name: s.fullName, find: `${s.employeeCode} ${s.email} ${s.phone}`, tags: { role: s.role, login: s.hasLogin ? "yes" : "no" },
        cells: [<span key="n" className="flex items-center gap-3"><Face name={s.fullName} photo={s.photoUrl} gender={s.gender} size={28} />{s.fullName}</span>, roleWord(s.role), [duties(s), s.leftOn && `Left ${day(s.leftOn)}`].filter(Boolean).join("; "), s.employeeCode, <Phone key="p" value={s.phone} />, s.hasLogin ? <Sign key="l" kind="ok" label="Has a login" /> : "Not yet"],
        body: (
          <>
            <PhotoUpload url={s.photoUrl} name={s.fullName} gender={s.gender} sign={(ct) => signStaffPhotoUpload(s.id, ct)} save={(url) => saveStaffPhoto(s.id, url)} remove={() => removeStaffPhoto(s.id)} />
            <Facts facts={[["Post", duties(s)], ["Teaches", teaches.get(s.id)], ["Login", s.hasLogin ? "Yes" : "Not yet"]]} />
            {s.fromHr && <p className="flex gap-2"><Icon name="info" size={18} />Name, phone and leaving date come from Eternity HR. Change them there.</p>}
            <Duties s={s} transportTick={transportTick} coordinatorTick={coordinatorTick} />
            <section>
              <h3 className="t-h2 mb-3">Details</h3>
              <StaffForm canGrantManagement={canGrantManagement} initial={s} act={act} save="Save" onSave={(input) => act.run(() => updateStaff(s.id, input), undefined, "Saved")} />
            </section>
            <StaffExtraDetails id={s.id} />
            {signInHelp && <SignInTools kind="staff" id={s.id} name={s.fullName} />}
          </>
        ),
      }))} />
  );
}

/** Duties a school gives to one of its staff. Turning one off asks first: that person loses the pages that go with it. */
function Duties({ s, transportTick, coordinatorTick }: { s: StaffRow; transportTick: boolean; coordinatorTick: boolean }) {
  const list = [
    transportTick && s.role !== "transport" && { label: "Transport in-charge", help: "Runs buses, routes and riders", on: !!s.transportHead, set: setTransportHead },
    transportTick && s.role !== "transport" && s.role !== "management" && { label: "School nurse", help: "Keeps students' medical records", on: !!s.medicalOfficer, set: setMedicalOfficer },
    coordinatorTick && s.role !== "management" && { label: "IT coordinator", help: "Sets up CampusTwin for the school", on: !!s.erpCoordinator, set: setErpCoordinator },
  ].filter((x) => !!x);
  if (!list.length) return null;
  return (
    <div className="grid gap-2">
      {list.map((d) => (
        <SettingRow key={d.label} label={d.label} help={d.help}>
          <LiveSwitch checked={d.on} label={d.label} save={(on) => d.set(s.id, on)} askOff={{ title: `Remove ${s.fullName} as ${d.label === "School nurse" ? "school nurse" : d.label === "IT coordinator" ? "IT coordinator" : "transport in-charge"}?`, text: `${s.fullName} can no longer open those pages.`, confirm: "Remove" }} />
        </SettingRow>
      ))}
    </div>
  );
}

export function StaffForm({ initial, act, save, onSave, canGrantManagement = true }: { canGrantManagement?: boolean; initial?: StaffRow; act: Act; save: string; onSave: (input: StaffInput) => void }) {
  const [f, setF] = useState<Required<StaffInput>>({
    fullName: initial?.fullName ?? "", role: initial?.role ?? "subject_teacher", employeeCode: initial?.employeeCode ?? "", email: initial?.email ?? "", phone: initial?.phone ?? "",
    gender: initial?.gender ?? "", qualification: initial?.qualification ?? "", appointment: initial?.appointment ?? "", joinedOn: initial?.joinedOn ?? "", leftOn: initial?.leftOn ?? "",
  });
  const id = (k: string) => `staff-${initial?.id ?? "new"}-${k}`;
  const hr = !!initial?.fromHr;
  const text = (k: keyof StaffInput, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} htmlFor={id(k)}><Input id={id(k)} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} /></Field>
  );
  const pick = (k: "gender" | "qualification" | "appointment", label: string, options: string[][], required = false) => (
    <Field label={label} htmlFor={id(k)}><Select id={id(k)} required={required} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">{required ? "Choose" : "Not given"}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
  );
  return (
    <PanelForm act={act} save={save} ready={!!f.fullName.trim() && !!f.gender} onSave={() => onSave(f)}>
      {text("fullName", "Full name", { maxLength: 120, required: true, readOnly: hr })}
      <Field label="Role" htmlFor={id("role")}>
        <Select id={id("role")} required value={f.role} disabled={!canGrantManagement && initial?.role === "management"} onChange={(e) => setF({ ...f, role: e.target.value as StaffRole })}>
          {(Object.keys(ROLE_LABEL) as StaffRole[]).filter((r) => r !== "management" || canGrantManagement || initial?.role === "management").map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </Select>
      </Field>
      {text("email", "Email", { type: "email", maxLength: 120 })}
      <div className="grid grid-cols-2 gap-x-3 gap-y-5">
        <div className="col-span-2"><Field label="Phone" htmlFor={id("phone")}><PhoneInput id={id("phone")} value={f.phone} readOnly={hr} onChange={(phone) => setF({ ...f, phone })} /></Field></div>
        {text("employeeCode", "Employee code", { maxLength: 40 })}
        {pick("gender", "Gender", GENDER_OPTIONS, true)}
        {pick("qualification", "Highest qualification", QUALIFICATIONS)}
        {pick("appointment", "Appointment", APPOINTMENTS)}
        {text("joinedOn", "Joined on", { type: "date" })}
        {text("leftOn", "Left on", { type: "date", readOnly: hr })}
      </div>
    </PanelForm>
  );
}
