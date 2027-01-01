"use client";
// A student's own attendance, for the student and for a parent (approved design, 24 Dec 2026). Colleges and universities count
// classes in a semester, each subject with its own minimum; schools count days in the year. The figures come first, with how many
// more classes are needed where it is short; then every class or day in one table by signs, where a wrong absence is corrected.
import { useState } from "react";
import Link from "@/components/ui/hover-link";
import { AreaTrend, BarList, Columns, Filter, FilterBar, Tabs } from "@/ui/parts";
import { BlockTicks } from "@/ui/block-ticks";
import { AttendanceMark, Bar, ConfirmDialog, FactsRow, FactsTable, Icon, Insight, InsightRow, SidePanel, StateButton } from "@/ui/kit";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { useI18n } from "@/i18n/provider";
import { intlTag } from "@/i18n";
import { requestCorrection } from "@/app/dashboard/lectures/actions";
import type { AttClass, AttSubject, OwnAttendance } from "./attendance-data";
import { AttendanceMonth } from "./attendance-month";
import { ClassRows, PhoneAttendance } from "@/phone/attendance";
import { day, Line, Notice, Records, State, useAct, type StateKind } from "./records";

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const mondayOf = (d: string) => { const t = Date.parse(`${d}T00:00:00Z`); return iso(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY); };
const here = (s: string) => s === "present" || s === "late";
/** "10:00 am" */
const clock = (hm: string) => { const [h, m] = hm.split(":"); return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? "am" : "pm"}`; };
/** A whole number, but never one that hides that it is under the minimum: 74.6 is not shown as 75. */
const share = (pct: number, minimum?: number | null) => { const w = Math.round(pct); return minimum != null && pct < minimum && w >= minimum ? pct.toFixed(1) : String(w); };
/** How many more to attend, without missing any, to come up to the minimum. */
const needed = (attended: number, held: number, minimum: number) => (minimum >= 100 || attended * 100 >= minimum * held ? 0 : Math.ceil((minimum * held - 100 * attended) / (100 - minimum)));
/** For a subject: enough for the whole subject and for each of its parts that is short. */
const missing = (x: AttSubject) => Math.max(needed(x.attended, x.held, x.minimum ?? 0), x.parts.filter((p) => p.short).reduce((a, p) => a + needed(p.attended, p.held, p.minimum), 0));

type Group = { key: string; ok: number; n: number };
function gather(rows: { date: string; status: string }[], by: (d: string) => string, hit: (s: string) => boolean = here): Group[] {
  const m = new Map<string, Group>();
  for (const r of rows) {
    if (r.status === "holiday") continue;
    const key = by(r.date), g = m.get(key) ?? { key, ok: 0, n: 0 };
    g.n += 1; if (hit(r.status)) g.ok += 1;
    m.set(key, g);
  }
  return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
}

type Item = { key: string; date: string; period: number | null; subjectId: number | null; what: string; status: string; c?: AttClass };
const same = (a: { date: string; period: number | null; subjectId: number | null }) => `${a.date}|${a.period ?? ""}|${a.subjectId ?? ""}`;
const CORRECTION: Record<string, [StateKind, string]> = { pending: ["word", "Waiting"], accepted: ["ok", "Accepted"], declined: ["no", "Declined"] };

export function StudentAttendance({ title, data, parent, family = [], higherEd, topics, leaveHref, phone }: {
  /** a phone has its own view of the same figures (src/phone/attendance.tsx) */ phone?: boolean;
  title: string; data: OwnAttendance; parent: boolean; /** a parent's children, when there are several */ family?: { id: number; name: string }[]; higherEd: boolean;
  /** Topics and materials stand beside attendance (college and university students). */
  topics?: boolean; leaveHref?: string | null;
}) {
  const { t, locale } = useI18n();
  const d = (x: string) => day(x, intlTag[locale]);
  const short = (x: string) => d(x).split(" ").slice(1).join(" ");
  const monthName = (m: string) => new Intl.DateTimeFormat(intlTag[locale], { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${m}-01T00:00:00Z`));
  const act = useAct();
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [leaving, setLeaving] = useState<{ to: string | null } | null>(null);
  const [signs, setSigns] = useState<string[]>([]);
  const { minimum, subjects, sent, punches } = data;

  // ---- the rows
  const classes: Item[] = data.classes.map((c) => ({ key: `c${same(c)}`, date: c.date, period: c.period, subjectId: c.subjectId, what: c.part && c.part !== "Theory" ? `${c.subject}, ${c.part.toLowerCase()}` : c.subject, status: c.status, c }));
  // a school's day is present or absent; coming in late is present
  const days: Item[] = data.days.map((x) => ({ key: `d${x.date}`, date: x.date, period: null, subjectId: null, what: "Whole day", status: x.status === "late" ? "present" : x.status }));
  const waiting = new Set(sent.filter((c) => c.status === "pending").map((c) => same({ date: c.on_date, period: c.period, subjectId: c.subject_id })));
  const canFix = (i: Item) => i.status === "absent" && i.date >= data.since && !waiting.has(same(i));

  // ---- the figures: classes in a college, days in a school (whichever is marked, when only one is)
  const byClass = higherEd ? subjects.length > 0 || !days.length : !days.length && subjects.length > 0;
  const unit = byClass ? "classes" : "days";
  const counted = byClass ? data.classes : data.days.filter((x) => x.status !== "holiday");
  const held = byClass ? subjects.reduce((a, x) => a + x.held, 0) : counted.length;
  const present = byClass ? subjects.reduce((a, x) => a + x.attended, 0) : counted.filter((x) => here(x.status)).length;
  const pct = held ? (present / held) * 100 : null;
  const low = pct != null && pct < minimum;
  const whole = counted.length === held; // every one of them is in the list, so absences and leave can be counted
  const absent = counted.filter((x) => x.status === "absent").length, leave = counted.filter((x) => x.status === "leave").length;
  // ticks under the graph: only Absent ticked draws the absent share; a tick also narrows the tables below
  const away = signs.length === 1 && signs[0] === "absent";
  const hit = away ? (s: string) => s === "absent" : here;
  const weeks = gather(counted, mondayOf, hit).slice(data.cut && byClass ? 1 : 0).slice(-10), months = gather(counted, (x) => x.slice(0, 7), hit).slice(-6);
  const ticked = (i: Item) => !signs.length || signs.some((k) => (k === "present" ? here(i.status) : i.status === "absent"));
  const word = away ? "absent" : undefined;
  const ranked = [...subjects].sort((a, b) => Number(b.short) - Number(a.short) || a.pct - b.pct);
  const behind = ranked.filter((x) => x.short);
  const daysNeeded = !byClass && low ? needed(present, held, minimum) : 0;

  const show = (to: string | null) => { if (act.pending || to === open) return; if (reason.trim()) setLeaving({ to }); else go(to); };
  const go = (to: string | null) => { act.setProblem(null); setReason(""); setOpen(to); };
  const send = (i: Item) => act.run(() => requestCorrection({ studentId: data.studentId, date: i.date, period: i.period, subjectId: i.subjectId, reason }), () => go(null), "Sent");

  // ---- signs: a tick, a cross, a calendar. Holidays are no attendance, so they are a word.
  const mark = (s: string, full?: boolean) => (s === "present" || s === "absent" || s === "leave" ? <AttendanceMark status={s} word={full} /> : <State kind={s === "late" ? "ok" : "word"} word={t(`attendance.${s}`)} full={full} />);
  const time = (c?: AttClass) => (!c ? "" : c.start ? clock(c.start) : c.period ? `Period ${c.period}` : "");
  const line = (i: Item) => ({ key: i.key, date: i.date, what: i.what, status: i.status, time: time(i.c) });
  const was = parent ? "Was present" : "I was present";

  // ---- what is open at the side
  const item = open ? [...classes, ...days].find((i) => i.key === open) : undefined;
  const subject = open?.startsWith("s") ? subjects.find((x) => `s${x.id}` === open) : undefined;
  const fix = open?.startsWith("f") ? sent.find((c) => `f${c.id}` === open) : undefined;
  const fixState = (s: string, full?: boolean) => { const [kind, word] = CORRECTION[s] ?? ["word", s]; return <State kind={kind} word={word} full={full} />; };
  const fixWhat = (c: OwnAttendance["sent"][number]) => c.subject ?? (c.period ? `Period ${c.period}` : "Whole day");
  const subjectRow = (x: AttSubject) => (
    <li key={x.id}>
      <button type="button" className="grid w-full grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_44px] items-center gap-3 rounded-[4px] py-1 text-left hover:underline" title={x.name} aria-expanded={open === `s${x.id}`} onClick={() => show(`s${x.id}`)}>
        <span className="truncate">{x.name}</span>
        <Bar pct={x.pct} mark={x.minimum ?? undefined} bad={x.short} label={`${x.attended} of ${x.held} classes${x.minimum == null ? "" : `, minimum ${x.minimum}%`}`} />
        <span className={`text-right tabular ${x.short ? "font-semibold text-down" : ""}`}>{share(x.pct, x.minimum)}%</span>
      </button>
    </li>
  );
  const more = (n: number) => <><b className="text-down tabular">{n}</b> more {n === 1 ? (byClass ? "class" : "day") : unit} needed</>;

  const panel = item ? {
    title: item.c ? item.c.subject : "Attendance",
    body: (
      <>
        <FactsTable facts={[["Date", d(item.date)], ["Time", item.c && (item.c.start ? `${clock(item.c.start)}${item.c.end ? ` to ${clock(item.c.end)}` : ""}` : time(item.c))], ["Part", item.c?.part], ["Attendance", mark(item.status, true)], ["Topic", item.c?.topic], ["About", item.c?.summary],
          ["Correction", waiting.has(same(item)) && "Waiting for the teacher"]]} />
        {canFix(item) && (
          <div className="mt-6">
            <Field label="What happened" htmlFor="att-why" hint={item.period == null ? "Your class teacher will review this" : "Your teacher will review this"}>
              <Textarea id="att-why" required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            {act.problem && <p role="alert" className="kc-warn mt-5"><Icon name="warning-circle" size={18} />{act.problem}</p>}
          </div>
        )}
      </>
    ),
    foot: canFix(item) ? <StateButton state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready={was} working="Sending" done="Sent" disabled={reason.trim().length < 3} onClick={() => send(item)} /> : undefined,
  } : subject ? {
    title: subject.name,
    body: (
      <>
        <FactsTable facts={[["Attendance", <b key="p" className={subject.short ? "text-down" : undefined}>{share(subject.pct, subject.minimum)}%</b>], ["Present", `${subject.attended}/${subject.held} classes`], ["Minimum", subject.minimum != null && `${subject.minimum}%`],
          ["Needed", subject.short && missing(subject) > 0 && more(missing(subject))], ["Class average", subject.classPct != null && `${Math.round(subject.classPct)}% of ${subject.classN} students`],
          ["Relaxation", subject.relaxed ? <State key="r" kind="ok" word="Allowed" full /> : subject.short && subject.waiting && "Being considered"]]} />
        {phone && subject.parts.length > 1 && <FactsTable facts={subject.parts.map((p) => [p.name, `${p.attended}/${p.held}, ${share(p.pct, p.minimum)}%`])} />}
        {!phone && subject.parts.length > 0 && (
          <table className="kc-table mt-6 w-full text-left">
            <thead><tr><th>Part</th><th>Present</th><th className="text-right">Minimum</th><th className="text-right">Attendance</th></tr></thead>
            <tbody>{subject.parts.map((p) => <tr key={p.name}><td>{p.name}</td><td className="tabular">{p.attended}/{p.held}</td><td className="text-right tabular">{p.minimum}%</td><td className={`text-right tabular ${p.short ? "font-semibold text-down" : ""}`}>{share(p.pct, p.minimum)}%</td></tr>)}</tbody>
          </table>
        )}
        {phone && <ClassRows dated rows={classes.filter((i) => i.subjectId === subject.id).map((i) => ({ ...line(i), at: d(i.date) }))} mark={mark} onOpen={show} />}
        {subject.short && !subject.waiting && <p className="kc-warn mt-6"><Icon name="warning-circle" size={18} /><span>{subject.why ? `Short: ${subject.why}. ` : ""}The hall ticket is held. Speak to the class teacher.</span></p>}
      </>
    ),
  } : fix ? {
    title: "Correction",
    body: <FactsTable facts={[["Status", fixState(fix.status, true)], ["Date", d(fix.on_date)], ["Class", fixWhat(fix)], ["Period", fix.period], ["Reason", fix.reason], ["Reply", fix.decision_note]]} />,
  } : open === "subjects" ? { title: "Attendance by subject", body: <ul>{ranked.map(subjectRow)}</ul> } : null;

  // ---- the blocks at the top
  const insights = pct == null ? [] : [
    <Insight key="all" title={byClass ? "Overall attendance" : "Attendance this year"} figure={away && whole ? `${Math.round((absent / held) * 100)}%` : `${share(pct, minimum)}%`} bad={low && !away} word={away && whole ? word : low ? `Minimum ${minimum}%` : undefined}>
      {weeks.length > 1 && <AreaTrend limit={away ? undefined : minimum} says="Minimum" label={away ? "Absence by week" : "Attendance by week"} height={84} min={!away && Math.min(minimum, ...weeks.map((w) => (w.ok / w.n) * 100)) > 50 ? 50 : 0} max={100} format={(n) => `${Math.round(n)}%`}
        points={weeks.map((w) => ({ label: short(w.key), value: (w.ok / w.n) * 100, tip: `Week of ${short(w.key)}: ${Math.round((w.ok / w.n) * 100)}%, ${w.ok}/${w.n} ${unit}${away ? " absent" : ""}` }))} />}
      {weeks.length > 1 && <BlockTicks label="Attendance" options={[{ key: "present", label: t("attendance.present") }, { key: "absent", label: t("attendance.absent") }]} value={signs} onChange={setSigns} />}
    </Insight>,
    <Insight key="present" wide title={t("attendance.present")} figure={present} word={`/${held} ${unit}`}>
      {whole && <Columns label="Classes by mark" values height={76} format={(n) => (Number.isInteger(n) ? String(n) : "")} items={[{ key: "p", label: t("attendance.present"), value: present }, { key: "a", label: t("attendance.absent"), value: absent }, { key: "l", label: t("attendance.leave"), value: leave }]} />}
    </Insight>,
    subjects.length > 1 ? (
      <Insight key="by" title="By subject"><ul>{ranked.slice(0, 6).map(subjectRow)}</ul>{ranked.length > 6 && <button type="button" className="mt-1 underline underline-offset-[3px]" onClick={() => show("subjects")}>All {ranked.length} subjects</button>}</Insight>
    ) : months.length > 1 && (
      <Insight key="by" wide title="By month"><div className="ct-fill"><BarList label={away ? "Absence by month" : "Attendance by month"} max={100} items={[...months].reverse().map((m) => ({ key: m.key, label: monthName(m.key).split(" ")[0].slice(0, locale === "en" ? 3 : undefined), value: (m.ok / m.n) * 100, text: `${Math.round((m.ok / m.n) * 100)}%`, note: `${m.ok}/${m.n} ${unit}` }))} /></div></Insight>
    ),
    behind.length === 1 ? (
      <Insight key="short" title={behind[0].name} figure={`${share(behind[0].pct, behind[0].minimum)}%`} bad word={`Minimum ${behind[0].minimum}%`}>
        <p>{missing(behind[0]) > 0 ? more(missing(behind[0])) : "Below the minimum"}</p>{behind[0].waiting ? <p>Your request is under review</p> : <p>Hall ticket on hold</p>}
      </Insight>
    ) : behind.length > 1 ? (
      <Insight key="short" title="Classes needed">
        <ul>{behind.slice(0, 5).map((x) => <li key={x.id} className="flex justify-between gap-3 py-0.5"><button type="button" className="min-w-0 truncate text-left hover:underline" title={x.name} onClick={() => show(`s${x.id}`)}>{x.name}</button>{missing(x) > 0 ? <b className="text-down tabular">{missing(x)}</b> : <span className="shrink-0">Short</span>}</li>)}</ul>
        {behind.length > 5 && <button type="button" className="mt-1 underline underline-offset-[3px]" onClick={() => show("subjects")}>All {behind.length} short subjects</button>}
      </Insight>
    ) : daysNeeded > 0 && <Insight key="short" title={`To reach ${minimum}%`} figure={daysNeeded} bad word={daysNeeded === 1 ? "more day needed" : "more days needed"}><p>With no more absences</p></Insight>,
  ].filter(Boolean);

  const monthFilter = (rows: Item[]) => ({ key: "m", label: "Month", all: "All months", options: [...new Set(rows.map((r) => r.date.slice(0, 7)))].map((m) => ({ value: m, label: monthName(m) })), test: (r: Item, v: string) => r.date.startsWith(v) });
  const signFilter = { key: "a", label: "Attendance", all: "Present and absent", options: [{ value: "absent", label: t("attendance.absent") }, { value: "leave", label: t("attendance.leave") }, { value: "present", label: t("attendance.present") }], test: (r: Item, v: string) => (v === "present" ? here(r.status) : r.status === v) };
  // a wrong absence is put right from the list itself, for the fifteen days it can be asked for
  const ask = (rows: Item[]) => (rows.some((r) => canFix(r) || waiting.has(same(r))) ? { head: "Correction", width: "14%", cell: (r: Item) => (canFix(r) ? <Button size="sm" variant="subtle" onClick={() => show(r.key)}>{was}</Button> : waiting.has(same(r)) && r.status === "absent" ? "Waiting" : null) } : undefined);

  const classTable = (named: boolean) => (
    <Records key="classes" title="Class by class" named={named} rows={classes.filter(ticked)} rowKey={(r) => r.key} name={(r) => `${r.what}, ${d(r.date)}`} page={16} none="No attendance yet" open={open} onOpen={show} act={ask(classes)}
      filters={[{ key: "s", label: "Subject", all: "All subjects", options: [...new Map(classes.map((r) => [String(r.subjectId), r.c!.subject])).entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)), test: (r, v) => String(r.subjectId) === v }, monthFilter(classes), signFilter]}
      cols={[
        { head: "Date", cell: (r) => <span className="whitespace-nowrap">{d(r.date)}</span>, width: "13%" },
        { head: "Time", cell: (r) => <span className="whitespace-nowrap">{time(r.c)}</span>, width: "11%" },
        { head: "Subject", cell: (r) => r.what, lead: true, width: "24%" },
        { head: "Topic", cell: (r) => <span className="line-clamp-2">{r.c?.topic || r.c?.summary}</span> },
        { head: "Attendance", cell: (r) => mark(r.status), align: "c", width: "12%" },
      ]} />
  );
  const dayTable = (named: boolean) => (
    <Records key="days" title="Day by day" named={named} rows={days.filter(ticked)} rowKey={(r) => r.key} name={(r) => d(r.date)} page={16} none="No attendance yet" open={open} onOpen={show} act={ask(days)}
      filters={[monthFilter(days), signFilter]}
      cols={[{ head: "Date", cell: (r) => <span className="whitespace-nowrap">{d(r.date)}</span>, lead: true }, { head: "Attendance", cell: (r) => mark(r.status), align: "c", width: "40%" }]} />
  );
  const both = days.length > 0 && classes.length > 0;
  const empty = !days.length && !classes.length;

  return (
    <div>
      <PageHeader title={title} actions={leaveHref && <Link href={leaveHref} className="kc-btn kc-btn-primary kc-btn-md"><Icon name="calendar-minus" size={18} />Apply leave</Link>} />
      {topics && <AttendanceTabs tab="attendance" />}
      {family.length > 1 && <FilterBar label="Child"><Filter label={t("common.student")} items={family.map((k) => ({ href: `?child=${k.id}`, label: k.name, active: k.id === data.studentId }))} /></FilterBar>}
      {data.noSemester && !days.length && <Line>Your semester hasn&apos;t started yet. Check with your office.</Line>}
      {phone && pct != null && !empty ? (
        <PhoneAttendance value={share(pct, minimum)} low={low} minimum={minimum} present={present} held={held} unit={unit} need={low ? needed(present, held, minimum) : 0} subjects={ranked} classes={classes.map(line)} days={days} mark={mark}
          share={(x) => share(x.pct, x.minimum)} lacking={missing} longDay={d} open={open} onOpen={show} month={{ name: monthName, word: (s) => t(`attendance.${s}`) }}
          graph={weeks.length > 1 && <AreaTrend limit={minimum} says="Minimum" label="Attendance by week" height={110} min={Math.min(minimum, ...weeks.map((w) => (w.ok / w.n) * 100)) > 50 ? 50 : 0} max={100} format={(n) => `${Math.round(n)}%`}
            points={weeks.map((w) => ({ label: short(w.key), value: (w.ok / w.n) * 100, tip: `Week of ${short(w.key)}: ${w.ok}/${w.n} ${unit}` }))} />} />
      ) : <>
      {insights.length > 1 && held > 1 ? <InsightRow>{insights}</InsightRow> : pct != null && <FactsRow facts={[["Attendance", `${share(pct, minimum)}%`], [t("attendance.present"), `${present}/${held} ${unit}`]]} />}
      {empty ? !data.noSemester && <p>No attendance yet</p> : byClass ? <>{classes.length > 0 && classTable(false)}{both && dayTable(true)}</> : <>{days.length > 0 && <><AttendanceMonth rows={days} signs={signs} open={open} onOpen={show} name={monthName} word={(s) => t(`attendance.${s}`)} /></>}{classes.length > 0 && classTable(both)}</>}
      </>}
      {sent.length > 0 && (
        <Records title="Corrections" named rows={sent} rowKey={(c) => `f${c.id}`} name={(c) => `${fixWhat(c)}, ${d(c.on_date)}`} none="" open={open} onOpen={show}
          cols={[
            { head: "Date", cell: (c) => <span className="whitespace-nowrap">{d(c.on_date)}</span>, width: "15%" },
            { head: "Class", cell: fixWhat, lead: true, width: "28%" },
            { head: "Reason", cell: (c) => <span className="line-clamp-2">{c.reason}</span> },
            { head: "Status", cell: (c) => fixState(c.status), align: "c", width: "15%" },
          ]} />
      )}
      {punches.length > 0 && (
        <Records title="Your punches, last 15 days" named rows={punches} rowKey={(p) => `${p.at}${p.machine}`} name={(p) => p.at} page={8} none=""
          cols={[
            { head: "Date", cell: (p) => <span className="whitespace-nowrap">{d(p.at)}</span>, lead: true, width: "20%" },
            { head: "Time", cell: (p) => <span className="whitespace-nowrap">{new Intl.DateTimeFormat(intlTag[locale], { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(p.at))}</span>, width: "15%" },
            { head: "Machine", cell: (p) => p.machine },
            { head: "In or out", cell: (p) => (p.direction === "out" ? "Out" : "In"), width: "15%" },
            { head: "Result", cell: (p) => p.outcome, width: "24%" },
          ]} />
      )}
      <SidePanel open={!!panel} title={panel?.title ?? ""} onClose={() => show(null)} foot={panel && "foot" in panel ? panel.foot : undefined}>{panel?.body}</SidePanel>
      <ConfirmDialog open={!!leaving} title="Leave this page?" confirm="Leave" keep="Go back" onClose={() => setLeaving(null)} onConfirm={() => { const to = leaving?.to ?? null; setLeaving(null); go(to); }}>
        <p>You haven&apos;t sent this yet. Your changes will be lost.</p>
      </ConfirmDialog>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

/** A college student's "Attendance and topics": one menu item, attendance first, topics a press away. */
export function AttendanceTabs({ tab }: { tab: "attendance" | "topics" }) {
  return <Tabs label="Attendance and topics" items={[{ href: "/dashboard/lectures", label: "Attendance", active: tab === "attendance" }, { href: "/dashboard/lectures?tab=topics", label: "Topics and materials", active: tab === "topics" }]} />;
}
