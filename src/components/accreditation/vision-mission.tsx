"use client";
// Vision and mission of the institution and of each department (1105). The IQAC and the head write all of them; a Head of
// Department writes their own department's. Everyone in the institution may read them.
import { useEffect, useState } from "react";
import { saveVision, visions, type VisionRow } from "@/app/dashboard/accreditation/actions";
import { useAct } from "@/components/student/records";
import { Btn, Fld, Note, Textarea } from "@/ui/parts";

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

export function VisionMission() {
  const [rows, setRows] = useState<VisionRow[] | null>(null);
  const [edit, setEdit] = useState<number | null>(null); // the department, 0 for the institution
  const [f, setF] = useState({ vision: "", mission: "" });
  const [again, setAgain] = useState(0);
  const { pending, problem, setProblem, run } = useAct();
  useEffect(() => { let on = true; visions().then((r) => { if (on) setRows(r); }); return () => { on = false; }; }, [again]);
  if (!rows) return <p role="status">Opening</p>;
  return (
    <div className="space-y-4">
      {rows.filter((r) => r.vision || r.can).map((r) => {
        const id = r.department_id ?? 0;
        return (
          <section key={id} aria-label={r.name} className="rounded-[8px] bg-panel p-6">
            <div className="mb-3 flex items-start justify-between gap-4"><h2 className="t-h2">{r.name}</h2>
              {r.can && edit !== id && <Btn size={28} onClick={() => { setProblem(null); setF({ vision: r.vision ?? "", mission: r.mission ?? "" }); setEdit(id); }}>{r.vision ? "Change" : "Write"}</Btn>}</div>
            {edit === id ? (
              <form noValidate className="mx-auto max-w-[760px] space-y-5" onSubmit={(e) => { e.preventDefault(); run(() => saveVision(r.department_id, f.vision, f.mission), () => { setEdit(null); setAgain(again + 1); }); }}>
                <Fld label="Vision" htmlFor={`vm-v${id}`}><Textarea required id={`vm-v${id}`} rows={3} maxLength={1500} value={f.vision} onChange={(e) => setF({ ...f, vision: e.target.value })} /></Fld>
                <Fld label="Mission, one statement on each line" htmlFor={`vm-m${id}`}><Textarea required id={`vm-m${id}`} rows={5} maxLength={3000} value={f.mission} onChange={(e) => setF({ ...f, mission: e.target.value })} /></Fld>
                {problem && <Note ok={false}>{problem}</Note>}
                <div className="flex gap-2"><Btn type="submit" kind="primary" disabled={pending || !f.vision.trim() || !f.mission.trim()}>{pending ? "Saving" : "Save"}</Btn><Btn disabled={pending} onClick={() => setEdit(null)}>Cancel</Btn></div>
              </form>
            ) : r.vision ? (
              <div className="grid gap-6 lg:grid-cols-2">
                <div><h3 className="mb-1 font-semibold">Vision</h3><p className="whitespace-pre-line">{r.vision}</p></div>
                <div><h3 className="mb-1 font-semibold">Mission</h3>{lines(r.mission ?? "").length > 1 ? <ol className="list-decimal space-y-1 pl-5">{lines(r.mission ?? "").map((m, i) => <li key={i}>{m}</li>)}</ol> : <p>{r.mission}</p>}</div>
              </div>
            ) : <p>Not written yet</p>}
          </section>
        );
      })}
      {!rows.some((r) => r.vision || r.can) && <p>No vision or mission written yet. The IQAC or the head writes them.</p>}
    </div>
  );
}
