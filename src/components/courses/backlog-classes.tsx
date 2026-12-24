"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { setBacklogMode, type BacklogMode, type ModeRow } from "@/app/dashboard/courses/backlog-actions";

function useAct() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) => start(async () => {
    const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Failed." }); if (r.ok) { after?.(); router.refresh(); }
  });
  return { msg, pending, run };
}
function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}
const MODES: { v: BacklogMode; l: string }[] = [
  { v: "with_juniors", l: "Classes with a junior section" }, { v: "separate", l: "A backlog class of its own" }, { v: "exam_only", l: "No classes: supplementary exam only" }];

// Settings: how each course clears a backlog.
export function BacklogModes({ rows }: { rows: ModeRow[] }) {
  const [q, setQ] = useState("");
  const [modes, setModes] = useState<Record<number, BacklogMode>>(() => Object.fromEntries(rows.map((r) => [r.course_id, r.backlog_mode])));
  const { msg, pending, run } = useAct();
  const shown = rows.filter((r) => !q.trim() || `${r.code} ${r.name}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60);
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader title="Backlogs: classes or exam only" action={<Msg m={msg} />} />
      <CardBody className="space-y-2 text-[13px]">
        <p className="text-ink-700">How a student clears a failed course: attend with a junior section, attend a backlog class of its own, or only sit the supplementary exam. Also turn on re-registering (Course registration, Setup).</p>
        <Input className="h-9 w-64 text-[13px]" aria-label="Find a course" placeholder="Find a course" value={q} onChange={(e) => setQ(e.target.value)} />
        <table className="w-full">
          <tbody>{shown.map((r) => (
            <tr key={r.course_id} className="border-t border-hair">
              <td className="py-1 pr-3"><b>{r.code}</b> {r.name}</td>
              <td className="py-1 text-right">
                <Select className="h-8 text-[12px]" aria-label={`Backlogs in ${r.code}`} disabled={!r.can_change || pending} value={modes[r.course_id]}
                  onChange={(e) => { const v = e.target.value as BacklogMode; setModes((m) => ({ ...m, [r.course_id]: v })); run(() => setBacklogMode(r.course_id, v)); }}>
                  {MODES.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</Select>
              </td>
            </tr>))}
          </tbody>
        </table>
        {rows.length > shown.length && <p className="text-[12px] text-ink-500">Showing {shown.length} of {rows.length}; search to find others.</p>}
      </CardBody>
    </Card>
  );
}

// A student's (or parent's) backlog classes.
export function MyBacklogClasses({ rows }: { rows: { course_code: string; course_name: string; batch_name: string; teachers: string | null; held: number; attended: number }[] }) {
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader title="Backlog classes" />
      <CardBody className="space-y-1 text-[13px]">{rows.map((r) => (
        <p key={r.course_code}><b>{r.course_code}</b> {r.course_name}: {r.batch_name}{r.teachers ? `, ${r.teachers}` : ""}. Attendance {r.held ? `${r.attended}/${r.held} (${Math.round((r.attended / r.held) * 1000) / 10}%)` : "not marked yet"}.</p>))}
      </CardBody>
    </Card>
  );
}
