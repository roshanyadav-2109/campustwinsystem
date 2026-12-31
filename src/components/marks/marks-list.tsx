"use client";
// The teacher's marks: every exam of their classes and subjects this year in one table. A row opens the sheet to type in.
// The filters are kept in the address, so the list comes back as it was left.
import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useI18n } from "@/i18n/provider";
import { fmtDate } from "@/i18n/format";
import { useNavigate } from "@/components/nav-progress";
import { Btn, Chip, Empty, Filter, FilterBar, PageHead } from "@/ui/parts";
import { Bar, Insight, InsightRow, OpenButton } from "@/ui/kit";
import { GoRow } from "@/components/teacher/go-row";
import { markState, type State } from "@/components/marks/state";
import { PhoneMarks } from "@/phone/marks";
import tb from "@/components/teacher/teacher.module.css";

export type SheetRow = {
  id: number; name: string; date: string; max: number; released: boolean; approval: "draft" | "submitted" | "returned";
  sectionId: number; cls: string; subjectId: number; subject: string; entered: number; size: number;
};
const WORD: Record<State, string> = { draft: "Draft", submitted: "With principal", returned: "Returned", released: "Released" };
export function MarkStateWord({ state }: { state: State }) {
  return state === "released" ? <Chip tone="ok">{WORD[state]}</Chip> : state === "returned" ? <Chip tone="bad">{WORD[state]}</Chip> : <Chip>{WORD[state]}</Chip>;
}
const num = (n: number) => n.toLocaleString("en-IN");

export function MarksList({ rows, years, yearId, sections, sectionId, oneSection, subjects, school, today, tools }: {
  rows: SheetRow[];
  years: { id: number; name: string; is_current: boolean }[]; yearId: number;
  sections: { id: number; label: string }[]; sectionId: number | null;
  /** the office and the exam cell see every class, so theirs are read one class at a time */
  oneSection: boolean;
  subjects: { id: number; name: string }[];
  /** schools send marks to the principal; colleges and universities release them themselves */
  school: boolean;
  today: string;
  tools: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const path = usePathname();
  const params = useSearchParams();
  const subject = params.get("subject") ?? "", state = params.get("state") ?? "";
  const cls = oneSection ? String(sectionId ?? "") : params.get("section") ?? "";

  const address = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    const q = next.toString();
    return q ? `${path}?${q}` : path;
  };
  // the rows are all here already: these filters only choose among them
  const choose = (patch: Record<string, string>) => window.history.replaceState(null, "", address(patch));
  const current = years.find((y) => y.is_current)?.id;

  const inScope = rows.filter((r) => (!cls || String(r.sectionId) === cls) && (!subject || String(r.subjectId) === subject));
  const missing = (r: SheetRow) => (r.date <= today ? Math.max(0, r.size - r.entered) : 0);
  const open = inScope.filter((r) => !r.released);
  const toEnter = open.filter((r) => missing(r) > 0);
  const left = toEnter.reduce((n, r) => n + missing(r), 0);
  const due = inScope.filter((r) => r.date <= today), dueAll = due.reduce((n, r) => n + r.size, 0);
  const ready = open.filter((r) => r.size > 0 && r.entered >= r.size && r.approval !== "submitted");
  const released = inScope.filter((r) => r.released);
  const returned = open.filter((r) => r.approval === "returned"), waiting = open.filter((r) => r.approval === "submitted");
  const [upTo, setUpTo] = useState(25);
  const shown = inScope.filter((r) => !state || (state === "enter" ? !r.released && missing(r) > 0 : markState(r.released, school ? r.approval : null) === state))
    // what still needs marks comes first, then the newest exam
    .sort((a, b) => Number(!b.released && missing(b) > 0) - Number(!a.released && missing(a) > 0) || b.date.localeCompare(a.date));

  const back = params.toString();
  const hrefOf = (r: SheetRow) => `/dashboard/marks?section=${r.sectionId}&subject=${r.subjectId}&year=${yearId}&assessment=${r.id}${back ? `&back=${encodeURIComponent(back)}` : ""}`;
  const changed = !!subject || !!state || (!oneSection && !!cls);
  const exams = (n: number) => `${num(n)} ${n === 1 ? "exam" : "exams"}`;

  return (
    <div>
      <PageHead title={t("marks.title")}>{tools}</PageHead>
      {rows.length > 0 && (
        <InsightRow className="[&>section]:min-h-0!">
          <Insight title="Marks to enter" figure={num(left)} word={left ? exams(toEnter.length) : undefined}>
            {dueAll > 0 && <Bar pct={((dueAll - left) / dueAll) * 100} label={`${num(dueAll - left)} of ${num(dueAll)} marks entered`} />}
          </Insight>
          <Insight title={school ? "Ready to send" : "Ready to release"} figure={num(ready.length)} word={`/${exams(open.length)}`}>
            {open.length > 0 && <Bar pct={(ready.length / open.length) * 100} label={`${ready.length} of ${open.length} exams have every mark`} />}
          </Insight>
          {school && (returned.length > 0
            ? <Insight title="Returned" figure={num(returned.length)} bad word={`/${exams(inScope.length)}`}><Bar pct={(returned.length / inScope.length) * 100} label={`${returned.length} of ${inScope.length} exams returned`} /></Insight>
            : <Insight title="With principal" figure={num(waiting.length)} word={`/${exams(inScope.length)}`}><Bar pct={inScope.length ? (waiting.length / inScope.length) * 100 : 0} label={`${waiting.length} of ${inScope.length} exams with the principal`} /></Insight>)}
          <Insight title="Released" figure={num(released.length)} word={`/${exams(inScope.length)}`}>
            {inScope.length > 0 && <Bar pct={(released.length / inScope.length) * 100} label={`${released.length} of ${inScope.length} exams released`} />}
          </Insight>
        </InsightRow>
      )}
      <FilterBar label="Marks filters" clear={changed ? () => choose({ subject: "", state: "", ...(oneSection ? {} : { section: "" }) }) : undefined}>
        <Filter label={t("common.year")} value={String(yearId)} changed={!!current && yearId !== current} onChange={(v) => navigate(address({ year: v }))}
          options={years.map((y) => ({ value: String(y.id), label: y.name }))} />
        <Filter label={t("common.class")} value={cls} changed={!oneSection && !!cls}
          onChange={(v) => (oneSection ? navigate(address({ section: v, subject: "" })) : choose({ section: v }))}
          options={[...(oneSection ? [] : [{ value: "", label: "All" }]), ...sections.map((s) => ({ value: String(s.id), label: s.label }))]} />
        <Filter label={t("common.subject")} value={subject} changed={!!subject} onChange={(v) => choose({ subject: v })}
          options={[{ value: "", label: "All" }, ...subjects.map((s) => ({ value: String(s.id), label: s.name }))]} />
        <Filter label="Status" value={state} changed={!!state} onChange={(v) => choose({ state: v })}
          options={[{ value: "", label: "All" }, { value: "enter", label: "Marks to enter" }, { value: "draft", label: WORD.draft },
            ...(school ? [{ value: "submitted", label: WORD.submitted }, { value: "returned", label: WORD.returned }] : []), { value: "released", label: WORD.released }]} />
      </FilterBar>
      {shown.length === 0 ? (
        rows.length === 0 ? <Empty art="no-exams" icon="exams" title="No exams yet" /> : <Empty art="no-results" icon="exams" title="No exams match" action={<Btn size={28} onClick={() => choose({ subject: "", state: "", ...(oneSection ? {} : { section: "" }) })}>Clear filters</Btn>} />
      ) : (
        <><PhoneMarks rows={shown.slice(0, upTo).map((r) => { const s = markState(r.released, school ? r.approval : null); return { id: r.id, subject: r.subject, exam: r.name, cls: r.cls, day: fmtDate(locale, r.date, { day: "numeric", month: "short" }), entered: r.entered, size: r.size, state: s, word: WORD[s], href: hrefOf(r) }; })} />
        <table className={`w-full text-left max-lg:hidden ${tb.table}`}>
          <thead>
            <tr>
              <th>Exam</th><th>{t("common.subject")}</th><th>{t("common.class")}</th><th className="max-lg:hidden">{t("attendance.date")}</th>
              <th className="text-center max-lg:hidden">Out of</th><th>Entered</th><th className="max-lg:hidden">Status</th><th className="kc-go"><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, upTo).map((r) => (
              <GoRow key={r.id} href={hrefOf(r)}>
                <th scope="row">{r.name}<span className="block text-[12px] font-normal lg:hidden">{fmtDate(locale, r.date, { day: "numeric", month: "short" })}</span></th>
                <td>{r.subject}</td>
                <td className="whitespace-nowrap">{r.cls}</td>
                <td className="whitespace-nowrap tabular-nums max-lg:hidden">{fmtDate(locale, r.date, { day: "numeric", month: "short", year: "numeric" })}</td>
                <td className="text-center tabular-nums max-lg:hidden">{r.max}</td>
                <td className="whitespace-nowrap tabular-nums">
                  <span className="inline-flex items-center gap-3">
                    <span className="max-lg:hidden"><Bar width={72} pct={r.size ? (r.entered / r.size) * 100 : 0} label={`${r.entered} of ${r.size} entered`} /></span>
                    {r.entered}/{r.size}
                  </span>
                  <span className="mt-0.5 block lg:hidden"><MarkStateWord state={markState(r.released, school ? r.approval : null)} /></span>
                </td>
                <td className="max-lg:hidden"><MarkStateWord state={markState(r.released, school ? r.approval : null)} /></td>
                <td className="kc-go"><OpenButton href={hrefOf(r)} label={`Marks, ${r.name}, ${r.subject}, ${r.cls}`} /></td>
              </GoRow>
            ))}
          </tbody>
        </table></>
      )}
      {shown.length > upTo && <p className="more-row">{upTo}/{shown.length}<Btn size={28} onClick={() => setUpTo((n) => n + 50)}>Show more</Btn></p>}
    </div>
  );
}
