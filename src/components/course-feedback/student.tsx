"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Card, Chip, Fld, Note, Textarea } from "@/ui/parts";
import { CFB_KIND, fmtWhen, type CfbMine, type CfbMyItem, type CfbMyWindow } from "@/lib/course-feedback-shared";
import { submitFeedback } from "@/app/dashboard/course-feedback/actions";

const SCALE = [1, 2, 3, 4, 5] as const;
const WORD: Record<number, string> = { 1: "Poor", 2: "Fair", 3: "Good", 4: "Very good", 5: "Excellent" };

function RateTeacher({ w, item, onDone }: { w: CfbMyWindow; item: CfbMyItem; onDone: (msg: string) => void }) {
  const uid = useId();
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [comment, setComment] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const left = w.questions.filter((q) => !ratings[q.k]).length;
  const send = () => start(async () => {
    setErr(null);
    if (left) { setErr(`Rate every question (${left} left).`); return; }
    const r = await submitFeedback({ windowId: w.id, courseId: item.courseId, staffId: item.staffId, ratings, comment });
    if (r.ok) onDone(r.message ?? "Thank you."); else setErr(r.error);
  });
  return (
    <div className="mt-3 rounded-[8px] border border-[var(--ct-line)] p-4">
      <ol className="flex flex-col gap-4">
        {w.questions.map((q, i) => (
          <li key={q.k}>
            <fieldset>
              <legend className="text-[14px]">{i + 1}. {q.prompt} <span className="text-[var(--ct-bad)]" aria-hidden>*</span></legend>
              <div className="mt-2 flex flex-wrap gap-2" role="radiogroup">
                {SCALE.map((n) => (
                  <label key={n} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-2.5 py-1 text-[13px] ${ratings[q.k] === n ? "border-[var(--ct-link)] bg-[var(--ct-sunk)] font-medium" : "border-[var(--ct-line)]"}`}>
                    <input type="radio" required name={`${uid}-${q.k}`} value={n} checked={ratings[q.k] === n} className="sr-only"
                      onChange={() => setRatings((r) => ({ ...r, [q.k]: n }))} />
                    {n} <span className="ct-meta">{WORD[n]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
      <Fld label="Anything else for this teacher (optional)" htmlFor={`${uid}-c`} className="mt-4">
        <Textarea id={`${uid}-c`} rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Do not write your name" />
      </Fld>
      <div className="mt-3 flex gap-2">
        <Btn kind="primary" disabled={pending} onClick={send}>{pending ? "Sending" : "Send"}</Btn>
      </div>
      {err && <div className="mt-2"><Note ok={false}>{err}</Note></div>}
    </div>
  );
}

// A student's teachers to rate, per open window. Once sent, an answer cannot be changed or traced back.
export function StudentCourseFeedback({ mine }: { mine: CfbMine }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!mine.windows.length) return <Card><p className="ct-meta">No course feedback is open for you now.</p></Card>;
  return (
    <div className="flex flex-col gap-4">
      {msg && <Note ok>{msg}</Note>}
      {mine.windows.map((w) => {
        const left = w.items.filter((i) => !i.done).length;
        return (
          <Card key={w.id} title={`${CFB_KIND[w.kind]} feedback`} meta={`Closes ${fmtWhen(w.closesAt)}. ${left ? `${left} of ${w.items.length} left` : "All done, thank you"}`}>
            {mine.hallTicketRule && w.kind === "end" && left > 0 && <p className="mb-2 text-[13px] font-medium text-[var(--ct-bad)]">Your hall ticket opens after you finish this feedback.</p>}
            <p className="ct-meta">Anonymous: your teacher never sees who wrote what, only totals after the window closes.</p>
            <ul className="mt-2">
              {w.items.map((i) => {
                const key = `${w.id}:${i.courseId}:${i.staffId}`;
                return (
                  <li key={key} className="border-t border-[var(--ct-line)] py-3 first:border-t-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[15px] font-medium">{i.teacher}</div>
                        <div className="ct-meta">{i.code} {i.course}</div>
                      </div>
                      {i.done ? <Chip tone="ok">Done</Chip> : open === key ? null : <Btn size={28} kind="primary" onClick={() => { setMsg(null); setOpen(key); }}>Rate</Btn>}
                    </div>
                    {open === key && <RateTeacher w={w} item={i} onDone={(m) => { setOpen(null); setMsg(m); router.refresh(); }} />}
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}
