"use client";
// Staff side of proctoring: the invigilator's live view (who is in, flags, suspicion) with actions, the builder's
// rules card, and results release / marks.
import { Fragment, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { proctorMonitor, proctorEvents, proctorAction, grantRetake, releaseResults, sendMarks, type ProctorView, type ProctorRow, type ProctorEvent, type Place } from "@/app/dashboard/tests/proctor-actions";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p> : null);
const ago = (iso: string | null) => { if (!iso) return ""; const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };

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
function SecondDevice({ r }: { r: ProctorRow }) {
  const w = r.waiting;
  if (!w) return null;
  const net = w.same_net === true ? "same network" : w.same_net === false ? `different network${w.isp ? `: ${w.isp}` : ""}` : null;
  const map = mapBoth(r.here, w);
  return (<span className="block font-medium text-down">Second device · {verdictText(w, r.here, w)}{net ? ` (${net})` : ""}
    {w.mismatch_km != null && <span className="block font-normal">its location doesn&apos;t match its network ({w.mismatch_km} km apart)</span>}
    {map && <a href={map} target="_blank" rel="noreferrer" className="ml-1 font-normal text-[#0F6CBD] underline" onClick={(e) => e.stopPropagation()}>map</a>}</span>);
}
const placeLine = (label: string, p?: Place | null) => p && (p.ip || p.lat != null) ? (
  <p className="text-[12px]">{label}: {p.device_name ?? "device"}{placeName(p) ? ` · ${placeName(p)}` : ""}{p.isp ? ` · ${p.isp}` : ""}{p.ip ? ` · ${p.ip}` : ""}
    {p.lat != null && <> · GPS ±{Math.round(p.acc ?? 0)} m <a href={mapOne(p)!} target="_blank" rel="noreferrer" className="text-[#0F6CBD] underline">map</a></>}</p>) : null;

const levelText = (r: ProctorRow) => r.level === "high" ? <span className="font-semibold text-down">high ({r.suspicion})</span> : r.level === "review" ? <span className="font-medium text-[#7A4A00]">review ({r.suspicion})</span>
  : r.level === "ok" ? <span className="text-ink-700">{r.suspicion}</span> : null;

/** The invigilator's live view: refreshes every 15 seconds; each row opens its full log and the actions. */
export function ProctorPanel({ testId }: { testId: number }) {
  const [v, setV] = useState<ProctorView | null | undefined>(undefined);
  const [open, setOpen] = useState<number | null>(null);
  const [log, setLog] = useState<ProctorEvent[]>([]);
  const [filter, setFilter] = useState("all");
  const [text, setText] = useState(""); const [mins, setMins] = useState("10");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const load = () => void proctorMonitor(testId).then(setV);
  useEffect(() => {
    load();
    const h = setInterval(() => { if (document.visibilityState === "visible") load(); }, 15000);
    return () => clearInterval(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testId]);
  useEffect(() => { if (open) void proctorEvents(open).then(setLog); }, [open]);
  const toggle = (id: number) => { setOpen(open === id ? null : id); setLog([]); setText(""); setMsg(null); };
  if (v === undefined) return <p className="text-[13px] text-ink-500">Loading…</p>;
  if (!v) return <p className="text-[13px] text-ink-700">This test is not one you can watch.</p>;
  const rows = v.rows;
  const groups: [string, string, (r: ProctorRow) => boolean][] = [
    ["all", "All", () => true], ["writing", "Writing now", (r) => r.status === "in_progress"], ["high", "High", (r) => r.level === "high"], ["review", "To review", (r) => r.level === "review" && !r.reviewed_at],
    ["device", "Second device", (r) => (r.takeovers ?? 0) > 0 || (r.second_tries ?? 0) > 0 || !!r.waiting], ["network", "Outside the network", (r) => r.ip_ok === false], ["silent", "Not seen", (r) => r.status === "in_progress" && !r.online],
    ["not_started", "Not started", (r) => r.status === "not_started"], ["submitted", "Submitted", (r) => r.status === "submitted"]];
  const shown = rows.filter(groups.find((g) => g[0] === filter)?.[2] ?? (() => true));
  const act = (attempt: number, a: "warn" | "add_time" | "end" | "review" | "allow_switch") => start(async () => {
    if (a === "end" && !confirm("End this attempt now? It is submitted as it stands and cannot be reopened.")) return;
    if (a === "allow_switch" && !confirm("Move this test to the other device? The device it is on now is locked out.")) return;
    const r = await proctorAction(attempt, a, a === "add_time" ? Number(mins) : null, text);
    setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error });
    if (r.ok) { setText(""); load(); void proctorEvents(attempt).then(setLog); }
  });
  const r0 = v.rules;
  return (
    <div className="space-y-3 text-[13px]">
      <p className="text-ink-700">{r0.proctor ? `Proctored${r0.fullscreen ? ", full screen" : ""}` : "Not proctored"}{r0.allowed_ips.length ? ` · allowed networks ${r0.allowed_ips.join(", ")}` : ""}{r0.late_minutes != null ? ` · entry closes ${r0.late_minutes} min after the start` : ""}
        {` · suspicion: review from ${r0.review}, high from ${r0.high}${r0.end ? `, submitted automatically at ${r0.end}` : ""}`}{r0.results_mode === "manual" ? (r0.released_at ? " · results released" : " · results held") : ""}</p>
      <div className="flex flex-wrap items-center gap-1.5">{groups.map(([k, l, f]) => (
        <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-sm border px-2.5 py-1 ${filter === k ? "border-ink-900 bg-ink-900 text-white" : "border-hair bg-white text-ink-700"}`}>{l} ({rows.filter(f).length})</button>))}
        <span className="ml-auto text-[12px] text-ink-500">Live: refreshes every 15 seconds</span></div>
      <Card><CardBody className="overflow-x-auto p-0">
        <table className="w-full min-w-[60rem]"><thead><tr className="text-left text-[12px] text-ink-500">
          <th className="px-3 py-2 font-normal">Student</th><th className="px-2 font-normal">Status</th><th className="px-2 font-normal">Suspicion</th><th className="px-2 font-normal">Flags</th>
          <th className="px-2 font-normal">Device</th><th className="px-2 font-normal">Network</th><th className="px-2 font-normal">Answered</th></tr></thead>
          <tbody>{shown.map((r) => (<Fragment key={r.student_id}>
            <tr className={`border-t border-hair ${r.attempt_id ? "cursor-pointer hover:bg-panel" : ""}`} onClick={() => r.attempt_id && toggle(r.attempt_id)}>
              <td className="px-3 py-1.5"><b>{r.student_name}</b><span className="block text-[11px] text-ink-500">{r.section}{r.roll_no ? ` · roll ${r.roll_no}` : ""}</span></td>
              <td className="px-2">{r.status === "not_started" ? <span className="text-ink-500">not started</span> : r.status === "submitted"
                ? <span className="text-up">submitted{r.auto_reason === "ended" ? <span className="text-down"> (ended by staff)</span> : r.auto_reason === "flags" ? <span className="text-down"> (suspicion limit)</span> : r.auto_reason === "time" ? <span className="text-[#7A4A00]"> (time up)</span> : null}</span>
                : <span className={r.online ? "font-medium text-[#0F6CBD]" : "text-[#7A4A00]"}>{r.online ? (r.fullscreen === false ? "out of full screen" : r.on_page ? "writing" : "page in background") : `not seen ${ago(r.last_seen)}`}</span>}
                {(r.extra_minutes ?? 0) > 0 && <span className="block text-[11px] text-ink-500">+{r.extra_minutes} min</span>}</td>
              <td className="px-2 tabular">{levelText(r)}{r.reviewed_at && <span className="block text-[11px] text-ink-500">reviewed</span>}</td>
              <td className="px-2 text-[12px]">{Object.entries(r.flags ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${FLAG[k] ?? k} ${n}×`).join(", ")}</td>
              <td className="px-2 text-[12px]">{r.device_name ?? ""}{(r.takeovers ?? 0) > 0 && <span className="block font-medium text-down">moved to another device {r.takeovers}×</span>}
                <SecondDevice r={r} />
                {r.waiting && v.can_act && r.status === "in_progress" && r.attempt_id && <Button size="sm" variant="subtle" className="mt-1" disabled={pending} onClick={(e) => { e.stopPropagation(); act(r.attempt_id!, "allow_switch"); }}>Allow switch</Button>}</td>
              <td className={`px-2 text-[12px] tabular ${r.ip_ok === false ? "font-medium text-down" : ""}`}>{r.ip_last ?? ""}</td>
              <td className="px-2 tabular">{r.attempt_id ? `${r.answered ?? 0} of ${r.questions ?? 0}` : ""}</td>
            </tr>
            {open === r.attempt_id && r.attempt_id && <tr className="bg-panel"><td colSpan={7} className="space-y-2 px-3 py-2">
              {r.warn_text && <p className="text-[12px]">Last warning: “{r.warn_text}” {r.warn_seen_at && r.warn_at && r.warn_seen_at >= r.warn_at ? "(read)" : "(not read yet)"}</p>}
              {r.end_reason && <p className="text-[12px] text-down">Ended: {r.end_reason}</p>}
              {r.review_note && <p className="text-[12px]">Review note: {r.review_note}</p>}
              {placeLine("Now on", r.here)}
              {r.first && r.first.device_name !== r.here?.device_name && placeLine("Started on", r.first)}
              {r.waiting && placeLine("Waiting", r.waiting)}
              {v.can_act && <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <Input className="h-8 w-72" aria-label="Warning, reason or note" placeholder="Warning, reason or review note" value={text} onChange={(e) => setText(e.target.value)} />
                {r.status === "in_progress" && <>
                  <Button size="sm" variant="subtle" disabled={pending || !text.trim()} onClick={() => act(r.attempt_id!, "warn")}>Send warning</Button>
                  <Input className="h-8 w-14" inputMode="numeric" aria-label="Minutes to add" value={mins} onChange={(e) => setMins(e.target.value)} />
                  <Button size="sm" variant="ghost" disabled={pending || !text.trim() || !(Number(mins) >= 1)} onClick={() => act(r.attempt_id!, "add_time")}>Add minutes</Button>
                  <Button size="sm" variant="ghost" disabled={pending || !text.trim()} onClick={() => act(r.attempt_id!, "end")}>End attempt</Button></>}
                <Button size="sm" variant="ghost" disabled={pending || !text.trim()} onClick={() => act(r.attempt_id!, "review")}>Mark reviewed</Button>
                {r.status === "submitted" && <Button size="sm" variant="ghost" disabled={pending || text.trim().length < 3} onClick={() => start(async () => {
                  const g = await grantRetake(testId, r.student_id, text.trim());
                  setMsg(g.ok ? { ok: true, text: g.message ?? "" } : { ok: false, text: g.error });
                  if (g.ok) setText("");
                })}>Allow a retake</Button>}
                <span className="text-[11px] text-ink-500">Each needs a few words (the reason); all are logged with your name. Reviewing keeps the flags and score.</span>
              </div>}
              <Note m={msg} />
              <ol className="max-h-72 space-y-0.5 overflow-y-auto text-[12px]">{log.map((e, k) => (
                <li key={k} className="flex gap-3"><span className="w-20 shrink-0 tabular text-ink-500">{new Date(e.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
                  <span className={e.weight > 0 ? "text-[#7A4A00]" : ""}>{EVENT[e.kind] ?? e.kind}{e.weight > 0 ? ` (+${e.weight})` : ""}
                    {e.data?.from != null || e.data?.to != null ? `: ${String(e.data.from ?? "?")} → ${String(e.data.to ?? "?")}` : ""}{e.data?.ip != null && e.kind !== "ip_change" ? ` · ${String(e.data.ip)}` : ""}
                    {e.data?.device != null && e.kind === "admit" ? ` · ${String(e.data.device)}` : ""}{e.data?.text != null ? `: “${String(e.data.text)}”` : ""}{e.data?.reason != null ? `: ${String(e.data.reason)}` : ""}
                    {e.data?.note != null ? `: ${String(e.data.note)}` : ""}{e.data?.minutes != null ? ` (+${String(e.data.minutes)} min)` : ""}{e.data?.seconds != null ? ` (${String(e.data.seconds)} s)` : ""}{e.data?.q != null ? ` · question ${String(e.data.q)}` : ""}
                    {e.data?.verdict != null ? ` · ${verdictText(e.data as { verdict?: string; dist_m?: number }, { city: e.data.first_city as string, country: e.data.first_country as string }, { city: e.data.city as string, country: e.data.country as string })}` : e.data?.dist_m != null ? ` · ${dist(Number(e.data.dist_m))} from the start` : ""}
                    {e.data?.same_net === false ? " · different network" : e.data?.same_net === true ? " · same network" : ""}{e.data?.isp != null ? ` · ${String(e.data.isp)}` : ""}{e.data?.city != null && e.data?.verdict == null ? ` · ${String(e.data.city)}` : ""}
                    {e.data?.km != null ? ` · GPS ${String(e.data.km)} km from the network's location` : ""}{e.data?.mismatch_km != null ? ` · its GPS is ${String(e.data.mismatch_km)} km from its network` : ""}{e.kind === "loc_rough" && e.data?.acc != null ? ` · ±${String(e.data.acc)} m` : ""}
                    {e.staff ? ` · by ${e.staff}` : ""}</span></li>))}</ol>
            </td></tr>}
          </Fragment>))}</tbody></table>
      </CardBody></Card>
      <p className="text-[12px] text-ink-500">The suspicion score adds up what the page and the server saw (weights in brackets); it is a pointer for the invigilator, not proof. No camera is used. Students cannot remove or lower anything here.</p>
    </div>);
}

export type RulesDraft = { proctor: boolean; require_fullscreen: boolean; allowed_ips: string; late_minutes: string; results_mode: "instant" | "manual"; susp_review: string; susp_high: string; susp_end: string };
export const rulesFrom = (i?: Partial<{ proctor: boolean; require_fullscreen: boolean; allowed_ips: string[]; late_minutes: number | null; results_mode: string; susp_review: number; susp_high: number; susp_end: number | null }> | null): RulesDraft => ({
  proctor: i?.proctor ?? false, require_fullscreen: i?.require_fullscreen ?? false, allowed_ips: (i?.allowed_ips ?? []).join("\n"), late_minutes: i?.late_minutes != null ? String(i.late_minutes) : "",
  results_mode: (i?.results_mode as "instant" | "manual") ?? "instant", susp_review: String(i?.susp_review ?? 10), susp_high: String(i?.susp_high ?? 25), susp_end: i?.susp_end != null ? String(i.susp_end) : "" });
export const rulesOut = (r: RulesDraft) => ({ proctor: r.proctor, require_fullscreen: r.proctor && r.require_fullscreen, allowed_ips: r.allowed_ips.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean),
  late_minutes: r.late_minutes.trim() === "" ? null : Number(r.late_minutes), results_mode: r.results_mode, susp_review: Number(r.susp_review) || 10, susp_high: Number(r.susp_high) || 25,
  susp_end: r.susp_end.trim() === "" ? null : Number(r.susp_end) });

/** The builder's card: proctoring, networks, late entry, results release. */
export function ProctorSettings({ r, set, survey }: { r: RulesDraft; set: (r: RulesDraft) => void; survey: boolean }) {
  return (
    <Card>
      <CardHeader title="Exam rules and proctoring" />
      <CardBody className="space-y-2 text-[13px]">
        {!survey && <label className="flex items-center gap-2">Results<Select className="h-8" aria-label="When results are shown" value={r.results_mode} onChange={(e) => set({ ...r, results_mode: e.target.value as "instant" | "manual" })}>
          <option value="instant">shown when the student submits</option><option value="manual">held until I release them</option></Select></label>}
        <label className="flex items-center gap-2">No new start after<Input className="h-8 w-16" inputMode="numeric" aria-label="Late entry minutes" placeholder="-" value={r.late_minutes} onChange={(e) => set({ ...r, late_minutes: e.target.value })} />minutes from opening (late entry)</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={r.proctor} onChange={(e) => set({ ...r, proctor: e.target.checked })} />Proctor this test (no camera): record window switches, copy/paste and right-click, the network address and the named device; one device at a time; live view for invigilators</label>
        {r.proctor && <div className="space-y-2 pl-5">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={r.require_fullscreen} onChange={(e) => set({ ...r, require_fullscreen: e.target.checked })} />Require full screen (questions are hidden outside it; iPhones and iPads cannot take such a test)</label>
          <div className="flex flex-wrap items-center gap-2">Suspicion: review from<Input className="h-8 w-14" inputMode="numeric" aria-label="Review level" value={r.susp_review} onChange={(e) => set({ ...r, susp_review: e.target.value })} />
            high from<Input className="h-8 w-14" inputMode="numeric" aria-label="High level" value={r.susp_high} onChange={(e) => set({ ...r, susp_high: e.target.value })} />
            submit automatically at<Input className="h-8 w-14" inputMode="numeric" aria-label="Automatic submit level" placeholder="never" value={r.susp_end} onChange={(e) => set({ ...r, susp_end: e.target.value })} /></div>
          <p className="text-[12px] text-ink-500">Points: left the page 3, left full screen 3, paste 3, copy 2, window lost focus 1, right-click 1, network changed 2, outside the allowed network 10, second device 5 (same room) / 10 (nearby) / 20 (far), location doesn&apos;t match network 5, moved during test 10, rough location 1, unregistered device 2, silent over 2½ minutes 2.</p>
        </div>}
        <label className="block">Allowed networks (optional; one per line, like 10.20.0.0/16 for the campus lab){r.proctor ? "" : " - works with or without proctoring"}
          <Textarea className="mt-1 font-mono text-[12px]" rows={2} aria-label="Allowed networks" placeholder="none: any network" value={r.allowed_ips} onChange={(e) => set({ ...r, allowed_ips: e.target.value })} /></label>
        <p className="text-[12px] text-ink-500">Students see the full list of what is recorded and agree before starting. The network address is read by CampusTwin&apos;s server, and the device is the named device of the student&apos;s sign-in.</p>
      </CardBody>
    </Card>);
}

/** Release results and send marks (the test's teacher, or the examinations department for an exam). */
export function ResultsActions({ testId, exam, released, manual, marksSent, types }: { testId: number; exam: boolean; released: boolean; manual: boolean; marksSent: boolean; types: { id: number; name: string }[] }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [type, setType] = useState(String(types[0]?.id ?? ""));
  const [max, setMax] = useState("");
  const [name, setName] = useState("");
  const router = useRouter();
  const run = (f: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) => start(async () => { const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "" } : { ok: false, text: r.error }); if (r.ok) router.refresh(); });
  return (
    <Card><CardBody className="space-y-2 text-[13px]">
      {manual && <div className="flex flex-wrap items-center gap-2"><span>{released ? "Results are released to students." : "Results are held: students see only that they submitted."}</span>
        <Button size="sm" variant={released ? "ghost" : "subtle"} disabled={pending} onClick={() => run(() => releaseResults(testId, !released))}>{released ? "Hold again" : "Release results"}</Button></div>}
      <div className="flex flex-wrap items-center gap-2">
        <span>{exam ? "Marks go to the exam paper's marks list (scaled to the paper's maximum)." : "Send each student's best score into a marks list for each section:"}</span>
        {!exam && <><Select className="h-8" aria-label="Kind of assessment" value={type} onChange={(e) => setType(e.target.value)}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          <Input className="h-8 w-40" aria-label="Marks list name" placeholder="Name (the test's title)" value={name} onChange={(e) => setName(e.target.value)} />
          <Input className="h-8 w-20" inputMode="decimal" aria-label="Out of" placeholder="out of" value={max} onChange={(e) => setMax(e.target.value)} /></>}
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => sendMarks(testId, exam ? null : Number(type) || null, exam || max.trim() === "" ? null : Number(max), name))}>{marksSent ? "Send the marks again" : "Send to marks"}</Button>
      </div>
      <Note m={msg} />
    </CardBody></Card>);
}
