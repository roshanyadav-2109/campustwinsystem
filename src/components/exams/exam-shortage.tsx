"use client";
// Students short of attendance in one exam: may they sit it (hall ticket and seat)? The rule is one choice for the whole exam; under
// "only those allowed" each student opens at the side, where the exam department allows them with a reason.
import { StudentName } from "@/ui/student-name";
import { useEffect, useState } from "react";
import { shortList, setShortageRule, allowShort, revokeShort, type ShortRow } from "@/app/dashboard/exam-timetable/shortage-actions";
import { onControl } from "@/components/teacher/go-row";
import tb from "@/components/teacher/teacher.module.css";
import { Btn, Chip, Clear, Fld, Input } from "@/ui/parts";
import { Choices, FactsTable, OpenButton, SidePanel } from "@/ui/kit";
import { TableHead, useAct } from "./desk-parts";
import { num } from "./fmt";

type Rule = "withhold" | "allow" | "approve";
const word = (x: ShortRow, rule: Rule) => (rule === "allow" ? <Chip>Sits</Chip> : rule === "withhold" ? <Chip tone="bad">{x.whole === false && x.barred ? "Some papers barred" : "Held back"}</Chip>
  : x.allowed ? <Chip tone="ok">Allowed</Chip> : <Chip tone="bad">To decide</Chip>);

export function ExamShortage({ sessionId, rule }: { sessionId: number; rule: Rule }) {
  const [pick, setPick] = useState<Rule>(rule);
  const [rows, setRows] = useState<ShortRow[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const { pending, run, note, setMsg } = useAct();
  useEffect(() => {
    let live = true;
    shortList(sessionId).then((x) => { if (live) setRows(x.ok ? x.rows : []); });
    return () => { live = false; };
  }, [sessionId, tick]);
  const again = () => setTick((t) => t + 1);
  const cur = rows?.find((r) => r.student_id === openId);
  const show = (id: number | null) => { setMsg(null); setOpenId(id); };
  return (
    <section aria-label="Attendance shortage">
      <div className="mb-2 font-semibold" id="short-rule">Students short of attendance</div>
      <div className="flex flex-wrap items-center gap-3">
        <Choices label="Students short of attendance" value={pick} onChange={([v]) => { setMsg(null); setPick(v as Rule); }}
          options={[{ value: "withhold", label: "No hall ticket, no seat" }, { value: "approve", label: "Only those we allow" }, { value: "allow", label: "Everyone sits" }]} />
        {pick !== rule && <Btn kind="primary" disabled={pending} onClick={() => run(() => setShortageRule(sessionId, pick), again)}>{pending ? "Saving…" : "Save"}</Btn>}
      </div>
      {openId === null && note && <div className="mt-3">{note}</div>}
      <TableHead title={rows?.length ? `${num(rows.length)} ${rows.length === 1 ? "student" : "students"} short` : "Students"} />
      {rows === null ? <p>Loading…</p> : !rows.length ? <Clear title="Nobody is short of attendance" /> : (
        <table className={`kc-stick w-full text-left ${tb.table}`}>
          <thead><tr><th>Student</th><th className="max-lg:hidden">Admission no</th><th className="max-lg:hidden">Class</th><th>Short in</th><th>Status</th><th className="kc-go"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{rows.map((x) => (
            <tr key={x.student_id} data-row="" onClick={(e) => { if (!onControl(e) && !window.getSelection()?.toString()) show(x.student_id); }}>
              <th scope="row"><StudentName id={x.student_id} name={x.student_name} /></th><td className="whitespace-nowrap max-lg:hidden">{x.admission_no}</td><td className="whitespace-nowrap max-lg:hidden">{x.class_label}</td>
              <td>{x.short_in}</td><td className="whitespace-nowrap">{word(x, rule)}</td>
              <td className="kc-go"><OpenButton label={`Details, ${x.student_name}`} open={openId === x.student_id} onClick={() => show(x.student_id)} /></td>
            </tr>))}</tbody>
        </table>
      )}
      <SidePanel open={!!cur} onClose={() => show(null)} title={cur?.student_name ?? "Student"}>
        {cur && <div className="flex flex-col gap-6">
          <FactsTable facts={[["Admission no", cur.admission_no], ["Class", cur.class_label], ["Short in", cur.short_in], ["Status", word(cur, rule)], ["Barred from", rule === "withhold" && cur.whole === false ? cur.barred : null], ["Reason", rule === "approve" && cur.allowed ? cur.reason : null]]} />
          {rule === "withhold" && cur.whole === false && cur.barred && <p>Those papers show as Debarred on the hall ticket. Seats for the other papers stay.</p>}
          {rule === "approve" && (cur.allowed
            ? <Btn className="self-start" disabled={pending} onClick={() => run(() => revokeShort(sessionId, cur.student_id), again)}>Take the permission back</Btn>
            : <Allow key={cur.student_id} name={cur.student_name} pending={pending} onAllow={(why) => run(() => allowShort(sessionId, cur.student_id, why), again)} />)}
          {note}
          {rule === "approve" && <p>Plan the seating again after a change.</p>}
        </div>}
      </SidePanel>
    </section>
  );
}

function Allow({ name, pending, onAllow }: { name: string; pending: boolean; onAllow: (why: string) => void }) {
  const [why, setWhy] = useState("");
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); onAllow(why); }}>
      <Fld label="Reason to allow" htmlFor="sh-why"><Input id="sh-why" required aria-label={`Reason to allow ${name}`} value={why} onChange={(e) => setWhy(e.target.value)} /></Fld>
      <Btn type="submit" kind="primary" className="self-start" disabled={pending || why.trim().length < 3}>{pending ? "Saving…" : "Allow"}</Btn>
    </form>
  );
}
