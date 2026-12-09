"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { recordIncident, updateIncident } from "@/app/dashboard/discipline/actions";

export const CATEGORY_LABEL: Record<string, string> = {
  conduct: "Conduct", attendance: "Attendance", bullying: "Bullying", property: "Damage to property", safety: "Safety", academic: "Academic honesty", other: "Other",
};

export function IncidentForm({ students, today }: { students: { id: number; label: string }[]; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [studentId, setStudentId] = useState("");
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState("conduct");
  const [description, setDescription] = useState("");
  const [action, setAction] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = () => start(async () => {
    setNote(null);
    const r = await recordIncident({ studentId: Number(studentId), date, category, description, action });
    if (r.ok) { setNote({ ok: true, text: "Incident recorded." }); setDescription(""); setAction(""); setStudentId(""); router.refresh(); }
    else setNote({ ok: false, text: r.error });
  });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <Field label="Student" htmlFor="di-student">
        <Select id="di-student" value={studentId} onChange={(e) => setStudentId(e.target.value)} required>
          <option value="">Choose a student</option>
          {students.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </Select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Date" htmlFor="di-date"><Input id="di-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required /></Field>
        <Field label="Category" htmlFor="di-cat">
          <Select required id="di-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
      </div>
      <Field label="What happened" htmlFor="di-desc"><Textarea id="di-desc" rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} required /></Field>
      <Field label="Action taken (optional)" htmlFor="di-action"><Textarea id="di-action" rows={2} maxLength={1000} value={action} onChange={(e) => setAction(e.target.value)} /></Field>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending || !studentId || description.trim().length < 3}>Record incident</Button>
        {note && <span role="status" className={note.ok ? "text-[13px] text-up" : "text-[13px] font-medium text-down"}>{note.text}</span>}
      </div>
    </form>
  );
}

export function IncidentClose({ id, status, action }: { id: number; status: "open" | "closed"; action: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState(action ?? "");
  const [err, setErr] = useState<string | null>(null);
  const save = (next: "open" | "closed") => start(async () => {
    setErr(null);
    const r = await updateIncident(id, { action: text, status: next });
    if (r.ok) router.refresh(); else setErr(r.error);
  });
  return (
    <div className="mt-2 space-y-2">
      <Textarea aria-label="Action taken" rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="subtle" disabled={pending} onClick={() => save(status)}>Save action</Button>
        <Button type="button" size="sm" variant="subtle" disabled={pending} onClick={() => save(status === "open" ? "closed" : "open")}>{status === "open" ? "Close" : "Reopen"}</Button>
        {err && <span role="alert" className="text-[12px] font-medium text-down">{err}</span>}
      </div>
    </div>
  );
}
