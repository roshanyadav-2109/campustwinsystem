import { Chip } from "@/components/ui";
import { PhoneGroup, PhoneRow } from "@/phone/list";

/** Application forms on a phone. */
export function PhoneForms({ rows }: { rows: { id: number; name: string; programmes: string; open: boolean }[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => <PhoneRow key={r.id} href={`/setup/forms/${r.id}`} name={r.name} small={<span>{r.programmes}</span>} end={<Chip tone={r.open ? "ok" : "off"}>{r.open ? "Open" : "Closed"}</Chip>} />)}
    </PhoneGroup>
  );
}
