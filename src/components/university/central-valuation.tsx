"use client";
import { useEffect, useState } from "react";
import { centralValuation, universityEvaluators, centralAllot } from "@/app/dashboard/question-papers/actions";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, day, useAct } from "@/components/student/records";
import { Btn, Filter, FilterBar, Fld, Input, Note } from "@/ui/parts";
import { Bar, Choices, SidePanel } from "@/ui/kit";

type Row = Awaited<ReturnType<typeof centralValuation>>[number];

// Central valuation of a common exam: each campus codes its own scripts; here they are sent to evaluators from any
// campus (another campus's evaluator whenever one is chosen). Marks go back to the campuses, which decode them.
export function CentralValuation({ campusId, exams }: { campusId: number; exams: { id: number; name: string }[] }) {
  const [exam, setExam] = useState(exams[0]?.id ?? 0);
  const [got, setGot] = useState<{ exam: number; rows: Row[] } | null>(null);
  const [people, setPeople] = useState<{ staff_id: number; name: string; campus: string }[]>([]);
  const [open, setOpen] = usePanelOpen<string>(null);
  const [pick, setPick] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const { pending, run, problem, setProblem, said, hush } = useAct();
  useEffect(() => { void universityEvaluators(campusId).then(setPeople); }, [campusId]);
  const read = (id: number) => centralValuation(id).then((rows) => setGot({ exam: id, rows }));
  useEffect(() => { if (exam) void read(exam); }, [exam]);
  if (!exams.length) return null;
  const rows = got?.exam === exam ? got.rows : null, now = rows?.find((r) => String(r.paper_id) === open);
  const word = q.trim().toLowerCase(), shown = people.filter((p) => pick.includes(String(p.staff_id)) || !word || `${p.name} ${p.campus}`.toLowerCase().includes(word));
  return (
    <section className="mt-9">
      <h2 className="ct-h2 mb-3">Central valuation</h2>
      <FilterBar label="Central valuation"><Filter label="Common exam" value={String(exam)} onChange={(v) => { setOpen(null); setExam(Number(v)); }} options={exams.map((x) => ({ value: String(x.id), label: x.name }))} /></FilterBar>
      {!rows ? <p role="status">Opening the papers</p> : <Records art="no-exams" title="Papers" rows={rows} rowKey={(r) => String(r.paper_id)} name={(r) => r.subject} none="No papers in this exam" page={30} open={open} onOpen={(k) => { setPick([]); setQ(""); setProblem(null); setOpen(k); }}
        cols={[{ head: "Subject", cell: (r) => r.subject, lead: true }, { head: "Class", cell: (r) => r.class_name ?? "", width: "15%" }, { head: "Date", cell: (r) => day(r.exam_date), width: "14%" }, { head: "Scripts", cell: (r) => r.scripts, align: "r", width: "9%" },
          { head: "Not given out", cell: (r) => (r.unassigned > 0 ? <span className="text-down">{r.unassigned}</span> : ""), align: "r", width: "13%" }, { head: "Marked", cell: (r) => <Bar pct={r.scripts ? (100 * r.marked) / r.scripts : 0} label={`${r.marked} of ${r.scripts} marked`} />, width: "15%" }]} />}
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.subject ?? ""} foot={now && now.unassigned > 0 && <Btn kind="primary" disabled={pending || !pick.length} onClick={() => run(() => centralAllot(now.paper_id, pick.map(Number)), () => { setOpen(null); void read(exam); })}>{pending ? "Sending" : "Send the scripts"}</Btn>}>
        {now && <div className="space-y-6">
          <Facts facts={[["Class", now.class_name], ["Date", day(now.exam_date)], ["Scripts", now.scripts], ["Campuses", now.campuses], ["Not given out", now.unassigned], ["Marked", now.marked], ["Decoded", now.decoded], ["Evaluators", now.evaluators]]} />
          {now.unassigned > 0 && <Fld label="Send to evaluators">
            {people.length > 8 && <Input type="search" aria-label="Find an evaluator" placeholder="Name or campus" className="mb-3" value={q} onChange={(e) => setQ(e.target.value)} />}
            <Choices many label="Evaluators" value={pick} onChange={setPick} options={shown.slice(0, 30).map((p) => ({ value: String(p.staff_id), label: `${p.name} (${p.campus})` }))} />
            {shown.length > 30 && <p className="mt-2">Type a name to find the others.</p>}</Fld>}
          {problem && <Note ok={false}>{problem}</Note>}
        </div>}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </section>
  );
}
