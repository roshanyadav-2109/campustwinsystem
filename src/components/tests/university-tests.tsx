"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { sendToCampuses, setCampusTest, type CampusRow, type UniSummaryRow } from "@/app/dashboard/tests/university-actions";
import { setInvigilators } from "@/app/dashboard/tests/actions";

type M = { ok: boolean; text: string } | null;
function Msg({ m }: { m: M }) {
  if (!m) return null;
  return <p role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</p>;
}
function useAct() {
  const [msg, setMsg] = useState<M>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) router.refresh();
  });
  return { msg, pending, run };
}
// a timestamp as the value of a datetime-local input, in the browser's time
// India time on the server and in the browser alike (the same text both sides, no hydration mismatch)
const IST = 330 * 60000;
const toLocal = (iso: string) => new Date(new Date(iso).getTime() + IST).toISOString().slice(0, 16);
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : "");
// formatted by hand (India time): the server's and the browser's locale data differ, which breaks hydration
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmt = (iso: string) => { const d = new Date(new Date(iso).getTime() + IST); const h = d.getUTCHours();
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MON[d.getUTCMonth()]}, ${String(h % 12 || 12).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };

// The university sends a test to its campuses (sending again updates the copies nobody has started).
export function SendToCampuses({ testId, campuses }: { testId: number; campuses: CampusRow[] }) {
  const [pick, setPick] = useState<number[]>(campuses.filter((c) => c.copy_id).map((c) => c.id));
  const { msg, pending, run } = useAct();
  if (!campuses.length) return <p className="text-[13px] text-ink-500">This campus has no other campuses in its university.</p>;
  return (
    <Card>
      <CardHeader title="Send to campuses" />
      <CardBody className="space-y-3 text-[13px]">
        <p className="text-ink-700">Each campus gets its own copy with these questions and settings, its own subject (same course code, else the same name) and the sections of the classes with the same names. Each campus&apos;s examinations department chooses its exam areas, invigilators and times inside your window. Sending again updates every copy nobody has started.</p>
        <div className="flex gap-3 text-[12px]">
          <button type="button" className="text-[#0F6CBD] hover:underline" onClick={() => setPick(campuses.map((c) => c.id))}>Tick all</button>
          <button type="button" className="text-[#0F6CBD] hover:underline" onClick={() => setPick([])}>Untick all</button>
        </div>
        <table className="w-full"><tbody>{campuses.map((c) => (
          <tr key={c.id} className="border-t border-hair first:border-t-0">
            <td className="py-1.5 pr-3"><label className="flex items-center gap-2"><input type="checkbox" checked={pick.includes(c.id)} onChange={(e) => setPick(e.target.checked ? [...pick, c.id] : pick.filter((x) => x !== c.id))} />{c.name}</label></td>
            <td className="py-1.5 text-right text-[12px] text-ink-500">{c.copy_id ? `${c.published ? "published" : "not published yet"}${c.started ? `, ${c.started} started` : ""}` : "not sent"}</td>
          </tr>))}</tbody></table>
        <Button size="sm" disabled={pending || !pick.length} onClick={() => run(() => sendToCampuses(testId, pick))}>{campuses.some((c) => c.copy_id) ? "Send or update" : "Send"} ({pick.length})</Button>
        <Msg m={msg} />
      </CardBody>
    </Card>
  );
}

// The combined results across campuses.
export function UniversitySummary({ title, rows }: { title: string; rows: UniSummaryRow[] }) {
  const n = (v: number | null) => (v == null ? "-" : String(Number(v)));
  const all = rows.reduce((a, r) => ({ s: a.s + r.students, st: a.st + r.started, sub: a.sub + r.submitted }), { s: 0, st: 0, sub: 0 });
  const download = () => {
    const esc = (v: unknown) => { const t = String(v ?? ""); const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
    const lines = [["Campus", "Students", "Started", "Submitted", "Average", "Average %", "Passed"], ...rows.map((r) => [r.campus, r.students, r.started, r.submitted, n(r.average), n(r.average_percent), n(r.passed)])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.map((l) => l.map(esc).join(",")).join("\n")], { type: "text/csv" }));
    a.download = `${title.replace(/[^\w]+/g, "-")}-campuses.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <Card>
      <CardHeader title="All campuses" action={<Button size="sm" variant="ghost" disabled={!rows.length} onClick={download}>Download as a spreadsheet</Button>} />
      <CardBody className="p-0">
        {rows.length === 0 ? <p className="px-4 py-3 text-[13px] text-ink-500">Not sent to any campus yet.</p> : (
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-[12px] text-ink-500"><th className="px-4 py-2 font-medium">Campus</th><th className="px-2 py-2 text-right font-medium">Students</th><th className="px-2 py-2 text-right font-medium">Started</th>
              <th className="px-2 py-2 text-right font-medium">Submitted</th><th className="px-2 py-2 text-right font-medium">Average</th><th className="px-2 py-2 text-right font-medium">Average %</th><th className="px-4 py-2 text-right font-medium">Passed</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.test_id} className="border-t border-hair">
                  <td className="px-4 py-1.5">{r.campus}{r.is_source ? <span className="ml-1.5 text-[12px] text-ink-500">(set here)</span> : r.published ? "" : <span className="ml-1.5 text-[12px] text-ink-500">not published</span>}</td>
                  <td className="px-2 py-1.5 text-right tabular">{r.students}</td><td className="px-2 py-1.5 text-right tabular">{r.started}</td><td className="px-2 py-1.5 text-right tabular">{r.submitted}</td>
                  <td className="px-2 py-1.5 text-right tabular">{n(r.average)}{r.average != null && r.total ? ` / ${Number(r.total)}` : ""}</td><td className="px-2 py-1.5 text-right tabular">{n(r.average_percent)}</td><td className="px-4 py-1.5 text-right tabular">{n(r.passed)}</td>
                </tr>))}
              {rows.length > 1 && <tr className="border-t border-hair font-medium"><td className="px-4 py-1.5">All</td><td className="px-2 py-1.5 text-right tabular">{all.s}</td><td className="px-2 py-1.5 text-right tabular">{all.st}</td><td className="px-2 py-1.5 text-right tabular">{all.sub}</td><td colSpan={3} /></tr>}
            </tbody>
          </table>)}
      </CardBody>
    </Card>
  );
}

// A campus's examinations department sets its copy of a university test: times inside the university's window, areas, published.
export function CampusCopySettings({ testId, from, opens, closes, uniOpens, uniCloses, location, uniLocation, zoneIds, zones, published }: {
  testId: number; from: string; opens: string; closes: string; uniOpens: string; uniCloses: string; location: string; uniLocation: string; zoneIds: number[]; zones: { id: number; name: string; radius_m: number }[]; published: boolean;
}) {
  const [o, setO] = useState(toLocal(opens));
  const [c, setC] = useState(toLocal(closes));
  const [loc, setLoc] = useState(location);
  const [z, setZ] = useState<number[]>(zoneIds);
  const [pub, setPub] = useState(published);
  const { msg, pending, run } = useAct();
  const allowed = uniLocation === "inside" ? ["inside"] : uniLocation === "record" ? ["record", "inside"] : ["off", "record", "inside"];
  return (
    <Card>
      <CardHeader title={`From ${from}`} />
      <CardBody className="space-y-3 text-[13px]">
        <p className="text-ink-700">The questions and marking are set by the university; this campus sets when its students sit it (between {fmt(uniOpens)} and {fmt(uniCloses)}), where, and who invigilates.</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[12px] text-ink-700">Opens<Input type="datetime-local" className="mt-0.5 h-9 text-[13px]" value={o} onChange={(e) => setO(e.target.value)} /></label>
          <label className="text-[12px] text-ink-700">Closes<Input type="datetime-local" className="mt-0.5 h-9 text-[13px]" value={c} onChange={(e) => setC(e.target.value)} /></label>
          <label className="text-[12px] text-ink-700">Location<Select className="mt-0.5 h-9 text-[13px]" value={loc} onChange={(e) => setLoc(e.target.value)}>
            {allowed.map((v) => <option key={v} value={v}>{v === "off" ? "Not asked" : v === "record" ? "Recorded" : "Must be inside the exam areas"}</option>)}</Select></label>
        </div>
        {loc === "inside" && (zones.length ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1">{zones.map((x) => (
            <label key={x.id} className="flex items-center gap-1"><input type="checkbox" checked={z.includes(x.id)} onChange={(e) => setZ(e.target.checked ? [...z, x.id] : z.filter((y) => y !== x.id))} />{x.name} ({x.radius_m} m)</label>))}
            <span className="text-[12px] text-ink-500">{z.length ? "" : "None ticked: any of the campus's areas."}</span></div>
        ) : <p className="text-down">This campus has no exam areas yet: add them in Settings, Exam areas.</p>)}
        <label className="flex items-center gap-2"><input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} />Published (students can see it)</label>
        <Button size="sm" disabled={pending} onClick={() => run(() => setCampusTest(testId, fromLocal(o), fromLocal(c), loc, loc === "inside" ? z : [], pub))}>Save</Button>
        <Msg m={msg} />
      </CardBody>
    </Card>
  );
}

// The examinations department picks the invigilators of any test of the campus.
export function InvigilatorPicker({ testId, staff, initial }: { testId: number; staff: { id: number; name: string }[]; initial: number[] }) {
  const [invig, setInvig] = useState<number[]>(initial);
  const [q, setQ] = useState("");
  const { msg, pending, run } = useAct();
  return (
    <Card>
      <CardHeader title={`Invigilators${invig.length ? ` (${invig.length})` : ""}`} />
      <CardBody className="space-y-2 text-[13px]">
        <p className="text-[12px] text-ink-500">Invigilators watch the test live: who is on which question, online, inside the area, how often they left the page. They cannot change the test. They are told when you save.</p>
        <Input className="h-8 w-64" aria-label="Find staff" placeholder="Find a member of staff" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex max-h-56 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">{staff.filter((x) => invig.includes(x.id) || (q.trim().length > 1 && x.name.toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 80).map((x) => (
          <label key={x.id} className="flex items-center gap-1"><input type="checkbox" checked={invig.includes(x.id)} onChange={(e) => setInvig(e.target.checked ? [...invig, x.id] : invig.filter((y) => y !== x.id))} />{x.name}</label>))}</div>
        <Button size="sm" disabled={pending} onClick={() => run(() => setInvigilators(testId, invig))}>Save invigilators</Button>
        <Msg m={msg} />
      </CardBody>
    </Card>
  );
}
