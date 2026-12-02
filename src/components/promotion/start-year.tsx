import Link from "@/components/ui/hover-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { fmtDay, fmtMoney } from "@/components/fees/shared";
import type { YearSwitchCheck } from "@/lib/data/promotion";
import { StartYearButton } from "./start-year-button";

// "Start the new year" (0802). The card on the Promotion page, and the checklist screen (?start=1) behind it.

const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString("en-IN")} ${v === 1 ? one : many}`;

// The short card at the top of the Promotion page.
export function StartYearCard({ check }: { check: YearSwitchCheck }) {
  if (check.state === "no_next_year") {
    const s = check.last_switch;
    if (!s || s.undone_at) return null;
    return (
      <p className="mb-4 text-[13px] text-ink-700">
        {s.to} was started on {fmtDay(s.switched_at.slice(0, 10))}{s.by ? ` by ${s.by}` : ""}. {s.from} stays readable everywhere.
      </p>
    );
  }
  if (check.state !== "ready" || !check.to || !check.facts) return null;
  const p = check.facts.promotion;
  const blocked = (check.blocks ?? []).length > 0;
  return (
    <Card className="mb-5">
      <CardHeader eyebrow="Start the new year" title={`${check.from?.name} → ${check.to.name}`}
        action={<Link prefetch={false} href="/dashboard/promotion?start=1" className="inline-flex h-8 items-center rounded-sm border border-hair bg-panel px-3 text-[13px] font-medium text-ink-900 hover:bg-gold-100">Check and start</Link>} />
      <CardBody className="text-[13px] text-ink-700">
        {blocked
          ? <>Promotion first: {n(p.pending, "student")} still {p.pending === 1 ? "has" : "have"} no outcome for {check.to.name}. When every class is done, start {check.to.name} here so everyone sees it.</>
          : <>Every class has its outcome. Starting {check.to.name} makes it the current year for staff, students and parents; {check.from?.name} stays readable.</>}
      </CardBody>
    </Card>
  );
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
      ? `${n(p.pending, "student")} of ${p.students.toLocaleString("en-IN")} still need an outcome (promoted, kept back or leaving): ${p.classes.slice(0, 6).map((x) => `${x.class} (${x.pending})`).join(", ")}${p.classes.length > 6 ? ` and ${p.classes.length - 6} more` : ""}.`
      : `All ${n(p.students, "student")} have an outcome for ${to}.` });
  if (he) {
    out.push({ key: "final_year", title: "Final-year students", state: w.has("final_year") ? "warn" : "ok", href: "/dashboard/graduation", link: "Open graduation",
      detail: p.final_year_pending > 0
        ? `${n(p.final_year_pending, "student")} in a final programme year are still on the rolls. They finish through Graduation; mark here only anyone kept back or leaving.`
        : "No final-year student is waiting." });
  }
  const r = f.results;
  const pendingResults = r.assessments + r.sessions + r.course_results;
  out.push({ key: "results", title: "Marks and results released", state: pendingResults > 0 ? "warn" : "ok", href: he ? "/dashboard/exam-cell" : "/dashboard/marks", link: "Open",
    detail: pendingResults > 0
      ? [r.assessments && `${n(r.assessments, "assessment")} not released`, r.sessions && `${n(r.sessions, "exam")} not published`, r.course_results && `${n(r.course_results, "course result")} not published`].filter(Boolean).join(", ") + ` in ${from}. They stay where they are and can be released after the switch.`
      : `Everything in ${from} is released.` });
  out.push({ key: "fees", title: `Fee amounts for ${to}`, state: w.has("fees") ? "warn" : "ok", href: "/dashboard/settings/fees", link: "Set amounts",
    detail: f.fees.structure_rows > 0 ? `${n(f.fees.structure_rows, "amount")} set.` : `None yet${f.fees.structure_last_year ? ` (${from} had ${f.fees.structure_last_year}); use Fill from last year` : ""}. Bills for ${to} can't be raised until they are.` });
  if (f.fees.open_bills > 0) {
    out.push({ key: "arrears", title: `Unpaid bills of ${from}`, state: "warn", href: "/dashboard/fees?view=dues", link: "Dues list",
      detail: `${n(f.fees.open_bills, "bill")}, ${fmtMoney(f.fees.open_amount)} pending. They stay on the Dues list and can still be collected.` });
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

// The full checklist screen.
export function YearSwitchChecklist({ check, canStart }: { check: YearSwitchCheck; canStart: boolean }) {
  if (check.state !== "ready" || !check.to || !check.from || !check.facts) {
    return <p className="text-[14px] text-ink-700">There is no next year to start. The office creates it on this page first.</p>;
  }
  const list = rows(check);
  const blocked = list.some((r) => r.state === "block");
  const warns = list.filter((r) => r.state === "warn").length;
  return (
    <Card>
      <CardHeader eyebrow={`Start ${check.to.name}`} title={`${fmtDay(check.to.start_date)} to ${fmtDay(check.to.end_date)}`} />
      <CardBody className="p-0">
        <ul>
          {list.map((r, i) => (
            <li key={r.key} className={`flex items-start gap-3 px-4 py-3 ${i ? "border-t border-hair" : ""}`}>
              <span aria-hidden className={`mt-0.5 inline-flex h-5 shrink-0 items-center rounded-xs px-1.5 text-[11px] font-semibold ${r.state === "ok" ? "bg-up-soft text-up" : r.state === "warn" ? "bg-watch-soft text-watch" : "bg-down-soft text-down"}`}>
                {r.state === "ok" ? "Ready" : r.state === "warn" ? "Check" : "Must finish"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold text-ink-900">{r.title}</div>
                <div className="text-[13px] text-ink-700">{r.detail}</div>
              </div>
              {r.href && r.state !== "ok" && <Link prefetch={false} href={r.href} className="shrink-0 text-[13px] font-medium text-[#0F6CBD] hover:underline">{r.link}</Link>}
            </li>
          ))}
        </ul>
        <div className="space-y-2 border-t border-hair px-4 py-3">
          <p className="text-[13px] text-ink-700">
            Starting {check.to.name} makes it the current year for everyone: staff, students and parents see {check.to.name} straight away.
            {" "}{check.from.name} stays readable (marks, attendance, fees and reports). It can&apos;t be undone from here; if it was started by mistake, ask CampusTwin Support the same day.
          </p>
          {blocked
            ? <p className="text-[13px] font-medium text-down">Finish promotion first. Nothing else stops the start.</p>
            : canStart
              ? <StartYearButton fromYear={check.from.id} toYear={check.to.id} toName={check.to.name} warnings={warns} />
              : <p className="text-[13px] text-ink-500">The office or the head starts the new year.</p>}
        </div>
      </CardBody>
    </Card>
  );
}
