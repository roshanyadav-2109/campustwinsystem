"use client";
// Making a whole week at once, in five steps: how many periods each subject needs, lessons taught together or split, when teachers
// are not available, the rules of the day, and then the timetable itself, which is looked at, changed and saved in one go.
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { solveTimetable, type SolverInput, type SolverResult, type SolverCell, type SolverFixed } from "@/lib/timetable-solver";
import { saveLoads, copyLoads, saveUnavailable, saveRules, saveShape, saveGroup, deleteGroup, saveGenerated, saveConsecutive, saveDraft, deleteDraft, type SaveRow } from "@/app/dashboard/schedule/generate/actions";
import { DAYS, fmtTime } from "@/components/schedule/shared";
import { downloadPdf, downloadPdfBook } from "@/lib/pdf";
import { timetablePdf } from "@/components/schedule/print";
import { randomSeed } from "@/lib/clock";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { Records, type RecordRow } from "@/components/student/record-list";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Card, Empty, Filter, FilterBar, Fld, IconBtn, Input, Note as Said, Select } from "@/ui/parts";
import { Bar, Checkbox, Choices, ConfirmDialog, FactsRow, FactsTable, Icon, Insight, InsightRow, MarkCell, SidePanel } from "@/ui/kit";

export type GenData = {
  /** hours a week from the curriculum, by subject; empty in schools */ hours: Record<number, { taught: number; lab: number }>;
  yearId: number; yearName: string;
  periods: { no: number; label: string; isBreak: boolean; start: string }[];
  classes: { id: number; name: string; subjects: { id: number; name: string; code: string }[] }[];
  sections: { id: number; label: string; classId: number }[];
  teachers: { id: number; name: string }[];
  loads: { class_id: number; subject_id: number; periods: number; double_period: boolean; max_per_day: number | null; room: string | null }[];
  allotments: { section_id: number; subject_id: number; staff_id: number; is_class_teacher: boolean; component?: string | null; batch?: string | null }[];
  unavailable: { staff_id: number; day_of_week: number; period_no: number }[];
  slots: { id: number; section_id: number; day_of_week: number; period_no: number; subject_id: number | null; staff_id: number | null; room: string | null; group_id: number | null; extra: { subject_id: number; staff_id: number | null }[] | null }[];
  groups: { id: number; label: string; sectionIds: number[]; periods: number; double: boolean; maxPerDay: number | null; room: string | null; items: { subjectId: number; staffId: number | null }[] }[];
  rules: { days: number[]; teacherMaxDay: number; maxConsecutive: number; classTeacherFirst: boolean; dayPeriods: Record<number, number>; blocked: { day: number; period: number }[] };
  drafts: { id: number; name: string; section_ids: number[]; rows: SaveRow[]; created_at: string }[];
};
type Tab = "loads" | "groups" | "teachers" | "rules" | "make";
type Msg = { ok: boolean; text: string } | null;
type Answer = { ok: true; message: string } | { ok: false; error: string };
const answer = (r: Answer): Msg => (r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
const Note = ({ m }: { m: Msg }) => (m ? <Said ok={m.ok}>{m.text}</Said> : null);
const num = (v: string) => (v.trim() === "" ? null : Number(v));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const teacherOptions = (data: GenData) => data.teachers.map((t) => ({ value: String(t.id), label: t.name }));

export function TimetableGenerator({ data, canEdit }: { data: GenData; canEdit: boolean }) {
  const [tab, setTab] = useState<Tab>("loads");
  const [dirty, setDirty] = useState(false);
  const [next, setNext] = useState<Tab | null>(null);
  const go = (t: Tab) => { setDirty(false); setNext(null); setTab(t); };
  const part = { data, canEdit, onDirty: setDirty };
  return (
    <div>
      <UnsavedGuard dirty={dirty} what="timetable settings" />
      <div className="mb-5"><Choices label="Step" value={tab} onChange={([v]) => (dirty ? setNext(v as Tab) : go(v as Tab))}
        options={[{ value: "loads", label: "1. Periods a week" }, { value: "groups", label: "2. Combined or split" }, { value: "teachers", label: "3. Teachers not free" }, { value: "rules", label: "4. Rules of the day" }, { value: "make", label: "5. Make it" }]} /></div>
      {tab === "loads" && <Loads {...part} />}
      {tab === "groups" && <Groups data={data} canEdit={canEdit} />}
      {tab === "teachers" && <Availability {...part} />}
      {tab === "rules" && <Rules {...part} />}
      {tab === "make" && <Make data={data} canEdit={canEdit} />}
      <Leave open={!!next} onStay={() => setNext(null)} onLeave={() => next && go(next)} />
    </div>
  );
}
const Leave = ({ open, onStay, onLeave }: { open: boolean; onStay: () => void; onLeave: () => void }) => (
  <ConfirmDialog open={open} onClose={onStay} onConfirm={onLeave} title="Leave without saving?" confirm="Leave without saving" keep="Stay">You haven&apos;t saved your changes</ConfirmDialog>
);
type Part = { data: GenData; canEdit: boolean; onDirty: (dirty: boolean) => void };
/** Stays in view while something is changed; after saving it only says so. */
function SaveBar({ dirty, pending, msg, onSave }: { dirty: boolean; pending: boolean; msg: Msg; onSave: () => void }) {
  if (!dirty) return msg ? <div className="mt-5"><Note m={msg} /></div> : null;
  return <div className={`kc-save ${tb.save}`}><p>Changes not saved</p><Note m={msg} /><Btn kind="primary" disabled={pending} onClick={onSave}>{pending ? "Saving…" : "Save"}</Btn></div>;
}

const teachingPerWeek = (data: GenData) => {
  const teaching = data.periods.filter((p) => !p.isBreak);
  const blocked = new Set(data.rules.blocked.map((b) => `${b.day}|${b.period}`));
  return data.rules.days.reduce((a, d) => a + teaching.filter((p, i) => !blocked.has(`${d}|${p.no}`) && (data.rules.dayPeriods[d] == null || i < data.rules.dayPeriods[d])).length, 0);
};

type LoadRow = { periods: string; double: boolean; max: string; room: string };
function Loads({ data, canEdit, onDirty }: Part) {
  const rowsFor = (id: number): Record<number, LoadRow> => Object.fromEntries((data.classes.find((c) => c.id === id)?.subjects ?? []).map((s) => {
    const l = data.loads.find((x) => x.class_id === id && x.subject_id === s.id);
    return [s.id, { periods: l ? String(l.periods) : "", double: !!l?.double_period, max: l?.max_per_day ? String(l.max_per_day) : "", room: l?.room ?? "" }];
  }));
  const [classId, setClassId] = useState(data.classes[0]?.id ?? 0);
  const [rows, setRows] = useState<Record<number, LoadRow>>(() => rowsFor(data.classes[0]?.id ?? 0));
  const [dirty, setD] = useState(false);
  const [next, setNext] = useState<number | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyTo, setCopyTo] = useState<string[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const mark = (d: boolean) => { setD(d); onDirty(d); };
  const cls = data.classes.find((c) => c.id === classId);
  const capacity = teachingPerWeek(data);
  const inGroups = data.groups.filter((g) => g.sectionIds.some((s) => data.sections.find((x) => x.id === s)?.classId === classId)).reduce((a, g) => a + g.periods, 0);
  const total = Object.values(rows).reduce((a, r) => a + (Number(r.periods) || 0), 0) + inGroups;
  const open = (id: number) => { setClassId(id); setRows(rowsFor(id)); setMsg(null); setCopyTo([]); setNext(null); mark(false); };
  const save = () => cls && start(async () => {
    const out = cls.subjects.map((s) => ({ subjectId: s.id, periods: Number(rows[s.id]?.periods || 0), double: !!rows[s.id]?.double, maxPerDay: num(rows[s.id]?.max ?? ""), room: rows[s.id]?.room || null }));
    if (out.some((o) => Number.isNaN(o.periods) || (o.maxPerDay != null && Number.isNaN(o.maxPerDay)))) { setMsg({ ok: false, text: "Use whole numbers." }); return; }
    const r = await saveLoads(data.yearId, classId, out); setMsg(answer(r)); if (r.ok) { mark(false); router.refresh(); }
  });
  const fromCourses = cls?.subjects.some((s) => data.hours[s.id]) ?? false;
  const fill = () => { if (!cls) return; setMsg(null); mark(true); setRows(Object.fromEntries(cls.subjects.map((s) => {
    const h = data.hours[s.id], was = rows[s.id] ?? { periods: "", double: false, max: "", room: "" };
    return [s.id, h && h.taught + h.lab > 0 ? { ...was, periods: String(h.taught + h.lab), double: h.taught === 0 && h.lab >= 2 } : was];
  }))); };
  if (!cls) return <Empty art="no-students" icon="classes" title="No classes yet" />;
  return (
    <section aria-label="Periods a week">
      <FilterBar right={canEdit && cls.subjects.length > 0 && <div className="flex gap-2">{fromCourses && <Btn size={28} onClick={fill}>Fill from course hours</Btn>}{data.classes.length > 1 && <Btn size={28} disabled={dirty} title={dirty ? "Save first" : undefined} onClick={() => { setMsg(null); setCopying(true); }}>Copy to other classes</Btn>}</div>}>
        <Filter label="Class" value={String(classId)} onChange={(v) => (dirty ? setNext(Number(v)) : open(Number(v)))} options={data.classes.map((c) => ({ value: String(c.id), label: c.name }))} />
      </FilterBar>
      <FactsRow facts={[["Periods set", <span key="t" className={total > capacity ? "text-[var(--k-alert)]" : ""}>{total}</span>], ["Periods in the week", capacity], ["Too many", total > capacity ? total - capacity : null], ["In combined or split lessons", inGroups || null]]} />
      {!cls.subjects.length ? <Empty icon="classes" title="This class has no subjects yet. Add them in Settings, Classes and subjects" /> : (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>Subject</th><th className="w-[150px]">Periods a week</th><th className="w-[150px]">Most in a day</th><th className="w-[150px] text-center">Double periods</th><th className="w-[260px]">Room or lab</th></tr></thead>
          <tbody>{cls.subjects.map((s) => {
            const r = rows[s.id] ?? { periods: "", double: false, max: "", room: "" };
            const set = (x: Partial<LoadRow>) => { setRows({ ...rows, [s.id]: { ...r, ...x } }); setMsg(null); mark(true); };
            return (
              <tr key={s.id}>
                <th scope="row">{s.name}</th>
                <td className="kc-mkc"><MarkCell label={`${s.name}: periods a week`} inputMode="numeric" readOnly={!canEdit} value={r.periods} onChange={(e) => set({ periods: e.target.value })} /></td>
                <td className="kc-mkc"><MarkCell label={`${s.name}: most in a day`} inputMode="numeric" readOnly={!canEdit} hint="Empty: decided for you" value={r.max} onChange={(e) => set({ max: e.target.value })} /></td>
                <td className="text-center"><input type="checkbox" aria-label={`${s.name}: double periods`} disabled={!canEdit} checked={r.double} onChange={(e) => set({ double: e.target.checked })} /></td>
                <td className="kc-mkc"><MarkCell label={`${s.name}: room or lab`} inputMode="text" className="text-left" readOnly={!canEdit} maxLength={40} hint="Holds one class at a time" value={r.room} onChange={(e) => set({ room: e.target.value })} /></td>
              </tr>);
          })}</tbody>
        </table>
      )}
      <SaveBar dirty={dirty} pending={pending} msg={copying ? null : msg} onSave={save} />
      <SidePanel open={copying} onClose={() => { setCopying(false); setMsg(null); }} title={`Copy the periods of ${cls.name}`}>
        <div className="flex flex-col gap-5">
          <Choices many label="Copy to" value={copyTo} onChange={setCopyTo} options={data.classes.filter((c) => c.id !== classId).map((c) => ({ value: String(c.id), label: c.name }))} />
          <Btn kind="primary" className="self-start" disabled={pending || !copyTo.length} onClick={() => start(async () => { const r = await copyLoads(data.yearId, classId, copyTo.map(Number)); setMsg(answer(r)); if (r.ok) { setCopyTo([]); router.refresh(); } })}>{copyTo.length ? `Copy to ${copyTo.length} ${copyTo.length === 1 ? "class" : "classes"}` : "Copy"}</Btn>
          <Note m={msg} />
        </div>
      </SidePanel>
      <Leave open={next !== null} onStay={() => setNext(null)} onLeave={() => next !== null && open(next)} />
    </section>
  );
}

type GroupDraft = { id: number | null; label: string; sectionIds: number[]; periods: string; double: boolean; max: string; room: string; items: { subjectId: number; staffId: number | null }[] };
const NEW_GROUP: GroupDraft = { id: null, label: "", sectionIds: [], periods: "", double: false, max: "", room: "", items: [] };
function Groups({ data, canEdit }: { data: GenData; canEdit: boolean }) {
  const [adding, setAdding] = useState(false);
  const subjects = useMemo(() => { const m = new Map<number, string>(); for (const c of data.classes) for (const s of c.subjects) m.set(s.id, s.name); return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)); }, [data.classes]);
  const subjName = new Map(subjects.map((s) => [s.id, s.name]));
  const tName = new Map(data.teachers.map((t) => [t.id, t.name]));
  const secLabel = new Map(data.sections.map((s) => [s.id, s.label]));
  const rows = data.groups.map((g): RecordRow => {
    const who = g.items.map((i) => `${subjName.get(i.subjectId) ?? "Subject"}${i.staffId ? `, ${tName.get(i.staffId) ?? ""}` : ""}`), secs = g.sectionIds.map((s) => secLabel.get(s)).join(", ");
    return { id: g.id, name: g.label, cells: [g.label, g.items.length > 1 ? "Split" : "Combined", secs, who.map((w) => <span key={w} className="block">{w}</span>), g.periods, g.double ? "Yes" : "", g.room ?? ""],
      body: canEdit ? <GroupForm key={g.id} data={data} subjects={subjects} first={{ id: g.id, label: g.label, sectionIds: g.sectionIds, periods: String(g.periods), double: g.double, max: g.maxPerDay ? String(g.maxPerDay) : "", room: g.room ?? "", items: g.items }} />
        : <FactsTable facts={[["Sections", secs], ["Subjects", who.join("; ")], ["Periods a week", g.periods], ["Most in a day", g.maxPerDay], ["Room", g.room]]} /> };
  });
  return (
    <section aria-label="Combined and split lessons">
      <Records label="Combined and split lessons" none="No lessons are combined or split." rows={rows}
        right={canEdit && <Btn kind="primary" icon="new" onClick={() => setAdding(true)}>Add a lesson</Btn>}
        columns={[{ label: "Lesson", width: "16%" }, { label: "Kind", width: "10%" }, { label: "Sections", width: "20%" }, { label: "Subjects and teachers" }, { label: "Periods a week", align: "right", width: "130px" }, { label: "Double periods", width: "130px", wide: true }, { label: "Room", width: "12%", wide: true }]} />
      <SidePanel open={adding} onClose={() => setAdding(false)} title="Add a combined or split lesson"><GroupForm data={data} subjects={subjects} first={NEW_GROUP} /></SidePanel>
    </section>
  );
}

function GroupForm({ data, subjects, first }: { data: GenData; subjects: { id: number; name: string }[]; first: GroupDraft }) {
  const [d, setD] = useState<GroupDraft>(first);
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const put = (x: Partial<GroupDraft>) => { setMsg(null); setD({ ...d, ...x }); };
  const item = (i: number, x: Partial<GroupDraft["items"][number]>) => put({ items: d.items.map((y, j) => (j === i ? { ...y, ...x } : y)) });
  const save = () => start(async () => {
    const r = await saveGroup(data.yearId, { id: d.id, label: d.label, sectionIds: d.sectionIds, periods: Number(d.periods), double: d.double, maxPerDay: num(d.max), room: d.room || null, items: d.items });
    setMsg(answer(r)); if (r.ok) { if (!d.id) setD(NEW_GROUP); router.refresh(); }
  });
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Fld label="Name" htmlFor="gr-name"><Input id="gr-name" required placeholder="Second language" value={d.label} onChange={(e) => put({ label: e.target.value })} /></Fld>
      <Fld label="Sections taught together"><Choices many label="Sections taught together" value={d.sectionIds.map(String)} onChange={(v) => put({ sectionIds: v.map(Number) })} options={data.sections.map((s) => ({ value: String(s.id), label: s.label }))} /></Fld>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-[15.5px] font-semibold">Subjects at the same time</legend>
        {d.items.map((it, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_40px] items-end gap-2">
            <Fld label="Subject" htmlFor={`gr-s${i}`}><Select id={`gr-s${i}`} required value={it.subjectId} onChange={(e) => item(i, { subjectId: Number(e.target.value) })}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Fld>
            <Fld label="Teacher" htmlFor={`gr-t${i}`}><Select id={`gr-t${i}`} value={it.staffId ?? ""} onChange={(e) => item(i, { staffId: e.target.value ? Number(e.target.value) : null })}><option value="">No teacher yet</option>{data.teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Fld>
            <IconBtn icon="trash" label={`Remove subject ${i + 1}`} onClick={() => put({ items: d.items.filter((_, j) => j !== i) })} />
          </div>
        ))}
        <Btn size={28} icon="new" className="self-start" disabled={!subjects.length} onClick={() => put({ items: [...d.items, { subjectId: subjects[0].id, staffId: null }] })}>{d.items.length ? "Another subject" : "Add a subject"}</Btn>
      </fieldset>
      <div className="grid grid-cols-2 items-end gap-3">
        <Fld label="Periods a week" htmlFor="gr-n"><Input id="gr-n" required inputMode="numeric" value={d.periods} onChange={(e) => put({ periods: e.target.value })} /></Fld>
        <Fld label="Most in a day" htmlFor="gr-m"><Input id="gr-m" inputMode="numeric" value={d.max} onChange={(e) => put({ max: e.target.value })} /></Fld>
      </div>
      <Fld label="Room" htmlFor="gr-r"><Input id="gr-r" value={d.room} onChange={(e) => put({ room: e.target.value })} /></Fld>
      <Checkbox label="Double periods" checked={d.double} onChange={(e) => put({ double: e.target.checked })} />
      <div className="flex flex-wrap gap-2">
        <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving…" : "Save"}</Btn>
        {d.id && <Btn kind="danger" icon="trash" disabled={pending} onClick={() => setAsking(true)}>Remove</Btn>}
      </div>
      <Note m={msg} />
      {d.id && <ConfirmDialog open={asking} onClose={() => setAsking(false)} busy={pending} title={`Remove ${first.label}?`} confirm="Remove lesson" onConfirm={() => start(async () => { const r = await deleteGroup(d.id!); setAsking(false); setMsg(answer(r)); router.refresh(); })} />}
    </form>
  );
}

function Availability({ data, canEdit, onDirty }: Part) {
  const of = (id: number) => new Set(data.unavailable.filter((u) => u.staff_id === id).map((u) => `${u.day_of_week}-${u.period_no}`));
  const [staffId, setStaffId] = useState(data.teachers[0]?.id ?? 0);
  const [off, setOff] = useState<Set<string>>(() => of(data.teachers[0]?.id ?? 0));
  const [dirty, setD] = useState(false);
  const [next, setNext] = useState<number | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const mark = (d: boolean) => { setD(d); onDirty(d); };
  const open = (id: number) => { setStaffId(id); setOff(of(id)); setMsg(null); setNext(null); mark(false); };
  const save = () => start(async () => {
    const cells = [...off].map((k) => { const [d, p] = k.split("-").map(Number); return { day: d, period: p }; });
    const r = await saveUnavailable(staffId, cells); setMsg(answer(r)); if (r.ok) { mark(false); router.refresh(); }
  });
  if (!data.teachers.length) return <Empty art="no-staff" icon="staff" title="No teachers yet" />;
  return (
    <section aria-label="Periods a teacher can't take">
      <FilterBar><Filter label="Teacher" value={String(staffId)} onChange={(v) => (dirty ? setNext(Number(v)) : open(Number(v)))} options={teacherOptions(data)} /></FilterBar>
      <PeriodGrid data={data} days={DAYS.filter((d) => data.rules.days.includes(d.n))} isOn={(d, p) => off.has(`${d}-${p}`)} word="Not free" disabled={!canEdit}
        toggle={(d, p) => { const n = new Set(off), k = `${d}-${p}`; if (!n.delete(k)) n.add(k); setOff(n); setMsg(null); mark(true); }} />
      <SaveBar dirty={dirty} pending={pending} msg={msg} onSave={save} />
      <Leave open={next !== null} onStay={() => setNext(null)} onLeave={() => next !== null && open(next)} />
    </section>
  );
}

/** The teaching periods of a week, each one pressed to mark it. */
function PeriodGrid({ data, days, isOn, toggle, word, disabled, top }: { data: GenData; days: readonly { n: number; long: string }[]; isOn: (d: number, p: number) => boolean; toggle: (d: number, p: number) => void; word: string; disabled: boolean; top?: React.ReactNode }) {
  return (
    <div className="overflow-x-auto"><table className="kc-dense w-full table-fixed text-left max-lg:min-w-[640px]">
      <thead><tr><th scope="col" className="w-[150px]">Period</th>{days.map((d) => <th key={d.n} scope="col">{d.long}</th>)}</tr></thead>
      <tbody>{top}{data.periods.filter((p) => !p.isBreak).map((p) => (
        <tr key={p.no}><th scope="row"><span className="block">{p.label || p.no}</span><span className="block text-[12px] font-normal">{fmtTime(p.start)}</span></th>
          {days.map((d) => { const on = isOn(d.n, p.no); return (
            <td key={d.n} className="p-0!"><button type="button" aria-pressed={on} aria-label={`${d.long}, ${p.label || p.no}: ${word}`} disabled={disabled} onClick={() => toggle(d.n, p.no)}
              className={`block min-h-[52px] w-full rounded-none! px-3 text-left ${on ? "bg-[var(--k-on)] font-semibold" : "enabled:hover:bg-[var(--k-onh)]"}`}>{on ? word : ""}</button></td>); })}</tr>
      ))}</tbody>
    </table></div>
  );
}

function Rules({ data, canEdit, onDirty }: Part) {
  const teaching = data.periods.filter((p) => !p.isBreak);
  const [days, setDays] = useState<number[]>(data.rules.days);
  const [max, setMax] = useState(String(data.rules.teacherMaxDay));
  const [ct, setCt] = useState(data.rules.classTeacherFirst);
  const [cons, setCons] = useState(String(data.rules.maxConsecutive));
  const [dp, setDp] = useState<Record<number, string>>(() => Object.fromEntries(Object.entries(data.rules.dayPeriods).map(([k, v]) => [Number(k), String(v)])));
  const [blocked, setBlocked] = useState<Set<string>>(() => new Set(data.rules.blocked.map((b) => `${b.day}-${b.period}`)));
  const [dirty, setD] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const mark = (d: boolean) => { setD(d); onDirty(d); if (d) setMsg(null); };
  const save = () => start(async () => {
    const r1 = await saveRules(days, Number(max), ct);
    if (!r1.ok) { setMsg({ ok: false, text: r1.error }); return; }
    const r0 = await saveConsecutive(Number(cons) || 4);
    if (!r0.ok) { setMsg({ ok: false, text: r0.error }); return; }
    const shape = Object.fromEntries(Object.entries(dp).filter(([, v]) => v.trim() !== "").map(([k, v]) => [Number(k), Number(v)]));
    if (Object.values(shape).some((v) => !Number.isInteger(v) || v < 1 || v > teaching.length)) { setMsg({ ok: false, text: `A day has 1 to ${teaching.length} teaching periods.` }); return; }
    const r2 = await saveShape(shape, [...blocked].map((k) => { const [d, p] = k.split("-").map(Number); return { day: d, period: p }; }));
    setMsg(r2.ok ? { ok: true, text: "Saved" } : { ok: false, text: r2.error }); if (r2.ok) { mark(false); router.refresh(); }
  });
  const open = DAYS.filter((d) => days.includes(d.n));
  return (
    <section aria-label="Rules of the day">
      <div className="mb-6 grid items-start gap-4 lg:grid-cols-2">
        <Card title="Working days"><Choices many label="Working days" disabled={!canEdit} value={days.map(String)} onChange={(v) => { setDays(v.map(Number).sort()); mark(true); }} options={DAYS.map((d) => ({ value: String(d.n), label: d.short }))} /></Card>
        <Card title="A teacher's day">
          <div className="grid max-w-[420px] grid-cols-2 gap-3">
            <Fld label="Most periods in a day" htmlFor="ru-max"><Input id="ru-max" required inputMode="numeric" disabled={!canEdit} value={max} onChange={(e) => { setMax(e.target.value); mark(true); }} /></Fld>
            <Fld label="Most in a row" htmlFor="ru-row"><Input id="ru-row" inputMode="numeric" disabled={!canEdit} value={cons} onChange={(e) => { setCons(e.target.value); mark(true); }} /></Fld>
          </div>
          <Checkbox className="mt-3" label="The class teacher takes the first period where possible" disabled={!canEdit} checked={ct} onChange={(e) => { setCt(e.target.checked); mark(true); }} />
        </Card>
      </div>
      <h2 className="mb-3 text-[15.5px] font-semibold">Shorter days, and periods without lessons</h2>
      <PeriodGrid data={data} days={open} isOn={(d, p) => blocked.has(`${d}-${p}`)} word="No lessons" disabled={!canEdit}
        toggle={(d, p) => { const n = new Set(blocked), k = `${d}-${p}`; if (!n.delete(k)) n.add(k); setBlocked(n); mark(true); }}
        top={<tr><th scope="row">Periods that day</th>{open.map((d) => <td key={d.n} className="kc-mkc"><MarkCell label={`${d.long}: teaching periods`} inputMode="numeric" placeholder={String(teaching.length)} readOnly={!canEdit} value={dp[d.n] ?? ""} onChange={(e) => { setDp({ ...dp, [d.n]: e.target.value }); mark(true); }} /></td>)}</tr>} />
      <SaveBar dirty={dirty} pending={pending} msg={msg} onSave={save} />
    </section>
  );
}

type Result = SolverResult & { sectionIds: number[]; kept: SolverCell[] };
const Warn = ({ children }: { children: React.ReactNode }) => <p className="kc-warn"><Icon name="warning-circle" size={18} /><span>{children}</span></p>;

function Make({ data, canEdit }: { data: GenData; canEdit: boolean }) {
  const [classes, setClasses] = useState<number[]>(data.classes.map((c) => c.id));
  const [keep, setKeep] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [view, setView] = useState<number | null>(null);
  const [locked, setLocked] = useState<Set<string>>(new Set());
  const [pick, setPick] = useState<{ sec: number; d: number; p: number } | null>(null);
  const [mode, setMode] = useState<"swap" | "lock">("swap");
  const [confirm, setConfirm] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [setup, setSetup] = useState(true); // choosing the classes; a result takes its place
  const [panel, setPanel] = useState<"draft" | "left" | null>(null);
  const [gone, setGone] = useState<GenData["drafts"][number] | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const worker = useRef<Worker | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const teaching = data.periods.filter((p) => !p.isBreak).map((p) => p.no);
  const doubleStarts = data.periods.filter((p, i) => !p.isBreak && data.periods[i + 1] && !data.periods[i + 1].isBreak).map((p) => p.no);
  const subjName = useMemo(() => new Map(data.classes.flatMap((c) => c.subjects.map((s) => [s.id, s.code || s.name] as [number, string]))), [data.classes]);
  const subjFull = useMemo(() => new Map(data.classes.flatMap((c) => c.subjects.map((s) => [s.id, s.name] as [number, string]))), [data.classes]);
  const tName = useMemo(() => new Map(data.teachers.map((t) => [t.id, t.name])), [data.teachers]);
  const secLabel = useMemo(() => new Map(data.sections.map((s) => [s.id, s.label])), [data.sections]);
  const groupLabel = useMemo(() => new Map(data.groups.map((g) => [g.id, g.label])), [data.groups]);
  const allot = useMemo(() => {
    // one teacher per section and subject: the whole-subject (or theory) teacher before a lab-batch or practical teacher
    const m = new Map<string, number>(), main = new Set<string>();
    for (const a of data.allotments) if (a.subject_id) {
      const k = `${a.section_id}|${a.subject_id}`, isMain = !a.batch && (!a.component || a.component === "theory");
      if (isMain || (!m.has(k) && !main.has(k))) { m.set(k, a.staff_id); if (isMain) main.add(k); }
    }
    return m;
  }, [data.allotments]);
  const ctOf = useMemo(() => new Map(data.allotments.filter((a) => a.is_class_teacher).map((a) => [a.section_id, a.staff_id])), [data.allotments]);
  // only sections that have something to place
  const gen = data.sections.filter((s) => classes.includes(s.classId) && (data.loads.some((l) => l.class_id === s.classId && l.periods > 0) || data.groups.some((g) => g.sectionIds.includes(s.id))));
  const genIds = new Set(gen.map((s) => s.id));
  const groups = data.groups.filter((g) => g.sectionIds.every((s) => genIds.has(s)));
  const partialGroups = data.groups.filter((g) => g.sectionIds.some((s) => genIds.has(s)) && !g.sectionIds.every((s) => genIds.has(s)));
  const cap = data.rules.days.length * Math.min(teaching.length, data.rules.teacherMaxDay);
  const load = new Map<number, number>();
  for (const s of gen) for (const l of data.loads.filter((x) => x.class_id === s.classId)) { const t = allot.get(`${s.id}|${l.subject_id}`); if (t) load.set(t, (load.get(t) ?? 0) + l.periods); }
  for (const g of groups) for (const i of g.items) if (i.staffId) load.set(i.staffId, (load.get(i.staffId) ?? 0) + g.periods);
  const over = [...load.entries()].filter(([, n]) => n > cap).map(([t, n]) => `${tName.get(t) ?? "A teacher"} (${n})`);
  const noTeacher = gen.flatMap((s) => data.loads.filter((l) => l.class_id === s.classId && l.periods > 0 && !allot.get(`${s.id}|${l.subject_id}`)).map((l) => `${s.label} ${subjFull.get(l.subject_id) ?? ""}`));
  const slotStaff = (x: GenData["slots"][number]) => [x.staff_id, ...(x.extra ?? []).map((e) => e.staff_id)].filter((v): v is number => v != null);

  const input = (fixedExtra: SolverFixed[]): SolverInput => {
    const kept: SolverFixed[] = keep ? data.slots.filter((x) => genIds.has(x.section_id) && x.subject_id != null).map((x) => ({ sectionId: x.section_id, day: x.day_of_week, period: x.period_no, subjectId: x.subject_id, staffIds: slotStaff(x), room: x.room, groupId: x.group_id })) : [];
    const keyed = new Set(fixedExtra.map((f) => `${f.sectionId}|${f.day}|${f.period}`));
    return {
      days: data.rules.days, periods: teaching, doubleStarts, dayPeriods: data.rules.dayPeriods, blocked: data.rules.blocked,
      sections: gen.map((s) => ({ id: s.id, classTeacherId: ctOf.get(s.id) ?? null })),
      loads: gen.flatMap((s) => data.loads.filter((l) => l.class_id === s.classId && l.periods > 0).map((l) => ({ sectionId: s.id, subjectId: l.subject_id, staffId: allot.get(`${s.id}|${l.subject_id}`) ?? null, periods: l.periods, double: l.double_period, maxPerDay: l.max_per_day, room: l.room }))),
      groups: groups.map((g) => ({ id: g.id, sectionIds: g.sectionIds, items: g.items, periods: g.periods, double: g.double, maxPerDay: g.maxPerDay, room: g.room })),
      fixed: [...kept.filter((k) => !keyed.has(`${k.sectionId}|${k.day}|${k.period}`)), ...fixedExtra],
      busy: data.unavailable.map((u) => ({ staffId: u.staff_id, day: u.day_of_week, period: u.period_no })),
      elsewhere: data.slots.filter((x) => !genIds.has(x.section_id)).flatMap((x) => { const st = slotStaff(x); return (st.length ? st : [null]).map((t) => ({ staffId: t, day: x.day_of_week, period: x.period_no, room: x.room })); }),
      teacherMaxDay: data.rules.teacherMaxDay, maxConsecutive: data.rules.maxConsecutive, classTeacherFirst: data.rules.classTeacherFirst, timeMs: 4000, seed: randomSeed(),
    };
  };
  const make = () => {
    setBusy(true); setMsg(null); setConfirm(false);
    // locked cells of the last result stay where they are
    const lockedCells: SolverFixed[] = (result?.cells ?? []).filter((c) => locked.has(`${c.sectionId}|${c.day}|${c.period}`))
      .map((c) => ({ sectionId: c.sectionId, day: c.day, period: c.period, subjectId: c.subjectId, staffIds: [c.staffId, ...c.extras.map((e) => e.staffId)].filter((v): v is number => v != null), room: c.room, groupId: c.groupId }));
    const inp = input(lockedCells);
    const done = (r: SolverResult) => {
      const lockedFull: SolverCell[] = (result?.cells ?? []).filter((c) => locked.has(`${c.sectionId}|${c.day}|${c.period}`));
      const keptCells: SolverCell[] = keep ? data.slots.filter((x) => genIds.has(x.section_id) && x.subject_id != null && !locked.has(`${x.section_id}|${x.day_of_week}|${x.period_no}`))
        .map((x) => ({ sectionId: x.section_id, day: x.day_of_week, period: x.period_no, subjectId: x.subject_id!, staffId: x.staff_id, groupId: x.group_id, room: x.room, extras: (x.extra ?? []).map((e) => ({ subjectId: e.subject_id, staffId: e.staff_id })) })) : [];
      setResult({ ...r, cells: [...r.cells, ...lockedFull], sectionIds: gen.map((s) => s.id), kept: keptCells });
      setView((v) => (v != null && genIds.has(v) ? v : gen[0]?.id ?? null)); setSetup(false); setPick(null); setBusy(false); worker.current = null;
    };
    try {
      const w = new Worker(new URL("../../lib/timetable-worker.ts", import.meta.url));
      worker.current = w;
      w.onmessage = (e) => { done(e.data as SolverResult); w.terminate(); };
      w.onerror = () => { w.terminate(); setTimeout(() => done(solveTimetable(inp)), 20); };
      w.postMessage(inp);
    } catch { setTimeout(() => done(solveTimetable(inp)), 20); }
  };
  const cancel = () => { worker.current?.terminate(); worker.current = null; setBusy(false); };

  const allCells = useMemo(() => [...(result?.kept ?? []), ...(result?.cells ?? [])], [result]);
  const cellsOf = (sec: number) => { const m = new Map<string, SolverCell & { kept?: boolean }>(); for (const c of result?.kept ?? []) if (c.sectionId === sec) m.set(`${c.day}-${c.period}`, { ...c, kept: true }); for (const c of result?.cells ?? []) if (c.sectionId === sec) m.set(`${c.day}-${c.period}`, c); return m; };
  const label = (c: SolverCell | undefined) => !c ? "" : c.groupId && c.extras.length ? groupLabel.get(c.groupId) ?? "" : subjName.get(c.subjectId) ?? "";
  const teachers = (c: SolverCell) => [c.staffId, ...c.extras.map((e) => e.staffId)].filter((v): v is number => v != null);
  // swap two cells of one section when no teacher or room ends up in two places
  const trySwap = (sec: number, a: { d: number; p: number }, b: { d: number; p: number }) => {
    if (!result) return;
    const ca = result.cells.find((c) => c.sectionId === sec && c.day === a.d && c.period === a.p);
    const cb = result.cells.find((c) => c.sectionId === sec && c.day === b.d && c.period === b.p);
    if ((ca?.groupId && (data.groups.find((g) => g.id === ca.groupId)?.sectionIds.length ?? 1) > 1) || (cb?.groupId && (data.groups.find((g) => g.id === cb.groupId)?.sectionIds.length ?? 1) > 1)) { setMsg({ ok: false, text: "This lesson is shared with other sections, so you can't move it alone." }); return; }
    if (result.kept.some((c) => c.sectionId === sec && ((c.day === a.d && c.period === a.p) || (c.day === b.d && c.period === b.p)))) { setMsg({ ok: false, text: "You can't move a fixed lesson here" }); return; }
    const busyAt = (t: number, d: number, p: number, except: (SolverCell | undefined)[]) => allCells.some((c) => !except.includes(c) && c.day === d && c.period === p && teachers(c).includes(t))
      || data.unavailable.some((u) => u.staff_id === t && u.day_of_week === d && u.period_no === p)
      || data.slots.some((x) => !genIds.has(x.section_id) && x.day_of_week === d && x.period_no === p && slotStaff(x).includes(t));
    for (const t of ca ? teachers(ca) : []) if (busyAt(t, b.d, b.p, [ca, cb])) { setMsg({ ok: false, text: `${tName.get(t) ?? "A teacher"} is busy then.` }); return; }
    for (const t of cb ? teachers(cb) : []) if (busyAt(t, a.d, a.p, [ca, cb])) { setMsg({ ok: false, text: `${tName.get(t) ?? "A teacher"} is busy then.` }); return; }
    setResult({ ...result, cells: result.cells.map((c) => (c === ca ? { ...c, day: b.d, period: b.p } : c === cb ? { ...c, day: a.d, period: a.p } : c)) });
    setMsg({ ok: true, text: "Swapped." });
  };
  const click = (sec: number, d: number, p: number) => {
    if (mode === "lock") { const k = `${sec}|${d}|${p}`; const n = new Set(locked); if (n.has(k)) n.delete(k); else n.add(k); setLocked(n); return; }
    if (!pick || pick.sec !== sec) { setPick({ sec, d, p }); return; }
    if (pick.d !== d || pick.p !== p) trySwap(sec, pick, { d, p });
    setPick(null);
  };
  const rows = (): SaveRow[] => allCells.map((c) => ({ section_id: c.sectionId, day: c.day, period: c.period, subject_id: c.subjectId, staff_id: c.staffId, room: c.room, group_id: c.groupId,
    extras: c.extras.map((e) => ({ subject_id: e.subjectId, staff_id: e.staffId })) }));
  const replacing = data.slots.filter((x) => genIds.has(x.section_id)).length;
  const printOne = (sec: number) => { const m = cellsOf(sec); return timetablePdf(secLabel.get(sec) ?? "", [data.yearName], data.rules.days, data.periods, (d, p) => { const c = m.get(`${d}-${p}`); return c ? `${label(c)}${teachers(c).length ? `\n${teachers(c).map((t) => tName.get(t) ?? "").join(", ")}` : ""}${c.room ? `\n${c.room}` : ""}` : ""; }); };
  const printTeacher = (t: number) => timetablePdf(tName.get(t) ?? "", [data.yearName], data.rules.days, data.periods, (d, p) => {
    const here = allCells.filter((c) => c.day === d && c.period === p && teachers(c).includes(t));
    if (!here.length) return "";
    const sub = here[0].staffId === t ? subjName.get(here[0].subjectId) : subjName.get(here[0].extras.find((e) => e.staffId === t)?.subjectId ?? 0);
    return `${here.map((c) => secLabel.get(c.sectionId)).join(", ")}\n${sub ?? ""}`;
  });

  const openDraft = (d: GenData["drafts"][number]) => {
    setResult({ cells: d.rows.map((x) => ({ sectionId: x.section_id, day: x.day, period: x.period, subjectId: x.subject_id, staffId: x.staff_id, groupId: x.group_id, room: x.room, extras: x.extras.map((e) => ({ subjectId: e.subject_id, staffId: e.staff_id })) })),
      unplaced: [], attempts: 0, placed: d.rows.length, wanted: d.rows.length, sectionIds: d.section_ids, kept: [] });
    setView(d.section_ids[0] ?? null); setPick(null); setMsg(null); setSetup(false);
  };
  const left = result ? result.unplaced.reduce((a, u) => a + u.count, 0) : 0;
  const warnings = (
    <>
      {gen.length === 0 && <Warn>None of the chosen classes has periods a week or lessons set yet.</Warn>}
      {partialGroups.length > 0 && <Warn>Left out, because not all their classes are chosen: {partialGroups.map((g) => g.label).join(", ")}</Warn>}
      {over.length > 0 && <Warn>More periods than the week allows ({cap}): {over.join(", ")}</Warn>}
      {noTeacher.length > 0 && <Warn>No teacher allotted, placed without one: {noTeacher.slice(0, 8).join(", ")}{noTeacher.length > 8 ? ` and ${noTeacher.length - 8} more` : ""}</Warn>}
    </>
  );
  const makeButton = <Btn kind={result && !setup ? "secondary" : "primary"} disabled={busy || !gen.length} onClick={make}>{busy ? "Making…" : result && !setup ? "Make another" : `Make it for ${plural(gen.length, "section")}`}</Btn>;

  if (setup || !result) return (
    <section aria-label="Make the timetable">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card title="Classes" right={<Btn size={28} onClick={() => setClasses(classes.length === data.classes.length ? [] : data.classes.map((c) => c.id))}>{classes.length === data.classes.length ? "Choose none" : "Choose all"}</Btn>}>
          <Choices many label="Classes" value={classes.map(String)} onChange={(v) => setClasses(v.map(Number))} options={data.classes.map((c) => ({ value: String(c.id), label: c.name }))} />
          <Checkbox className="mt-4" checked={keep} onChange={(e) => setKeep(e.target.checked)} label="Keep the lessons already entered and fill the rest" />
          <div className="mt-4 flex flex-col gap-2">{warnings}</div>
          <div className="mt-5 flex flex-wrap items-center gap-2">{makeButton}{busy && <Btn kind="quiet" onClick={cancel}>Stop</Btn>}{result && !busy && <Btn onClick={() => setSetup(false)}>Back to the last one</Btn>}</div>
        </Card>
        {data.drafts.length > 0 && (
          <Card title="Drafts">
            <ul className="flex flex-col gap-2">{data.drafts.map((d) => (
              <li key={d.id} className="kc-block flex min-h-12 items-center gap-2 rounded-[8px] bg-[var(--k-in)] py-1.5 pl-4 pr-2"><span className="min-w-0 flex-1 truncate font-semibold">{d.name}</span>
                <Btn size={28} onClick={() => openDraft(d)}>Open</Btn>{canEdit && <IconBtn icon="trash" label={`Remove draft ${d.name}`} disabled={pending} onClick={() => setGone(d)} />}</li>
            ))}</ul>
          </Card>
        )}
      </div>
      {msg && <div className="mt-4"><Note m={msg} /></div>}
      <ConfirmDialog open={!!gone} onClose={() => setGone(null)} busy={pending} title={`Remove the draft ${gone?.name ?? ""}?`} confirm="Remove draft" onConfirm={() => gone && start(async () => { await deleteDraft(gone.id); setGone(null); router.refresh(); })} />
    </section>
  );

  const m = view != null ? cellsOf(view) : new Map<string, SolverCell & { kept?: boolean }>();
  const days = DAYS.filter((d) => data.rules.days.includes(d.n));
  const shownSections = data.sections.filter((s) => result.sectionIds.includes(s.id));
  return (
    <section aria-label="The timetable made">
      <InsightRow className="[&>section]:min-h-0!">
        <Insight title="Lessons placed" figure={result.placed} word={`/${result.wanted}`}><Bar pct={result.wanted ? (result.placed / result.wanted) * 100 : 0} label={`${result.placed} of ${result.wanted} lessons placed`} /></Insight>
        <Insight title="Not placed" figure={left} bad={left > 0}>{left > 0 && <Btn size={28} onClick={() => setPanel("left")}>See why</Btn>}</Insight>
        <Insight title="Locked for the next try" figure={locked.size} />
      </InsightRow>
      <FilterBar label="Timetable" right={<>
        <Btn size={28} icon="download-simple" onClick={() => view != null && void downloadPdf(printOne(view))}>This class</Btn>
        <Btn size={28} icon="download-simple" onClick={() => void downloadPdfBook(shownSections.map((s) => printOne(s.id)), "Class timetables")}>All classes</Btn>
        <Btn size={28} icon="download-simple" onClick={() => { const ts = [...new Set(allCells.flatMap((c) => teachers(c)))].sort((a, b) => (tName.get(a) ?? "").localeCompare(tName.get(b) ?? "")); void downloadPdfBook(ts.map(printTeacher), "Teacher timetables"); }}>Teachers</Btn>
      </>}>
        <Filter label="Section" value={String(view ?? "")} onChange={(v) => { setView(Number(v)); setPick(null); }} options={shownSections.map((s) => ({ value: String(s.id), label: s.label }))} />
        <Filter label="Press a lesson to" value={mode} onChange={(v) => { setMode(v as typeof mode); setPick(null); }} options={[{ value: "swap", label: "swap it with another" }, { value: "lock", label: "keep it for the next try" }]} />
      </FilterBar>
      {pick && <p className="mb-3" role="status">Now press the period to swap it with.</p>}
      {view != null && <div className="overflow-x-auto"><table className="kc-dense w-full table-fixed text-left max-lg:min-w-[720px]" aria-label={`Timetable, ${secLabel.get(view) ?? ""}`}>
        <thead><tr><th scope="col" className="w-[132px]">Time</th>{days.map((d) => <th key={d.n} scope="col">{d.long}</th>)}</tr></thead>
        <tbody>{data.periods.map((per) => (
          <tr key={per.no}><th scope="row"><span className="block">{fmtTime(per.start)}</span><span className="block text-[12px] font-normal">{per.label || per.no}</span></th>
            {per.isBreak ? <td colSpan={days.length} className="text-center">{per.label}</td> : days.map((d) => {
              const c = m.get(`${d.n}-${per.no}`), isLocked = locked.has(`${view}|${d.n}|${per.no}`), isPick = pick?.sec === view && pick.d === d.n && pick.p === per.no;
              return (
                <td key={d.n} className="p-0! align-top"><button type="button" aria-pressed={isPick || isLocked} onClick={() => click(view, d.n, per.no)} aria-label={`${d.long}, ${per.label || per.no}: ${label(c) || "free"}${isLocked ? ", locked" : ""}${c?.kept ? ", kept" : ""}`}
                  className={`block min-h-[66px] w-full rounded-none! px-3 py-2.5 text-left ${isPick ? "bg-[var(--k-on)]" : "hover:bg-[#ececec]"}`}>
                  {c && <><span className="flex items-center gap-1.5 font-semibold"><span className="min-w-0 truncate">{label(c)}</span>{isLocked && <Icon name="lock" size={14} />}</span>
                    <span className="block truncate text-[13px]">{teachers(c).map((t) => tName.get(t) ?? "").join(", ") || "No teacher"}</span>{c.room && <span className="block truncate text-[13px]">{c.room}</span>}{c.kept && <span className="block text-[12px]">Kept</span>}</>}
                </button></td>);
            })}</tr>
        ))}</tbody>
      </table></div>}
      <div className={`kc-save ${tb.save}`}>
        <div className="mr-auto">{msg ? <Note m={msg} /> : "Not saved yet"}</div>
        {busy ? <Btn kind="quiet" onClick={cancel}>Stop</Btn> : <Btn kind="quiet" onClick={() => { setMsg(null); setSetup(true); }}>Change classes</Btn>}
        {makeButton}
        {canEdit && <Btn disabled={pending} onClick={() => { setMsg(null); setPanel("draft"); }}>Keep as a draft</Btn>}
        {canEdit && <Btn kind="primary" disabled={pending || busy} onClick={() => setConfirm(true)}>Save this timetable</Btn>}
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} busy={pending} title={`Replace ${plural(replacing, "lesson")} in ${plural(gen.length, "section")}?`} confirm="Save the timetable" keep="Cancel"
        onConfirm={() => start(async () => { const r = await saveGenerated(data.yearId, result.sectionIds, rows()); setMsg(answer(r)); setConfirm(false); if (r.ok) router.refresh(); })}>
        {left > 0 ? `${plural(left, "period")} ${left === 1 ? "is" : "are"} not placed.` : null}
      </ConfirmDialog>
      <SidePanel open={panel === "left"} onClose={() => setPanel(null)} title="Not placed"><table className="kc-table w-full"><tbody>{result.unplaced.slice(0, 30).map((u, i) => <tr key={i}><th scope="row" className="w-32">{secLabel.get(u.sectionId)}</th><td>{u.groupId ? groupLabel.get(u.groupId) : subjFull.get(u.subjectId)}, {plural(u.count, "period")}. {u.reason}</td></tr>)}</tbody></table></SidePanel>
      <SidePanel open={panel === "draft"} onClose={() => setPanel(null)} title="Keep as a draft">
        <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveDraft(data.yearId, draftName, result.sectionIds, rows()); setMsg(answer(r)); if (r.ok) { setDraftName(""); setPanel(null); router.refresh(); } }); }}>
          <Fld label="Name" htmlFor="dr-name"><Input id="dr-name" required value={draftName} onChange={(e) => setDraftName(e.target.value)} /></Fld>
          <Btn type="submit" kind="primary" className="self-start" disabled={pending || !draftName.trim()}>{pending ? "Saving…" : "Keep draft"}</Btn>
          {msg && !msg.ok && <Note m={msg} />}
        </form>
      </SidePanel>
    </section>
  );
}
