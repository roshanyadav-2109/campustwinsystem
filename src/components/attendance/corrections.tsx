"use client";
// Attendance corrections on the Attendance page, in the new visual language.
// Same actions as the Lectures page (components/courses/attendance-parts.tsx), which keeps its own look for now.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { requestCorrection, decideCorrection } from "@/app/dashboard/lectures/actions";
import type { Absence, Correction } from "@/components/courses/attendance-parts";
import { Card } from "@/components/attendance/parts";

type Msg = { ok: boolean; text: string } | null;
const PART: Record<string, string> = { theory: "Theory", practical: "Practical", tutorial: "Tutorial" };
const dmy = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`mt-3 ct-status ${m.ok ? "ct-ok" : "ct-bad"}`}>{m.text}</p> : null);
const STATUS: Record<string, { word: string; cls: string }> = {
  pending: { word: "Waiting", cls: "text-[var(--ct-muted)]" },
  accepted: { word: "Accepted", cls: "ct-ok" },
  declined: { word: "Declined", cls: "text-[var(--ct-text-2)]" },
};

// The student's (or parent's) recent absences: "I was present" goes to the teacher; and the requests already sent.
export function MyCorrections({ studentId, absences, sent, parent = false }: { studentId: number; absences: Absence[]; sent: Correction[]; parent?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const key = (a: { on_date: string; period: number | null; subject_id: number | null }) => `${a.on_date}|${a.period ?? ""}|${a.subject_id ?? ""}`;
  const waiting = new Set(sent.filter((c) => c.status === "pending").map(key));
  const send = (a: Absence) => start(async () => {
    const r = await requestCorrection({ studentId, date: a.on_date, period: a.period, subjectId: a.subject_id, reason });
    setMsg(r.ok ? { ok: true, text: r.message ?? "Sent" } : { ok: false, text: r.error });
    if (r.ok) { setOpen(null); setReason(""); router.refresh(); }
  });

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      <Card icon="calendar" title="Absences, last 15 days" className="lg:col-span-8">
        <Note m={msg} />
        {absences.length === 0 ? (
          <div className="ct-meta mt-4">No absences.</div>
        ) : (
          <ul className="mt-3">
            {absences.map((a) => (
              <li key={key(a)} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--ct-line)] py-2.5 last:border-b-0">
                <span className="w-20 shrink-0 text-[14px] font-medium tabular-nums">{dmy(a.on_date)}</span>
                <span className="min-w-0 flex-1 text-[14px] text-[var(--ct-text-2)]">
                  {a.period ? `P${a.period} · ` : ""}{a.subject ?? "Whole day"}{a.component && a.component !== "theory" ? ` (${PART[a.component]})` : ""}
                </span>
                {waiting.has(key(a)) ? (
                  <span className="ct-meta">Asked, waiting</span>
                ) : open === key(a) ? (
                  <span className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <input className="ct-input w-72 max-w-full" autoFocus
                      aria-label={`Why ${parent ? "your child was" : "you were"} present on ${a.on_date}`}
                      placeholder={parent ? "What happened (your child was present)" : "What happened (you were present)"}
                      value={reason} onChange={(e) => setReason(e.target.value)} />
                    <button type="button" className="ct-btn ct-btn-quiet" onClick={() => setOpen(null)}>Cancel</button>
                    <button type="button" className="ct-btn ct-btn-primary disabled:opacity-60" disabled={pending || reason.trim().length < 3} onClick={() => send(a)}>Send</button>
                  </span>
                ) : (
                  <button type="button" className="ct-btn h-8! px-3!" onClick={() => { setOpen(key(a)); setReason(""); setMsg(null); }}>
                    {parent ? "Was present" : "I was present"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card icon="pulse" title="Corrections asked" className="self-start lg:col-span-4">
        {sent.length === 0 ? (
          <div className="ct-meta mt-4">None yet. If a day is wrong, press {parent ? "“Was present”" : "“I was present”"} next to it.</div>
        ) : (
          <ul className="mt-3">
            {sent.map((c) => {
              const st = STATUS[c.status] ?? { word: c.status, cls: "text-[var(--ct-muted)]" };
              return (
                <li key={c.id} className="border-b border-[var(--ct-line)] py-2.5 last:border-b-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-medium tabular-nums">{dmy(c.on_date)}</span>
                    <span className="ct-meta min-w-0 flex-1 truncate">{c.period ? `P${c.period} ` : ""}{c.subject ?? ""}</span>
                    <span className={`ct-status ${st.cls}`}>{st.word}</span>
                  </div>
                  {c.decision_note && <div className="ct-meta mt-0.5">{c.decision_note}</div>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

// The class teacher's inbox: whole-day corrections asked by students or parents.
export function CorrectionsInbox({ rows }: { rows: Correction[] }) {
  const [note, setNote] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!rows.length) return null;
  const decide = (c: Correction, accept: boolean) => start(async () => {
    const r = await decideCorrection(c.id, accept, note[c.id] ?? "");
    setMsg(r.ok ? { ok: true, text: r.message ?? "Done" } : { ok: false, text: r.error });
    router.refresh();
  });
  return (
    <Card icon="pulse" title="Corrections asked" right={<span className="ct-needs">{rows.length} waiting</span>}>
      <Note m={msg} />
      <ul className="mt-3">
        {rows.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--ct-line)] py-2.5 last:border-b-0">
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-medium">{c.student}</span>
              <span className="ct-meta block">{dmy(c.on_date)}{c.period ? ` · P${c.period}` : ""}{c.subject ? ` · ${c.subject}` : ""} · “{c.reason}”</span>
            </span>
            <input className="ct-input h-8! w-48 text-[13px]!" aria-label={`Note for ${c.student}`} placeholder="Note (needed to decline)"
              value={note[c.id] ?? ""} onChange={(e) => setNote({ ...note, [c.id]: e.target.value })} />
            <button type="button" className="ct-btn ct-btn-quiet h-8! px-3! disabled:opacity-40" disabled={pending || !(note[c.id] ?? "").trim()} onClick={() => decide(c, false)}>Decline</button>
            <button type="button" className="ct-btn ct-btn-primary h-8! px-3! disabled:opacity-60" disabled={pending} onClick={() => decide(c, true)}>Mark present</button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
