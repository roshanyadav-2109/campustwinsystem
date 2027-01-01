"use client";
// Attendance of one lecture: the class, course and period on now are already chosen, everyone starts present, Save stays in view.
// Rules as before: parts and batches the teacher takes, a clash or a Sunday asks once more, a saved lecture asks for a reason,
// a locked day can be asked to be opened.
import { StudentName, StudentFace } from "@/ui/student-name";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { machineSeen, markLecture, markCourseLecture, savedLecture } from "@/app/dashboard/lectures/actions";
import { lectureClash } from "@/app/dashboard/courses/backlog-actions";
import { askRelaxation } from "@/app/dashboard/relaxations/actions";
import { AskButton } from "@/components/courses/relaxations";
import type { AttRow, Batch, SubjectParts } from "@/components/courses/lectures";
import { UnsavedGuard } from "@/components/marks/unsaved-guard";
import { Btn, Face, Empty, Filter, FilterBar, FilterDate, Info, Input } from "@/ui/parts";
import { Icon, StateButton } from "@/ui/kit";
import { MarkSeg } from "./mark-seg";
import tb from "./teacher.module.css";

const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const PART: Record<string, string> = { theory: "Theory", practical: "Practical", tutorial: "Tutorial" };

export function LectureRegister({ sectionId, subjects, roster, lockNote, electiveSubject, batches = [], allowed, suggest = null, classFilter, soFar }: {
  sectionId: number; subjects: SubjectParts[]; roster: { id: number; name: string; roll: number | null; section?: string; photo?: string | null; gender?: string | null }[]; lockNote: string | null; electiveSubject?: number;
  batches?: Batch[]; allowed?: { subject_id: number; component: string | null; batch: string | null }[];
  /** chosen by the link that was pressed, or today's timetable: the lecture on now, or the last one that ended */
  suggest?: { subjectId: number; period: number } | null;
  classFilter: React.ReactNode; soFar: AttRow[];
}) {
  const given = suggest && subjects.some((x) => x.id === suggest.subjectId) && suggest.period >= 1 && suggest.period <= 10 ? suggest : null;
  const [subjectId, setSubjectId] = useState(given?.subjectId ?? subjects[0]?.id ?? 0);
  const [date, setDate] = useState(todayIST());
  const [period, setPeriod] = useState(String(given?.period ?? 1));
  const [absent, setAbsent] = useState<Set<number>>(new Set());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState(false);
  // what the database holds for the lecture chosen: its absences, or null when it is not marked yet
  const [base, setBase] = useState<Set<number> | null>(null);
  const [loaded, setLoaded] = useState("");
  const [again, setAgain] = useState(0);
  const [locked, setLocked] = useState(false);
  const [needReason, setNeedReason] = useState(false);
  const [reason, setReason] = useState("");
  const [clashKey, setClashKey] = useState("");
  const [sundayKey, setSundayKey] = useState("");
  const [part, setPart] = useState("");
  const [batch, setBatch] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  const parts = subjects.find((x) => x.id === subjectId)?.parts ?? ["theory"];
  // the parts and batches this teacher takes for the subject (all, for the class teacher)
  const mine = allowed?.filter((a) => a.subject_id === subjectId), all = !mine || mine.length === 0;
  const partChoices = parts.filter((p) => all || mine!.some((a) => a.component === null || a.component === p));
  const partNow = partChoices.includes(part) ? part : partChoices[0] ?? "theory";
  const takes = (a: { component: string | null }) => a.component === null || a.component === partNow;
  const batchChoices = partNow === "theory" ? [] : batches.filter((b) => all || mine!.some((a) => takes(a) && (a.batch === null || a.batch === b.label)));
  const wholeAllowed = all || mine!.some((a) => takes(a) && a.batch === null);
  const batchNow = batchChoices.some((b) => b.label === batch) ? batch : wholeAllowed ? "" : batchChoices[0]?.label ?? "";
  const shown = batchNow ? roster.filter((r) => batches.find((b) => b.label === batchNow)?.ids.includes(r.id)) : roster;
  const away = shown.filter((r) => absent.has(r.id)).length;
  const course = new Map(soFar.filter((r) => r.subject_id === subjectId && r.held > 0).map((r) => [r.student_id, r]));

  const chosen = `${subjectId}|${date}|${period}|${partNow}|${batchNow}|${again}`, ids = shown.map((r) => r.id).join(",");
  const loading = loaded !== chosen && loaded !== `!${chosen}`, failed = loaded === `!${chosen}`;
  useEffect(() => {
    let live = true;
    savedLecture({ subjectId, date, period: Number(period), studentIds: ids ? ids.split(",").map(Number) : [] }).catch(() => ({ ok: false as const })).then((r) => {
      if (!live) return;
      if (!r.ok) return setLoaded(`!${chosen}`);
      setAbsent((x) => (r.absent ? new Set(r.absent) : base ? new Set() : x));
      setBase(r.absent ? new Set(r.absent) : null); setLoaded(chosen);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only another lecture is a reason to read again
  }, [chosen, ids]);
  // the classroom's attendance machine, when there is one: the teacher takes its list, looks it over and saves
  const [machine, setMachine] = useState<{ key: string; seen: number[]; at: string } | null>(null);
  const lecture = `${subjectId}|${date}|${period}`;
  useEffect(() => { let live = true; machineSeen(sectionId, subjectId, date, Number(period)).then((r) => { if (live) setMachine(r && { key: lecture, ...r }); }, () => {}); return () => { live = false; }; }, [sectionId, subjectId, date, period, lecture]);
  const came = machine?.key === lecture ? shown.filter((r) => machine.seen.includes(r.id)).length : 0;
  const useMachine = () => { if (!machine) return; setSaved(false); setAbsent(new Set(shown.filter((r) => !machine.seen.includes(r.id)).map((r) => r.id))); setMsg({ ok: true, text: `${came} of ${shown.length} seen by ${machine.at}. Check the list, then save.` }); };
  const changed = base ? base.size !== absent.size || [...absent].some((id) => !base.has(id)) : absent.size > 0;
  const askWhy = needReason || (!!base && changed);

  // after a save the marks stay in view; the next lecture chosen starts with everyone present again
  const touch = () => setMsg(null);
  const move = () => { setMsg(null); setNeedReason(false); if (saved) { setAbsent(new Set()); setSaved(false); } };
  const set = (id: number, off: boolean) => { touch(); setSaved(false); setAbsent((x) => { const n = new Set(x); if (off) n.add(id); else n.delete(id); return n; }); };
  const save = () => start(async () => {
    // a clash (another class marked by this teacher in the period, or another subject in the timetable): warn once
    const key = `${sectionId}-${subjectId}-${date}-${period}`;
    if (clashKey !== key) {
      const warn = await lectureClash(sectionId, subjectId, date, Number(period));
      if (warn) { setClashKey(key); setMsg({ ok: false, text: `Check: ${warn}. Press Save again to mark it anyway.` }); return; }
    }
    const comp = (parts.length === 1 && parts[0] === "theory") ? null : (partNow as "theory" | "practical" | "tutorial");
    // a Sunday is marked only on the second press (the server says so once); a calendar holiday is refused outright
    const confirmDayOff = sundayKey === date;
    const res = electiveSubject ? await markCourseLecture({ subjectId: electiveSubject, sectionId, date, period: Number(period), absent: [...absent], component: comp, reason, confirmDayOff })
      : await markLecture({ sectionId, subjectId, date, period: Number(period), absent: [...absent], component: comp, batch: batchNow || null, reason, confirmDayOff });
    if (!res.ok && /Sunday/.test(res.error)) setSundayKey(date);
    setMsg(res.ok ? { ok: true, text: res.message ?? "Saved" } : { ok: false, text: res.error });
    setLocked(!res.ok && /lock|frozen/i.test(res.error));
    if (!res.ok && /reason/i.test(res.error)) setNeedReason(true);
    if (res.ok) { setSaved(true); setBase(new Set(absent)); setNeedReason(false); setReason(""); router.refresh(); }
  });

  return (
    <>
      <UnsavedGuard dirty={(changed && !saved) || !!reason.trim()} what="lecture marks" />
      <FilterBar label="Lecture" right={came > 0 || lockNote ? <div className="flex items-center gap-2">{came > 0 && <Btn size={28} disabled={loading} onClick={useMachine}>{`Fill from the machine: ${came} came`}</Btn>}{lockNote && <Info text={lockNote} />}</div> : undefined}>
        {classFilter}
        <Filter label="Course" value={String(subjectId)} onChange={(v) => { move(); setSubjectId(Number(v)); }} options={subjects.map((x) => ({ value: String(x.id), label: x.name }))} />
        {(partChoices.length > 1 || partNow !== "theory") && <Filter label="Part" value={partNow} onChange={(v) => { move(); setPart(v); setAbsent(new Set()); }} options={partChoices.map((x) => ({ value: x, label: PART[x] ?? x }))} />}
        {batchChoices.length > 0 && <Filter label="Batch" value={batchNow} onChange={(v) => { move(); setBatch(v); setAbsent(new Set()); }}
          options={[...(wholeAllowed ? [{ value: "", label: "Whole section" }] : []), ...batchChoices.map((b) => ({ value: b.label, label: b.label }))]} />}
        <FilterDate label="Date" max={todayIST()} value={date} onChange={(v) => { move(); setDate(v); }} />
        <Filter label="Period" value={period} onChange={(v) => { move(); setPeriod(v); }} options={Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} />
      </FilterBar>

      {shown.length === 0 ? <Empty art="no-students" icon="students" title="No students here yet" /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr>
            <th className="w-px whitespace-nowrap max-lg:hidden">Roll</th><th>Student</th>{electiveSubject && <th className="max-lg:hidden">Section</th>}
            <th className="lg:w-[260px]">Attendance</th><th className="max-lg:hidden lg:w-[200px]">Attended so far</th>
          </tr></thead>
          <tbody>{shown.map((r) => {
            const c = course.get(r.id);
            return (
              <tr key={r.id}>
                <td className="whitespace-nowrap tabular-nums max-lg:hidden">{r.roll ?? ""}</td>
                <th scope="row" className="font-normal"><span className="flex items-center gap-3">{r.photo !== undefined ? <Face name={r.name} photo={r.photo} gender={r.gender} size={28} /> : <StudentFace id={r.id} name={r.name} />}<span>{r.name}<span className="block text-[12px] tabular-nums lg:hidden">{r.roll != null ? `Roll ${r.roll}` : ""}{r.section ? ` ${r.section}` : ""}</span></span></span></th>
                {electiveSubject && <td className="max-lg:hidden">{r.section ?? ""}</td>}
                <td className="whitespace-nowrap"><MarkSeg name={r.name} absent={absent.has(r.id)} onSet={(off) => set(r.id, off)} /></td>
                <td className="tabular-nums max-lg:hidden">{c ? <>{c.attended}/{c.held}, <span className={c.short && !c.condoned ? "font-semibold text-[var(--k-alert)]" : ""}>{Number(c.percent)}%</span></> : ""}</td>
              </tr>
            );
          })}</tbody>
        </table>
      )}

      <div className={`kc-save ${tb.save}`} role="region" aria-label="Save lecture">
        <p aria-live="polite" className={msg && !msg.ok ? "kc-warn" : undefined}>
          {failed && !msg ? <><Icon name="warning-circle" size={18} />Couldn&apos;t check if this lecture is already marked. <button type="button" className="underline" onClick={() => setAgain((n) => n + 1)}>Try again</button></>
            : loading ? "Loading this lecture" : msg ? <>{!msg.ok && <Icon name="warning-circle" size={18} />}{msg.text}</> : <>{base && !changed && "Already marked: "}<b className="font-semibold">{shown.length - away}</b> present, <b className="font-semibold">{away}</b> absent</>}
        </p>
        {askWhy && <Input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for the change *" aria-label="Reason for changing this lecture" className="w-auto! min-w-[220px] flex-1" />}
        {locked && <AskButton key={`${subjectId}-${date}`} label="Ask to unlock this day" ariaLabel="Reason to unlock" send={(why) => askRelaxation({ kind: "unlock", sectionId, subjectId, date, reason: why })} />}
        <StateButton state={pending ? "working" : saved && msg?.ok ? "done" : "ready"} ready="Save lecture" working="Saving" done="Saved" disabled={loading || !subjectId || !shown.length || (askWhy && !reason.trim())} onClick={save} />
      </div>
    </>
  );
}

// Students below the minimum, per course, with the request to relax it.
export function ShortageTable({ rows, minimum, waiting }: { rows: AttRow[]; minimum: number; waiting: string[] }) {
  const short = rows.filter((r) => r.short).sort((a, b) => Number(a.condoned) - Number(b.condoned) || Number(a.percent) - Number(b.percent));
  if (!short.length) return <Empty art="nobody-absent" icon="attendance" title={rows.length ? "Nobody is short" : "No lectures marked yet"} />;
  return (
    <table className={`kc-stick w-full text-left ${tb.table}`}>
      <thead><tr><th>Student</th><th>Course</th><th className="max-lg:hidden">Attended</th><th>Attendance</th><th className="max-lg:hidden">Needs</th><th>Relaxation</th></tr></thead>
      <tbody>{short.map((r) => (
        <tr key={`${r.student_id}-${r.subject_id}`}>
          <th scope="row" className="font-normal"><StudentName id={r.student_id} name={r.student_name} /></th><td>{r.subject}</td>
          <td className="tabular-nums max-lg:hidden">{r.attended}/{r.held}</td><td className="font-semibold tabular-nums text-[var(--k-alert)]">{Number(r.percent)}%</td>
          <td className="max-lg:hidden">{Number(r.needs ?? minimum)}%{r.why ? `, ${r.why}` : ""}</td>
          <td>{r.condoned ? "Relaxed" : waiting.includes(`${r.student_id}-${r.subject_id}`) ? "Waiting for approval"
            : <AskButton label="Ask to relax" ariaLabel={`Reason for ${r.student_name}`} send={(reason) => askRelaxation({ kind: "attendance", studentId: r.student_id, subjectId: r.subject_id, reason })} />}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}
