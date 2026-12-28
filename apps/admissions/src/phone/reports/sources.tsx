import { PhoneGroup, PhoneRow } from "@/phone/list";
import type { FunnelRow } from "@/lib/reports";
import { rupees } from "@/app/(app)/reports/parts";
import { Round } from "@/phone/selection/act-row";

/** The funnel by source (or whatever it is grouped by) on a phone. */
export function PhoneSources({ rows, mark }: { rows: FunnelRow[]; mark: (r: FunnelRow) => React.ReactNode }) {
  return (
    <PhoneGroup>
      {rows.map((r) => (
        <PhoneRow key={r.key} name={r.label} mark={<Round>{mark(r)}</Round>} small={<span>{r.leads} enquiries, {r.applied} applied</span>}
          end={<><b className="text-[15px] tabular-nums text-[#0f7f50]">{r.admitted}</b><span className="text-cx-muted">{r.cost != null && r.admitted ? `${rupees(r.cost / r.admitted)} each` : "admitted"}</span></>} />
      ))}
    </PhoneGroup>
  );
}
