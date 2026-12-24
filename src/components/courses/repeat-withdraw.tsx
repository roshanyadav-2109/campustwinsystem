"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { saveChangeRules, type ChangeRow } from "@/app/dashboard/courses/repeat-actions";

export type CourseChanges = {
  redo: boolean; withdraw_core: boolean; repeat_fee: number | null; max_attempts: number | null; kind: string;
  add_drop_until: string | null; withdraw_until: string | null; today: string; semester_no: number | null;
  registered: { pc: number; code: string; name: string; credits: number; status: string; repeat: boolean; core: boolean; semester_no: number; reason: string | null; section: string | null }[];
  options: { pc: number; code: string; name: string; credits: number; semester_no: number; grade: string; attempts: number; this_half: boolean; in_supp: boolean }[];
};
export type ChangeRules = { redo: boolean; withdraw_core: boolean; repeat_fee: number | null; max_attempts: number | null; semester_id: number | null; kind: string | null;
  starts_on: string | null; ends_on: string | null; add_drop_until: string | null; withdraw_until: string | null };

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
const dmy = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

// Setup (examinations department or office): the rules for withdrawing and retaking.
export function ChangeRulesCard({ rules }: { rules: ChangeRules }) {
  const [redo, setRedo] = useState(rules.redo);
  const [core, setCore] = useState(rules.withdraw_core);
  const [fee, setFee] = useState(rules.repeat_fee == null ? "" : String(Number(rules.repeat_fee)));
  const [attempts, setAttempts] = useState(rules.max_attempts == null ? "" : String(rules.max_attempts));
  const [until, setUntil] = useState(rules.withdraw_until ?? "");
  const { msg, pending, run } = useAct();
  return (
    <Card>
      <CardHeader title="Withdraw and retake" action={<Msg m={msg} />} />
      <CardBody className="space-y-3 text-[13px]">
        <label className="flex items-center gap-2"><input type="checkbox" checked={redo} onChange={(e) => setRedo(e.target.checked)} />
          Students may retake a failed or withdrawn course with a junior section</label>
        {redo && (
          <div className="flex flex-wrap items-end gap-2 pl-6">
            <label className="text-[12px] text-ink-700">Fee per retake (Rs)<Input className="mt-0.5 h-9 w-28 text-[13px]" placeholder="None" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
            <label className="text-[12px] text-ink-700">Most attempts<Input className="mt-0.5 h-9 w-20 text-[13px]" placeholder="Any" value={attempts} onChange={(e) => setAttempts(e.target.value)} /></label>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[12px] text-ink-700">Last day to withdraw (empty: not allowed)<Input type="date" className="mt-0.5 h-9 text-[13px]" value={until}
            min={rules.add_drop_until ?? rules.starts_on ?? undefined} max={rules.ends_on ?? undefined} onChange={(e) => setUntil(e.target.value)} /></label>
          {rules.add_drop_until && <span className="pb-2 text-[12px] text-ink-500">Add and drop ends {dmy(rules.add_drop_until)}</span>}
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={core} onChange={(e) => setCore(e.target.checked)} />Students may withdraw from core courses themselves</label>
        <Button size="sm" disabled={pending} onClick={() => run(() => saveChangeRules(redo, core, fee, attempts, rules.semester_id, until))}>Save</Button>
      </CardBody>
    </Card>
  );
}

// Reports: this semester's withdrawals and retakes.
export function ChangeList({ rows }: { rows: ChangeRow[] }) {
  if (!rows.length) return <p className="px-4 py-3 text-[13px] text-ink-500">No withdrawals or retakes this semester.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] text-[13px]">
        <thead><tr className="text-left text-[12px] text-ink-500"><th className="px-4 py-2 font-medium">Student</th><th className="px-2 py-2 font-medium">Course</th><th className="px-2 py-2 font-medium">Change</th><th className="px-2 py-2 font-medium">Details</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i} className="border-t border-hair">
            <td className="px-4 py-1.5">{r.student_name} <span className="text-ink-500">{r.admission_no}{r.section_label ? `, ${r.section_label}` : ""}</span></td>
            <td className="px-2 py-1.5"><b>{r.course_code}</b> {r.course_name}</td>
            <td className="px-2 py-1.5">{r.kind === "withdrawn" ? "Withdrawn (W)" : `Retake${r.status === "approved" ? ", approved" : ""}`}</td>
            <td className="px-2 py-1.5 text-ink-700">{r.kind === "withdrawn" ? r.reason ?? "" : r.attend_section ? `With ${r.attend_section}` : ""}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}