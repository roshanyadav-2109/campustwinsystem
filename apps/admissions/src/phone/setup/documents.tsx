import { Chip } from "@/components/ui";
import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow, PhoneMark } from "@/phone/setup/sheet-row";

/** The document checklist on a phone. */
export function PhoneDocuments({ rows }: { rows: { id: number; label: string; small: string; required: boolean; sheet: React.ReactNode }[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => (
        <PhoneSheetRow key={r.id} name={r.label} small={<span>{r.small}</span>} end={<Chip tone={r.required ? "info" : "off"}>{r.required ? "Needed" : "Optional"}</Chip>}
          mark={<PhoneMark><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#2784ee" strokeWidth="1.6"><path d="M5 2.75h6.5L15 6.25v11H5z" /><path d="M11.5 2.75v3.5H15M7.5 10h5M7.5 13h4" /></svg></PhoneMark>}>{r.sheet}</PhoneSheetRow>
      ))}
    </PhoneGroup>
  );
}
