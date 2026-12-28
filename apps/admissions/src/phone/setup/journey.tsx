import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow, PhoneMark } from "@/phone/setup/sheet-row";

/** One follow-up's steps on a phone. */
export function PhoneSteps({ title, rows }: { title: string; rows: { id: number; pos: number; text: string; reached?: number; sheet: React.ReactNode }[] }) {
  return (
    <PhoneGroup title={title}>
      {rows.map((r) => <PhoneSheetRow key={r.id} name={r.text} title={`Step ${r.pos}`} mark={<PhoneMark tint="bg-[#e4eafe]"><b className="text-[14px] font-semibold text-[#2b4fd8]">{r.pos}</b></PhoneMark>} small={r.reached !== undefined && <span>Reached {r.reached}</span>}>{r.sheet}</PhoneSheetRow>)}
    </PhoneGroup>
  );
}
