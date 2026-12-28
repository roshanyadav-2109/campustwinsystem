import { Face } from "@/components/dash/marks";
import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow } from "@/phone/setup/sheet-row";

export type PhoneEvent = { id: number; who: string; what: string; label: string | null; day: string; time: string; sheet: React.ReactNode };
/** A record of who did what, on a phone (audit trail and access log). */
export function PhoneLog({ rows }: { rows: PhoneEvent[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => <PhoneSheetRow key={r.id} name={r.who} mark={<Face name={r.who} size={42} />} small={<span>{r.what}</span>} below={r.label && <span className="block truncate text-[12.5px] text-cx-muted">{r.label}</span>} end={<><span>{r.day}</span><span className="text-cx-muted">{r.time}</span></>}>{r.sheet}</PhoneSheetRow>)}
    </PhoneGroup>
  );
}
