import type { AiCall } from "@/lib/ai-calls";
import { MOOD_TONE } from "@/lib/ai-calls";
import { when } from "@/lib/leads";
import { Chip } from "@/components/ui";
import { PhoneRow } from "@/phone/list";

/** AI calls on a phone. */
export function PhoneCalls({ rows }: { rows: AiCall[] }) {
  return <ul className="divide-y divide-cx-line">{rows.map((c) => <PhoneRow key={c.id} href={`/leads/${c.lead_id}`} name={c.full_name} small={<span>{when(c.at)}</span>} end={c.mood ? <Chip tone={MOOD_TONE[c.mood] ?? "off"}>{c.mood}</Chip> : undefined} />)}</ul>;
}
