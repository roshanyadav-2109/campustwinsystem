import { PhoneGroup, PhoneRow } from "@/phone/list";
import { Chip, Empty } from "@/components/ui";
import { SLOT_KIND, type Slot } from "@/lib/selection";
import { fmtDate } from "@/lib/format";
import { Bar, Round } from "./act-row";

const HUE: Record<string, [string, string, string]> = { test: ["#e9eefe", "#2b4fd8", "T"], interview: ["#f0e8fe", "#6430d8", "I"], gd: ["#fff0df", "#a8560a", "G"] };
const time = (ts: string) => new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/** Tests and interviews on a phone. */
export function PhoneSlots({ upcoming, past, booked }: { upcoming: Slot[]; past: Slot[]; booked: Map<number, number> }) {
  const rows = (list: Slot[]) => list.map((s) => {
    const [bg, ink, letter] = HUE[s.kind] ?? HUE.test;
    return <PhoneRow key={s.id} href={`/selection/slots/${s.id}`} name={s.title} mark={<Round bg={bg}><b className="text-[16px]" style={{ color: ink }}>{letter}</b></Round>}
      small={<span>{fmtDate(s.starts_at)}, {time(s.starts_at)}</span>} end={<Chip tone={s.kind === "interview" ? "violet" : s.kind === "gd" ? "warn" : "info"}>{s.kind === "gd" ? "Group" : s.kind === "test" ? "Test" : SLOT_KIND[s.kind]}</Chip>} below={<Bar value={booked.get(s.id) ?? 0} of={s.capacity} />} />;
  });
  return (
    <div className="space-y-4">
      <PhoneGroup title="Coming up" count={upcoming.length || undefined}>{upcoming.length ? rows(upcoming) : <li><Empty>Nothing is planned yet</Empty></li>}</PhoneGroup>
      {past.length > 0 && <PhoneGroup title="Past" count={past.length}>{rows(past)}</PhoneGroup>}
    </div>
  );
}
