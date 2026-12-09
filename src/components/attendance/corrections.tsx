"use client";
// Attendance corrections on the Attendance page, in the new visual language.
// Same actions as the Lectures page (components/courses/attendance-parts.tsx), which keeps its own look for now.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { requestCorrection, decideCorrection } from "@/app/dashboard/lectures/actions";
import type { Absence, Correction } from "@/components/courses/attendance-parts";
import { Btn, BtnRow, Card, Chip, Input, RowBlock } from "@/ui/parts";

type Msg = { ok: boolean; text: string } | null;
const PART: Record<string, string> = { theory: "Theory", practical: "Practical", tutorial: "Tutorial" };
const dmy = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const Note = ({ m }: { m: Msg }) => (m ? <p role={m.ok ? "status" : "alert"} className={`ct-status ${m.ok ? "ct-ok" : "ct-bad"}`}>{m.text}</p> : null);
const STATUS: Record<string, { word: string; tone: "ok" | "neutral" | "bad" }> = {
  pending: { word: "Waiting", tone: "neutral" },
  accepted: { word: "Accepted", tone: "ok" },
  declined: { word: "Declined", tone: "bad" },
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
      <Card icon="calendar" title="Absences, last 15 days" right={<Note m={msg} />} flush className="lg:col-span-8">
        {absences.length === 0 ? (
          <div className="ct-meta p-5">No absences</div>
        ) : (
          <ul>
            {absences.map((a) => (
              <li key={key(a)} className="ct-row flex-wrap">
                <span className="w-16 shrink-0 text-[14px] font-medium tabular-nums">{dmy(a.on_date)}</span>
                <span className="min-w-0 flex-1 text-[14px]">
                  {a.period ? `P${a.period} ` : ""}{a.subject ?? "Whole day"}{a.component && a.component !== "theory" ? ` (${PART[a.component]})` : ""}
                </span>
                {waiting.has(key(a)) ? (
                  <Chip>Waiting</Chip>
                ) : open === key(a) ? (
                  <span className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <label className="text-[12px] text-ink-700">What happened<Input required className="w-64! max-w-full" autoFocus
                      aria-label={`Why ${parent ? "your child was" : "you were"} present on ${a.on_date}`}
                      value={reason} onChange={(e) => setReason(e.target.value)} /></label>
                    <BtnRow>
                      <Btn size={28} kind="quiet" onClick={() => setOpen(null)}>Cancel</Btn>
                      <Btn size={28} kind="primary" disabled={pending || reason.trim().length < 3} onClick={() => send(a)}>Send</Btn>
                    </BtnRow>
                  </span>
                ) : (
                  <Btn size={28} onClick={() => { setOpen(key(a)); setReason(""); setMsg(null); }}>
                    {parent ? "Was present" : "I was present"}
                  </Btn>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card icon="pulse" title="Corrections asked" count={sent.length || undefined} flush className="self-start lg:col-span-4">
        {sent.length === 0 ? (
          <div className="ct-meta p-5">None yet</div>
        ) : (
          <ul>
            {sent.map((c) => {
              const st = STATUS[c.status] ?? { word: c.status, tone: "neutral" as const };
              return (
                <li key={c.id} className="ct-row">
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="text-[14px] font-medium tabular-nums">{dmy(c.on_date)}</span>
                      <span className="ct-meta min-w-0 flex-1 truncate">{c.period ? `P${c.period} ` : ""}{c.subject ?? ""}</span>
                    </span>
                    {c.decision_note && <span className="ct-meta mt-0.5 block">{c.decision_note}</span>}
                  </span>
                  <Chip tone={st.tone}>{st.word}</Chip>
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
export function CorrectionsInbox({ rows }: { rows: (Correction & { by_parent?: boolean })[] }) {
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
    <Card icon="pulse" title="Corrections asked" count={rows.length} right={<Note m={msg} />} flush>
      {rows.map((c) => (
        <RowBlock key={c.id} name={c.student ?? ""} className="flex-wrap"
          chips={c.by_parent ? <Chip>Parent</Chip> : undefined}
          title={<>{c.student}<span className="ct-meta ml-2 font-normal">{dmy(c.on_date)}{c.period ? ` P${c.period}` : ""}{c.subject ? ` ${c.subject}` : ""} “{c.reason}”</span></>}
          actions={<>
            <Input className="h-7! w-44!" aria-label={`Note for ${c.student}`} placeholder="Note to decline"
              value={note[c.id] ?? ""} onChange={(e) => setNote({ ...note, [c.id]: e.target.value })} />
            <BtnRow className="ml-1">
              <Btn size={28} kind="quiet" disabled={pending || !(note[c.id] ?? "").trim()} onClick={() => decide(c, false)}>Decline</Btn>
              <Btn size={28} disabled={pending} onClick={() => decide(c, true)}>Mark present</Btn>
            </BtnRow>
          </>} />
      ))}
    </Card>
  );
}
