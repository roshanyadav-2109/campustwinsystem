import { PhoneGroup, PhoneRow } from "@/phone/list";
import { Chip, Empty } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { ActRow, Bar, Round } from "./act-row";

type N = React.ReactNode;
type Result = { attempt_id: number; full_name: string; max_score: number | null };
type SlotRow = { id: number; title: string; starts_at: string; capacity: number; online_test_id: number | null };

/** One online test on a phone: what waits for marks, the results, then the slots that run it. */
export function PhoneTest<R extends Result>(p: { testId: number; marking: N; results: R[]; score: (r: R) => number; state: (r: R) => N; actions: (r: R) => N; slots: SlotRow[]; link: (s: SlotRow) => N; assign: N; noSlots: N }) {
  return (
    <div className="space-y-4">
      {p.marking}
      <PhoneGroup title="Results" count={p.results.length}>
        {p.results.length ? p.results.map((r) => (
          <ActRow key={r.attempt_id} name={r.full_name} small={p.state(r)} below={r.max_score ? <Bar value={p.score(r)} of={Number(r.max_score)} /> : undefined} under={p.actions(r)} />
        )) : <li><Empty>Nobody has taken this test yet</Empty></li>}
      </PhoneGroup>
      <PhoneGroup title="Slots">
        {p.slots.length ? p.slots.map((s) => (
          <ActRow key={s.id} name={s.title} mark={<Round><b className="text-[15px] tabular-nums text-[#2b4fd8]">{s.capacity}</b></Round>} small={<span>{fmtDate(s.starts_at)}</span>}
            end={s.online_test_id === p.testId ? <Chip tone="ok">Runs it</Chip> : undefined} under={p.link(s)} />
        )) : <li>{p.noSlots}</li>}
        {p.slots.length > 0 && p.assign && <li className="px-4 py-3">{p.assign}</li>}
      </PhoneGroup>
    </div>
  );
}
