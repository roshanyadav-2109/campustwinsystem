"use client";
// Staff side of proctoring: the invigilator's live list (who is in, what was seen, how suspicious) with the actions at the side,
// the rules of a test, and the release of results and marks.
import { StudentName } from "@/ui/student-name";
import { useEffect, useState } from "react";
import { proctorMonitor, proctorEvents, proctorAction, grantRetake, releaseResults, sendMarks, type ProctorView, type ProctorRow, type ProctorEvent, type Place } from "@/app/dashboard/tests/proctor-actions";
import { Facts, PanelButton, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { ago, clock } from "@/components/tests/staff";
import { Figures } from "@/components/lead/figures";
import { Btn, Fld, Input, Note, Select, Textarea } from "@/ui/parts";
import { Checkbox, Choices, ConfirmDialog, SidePanel } from "@/ui/kit";

export const FLAG: Record<string, string> = { leave: "left the page", blur: "window lost focus", fullscreen_exit: "left full screen", copy: "copy tried", paste: "paste tried", contextmenu: "right-click",
  ip_change: "network changed", ip_outside: "outside the allowed network", second_device: "second device", unknown_device: "unregistered device", silent: "went silent", outside: "outside the exam area", location_off: "location off",
  second_device_same: "second device (same room)", second_device_far: "second device (far)", loc_mismatch: "location doesn't match network", loc_rough: "rough location", moved: "moved during test", no_gps: "no GPS location" };
const EVENT: Record<string, string> = { ...FLAG, start: "Started", resume: "Opened again", return: "Came back to the page", inside: "Back inside the exam area", auto_submit: "Submitted automatically (time)",
  submit: "Submitted", location_on: "Location back", ack: "Agreed to what is recorded", admit: "Network and device checked", fullscreen_enter: "Back in full screen", focus: "Window focused again",
  same_device: "Signed in again on the same device", warn: "Warning sent", warn_seen: "Warning read by the student", add_time: "Time added", end: "Attempt ended by staff",
  reviewed: "Flags reviewed", file: "File uploaded", flags_end: "Submitted automatically (suspicion limit)", switch_allowed: "Switch to another device allowed" };

// 0820: where a device is, in plain words
const dist = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);
const placeName = (p?: Place | null) => [p?.city, p?.country].filter(Boolean).join(", ");
const VERDICT: Record<string, string> = { same_room: "same room", same_campus: "same campus", same_network: "same network", same_city: "same city", same_country: "same country, city unknown", unknown: "location unknown" };
function verdictText(w: { verdict?: string; dist_m?: number }, a?: Place | null, b?: Place | null) {
  const v = w.verdict ?? "unknown";
  if (w.dist_m != null) return v === "far" ? `${dist(w.dist_m)} away` : `${VERDICT[v] ?? v}, ${dist(w.dist_m)}`;
  if (v === "different_city") return `different city (${a?.city ?? "?"} vs ${b?.city ?? "?"})`;
  if (v === "different_country") return `different country (${a?.country ?? "?"} vs ${b?.country ?? "?"})`;
  return VERDICT[v] ?? v;
}
const mapBoth = (a?: Place | null, b?: Place | null) => (a?.lat != null && b?.lat != null ? `https://www.google.com/maps/dir/${a.lat},${a.lng}/${b.lat},${b.lng}` : b?.lat != null ? `https://www.google.com/maps?q=${b.lat},${b.lng}` : null);
const mapOne = (p?: Place | null) => (p?.lat != null ? `https://www.google.com/maps?q=${p.lat},${p.lng}` : null);
const MapLink = ({ href }: { href: string | null }) => (href ? <a href={href} target="_blank" rel="noreferrer" className="font-semibold underline">Open the map</a> : null);
const where = (p?: Place | null) => (p && (p.ip || p.lat != null) ? (
  <span className="block space-y-0.5">{[p.device_name ?? "Device", placeName(p), p.isp, p.ip, p.lat != null ? `GPS within ${Math.round(p.acc ?? 0)} m` : null].filter(Boolean).map((x, i) => <span key={i} className="block">{x}</span>)}<MapLink href={mapOne(p)} /></span>) : null);
function waitingWords(r: ProctorRow) {
  const w = r.waiting;
  if (!w) return null;
  const net = w.same_net === true ? "On the same network." : w.same_net === false ? `On a different network${w.isp ? `, ${w.isp}` : ""}.` : "";
  return <>A second device is asking to take over, {verdictText(w, r.here, w)}. {net}{w.mismatch_km != null ? ` Its location does not match its network (${w.mismatch_km} km apart).` : ""} <MapLink href={mapBoth(r.here, w)} /></>;
}

function Status({ r }: { r: ProctorRow }) {
  if (r.status === "not_started") return <State kind="word" word="Not started" />;
  if (r.status === "submitted") return r.auto_reason === "ended" ? <State kind="word" word="Ended by staff" /> : r.auto_reason === "flags" ? <State kind="word" word="Suspicion limit" /> : r.auto_reason === "time" ? <State kind="word" word="Time was up" /> : <State kind="ok" word="Submitted" />;
  if (!r.online) return <State kind="act" word={`Not seen, ${ago(r.last_seen)}`} />;
  return r.fullscreen === false ? <State kind="act" word="Out of full screen" /> : <State kind="word" word={r.on_page ? "Writing" : "Page in the background"} />;
}
const seen = (r: ProctorRow) => Object.entries(r.flags ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${FLAG[k] ?? k}${n > 1 ? ` ${n} times` : ""}`);
const first = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The invigilator's live list: refreshed every 15 seconds; a student opens with the full record and the actions. */
export function ProctorPanel({ testId }: { testId: number }) {
  const [v, setV] = useState<ProctorView | null | undefined>(undefined);
  const [open, setOpen] = usePanelOpen<string>(null);
  const [log, setLog] = useState<{ of: number; events: ProctorEvent[] } | null>(null);
  const load = () => void proctorMonitor(testId).then(setV);
  useEffect(() => {
    load();
    const h = setInterval(() => { if (document.visibilityState === "visible") load(); }, 15000);
    return () => clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testId]);
  const now = v?.rows.find((r) => String(r.student_id) === open), attempt = now?.attempt_id ?? null;
  const readLog = (id: number) => void proctorEvents(id).then((events) => setLog({ of: id, events }));
  useEffect(() => { if (attempt) readLog(attempt); }, [attempt]);
  if (v === undefined) return <p role="status">Opening the list</p>;
  if (!v) return <p>You can&apos;t watch this test</p>;
  const { rows, rules: r0 } = v;
  const groups: [string, string, (r: ProctorRow) => boolean][] = [["writing", "Writing now", (r) => r.status === "in_progress"], ["high", "High suspicion", (r) => r.level === "high"], ["review", "To review", (r) => r.level === "review" && !r.reviewed_at],
    ["device", "Second device", (r) => (r.takeovers ?? 0) > 0 || (r.second_tries ?? 0) > 0 || !!r.waiting], ["network", "Outside the network", (r) => r.ip_ok === false], ["silent", "Not seen", (r) => r.status === "in_progress" && !r.online],
    ["not_started", "Not started", (r) => r.status === "not_started"], ["submitted", "Submitted", (r) => r.status === "submitted"]];
  const count = (k: string) => rows.filter(groups.find((g) => g[0] === k)![2]).length, high = count("high"), asking = rows.filter((r) => r.waiting && r.status === "in_progress").length;
  return (
    <>
      <Figures items={[{ title: "Writing now", value: count("writing"), word: `/${rows.length}` }, { title: "High suspicion", value: high, bad: high > 0 }, { title: "To review", value: count("review"), bad: count("review") > 0 }, { title: "Asking to change device", value: asking, bad: asking > 0 }]} />
      <Records art="no-students" title="Students" rows={rows} rowKey={(r) => String(r.student_id)} name={(r) => r.student_name} none="No students in this test" page={60} open={open} onOpen={setOpen}
        filters={[{ key: "show", label: "Show", all: `Everyone (${rows.length})`, options: groups.map(([k, l]) => ({ value: k, label: `${l} (${count(k)})` })), test: (r, x) => groups.find((g) => g[0] === x)![2](r) }]}
        right={<PanelButton kind="secondary" label="Rules of this test"><Facts facts={[["Proctored", r0.proctor ? (r0.fullscreen ? "Yes, in full screen" : "Yes") : "No"], ["Allowed networks", r0.allowed_ips.length ? r0.allowed_ips.join(", ") : "Any"], ["Entry closes", r0.late_minutes != null ? `${r0.late_minutes} min after the start` : null],
          ["Review from", `${r0.review} points`], ["High from", `${r0.high} points`], ["Submitted automatically at", r0.end ? `${r0.end} points` : null], ["Results", r0.results_mode === "manual" ? (r0.released_at ? "Released" : "Held") : "Shown at once"]]} />
          <p className="mt-5">Points add up what we noticed during the test. They help you decide whom to check; they aren&apos;t proof. We don&apos;t use the camera, and students can&apos;t change their points.</p></PanelButton>}
        cols={[
          { head: "Student", cell: (r) => <StudentName id={r.student_id} name={r.student_name} />, lead: true }, { head: "Roll", cell: (r) => r.roll_no, align: "r", width: "7%" }, { head: "Status", cell: (r) => <Status r={r} />, width: "17%" },
          { head: "Suspicion", cell: (r) => (r.suspicion == null || !r.level ? "" : r.level === "high" || (r.level === "review" && !r.reviewed_at) ? <State kind="act" word={`${r.suspicion}, ${r.level === "high" ? "high" : "review"}`} /> : r.suspicion), align: "r", width: "13%" },
          { head: "What was seen", cell: (r) => (r.waiting && r.status === "in_progress" ? <State kind="act" word="Second device" /> : seen(r).length ? `${first(seen(r)[0])}${seen(r).length > 1 ? ` and ${seen(r).length - 1} more` : ""}` : ""), width: "24%" },
          { head: "Answered", cell: (r) => (r.attempt_id ? `${r.answered ?? 0}/${r.questions ?? 0}` : ""), align: "r", width: "11%" },
        ]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.student_name ?? ""}>
        {now && <Student key={now.student_id} r={now} testId={testId} canAct={v.can_act} log={log && log.of === attempt ? log.events : []} onDone={() => { load(); if (attempt) readLog(attempt); }} />}
      </SidePanel>
    </>
  );
}

function Student({ r, testId, canAct, log, onDone }: { r: ProctorRow; testId: number; canAct: boolean; log: ProctorEvent[]; onDone: () => void }) {
  const [text, setText] = useState("");
  const [mins, setMins] = useState("10");
  const [sure, setSure] = useState<"end" | "allow_switch" | null>(null);
  const { pending, run, problem, said, hush } = useAct();
  const id = r.attempt_id, writing = r.status === "in_progress";
  const act = (a: "warn" | "add_time" | "end" | "review" | "allow_switch") => run(() => proctorAction(id!, a, a === "add_time" ? Number(mins) : null, text), () => { setText(""); setSure(null); onDone(); });
  return (
    <div className="space-y-7">
      {writing && r.waiting && <section className="space-y-3 rounded-[8px] bg-panel p-4"><p>{waitingWords(r)}</p>{canAct && id && <Btn disabled={pending} onClick={() => setSure("allow_switch")}>Allow the change</Btn>}</section>}
      <Facts facts={[["Section", r.section], ["Status", <Status key="s" r={r} />], ["Suspicion", r.level ? `${r.suspicion} points${r.reviewed_at ? ", reviewed" : ""}` : null], ["What was seen", seen(r).map(first).join(", ")], ["Extra time", (r.extra_minutes ?? 0) > 0 ? `${r.extra_minutes} min` : null],
        ["Moved to another device", (r.takeovers ?? 0) > 0 ? `${r.takeovers} times` : null], ["Network", r.ip_last ? `${r.ip_last}${r.ip_ok === false ? ", not an allowed network" : ""}` : null], ["Now on", where(r.here) ?? r.device_name], ["Started on", r.first && r.first.device_name !== r.here?.device_name ? where(r.first) : null], ["Asking from", where(r.waiting)],
        ["Last warning", r.warn_text ? `${r.warn_text} ${r.warn_seen_at && r.warn_at && r.warn_seen_at >= r.warn_at ? "(read)" : "(not read yet)"}` : null], ["Ended because", r.end_reason], ["Review note", r.review_note]]} />
      {!id && <p>Has not opened the test.</p>}
      {canAct && id && (
        <section className="space-y-3">
          <Fld label="Warning, reason or note" hint="Saved with your name" htmlFor="pr-text"><Textarea required id="pr-text" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Fld>
          {problem && !sure && <Note ok={false}>{problem}</Note>}
          <div className="flex flex-wrap items-center gap-2">
            {writing && <Btn kind="primary" disabled={pending || !text.trim()} onClick={() => act("warn")}>Send warning</Btn>}
            <Btn kind={writing ? "secondary" : "primary"} disabled={pending || !text.trim()} onClick={() => act("review")}>Mark reviewed</Btn>
            {writing && <Btn kind="danger" disabled={pending || !text.trim()} onClick={() => setSure("end")}>End the test</Btn>}
            {r.status === "submitted" && <Btn disabled={pending || text.trim().length < 3} onClick={() => run(() => grantRetake(testId, r.student_id, text.trim()), () => setText(""))}>Allow a retake</Btn>}
          </div>
          {writing && <div className="flex items-center gap-2"><Input className="w-20!" inputMode="numeric" aria-label="Minutes to add" value={mins} onChange={(e) => setMins(e.target.value)} /><Btn disabled={pending || !text.trim() || !(Number(mins) >= 1)} onClick={() => act("add_time")}>Add minutes</Btn></div>}
        </section>
      )}
      {log.length > 0 && <section><h3 className="mb-2 text-[16px] font-semibold">What happened</h3>
        <ol className="space-y-2">{log.map((e, k) => <li key={k} className="flex gap-4"><time className="w-24 shrink-0 tabular-nums">{clock(e.at)}</time><span className="min-w-0 break-words">{eventWords(e)}</span></li>)}</ol></section>}
      <ConfirmDialog open={!!sure} onClose={() => setSure(null)} busy={pending} error={problem} title={sure === "end" ? "End this test now?" : "Move the test to the other device?"} confirm={sure === "end" ? "End the test" : "Allow the change"} onConfirm={() => act(sure!)}>
        {sure === "end" ? "It is submitted as it stands and cannot be opened again." : "The device it is on now is locked out."}
      </ConfirmDialog>
      <Notice said={said} onClose={hush} />
    </div>
  );
}

function eventWords(e: ProctorEvent) {
  const d = e.data ?? {};
  const more = [
    d.from != null || d.to != null ? `from ${String(d.from ?? "unknown")} to ${String(d.to ?? "unknown")}` : null, d.ip != null && e.kind !== "ip_change" ? String(d.ip) : null, d.device != null && e.kind === "admit" ? String(d.device) : null,
    d.text != null ? String(d.text) : null, d.reason != null ? String(d.reason) : null, d.note != null ? String(d.note) : null, d.minutes != null ? `${String(d.minutes)} min` : null, d.seconds != null ? `${String(d.seconds)} seconds` : null, d.q != null ? `question ${String(d.q)}` : null,
    d.verdict != null ? verdictText(d as { verdict?: string; dist_m?: number }, { city: d.first_city as string, country: d.first_country as string }, { city: d.city as string, country: d.country as string }) : d.dist_m != null ? `${dist(Number(d.dist_m))} from the start` : null,
    d.same_net === false ? "different network" : d.same_net === true ? "same network" : null, d.isp != null ? String(d.isp) : null, d.city != null && d.verdict == null ? String(d.city) : null, d.km != null ? `GPS ${String(d.km)} km from the network's location` : null,
    d.mismatch_km != null ? `its GPS is ${String(d.mismatch_km)} km from its network` : null, e.kind === "loc_rough" && d.acc != null ? `within ${String(d.acc)} m` : null, e.weight > 0 ? `${e.weight} points` : null, e.staff ? `by ${e.staff}` : null,
  ].filter(Boolean);
  return `${first(EVENT[e.kind] ?? e.kind)}${more.length ? `: ${more.join(", ")}` : ""}`;
}

export type RulesDraft = { proctor: boolean; require_fullscreen: boolean; allowed_ips: string; late_minutes: string; results_mode: "instant" | "manual"; susp_review: string; susp_high: string; susp_end: string };
export const rulesFrom = (i?: Partial<{ proctor: boolean; require_fullscreen: boolean; allowed_ips: string[]; late_minutes: number | null; results_mode: string; susp_review: number; susp_high: number; susp_end: number | null }> | null): RulesDraft => ({
  proctor: i?.proctor ?? false, require_fullscreen: i?.require_fullscreen ?? false, allowed_ips: (i?.allowed_ips ?? []).join("\n"), late_minutes: i?.late_minutes != null ? String(i.late_minutes) : "",
  results_mode: (i?.results_mode as "instant" | "manual") ?? "instant", susp_review: String(i?.susp_review ?? 10), susp_high: String(i?.susp_high ?? 25), susp_end: i?.susp_end != null ? String(i.susp_end) : "" });
export const rulesOut = (r: RulesDraft) => ({ proctor: r.proctor, require_fullscreen: r.proctor && r.require_fullscreen, allowed_ips: r.allowed_ips.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean),
  late_minutes: r.late_minutes.trim() === "" ? null : Number(r.late_minutes), results_mode: r.results_mode, susp_review: Number(r.susp_review) || 10, susp_high: Number(r.susp_high) || 25,
  susp_end: r.susp_end.trim() === "" ? null : Number(r.susp_end) });

/** The rules of a test, in the builder's side panel: results, late entry, proctoring, networks. */
export function ProctorSettings({ r, set, survey }: { r: RulesDraft; set: (r: RulesDraft) => void; survey: boolean }) {
  return (
    <div className="space-y-5">
      {!survey && <Fld label="Results"><Choices label="Results" value={r.results_mode} onChange={([v]) => set({ ...r, results_mode: v as "instant" | "manual" })} options={[{ value: "instant", label: "Shown when the student submits" }, { value: "manual", label: "Held until I release them" }]} /></Fld>}
      <Fld label="Nobody starts later than" hint="Minutes after opening. Empty: any time" htmlFor="ru-late"><Input id="ru-late" inputMode="numeric" value={r.late_minutes} onChange={(e) => set({ ...r, late_minutes: e.target.value })} /></Fld>
      <Checkbox label="Proctor this test" help="No camera. Window switches, copy and paste, the network and the device are recorded, one device at a time, and invigilators watch live." checked={r.proctor} onChange={(e) => set({ ...r, proctor: e.target.checked })} />
      {r.proctor && <>
        <Checkbox label="Full screen only" help="We hide the questions outside full screen. iPhones and iPads can't take this test." checked={r.require_fullscreen} onChange={(e) => set({ ...r, require_fullscreen: e.target.checked })} />
        <div className="grid grid-cols-3 gap-3">
          <Fld label="Review from" htmlFor="ru-rev"><Input id="ru-rev" inputMode="numeric" value={r.susp_review} onChange={(e) => set({ ...r, susp_review: e.target.value })} /></Fld>
          <Fld label="High from" htmlFor="ru-high"><Input id="ru-high" inputMode="numeric" value={r.susp_high} onChange={(e) => set({ ...r, susp_high: e.target.value })} /></Fld>
          <Fld label="Submit at" htmlFor="ru-end"><Input id="ru-end" inputMode="numeric" placeholder="Never" value={r.susp_end} onChange={(e) => set({ ...r, susp_end: e.target.value })} /></Fld>
        </div>
        <details><summary className="cursor-pointer font-semibold">How points are counted</summary>
          <table className="kc-table mt-3 w-full"><tbody>{([["Outside the allowed network", "10"], ["Second device in the same room", "5"], ["Second device nearby", "10"], ["Second device far away", "20"], ["Moved during the test", "10"], ["Location doesn't match the network", "5"], ["Left the page or full screen", "3"], ["Paste", "3"],
            ["Copy", "2"], ["Network changed", "2"], ["Unregistered device", "2"], ["Silent over 2½ minutes", "2"], ["Window lost focus, right click, rough location", "1"]] as const).map(([a, b]) => <tr key={a}><th scope="row" className="font-normal">{a}</th><td className="text-right tabular-nums">{b}</td></tr>)}</tbody></table></details>
      </>}
      <Fld label="Allowed networks" hint="One in each line, like 10.20.0.0/16. Empty: any network" htmlFor="ru-ips"><Textarea id="ru-ips" rows={2} value={r.allowed_ips} onChange={(e) => set({ ...r, allowed_ips: e.target.value })} /></Fld>
      <p>Before starting, students see everything that is recorded and agree to it.</p>
    </div>
  );
}

/** Releasing results and sending marks (the test's teacher, or the examinations department for an exam). */
export function ResultsActions({ testId, exam, released, manual, marksSent, types }: { testId: number; exam: boolean; released: boolean; manual: boolean; marksSent: boolean; types: { id: number; name: string }[] }) {
  const { pending, run, problem, said, hush } = useAct();
  return (
    <>
      <PanelButton kind={manual && !released ? "secondary" : "primary"} label={marksSent ? "Send the marks again" : "Send to marks"}><SendMarks testId={testId} exam={exam} types={types} again={marksSent} /></PanelButton>
      {manual && <Btn kind={released ? "secondary" : "primary"} disabled={pending} onClick={() => run(() => releaseResults(testId, !released))}>{released ? "Hold the results again" : "Release results"}</Btn>}
      {problem && <Note ok={false}>{problem}</Note>}
      <Notice said={said} onClose={hush} />
    </>
  );
}
function SendMarks({ testId, exam, types, again }: { testId: number; exam: boolean; types: { id: number; name: string }[]; again: boolean }) {
  const [type, setType] = useState(String(types[0]?.id ?? ""));
  const [max, setMax] = useState("");
  const [name, setName] = useState("");
  const { pending, run, problem, said } = useAct();
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => sendMarks(testId, exam ? null : Number(type) || null, exam || max.trim() === "" ? null : Number(max), name)); }}>
      <p>{exam ? "Marks go to the exam paper's marks list, scaled to the paper's maximum." : "Each student's best score goes into a marks list, one for each section."}</p>
      {!exam && <>
        <Fld label="Kind of assessment" htmlFor="sm-type"><Select required id="sm-type" value={type} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Fld>
        <Fld label="Name of the marks list" hint="Empty: the test's title" htmlFor="sm-name"><Input id="sm-name" value={name} onChange={(e) => setName(e.target.value)} /></Fld>
        <Fld label="Out of" hint="Empty: the test's own marks" htmlFor="sm-max"><Input id="sm-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} /></Fld>
      </>}
      {problem ? <Note ok={false}>{problem}</Note> : said && <Note ok>{said.text}</Note>}
      <Btn type="submit" kind="primary" disabled={pending}>{pending ? "Sending" : again ? "Send again" : "Send"}</Btn>
    </form>
  );
}
