"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { saveCsv } from "@/components/accreditation/csv";
import { Kpi, Note, StatusDot, num } from "@/components/graduation/bits";
import type { Batch } from "@/components/graduation/staff-graduation";
import { loadAudit, setExtra, type AuditRow } from "@/app/dashboard/graduation/actions";

// The degree audit of one batch: earned against required, what is missing, Eligible or Not yet.
export function AuditPanel({ batch, admin }: { batch: Batch; admin: boolean }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "eligible" | "not">("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const reload = () => start(async () => { const r = await loadAudit(batch.id); if (r.ok) { setRows(r.rows); setError(null); } else setError(r.error); });
  useEffect(() => { reload(); }, [batch.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => (rows ?? []).filter((r) => (filter === "all" || (filter === "eligible") === r.eligible)
    && (!q.trim() || `${r.full_name} ${r.admission_no} ${r.reg_no ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))), [rows, filter, q]);
  const extras = rows?.find((r) => r.extras.length)?.extras ?? [];
  const eligible = (rows ?? []).filter((r) => r.eligible).length;
  const backlog = (rows ?? []).filter((r) => r.backlogs > 0).length;

  if (error) return <Note tone="bad">{error}</Note>;
  if (!rows) return <p className="text-[13px] text-ink-500">Loading</p>;
  const noRule = rows.length > 0 && rows.every((r) => r.reasons.includes("No graduation rules for this programme yet"));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Eligible" value={eligible.toLocaleString("en-IN")} />
        <Kpi label="Not yet" value={(rows.length - eligible).toLocaleString("en-IN")} />
        <Kpi label="With active backlogs" value={backlog.toLocaleString("en-IN")} />
      </div>
      {noRule && <Note tone="warn">This programme has no graduation rules yet. {admin ? "Set them on the Rules tab." : "The Registrar sets them."}</Note>}
      <Card>
        <CardHeader title="Degree audit" action={
          <div className="flex flex-wrap items-center gap-2">
            <Input className="h-8 w-48" placeholder="Search name or number" value={q} onChange={(e) => setQ(e.target.value)} />
            <Select className="h-8 w-36" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
              <option value="all">Everyone</option><option value="eligible">Eligible</option><option value="not">Not yet</option>
            </Select>
            <Button size="sm" variant="subtle" disabled={pending} onClick={reload}>Check again</Button>
            <Button size="sm" variant="subtle" onClick={() => saveCsv(`degree-audit-${batch.name}.csv`,
              ["Name", "Admission no", "Register no", "Programme", "Award", "Credits earned", "Credits required", "CGPA", "Backlogs", "Status", "What is missing"],
              shown.map((r) => [r.full_name, r.admission_no, r.reg_no ?? "", r.programme_code ?? "", r.degree_title ?? "", r.credits_earned, r.credits_required ?? "", r.cgpa ?? "", r.backlogs, r.eligible ? "Eligible" : "Not yet", r.reasons.join("; ")]))}>Download CSV</Button>
          </div>} />
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-[13.5px]">
            <thead className="bg-[#f1f1f2] text-left text-[13px] text-ink-500">
              <tr>
                {admin && extras.length > 0 && <th className="w-8 px-3 py-2"><input type="checkbox" aria-label="Tick everyone shown" checked={shown.length > 0 && shown.every((r) => picked.has(r.student_id))} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((r) => r.student_id)) : new Set())} /></th>}
                <th className="px-3 py-2 font-medium">Student</th><th className="px-3 py-2 text-right font-medium">Credits</th><th className="px-3 py-2 text-right font-medium">CGPA</th>
                <th className="px-3 py-2 text-right font-medium">Backlogs</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 font-medium">What is missing</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <FragmentRow key={r.student_id} r={r} open={open === r.student_id} onToggle={() => setOpen(open === r.student_id ? null : r.student_id)}
                  pick={admin && extras.length > 0 ? { on: picked.has(r.student_id), set: (on) => { const n = new Set(picked); if (on) n.add(r.student_id); else n.delete(r.student_id); setPicked(n); } } : null} />
              ))}
              {!shown.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-ink-500">{rows.length ? "No one matches." : "No students in this batch. Check the class and year of the batch."}</td></tr>}
            </tbody>
          </table>
        </CardBody>
      </Card>
      {admin && extras.length > 0 && <ExtraForm extras={extras} picked={[...picked]} pending={pending} onDone={(m) => { setMsg(m); if (m.ok) { setPicked(new Set()); reload(); } }} />}
      {msg && <p className={msg.ok ? "text-[13px] text-up" : "text-[13px] text-down"}>{msg.text}</p>}
    </div>
  );
}

function FragmentRow({ r, open, onToggle, pick }: { r: AuditRow; open: boolean; onToggle: () => void; pick: { on: boolean; set: (on: boolean) => void } | null }) {
  return (
    <>
      <tr className="border-t border-hair hover:bg-[#e9e9eb]/40">
        {pick && <td className="px-3 py-2"><input type="checkbox" aria-label={`Tick ${r.full_name}`} checked={pick.on} onChange={(e) => pick.set(e.target.checked)} /></td>}
        <td className="px-3 py-2"><button className="text-left text-[#0b57d0] hover:underline" onClick={onToggle}>{r.full_name}</button><div className="text-[12px] text-muted">{r.admission_no}{r.reg_no ? `, ${r.reg_no}` : ""}</div></td>
        <td className="px-3 py-2 text-right tabular-nums">{num(r.credits_earned)}{r.credits_required != null && <span className="text-ink-500"> of {num(r.credits_required)}</span>}</td>
        <td className="px-3 py-2 text-right tabular-nums">{r.cgpa ?? ""}</td>
        <td className="px-3 py-2 text-right tabular-nums">{r.backlogs || ""}</td>
        <td className="px-3 py-2">{r.eligible ? <StatusDot tone="ok">Eligible</StatusDot> : <StatusDot tone="warn">Not yet</StatusDot>}</td>
        <td className="px-3 py-2 text-[13px] text-ink-700">{r.reasons.join("; ")}</td>
      </tr>
      {open && (
        <tr className="bg-[#fafafa]"><td colSpan={7} className="px-3 py-3">
          <AuditDetail r={r} />
        </td></tr>
      )}
    </>
  );
}

export function AuditDetail({ r }: { r: AuditRow }) {
  return (
    <div className="grid gap-4 text-[13px] sm:grid-cols-3">
      <div>
        <div className="mb-1 font-semibold text-ink-900">Credits by category</div>
        {r.categories.length ? r.categories.map((c) => c.match === "entry" ? (
          // lateral entry exemption or transferred credits (0940): counted in the total, nothing required
          <div key={c.name} className="flex justify-between gap-3 py-0.5 text-ink-700"><span>{c.name}</span><span className="tabular-nums">{num(c.earned)} credits</span></div>
        ) : (
          <div key={c.name} className="flex justify-between gap-3 py-0.5"><span>{c.name}</span>
            <span className="tabular-nums">{num(c.earned)} of {num(c.required)} {Number(c.earned) >= Number(c.required) ? <StatusDot tone="ok">met</StatusDot> : <StatusDot tone="warn">short</StatusDot>}</span></div>
        )) : <p className="text-ink-500">No categories set.</p>}
      </div>
      <div>
        <div className="mb-1 font-semibold text-ink-900">Compulsory courses not passed</div>
        {r.missing_courses.length ? r.missing_courses.map((c) => <div key={c.course_id}>{c.code} {c.name}</div>) : <p className="text-ink-500">None.</p>}
      </div>
      <div>
        <div className="mb-1 font-semibold text-ink-900">Other conditions</div>
        {r.extras.length ? r.extras.map((x) => <div key={x.id} className="flex justify-between gap-3 py-0.5"><span>{x.label}</span>{x.met ? <StatusDot tone="ok">Met</StatusDot> : <StatusDot tone="warn">Not met</StatusDot>}</div>) : <p className="text-ink-500">None.</p>}
        {r.min_cgpa != null && <div className="mt-2 text-ink-500">Minimum CGPA {r.min_cgpa}</div>}
        {/* the award title: with research or a minor where the programme uses NEP options (0956) */}
        {r.degree_title && <div className="mt-2 text-ink-500">Award: {r.degree_title}</div>}
      </div>
    </div>
  );
}

function ExtraForm({ extras, picked, pending, onDone }: { extras: AuditRow["extras"]; picked: number[]; pending: boolean; onDone: (m: { ok: boolean; text: string }) => void }) {
  const [extra, setExtraId] = useState<number>(extras[0].id);
  const [note, setNote] = useState("");
  const [busy, start] = useTransition();
  return (
    <Card>
      <CardHeader title="Record a condition" />
      <CardBody className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="t-label mb-1.5 block">Condition</span>
          <Select required value={extra} onChange={(e) => setExtraId(Number(e.target.value))}>{extras.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></label>
        <label className="block min-w-64 flex-1"><span className="t-label mb-1.5 block">Note</span><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Internship at ..., certificate seen" /></label>
        <Button size="sm" disabled={busy || pending || !picked.length} onClick={() => start(async () => { const r = await setExtra(extra, picked, true, note); onDone(r.ok ? { ok: true, text: r.message ?? "Recorded." } : { ok: false, text: r.error }); })}>Met for {picked.length} ticked</Button>
        <Button size="sm" variant="subtle" disabled={busy || pending || !picked.length} onClick={() => start(async () => { const r = await setExtra(extra, picked, false, note); onDone(r.ok ? { ok: true, text: r.message ?? "Recorded." } : { ok: false, text: r.error }); })}>Not met</Button>
      </CardBody>
    </Card>
  );
}
