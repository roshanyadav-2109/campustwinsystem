"use client";
// Topics and materials, for a student and for a parent (approved patterns, 24 Dec 2026): one subject at a time. How much of the
// syllabus is done and what the teacher keeps at hand come first, then every class with what was taught, then the syllabus itself.
import { useState } from "react";
import { BarList, Filter, FilterBar } from "@/ui/parts";
import { AttendanceMark, FactsRow, FactsTable, Insight, InsightRow, SidePanel } from "@/ui/kit";
import { BlockTicks } from "@/ui/block-ticks";
import { materialLink, planFileLink } from "@/app/dashboard/lessons/actions";
import type { FeedRow, PlanRow, ProgressRow, TopicOutcome } from "@/components/lessons/lessons";
import { day, Notice, openLink, Records, State, useAct } from "./records";

type Item = { href: string; label: string; active: boolean };
type Material = { id: number; title: string; url: string | null };

export function StudentTopics({ students, subjects, feed, progress, pinned, plans, outcomes }: { /** a parent's children, when there are several */ students: Item[]; subjects: Item[]; feed: FeedRow[]; progress: ProgressRow[]; pinned: (Material & { on_date: string })[]; /** lessons planned ahead */ plans: PlanRow[]; outcomes: TopicOutcome[] }) {
  const act = useAct();
  const [open, setOpen] = useState<string | null>(null);
  const [covered, setCovered] = useState<string[]>([]);
  const units = [...new Map(progress.map((r) => [r.unit_id, r.unit])).entries()].map(([id, name]) => {
    const topics = progress.filter((r) => r.unit_id === id && r.topic_id);
    return { id, name, n: topics.length, done: topics.filter((r) => r.covered_on).length };
  });
  const topics = progress.filter((r) => r.topic_id);
  const done = topics.filter((r) => r.covered_on).length;
  // ticked under the units: only "Still to come" draws what is left, and a single tick narrows the syllabus list
  const only = covered.length === 1 ? covered[0] : null, left = only === "left";
  const syllabus = only ? topics.filter((r) => !!r.covered_on === (only === "done")) : topics.length ? topics : progress;
  const taught = (l: FeedRow) => l.topics.map((x) => x.title).join(", ") || l.summary || "";
  const mark = (s: string | null, word?: boolean) => (!s ? null : s === "present" || s === "absent" || s === "leave" ? <AttendanceMark status={s} word={word} />
    : s === "late" ? <State kind="ok" word="Late" full={word} /> : <State kind="word" word={{ half_day: "Half day", excused: "Excused", holiday: "Holiday" }[s] ?? s} />);
  // a link opens at once; a file is asked for first, and opens in a new tab
  const file = (m: Material) => m.url ? <a href={m.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-[3px]">{m.title}</a>
    : <button type="button" className="text-left underline underline-offset-[3px]" disabled={act.pending} onClick={() => act.make(() => openLink(() => materialLink(m.id)))}>{m.title}</button>;
  const reach = new Map(outcomes.map((o) => [o.topic_id, o.outcome]));
  const plan = open?.startsWith("p") ? plans.find((p) => `p${p.id}` === open) : undefined;
  const lesson = open?.startsWith("l") ? feed.find((l) => `l${l.id}` === open) : undefined;
  const withTopics = units.filter((u) => u.n > 0);

  const insights = [
    topics.length > 0 && <Insight key="done" title="Syllabus covered" figure={`${Math.round((done / topics.length) * 100)}%`} word={`${done}/${topics.length} topics`} />,
    withTopics.length > 1 && (
      <Insight key="units" title="By unit"><div className="[&_.ct-bl-row]:min-h-5!"><BarList label={left ? "Syllabus still to come by unit" : "Syllabus covered by unit"} max={100} limit={6} empty={left ? "All covered" : "Not started"} items={withTopics.map((u) => { const k = left ? u.n - u.done : u.done; return { key: String(u.id), label: u.name, value: (k / u.n) * 100, text: `${k}/${u.n}`, note: `${u.name}: ${k}/${u.n} topics` }; })} /></div>
        {done > 0 && done < topics.length && <BlockTicks label="Topics" options={[{ key: "done", label: "Covered" }, { key: "left", label: "Still to come" }]} value={covered} onChange={setCovered} />}</Insight>
    ),
    pinned.length > 0 && (
      <Insight key="pinned" title="Materials"><ul className="space-y-1">{pinned.slice(0, 4).map((m) => <li key={m.id} className="truncate" title={m.title}>{file(m)}</li>)}</ul>
        {pinned.length > 4 && <button type="button" className="mt-2 underline underline-offset-[3px]" onClick={() => setOpen("pinned")}>All {pinned.length} materials</button>}</Insight>
    ),
  ].filter(Boolean);

  return (
    <div>
      {(students.length > 1 || subjects.length > 1) && (
        <FilterBar label="Whose, and which subject">
          {students.length > 1 && <Filter label="Student" items={students} />}
          {subjects.length > 1 && <Filter label="Subject" items={subjects} />}
        </FilterBar>
      )}
      {subjects.length === 0 ? <p>No subjects found for this year yet</p> : (
        <>
          {insights.length > 1 ? <InsightRow>{insights}</InsightRow> : <FactsRow facts={[["Subject", subjects.length === 1 && subjects[0].label], ["Syllabus covered", topics.length > 0 && `${done}/${topics.length} topics`], ["Materials", pinned.length > 0 && <span className="flex flex-wrap gap-x-4">{pinned.map((m) => <span key={m.id}>{file(m)}</span>)}</span>]]} />}
          {plans.length > 0 && <Records title="Coming classes" named rows={plans} rowKey={(p) => `p${p.id}`} name={(p) => `${day(p.on_date)}${p.period ? `, period ${p.period}` : ""}`} page={8} none="" open={open} onOpen={setOpen}
            cols={[
              { head: "Date", cell: (p) => <span className="whitespace-nowrap">{day(p.on_date)}</span>, width: "13%" },
              { head: "Period", cell: (p) => p.period, width: "9%" },
              { head: "Topic", cell: (p) => <span className="line-clamp-2">{p.topics.map((x) => x.title).join(", ")}</span>, lead: true },
              { head: "Read before class", cell: (p) => <span className="line-clamp-2">{p.read_first || [...p.links, ...p.files].map((x) => x.title).join(", ")}</span>, width: "40%" },
            ]} />}
          <Records title="Classes" named={plans.length > 0} rows={feed} rowKey={(l) => `l${l.id}`} name={(l) => `${day(l.on_date)}${l.period ? `, period ${l.period}` : ""}`} page={16} none="No classes recorded yet" open={open} onOpen={setOpen}
            cols={[
              { head: "Date", cell: (l) => <span className="whitespace-nowrap">{day(l.on_date)}</span>, width: "13%" },
              { head: "Period", cell: (l) => l.period, width: "9%" },
              { head: "Topic", cell: (l) => <span className="line-clamp-2">{taught(l)}</span>, lead: true },
              { head: "Teacher", cell: (l) => l.teacher, width: "19%" },
              { head: "Materials", cell: (l) => l.materials.length || null, width: "11%" },
              { head: "Attendance", cell: (l) => mark(l.attended), align: "c", width: "12%" },
            ]} />
          {progress.length > 0 && (
            <Records title="Syllabus" named rows={syllabus} rowKey={(r) => `${r.unit_id}-${r.topic_id ?? 0}`} name={(r) => r.topic ?? r.unit} page={16} none=""
              filters={[{ key: "u", label: "Unit", all: "All units", options: units.map((u) => ({ value: String(u.id), label: u.name })), test: (r, v) => String(r.unit_id) === v },
                { key: "c", label: "Covered", all: "All topics", options: [{ value: "yes", label: "Covered" }, { value: "no", label: "Still to come" }], test: (r, v) => !!r.covered_on === (v === "yes") }]}
              cols={[
                { head: "Unit", cell: (r) => r.unit, width: "30%" },
                { head: "Topic", cell: (r) => r.topic, lead: true },
                ...(outcomes.some((o) => o.outcome) ? [{ head: "After it, you can", cell: (r: ProgressRow) => (r.topic_id ? reach.get(r.topic_id) : null) }] : []),
                { head: "Covered on", cell: (r) => r.covered_on && <span className="whitespace-nowrap">{day(r.covered_on)}</span>, width: "18%" },
              ]} />
          )}
        </>
      )}
      <SidePanel open={!!lesson || !!plan || open === "pinned"} title={lesson || plan ? day((lesson ?? plan)!.on_date) : "Materials"} onClose={() => setOpen(null)}>
        {lesson ? (
          <FactsTable facts={[["Period", lesson.period], ["Teacher", lesson.teacher], ["For", lesson.course_wide && "All sections"], ["Unit", [...new Set(lesson.topics.map((x) => x.unit))].join(", ")], ["Topic", lesson.topics.map((x) => x.title).join(", ")],
            ["About", lesson.summary && <span className="whitespace-pre-line">{lesson.summary}</span>], ["Attendance", mark(lesson.attended, true)],
            ["Materials", lesson.materials.length > 0 && <ul className="space-y-1">{lesson.materials.map((m) => <li key={m.id}>{file(m)}</li>)}</ul>]]} />
        ) : plan ? (
          <FactsTable facts={[["Period", plan.period], ["Teacher", plan.teacher], ["Topic", plan.topics.map((x) => x.title).join(", ")], ["Read before class", plan.read_first && <span className="whitespace-pre-line">{plan.read_first}</span>],
            ["Links and files", plan.links.length + plan.files.length > 0 && <ul className="space-y-1">{plan.links.map((l, i) => <li key={`l${i}`}><a href={l.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-[3px]">{l.title}</a></li>)}
              {plan.files.map((x) => <li key={x.id}><button type="button" className="text-left underline underline-offset-[3px]" disabled={act.pending} onClick={() => act.make(() => openLink(() => planFileLink(x.id)))}>{x.title}</button></li>)}</ul>]]} />
        ) : open === "pinned" && <FactsTable facts={pinned.map((m) => [day(m.on_date), file(m)])} />}
      </SidePanel>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}
