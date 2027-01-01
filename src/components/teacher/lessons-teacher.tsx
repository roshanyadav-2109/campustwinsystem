"use client";
// A teacher's lessons for one class and subject: what each lecture covered, the syllabus, and the files kept for the class.
// Logging a lesson and changing the syllabus open at the side; a lesson opens at the side with its files.
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addLessonFile, logLesson, materialLink, pinMaterial, removeMaterial, saveSyllabus, signLessonUpload } from "@/app/dashboard/lessons/actions";
import type { CoOption, FeedRow, PlanRow, ProgressRow, TopicOutcome } from "@/components/lessons/lessons";
import { PlanForm } from "@/components/lessons/plan-form";
import { TopicOutcomeForm } from "@/components/lessons/topic-outcome";
import { StudyMaterial } from "@/components/lessons/study-material";
import { Btn, Empty, Filter, FilterBar, Fld, IconBtn, Input, Note, PageHead, Textarea } from "@/ui/parts";
import { Bar, Checkbox, ConfirmDialog, FactsTable, Insight, InsightRow, OpenButton, SidePanel, Sign, StateButton } from "@/ui/kit";
import { onControl } from "./go-row";
import tb from "./teacher.module.css";

type Msg = { ok: boolean; text: string } | null;
type Res = { id: number; title: string; url: string | null; file: boolean; on_date: string };
type Unit = { title: string; topics: { id: number; title: string; covered: string | null }[] };
const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

function units(rows: ProgressRow[]): Unit[] {
  const m = new Map<number, Unit>();
  for (const r of rows) {
    if (!m.has(r.unit_id)) m.set(r.unit_id, { title: r.unit, topics: [] });
    if (r.topic_id) m.get(r.unit_id)!.topics.push({ id: r.topic_id, title: r.topic ?? "", covered: r.covered_on });
  }
  return [...m.values()];
}

// Opens a link, or a private file through a fresh address (the tab is opened on the press, or the browser would block it).
function useOpenFile(say: (m: Msg) => void) {
  return async (m: { id: number; url: string | null }) => {
    const w = window.open("about:blank", "_blank");
    const r = await materialLink(m.id);
    if (r.ok && w) { w.opener = null; w.location.href = r.url; } else { w?.close(); say({ ok: false, text: r.ok ? "Allow pop-ups to open the file." : r.error }); }
  };
}
function FileLink({ m, open }: { m: { id: number; title: string; url: string | null }; open: (m: { id: number; url: string | null }) => void }) {
  const cls = "min-w-0 text-left font-medium underline-offset-2 hover:underline";
  return m.url ? <a href={m.url} target="_blank" rel="noopener noreferrer" className={cls}>{m.title}</a> : <button type="button" className={cls} onClick={() => open(m)}>{m.title}</button>;
}

export function LessonsTeacher({ classes, subjects, sectionId, subjectId, classId, feed, progress, resources, plans, outcomes, cos, today, otherSections, higherEd, tutor = false }: {
  classes: { href: string; label: string; active: boolean }[]; subjects?: { href: string; label: string; active: boolean }[]; sectionId: number; subjectId: number; classId: number | null;
  feed: FeedRow[]; progress: ProgressRow[]; resources: Res[]; plans: PlanRow[]; outcomes: TopicOutcome[]; cos: CoOption[]; today: string; otherSections: { id: number; label: string }[]; higherEd: boolean; /** the voice call is on here: its tutor learns from this class's material */ tutor?: boolean;
}) {
  const us = useMemo(() => units(progress), [progress]);
  const topics = us.flatMap((u) => u.topics), done = topics.filter((t) => t.covered).length, next = topics.find((t) => !t.covered);
  const [view, setView] = useState("lessons");
  const [panel, setPanel] = useState<"log" | "syllabus" | "plan" | `plan${number}` | `topic${number}` | number | null>(null);
  const [from, setFrom] = useState<PlanRow | null>(null); // the plan a lesson is logged from
  const [msg, setMsg] = useState<Msg>(null);
  const [gone, setGone] = useState<{ id: number; title: string } | null>(null); // the file asked to be removed
  const [pending, start] = useTransition();
  const router = useRouter();
  const openFile = useOpenFile(setMsg);
  const show = (p: typeof panel) => { setMsg(null); setPanel(p); };
  const act = (fn: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); router.refresh();
  });
  const upload = (lessonId: number, f: File) => start(async () => {
    const s = await signLessonUpload(lessonId, f.type, f.size);
    if (!s.ok) { setMsg({ ok: false, text: s.error }); return; }
    const put = await fetch(s.uploadUrl, { method: "PUT", body: f, headers: { "Content-Type": f.type } });
    if (!put.ok) { setMsg({ ok: false, text: "Upload failed. Please try again." }); return; }
    const r = await addLessonFile(lessonId, f.name.replace(/\.[^.]+$/, "").slice(0, 160), s.key);
    setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); router.refresh();
  });
  const pinned = new Set(resources.map((r) => r.id));
  const lesson = typeof panel === "number" ? feed.find((l) => l.id === panel) : undefined;
  const planned = typeof panel === "string" && panel.startsWith("plan") ? plans.find((p) => `plan${p.id}` === panel) ?? null : null;
  const topic = typeof panel === "string" && panel.startsWith("topic") ? topics.find((t) => `topic${t.id}` === panel) : undefined;
  const reach = new Map(outcomes.map((o) => [o.topic_id, o]));
  const coming = plans.find((p) => p.on_date >= today);
  const taught = (l: Pick<FeedRow, "topics" | "summary">) => l.topics.map((t) => t.title).join(", ") || l.summary || "";

  return (
    <div>
      <PageHead title="Lessons">
        <Btn onClick={() => show("syllabus")}>{us.length ? "Change syllabus" : "Add syllabus"}</Btn>
        <Btn onClick={() => show("plan")}>Plan a lesson</Btn>
        <Btn kind="primary" icon="new" onClick={() => { setFrom(null); show("log"); }}>Log a lesson</Btn>
      </PageHead>
      {topics.length > 0 && (
        <InsightRow className="[&>section]:min-h-0!">
          <Insight title="Syllabus covered" figure={`${Math.round((done / topics.length) * 100)}%`} word={`${done}/${topics.length} topics`}><Bar pct={(done / topics.length) * 100} label={`${done} of ${topics.length} topics covered`} /></Insight>
          <Insight title="Next topic" word={next?.title ?? "All topics covered"} />
          {coming && <Insight title="Next planned" word={`${day(coming.on_date)}${coming.topics.length ? `, ${coming.topics.map((t) => t.title).join(", ")}` : ""}`} />}
          <Insight title="Lessons logged" figure={feed.length} word={feed[0] ? `last ${day(feed[0].on_date)}` : undefined} />
        </InsightRow>
      )}
      <FilterBar label="Lessons filters">
        <Filter label={higherEd && !subjects ? "Course" : "Class"} items={classes} />
        {subjects && <Filter label={higherEd ? "Course" : "Subject"} items={subjects} />}
        <Filter label="Show" value={view} onChange={setView} options={[{ value: "lessons", label: "Lessons" }, { value: "plans", label: "Planned" }, { value: "syllabus", label: "Syllabus" }, ...(resources.length ? [{ value: "files", label: "Pinned files" }] : []), ...(tutor ? [{ value: "study", label: "Study material" }] : [])]} />
      </FilterBar>
      {msg && panel === null && <div className="mb-3"><Note ok={msg.ok}>{msg.text}</Note></div>}

      {view === "study" && tutor ? <StudyMaterial key={`${sectionId}:${subjectId}`} sectionId={sectionId} subjectId={subjectId} others={otherSections} /> : view === "files" && resources.length > 0 ? (
        <table className={`w-full text-left ${tb.table}`}>
          <thead><tr><th>Name</th><th>Lesson of</th><th className="w-[120px]"><span className="sr-only">Unpin</span></th></tr></thead>
          <tbody>{resources.map((m) => (
            <tr key={m.id}><th scope="row" className="font-normal"><FileLink m={m} open={openFile} /></th><td className="whitespace-nowrap">{day(m.on_date)}</td>
              <td><Btn size={28} disabled={pending} onClick={() => act(() => pinMaterial(m.id, false))}>Unpin</Btn></td></tr>
          ))}</tbody>
        </table>
      ) : view === "plans" ? (
        plans.length === 0 ? <Empty icon="classes" title="No lessons planned" /> : (
          <table className={`kc-stick w-full text-left ${tb.table}`}>
            <thead><tr><th className="whitespace-nowrap">Date</th><th className="max-lg:hidden">Period</th><th>Topics</th><th className="max-lg:hidden">Read before class</th><th className="w-[150px]"><span className="sr-only">Log it</span></th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{plans.map((p) => (
              <tr key={p.id} data-row="" onClick={(e) => { if (!onControl(e)) show(`plan${p.id}`); }}>
                <th scope="row" className="whitespace-nowrap font-normal">{day(p.on_date)}</th><td className="tabular-nums max-lg:hidden">{p.period ?? ""}</td>
                <td><span className="line-clamp-2">{p.topics.map((t) => t.title).join(", ") || p.note}</span></td><td className="max-lg:hidden"><span className="line-clamp-2">{p.read_first || [...p.links, ...p.files].map((x) => x.title).join(", ")}</span></td>
                <td>{p.on_date <= today && <Btn size={28} onClick={() => { setFrom(p); show("log"); }}>Log as taught</Btn>}</td>
                <td className="kc-go"><OpenButton label={`Open the plan of ${day(p.on_date)}`} open={panel === `plan${p.id}`} onClick={() => show(`plan${p.id}`)} /></td>
              </tr>
            ))}</tbody>
          </table>
        )
      ) : view === "syllabus" ? (
        topics.length === 0 ? <Empty icon="classes" title="No syllabus yet" /> : (
          <table className={`w-full text-left ${tb.table}`}>
            <thead><tr><th>Topic</th><th>Unit</th>{higherEd && <th>After it, students can</th>}<th className="lg:w-[180px]">Covered</th>{higherEd && <th className="kc-go"><span className="sr-only">Open</span></th>}</tr></thead>
            <tbody>{us.flatMap((u, i) => u.topics.map((t) => (
              <tr key={t.id}><th scope="row" className="font-normal">{t.title}</th><td>{u.title || `Unit ${i + 1}`}</td>{higherEd && <td><span className="line-clamp-2">{[reach.get(t.id)?.co_code, reach.get(t.id)?.outcome].filter(Boolean).join(": ")}</span></td>}<td className="whitespace-nowrap">{t.covered ? <span className="flex items-center gap-2"><Sign kind="ok" size={18} />{day(t.covered)}</span> : "Not yet"}</td>{higherEd && <td className="kc-go"><OpenButton label={`Outcome of ${t.title}`} open={panel === `topic${t.id}`} onClick={() => show(`topic${t.id}`)} /></td>}</tr>
            )))}</tbody>
          </table>
        )
      ) : feed.length === 0 ? <Empty icon="classes" title="No lessons logged yet" /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th className="whitespace-nowrap">Date</th><th className="max-lg:hidden">Period</th><th>What was taught</th><th className="max-lg:hidden">Teacher</th><th className="max-lg:hidden">Files</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{feed.map((l) => (
            <tr key={l.id} data-row="" onClick={(e) => { if (!onControl(e)) show(l.id); }}>
              <th scope="row" className="whitespace-nowrap font-normal">{day(l.on_date)}</th><td className="tabular-nums max-lg:hidden">{l.period ?? ""}</td>
              <td><span className="line-clamp-2">{taught(l)}</span></td>
              <td className="max-lg:hidden">{l.teacher ?? ""}</td><td className="tabular-nums max-lg:hidden">{l.materials.length || ""}</td>
              <td className="kc-go"><OpenButton label={`Open the lesson of ${day(l.on_date)}`} open={panel === l.id} onClick={() => show(l.id)} /></td>
            </tr>
          ))}</tbody>
        </table>
      )}

      <SidePanel open={!!lesson} onClose={() => show(null)} title={lesson ? day(lesson.on_date) : "Lesson"}
        foot={lesson && (
          <label className={`ct-btn cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--k-ink)] ${pending ? "opacity-50" : ""}`}>{pending ? "Working" : "Add a file"}
            <input type="file" className="sr-only" aria-label={`File for the lesson of ${lesson.on_date}`} accept=".pdf,.docx,.pptx,.xlsx,.jpg,.jpeg,.png" disabled={pending}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(lesson.id, f); }} /></label>
        )}>
        {lesson && (
          <div className="flex flex-col gap-6">
            {msg && !gone && <Note ok={msg.ok}>{msg.text}</Note>}
            <FactsTable facts={[["Period", lesson.period], ["Teacher", lesson.teacher], ["For", lesson.course_wide ? "All sections" : null], ["Unit", [...new Set(lesson.topics.map((t) => t.unit))].join(", ")], ["Topics", lesson.topics.map((t) => t.title).join(", ")]]} />
            {lesson.summary && <p className="whitespace-pre-line">{lesson.summary}</p>}
            {lesson.materials.length > 0 && (
              <section>
                <h3 className="mb-2 text-[15.5px] font-semibold">Files and links</h3>
                <ul className="flex flex-col gap-1">{lesson.materials.map((m) => (
                  <li key={m.id} className="flex min-h-11 items-center gap-2">
                    <span className="min-w-0 flex-1"><FileLink m={m} open={openFile} /></span>
                    <Btn size={28} disabled={pending} aria-pressed={pinned.has(m.id)} title={pinned.has(m.id) ? "Remove from the pinned files" : "Keep with the pinned files of this class"} onClick={() => act(() => pinMaterial(m.id, !pinned.has(m.id)))}>{pinned.has(m.id) ? "Unpin" : "Pin"}</Btn>
                    <IconBtn icon="trash" label={`Remove ${m.title}`} disabled={pending} onClick={() => { setMsg(null); setGone(m); }} />
                  </li>
                ))}</ul>
              </section>
            )}
          </div>
        )}
      </SidePanel>
      <ConfirmDialog open={!!gone} onClose={() => setGone(null)} title={`Remove ${gone?.title ?? ""}?`} confirm="Remove" busy={pending} error={msg && !msg.ok ? msg.text : null}
        onConfirm={() => gone && start(async () => { const r = await removeMaterial(gone.id); setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error }); if (r.ok) setGone(null); router.refresh(); })} />
      <SidePanel open={panel === "log"} onClose={() => show(null)} title="Log a lesson">
        <LogForm key={from?.id ?? 0} from={from} us={us} today={today} sectionId={sectionId} subjectId={subjectId} others={otherSections} />
      </SidePanel>
      <SidePanel open={panel === "plan" || !!planned} onClose={() => show(null)} title={planned ? `Plan for ${day(planned.on_date)}` : "Plan a lesson"}>
        {(panel === "plan" || planned) && <PlanForm key={planned?.id ?? 0} plan={planned} us={us} today={today} sectionId={sectionId} subjectId={subjectId} onGone={() => show(null)} onSaved={(id) => { setView("plans"); setPanel(`plan${id}`); }} />}
      </SidePanel>
      <SidePanel open={!!topic} onClose={() => show(null)} title={topic?.title ?? ""}>
        {topic && <TopicOutcomeForm key={topic.id} topicId={topic.id} now={reach.get(topic.id)} cos={cos} onDone={() => show(null)} />}
      </SidePanel>
      <SidePanel open={panel === "syllabus"} onClose={() => show(null)} title="Syllabus">
        <SyllabusForm us={us} subjectId={subjectId} classId={classId} />
      </SidePanel>
    </div>
  );
}

function LogForm({ from, us, today, sectionId, subjectId, others }: { from: PlanRow | null; us: Unit[]; today: string; sectionId: number; subjectId: number; others: { id: number; label: string }[] }) {
  const [f, setF] = useState({ date: from?.on_date ?? today, period: from?.period ? String(from.period) : "", summary: "" });
  const [picked, setPicked] = useState<number[]>(from?.topics.map((t) => t.id) ?? []);
  const [links, setLinks] = useState(from?.links.length ? from.links : [{ title: "", url: "" }]);
  const [also, setAlso] = useState<number[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const flip = (list: number[], id: number, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  const link = (i: number, x: Partial<{ title: string; url: string }>) => { setMsg(null); setLinks(links.map((l, j) => (j === i ? { ...l, ...x } : l))); };
  const save = () => start(async () => {
    // one log per section taught together (each section sees only lessons logged for it)
    let r: Awaited<ReturnType<typeof logLesson>> = { ok: false, error: "Nothing saved." };
    for (const sec of [sectionId, ...also]) {
      r = await logLesson({ sectionId: sec, subjectId, date: f.date, period: f.period.trim() ? Number(f.period) : null, topics: picked, summary: f.summary, links });
      if (!r.ok) break;
    }
    setMsg(r.ok ? { ok: true, text: `${r.message}${also.length ? ` (${also.length + 1} sections)` : ""} Open it in the list to add files.` } : { ok: false, text: r.error });
    if (r.ok) { setPicked([]); setF({ ...f, summary: "" }); setLinks([{ title: "", url: "" }]); setAlso([]); router.refresh(); }
  });
  const put = (x: Partial<typeof f>) => { setMsg(null); setF({ ...f, ...x }); };
  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-3">
        <Fld label="Date" htmlFor="ls-date"><Input required id="ls-date" type="date" max={today} value={f.date} onChange={(e) => put({ date: e.target.value })} /></Fld>
        <Fld label="Period" htmlFor="ls-period"><Input id="ls-period" inputMode="numeric" value={f.period} onChange={(e) => put({ period: e.target.value })} /></Fld>
      </div>
      {us.some((u) => u.topics.length) && <div className="flex max-h-72 flex-col gap-4 overflow-y-auto">{us.filter((u) => u.topics.length).map((u, i) => (
        <fieldset key={i}><legend className="mb-1 font-semibold">{u.title}</legend>
          {u.topics.map((t) => <Checkbox key={t.id} label={t.covered ? `${t.title} (covered)` : t.title} checked={picked.includes(t.id)} onChange={(e) => { setMsg(null); setPicked(flip(picked, t.id, e.target.checked)); }} />)}
        </fieldset>
      ))}</div>}
      <Fld label="What was taught" htmlFor="ls-what"><Textarea required={!picked.length} id="ls-what" rows={3} value={f.summary} onChange={(e) => put({ summary: e.target.value })} /></Fld>
      {links.map((l, i) => (
        <div key={i} className="grid gap-3">
          <Fld label={links.length > 1 ? `Link ${i + 1}` : "Link"} htmlFor={`ls-url${i}`}><Input id={`ls-url${i}`} type="text" inputMode="url" placeholder="https://" value={l.url} onChange={(e) => link(i, { url: e.target.value })} /></Fld>
          {l.url.trim() && <Fld label="Link name" htmlFor={`ls-name${i}`}><Input id={`ls-name${i}`} value={l.title} onChange={(e) => link(i, { title: e.target.value })} /></Fld>}
        </div>
      ))}
      <div><Btn size={28} icon="new" onClick={() => setLinks([...links, { title: "", url: "" }])}>Another link</Btn></div>
      {others.length > 0 && <fieldset><legend className="mb-1 font-semibold">Also taught to</legend>{others.map((o) => <Checkbox key={o.id} label={o.label} checked={also.includes(o.id)} onChange={(e) => { setMsg(null); setAlso(flip(also, o.id, e.target.checked)); }} />)}</fieldset>}
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      <StateButton type="submit" state={pending ? "working" : msg?.ok ? "done" : "ready"} ready="Save lesson" working="Saving" done="Saved" />
    </form>
  );
}

function SyllabusForm({ us, subjectId, classId }: { us: Unit[]; subjectId: number; classId: number | null }) {
  const [draft, setDraft] = useState(us.length ? us.map((u) => ({ title: u.title, topics: u.topics.map((t) => t.title).join("\n") })) : [{ title: "", topics: "" }]);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const put = (i: number, x: Partial<{ title: string; topics: string }>) => { setMsg(null); setDraft(draft.map((u, j) => (j === i ? { ...u, ...x } : u))); };
  const save = () => start(async () => {
    const r = await saveSyllabus(subjectId, classId, draft.filter((u) => u.title.trim()).map((u) => ({ title: u.title.trim(), topics: u.topics.split("\n").map((t) => t.trim()).filter(Boolean) })));
    setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
    if (r.ok) router.refresh();
  });
  return (
    <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {draft.map((u, i) => (
        <div key={i} className="grid gap-3">
          <Fld label={`Unit ${i + 1}`} htmlFor={`sy-u${i}`}><Input required id={`sy-u${i}`} value={u.title} onChange={(e) => put(i, { title: e.target.value })} /></Fld>
          <Fld label="Topics, one on each line" htmlFor={`sy-t${i}`}><Textarea id={`sy-t${i}`} rows={5} value={u.topics} onChange={(e) => put(i, { topics: e.target.value })} /></Fld>
          {draft.length > 1 && <div><Btn size={28} kind="danger" icon="trash" aria-label={`Remove unit ${i + 1}`} onClick={() => { setMsg(null); setDraft(draft.filter((_, j) => j !== i)); }}>Remove unit</Btn></div>}
        </div>
      ))}
      <div><Btn size={28} icon="new" onClick={() => setDraft([...draft, { title: "", topics: "" }])}>Another unit</Btn></div>
      {msg && <Note ok={msg.ok}>{msg.text}</Note>}
      <StateButton type="submit" state={pending ? "working" : msg?.ok ? "done" : "ready"} ready="Save syllabus" working="Saving" done="Saved" />
    </form>
  );
}
