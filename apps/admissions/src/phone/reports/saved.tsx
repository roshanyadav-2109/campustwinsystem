import { Icon } from "@/components/icons";
import { PhoneGroup, PhoneRow } from "@/phone/list";
import { Chip } from "@/components/ui";
import { Round } from "@/phone/selection/act-row";

type Saved = { id: number; name: string; shared: boolean; mine: boolean };
/** Saved reports on a phone. */
export function PhoneSaved({ list, schedule }: { list: (Saved & { schedule: string })[]; schedule: Record<string, string> }) {
  return (
    <PhoneGroup title="Saved reports" count={list.length}>
      {list.map((x) => (
        <PhoneRow key={x.id} href={`/reports/custom/${x.id}`} name={x.name} mark={<Round><Icon name="chart-fill" size={20} className="text-cx-blue" /></Round>}
          small={<span>{schedule[x.schedule] ?? "Not emailed"}</span>} end={!x.mine ? <Chip tone="violet">Shared</Chip> : x.shared ? <Chip tone="ok">Office</Chip> : <Chip tone="off">Only you</Chip>} />
      ))}
    </PhoneGroup>
  );
}
