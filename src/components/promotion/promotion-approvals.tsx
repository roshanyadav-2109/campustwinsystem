"use client";
// Schools (0252): the class teacher recommends, the principal approves; the office then promotes (and must match what was approved).
import { useState } from "react";
import { recommendPromotion, decidePromotion } from "@/app/dashboard/promotion/actions";
import { Decisions } from "@/components/lead/decisions";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { Face, Btn, FilterBar, Fld, Input, Note } from "@/ui/parts";
import { Choices, SidePanel } from "@/ui/kit";
import { StaffName } from "@/ui/student-name";

type Outcome = "promoted" | "retained" | "transferred" | "graduated";
export type RecRow = {
  studentId: number; name: string; photo: string | null; gender: string | null; roll: number | null;
  recId: number | null; outcome: Outcome | null; remark: string | null;
  status: "recommended" | "approved" | "returned" | null; note: string | null;
};
const OUTCOMES: { value: Outcome; label: string }[] = [
  { value: "promoted", label: "Promote" }, { value: "retained", label: "Keep in the same class" },
  { value: "transferred", label: "Leaving (TC)" }, { value: "graduated", label: "Passed out" },
];
const word = (o: Outcome) => OUTCOMES.find((x) => x.value === o)?.label ?? o;

/** The class teacher: everyone starts as promoted; those who are not are opened, or ticked together. */
export function RecommendForm({ fromYear, toYear, classLabel, rows, graduating }: { fromYear: number; toYear: number; classLabel: string; rows: RecRow[]; graduating: boolean }) {
  const [vals, setVals] = useState<Record<number, { outcome: Outcome; remark: string }>>(() => Object.fromEntries(rows.map((r) => [r.studentId, { outcome: r.outcome ?? (graduating ? "graduated" : "promoted"), remark: r.remark ?? "" }])));
  const [on, setOn] = useState<Set<string>>(new Set());
  const [open, setOpen] = usePanelOpen<string>(null);
  const { pending, run, problem, said, hush } = useAct();
  const todo = rows.filter((r) => r.status !== "approved"), now = rows.find((r) => String(r.studentId) === open);
  const put = (id: number, p: Partial<{ outcome: Outcome; remark: string }>) => setVals((s) => ({ ...s, [id]: { ...s[id], ...p } }));
  const send = <Btn kind="primary" disabled={pending || !todo.length} onClick={() => run(() => recommendPromotion({ fromYear, toYear, rows: todo.map((x) => ({ student_id: x.studentId, outcome: vals[x.studentId].outcome, remark: vals[x.studentId].remark })) }), undefined, "Sent to the principal.")}>{pending ? "Sending" : `Send ${todo.length} to the principal`}</Btn>;
  return (
    <section>
      <h2 className="ct-h2 mb-3">Class {classLabel}</h2>
      {problem && <div className="mb-3"><Note ok={false}>{problem}</Note></div>}
      <Records title={`Class ${classLabel}`} rows={rows} rowKey={(r) => String(r.studentId)} name={(r) => r.name} none="" page={70} open={open} onOpen={setOpen} tick={{ can: (r) => r.status !== "approved", on, set: setOn }}
        bar={on.size ? (
          <div role="group" aria-label="For the chosen ones" className="mb-4 flex min-h-[44px] flex-wrap items-center gap-2"><span className="mr-1 font-semibold">{on.size} chosen</span>
            {OUTCOMES.map((o) => <Btn key={o.value} size={28} onClick={() => { on.forEach((id) => put(Number(id), { outcome: o.value })); setOn(new Set()); }}>{o.label}</Btn>)}<Btn kind="quiet" size={28} onClick={() => setOn(new Set())}>Clear</Btn></div>
        ) : <FilterBar label="Recommendations" right={send}>{null}</FilterBar>}
        cols={[{ head: "Roll", cell: (r) => r.roll ?? "", align: "r", width: "7%" }, { head: "Student", cell: (r) => <span className="flex items-center gap-3"><Face name={r.name} photo={r.photo} gender={r.gender} size={28} />{r.name}</span>, lead: true }, { head: "Outcome", cell: (r) => word(vals[r.studentId].outcome), width: "23%" }, { head: "Remark", cell: (r) => vals[r.studentId].remark, width: "26%" },
          { head: "Principal", cell: (r) => (r.status === "approved" ? <State kind="ok" word="Approved" /> : r.status === "returned" ? <State kind="act" word="Returned" /> : <State kind="word" word={r.status ? "Waiting" : "Not sent"} />), align: "c", width: "13%" }]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now?.name ?? ""} foot={now && now.status !== "approved" && <Btn kind="primary" onClick={() => setOpen(null)}>Keep</Btn>}>
        {now && (now.status === "approved" ? <Facts facts={[["Roll", now.roll], ["Outcome", word(vals[now.studentId].outcome)], ["Remark", now.remark], ["Principal", "Approved"]]} /> : <div className="space-y-5">
          {now.note && <Facts facts={[["Principal's note", now.note]]} />}
          <Fld label="Outcome"><Choices label="Outcome" value={vals[now.studentId].outcome} onChange={([o]) => put(now.studentId, { outcome: o as Outcome })} options={OUTCOMES} /></Fld>
          <Fld label="Remark" htmlFor="rem-1"><Input id="rem-1" maxLength={300} value={vals[now.studentId].remark} onChange={(e) => put(now.studentId, { remark: e.target.value })} /></Fld>
        </div>)}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </section>
  );
}

export type ClassRecs = { classLabel: string; rows: { id: number; name: string; photo: string | null; gender: string | null; outcome: Outcome; remark: string | null; status: "recommended" | "approved" | "returned"; by: string | null; byId?: number | null }[] };

/** The principal: one row for each class sent, approved or returned as a whole. */
export function PrincipalApprovals({ groups }: { groups: ClassRecs[] }) {
  const rows = groups.map((g, i) => {
    const n = (o: Outcome) => g.rows.filter((r) => r.outcome === o).length, waiting = g.rows.filter((r) => r.status === "recommended");
    const rest = g.rows.filter((r) => r.outcome !== "promoted");
    return { id: i + 1, name: `Class ${g.classLabel}`, waiting: waiting.length > 0, ids: waiting.map((r) => r.id), by: g.rows[0]?.by ?? "", byId: g.rows[0]?.byId, n, total: g.rows.length, returned: g.rows.some((r) => r.status === "returned"),
      facts: [["Class teacher", g.rows[0]?.by && <StaffName key="t" id={g.rows[0].byId} name={g.rows[0].by} />], ["Students", g.rows.length], ["To approve", waiting.length], ["Promote", n("promoted")], ["Keep in the same class", n("retained") || null], ["Leaving (TC)", n("transferred") || null], ["Passed out", n("graduated") || null]] as [string, React.ReactNode][],
      body: rest.length ? <section><h3 className="mb-2 text-[16px] font-semibold">Not promoted</h3><ul className="space-y-2">{rest.map((r) => <li key={r.id} className="rounded-[8px] bg-panel px-4 py-3"><b className="flex items-center gap-3 font-semibold"><Face name={r.name} photo={r.photo} gender={r.gender} size={28} />{r.name}</b><p>{word(r.outcome)}{r.remark ? `: ${r.remark}` : ""}</p></li>)}</ul></section> : undefined };
  });
  return (
    <Decisions title="Recommendations to approve" named none="No class teacher has sent recommendations yet" yes={{ word: "Approve", done: "Approved" }} no={{ word: "Return", done: "Returned" }} noteLabel="Note for the class teacher" noteMax={300} rows={rows}
      cols={[{ head: "Class", cell: (r) => r.name, lead: true }, { head: "Class teacher", cell: (r) => r.by && <StaffName id={r.byId} name={r.by} />, width: "24%" }, { head: "Promote", cell: (r) => r.n("promoted") || "", align: "r", width: "10%" }, { head: "Keep back", cell: (r) => r.n("retained") || "", align: "r", width: "10%" }, { head: "Leaving", cell: (r) => r.n("transferred") || "", align: "r", width: "10%" },
        { head: "Passing out", cell: (r) => r.n("graduated") || "", align: "r", width: "11%" }, { head: "Status", cell: (r) => (r.waiting ? <State kind="word" word={`${r.ids.length} to approve`} /> : r.returned ? <State kind="word" word="Returned" /> : <State kind="ok" word="Approved" />), align: "c", width: "13%" }]}
      decide={(r, ok, note) => decidePromotion(r.ids, ok, ok ? undefined : note)}
      many={async (ids) => { const r = await decidePromotion(rows.filter((x) => ids.includes(x.id)).flatMap((x) => x.ids), true); return r.ok ? { done: ids.length, failed: [] } : { done: 0, failed: ids.map((id) => ({ id, error: r.error })) }; }} />
  );
}
