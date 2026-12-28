import { Icon } from "@/components/icons";
import { Chip } from "@/components/ui";
import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow, PhoneMark } from "@/phone/setup/sheet-row";

/** The document checklist on a phone. */
export function PhoneDocuments({ rows }: { rows: { id: number; label: string; small: string; required: boolean; sheet: React.ReactNode }[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => (
        <PhoneSheetRow key={r.id} name={r.label} small={<span>{r.small}</span>} end={<Chip tone={r.required ? "info" : "off"}>{r.required ? "Needed" : "Optional"}</Chip>}
          mark={<PhoneMark><Icon name="file" size={22} className="text-cx-blue" /></PhoneMark>}>{r.sheet}</PhoneSheetRow>
      ))}
    </PhoneGroup>
  );
}
