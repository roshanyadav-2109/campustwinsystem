"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { confirmAdmission, endSuspension, markStudiesOver, setProvisional, returnStudent, suspendStudent, withdrawGraduation } from "@/app/dashboard/students/[id]/status-actions";

// The student's place on the rolls (0620/0622), for the office and the head.
const STATUS_LABEL: Record<string, string> = {
  active: "Studying", suspended: "Suspended", completed_pending: "Studies over, backlogs or result pending",
  transferred: "Left (transfer)", discontinued: "Left (discontinued)", expelled: "Expelled", deceased: "Passed away", alumni: "Graduated / passed out",
};

type Props = {
  studentId: number; status: string; suspendedFrom: string | null; suspendedUntil: string | null; suspensionNote: string | null;
  higherEd: boolean; edition?: "school" | "college" | "university"; isHead: boolean; canAct: boolean; provisionalUntil: string | null; provisionalNote: string | null;
};

export function StudentStatusPanel(p: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [from, setFrom] = useState(""); const [until, setUntil] = useState(""); const [note, setNote] = useState("");
  const [pUntil, setPUntil] = useState(""); const [pNote, setPNote] = useState("");
  const [mode, setMode] = useState<"undo" | "revoke">("undo"); const [order, setOrder] = useState("");
  const run = (f: () => Promise<{ ok: true } | { ok: false; error: string }>, okText: string) => start(async () => {
    const r = await f();
    setMsg(r.ok ? { text: okText, ok: true } : { text: r.error, ok: false });
    if (r.ok) { setNote(""); setOrder(""); router.refresh(); }
  });
  const onRolls = ["active", "suspended", "completed_pending"].includes(p.status);
  if (!p.canAct) return null;
  return (
    <Card>
      <CardHeader title="On the rolls" />
      <CardBody className="space-y-3 text-[13px]">
        <p className="text-[14px] text-ink-900">{STATUS_LABEL[p.status] ?? p.status}
          {p.suspendedFrom && p.suspendedUntil ? <span className="text-ink-500"> suspension {p.suspendedFrom} to {p.suspendedUntil}{p.suspensionNote ? `: ${p.suspensionNote}` : ""}</span> : null}</p>

        {onRolls && (p.provisionalUntil ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-ink-900">Provisional admission until {p.provisionalUntil}{p.provisionalNote ? `: ${p.provisionalNote}` : ""}</span>
            <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => confirmAdmission(p.studentId), "Admission confirmed.")}>Papers received: confirm</Button>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-3">
            <label>Provisional until<Input required type="date" className="mt-1" value={pUntil} onChange={(e) => setPUntil(e.target.value)} /></label>
            <label className="sm:col-span-2">Papers pending<Input required className="mt-1" maxLength={200} value={pNote} onChange={(e) => setPNote(e.target.value)} placeholder="Class 12 marksheet, migration certificate" /></label>
            <div className="sm:col-span-3"><Button size="sm" variant="subtle" disabled={pending || !pUntil || !pNote.trim()} onClick={() => run(() => setProvisional(p.studentId, pUntil, pNote), "Marked provisional.")}>Mark admission provisional</Button></div>
          </div>
        ))}
        {(p.status === "active" || p.status === "suspended") && !p.suspendedFrom && (
          <div className="grid gap-2 sm:grid-cols-3">
            <label>First day<Input required type="date" className="mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>Last day<Input required type="date" className="mt-1" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
            <label>Reason or order no<Input required className="mt-1" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <div className="sm:col-span-3"><Button size="sm" variant="subtle" disabled={pending || !from || !until || !note.trim()} onClick={() => run(() => suspendStudent(p.studentId, from, until, note), "Suspension saved.")}>Suspend</Button></div>
          </div>
        )}
        {p.suspendedFrom && (
          <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => endSuspension(p.studentId, ""), "Suspension ended.")}>End the suspension now</Button>
        )}
        {p.higherEd && (p.status === "active" || p.status === "suspended") && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[220px] flex-1">Studies over, backlogs pending (note)<Input className="mt-1" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => markStudiesOver(p.studentId, note), "Marked: studies over, backlogs pending.")}>Mark studies over</Button>
          </div>
        )}
        {p.status === "completed_pending" && (
          <Button size="sm" variant="subtle" disabled={pending} onClick={() => run(() => returnStudent(p.studentId, "Back to studying"), "Back on the rolls as studying.")}>Back to studying</Button>
        )}
        {p.status === "alumni" && p.isHead && (
          <div className="grid gap-2 sm:grid-cols-3">
            <label>Withdraw graduation<Select className="mt-1" value={mode} onChange={(e) => setMode(e.target.value as "undo" | "revoke")}>
              <option value="undo">Undo (a mistake, within 30 days)</option><option value="revoke">Revoke the degree (by order)</option></Select></label>
            <label>Reason<Input required className="mt-1" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <label>Order no{mode === "undo" ? " (optional)" : ""}<Input required={mode === "revoke"} className="mt-1" maxLength={80} value={order} onChange={(e) => setOrder(e.target.value)} /></label>
            <div className="sm:col-span-3"><Button size="sm" variant="danger" disabled={pending || !note.trim() || (mode === "revoke" && !order.trim())} onClick={() => run(() => withdrawGraduation(p.studentId, mode, note, order), "Graduation withdrawn.")}>Withdraw graduation</Button></div>
          </div>
        )}
        {!onRolls && p.status !== "alumni" && <p className="text-ink-500">To bring the student back, use Students, Left the {p.edition ?? "school"}, Bring back.</p>}
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-up" : "text-down"}>{msg.text}</p>}
      </CardBody>
    </Card>
  );
}
