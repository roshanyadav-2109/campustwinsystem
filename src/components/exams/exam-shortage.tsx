"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { shortList, setShortageRule, allowShort, revokeShort, type ShortRow } from "@/app/dashboard/exam-timetable/shortage-actions";

type Rule = "withhold" | "allow" | "approve";
function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return <span role={m.ok ? "status" : "alert"} className={`text-[13px] font-medium ${m.ok ? "text-up" : "text-down"}`}>{m.text}</span>;
}

// The exam department: may students short of attendance sit this exam (hall ticket and seat)?
export function ExamShortage({ sessionId, rule }: { sessionId: number; rule: Rule }) {
  const [r, setR] = useState<Rule>(rule);
  const [rows, setRows] = useState<ShortRow[] | null>(null);
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const [pending, start] = useTransition();
  const router = useRouter();
  useEffect(() => {
    let live = true;
    shortList(sessionId).then((x) => { if (live) setRows(x.ok ? x.rows : []); });
    return () => { live = false; };
  }, [sessionId, tick]);
  const act = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => {
    const x = await fn(); setMsg(x.ok ? { ok: true, text: x.message ?? "Done." } : { ok: false, text: x.error ?? "Failed." });
    if (x.ok) { setTick((t) => t + 1); router.refresh(); }
  });
  return (
    <Card>
      <CardHeader title="Attendance shortage" action={<Msg m={msg} />} />
      <CardBody className="space-y-3 text-[13px]">
        <div className="flex flex-wrap items-center gap-2">
          <Select className="h-9 text-[13px]" aria-label="Students short of attendance" value={r} onChange={(e) => setR(e.target.value as Rule)}>
            <option value="withhold">No one short of attendance sits (no hall ticket, no seat)</option>
            <option value="approve">Only the students the exam department allows</option>
            <option value="allow">Everyone sits, short or not</option>
          </Select>
          <Button size="sm" disabled={pending || r === rule} onClick={() => act(() => setShortageRule(sessionId, r))}>Save</Button>
        </div>
        <p className="text-[12px] text-ink-500">Condoned or relaxed shortages already count as not short. Seating follows this rule; plan the seating again after changes.</p>
        {rows === null ? <p className="text-ink-500">Loading…</p> : rows.length === 0 ? <p className="text-ink-500">Nobody sitting this exam is short of attendance.</p> : (
          <table className="w-full">
            <thead><tr className="text-left text-[12px] text-ink-500"><th className="py-1 pr-3 font-medium">Student</th><th className="py-1 pr-3 font-medium">Short in</th><th className="py-1 font-medium">{rule === "approve" ? "Allowed" : "Status"}</th></tr></thead>
            <tbody>{rows.map((x) => (
              <tr key={x.student_id} className="border-t border-hair align-top">
                <td className="py-1.5 pr-3">{x.student_name} <span className="text-ink-500">{x.admission_no} · {x.class_label}</span></td>
                <td className="py-1.5 pr-3 text-down">{x.short_in}</td>
                <td className="py-1.5">
                  {rule === "allow" ? <span className="text-ink-500">Sits (everyone sits)</span>
                    : rule === "withhold" ? (x.whole === false && x.barred
                      ? <span><span className="text-down">Barred from some papers only</span><span className="block text-ink-700">{x.barred}</span><span className="block text-ink-500">Hall ticket prints with those papers marked Debarred; the other papers keep their seats.</span></span>
                      : <span className="text-down">Held back</span>)
                    : x.allowed ? (
                      <span className="inline-flex flex-wrap items-center gap-2"><span className="text-up">Allowed: {x.reason}</span>
                        <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => revokeShort(sessionId, x.student_id))}>Revoke</Button></span>
                    ) : (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <Input className="h-8 w-56 text-[12px]" aria-label={`Reason to allow ${x.student_name}`} placeholder="Reason" value={reasons[x.student_id] ?? ""}
                          onChange={(e) => setReasons({ ...reasons, [x.student_id]: e.target.value })} />
                        <Button size="sm" variant="subtle" disabled={pending || (reasons[x.student_id] ?? "").trim().length < 3} onClick={() => act(() => allowShort(sessionId, x.student_id, reasons[x.student_id] ?? ""))}>Allow</Button>
                      </span>
                    )}
                </td>
              </tr>))}
            </tbody>
          </table>
        )}
      </CardBody>
    </Card>
  );
}
