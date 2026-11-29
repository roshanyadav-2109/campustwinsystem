"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { recommendPromotion, decidePromotion } from "@/app/dashboard/promotion/actions";
import { cn } from "@/lib/utils";

// Schools (0252): the class teacher recommends, the principal approves; the
// office then promotes (and must match what was approved).
type Outcome = "promoted" | "retained" | "transferred" | "graduated";
export type RecRow = {
  studentId: number; name: string; roll: number | null;
  recId: number | null; outcome: Outcome | null; remark: string | null;
  status: "recommended" | "approved" | "returned" | null; note: string | null;
};

const OUTCOMES: { v: Outcome; label: string }[] = [
  { v: "promoted", label: "Promote" }, { v: "retained", label: "Keep in the same class" },
  { v: "transferred", label: "Leaving (TC)" }, { v: "graduated", label: "Passed out" },
];
const STATUS: Record<string, { label: string; cls: string }> = {
  recommended: { label: "Waiting for the principal", cls: "text-watch" },
  approved: { label: "Approved", cls: "text-up" },
  returned: { label: "Returned", cls: "text-down" },
};

export function RecommendForm({ fromYear, toYear, toYearName, classLabel, rows, graduating }: {
  fromYear: number; toYear: number; toYearName: string; classLabel: string; rows: RecRow[]; graduating: boolean;
}) {
  const router = useRouter();
  const [vals, setVals] = useState<Record<number, { outcome: Outcome; remark: string }>>(() => Object.fromEntries(
    rows.map((r) => [r.studentId, { outcome: r.outcome ?? (graduating ? "graduated" : "promoted"), remark: r.remark ?? "" }])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const open = rows.filter((r) => r.status !== "approved");
  const save = () => {
    setMsg(null);
    start(async () => {
      const r = await recommendPromotion({ fromYear, toYear, rows: open.map((x) => ({ student_id: x.studentId, outcome: vals[x.studentId].outcome, remark: vals[x.studentId].remark })) });
      if (r.ok) { setMsg({ ok: true, text: `Sent ${r.count} recommendation${r.count === 1 ? "" : "s"} to the principal.` }); router.refresh(); }
      else setMsg({ ok: false, text: r.error });
    });
  };
  return (
    <section className="rounded-md border border-hair bg-surface p-4">
      <h2 className="text-[16px] font-semibold text-ink-900">Recommend for {toYearName}: Class {classLabel}</h2>
      <p className="mt-1 text-[13px] text-ink-700">Choose each student&apos;s outcome and send it to the principal. Once approved, the office moves the class to the new session.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] text-[13px]">
          <thead><tr className="border-b border-hair text-left text-ink-700">
            <th className="py-2 pr-3 font-semibold">Roll</th><th className="py-2 pr-3 font-semibold">Student</th>
            <th className="py-2 pr-3 font-semibold">Outcome</th><th className="py-2 pr-3 font-semibold">Remark</th><th className="py-2 font-semibold">Status</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => {
              const locked = r.status === "approved";
              const v = vals[r.studentId];
              return (
                <tr key={r.studentId} className="border-b border-hair last:border-0 align-top">
                  <td className="py-2 pr-3 tabular text-ink-700">{r.roll ?? "—"}</td>
                  <td className="py-2 pr-3 text-ink-900">{r.name}</td>
                  <td className="py-2 pr-3">
                    <Select aria-label={`Outcome for ${r.name}`} id={`out-${r.studentId}`} value={v.outcome} disabled={locked}
                      onChange={(e) => setVals((s) => ({ ...s, [r.studentId]: { ...s[r.studentId], outcome: e.target.value as Outcome } }))}>
                      {OUTCOMES.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                    </Select>
                  </td>
                  <td className="py-2 pr-3">
                    <Input aria-label={`Remark for ${r.name}`} id={`rem-${r.studentId}`} maxLength={300} value={v.remark} disabled={locked}
                      onChange={(e) => setVals((s) => ({ ...s, [r.studentId]: { ...s[r.studentId], remark: e.target.value } }))} />
                  </td>
                  <td className="py-2">
                    {r.status ? <span className={cn("font-medium", STATUS[r.status].cls)}>{STATUS[r.status].label}</span> : <span className="text-ink-500">Not sent</span>}
                    {r.status === "returned" && r.note && <div className="mt-0.5 text-[12px] text-ink-700">{r.note}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={pending || !open.length} onClick={save}>{pending ? "Sending…" : "Send to the principal"}</Button>
        {msg && <span className={cn("text-[13px] font-medium", msg.ok ? "text-up" : "text-down")} role="status">{msg.text}</span>}
      </div>
    </section>
  );
}

export type ClassRecs = { classLabel: string; rows: { id: number; name: string; outcome: Outcome; remark: string | null; status: "recommended" | "approved" | "returned"; by: string | null }[] };

export function PrincipalApprovals({ groups }: { groups: ClassRecs[] }) {
  if (!groups.length) return <p className="rounded-md border border-hair bg-surface p-4 text-[14px] text-ink-700">No class teacher has sent recommendations yet.</p>;
  return <div className="space-y-3">{groups.map((g) => <ClassGroup key={g.classLabel} g={g} />)}</div>;
}

function ClassGroup({ g }: { g: ClassRecs }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [returning, setReturning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const waiting = g.rows.filter((r) => r.status === "recommended");
  const act = (approve: boolean) => {
    setErr(null);
    start(async () => {
      const r = await decidePromotion(waiting.map((x) => x.id), approve, approve ? undefined : note);
      if (r.ok) { setReturning(false); router.refresh(); } else setErr(r.error);
    });
  };
  const counts = (o: Outcome) => g.rows.filter((r) => r.outcome === o).length;
  return (
    <section className="rounded-md border border-hair bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-ink-900">Class {g.classLabel}</div>
          <div className="mt-0.5 text-[13px] text-ink-700">
            {counts("promoted")} promote · {counts("retained")} keep back · {counts("transferred")} leaving · {counts("graduated")} passing out
            {g.rows[0]?.by ? ` · from ${g.rows[0].by}` : ""}
          </div>
        </div>
        {waiting.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setReturning((v) => !v)}>Return</Button>
            <Button size="sm" variant="primary" disabled={pending} onClick={() => act(true)}>{pending ? "Saving…" : `Approve ${waiting.length}`}</Button>
          </div>
        ) : <span className="text-[13px] font-medium text-up">All decided</span>}
      </div>
      {returning && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor={`pn-${g.classLabel}`} className="text-[13px] font-medium text-ink-900">Note for the class teacher</label>
            <Textarea id={`pn-${g.classLabel}`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button size="sm" variant="primary" disabled={pending} onClick={() => act(false)}>Send back</Button>
        </div>
      )}
      {err && <p className="mt-2 text-[13px] font-medium text-down" role="alert">{err}</p>}
      {g.rows.some((r) => r.outcome !== "promoted") && (
        <ul className="mt-2 space-y-0.5 text-[13px]">
          {g.rows.filter((r) => r.outcome !== "promoted").map((r) => (
            <li key={r.id}><span className="font-medium">{r.name}</span>: {OUTCOMES.find((o) => o.v === r.outcome)?.label}{r.remark ? ` (${r.remark})` : ""}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
