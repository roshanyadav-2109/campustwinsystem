import { PhoneGroup, PhoneRow } from "@/phone/list";
import { Chip, Empty } from "@/components/ui";
import { QUOTA, ROUND_STATUS, type Round as MeritRound } from "@/lib/selection";
import { Round } from "./act-row";

/** Merit rounds on a phone. */
export function PhoneRounds({ rounds, prog }: { rounds: MeritRound[]; prog: (id: number) => string }) {
  return (
    <PhoneGroup>
      {rounds.length ? rounds.map((r) => (
        <PhoneRow key={r.id} href={`/selection/rounds/${r.id}`} name={prog(r.programme_id)} mark={<Round><b className="text-[16px] tabular-nums text-[#1f6fd6]">{r.no}</b></Round>}
          small={<span>{QUOTA[r.quota] ?? r.quota} quota</span>} end={<Chip tone={r.status === "published" ? "ok" : r.status === "draft" ? "warn" : "off"}>{ROUND_STATUS[r.status] ?? r.status}</Chip>} />
      )) : <li><Empty>No rounds yet</Empty></li>}
    </PhoneGroup>
  );
}
