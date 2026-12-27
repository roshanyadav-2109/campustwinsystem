"use client";
// University-wide tests: sending one to the campuses and their results together, a campus's own settings of its copy, and the
// people who watch a test.
import { useState } from "react";
import { sendToCampuses, setCampusTest, type CampusRow, type UniSummaryRow } from "@/app/dashboard/tests/university-actions";
import { setInvigilators } from "@/app/dashboard/tests/actions";
import { Notice, Records, State, num, useAct } from "@/components/student/records";
import { Figures } from "@/components/lead/figures";
import { sheet } from "./staff";
import { PickOne } from "@/components/lead/pick";
import { Btn, Fld, IconBtn, Input, Note } from "@/ui/parts";
import { Bar, Checkbox, Choices } from "@/ui/kit";
import { StaffFace } from "@/ui/student-name";

// India time on the server and in the browser alike (the same text both sides, no hydration mismatch)
const IST = 330 * 60000;
const toLocal = (iso: string) => new Date(new Date(iso).getTime() + IST).toISOString().slice(0, 16);
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : "");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (iso: string) => { const d = new Date(new Date(iso).getTime() + IST); const h = d.getUTCHours();
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };

/** The university sends a test to its campuses; sending again updates the copies nobody has started. */
export function SendToCampuses({ testId, campuses }: { testId: number; campuses: CampusRow[] }) {
  const [pick, setPick] = useState(() => new Set(campuses.filter((c) => c.copy_id).map((c) => String(c.id))));
  const { pending, run, problem, said, hush } = useAct();
  const again = campuses.some((c) => c.copy_id);
  return (
    <>
      {problem && <div className="mb-3"><Note ok={false}>{problem}</Note></div>}
      <Records title="Campuses" rows={campuses} rowKey={(c) => String(c.id)} name={(c) => c.name} none="No other campuses in this university" page={100} tick={{ can: () => true, on: pick, set: setPick }}
        right={campuses.length > 0 && <Btn kind="primary" disabled={pending || !pick.size} onClick={() => run(() => sendToCampuses(testId, campuses.filter((c) => pick.has(String(c.id))).map((c) => c.id)))}>{pending ? "Sending" : `${again ? "Send or update" : "Send to"} ${pick.size}`}</Btn>}
        cols={[{ head: "Campus", cell: (c) => c.name, lead: true }, { head: "Status", cell: (c) => <State kind="word" word={!c.copy_id ? "Not sent" : c.published ? "Published" : "Not published yet"} />, width: "24%" }, { head: "Started", cell: (c) => c.started || "", align: "r", width: "14%" }]} />
      <p className="mt-4 text-[13px] text-[var(--ct-muted)]">Courses are matched by code or name. Each examinations department sets areas, invigilators and times inside your window. Sending again updates copies nobody has started.</p>
      <Notice said={said} onClose={hush} />
    </>
  );
}

/** The results of every campus together. */
export function UniversitySummary({ title, rows }: { title: string; rows: UniSummaryRow[] }) {
  const students = rows.reduce((a, r) => a + r.students, 0), started = rows.reduce((a, r) => a + r.started, 0), sent = rows.reduce((a, r) => a + r.submitted, 0), v = (x: number | null) => (x == null ? "" : num(x));
  return (
    <>
      {rows.length > 0 && <Figures items={[{ title: "Submitted", value: sent, word: `/${students} students`, graph: <Bar pct={students ? (100 * sent) / students : 0} label={`${sent} of ${students} submitted`} /> }, { title: "Started", value: started }, { title: "Campuses", value: rows.length }]} />}
      <Records title="Campuses" rows={rows} rowKey={(r) => String(r.test_id)} name={(r) => r.campus} none="Not sent to any campus yet" page={100}
        right={rows.length > 0 && <Btn icon="download" onClick={() => sheet(`${title} campuses`, ["Campus", "Students", "Started", "Submitted", "Average", "Average %", "Passed"], rows.map((r) => [r.campus, r.students, r.started, r.submitted, v(r.average), v(r.average_percent), v(r.passed)]))}>Download</Btn>}
        cols={[{ head: "Campus", cell: (r) => <>{r.campus}{r.is_source ? " (set here)" : r.published ? "" : " (not published)"}</>, lead: true }, { head: "Students", cell: (r) => r.students, align: "r", width: "12%" }, { head: "Started", cell: (r) => r.started, align: "r", width: "11%" },
          { head: "Submitted", cell: (r) => r.submitted, align: "r", width: "12%" }, { head: "Average", cell: (r) => (r.average == null ? "" : `${num(r.average)}${r.total ? ` of ${num(r.total)}` : ""}`), align: "r", width: "14%" }, { head: "Average %", cell: (r) => v(r.average_percent), align: "r", width: "12%" }, { head: "Passed", cell: (r) => v(r.passed), align: "r", width: "10%" }]} />
    </>
  );
}

/** A campus's examinations department sets its copy of a university test: times inside the university's window, areas, published. */
export function CampusCopySettings({ testId, from, opens, closes, uniOpens, uniCloses, location, uniLocation, zoneIds, zones, published }: {
  testId: number; from: string; opens: string; closes: string; uniOpens: string; uniCloses: string; location: string; uniLocation: string; zoneIds: number[]; zones: { id: number; name: string; radius_m: number }[]; published: boolean;
}) {
  const [o, setO] = useState(toLocal(opens));
  const [c, setC] = useState(toLocal(closes));
  const [loc, setLoc] = useState(location);
  const [z, setZ] = useState<number[]>(zoneIds);
  const [pub, setPub] = useState(published);
  const { pending, run, problem, said, hush } = useAct();
  const allowed = uniLocation === "inside" ? ["inside"] : uniLocation === "record" ? ["record", "inside"] : ["off", "record", "inside"];
  const words: Record<string, string> = { off: "Anywhere, location not asked", record: "Anywhere, and record where each student is", inside: "Only inside the exam areas" };
  return (
    <form noValidate className="space-y-5 rounded-[8px] bg-panel p-5" onSubmit={(e) => { e.preventDefault(); run(() => setCampusTest(testId, fromLocal(o), fromLocal(c), loc, loc === "inside" ? z : [], pub), undefined, "Saved."); }}>
      <p>{from} set the questions and the marking. This campus sets when, between {fmt(uniOpens)} and {fmt(uniCloses)}, and where.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Fld label="Opens" htmlFor="cc-o"><Input required id="cc-o" type="datetime-local" value={o} onChange={(e) => setO(e.target.value)} /></Fld>
        <Fld label="Closes" htmlFor="cc-c"><Input required id="cc-c" type="datetime-local" value={c} onChange={(e) => setC(e.target.value)} /></Fld>
      </div>
      <Fld label="Where"><Choices label="Where" value={loc} onChange={([v]) => setLoc(v)} options={allowed.map((v) => ({ value: v, label: words[v] }))} /></Fld>
      {loc === "inside" && (zones.length ? <Fld label="Areas" hint="None ticked: any area of the campus"><Choices many label="Areas" value={z.map(String)} onChange={(v) => setZ(v.map(Number))} options={zones.map((x) => ({ value: String(x.id), label: `${x.name} (${x.radius_m} m)` }))} /></Fld>
        : <Note ok={false}>No exam areas yet. Add them in Settings, Exam areas.</Note>)}
      <Checkbox label="Published" help="Students can see it" checked={pub} onChange={(e) => setPub(e.target.checked)} />
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Saving" : "Save"}</Btn>
      <Notice said={said} onClose={hush} />
    </form>
  );
}

/** Who watches a test: added by name, told when it is saved. They can watch live but not change the test. */
export function InvigilatorPicker({ testId, staff, initial, onSaved }: { testId: number; staff: { id: number; name: string }[]; initial: number[]; onSaved?: (ids: number[]) => void }) {
  const [list, setList] = useState<number[]>(initial);
  const { pending, run, problem, said } = useAct();
  return (
    <div className="space-y-5">
      <p>Invigilators watch live and cannot change the test. They are told when you save.</p>
      {list.length > 0 && <ul className="space-y-2">{list.map((id) => <li key={id} className="flex min-h-[46px] items-center gap-2 rounded-[8px] bg-panel py-1 pl-4 pr-1"><StaffFace id={id} name={staff.find((s) => s.id === id)?.name ?? ""} /><span className="min-w-0 flex-1">{staff.find((s) => s.id === id)?.name ?? "Someone no longer on the staff"}</span><IconBtn icon="x" label="Remove" onClick={() => setList(list.filter((x) => x !== id))} /></li>)}</ul>}
      <PickOne key={list.length} label="Add an invigilator" options={staff.filter((s) => !list.includes(s.id)).map((s) => ({ value: String(s.id), label: s.name }))} value="" onChange={(v) => v && setList([...list, Number(v)])} />
      {problem ? <Note ok={false}>{problem}</Note> : said && <Note ok>{said.text}</Note>}
      <Btn kind="primary" disabled={pending} onClick={() => run(() => setInvigilators(testId, list), () => onSaved?.(list), "Invigilators saved.")}>{pending ? "Saving" : "Save invigilators"}</Btn>
    </div>
  );
}
