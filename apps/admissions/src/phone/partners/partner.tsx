import { StageChip } from "@/components/dash/marks";
import { PhoneGroup, PhoneRow, PhoneStrip } from "@/phone/list";

type Line = { key: string; name: string; small: string; stage: string; stageName: string; commission: string };
/** One partner on a phone: their numbers, their students, then their details. */
export function PhonePartner({ students, applied, admitted, earned, rows, about }: { students: number; applied: number; admitted: number; earned: string; rows: Line[]; about: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <PhoneStrip items={[{ label: "Students", value: students, colour: "#3b63ea", href: "#statement" }, { label: "Applied", value: applied, colour: "#6d3be8", href: "#statement" }, { label: "Admitted", value: admitted, colour: "#16a765", href: "#statement" }]} />
      <div className="edge flex items-baseline justify-between rounded-xl bg-white px-4 py-3.5"><span className="text-[13.5px] text-cx-text-2">Earned, paid through Finance</span><b className="text-[20px] font-semibold tabular-nums">{earned}</b></div>
      <div id="statement">
        {rows.length > 0 ? (
          <PhoneGroup title="Students" count={rows.length}>
            {rows.map((r) => <PhoneRow key={r.key} name={r.name} small={<span>{r.small}</span>} end={<><StageChip stage={r.stage}>{r.stageName}</StageChip>{r.commission && <b className="font-semibold tabular-nums">{r.commission}</b>}</>} />)}
          </PhoneGroup>
        ) : <p className="edge rounded-xl bg-white px-4 py-8 text-center text-[13.5px] text-cx-text-2">No students from this partner yet</p>}
      </div>
      {about}
    </div>
  );
}
