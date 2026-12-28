import { Status } from "@/components/ui";
import { PhoneGroup, PhoneRow } from "@/phone/list";

/** Automatic follow-ups on a phone. */
export function PhoneJourneys({ rows }: { rows: { id: number; name: string; starts: string; running: number; on: boolean }[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => <PhoneRow key={r.id} href={`/setup/journeys/${r.id}`} name={r.name} small={<span>{r.starts}</span>} below={<span className="block text-[12.5px] text-cx-muted">{r.running} in it now</span>} end={<Status tone={r.on ? "ok" : "off"}>{r.on ? "On" : "Paused"}</Status>} />)}
    </PhoneGroup>
  );
}
