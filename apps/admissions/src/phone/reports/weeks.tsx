import { PhoneGroup, PhoneRow } from "@/phone/list";
import { fmtDate } from "@/lib/format";
import { pct } from "@/app/(app)/reports/parts";
import { Round } from "@/phone/selection/act-row";

type C = { week: string; leads: number; applied_30: number; admitted_90: number };
/** Week by week on a phone, newest first. */
export function PhoneWeeks({ rows }: { rows: C[] }) {
  return (
    <PhoneGroup title="By week">
      {rows.map((r) => (
        <PhoneRow key={r.week} name={fmtDate(r.week)} mark={<Round><b className="text-[15px] tabular-nums text-[#1f6fd6]">{r.leads}</b></Round>}
          small={<span>{r.applied_30} applied in 30 days{r.leads ? `, ${pct(r.applied_30, r.leads)}` : ""}</span>} end={<><b className="text-[15px] tabular-nums text-[#0f7f50]">{r.admitted_90}</b><span className="text-cx-muted">admitted</span></>} />
      ))}
    </PhoneGroup>
  );
}
