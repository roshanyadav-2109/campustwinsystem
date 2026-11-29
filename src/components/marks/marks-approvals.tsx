"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { decideMarks } from "@/app/dashboard/marks/actions";
import { istShort } from "@/lib/ist";

// The principal's list of marks waiting for release (schools, 0252).
export type PendingMarks = {
  id: number; name: string; date: string; max: number; section: string; subject: string; by: string | null; at: string | null;
  entered: number; size: number; rows: { name: string; roll: number | null; value: string }[];
};

export function MarksApprovals({ items }: { items: PendingMarks[] }) {
  if (!items.length) return <p className="rounded-md border border-hair bg-surface p-4 text-[14px] text-ink-700">No marks are waiting for your approval.</p>;
  return <div className="space-y-3">{items.map((m) => <Item key={m.id} m={m} />)}</div>;
}

function Item({ m }: { m: PendingMarks }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const act = (release: boolean) => {
    setErr(null);
    start(async () => {
      const r = await decideMarks(m.id, release, release ? undefined : note);
      if (r.ok) router.refresh(); else setErr(r.error);
    });
  };
  return (
    <section className="rounded-md border border-hair bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-ink-900">{m.name} · {m.subject} · Class {m.section}</div>
          <div className="mt-0.5 text-[13px] text-ink-700">
            Out of {m.max} · entered <span className="tabular">{m.entered}/{m.size}</span>
            {m.by ? ` · sent by ${m.by}` : ""}{m.at ? ` on ${istShort(m.at)}` : ""}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)}>{open ? "Hide marks" : "See marks"}</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setReturning((v) => !v)}>Return</Button>
          <Button size="sm" variant="primary" disabled={pending} onClick={() => act(true)}>{pending ? "Saving…" : "Release to students and parents"}</Button>
        </div>
      </div>
      {returning && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor={`note-${m.id}`} className="text-[13px] font-medium text-ink-900">What should the teacher check?</label>
            <Textarea id={`note-${m.id}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <Button size="sm" variant="primary" disabled={pending} onClick={() => act(false)}>Send back to the teacher</Button>
        </div>
      )}
      {err && <p className="mt-2 text-[13px] font-medium text-down" role="alert">{err}</p>}
      {open && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[320px] text-[13px]">
            <thead><tr className="border-b border-hair text-left text-ink-700"><th className="py-1.5 pr-3 font-semibold">Roll</th><th className="py-1.5 pr-3 font-semibold">Student</th><th className="py-1.5 font-semibold">Marks</th></tr></thead>
            <tbody>
              {m.rows.map((r, i) => (
                <tr key={i} className="border-b border-hair last:border-0">
                  <td className="py-1.5 pr-3 tabular text-ink-700">{r.roll ?? "—"}</td>
                  <td className="py-1.5 pr-3 text-ink-900">{r.name}</td>
                  <td className="py-1.5 tabular text-ink-900">{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
