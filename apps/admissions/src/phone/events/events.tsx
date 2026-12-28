import { fmtWhen } from "@/lib/format";
import { Chip } from "@/components/ui";
import { ActionMark } from "@/components/dash/marks";
import { PhoneGroup, PhoneRow } from "@/phone/list";

type Row = { id: number; title: string; starts_at: string; capacity: number | null; is_open: boolean; registered: number };
/** Events on a phone: name, when, and how full. */
export function PhoneEvents({ rows }: { rows: Row[] }) {
  return (
    <PhoneGroup>
      {rows.map((e) => <PhoneRow key={e.id} href={`/events/${e.id}`} name={e.title} mark={<ActionMark kind="visit" size={42} />} small={<span>{fmtWhen(e.starts_at)}</span>}
        end={<><span className="text-[14px] font-semibold tabular-nums">{e.registered}{e.capacity ? <span className="font-normal text-cx-muted">/{e.capacity}</span> : null}</span>{!e.is_open ? <Chip tone="off">Closed</Chip> : <span className="text-cx-muted">registered</span>}</>} />)}
    </PhoneGroup>
  );
}
