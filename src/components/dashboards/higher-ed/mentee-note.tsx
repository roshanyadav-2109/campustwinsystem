"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addMenteeNote } from "@/components/dashboards/higher-ed/actions";

// The last counselling note, and a small box to add the next one.
export function MenteeNote({ studentId, last }: { studentId: number; last: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = `mentee-note-${studentId}`;
  return (
    <div className="max-w-[260px]">
      {last ? <p className="line-clamp-2 text-ink-700">{last}</p> : <p className="text-ink-500">No notes yet</p>}
      {!open ? (
        <button type="button" className="mt-0.5 text-[12px] text-[#2a5ee0] hover:underline" onClick={() => setOpen(true)}>Add a note</button>
      ) : (
        <form className="mt-1 grid gap-1" onSubmit={(e) => {
          e.preventDefault(); setErr(null);
          start(async () => {
            const r = await addMenteeNote(studentId, text);
            if (r.ok) { setText(""); setOpen(false); router.refresh(); } else setErr(r.error);
          });
        }}>
          <label htmlFor={id} className="sr-only">Counselling note</label>
          <textarea required id={id} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={2}
            className="w-full rounded-sm border border-hair px-2 py-1 text-[13px]" placeholder="What you discussed" />
          <div className="flex gap-2">
            <button type="submit" disabled={pending || !text.trim()} className="rounded-sm bg-[#c8102e] px-2 py-0.5 text-[12px] font-medium text-white disabled:opacity-50">Save note</button>
            <button type="button" className="text-[12px] text-ink-700 hover:underline" onClick={() => { setOpen(false); setErr(null); }}>Cancel</button>
          </div>
          {err && <p className="text-[12px] text-down" role="alert">{err}</p>}
        </form>
      )}
    </div>
  );
}
