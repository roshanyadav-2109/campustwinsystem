"use client";
// Substitutions: every lesson of a teacher who is away, the ones without a substitute first. A row opens the free teachers of that
// period, best suggestion first. The main step gives every open lesson its best suggestion.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { candidates, assign, unassign, assignAllSuggested, type Candidate } from "@/app/dashboard/substitutions/actions";
import { Facts, usePanelOpen } from "@/components/student/record-list";
import { Notice, Records, State, useAct } from "@/components/student/records";
import { Btn, FilterDate, Note, PageHead } from "@/ui/parts";
import { Insight, InsightRow, Radio, SidePanel } from "@/ui/kit";
import { StaffName } from "@/ui/student-name";

export type Need = { slot_id: number; period_no: number; period_label: string | null; start_time: string | null; end_time: string | null; section_label: string; subject: string | null;
  absent_staff_id: number; absent_name: string; substitute_id: number | null; substitute_name: string | null; substitution_id: number | null };

const period = (n: Need) => n.period_label ?? `Period ${n.period_no}`;
const time = (n: Need) => (n.start_time ? `${n.start_time.slice(0, 5)}${n.end_time ? ` to ${n.end_time.slice(0, 5)}` : ""}` : "");

function Choose({ n, date, onDone }: { n: Need; date: string; onDone: (words: string) => void }) {
  const [list, setList] = useState<Candidate[] | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const { pending, run, make, problem } = useAct();
  const find = () => make(async () => { const r = await candidates(date, n.slot_id); if (!r.ok) return r.error; setList(r.list); setPick(r.list[0]?.staff_id ?? null); });
  if (n.substitute_id) return (
    <div className="space-y-4">
      {problem && <Note ok={false}>{problem}</Note>}
      <Btn disabled={pending} onClick={() => run(() => unassign(n.substitution_id!), () => onDone(`${n.substitute_name} is no longer the substitute.`))}>{pending ? "Removing" : "Take off and choose again"}</Btn>
    </div>
  );
  return (
    <div className="space-y-4">
      {problem && <Note ok={false}>{problem}</Note>}
      {list === null ? <Btn kind="primary" disabled={pending} onClick={find}>{pending ? "Looking" : "Find a free teacher"}</Btn>
        : list.length === 0 ? <Note ok={false}>No teacher is free in this period.</Note> : (
          <>
            <div role="radiogroup" aria-label="Free teachers" className="space-y-1">
              {list.map((c) => <Radio key={c.staff_id} name={`sub-${n.slot_id}`} label={c.full_name} checked={pick === c.staff_id} onChange={() => setPick(c.staff_id)}
                help={[c.teaches_subject && "Teaches the subject", c.teaches_section && "Teaches this class", `${c.lessons_today} ${c.lessons_today === 1 ? "lesson" : "lessons"} today`].filter(Boolean).join(", ")} />)}
            </div>
            <Btn kind="primary" disabled={pending || pick === null} onClick={() => run(() => assign(date, n.slot_id, pick!), () => onDone("Assigned. The teacher is told."))}>{pending ? "Saving" : "Assign"}</Btn>
          </>
        )}
    </div>
  );
}

export function SubstitutionBoard({ date, needs }: { date: string; needs: Need[] }) {
  const router = useRouter();
  const [open, setOpen] = usePanelOpen<string>(null);
  const { pending, run, problem, said, setSaid, hush } = useAct();
  const left = needs.filter((n) => !n.substitute_id).length;
  const rows = [...needs].sort((a, b) => Number(!!a.substitute_id) - Number(!!b.substitute_id) || a.period_no - b.period_no);
  const now = needs.find((n) => String(n.slot_id) === open) ?? null;
  const all = () => run(async () => {
    const r = await assignAllSuggested(date);
    return r.ok ? { ok: true, message: `${r.assigned} ${r.assigned === 1 ? "lesson" : "lessons"} assigned, and each teacher is told.${r.left ? ` ${r.left} still open: press again, or no teacher is free for them.` : ""}` } : { ok: false, error: r.error };
  });
  return (
    <>
      <PageHead title="Substitutions">{left > 1 && <Btn kind="primary" disabled={pending} onClick={all}>{pending ? "Assigning" : `Assign the best suggestion to all ${left}`}</Btn>}</PageHead>
      {problem && <div className="mb-4"><Note ok={false}>{problem}</Note></div>}
      {needs.length > 0 && (
        <InsightRow>
          <Insight title="Still open" figure={left} bad={left > 0} word={left === 1 ? "lesson" : "lessons"} />
          <Insight title="Covered" figure={needs.length - left} word={`/${needs.length}`} />
          <Insight title="Teachers away" figure={new Set(needs.map((n) => n.absent_staff_id)).size} />
        </InsightRow>
      )}
      <div role="group" aria-label="Day" className="ct-filterbar"><FilterDate label="Day" value={date} onChange={(v) => router.push(`?date=${v}`)} /></div>
      <Records<Need> title="Lessons" rows={rows} page={30} none="No substitutes are needed on this day." rowKey={(n) => String(n.slot_id)} name={(n) => `${n.section_label}, ${period(n)}`} open={open} onOpen={setOpen}
        cols={[
          { head: "Period", width: "13%", cell: period }, { head: "Time", width: "15%", cell: time }, { head: "Class", lead: true, width: "15%", cell: (n) => n.section_label }, { head: "Subject", cell: (n) => n.subject ?? "" },
          { head: "Teacher away", width: "19%", cell: (n) => <StaffName id={n.absent_staff_id} name={n.absent_name} /> }, { head: "Substitute", width: "19%", cell: (n) => (n.substitute_id ? <StaffName id={n.substitute_id} name={n.substitute_name ?? ""} /> : <State kind="act" word="Nobody yet" />) },
        ]} />
      <SidePanel open={!!now} onClose={() => setOpen(null)} title={now ? `${now.section_label}, ${period(now)}` : ""}>
        {now && <div key={`${now.slot_id}-${now.substitute_id}`} className="space-y-6">
          <Facts facts={[["Time", time(now)], ["Subject", now.subject], ["Teacher away", <StaffName key="a" id={now.absent_staff_id} name={now.absent_name} />], ["Substitute", now.substitute_id && <StaffName key="s" id={now.substitute_id} name={now.substitute_name ?? ""} />]]} />
          <Choose n={now} date={date} onDone={(text) => setSaid({ ok: true, text })} />
        </div>}
      </SidePanel>
      <Notice said={said} onClose={hush} />
    </>
  );
}
