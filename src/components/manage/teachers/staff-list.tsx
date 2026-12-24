"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SignInHelp } from "@/components/sign-in-help";
import { Field, Input, Select } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/empty";
import { PlusIcon } from "@/components/icons";
import type { StaffRole } from "@/lib/session";
import { addStaff, updateStaff, signStaffPhotoUpload, saveStaffPhoto, removeStaffPhoto, setTransportHead, setMedicalOfficer, setErpCoordinator, type ActionResult, type StaffInput } from "@/app/dashboard/settings/teachers/actions";
import { PhotoUpload } from "@/components/photo-upload";
import { AskButton } from "@/components/student/ask-button";

export type StaffRow = {
  id: number;
  fullName: string;
  role: StaffRole;
  employeeCode: string;
  email: string;
  phone: string;
  hasLogin: boolean;
  photoUrl: string | null;
  titles?: string | null;
  gender?: string | null;
  qualification?: string | null;
  appointment?: string | null;
  joinedOn?: string | null;
  leftOn?: string | null;
  /** Schools: runs the transport module (0257). */
  transportHead?: boolean;
  medicalOfficer?: boolean;
  /** Schools: runs the institution's CampusTwin setup (0263). */
  erpCoordinator?: boolean;
  /** Linked to an Eternity HR employee (0570): name, phone and leaving date come from HR and are read-only here. */
  fromHr?: { designation: string | null; department: string | null } | null;
};

export const ROLE_LABEL: Record<StaffRole, string> = {
  subject_teacher: "Subject teacher",
  class_teacher: "Class teacher",
  principal: "Principal",
  office: "Office",
  transport: "Transport staff",
  support: "Non-teaching staff (nurse, clerk, helper)",
  management: "Management (head of the institution)",
};

type Note = { ok: boolean; text: string } | null;

// The school's staff list. Office adds people and corrects their details here;
// a login account is a separate step.
// canGrantManagement: false once the institution has a head (Management) and the viewer
// is not that head. The database refuses the change anyway; this hides the option.
// transportTick: schools pick a transport in-charge here (colleges use a position).
// coordinatorTick: schools pick an IT coordinator here (office, principal, head; not a coordinator).
export function StaffList({ staff, canGrantManagement = true, transportTick = false, coordinatorTick = false, signInHelp = false }: { staff: StaffRow[]; canGrantManagement?: boolean; transportTick?: boolean; coordinatorTick?: boolean; signInHelp?: boolean }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();

  function run(action: () => Promise<ActionResult>, okText: string) {
    setNote(null);
    start(async () => {
      const res = await action();
      if (!res.ok) { setNote({ ok: false, text: res.error }); return; }
      setNote({ ok: true, text: okText });
      setAdding(false);
      setEditing(null);
      router.refresh();
    });
  }

  const needle = q.trim().toLowerCase();
  const shown = needle
    ? staff.filter((s) => `${s.fullName} ${s.employeeCode} ${s.email} ${s.phone}`.toLowerCase().includes(needle))
    : staff;

  return (
    <Card>
      <CardHeader
        title="Staff"
        action={
          !adding && (
            <Button size="sm" onClick={() => { setAdding(true); setEditing(null); setNote(null); }}>
              <PlusIcon size={16} />Add teacher
            </Button>
          )
        }
      />
      <CardBody>
        <p className="mb-3 text-[13px] text-ink-500">
          Adding someone here does not give them a login. Login accounts are made separately.
        </p>

        {note && (
          <p role="status" className={`mb-3 text-[13px] font-medium ${note.ok ? "text-up" : "text-down"}`}>{note.text}</p>
        )}

        {adding && (
          <div className="mb-4 border-b border-hair pb-4">
            <h3 className="mb-3 text-[14px] font-semibold text-ink-900">Add a staff member</h3>
            <StaffForm
              canGrantManagement={canGrantManagement}
              pending={pending}
              submitLabel="Add teacher"
              onCancel={() => setAdding(false)}
              onSave={(input) => run(() => addStaff(input), `${input.fullName.trim()} was added.`)}
            />
          </div>
        )}

        <div className="mb-3 max-w-sm">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by name, code, email or phone" aria-label="Find staff" />
        </div>

        {shown.length === 0 ? (
          <EmptyState art={staff.length ? "no-results" : "nothing-yet"}
            title={staff.length ? "No one matches" : "No staff added yet"}
            hint={staff.length ? "Try a different name." : "Use “Add teacher” to add the first person."} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[14px]">
              <thead>
                <tr className="text-left text-[12px] text-muted">
                  <th className="py-2 font-semibold">Name</th>
                  <th className="py-2 font-semibold">Role</th>
                  <th className="py-2 font-semibold">Employee code</th>
                  <th className="py-2 font-semibold">Email</th>
                  <th className="py-2 font-semibold">Phone</th>
                  <th className="py-2 font-semibold">Login</th>
                  <th className="py-2 font-semibold"><span className="sr-only">Change</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) =>
                  editing === s.id ? (
                    <tr key={s.id}>
                      <td colSpan={7} className="bg-panel py-3">
                        <div className="mb-4">
                          <PhotoUpload
                            url={s.photoUrl}
                            name={s.fullName}
                            sign={(ct) => signStaffPhotoUpload(s.id, ct)}
                            save={(url) => saveStaffPhoto(s.id, url)}
                            remove={() => removeStaffPhoto(s.id)}
                          />
                        </div>
                        {transportTick && s.role !== "transport" && (
                          <div className="mb-4 flex flex-wrap items-center gap-3 text-[13px]">
                            <span className="text-ink-700">{s.transportHead ? "Runs transport (buses, routes, riders) as the transport in-charge." : "Not the transport in-charge."}</span>
                            {s.transportHead
                              ? <AskButton size={28} kind="danger" icon="trash" label="Remove as transport in-charge" ask={`Remove ${s.fullName} as the transport in-charge?`} confirm="Remove" disabled={pending}
                                  act={() => setTransportHead(s.id, false)} after={() => { setNote({ ok: true, text: "No longer the transport in-charge." }); setEditing(null); }} />
                              : <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => setTransportHead(s.id, true), "Now the transport in-charge.")}>Make transport in-charge</Button>}
                          </div>
                        )}
                        {transportTick && s.role !== "transport" && s.role !== "management" && (
                          <div className="mb-4 flex flex-wrap items-center gap-3 text-[13px]">
                            <span className="text-ink-700">{s.medicalOfficer ? "Keeps students' medical records as the school nurse." : "Not the school nurse."}</span>
                            {s.medicalOfficer
                              ? <AskButton size={28} kind="danger" icon="trash" label="Remove as school nurse" ask={`Remove ${s.fullName} as the school nurse?`} confirm="Remove" disabled={pending}
                                  act={() => setMedicalOfficer(s.id, false)} after={() => { setNote({ ok: true, text: "No longer the school nurse." }); setEditing(null); }} />
                              : <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => setMedicalOfficer(s.id, true), "Now the school nurse.")}>Make school nurse</Button>}
                          </div>
                        )}
                        {coordinatorTick && s.role !== "management" && (
                          <div className="mb-4 flex flex-wrap items-center gap-3 text-[13px]">
                            <span className="text-ink-700">{s.erpCoordinator ? "Runs the institution's CampusTwin setup as the IT coordinator." : "Not the IT coordinator."}</span>
                            {s.erpCoordinator
                              ? <AskButton size={28} kind="danger" icon="trash" label="Remove as IT coordinator" ask={`Remove ${s.fullName} as the IT coordinator?`} confirm="Remove" disabled={pending}
                                  act={() => setErpCoordinator(s.id, false)} after={() => { setNote({ ok: true, text: "No longer the IT coordinator." }); setEditing(null); }} />
                              : <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => setErpCoordinator(s.id, true), "Now the IT coordinator.")}>Make IT coordinator</Button>}
                          </div>
                        )}
                        {signInHelp && <div className="mb-4"><SignInHelp kind="staff" id={s.id} name={s.fullName} /></div>}
                        <StaffForm
                          canGrantManagement={canGrantManagement}
                          initial={s}
                          pending={pending}
                          submitLabel="Save changes"
                          onCancel={() => setEditing(null)}
                          onSave={(input) => run(() => updateStaff(s.id, input), "Changes saved.")}
                        />
                      </td>
                    </tr>
                  ) : (
                    <tr key={s.id}>
                      <td className="py-2 font-medium text-ink-900">{s.fullName}{s.fromHr ? <span className="ml-1.5 rounded-sm border border-hair px-1.5 py-0.5 text-[11px] font-normal text-ink-500" title="Name, phone, designation, department and leaving date come from Eternity HR">from HR</span> : null}{s.fromHr && (s.fromHr.designation || s.fromHr.department) ? <span className="block text-[12px] font-normal text-ink-500">{[s.fromHr.designation, s.fromHr.department].filter(Boolean).join(", ")}</span> : null}{s.titles ? <span className="block text-[12px] font-normal text-ink-500">{s.titles}</span> : null}{s.transportHead ? <span className="block text-[12px] font-normal text-ink-500">Transport in-charge</span> : null}{s.medicalOfficer ? <span className="block text-[12px] font-normal text-ink-500">School nurse</span> : null}{s.erpCoordinator ? <span className="block text-[12px] font-normal text-ink-500">IT coordinator</span> : null}</td>
                      <td className="py-2 text-ink-700">{ROLE_LABEL[s.role]}</td>
                      <td className="py-2 tabular text-ink-900">{s.employeeCode || "—"}</td>
                      <td className="py-2 text-ink-700">{s.email || "—"}</td>
                      <td className="py-2 tabular text-ink-900">{s.phone || "—"}</td>
                      <td className="py-2 text-ink-700">{s.hasLogin ? "Yes" : "Not yet"}</td>
                      <td className="py-2 text-right">
                        <Button size="sm" variant="subtle" onClick={() => { setEditing(s.id); setAdding(false); setNote(null); }}>
                          Edit
                        </Button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function StaffForm({
  initial, pending, submitLabel, onSave, onCancel, canGrantManagement = true,
}: {
  canGrantManagement?: boolean;
  initial?: StaffRow;
  pending: boolean;
  submitLabel: string;
  onSave: (input: StaffInput) => void;
  onCancel: () => void;
}) {
  const [fullName, setFullName] = useState(initial?.fullName ?? "");
  const [role, setRole] = useState<StaffRole>(initial?.role ?? "subject_teacher");
  const [employeeCode, setEmployeeCode] = useState(initial?.employeeCode ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [gender, setGender] = useState(initial?.gender ?? "");
  const [qualification, setQualification] = useState(initial?.qualification ?? "");
  const [appointment, setAppointment] = useState(initial?.appointment ?? "");
  const [joinedOn, setJoinedOn] = useState(initial?.joinedOn ?? "");
  const [leftOn, setLeftOn] = useState(initial?.leftOn ?? "");

  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave({ fullName, role, employeeCode, email, phone, gender, qualification, appointment, joinedOn, leftOn }); }}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Full name">
          <Input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} required readOnly={!!initial?.fromHr} title={initial?.fromHr ? "From Eternity HR. Change it there." : undefined} />
        </Field>
        <Field label="Role">
          <Select required value={role} disabled={!canGrantManagement && initial?.role === "management"} onChange={(e) => setRole(e.target.value as StaffRole)}>
            {(Object.keys(ROLE_LABEL) as StaffRole[]).filter((r) => r !== "management" || canGrantManagement || initial?.role === "management").map((r) => (
              <option key={r} value={r}>{ROLE_LABEL[r]}</option>
            ))}
          </Select>
        </Field>
        <Field label="Employee code">
          <Input value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} maxLength={40} />
        </Field>
        <Field label="Email">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Phone">
          <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} readOnly={!!initial?.fromHr} title={initial?.fromHr ? "From Eternity HR. Change it there." : undefined} />
        </Field>
        <Field label="Gender">
          <Select value={gender} onChange={(e) => setGender(e.target.value)}><option value="">Not given</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></Select>
        </Field>
        <Field label="Highest qualification">
          <Select value={qualification} onChange={(e) => setQualification(e.target.value)}><option value="">Not given</option>{[["phd", "PhD"], ["mphil", "MPhil"], ["net", "NET"], ["set", "SET/SLET"], ["pg", "Postgraduate"], ["ug", "Graduate"], ["diploma", "Diploma"], ["other", "Other"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </Field>
        <Field label="Appointment">
          <Select value={appointment} onChange={(e) => setAppointment(e.target.value)}><option value="">Not given</option>{[["permanent", "Permanent"], ["contract", "Contract"], ["adhoc", "Ad hoc"], ["guest", "Guest"], ["visiting", "Visiting"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </Field>
        <Field label="Joined on">
          <Input type="date" value={joinedOn} onChange={(e) => setJoinedOn(e.target.value)} />
        </Field>
        <Field label="Left on (if relieved)">
          <Input type="date" value={leftOn} onChange={(e) => setLeftOn(e.target.value)} readOnly={!!initial?.fromHr} title={initial?.fromHr ? "From Eternity HR. Change it there." : undefined} />
        </Field>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : submitLabel}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={pending}>Cancel</Button>
      </div>
    </form>
  );
}
