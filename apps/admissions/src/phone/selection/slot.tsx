import { PhoneGroup } from "@/phone/list";
import { Chip, Empty, Facts, Meter, Section } from "@/components/ui";
import type { RosterRow } from "@/lib/selection";
import { ActRow } from "./act-row";

/** One slot on a phone: how full it is, the people with their buttons, then the details. */
export function PhoneSlot({ rows, capacity, kind, facts, controls }: { rows: RosterRow[]; capacity: number; kind: string; facts: [React.ReactNode, React.ReactNode][]; controls: (r: RosterRow) => React.ReactNode }) {
  return (
    <div className="space-y-4">
      <section className="edge rounded-xl bg-white p-4">
        <div className="mb-2 flex items-center justify-between gap-3 text-[13px]"><Chip tone="info">{kind}</Chip><span className="text-cx-muted">Booked</span></div>
        <Meter value={rows.length} of={capacity} label={`${rows.length} of ${capacity} places booked`} />
      </section>
      <PhoneGroup title="People" count={rows.length}>
        {rows.length ? rows.map((r) => (
          <ActRow key={r.booking_id} name={r.full_name} small={<span>{r.my_total != null ? `My mark ${r.my_total}%` : r.app_no}</span>}
            end={r.panel_avg != null ? <><b className="text-[15px] tabular-nums">{r.panel_avg}%</b><span className="text-cx-muted">Panel</span></> : undefined}
            under={controls(r)} />
        )) : <li><Empty>Nobody has booked this slot yet</Empty></li>}
      </PhoneGroup>
      <Section title="Details"><Facts rows={facts} /></Section>
    </div>
  );
}
