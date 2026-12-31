"use client";
// This year's students, for the office and the head: find, add, correct, and mark who left. One table; a row opens the student in
// the side panel, and the forms open there too. Search, class, page and "left" stay in the address.
import { useState, useTransition } from "react";
import { Phone } from "@/ui/phone";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useNavigate } from "@/components/nav-progress";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, day, type Said } from "@/components/student/records";
import { StudentForm, type FormStudent } from "@/components/students/student-form";
import { saveStudent, setStudentLeft, suggestAdmissionNo } from "@/app/dashboard/students/manage/actions";
import { LEAVE_LABEL, LEAVE_REASONS, type LeaveReason, type SectionRef } from "@/app/dashboard/students/manage/rules";
import { Btn, Face, Filter, FilterBar, Fld, Input, Note, Select } from "@/ui/parts";
import { genderLabel } from "@/lib/gender";
import { parentsOf } from "@/lib/parents";
import { Checkbox, SidePanel } from "@/ui/kit";

export type AdminRow = FormStudent & { left: boolean };
type Edition = "school" | "college" | "university";
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const NOTE_NEEDED = ["expelled", "rusticated", "other"];
const many = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

/** The page's main button: adding one after another keeps the class. */
export function AddStudent({ sections, sectionId, startOpen }: { sections: SectionRef[]; sectionId: number | null; /** "Add" on the Students page led straight here */ startOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = usePanelOpen<true>(startOpen ? true : null);
  const [round, setRound] = useState({ n: 0, sectionId, added: 0 });
  const [said, setSaid] = useState<Said>(null);
  const shut = (more = 0) => { setOpen(null); const n = round.added + more; if (n) { setSaid({ ok: true, text: `${many(n)} added.` }); router.refresh(); } };
  return (
    <>
      <Btn kind="primary" icon="new" onClick={() => { setRound((r) => ({ n: r.n + 1, sectionId, added: 0 })); setOpen(true); }}>Add student</Btn>
      <SidePanel open={!!open} onClose={() => shut()} title="Add student">
        {round.added > 0 && <div className="mb-5"><Note ok>{`${many(round.added)} added. The next one, same class.`}</Note></div>}
        <StudentForm key={round.n} student={null} sections={sections} defaultSectionId={round.sectionId} onSave={saveStudent} onSuggest={suggestAdmissionNo} onCancel={() => shut()} onDone={() => shut(1)}
          onDoneAnother={(sec) => setRound((r) => ({ n: r.n + 1, sectionId: sec, added: r.added + 1 }))} />
      </SidePanel>
      <Notice said={said} onClose={() => setSaid(null)} />
    </>
  );
}

export function StudentRecords({ rows, total, page, pageSize, sections, edition = "school" }: { rows: AdminRow[]; total: number; page: number; pageSize: number; sections: SectionRef[]; edition?: Edition }) {
  const router = useRouter(), navigate = useNavigate(), path = usePathname(), params = useSearchParams();
  const [open, setOpen] = usePanelOpen<string>(null);
  const [mode, setMode] = useState<"see" | "edit" | "left">("see");
  const [said, setSaid] = useState<Said>(null);
  const [q, setQ] = useState(params.get("q") ?? "");
  const section = params.get("section") ?? "", left = params.get("show") === "left", asked = !!(params.get("q") || section || left);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const go = (x: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(x)) if (v) next.set(k, v); else next.delete(k);
    if (!("page" in x)) next.delete("page");
    navigate(`${path}?${next.toString()}`);
  };
  const now = rows.find((r) => String(r.id) === open) ?? null;
  const show = (k: string | null) => { setMode("see"); setOpen(k); };
  const done = (text: string) => { show(null); setSaid({ ok: true, text }); router.refresh(); };
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const back = (s: AdminRow) => start(async () => { setProblem(null); const r = await setStudentLeft(s.id, false); if (r.ok) done(`${s.fullName} is back on the list of current students.`); else setProblem(r.error); });
  return (
    <>
      <Records<AdminRow> art={asked ? "no-results" : "no-students"} title="Students" rows={rows} page={pageSize} rowKey={(r) => String(r.id)} name={(r) => r.fullName} open={open} onOpen={(k) => { setProblem(null); show(k); }}
        none={asked ? "No students match" : "No students yet."}
        bar={<FilterBar label="Students filters" clear={asked ? () => { setQ(""); go({ q: "", section: "", show: "" }); } : null}>
          <form role="search" onSubmit={(e) => { e.preventDefault(); go({ q: q.trim() }); }}><Input type="search" className="sm:w-64!" aria-label="Search students" placeholder="Name or admission no" value={q} onChange={(e) => setQ(e.target.value)} /></form>
          <Filter label="Class" value={section} changed={!!section} onChange={(v) => go({ section: v, q: q.trim() })} options={[{ value: "", label: "Every class" }, ...sections.map((s) => ({ value: String(s.id), label: s.label }))]} />
          <Filter label="Show" value={left ? "left" : ""} changed={left} onChange={(v) => go({ show: v })} options={[{ value: "", label: "Current students" }, { value: "left", label: `Left the ${edition}` }]} />
        </FilterBar>}
        cols={[
          { head: "Student", lead: true, width: "25%", cell: (r) => <span className="flex min-w-0 items-center gap-3"><Face name={r.fullName} photo={r.photo} gender={r.gender} official={false} size={28} />{r.fullName}</span> }, { head: "Admission no", width: "15%", cell: (r) => r.admissionNo }, { head: "Class", width: "11%", cell: (r) => r.classSection ?? "" },
          { head: "Roll", width: "8%", cell: (r) => r.rollNo ?? "" }, { head: "Father", width: "15%", cell: (r) => parentsOf(r).father?.fullName ?? "" }, { head: "Mother", width: "15%", cell: (r) => parentsOf(r).mother?.fullName ?? "" }, { head: "Phone", width: "15%", cell: (r) => <Phone value={r.phone || r.guardian?.phone} /> },
        ]} />
      {total > 0 && <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="mr-auto tabular-nums">{pages > 1 ? `${page * pageSize + 1} to ${page * pageSize + rows.length}/${total.toLocaleString("en-IN")}` : many(total)}</span>
        {pages > 1 && <><Btn disabled={page === 0} onClick={() => go({ page: String(page - 1) })}>Earlier</Btn><Btn disabled={page + 1 >= pages} onClick={() => go({ page: String(page + 1) })}>Next</Btn></>}
      </div>}

      <SidePanel open={!!now} onClose={() => show(null)} title={mode === "left" ? `Left the ${edition}` : now?.fullName ?? ""}
        foot={now && mode === "see" ? <>
          <Btn kind="primary" onClick={() => setMode("edit")}>Edit</Btn><Btn href={`/dashboard/students/${now.id}`}>Full profile</Btn>
          {now.left ? <Btn disabled={pending} onClick={() => back(now)}>Bring back</Btn> : <Btn onClick={() => setMode("left")}>{`Left the ${edition}`}</Btn>}
        </> : undefined}>
        {now && mode === "see" && <>
          <Facts facts={[["Admission no", now.admissionNo], ["Class", now.classSection], ["Roll", now.rollNo], ["Date of birth", now.dob ? day(now.dob) : null], ["Gender", genderLabel(now.gender) || null],
            ["Primary phone", <Phone key="sp" value={now.phone} />], ["Student email", now.email], ...(["father", "mother", "guardian"] as const).flatMap((k): [string, React.ReactNode][] => { const p = parentsOf(now)[k], K = k.charAt(0).toUpperCase() + k.slice(1); return p ? [[K, p.fullName], [`${K}'s phone`, <Phone key={k} value={p.phone} />], [`${K}'s email`, p.email]] : []; })]} />
          {problem && <div className="mt-5"><Note ok={false}>{problem}</Note></div>}
        </>}
        {now && mode === "edit" && <StudentForm key={now.id} student={now} sections={sections} onSave={saveStudent} onCancel={() => setMode("see")} onDone={() => done("Changes saved.")} />}
        {now && mode === "left" && <LeftForm key={now.id} s={now} onDone={done} />}
      </SidePanel>
      <Notice said={said} onClose={() => setSaid(null)} />
    </>
  );
}

// Marks and attendance are kept, and the student can be brought back. Open dues have to be accepted on purpose.
function LeftForm({ s, onDone }: { s: AdminRow; onDone: (text: string) => void }) {
  const [f, setF] = useState<{ reason: LeaveReason | ""; on: string; note: string }>({ reason: "", on: today(), note: "" });
  const [dues, setDues] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    setProblem(null);
    const r = await setStudentLeft(s.id, true, { reason: f.reason as LeaveReason, on: f.on, note: f.note, confirmDues: sure });
    if (r.ok) onDone(`${s.fullName} is marked as left. Upload the transfer certificate on the full profile.`);
    else if (r.dues) setDues(r.error);
    else setProblem(r.error);
  });
  return (
    <div className="space-y-5">
      <Facts facts={[["Student", s.fullName], ["Class", s.classSection ?? "No class"]]} />
      <Fld label="Why" htmlFor="lv-why"><Select required id="lv-why" value={f.reason} onChange={(e) => { setF({ ...f, reason: e.target.value as LeaveReason }); setDues(null); setSure(false); }}><option value="">Choose</option>{LEAVE_REASONS.map((r) => <option key={r} value={r}>{LEAVE_LABEL[r]}</option>)}</Select></Fld>
      <Fld label="Last day" htmlFor="lv-day"><Input required type="date" id="lv-day" value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })} /></Fld>
      <Fld label="Note or order no" htmlFor="lv-not"><Input required={NOTE_NEEDED.includes(f.reason)} id="lv-not" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Fld>
      {dues && <div className="space-y-3"><Note ok={false}>{dues}</Note><Checkbox label="Mark as left with these dues still open" checked={sure} onChange={(e) => setSure(e.target.checked)} /></div>}
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn kind="primary" disabled={pending || !f.reason || (!!dues && !sure)} onClick={save}>{pending ? "Saving" : "Yes, the student left"}</Btn>
    </div>
  );
}
