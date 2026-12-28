import { Face } from "@/components/dash/marks";
import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow } from "@/phone/setup/sheet-row";

/** The admissions team on a phone. */
export function PhoneTeam({ rows, right }: { right: React.ReactNode; rows: { key: string; name: string; email: string; role: string; sheet: React.ReactNode }[] }) {
  return (
    <PhoneGroup title="Team" right={<span className="flex gap-2">{right}</span>}>
      {rows.map((r) => <PhoneSheetRow key={r.key} name={r.name} mark={<Face name={r.name} size={42} />} small={<span>{r.role}</span>} below={<span className="block truncate text-[12.5px] text-cx-muted">{r.email}</span>}>{r.sheet}</PhoneSheetRow>)}
    </PhoneGroup>
  );
}
