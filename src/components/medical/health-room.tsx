"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/ui/hover-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { findStudents, recordVisit, type FoundStudent } from "@/app/dashboard/health-room/actions";

// The nurse finds a student (by name or admission number), opens the record, or
// records a health-room visit straight away.
export function HealthRoomDesk() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<FoundStudent[]>([]);
  const [chosen, setChosen] = useState<FoundStudent | null>(null);
  const [f, setF] = useState({ complaint: "", action: "", sentHome: false, tellParent: true });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const t = setTimeout(() => { findStudents(term).then(setFound); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="rounded-sm border border-hair bg-surface p-4">
      <h2 className="mb-2 text-[15px] font-semibold text-ink-900">Find a student</h2>
      <Input aria-label="Search students" placeholder="Name or admission number" value={q} onChange={(e) => { setQ(e.target.value); setChosen(null); if (e.target.value.trim().length < 2) setFound([]); }} />
      {!chosen && found.length > 0 && (
        <ul className="mt-2 divide-y divide-hair rounded-sm border border-hair">
          {found.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
              <span><b>{s.full_name}</b> <span className="text-ink-500">{[s.class_label, s.admission_no].filter(Boolean).join(" ")}</span></span>
              <span className="flex gap-2">
                <Link href={`/dashboard/health-room/${s.id}`} className="text-[#2a5ee0] hover:underline">Open record</Link>
                <button type="button" className="text-[#2a5ee0] hover:underline" onClick={() => setChosen(s)}>Record a visit</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {chosen && (
        <div className="mt-3 grid gap-2 rounded-sm border border-hair p-3">
          <div className="text-[13px]">Visit for <b>{chosen.full_name}</b> <span className="text-ink-500">{chosen.class_label}</span></div>
          <label className="grid gap-1 text-[12px] text-ink-500">Complaint<Input required placeholder="What the child came in with (e.g. headache)" value={f.complaint} onChange={(e) => setF({ ...f, complaint: e.target.value })} /></label>
          <Input aria-label="Action taken" placeholder="What was done (e.g. rested 20 minutes)" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} />
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={f.sentHome} onChange={(e) => setF({ ...f, sentHome: e.target.checked })} /> Sent home</label>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={f.tellParent} onChange={(e) => setF({ ...f, tellParent: e.target.checked })} /> Tell the parent</label>
          <div className="flex gap-2">
            <Button size="sm" disabled={pending} onClick={() => start(async () => {
              const r = await recordVisit({ studentId: chosen.id, ...f });
              setMsg(r.ok ? { ok: true, text: "Visit recorded." } : { ok: false, text: r.error });
              if (r.ok) { setChosen(null); setF({ complaint: "", action: "", sentHome: false, tellParent: true }); router.refresh(); }
            })}>Save visit</Button>
            <Button size="sm" variant="subtle" onClick={() => setChosen(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {msg && <p className={`mt-2 text-[12px] font-medium ${msg.ok ? "text-up" : "text-down"}`} role="status">{msg.text}</p>}
    </div>
  );
}
