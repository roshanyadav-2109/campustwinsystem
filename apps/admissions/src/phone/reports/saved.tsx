import { PhoneGroup, PhoneRow } from "@/phone/list";
import { Chip } from "@/components/ui";
import { Round } from "@/phone/selection/act-row";

type Saved = { id: number; name: string; shared: boolean; mine: boolean };
/** Saved reports on a phone. */
export function PhoneSaved({ list, schedule }: { list: (Saved & { schedule: string })[]; schedule: Record<string, string> }) {
  return (
    <PhoneGroup title="Saved reports" count={list.length}>
      {list.map((x) => (
        <PhoneRow key={x.id} href={`/reports/custom/${x.id}`} name={x.name} mark={<Round><svg width="20" height="20" viewBox="0 0 20 20" fill="#2784ee"><path d="M3 10h3.5v7H3zM8.25 3h3.5v14h-3.5zM13.500 7H17v10h-3.500z" /></svg></Round>}
          small={<span>{schedule[x.schedule] ?? "Not emailed"}</span>} end={!x.mine ? <Chip tone="violet">Shared</Chip> : x.shared ? <Chip tone="ok">Office</Chip> : <Chip tone="off">Only you</Chip>} />
      ))}
    </PhoneGroup>
  );
}
