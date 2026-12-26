import { fmtDay, fmtMoney } from "@/components/fees/shared";
import type { YearSwitchCheck } from "@/lib/data/promotion";
import { StartYearButton } from "./start-year-button";
import { Records } from "@/components/student/record-list";
import { State } from "@/components/student/records";
import { Btn, Empty, PageHead } from "@/ui/parts";

// "Start the new year" (0802). The button on the Promotion page, and the checklist screen (?start=1) behind it.

const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString("en-IN")} ${v === 1 ? one : many}`;

/** For the head of the Promotion page: the way to the checklist, when the next year can be started. */
export function StartYearLink({ check }: { check: YearSwitchCheck | null }) {
  return check?.state === "ready" && check.to && check.facts ? <Btn href="/dashboard/promotion?start=1">Start {check.to.name}</Btn> : null;
}
/** Once started: when, and by whom. */
export function StartedLine({ check }: { check: YearSwitchCheck | null }) {
  const s = check?.state === "no_next_year" ? check.last_switch : null;
  return s && !s.undone_at ? <p className="mb-5">{s.to} was started on {fmtDay(s.switched_at.slice(0, 10))}{s.by ? ` by ${s.by}` : ""}. {s.from} stays readable everywhere.</p> : null;
}

type Row = { key: string; title: string; detail: string; state: "ok" | "warn" | "block"; href?: string; link?: string };

function rows(c: YearSwitchCheck): Row[] {
  const f = c.facts!;
  const he = f.higher_ed;
  const to = c.to!.name, from = c.from?.name ?? "last year";
  const w = new Set(c.warnings ?? []);
  const out: Row[] = [];
  const p = f.promotion;
  out.push({ key: "promotion", title: he ? "Promotion for every programme year" : "Promotion for every class",
    state: p.pending > 0 ? "block" : "ok", href: "/dashboard/promotion", link: "Open promotion",
    detail: p.pending > 0
      ? `${n(p.pending, "student")}/${p.students.toLocaleString("en-IN")} still need an outcome (promoted, kept back or leaving): ${p.classes.slice(0, 6).map((x) => `${x.class} (${x.pending})`).join(", ")}${p.classes.length > 6 ? ` and ${p.classes.length - 6} more` : ""}.`
      : `All ${n(p.students, "student")} have an outcome for ${to}.` });
  if (he) {
    out.push({ key: "final_year", title: "Final-year students", state: w.has("final_year") ? "warn" : "ok", href: "/dashboard/graduation", link: "Open graduation",
      detail: p.final_year_pending > 0
        ? `${n(p.final_year_pending, "student")} in a final programme year are still on the rolls. They finish through Graduation; mark here only anyone kept back or leaving.`
        : "No final-year student is waiting." });
  }
  const r = f.results;
  const pendingResults = r.assessments + r.sessions + r.course_results;
  out.push({ key: "results", title: "Marks and results released", state: pendingResults > 0 ? "warn" : "ok", href: he ? "/dashboard/results" : "/dashboard/marks", link: "Open",
    detail: pendingResults > 0
      ? [r.assessments && `${n(r.assessments, "assessment")} not released`, r.sessions && `${n(r.sessions, "exam")} not published`, r.course_results && `${n(r.course_results, "course result")} not published`].filter(Boolean).join(", ") + ` in ${from}. They stay where they are and can be released after the switch.`
      : `Everything in ${from} is released.` });
  out.push({ key: "fees", title: `Fee amounts for ${to}`, state: w.has("fees") ? "warn" : "ok", href: "/dashboard/settings/fees", link: "Set amounts",
    detail: f.fees.structure_rows > 0 ? `${n(f.fees.structure_rows, "amount")} set.` : `None yet${f.fees.structure_last_year ? ` (${from} had ${f.fees.structure_last_year}); use Fill from last year` : ""}. Bills for ${to} can't be raised until they are.` });
  if (f.fees.open_bills > 0) {
    out.push({ key: "arrears", title: `Unpaid bills of ${from}`, state: "warn", href: "/dashboard/fees?view=dues", link: "Dues list",
      detail: `${n(f.fees.open_bills, "bill")}${f.fees.open_amount == null ? " " : ", "}${f.fees.open_amount == null ? "" : `${fmtMoney(f.fees.open_amount)} `}pending. They stay on the Dues list and can still be collected.` });
  }
  const s = f.setup;
  out.push({ key: "timetable", title: `Timetable for ${to}`, state: w.has("timetable") ? "warn" : "ok", href: "/dashboard/schedule/generate", link: "Open timetable",
    detail: s.sections === 0 ? `No section has students in ${to} yet.` : `${s.timetable_sections} of ${n(s.sections, "section")} with students have a timetable.` });
  out.push({ key: "allotments", title: "Teachers given their classes", state: w.has("allotments") ? "warn" : "ok", href: "/dashboard/settings/teachers", link: "Open staff",
    detail: s.allotments > 0 ? `${n(s.allotments, "allotment")} for ${to}.` : `None for ${to} yet${s.allotments_last_year ? ` (${from} had ${s.allotments_last_year})` : ""}.` });
  if (s.transport_last_year > 0) out.push({ key: "transport", title: "Bus riders", state: w.has("transport") ? "warn" : "ok", href: "/dashboard/settings/transport", link: "Open transport",
    detail: `${s.transport} riders for ${to} (${from}: ${s.transport_last_year}).` });
  if (s.concessions_last_year > 0) out.push({ key: "concessions", title: "Fee concessions", state: w.has("concessions") ? "warn" : "ok", href: "/dashboard/fees?view=collect", link: "Open fees",
    detail: `${s.concessions} for ${to} (${from}: ${s.concessions_last_year}).` });
  if (he && f.semesters) {
    const next = f.semesters.next_year;
    out.push({ key: "semesters", title: `Semesters of ${to}`, state: next.length ? "ok" : "warn", href: "/dashboard/settings/programmes", link: "Open programmes",
      detail: next.length
        ? `${next.length} set; the ${next[0].kind} semester (from ${fmtDay(next[0].starts_on)}) becomes the current one.`
        : `None yet. Starting adds ${f.semesters.this_year.map((x) => x.kind).join(" and ") || "no"} semesters with ${from}'s dates moved on a year, and makes the first one current. Change the dates in Settings, Programmes.` });
  }
  return out;
}

/** The checklist: what must be finished first, then what to look at, then what is ready. */
export function YearSwitchChecklist({ check, canStart, back }: { check: YearSwitchCheck; canStart: boolean; back: { href: string; label: string } }) {
  if (check.state !== "ready" || !check.to || !check.from || !check.facts) return <><PageHead title="Start the new year" back={back} /><Empty art="no-school-year" icon="calendar" title="No next year yet" line="Create it on the Promotion page first." /></>;
  const list = rows(check), of = (s: Row["state"]) => list.filter((r) => r.state === s);
  const blocked = of("block").length > 0, warns = of("warn").length;
  return (
    <>
      <PageHead title={`Start ${check.to.name}`} back={back}>{!blocked && canStart && <StartYearButton fromYear={check.from.id} toYear={check.to.id} fromName={check.from.name} toName={check.to.name} warnings={warns} />}</PageHead>
      <p className="mb-5">{check.to.name} runs from {fmtDay(check.to.start_date)} to {fmtDay(check.to.end_date)}. {blocked ? "Finish promotion first; nothing else stops the start." : warns ? "What needs a look does not stop the start." : "Everything is ready."}{!canStart && " Only the office or the head can start the year."}</p>
      <Records label="Before the new year" columns={[{ label: "Check", width: "27%" }, { label: "Now" }, { label: "State", width: "15%" }]}
        rows={[...of("block"), ...of("warn"), ...of("ok")].map((r) => ({ id: r.key, name: r.title, href: r.state !== "ok" ? r.href : undefined, cells: [r.title, r.detail, r.state === "ok" ? <State key="s" kind="ok" word="Ready" /> : <State key="s" kind="act" word={r.state === "warn" ? "Look at it" : "Finish first"} />] }))} />
    </>
  );
}
