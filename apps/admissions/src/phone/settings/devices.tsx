import { Icon } from "@/components/icons";
import { Chip } from "@/components/ui";
import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow, PhoneMark } from "@/phone/setup/sheet-row";

/** My devices on a phone. */
export function PhoneDevices({ rows }: { rows: { id: number | string; name: string; small: string; here: boolean; signedIn: boolean; sheet: React.ReactNode }[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => (
        <PhoneSheetRow key={r.id} name={r.name} small={<span>{r.small}</span>} end={r.here ? <Chip tone="info">This one</Chip> : <Chip tone={r.signedIn ? "ok" : "off"}>{r.signedIn ? "Signed in" : "Signed out"}</Chip>}
          mark={<PhoneMark><Icon name="laptop" size={22} className="text-cx-blue" /></PhoneMark>}>{r.sheet}</PhoneSheetRow>
      ))}
    </PhoneGroup>
  );
}
