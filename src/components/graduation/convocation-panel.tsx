"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { saveCsv } from "@/components/accreditation/csv";
import { Kpi, Note, StatusDot, day, num } from "@/components/graduation/bits";
import type { Batch } from "@/components/graduation/staff-graduation";
import { createConvocation, updateConvocation, loadRoll, buildRoll, editEntry, markGraduated, type RollRow } from "@/app/dashboard/graduation/actions";

export type Convocation = { id: number; title: string; held_on: string; venue: string | null; choice_until: string | null; status: "draft" | "final" | "done";
  medals: number; medal_first_attempt: boolean; distinction_cgpa: number; first_cgpa: number; second_cgpa: number };
const ATT: Record<string, string> = { undecided: "Not chosen", in_person: "In person", in_absentia: "In absentia" };
type Res = { ok: true; message?: string } | { ok: false; error: string };

export function ConvocationPanel({ convocations, batches, admin }: { convocations: Convocation[]; batches: Batch[]; admin: boolean }) {
  const router = useRouter();
  const [convId, setConvId] = useState<number | null>(convocations[0]?.id ?? null);
  const conv = convocations.find((c) => c.id === convId) ?? null;
  const [rows, setRows] = useState<RollRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [batchId, setBatchId] = useState<number>(batches[0]?.id ?? 0);
  const [confirmGrad, setConfirmGrad] = useState(false);

  const reload = (id: number) => start(async () => { const r = await loadRoll(id); if (r.ok) { setRows(r.rows); setError(null); } else setError(r.error); });
  useEffect(() => { if (convId) reload(convId); }, [convId]);
  const act = (f: () => Promise<Res>) => start(async () => {
    const r = await f(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
    if (r.ok && convId) { const x = await loadRoll(convId); if (x.ok) setRows(x.rows); router.refresh(); }
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-64"><span className="t-label mb-1.5 block">Convocation</span>
          <Select value={convId ?? ""} onChange={(e) => setConvId(Number(e.target.value) || null)}>
            {!convocations.length && <option value="">None yet</option>}
            {convocations.map((c) => <option key={c.id} value={c.id}>{c.title}, {day(c.held_on)}</option>)}
          </Select></label>
      </div>
      {admin && <NewConvocation onAdded={() => router.refresh()} />}
      {error && <Note tone="bad">{error}</Note>}
      {conv && rows && (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Kpi label="On the roll" value={rows.length.toLocaleString("en-IN")} />
            <Kpi label="In person" value={rows.filter((r) => r.attendance === "in_person").length.toLocaleString("en-IN")} />
            <Kpi label="In absentia" value={rows.filter((r) => r.attendance === "in_absentia").length.toLocaleString("en-IN")} />
            <Kpi label="Medals" value={rows.filter((r) => r.medal).length.toLocaleString("en-IN")} />
          </div>
          <p className="text-[13px] text-ink-500">
            {conv.status === "draft" ? <StatusDot tone="warn">Draft roll</StatusDot> : conv.status === "final" ? <StatusDot tone="ok">Final roll</StatusDot> : <StatusDot tone="none">Held, students graduated</StatusDot>}
            {" "}{day(conv.held_on)}{conv.venue ? `, ${conv.venue}` : ""}.{conv.choice_until && ` Students choose until ${day(conv.choice_until)}.`}
          </p>
          {admin && conv.status !== "done" && (
            <Card><CardHeader title="Prepare the roll" /><CardBody className="space-y-3">
              {conv.status === "draft" && (
                <div className="flex flex-wrap items-end gap-3">
                  <label className="block min-w-64"><span className="t-label mb-1.5 block">Batch</span>
                    <Select required value={batchId} onChange={(e) => setBatchId(Number(e.target.value))}>{batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></label>
                  <Button size="sm" disabled={pending || !batchId} onClick={() => act(() => buildRoll(conv.id, batchId))}>Add eligible and cleared students</Button>
                </div>
              )}
              <p className="text-[12px] text-muted">The roll takes students whose degree audit says Eligible and whose every clearance row is clear. Building again adds new ones and drops anyone no longer eligible. Medals: top {conv.medals} by CGPA in each programme{conv.medal_first_attempt ? ", passed every course at the first attempt" : ""}. Class: distinction from CGPA {conv.distinction_cgpa}, first {conv.first_cgpa}, second {conv.second_cgpa}.</p>
              <Settings conv={conv} pending={pending} onSave={(p) => act(() => updateConvocation(conv.id, p))} />
              <div className="flex flex-wrap gap-2 border-t border-hair pt-3">
                {conv.status === "draft" && <Button size="sm" variant="subtle" disabled={pending || !rows.length} onClick={() => act(() => updateConvocation(conv.id, { status: "final" }))}>Make the roll final</Button>}
                {conv.status === "final" && <Button size="sm" variant="subtle" disabled={pending} onClick={() => act(() => updateConvocation(conv.id, { status: "draft" }))}>Back to draft</Button>}
                {conv.status === "final" && !confirmGrad && <Button size="sm" variant="ghost" className="text-down" disabled={pending} onClick={() => setConfirmGrad(true)}>Mark everyone graduated</Button>}
                {confirmGrad && <span className="flex items-center gap-2 text-[13px]">{rows.length} students become alumni (left on {day(conv.held_on)}). This can&apos;t be undone here.
                  <Button size="sm" variant="danger" disabled={pending} onClick={() => { setConfirmGrad(false); act(() => markGraduated(conv.id)); }}>Confirm</Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmGrad(false)}>Cancel</Button></span>}
              </div>
            </CardBody></Card>
          )}
          <Card>
            <CardHeader title="Convocation roll" action={<Button size="sm" variant="subtle" onClick={() => saveCsv(`convocation-${conv.title}.csv`,
              ["Seat", "Name", "Admission no", "Register no", "Programme", "Degree", "Class", "CGPA", "Credits", "Rank", "Medal", "Attendance", "Graduated"],
              rows.map((r) => [r.seat_no ?? "", r.full_name, r.admission_no, r.reg_no ?? "", r.programme_code ?? "", r.degree_title, r.division ?? "", r.cgpa ?? "", r.credits ?? "", r.rank ?? "", r.medal ?? "", ATT[r.attendance] ?? r.attendance, r.graduated_at ? day(r.graduated_at) : ""]))}>Download CSV</Button>} />
            <CardBody className="overflow-x-auto p-0">
              <table className="w-full min-w-[820px] text-[13.5px]">
                <thead className="bg-[#f1f1f2] text-left text-[13px] text-ink-500"><tr>
                  <th className="px-3 py-2 text-right font-medium">Seat</th><th className="px-3 py-2 font-medium">Student</th><th className="px-3 py-2 font-medium">Degree</th><th className="px-3 py-2 font-medium">Class</th>
                  <th className="px-3 py-2 text-right font-medium">CGPA</th><th className="px-3 py-2 text-right font-medium">Rank</th><th className="px-3 py-2 font-medium">Medal</th><th className="px-3 py-2 font-medium">Attendance</th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => <RollLine key={r.entry_id} r={r} edit={admin && conv.status === "draft"} pending={pending} act={act} />)}
                  {!rows.length && <tr><td colSpan={8} className="px-3 py-6 text-center text-ink-500">No one on the roll yet.</td></tr>}
                </tbody>
              </table>
            </CardBody>
          </Card>
        </>
      )}
      {msg && <p className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
    </div>
  );
}

function RollLine({ r, edit, pending, act }: { r: RollRow; edit: boolean; pending: boolean; act: (f: () => Promise<Res>) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(r.degree_title);
  const [division, setDivision] = useState(r.division ?? "");
  return (
    <>
      <tr className="border-t border-hair">
        <td className="px-3 py-2 text-right tabular-nums">{r.seat_no}</td>
        <td className="px-3 py-2">{r.full_name}<div className="text-[12px] text-muted">{r.admission_no}{r.programme_code ? `, ${r.programme_code}` : ""}</div></td>
        <td className="px-3 py-2">{r.degree_title}{edit && <button className="ml-2 text-[12px] text-[#0b57d0] hover:underline" onClick={() => setOpen(!open)}>Edit</button>}</td>
        <td className="px-3 py-2">{r.division}</td>
        <td className="px-3 py-2 text-right tabular-nums">{r.cgpa != null ? num(r.cgpa, 2) : ""}</td>
        <td className="px-3 py-2 text-right tabular-nums">{r.rank}</td>
        <td className="px-3 py-2">{r.medal}</td>
        <td className="px-3 py-2">{r.attendance === "undecided" ? <StatusDot tone="none">Not chosen</StatusDot> : ATT[r.attendance]}</td>
      </tr>
      {open && (
        <tr className="bg-[#fafafa]"><td colSpan={8} className="px-3 py-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="block min-w-72 flex-1"><span className="t-label mb-1.5 block">Degree as printed</span><Input required value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="block w-56"><span className="t-label mb-1.5 block">Class</span><Input value={division} onChange={(e) => setDivision(e.target.value)} /></label>
            <Button size="sm" disabled={pending} onClick={() => { setOpen(false); act(() => editEntry(r.entry_id, title, division)); }}>Save</Button>
            <Button size="sm" variant="ghost" className="text-down" disabled={pending} onClick={() => { setOpen(false); act(() => editEntry(r.entry_id, title, division, true)); }}>Take off the roll</Button>
          </div>
        </td></tr>
      )}
    </>
  );
}

function Settings({ conv, pending, onSave }: { conv: Convocation; pending: boolean; onSave: (p: Parameters<typeof updateConvocation>[1]) => void }) {
  const [medals, setMedals] = useState(String(conv.medals));
  const [first, setFirst] = useState(conv.medal_first_attempt);
  const [dist, setDist] = useState(String(conv.distinction_cgpa));
  const [fc, setFc] = useState(String(conv.first_cgpa));
  const [sc, setSc] = useState(String(conv.second_cgpa));
  const [until, setUntil] = useState(conv.choice_until ?? "");
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="block w-24"><span className="t-label mb-1.5 block">Medals</span><Input inputMode="numeric" value={medals} onChange={(e) => setMedals(e.target.value)} /></label>
      <label className="block w-28"><span className="t-label mb-1.5 block">Distinction</span><Input inputMode="decimal" value={dist} onChange={(e) => setDist(e.target.value)} /></label>
      <label className="block w-28"><span className="t-label mb-1.5 block">First class</span><Input inputMode="decimal" value={fc} onChange={(e) => setFc(e.target.value)} /></label>
      <label className="block w-28"><span className="t-label mb-1.5 block">Second class</span><Input inputMode="decimal" value={sc} onChange={(e) => setSc(e.target.value)} /></label>
      <label className="block"><span className="t-label mb-1.5 block">Students choose until</span><Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
      <label className="flex h-10 items-center gap-1.5 text-[13px]"><input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} />Medals need first-attempt passes</label>
      <Button size="sm" variant="subtle" disabled={pending} onClick={() => onSave({ medals: Number(medals), medal_first_attempt: first, distinction_cgpa: Number(dist), first_cgpa: Number(fc), second_cgpa: Number(sc), choice_until: until || null })}>Save settings</Button>
    </div>
  );
}

function NewConvocation({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [heldOn, setHeldOn] = useState("");
  const [venue, setVenue] = useState("");
  const [until, setUntil] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <div><Button size="sm" variant="subtle" onClick={() => setOpen(true)}>Add a convocation</Button></div>;
  return (
    <Card><CardHeader title="Add a convocation" /><CardBody className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="block"><span className="t-label mb-1.5 block">Title</span><Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="12th Convocation" /></label>
        <label className="block"><span className="t-label mb-1.5 block">Date</span><Input required type="date" value={heldOn} onChange={(e) => setHeldOn(e.target.value)} /></label>
        <label className="block"><span className="t-label mb-1.5 block">Venue</span><Input value={venue} onChange={(e) => setVenue(e.target.value)} /></label>
        <label className="block"><span className="t-label mb-1.5 block">Students choose until</span><Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await createConvocation({ title, heldOn, venue, choiceUntil: until }); if (r.ok) { setOpen(false); setErr(null); onAdded(); } else setErr(r.error); })}>Add</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {err && <p className="text-[13px] text-down">{err}</p>}
    </CardBody></Card>
  );
}
