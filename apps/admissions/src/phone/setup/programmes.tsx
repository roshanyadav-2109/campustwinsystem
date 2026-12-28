import { Chip } from "@/components/ui";
import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow } from "@/phone/setup/sheet-row";

type Row = { id: number; name: string; code: string; intake: number | null; is_open: boolean };
/** Programmes on a phone. */
export function PhoneProgrammes({ rows, sheet }: { rows: Row[]; sheet: (id: number) => React.ReactNode }) {
  return (
    <PhoneGroup>
      {rows.map((r) => <PhoneSheetRow key={r.id} name={r.name} small={<><span>{r.code}</span>{r.intake != null && <span>{r.intake} seats</span>}</>} end={<Chip tone={r.is_open ? "ok" : "off"}>{r.is_open ? "Open" : "Closed"}</Chip>}>{sheet(r.id)}</PhoneSheetRow>)}
    </PhoneGroup>
  );
}
