"use client";
// Internal marks the head of department signs off, one course of one section at a time.
import { signCia } from "@/app/dashboard/exam-cell/actions";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { Btn, Note } from "@/ui/parts";

type Row = { section_id: number; section_label: string; subject_id: number; subject_name: string; signed: boolean };

export function CiaSignoff({ semesterId, rows }: { semesterId: number; rows: Row[] }) {
  const { pending, run, problem, said, hush } = useAct();
  if (!rows.length) return null;
  const list = [...rows].sort((a, b) => Number(a.signed) - Number(b.signed));
  const waiting = rows.some((r) => !r.signed);
  return (
    <div className="mb-9" id="sign-off">
      {problem && <div className="mb-3"><Note ok={false}>{problem}</Note></div>}
      <Records<Row> title="Internal marks to sign off" named rows={list} page={8} none="Nothing to sign off." rowKey={(r) => `${r.section_id}-${r.subject_id}`} name={(r) => `${r.section_label}, ${r.subject_name}`}
        filters={waiting && rows.some((r) => r.signed) ? [{ key: "s", label: "Show", all: "All", start: "no", options: [{ value: "no", label: "Not signed off" }, { value: "yes", label: "Signed off" }], test: (r, v) => r.signed === (v === "yes") }] : []}
        cols={[{ head: "Section", cell: (r) => r.section_label, width: "30%" }, { head: "Course", lead: true, cell: (r) => r.subject_name }]}
        act={{ head: "Sign off", width: "170px", cell: (r) => (r.signed ? <State kind="ok" word="Signed off" full />
          : <Btn size={28} disabled={pending} aria-label={`Sign off ${r.section_label}, ${r.subject_name}`} onClick={() => run(() => signCia(semesterId, r.section_id, r.subject_id), undefined, "Signed off.")}>Sign off</Btn>) }} />
      <Notice said={said} onClose={hush} />
    </div>
  );
}
