"use client";
import { useEffect, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Note, StatusDot, day, num, NEP_KIND } from "@/components/graduation/bits";
import type { Opt } from "@/components/graduation/staff-graduation";
import {
  loadNepRules, saveNepSetting, saveExitLevel, removeExitLevel, saveMinor, setMinorCourse, loadNepDesk, decideNep, recordExit, reenter,
  type NepRules, type NepSetting, type NepRequest, type NepAward,
} from "@/app/dashboard/graduation/nep-actions";

type Res = { ok: true; message?: string } | { ok: false; error: string };
const Req = () => <span data-req className="text-down" aria-hidden> *</span>;
const AWARD_WORD = ["", "certificate", "diploma", "degree", "degree"];

// NEP options (0956): off unless a programme switches them on. The Registrar sets the rules; requests come from students;
// the HoD or the office decides minors and honours; the office decides exits and re-admits.
export function NepPanel({ admin, programmes, courses, years }: { admin: boolean; programmes: Opt[]; courses: Opt[]; years: Opt[] }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const say = (r: Res) => setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
  return (
    <div className="space-y-4">
      <Note>Minor, honours, honours with research and exits with an award (NEP 2020) are optional. Nothing changes for a programme until you switch an option on.</Note>
      <Desk admin={admin} years={years} say={say} />
      {admin && <Rules programmes={programmes} courses={courses} say={say} />}
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
    </div>
  );
}

// ---------- requests and exit awards ----------
function Desk({ admin, years, say }: { admin: boolean; years: Opt[]; say: (r: Res) => void }) {
  const [show, setShow] = useState<"pending" | "all">("pending");
  const [data, setData] = useState<{ requests: NepRequest[]; awards: NepAward[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const reload = (s = show) => start(async () => { const r = await loadNepDesk(s); if (r.ok) { setData(r); setError(null); } else setError(r.error); });
  useEffect(() => { reload(show); }, [show]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (f: () => Promise<Res>) => start(async () => { const r = await f(); say(r); const x = await loadNepDesk(show); if (x.ok) setData(x); });

  return (
    <>
      <Card><CardHeader title="Requests" /><CardBody className="space-y-3 text-[13.5px]">
        <label className="block w-48"><span className="t-label mb-1.5 block">Show</span>
          <Select value={show} onChange={(e) => setShow(e.target.value as "pending" | "all")}><option value="pending">Waiting</option><option value="all">All</option></Select></label>
        {error && <Note tone="bad">{error}</Note>}
        {data && !data.requests.length && <p className="text-ink-500">{show === "pending" ? "Nothing waiting." : "No requests yet."}</p>}
        {data?.requests.map((r) => <RequestRow key={r.id} r={r} pending={pending} onDecide={(ok, note, dues) => act(() => decideNep(r.id, ok, note, dues))} />)}
      </CardBody></Card>

      <Card><CardHeader title={`Exit awards (${data?.awards.length ?? 0})`} /><CardBody className="space-y-3 text-[13.5px]">
        <p className="text-ink-500">Written when an exit is approved. A student can come back into the next year within the re-entry years, before the time limit to finish; their results still count.
          Credits from another institution come in as a transfer (Lateral entry tab).</p>
        {data?.awards.map((a) => <AwardRow key={a.id} a={a} admin={admin} years={years} pending={pending} onReenter={(sec, yr, note) => act(() => reenter(a.id, sec, yr, note))} />)}
        {admin && <RecordExit pending={pending} onSave={(x) => act(() => recordExit(x))} />}
      </CardBody></Card>
    </>
  );
}

function RequestRow({ r, pending, onDecide }: { r: NepRequest; pending: boolean; onDecide: (approve: boolean, note: string, dues: boolean) => void }) {
  const [note, setNote] = useState("");
  const [dues, setDues] = useState(false);
  const what = r.kind === "minor" ? `Minor in ${r.minor ?? "?"}` : r.kind === "exit" ? `Exit after year ${r.exit_year}${r.exit_title ? `: ${r.exit_title}` : ""}` : NEP_KIND[r.kind];
  return (
    <div className="space-y-2 border-b border-hair pb-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span><span className="font-medium">{r.full_name}</span> <span className="text-ink-500">{r.admission_no}, {r.programme_code}{r.year_no ? ` year ${r.year_no}` : ""}</span></span>
        <span className="text-ink-500">{day(r.created_at)}</span>
      </div>
      <div>{what}{r.gate_cgpa != null ? `, CGPA ${r.gate_cgpa}` : ""}{r.note ? <span className="text-ink-500">: {r.note}</span> : null}</div>
      {r.status !== "pending" ? (
        <StatusDot tone={r.status === "approved" ? "ok" : r.status === "rejected" ? "bad" : "none"}>
          {r.status === "approved" ? "Approved" : r.status === "rejected" ? "Rejected" : "Withdrawn"}{r.decision_note ? `: ${r.decision_note}` : ""}</StatusDot>
      ) : r.kind === "reentry" ? (
        <p className="text-ink-500">Re-admit from the exit awards below.</p>
      ) : r.can_decide ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block w-72"><span className="t-label mb-1.5 block">Note (needed to reject)</span><Input value={note} onChange={(e) => setNote(e.target.value)} /></label>
          {r.kind === "exit" && <label className="flex items-center gap-1.5 pb-2 text-[13px]"><input type="checkbox" checked={dues} onChange={(e) => setDues(e.target.checked)} />Approve even with open dues (head only)</label>}
          <Button size="sm" disabled={pending} onClick={() => onDecide(true, note, dues)}>Approve</Button>
          <Button size="sm" variant="ghost" disabled={pending || !note.trim()} onClick={() => onDecide(false, note, false)}>Reject</Button>
        </div>
      ) : <p className="text-ink-500">Waiting for {r.kind === "exit" ? "the office" : "the HoD or the office"}.</p>}
    </div>
  );
}

function AwardRow({ a, admin, years, pending, onReenter }: { a: NepAward; admin: boolean; years: Opt[]; pending: boolean; onReenter: (section: number, year: number, note: string) => void }) {
  const [open, setOpen] = useState(false);
  const [secs, setSecs] = useState<{ id: number; label: string; year_no: number }[] | null>(null);
  const [sec, setSec] = useState(0);
  const [yr, setYr] = useState(0);
  const [note, setNote] = useState("");
  const [loading, start] = useTransition();
  const openForm = () => { setOpen(true); start(async () => { const r = await loadNepRules(a.programme_id); if (r.ok) { const s = r.sections.filter((x) => x.year_no === a.year_no + 1); setSecs(s); setSec(s[0]?.id ?? 0); } }); };
  return (
    <div className="space-y-2 border-b border-hair pb-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span><span className="font-medium">{a.full_name}</span> <span className="text-ink-500">{a.admission_no}, {a.programme_code}</span>: {a.title}, {num(a.credits)} credits{a.cgpa != null ? `, CGPA ${a.cgpa}` : ""}, {day(a.awarded_on)}</span>
        {a.reentered_at ? <StatusDot tone="ok">Came back {day(a.reentered_at)}</StatusDot>
          : admin && !open ? <Button size="sm" variant="subtle" disabled={pending} onClick={openForm}>Re-admit</Button>
          : a.reentry_until ? <span className="text-ink-500">May come back until {day(a.reentry_until)}</span> : null}
      </div>
      {open && !a.reentered_at && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="block w-56"><span className="t-label mb-1.5 block">Section in year {a.year_no + 1}<Req /></span>
            <Select required value={sec} onChange={(e) => setSec(Number(e.target.value))}>
              {loading && <option value={0}>Loading</option>}
              {!loading && !secs?.length && <option value={0}>No section in year {a.year_no + 1}</option>}
              {secs?.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select></label>
          <label className="block w-44"><span className="t-label mb-1.5 block">Comes back in<Req /></span>
            <Select required value={yr} onChange={(e) => setYr(Number(e.target.value))}><option value={0}>Choose</option>{years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}</Select></label>
          <label className="block w-60"><span className="t-label mb-1.5 block">Note</span><Input value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <Button size="sm" disabled={pending || !sec || !yr} onClick={() => onReenter(sec, yr, note)}>Re-admit</Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          {a.reentry_until && <span className="pb-2 text-[12px] text-ink-500">Open until {day(a.reentry_until)}</span>}
        </div>
      )}
    </div>
  );
}

function RecordExit({ pending, onSave }: { pending: boolean; onSave: (x: { admissionNo: string; year: number; note: string; confirmDues: boolean }) => void }) {
  const [adm, setAdm] = useState("");
  const [year, setYear] = useState(1);
  const [note, setNote] = useState("");
  const [dues, setDues] = useState(false);
  return (
    <div className="space-y-2 border-t border-hair pt-3">
      <div className="t-label">Record an exit for a student who did not apply here</div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block w-40"><span className="t-label mb-1.5 block">Admission no<Req /></span><Input required value={adm} onChange={(e) => setAdm(e.target.value)} /></label>
        <label className="block w-36"><span className="t-label mb-1.5 block">After year<Req /></span>
          <Select required value={year} onChange={(e) => setYear(Number(e.target.value))}>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>{y}</option>)}</Select></label>
        <label className="block w-60"><span className="t-label mb-1.5 block">Note</span><Input value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <label className="flex items-center gap-1.5 pb-2 text-[13px]"><input type="checkbox" checked={dues} onChange={(e) => setDues(e.target.checked)} />Even with open dues (head only)</label>
        <Button size="sm" variant="subtle" disabled={pending || !adm.trim()} onClick={() => { onSave({ admissionNo: adm, year, note, confirmDues: dues }); setAdm(""); setNote(""); }}>Record exit</Button>
      </div>
    </div>
  );
}

// ---------- programme rules (graduation admins) ----------
function Rules({ programmes, courses, say }: { programmes: Opt[]; courses: Opt[]; say: (r: Res) => void }) {
  const [prog, setProg] = useState<number>(programmes[0]?.id ?? 0);
  const [data, setData] = useState<NepRules | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { if (prog) start(async () => { const r = await loadNepRules(prog); if (r.ok) { setData(r); setError(null); } else setError(r.error); }); }, [prog]);
  const act = (f: () => Promise<Res>) => start(async () => { const r = await f(); say(r); const x = await loadNepRules(prog); if (x.ok) setData(x); });
  if (!programmes.length) return <Note>Add programmes first (Settings, Programmes and courses).</Note>;
  return (
    <>
      <label className="block max-w-md"><span className="t-label mb-1.5 block">Programme<Req /></span>
        <Select required value={prog} onChange={(e) => setProg(Number(e.target.value))}>{programmes.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></label>
      {error && <Note tone="bad">{error}</Note>}
      {data && (
        <>
          <SettingForm key={prog} s={data.setting} pending={pending} onSave={(x) => act(() => saveNepSetting(prog, x))} />
          {data.setting.exits_on && (
            <Card><CardHeader title="Exits with an award" /><CardBody className="space-y-3 text-[13.5px]">
              <p className="text-ink-500">Usually a certificate after year 1, a diploma after year 2 and the degree after year 3 of a 4-year programme. The exit course is often a 4-credit vocational course or summer internship.</p>
              {data.levels.map((l) => (
                <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-hair pb-2">
                  <span>After year {l.year_no}: <span className="font-medium">{l.title}</span>, {num(l.min_credits)} credits{l.exit_course_id ? `, exit course ${courses.find((c) => c.id === l.exit_course_id)?.label ?? ""}` : ""}</span>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => removeExitLevel(l.id))}>Remove</Button>
                </div>
              ))}
              <LevelAdd courses={courses} pending={pending} onAdd={(x) => act(() => saveExitLevel(prog, x))} />
            </CardBody></Card>
          )}
          <Card><CardHeader title="Minors (all programmes)" /><CardBody className="space-y-3 text-[13.5px]">
            <p className="text-ink-500">A minor is a set of another department&apos;s courses. Students of a programme with minors switched on choose one; it is not offered to the minor&apos;s own department.</p>
            {data.minors.map((m) => <MinorRow key={m.id} m={m} courses={courses} departments={data.departments} pending={pending}
              onSave={(x) => act(() => saveMinor(x))} onCourse={(c, on) => act(() => setMinorCourse(m.id, c, on))} />)}
            {!data.minors.length && <p className="text-ink-500">No minors yet.</p>}
            <MinorAdd departments={data.departments} pending={pending} onAdd={(x) => act(() => saveMinor(x))} />
          </CardBody></Card>
        </>
      )}
    </>
  );
}

function YesNo({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="block w-56"><span className="t-label mb-1.5 block">{label}</span>
      <Select value={value ? "yes" : "no"} onChange={(e) => onChange(e.target.value === "yes")}><option value="no">No</option><option value="yes">Yes</option></Select></label>
  );
}
function Num({ label, value, onChange, required }: { label: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  return <label className="block w-44"><span className="t-label mb-1.5 block">{label}{required && <Req />}</span><Input required={required} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}

function SettingForm({ s, pending, onSave }: { s: NepSetting; pending: boolean; onSave: (x: Partial<NepSetting>) => void }) {
  const [v, setV] = useState({ ...s });
  const [t, setT] = useState({ minor_credits: String(s.minor_credits), minor_from_semester: String(s.minor_from_semester), honours_min_cgpa: s.honours_min_cgpa == null ? "" : String(s.honours_min_cgpa),
    research_min_cgpa: String(s.research_min_cgpa), research_credits: String(s.research_credits), gate_semester: String(s.gate_semester), reentry_years: String(s.reentry_years), research_title: s.research_title ?? "" });
  const set = (k: keyof typeof t) => (x: string) => setT({ ...t, [k]: x });
  const n = (x: string) => Number(x);
  const bad = [t.minor_credits, t.minor_from_semester, t.research_min_cgpa, t.research_credits, t.gate_semester, t.reentry_years].some((x) => x.trim() === "" || !Number.isFinite(n(x)))
    || (t.honours_min_cgpa.trim() !== "" && !Number.isFinite(n(t.honours_min_cgpa)));
  const save = () => onSave({ minor_on: v.minor_on, honours_on: v.honours_on, research_on: v.research_on, exits_on: v.exits_on,
    minor_credits: n(t.minor_credits), minor_from_semester: n(t.minor_from_semester), honours_min_cgpa: t.honours_min_cgpa.trim() === "" ? null : n(t.honours_min_cgpa),
    research_min_cgpa: n(t.research_min_cgpa), research_credits: n(t.research_credits), gate_semester: n(t.gate_semester), reentry_years: n(t.reentry_years),
    research_title: t.research_title.trim() || null });
  return (
    <Card><CardHeader title="Options for this programme" /><CardBody className="space-y-4 text-[13.5px]">
      <div className="space-y-2">
        <div className="flex flex-wrap gap-4"><YesNo label="Minor" value={v.minor_on} onChange={(x) => setV({ ...v, minor_on: x })} />
          {v.minor_on && <><Num label="Minor credits" value={t.minor_credits} onChange={set("minor_credits")} required /><Num label="Chosen from semester" value={t.minor_from_semester} onChange={set("minor_from_semester")} required /></>}</div>
        {v.minor_on && <p className="text-[12px] text-ink-500">With the credits met, the degree reads &quot;with Minor in&quot; the minor. Not met: the degree without it.</p>}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-4"><YesNo label="Honours needs an application" value={v.honours_on} onChange={(x) => setV({ ...v, honours_on: x })} />
          <YesNo label="Honours with research" value={v.research_on} onChange={(x) => setV({ ...v, research_on: x })} />
          {(v.honours_on || v.research_on) && <Num label="CGPA checked after semester" value={t.gate_semester} onChange={set("gate_semester")} required />}
          {v.honours_on && <Num label="Honours: CGPA at least" value={t.honours_min_cgpa} onChange={set("honours_min_cgpa")} />}</div>
        {v.research_on && (
          <div className="flex flex-wrap gap-4">
            <label className="block w-80"><span className="t-label mb-1.5 block">Degree title with research</span><Input value={t.research_title} onChange={(e) => set("research_title")(e.target.value)} placeholder="B.Sc. (Honours with Research) Physics" /></label>
            <Num label="Research: CGPA at least" value={t.research_min_cgpa} onChange={set("research_min_cgpa")} required />
            <Num label="Research project credits" value={t.research_credits} onChange={set("research_credits")} required />
          </div>
        )}
        {(v.honours_on || v.research_on) && <p className="text-[12px] text-ink-500">The degree title and total credits for honours are the graduation rules (Rules tab). Research project credits are passed courses of type project.
          {v.honours_on ? " Students without an approved application are not eligible for the final award; they can exit with an award." : ""}</p>}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-4"><YesNo label="Exits with an award" value={v.exits_on} onChange={(x) => setV({ ...v, exits_on: x })} />
          {v.exits_on && <Num label="May come back within (years)" value={t.reentry_years} onChange={set("reentry_years")} required />}</div>
      </div>
      <Button size="sm" disabled={pending || bad} onClick={save}>Save options</Button>
    </CardBody></Card>
  );
}

function LevelAdd({ courses, pending, onAdd }: { courses: Opt[]; pending: boolean; onAdd: (x: { year: number; title: string; minCredits: string; courseId: number | null }) => void }) {
  const [year, setYear] = useState(1);
  const [title, setTitle] = useState("");
  const [credits, setCredits] = useState("");
  const [course, setCourse] = useState(0);
  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
      <label className="block w-28"><span className="t-label mb-1.5 block">After year<Req /></span>
        <Select required value={year} onChange={(e) => setYear(Number(e.target.value))}>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>{y}</option>)}</Select></label>
      <label className="block w-72"><span className="t-label mb-1.5 block">Award<Req /></span><Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`UG ${AWARD_WORD[year] ?? "award"} in Physics`} /></label>
      <label className="block w-32"><span className="t-label mb-1.5 block">Credits needed<Req /></span><Input required inputMode="decimal" value={credits} onChange={(e) => setCredits(e.target.value)} /></label>
      <label className="block w-72"><span className="t-label mb-1.5 block">Exit course</span>
        <Select value={course} onChange={(e) => setCourse(Number(e.target.value))}><option value={0}>None</option>{courses.slice(0, 2000).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select></label>
      <Button size="sm" variant="subtle" disabled={pending || !title.trim() || !credits.trim()} onClick={() => { onAdd({ year, title, minCredits: credits, courseId: course || null }); setTitle(""); setCredits(""); setCourse(0); }}>Save</Button>
    </div>
  );
}

function MinorRow({ m, courses, departments, pending, onSave, onCourse }: { m: NepRules["minors"][number]; courses: Opt[]; departments: { id: number; name: string }[]; pending: boolean;
  onSave: (x: { id: number; name: string; departmentId: number | null; active: boolean }) => void; onCourse: (course: number, on: boolean) => void }) {
  const [course, setCourse] = useState(0);
  return (
    <div className="space-y-2 border-b border-hair pb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span><span className="font-medium">{m.name}</span> <span className="text-ink-500">{departments.find((d) => d.id === m.department_id)?.name ?? "No department"}</span></span>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => onSave({ id: m.id, name: m.name, departmentId: m.department_id, active: !m.active })}>{m.active ? "Stop offering" : "Offer again"}</Button>
      </div>
      {!m.active && <StatusDot tone="none">Not offered</StatusDot>}
      <div className="flex flex-wrap gap-2">
        {m.courses.map((c) => (
          <span key={c.course_id} className="inline-flex items-center gap-1 rounded-sm border border-hair px-2 py-0.5 text-[12.5px]">{c.code} {c.name}
            <button aria-label={`Remove ${c.code}`} className="text-ink-500 hover:text-ink-900" disabled={pending} onClick={() => onCourse(c.course_id, false)}>×</button></span>
        ))}
        {!m.courses.length && <span className="text-ink-500">No courses yet: not offered until it has some.</span>}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Select aria-label="Course" className="w-72" value={course} onChange={(e) => setCourse(Number(e.target.value))}><option value={0}>Add a course</option>
          {courses.slice(0, 2000).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</Select>
        <Button size="sm" variant="subtle" disabled={pending || !course} onClick={() => { onCourse(course, true); setCourse(0); }}>Add</Button>
      </div>
    </div>
  );
}

function MinorAdd({ departments, pending, onAdd }: { departments: { id: number; name: string }[]; pending: boolean; onAdd: (x: { id: null; name: string; departmentId: number | null; active: boolean }) => void }) {
  const [name, setName] = useState("");
  const [dept, setDept] = useState(0);
  return (
    <div className="flex flex-wrap items-end gap-2 border-t border-hair pt-3">
      <label className="block w-60"><span className="t-label mb-1.5 block">New minor<Req /></span><Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Economics" /></label>
      <label className="block w-60"><span className="t-label mb-1.5 block">Offered by</span>
        <Select value={dept} onChange={(e) => setDept(Number(e.target.value))}><option value={0}>No department</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></label>
      <Button size="sm" variant="subtle" disabled={pending || !name.trim()} onClick={() => { onAdd({ id: null, name, departmentId: dept || null, active: true }); setName(""); }}>Add minor</Button>
    </div>
  );
}
