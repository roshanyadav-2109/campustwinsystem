"use client";
// The nurse's two first jobs, at the side: find a student (by name or admission number) and open the record, or write down a visit.
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { findStudents, recordVisit, type FoundStudent } from "@/app/dashboard/health-room/actions";
import { PanelButton } from "@/components/student/record-list";
import { Btn, Fld, Input, Note } from "@/ui/parts";
import { Checkbox, Sign, StateButton } from "@/ui/kit";

export const HealthRoomButtons = () => (
  <>
    <PanelButton kind="secondary" icon="search" label="Open a record" title="Open a student's record"><Find visit={false} /></PanelButton>
    <PanelButton icon="new" label="Record a visit"><Find visit /></PanelButton>
  </>
);

function Find({ visit }: { visit: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; list: FoundStudent[] }>({ q: "", list: [] });
  const [chosen, setChosen] = useState<FoundStudent | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const term = q.trim();
  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const t = setTimeout(() => { findStudents(term).then((list) => { if (live) setFound({ q: term, list }); }); }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [term]);
  const list = term.length < 2 ? [] : found.list;
  if (chosen) return <Visit s={chosen} back={() => setChosen(null)} saved={() => { setDone(chosen.full_name); setChosen(null); setQ(""); }} />;
  return (
    <div className="space-y-4">
      {done && <p role="status" className="kc-fine"><Sign kind="ok" size={18} />Visit saved for {done}</p>}
      <Fld label="Student" htmlFor={`hr-find-${visit}`}><Input id={`hr-find-${visit}`} type="search" autoComplete="off" placeholder="Name or admission number" value={q} onChange={(e) => { setQ(e.target.value); setDone(null); }} /></Fld>
      {term.length >= 2 && found.q === term && list.length === 0 && <p>Nobody found.</p>}
      <ul className="space-y-2">{list.map((s) => (
        <li key={s.id}><button type="button" className="w-full rounded-[8px] bg-panel px-4 py-2.5 text-left hover:bg-[#e9e9e9]" onClick={() => (visit ? setChosen(s) : router.push(`/dashboard/health-room/${s.id}`))}>
          <b className="block font-semibold">{s.full_name}</b>{[s.class_label, s.admission_no].filter(Boolean).join(", ")}</button></li>
      ))}</ul>
    </div>
  );
}

function Visit({ s, back, saved }: { s: FoundStudent; back: () => void; saved: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ complaint: "", action: "", sentHome: false, tellParent: true });
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await recordVisit({ studentId: s.id, ...f }); if (r.ok) { router.refresh(); saved(); } else setErr(r.error); }); }}>
      <div className="flex items-center gap-3 rounded-[8px] bg-panel px-4 py-2.5"><span className="min-w-0 flex-1"><b className="block font-semibold">{s.full_name}</b>{[s.class_label, s.admission_no].filter(Boolean).join(", ")}</span><Btn size={28} kind="quiet" onClick={back}>Change</Btn></div>
      <Fld label="What is wrong" htmlFor="hv-what"><Input id="hv-what" required autoFocus placeholder="Headache" value={f.complaint} onChange={(e) => setF({ ...f, complaint: e.target.value })} /></Fld>
      <Fld label="What was done" htmlFor="hv-done"><Input id="hv-done" placeholder="Rested 20 minutes" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} /></Fld>
      <Checkbox label="Sent home" checked={f.sentHome} onChange={(e) => setF({ ...f, sentHome: e.target.checked })} />
      <Checkbox label="Tell the parent" checked={f.tellParent} onChange={(e) => setF({ ...f, tellParent: e.target.checked })} />
      <StateButton type="submit" state={pending ? "working" : "ready"} ready="Save visit" working="Saving" done="Saved" disabled={!f.complaint.trim()} />
      {err && <Note ok={false}>{err}</Note>}
    </form>
  );
}
