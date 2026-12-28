import { Chip } from "@/components/ui";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Row = { id: number; name: string; status: string; seats: number | null; awarded: number; waiting: number };
/** Scholarships on a phone. */
export function PhoneScholarships({ rows }: { rows: Row[] }) {
  return (
    <PhoneGroup>
      {rows.map((s) => <PhoneRow key={s.id} href={`/scholarships/${s.id}`} name={s.name}
        small={<span>{s.seats ? `${s.awarded} of ${s.seats} awarded` : `${s.awarded} awarded`}{s.waiting > 0 ? `, ${s.waiting} waiting` : ""}</span>}
        end={<Chip tone={s.status === "open" ? "ok" : s.status === "draft" ? "warn" : "off"}>{s.status === "open" ? "Open" : s.status === "draft" ? "Being made" : "Closed"}</Chip>} />)}
    </PhoneGroup>
  );
}
