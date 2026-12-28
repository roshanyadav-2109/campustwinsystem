import { Chip } from "@/components/ui";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Row = { id: number; name: string; firm: string | null; email: string; status: string; students: number; admitted: number };
/** Partners on a phone: how many of their students were admitted. */
export function PhonePartners({ rows }: { rows: Row[] }) {
  return (
    <PhoneGroup>
      {rows.map((p) => <PhoneRow key={p.id} href={`/partners/${p.id}`} name={p.firm ?? p.name} small={<span>{p.firm ? p.name : p.email}</span>}
        end={p.status !== "active" ? <Chip tone="off">Paused</Chip> : <><span className="text-[14px] font-semibold tabular-nums">{p.admitted}<span className="font-normal text-cx-muted">/{p.students}</span></span><span className="text-cx-muted">admitted</span></>} />)}
    </PhoneGroup>
  );
}
