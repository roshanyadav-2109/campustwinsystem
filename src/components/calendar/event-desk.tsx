"use client";
// One event for the person who runs it (1112): who signed up, a mark of who came, the report with what people said, and the
// printed report (what, when, who came, feedback) that colleges file for NAAC.
import { useState } from "react";
import { downloadPdf } from "@/lib/pdf";
import { saveCsv } from "@/components/accreditation/csv";
import { Btn, Face, Fld, Input, Note, PageHead, Textarea } from "@/ui/parts";
import { Bar, FactsRow, Insight, InsightRow, SidePanel, StateButton } from "@/ui/kit";
import { day, Notice, Records, State, useAct } from "@/components/student/records";
import { markGuests, saveEventReport, type EventReport, type Guest } from "@/app/dashboard/calendar/sign-up-actions";
import { times } from "./event-sign-up";
import { StaffName, StudentFace } from "@/ui/student-name";

const WORDS = ["Very good", "Good", "Fair", "Poor", "Very poor"];

export function EventDesk({ id, report: r, people, studentOf, begun }: { id: number; report: EventReport; people: Guest[]; /** sign-up id to student id, for the photo */ studentOf: Record<number, number>; /** the day has come: who came can be marked */ begun: boolean }) {
  const act = useAct();
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [write, setWrite] = useState(false);
  const when = r.to > r.from ? `${day(r.from)} to ${day(r.to)}` : day(r.from);
  const mark = (came: boolean | null) => act.run(() => markGuests(id, [...ticked].map(Number), came), () => setTicked(new Set()));
  const word = (g: Guest) => g.came == null ? "Not marked" : g.came ? "Came" : "Did not come";
  const parents = people.some((g) => g.parent);
  const print = () => act.make(async () => {
    const came = people.filter((g) => g.came);
    await downloadPdf({
      filename: `Event report ${r.title}`, title: "Event report", meta: [r.title, when],
      blocks: [
        { kind: "facts", items: [["Event", r.title], ["Date", when], ["Time", times(r) || "-"], ["Place", r.place ?? "-"], ["For", r.for ?? "Whole institution"], ["Run by", r.organiser ?? "-"], ["Guests and speakers", r.guests ?? "-"], ["Signed up", String(r.signed)], ["Came", `${r.came}${r.parents_came ? `, ${r.parents_came} of them parents` : ""}`]] },
        ...(r.about ? [{ kind: "text" as const, heading: "About the event", lines: r.about.split("\n") }] : []),
        { kind: "text", heading: "What took place", lines: (r.summary ?? "").split("\n").filter((x) => x.trim()) },
        ...(r.answers ? [{ kind: "table" as const, heading: `Feedback from ${r.answers}, average ${r.rating} out of 5`, headers: ["Answer", "People"], rows: WORDS.map((w, i) => [w, r.ratings[i]]), right: [1] }] : []),
        ...(r.comments.length ? [{ kind: "text" as const, heading: "In their words", lines: r.comments }] : []),
        { kind: "table", heading: "Who came", headers: ["No.", "Name", "Class", "Number", ...(parents ? ["Parent"] : [])], rows: came.map((g, i) => [i + 1, g.name, g.class_label ?? "", g.number ?? "", ...(parents ? [g.parent ?? ""] : [])]), compact: true },
        { kind: "signatures", labels: ["Organiser", "Head of the institution"] },
      ],
    });
  });
  return (
    <div>
      <PageHead title={r.title} back={{ href: "/dashboard/calendar", label: "Calendar" }}>
        {people.length > 0 && <Btn icon="download-simple" onClick={() => saveCsv(`${r.title}.csv`, ["Name", "Number", "Class", "Parent", "Signed up on", "Came"], people.map((g) => [g.name, g.number, g.class_label, g.parent, day(g.joined_at), word(g)]))}>Download the list</Btn>}
        {begun && <Btn icon="download-simple" disabled={act.pending} onClick={print}>Download the report</Btn>}
        {begun && <Btn kind="primary" onClick={() => setWrite(true)}>Write the report</Btn>}
      </PageHead>
      <FactsRow facts={[["Date", when], ["Time", times(r)], ["Place", r.place], ["Run by", r.organiser && <StaffName key="o" id={r.organiser_id} name={r.organiser} />]]} />
      <InsightRow className="[&>section]:min-h-0!">
        <Insight title="Signed up" figure={r.signed} word={r.seats != null ? `/${r.seats} seats` : undefined}>{r.seats != null && <Bar pct={(100 * r.signed) / r.seats} label={`${r.signed} of ${r.seats} seats`} />}</Insight>
        {begun && <Insight title="Came" figure={r.came} word={r.marked < r.signed ? `${r.signed - r.marked} not marked` : `/${r.signed}`} />}
        {r.answers > 0 && <Insight title="How it was" figure={r.rating ?? ""} word={`out of 5, ${r.answers} ${r.answers === 1 ? "answer" : "answers"}`} />}
      </InsightRow>
      {act.problem && !write && <div className="mb-4"><Note ok={false}>{act.problem}</Note></div>}
      <Records title="Who signed up" rows={people} rowKey={(g) => String(g.id)} name={(g) => g.name} none="Nobody has signed up yet" page={60}
        tick={begun ? { can: () => true, on: ticked, set: setTicked } : undefined}
        bar={ticked.size > 0 && <div className="ct-filterbar"><Btn size={28} kind="primary" disabled={act.pending} onClick={() => mark(true)}>{`${ticked.size} came`}</Btn><Btn size={28} disabled={act.pending} onClick={() => mark(false)}>Did not come</Btn><Btn size={28} disabled={act.pending} onClick={() => mark(null)}>Remove the mark</Btn><button type="button" className="kc-clear" onClick={() => setTicked(new Set())}>Clear</button></div>}
        filters={begun ? [{ key: "came", label: "Show", all: "Everyone", options: [{ value: "none", label: "Not marked" }, { value: "yes", label: "Came" }, { value: "no", label: "Did not come" }], test: (g, v) => (v === "none" ? g.came == null : g.came === (v === "yes")) }] : []}
        cols={[
          { head: "Name", cell: (g) => <span className="flex items-center gap-3">{studentOf[g.id] ? <StudentFace id={studentOf[g.id]} name={g.name} /> : <Face name={g.name} gender={g.gender} size={28} />}{g.name}</span>, lead: true },
          { head: "Class", cell: (g) => g.class_label ?? "", width: "18%" }, { head: "Number", cell: (g) => g.number ?? "", width: "16%" },
          ...(parents ? [{ head: "Parent", cell: (g: Guest) => g.parent ?? "", width: "18%" }] : []),
          { head: "Signed up", cell: (g) => day(g.joined_at), width: "14%" },
          ...(begun ? [{ head: "Came", cell: (g: Guest) => (g.came == null ? "" : <State kind={g.came ? "ok" : "no"} word={word(g)} />), align: "c" as const, width: "10%" }] : []),
        ]} />
      {r.comments.length > 0 && <section className="mt-9"><h2 className="t-h2 mb-3">What people said</h2><ul className="space-y-2">{r.comments.map((c, i) => <li key={i} className="whitespace-pre-wrap rounded-[8px] bg-panel px-4 py-3">{c}</li>)}</ul></section>}
      <SidePanel open={write} onClose={() => setWrite(false)} title="Write the report"><Write key={r.summary ?? ""} id={id} r={r} onDone={() => setWrite(false)} /></SidePanel>
      <Notice said={act.said} onClose={act.hush} />
    </div>
  );
}

function Write({ id, r, onDone }: { id: number; r: EventReport; onDone: () => void }) {
  const act = useAct();
  const [guests, setGuests] = useState(r.guests ?? ""), [summary, setSummary] = useState(r.summary ?? "");
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); act.run(() => saveEventReport(id, guests, summary), onDone); }}>
      <Fld label="Guests and speakers" htmlFor="er-g"><Input id="er-g" maxLength={1000} value={guests} onChange={(e) => setGuests(e.target.value)} /></Fld>
      <Fld label="What took place and what came of it" htmlFor="er-s"><Textarea id="er-s" required rows={12} maxLength={6000} value={summary} onChange={(e) => setSummary(e.target.value)} /></Fld>
      <StateButton type="submit" state={act.pending ? "working" : act.problem ? "failed" : "ready"} ready="Save" working="Saving" done="Saved" disabled={!summary.trim()} />
      {act.problem && <Note ok={false}>{act.problem}</Note>}
    </form>
  );
}
