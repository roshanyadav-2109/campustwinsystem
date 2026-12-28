import { Chip } from "@/components/ui";
import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow, PhoneMark } from "@/phone/setup/sheet-row";

/** My devices on a phone. */
export function PhoneDevices({ rows }: { rows: { id: number | string; name: string; small: string; here: boolean; signedIn: boolean; sheet: React.ReactNode }[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => (
        <PhoneSheetRow key={r.id} name={r.name} small={<span>{r.small}</span>} end={r.here ? <Chip tone="info">This one</Chip> : <Chip tone={r.signedIn ? "ok" : "off"}>{r.signedIn ? "Signed in" : "Signed out"}</Chip>}
          mark={<PhoneMark><svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="#2784ee" strokeWidth="1.6"><path d="M4 4.5h14v9.5H4zM2 17.5h18" /></svg></PhoneMark>}>{r.sheet}</PhoneSheetRow>
      ))}
    </PhoneGroup>
  );
}
