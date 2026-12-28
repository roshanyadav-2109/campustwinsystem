import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow, PhoneMark } from "@/phone/setup/sheet-row";

/** Hot, warm, cold rules on a phone: the points lead each row. */
export function PhoneScoring({ rows }: { rows: { id: number; name: string; test: string; points: number; on: boolean; sheet: React.ReactNode }[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => (
        <PhoneSheetRow key={r.id} name={r.name} small={<span>{r.test}</span>} end={!r.on && <span className="text-cx-muted">Not used</span>}
          mark={<PhoneMark tint={r.points > 0 ? "bg-[#e1f8ec]" : r.points < 0 ? "bg-[#ffe9ed]" : "bg-[#eff1f5]"}><b className={`text-[14px] font-semibold tabular-nums ${r.points > 0 ? "text-[#0f7f50]" : r.points < 0 ? "text-[#c1223f]" : "text-[#565c6b]"}`}>{r.points > 0 ? `+${r.points}` : r.points}</b></PhoneMark>}>{r.sheet}</PhoneSheetRow>
      ))}
    </PhoneGroup>
  );
}
