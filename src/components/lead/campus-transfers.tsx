"use client";
// At a campus of a university: students asking to move here (agree when there is a seat), and this campus's fee for leaving.
import { useState } from "react";
import { answerTransfer, setTransferFee } from "@/app/dashboard/students/[id]/photo-actions";
import { Decisions, type Request } from "@/components/lead/decisions";
import { PanelButton, useClosePanel } from "@/components/student/record-list";
import { State, day, useAct } from "@/components/student/records";
import { Btn, Fld, Input, Note } from "@/ui/parts";

type Move = { id: number; student_name: string; from_campus: string; programme: string | null; reason: string | null; receiving_ok: boolean | null; created_at: string };
type Row = Request & { from: string; programme: string; at: string; answer: boolean | null };

export function CampusTransfers({ rows, fee }: { rows: Move[]; fee: number | null }) {
  const list = rows.map((r): Row => ({ id: r.id, name: r.student_name, waiting: true /* an answer can still be changed */, from: r.from_campus, programme: r.programme ?? "", at: r.created_at, answer: r.receiving_ok,
    facts: [["From", r.from_campus], ["Programme", r.programme], ["Asked on", day(r.created_at)], ["Reason", r.reason], ["Answer", r.receiving_ok == null ? null : r.receiving_ok ? "Agreed" : "Declined"]] }));
  return (
    <>
      <div className="mb-4 flex justify-end"><PanelButton kind="secondary" label="Fee for leaving"><FeeForm fee={fee} /></PanelButton></div>
      <Decisions<Row> title="Campus transfers" rows={list} none="No students are asking to move to this campus"
        cols={[{ head: "Student", lead: true, width: "28%", cell: (r) => r.name }, { head: "From", width: "24%", cell: (r) => r.from }, { head: "Programme", cell: (r) => r.programme }, { head: "Asked on", width: "14%", cell: (r) => day(r.at) },
          { head: "Answer", align: "c", width: "14%", cell: (r) => (r.answer == null ? <State kind="act" word="Waiting" /> : r.answer ? <State kind="ok" word="Agreed" /> : <State kind="no" word="Declined" />) }]}
        yes={{ word: "Agree", done: "Agreed" }} no={{ word: "Decline", done: "Declined" }} noteLabel="Note (seats, intake)" decide={(r, ok, note) => answerTransfer(r.id, ok, note)} />
    </>
  );
}

function FeeForm({ fee }: { fee: number | null }) {
  const [v, setV] = useState(fee == null ? "" : String(Number(fee)));
  const close = useClosePanel();
  const { pending, run, problem } = useAct();
  return (
    <div className="space-y-5">
      <Fld label="Fee when a student leaves this campus on transfer, in rupees" htmlFor="ct-fee"><Input id="ct-fee" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></Fld>
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn kind="primary" disabled={pending} onClick={() => run(() => setTransferFee(v), close)}>{pending ? "Saving" : "Save"}</Btn>
    </div>
  );
}
