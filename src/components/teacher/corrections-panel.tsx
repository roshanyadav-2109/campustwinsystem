"use client";
// Attendance corrections asked by students or parents, for the teacher who decides. One grey button in the title row says how
// many wait; the side panel holds them. Same decision as before: a note is needed to decline.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { decideCorrection } from "@/app/dashboard/lectures/actions";
import type { Correction } from "@/components/courses/attendance-parts";
import { Face, Btn, Empty, Fld, Input, Note } from "@/ui/parts";
import { FactsTable, SidePanel } from "@/ui/kit";

const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

export function CorrectionsPanel({ rows, course = "Subject" }: { rows: (Correction & { by_parent?: boolean })[]; course?: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!rows.length && !open) return null;
  const decide = (c: Correction, accept: boolean) => start(async () => {
    const r = await decideCorrection(c.id, accept, note[c.id] ?? "");
    setMsg(r.ok ? { ok: true, text: r.message ?? "Done" } : { ok: false, text: r.error });
    router.refresh();
  });
  return (
    <>
      <Btn icon="user-check" aria-expanded={open} onClick={() => { setMsg(null); setOpen(true); }}>{rows.length} {rows.length === 1 ? "correction" : "corrections"} asked</Btn>
      <SidePanel open={open} onClose={() => setOpen(false)} title="Corrections asked">
        <div className="flex flex-col gap-8">
          {msg && <Note ok={msg.ok}>{msg.text}</Note>}
          {!rows.length && <Empty art="all-done" icon="attendance" title="Nothing waiting" />}
          {rows.map((c) => (
            <section key={c.id} aria-label={c.student}>
              <h3 className="mb-3 flex items-center gap-3 text-[15.5px] font-semibold"><Face name={c.student ?? ""} photo={c.photo} gender={c.gender} size={28} />{c.student}</h3>
              <FactsTable facts={[["Marked", "Absent"], ["Date", `${day(c.on_date)}${c.period ? `, period ${c.period}` : ""}`], [course, c.subject], ["Asked by", c.by_parent == null ? null : c.by_parent ? "Parent" : "Student"], ["Reason", c.reason]]} />
              <Fld label="Note" htmlFor={`note-${c.id}`} hint="Needed to decline" className="mt-4">
                <Input id={`note-${c.id}`} value={note[c.id] ?? ""} onChange={(e) => setNote({ ...note, [c.id]: e.target.value })} />
              </Fld>
              <div className="mt-4 flex flex-wrap gap-2">
                <Btn icon="check" disabled={pending} onClick={() => decide(c, true)}>Mark present</Btn>
                <Btn kind="quiet" disabled={pending || !(note[c.id] ?? "").trim()} onClick={() => decide(c, false)}>Decline</Btn>
              </div>
            </section>
          ))}
        </div>
      </SidePanel>
    </>
  );
}
