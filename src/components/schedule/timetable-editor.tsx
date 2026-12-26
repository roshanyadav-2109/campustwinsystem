"use client";
// Fill in one class's week. The week is on the page; a period opens at the side, where the subject, the teacher and the room are
// chosen, and "Next period" goes on. Nothing is saved until Save timetable, which stays in view while something is changed.
import { roomName } from "@/lib/room-name";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DAYS, cellKey, fmtRange, fmtTime, subjectTones, type Named, type Period, type SlotRow } from "@/components/schedule/shared";
import { DayHeads, TimeHead } from "@/components/schedule/week-grid";
import { saveTimetable, loadSectionForCopy, type CellInput } from "@/app/dashboard/schedule/actions";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Fld, Input, Note, Select } from "@/ui/parts";
import { ConfirmDialog, FactsTable, SidePanel } from "@/ui/kit";

type Cell = { subjectId: number | null; staffId: number | null; room: string };
type Cells = Record<string, Cell>;

const EMPTY: Cell = { subjectId: null, staffId: null, room: "" };
const isFilled = (c: Cell | undefined) => !!c && (c.subjectId != null || c.staffId != null);
const same = (a: Cell | undefined, b: Cell | undefined) =>
  (a?.subjectId ?? null) === (b?.subjectId ?? null) && (a?.staffId ?? null) === (b?.staffId ?? null) && (a?.room ?? "").trim() === (b?.room ?? "").trim();

function toCells(slots: SlotRow[]): Cells {
  const out: Cells = {};
  for (const s of slots) out[cellKey(s.day_of_week, s.period_no)] = { subjectId: s.subject_id, staffId: s.staff_id, room: s.room ?? "" };
  return out;
}

export function TimetableEditor({ sectionId, sectionLabel, yearId, periods, slots, subjects, bySubject, classTeacher, allStaff, otherSections }: {
  sectionId: number; sectionLabel: string; yearId: number; periods: Period[]; slots: SlotRow[]; subjects: Named[];
  bySubject: Record<number, Named[]>; classTeacher: Named | null; allStaff: Named[]; otherSections: Named[];
}) {
  const router = useRouter();
  const initial = useMemo(() => toCells(slots), [slots]);
  const [cells, setCells] = useState<Cells>(initial);
  const [day, setDay] = useState<number>(1);
  const [open, setOpen] = useState<string | null>(null); // a period's key, or "copy"
  const [copyFrom, setCopyFrom] = useState("");
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const teaching = periods.filter((p) => !p.is_break);
  const subjectName = useMemo(() => new Map(subjects.map((s) => [s.id, s.name])), [subjects]);
  const staffName = useMemo(() => new Map([...allStaff, ...Object.values(bySubject).flat(), ...(classTeacher ? [classTeacher] : [])].map((s) => [s.id, s.name])), [allStaff, bySubject, classTeacher]);

  // Teachers who take this subject in this section (class teacher included).
  const allottedFor = (subjectId: number | null): Named[] => {
    const list = subjectId != null ? [...(bySubject[subjectId] ?? [])] : [];
    if (classTeacher && !list.some((p) => p.id === classTeacher.id)) list.push(classTeacher);
    return list;
  };

  const keys = new Set([...Object.keys(initial), ...Object.keys(cells)]);
  const changed = [...keys].filter((k) => !same(initial[k], cells[k]) && (isFilled(initial[k]) || isFilled(cells[k])));

  function update(k: string, patch: Partial<Cell>) {
    setMsg(null);
    setCells((cur) => ({ ...cur, [k]: { ...(cur[k] ?? EMPTY), ...patch } }));
  }

  function pickSubject(k: string, value: string) {
    if (!value) { update(k, { ...EMPTY }); return; }
    const subjectId = Number(value);
    const allotted = bySubject[subjectId] ?? [];
    const current = cells[k]?.staffId ?? null;
    const keep = current != null && allotted.some((p) => p.id === current);
    update(k, { subjectId, staffId: keep ? current : (allotted[0]?.id ?? null) });
  }

  function save() {
    setMsg(null);
    const upserts: CellInput[] = [];
    const deletes: { day: number; period: number }[] = [];
    for (const k of changed) {
      const [d, p] = k.split("-").map(Number);
      const c = cells[k];
      if (isFilled(c)) upserts.push({ day: d, period: p, subjectId: c.subjectId, staffId: c.staffId, room: c.room || null });
      else deletes.push({ day: d, period: p });
    }
    start(async () => {
      const res = await saveTimetable({ sectionId, yearId, upserts, deletes });
      if (res.ok) {
        setMsg({ ok: true, text: "Timetable saved" });
        router.refresh();
      } else setMsg({ ok: false, text: res.error });
    });
  }

  function copy() {
    const from = Number(copyFrom);
    if (!from) return;
    const name = otherSections.find((s) => s.id === from)?.name ?? "that class";
    setMsg(null);
    start(async () => {
      const res = await loadSectionForCopy({ sectionId: from, yearId });
      setAsking(false);
      if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
      const next: Cells = {};
      for (const s of res.slots) {
        // Keep a teacher only if they also teach that subject in this class.
        const ok = s.staff_id != null && allottedFor(s.subject_id).some((p) => p.id === s.staff_id);
        next[cellKey(s.day_of_week, s.period_no)] = { subjectId: s.subject_id, staffId: ok ? s.staff_id : null, room: "" };
      }
      setCells(next);
      setOpen(null);
      setMsg({ ok: true, text: `Copied the subjects from ${name}. Check the teachers, then save.` });
    });
  }

  const from = otherSections.find((s) => String(s.id) === copyFrom);
  const [od, op] = open && open !== "copy" ? open.split("-").map(Number) : [0, 0];
  const period = teaching.find((p) => p.period_no === op);
  const next = (() => {
    const i = teaching.findIndex((p) => p.period_no === op);
    return i < 0 ? null : i + 1 < teaching.length ? cellKey(od, teaching[i + 1].period_no) : od < DAYS.length ? cellKey(od + 1, teaching[0].period_no) : null;
  })();
  const words = (k: string) => {
    const c = cells[k];
    return isFilled(c) ? { title: c.subjectId == null ? "No subject" : subjectName.get(c.subjectId) ?? "Other subject", sub: c.staffId == null ? "No teacher" : staffName.get(c.staffId) ?? "Teacher", room: c.room.trim() } : null;
  };
  const press = (d: number, p: Period) => {
    const k = cellKey(d, p.period_no), w = words(k);
    return (
      <button type="button" aria-expanded={open === k} onClick={() => { setMsg(null); setOpen(k); }} aria-label={`${DAYS[d - 1].long}, ${p.label}: ${w ? `${w.title}, ${w.sub}` : "free"}${changed.includes(k) ? ", changed" : ""}`}
        data-tone={w ? tone(w.title) : "free"} data-changed={changed.includes(k) || undefined}
        className={`kc-tt-c max-lg:block max-lg:min-h-[66px] max-lg:w-full max-lg:rounded-[8px]! max-lg:px-3.5 max-lg:py-2.5 max-lg:text-left ${changed.includes(k) ? "max-lg:bg-[var(--k-on)]" : "max-lg:bg-panel"}`}>
        {w ? <><span className="line-clamp-2 font-semibold">{w.title}</span><span className="block truncate text-[13px]">{w.sub}</span>{w.room && <span className="block truncate text-[13px]">{roomName(w.room)}</span>}</> : <span className="lg:hidden">Free</span>}
      </button>
    );
  };
  const tone = subjectTones(Object.fromEntries(Object.keys(cells).flatMap((k) => { const w = words(k); return w ? [[k, { title: w.title }]] : []; })));
  const c = (open && cells[open]) || EMPTY;
  const allotted = allottedFor(c.subjectId), others = allStaff.filter((s) => !allotted.some((a) => a.id === s.id));

  return (
    <div>
      <UnsavedGuard dirty={changed.length > 0 && !pending} what="timetable changes" />
      {otherSections.length > 0 && <div className="mb-4 flex justify-end"><Btn size={28} aria-expanded={open === "copy"} onClick={() => { setMsg(null); setOpen("copy"); }}>Copy another class</Btn></div>}
      <div className="hidden overflow-x-auto lg:block">
        <table className="kc-plain kc-tt w-full table-fixed" aria-label={`Timetable, ${sectionLabel}`}>
          <DayHeads days={DAYS} />
          <tbody>{periods.map((p) => (
            <tr key={p.period_no}>
              <TimeHead p={p} />
              {p.is_break ? <td colSpan={DAYS.length} className="text-center">{p.label}</td> : DAYS.map((d) => <td key={d.n} className="p-0! align-top">{press(d.n, p)}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="lg:hidden">
        <div className="ct-seg mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Day">
          {DAYS.map((d) => <button key={d.n} type="button" aria-pressed={d.n === day} onClick={() => setDay(d.n)}>{d.short}</button>)}
        </div>
        <ul className="space-y-2">{teaching.map((p) => (
          <li key={p.period_no} className="flex gap-3"><span className="w-[76px] shrink-0 pt-2.5 text-[14px]"><span className="block tabular-nums">{fmtTime(p.start_time)}</span><span className="block text-[12px]">{p.label}</span></span><div className="min-w-0 flex-1">{press(day, p)}</div></li>
        ))}</ul>
      </div>

      {changed.length > 0 ? (
        <div className={`kc-save ${tb.save}`}>
          <p>{changed.length} {changed.length === 1 ? "period" : "periods"} not saved</p>
          {msg && <Note ok={msg.ok}>{msg.text}</Note>}
          <Btn kind="quiet" disabled={pending} onClick={() => { setCells(initial); setMsg(null); }}>Undo changes</Btn>
          <Btn kind="primary" disabled={pending} onClick={save}>{pending ? "Saving…" : "Save timetable"}</Btn>
        </div>
      ) : msg && <div className="mt-5"><Note ok={msg.ok}>{msg.text}</Note></div>}

      <SidePanel open={!!period} onClose={() => setOpen(null)} title={period ? `${DAYS[od - 1].long}, ${period.label}` : ""}
        foot={<>{next && <Btn onClick={() => setOpen(next)}>Next period</Btn>}{isFilled(c) && <Btn kind="quiet" onClick={() => open && update(open, { ...EMPTY })}>Make it free</Btn>}</>}>
        {period && open && (
          <div className="flex flex-col gap-5">
            <FactsTable facts={[["Class", sectionLabel], ["Time", fmtRange(period.start_time, period.end_time)]]} />
            <Fld label="Subject" htmlFor="tt-sub"><Select id="tt-sub" value={c.subjectId ?? ""} onChange={(e) => pickSubject(open, e.target.value)}>
              <option value="">Free</option>
              {c.subjectId != null && !subjectName.has(c.subjectId) && <option value={c.subjectId}>Other subject</option>}
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select></Fld>
            <Fld label="Teacher" htmlFor="tt-who"><Select id="tt-who" value={c.staffId ?? ""} onChange={(e) => update(open, { staffId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">No teacher</option>
              {allotted.length > 0 && <optgroup label="Teaches this here">{allotted.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>}
              <optgroup label="Any teacher">{others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
            </Select></Fld>
            <Fld label="Room" htmlFor="tt-room"><Input id="tt-room" maxLength={40} value={c.room} disabled={!isFilled(c)} onChange={(e) => update(open, { room: e.target.value })} /></Fld>
          </div>
        )}
      </SidePanel>
      <SidePanel open={open === "copy"} onClose={() => setOpen(null)} title="Copy another class">
        <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); setAsking(true); }}>
          <Fld label="Copy the subjects of" htmlFor="tt-from"><Select id="tt-from" required value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
            <option value="">Choose a class</option>{otherSections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Fld>
          <Btn type="submit" kind="primary" className="self-start" disabled={!from || pending}>Copy</Btn>
          {msg && !msg.ok && <Note ok={false}>{msg.text}</Note>}
        </form>
      </SidePanel>
      <ConfirmDialog open={asking} onClose={() => setAsking(false)} onConfirm={copy} busy={pending} title={`Replace this week with ${from?.name ?? "that class"}'s timetable?`} confirm="Replace the week">Nothing is saved until you press Save timetable.</ConfirmDialog>
    </div>
  );
}
