"use client";
// Logins and access: everyone who can sign in, in one table; the panel of a person takes the access away again. "Give access" asks
// what the person opens, who they are and their email. The second part limits which emails may sign in at all.
import { useEffect, useState } from "react";
import { Btn } from "@/ui/parts";
import { Field, Input, Select } from "@/components/ui/field";
import { Choices, ConfirmDialog, Icon, Sign } from "@/ui/kit";
import { Facts, PanelButton, Records, useClosePanel } from "@/components/student/record-list";
import { Notice, useAct } from "@/components/student/records";
import { PanelForm, SettingsHead, Views } from "@/components/settings/kit";
import { giveAccess, removeAccess, findStudents, parentsOf, saveSignInDomains, type Dashboard, type StudentHit, type ParentOption } from "@/app/dashboard/settings/access/actions";
import { GENDER_OPTIONS } from "@/lib/gender";

export type AccessRow = { kind: "staff" | "guardian" | "student"; id: number; name: string; email: string; phone: string | null; dashboard: string; signedIn: boolean };
export type StaffOption = { id: number; name: string; role: string };
export type SectionOption = { id: number; label: string };
type Act = ReturnType<typeof useAct>;

const DASHBOARDS: { value: Dashboard; label: string }[] = [
  { value: "subject_teacher", label: "Teacher" }, { value: "class_teacher", label: "Class teacher" }, { value: "guardian", label: "Parent" }, { value: "student", label: "Student" },
  { value: "office", label: "Office" }, { value: "principal", label: "Principal" }, { value: "transport", label: "Transport staff" },
];
const STAFF: Dashboard[] = ["principal", "office", "class_teacher", "subject_teacher", "transport"];
const RELATIONS = ["Father", "Mother", "Guardian", "Grandparent", "Uncle", "Aunt", "Brother", "Sister"];

export function AccessAdmin({ rows, staff, sections, domains, higherEd }: { rows: AccessRow[]; staff: StaffOption[]; sections: SectionOption[]; domains: string[]; higherEd: boolean }) {
  const act = useAct();
  return (
    <div>
      <SettingsHead title="Logins and access" actions={<PanelButton label="Give access" title="Give someone access" icon="plus"><GiveAccess act={act} staff={staff} sections={sections} /></PanelButton>} />
      <Views label="Logins and access" items={[
        { id: "people", label: "People who can sign in", body: (
          <Records label="People who can sign in" search="Name, email or phone" none="Nobody can sign in yet. Give the first person access." onOpen={() => act.setProblem(null)}
            filters={[{ key: "kind", label: "Who", options: [{ value: "", label: "Everyone" }, { value: "staff", label: "Staff" }, { value: "guardian", label: "Parents" }, { value: "student", label: "Students" }] },
              { key: "in", label: "Signed in", options: [{ value: "", label: "Yes or not yet" }, { value: "yes", label: "Yes" }, { value: "no", label: "Not yet" }] }]}
            columns={[{ label: "Name", width: "22%" }, { label: "Opens" }, { label: "Email" }, { label: "Phone", wide: true }, { label: "Signed in", align: "center" }]}
            rows={rows.map((r) => ({
              id: `${r.kind}-${r.id}`, name: r.name, find: `${r.email} ${r.phone ?? ""} ${r.dashboard}`, tags: { kind: r.kind, in: r.signedIn ? "yes" : "no" },
              cells: [r.name, r.dashboard, <span key="e" className="[overflow-wrap:anywhere]">{r.email}</span>, r.phone, r.signedIn ? <Sign key="s" kind="ok" label="Has signed in" /> : "Not yet"],
              body: <PersonPanel r={r} act={act} />,
            }))} />
        ) },
        { id: "emails", label: "Which emails may sign in", body: <Domains key={domains.join()} act={act} domains={domains} higherEd={higherEd} /> },
      ]} />
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function PersonPanel({ r, act }: { r: AccessRow; act: Act }) {
  const [asking, setAsking] = useState(false);
  const close = useClosePanel();
  return (
    <>
      <Facts facts={[["Opens", r.dashboard], ["Email", r.email], ["Phone", r.phone], ["Signed in", r.signedIn ? "Yes" : "Not yet"]]} />
      <Btn kind="danger" icon="trash" disabled={act.pending} onClick={() => setAsking(true)}>Remove access</Btn>
      <ConfirmDialog open={asking} onClose={() => { act.setProblem(null); setAsking(false); }} title={`Remove access for ${r.name}?`} confirm="Remove access" busy={act.pending} error={act.problem}
        onConfirm={() => act.run(() => removeAccess(r.kind, r.id), () => { setAsking(false); close(); }, `${r.name} no longer has access`)}>
        {r.email} stops working at once, and comes off the record. Everything else about {r.name} stays.
      </ConfirmDialog>
    </>
  );
}

function GiveAccess({ act, staff, sections }: { act: Act; staff: StaffOption[]; sections: SectionOption[] }) {
  const close = useClosePanel();
  const [dashboard, setDashboard] = useState<Dashboard>("subject_teacher");
  const [who, setWho] = useState<"new" | "existing">("new");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [staffId, setStaffId] = useState<number | null>(null);
  const [sectionId, setSectionId] = useState<number | null>(null);
  const [students, setStudents] = useState<StudentHit[]>([]);
  const [guardianId, setGuardianId] = useState<number | null>(null);
  const [relation, setRelation] = useState("");
  const [gender, setGender] = useState("");
  const isStaff = STAFF.includes(dashboard), parent = dashboard === "guardian", student = dashboard === "student";
  const pick = (d: Dashboard) => { setDashboard(d); setWho("new"); setStaffId(null); setGuardianId(null); setStudents([]); act.setProblem(null); };
  const ready = !!email.trim() && (dashboard !== "class_teacher" || !!sectionId) && (!(parent || student) || students.length > 0)
    && (!(isStaff && who === "new") || !!gender)
    && (student || (who === "new" ? !!fullName.trim() : isStaff ? !!staffId : !!guardianId));
  const send = () => act.run(() => giveAccess({
    dashboard, email, phone, fullName, gender,
    staffId: isStaff && who === "existing" ? staffId : null,
    sectionId: dashboard === "class_teacher" ? sectionId : null,
    studentIds: students.map((s) => s.id),
    guardianId: parent && who === "existing" ? guardianId : null,
    relation,
  }), close, `${email.trim()} can now sign in as ${DASHBOARDS.find((d) => d.value === dashboard)?.label.toLowerCase()}`);
  return (
    <PanelForm act={act} save="Give access" ready={ready} onSave={send}>
      <div><p className="kc-label mb-2 font-semibold">They are a</p><Choices label="They are a" options={DASHBOARDS} value={dashboard} onChange={([d]) => pick(d as Dashboard)} /></div>
      {(isStaff || parent) && (
        <Choices label="New or already here" value={who} onChange={([v]) => { setWho(v as "new" | "existing"); setStaffId(null); setGuardianId(null); }}
          options={[{ value: "new", label: isStaff ? "New person" : "New parent" }, { value: "existing", label: isStaff ? "On the staff list" : "Parent on record" }]} />
      )}
      {(parent || student) && <StudentPicker multiple={parent} chosen={students} onChange={(s) => { setStudents(s); setGuardianId(null); }} label={parent ? "Their child, or children" : "Student"} />}
      {isStaff && who === "existing" ? (
        <Field label="Staff member" htmlFor="acc-staff" hint="Only staff without an email are listed.">
          <Select id="acc-staff" required value={staffId ?? ""} onChange={(e) => setStaffId(Number(e.target.value) || null)}><option value="">Choose a person</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.role}</option>)}</Select>
        </Field>
      ) : parent && who === "existing" ? <ParentPicker studentIds={students.map((s) => s.id)} value={guardianId} onChange={setGuardianId} />
        : !student ? <Field label="Full name" htmlFor="acc-name"><Input id="acc-name" required value={fullName} maxLength={120} onChange={(e) => setFullName(e.target.value)} /></Field> : null}
      {isStaff && who === "new" && <Field label="Gender" htmlFor="acc-gender"><Select id="acc-gender" required value={gender} onChange={(e) => setGender(e.target.value)}><option value="">Choose</option>{GENDER_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>}
      {dashboard === "class_teacher" && (
        <Field label="Class teacher of" htmlFor="acc-sec"><Select id="acc-sec" required value={sectionId ?? ""} onChange={(e) => setSectionId(Number(e.target.value) || null)}><option value="">Choose a section</option>{sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></Field>
      )}
      <Field label="Email" htmlFor="acc-email" hint="They choose Continue with Google and use this email."><Input id="acc-email" required type="email" value={email} maxLength={120} placeholder="name@gmail.com" onChange={(e) => setEmail(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Phone" htmlFor="acc-phone"><Input id="acc-phone" type="tel" inputMode="tel" value={phone} maxLength={20} placeholder="98765 43210" onChange={(e) => setPhone(e.target.value)} /></Field>
        {parent && who === "new" && <Field label="Relation" htmlFor="acc-rel"><Select id="acc-rel" value={relation} onChange={(e) => setRelation(e.target.value)}><option value="">Choose</option>{RELATIONS.map((r) => <option key={r} value={r}>{r}</option>)}</Select></Field>}
      </div>
    </PanelForm>
  );
}

// Type a name or admission number, pick from the matches.
function StudentPicker({ multiple, chosen, onChange, label }: { multiple: boolean; chosen: StudentHit[]; onChange: (s: StudentHit[]) => void; label: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<StudentHit[] | null>(null);
  const term = q.trim();
  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const id = setTimeout(() => { findStudents(term).then((r) => { if (live) setHits(r); }); }, 250);
    return () => { live = false; clearTimeout(id); };
  }, [term]);
  const shown = term.length >= 2 ? (hits ?? []).filter((h) => !chosen.some((c) => c.id === h.id)) : [];
  const add = (h: StudentHit) => { onChange(multiple ? [...chosen, h] : [h]); setQ(""); setHits(null); };
  return (
    <Field label={label} htmlFor="acc-student">
      {chosen.length > 0 && (
        <ul className="mb-2 grid gap-2">
          {chosen.map((c) => (
            <li key={c.id} className="flex min-h-[46px] items-center gap-3 rounded-[8px] bg-panel pl-3.5 pr-1.5">
              <span className="min-w-0 flex-1 text-[14px]"><b className="font-semibold">{c.name}</b>{c.classSection ? `, ${c.classSection}` : ""}</span>
              <button type="button" className="ct-icon-btn" aria-label={`Remove ${c.name}`} title="Remove" onClick={() => onChange(chosen.filter((x) => x.id !== c.id))}><Icon name="x" size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      {(multiple || chosen.length === 0) && (
        <>
          <Input id="acc-student" required={chosen.length === 0} value={q} placeholder={chosen.length ? "Add another child" : "Name or admission number"} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          {shown.length > 0 && (
            <ul className="mt-2 max-h-64 overflow-y-auto rounded-[8px] bg-panel p-1.5">
              {shown.map((h) => (
                <li key={h.id}><button type="button" onClick={() => add(h)} className="block w-full rounded-[6px] px-3 py-2 text-left hover:bg-[var(--k-sec2)]">
                  <b className="block text-[14px] font-semibold">{h.name}</b><span className="block text-[12.5px]">{[h.admissionNo, h.classSection, h.email && `has access with ${h.email}`].filter(Boolean).join(", ")}</span>
                </button></li>
              ))}
            </ul>
          )}
          {hits && term.length >= 2 && hits.length === 0 && <p className="kc-hint" role="status">No student found.</p>}
        </>
      )}
    </Field>
  );
}

// The parent records already linked to the chosen children.
function ParentPicker({ studentIds, value, onChange }: { studentIds: number[]; value: number | null; onChange: (id: number | null) => void }) {
  const [options, setOptions] = useState<ParentOption[]>([]);
  const key = studentIds.join(",");
  useEffect(() => {
    if (!key) return;
    let live = true;
    parentsOf(key.split(",").map(Number)).then((r) => { if (live) setOptions(r); });
    return () => { live = false; };
  }, [key]);
  const list = key ? options : [];
  return (
    <Field label="Parent" htmlFor="acc-parent" hint={key ? (list.length ? undefined : "No parent is on record for these children. Choose New parent.") : "Choose the child first."}>
      <Select id="acc-parent" required value={value ?? ""} disabled={!list.length} onChange={(e) => onChange(Number(e.target.value) || null)}>
        <option value="">Choose a parent</option>
        {list.map((p) => <option key={p.id} value={p.id} disabled={!!p.email}>{p.name}{p.relation ? ` (${p.relation})` : ""}, {p.children.join(", ")}{p.email ? ", already has access" : ""}</option>)}
      </Select>
    </Field>
  );
}

// Colleges and universities often allow only their own email addresses; schools usually leave this empty so parents can use any email.
function Domains({ act, domains, higherEd }: { act: Act; domains: string[]; higherEd: boolean }) {
  const start = domains.join(", ");
  const [value, setValue] = useState(start);
  return (
    <div className="kc-sec rounded-[8px] bg-[#f4f4f4] p-5 lg:p-6">
      <PanelForm act={act} save="Save" ready={value.trim() !== start} onSave={() => act.run(() => saveSignInDomains(value))}>
        <p className="text-[14px]">{higherEd ? "If everyone has your institution's email, write its ending here. Only those addresses can then sign in." : "Leave this empty, so parents and staff can use any email on their record."}</p>
        <Field label="Only these email endings" htmlFor="acc-domains" hint="For example college.edu.in. Put a comma between two."><Input id="acc-domains" value={value} placeholder="Any email" onChange={(e) => setValue(e.target.value)} /></Field>
      </PanelForm>
    </div>
  );
}
