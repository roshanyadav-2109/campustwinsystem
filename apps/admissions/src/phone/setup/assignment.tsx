import { PhoneGroup, PhoneRow } from "@/phone/list";

/** Assignment rules on a phone. */
export function PhoneAssignment({ rows }: { rows: { id: number; name: string; fits: string; who: string; remove: React.ReactNode }[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => <PhoneRow key={r.id} name={r.name} small={<span>{r.fits}</span>} below={<span className="block text-[12.5px] text-cx-muted">{r.who}</span>} end={r.remove} />)}
    </PhoneGroup>
  );
}
