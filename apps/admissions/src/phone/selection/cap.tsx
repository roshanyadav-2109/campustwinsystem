import { PhoneGroup } from "@/phone/list";
import { Chip, Empty, Meter } from "@/components/ui";
import type { CapRow } from "@/lib/selection";
import { phoneText } from "@/lib/leads";
import { ActRow } from "./act-row";

const TONE = { allotted: "info", reported: "ok", not_reported: "bad", cancelled: "off" } as const;
const SAY: Record<string, string> = { allotted: "Allotted", reported: "Reported", not_reported: "Did not come", cancelled: "Cancelled" };

/** State counselling on a phone: the row opens the application or enquiry it was matched to. */
export function PhoneCap({ groups, title, actions }: { groups: [string, CapRow[]][]; title: (r: CapRow) => string; actions: (r: CapRow) => React.ReactNode }) {
  if (!groups.length) return <PhoneGroup><li><Empty>No allotment lists yet</Empty></li></PhoneGroup>;
  return (
    <div className="space-y-4">
      {groups.map(([k, list]) => (
        <PhoneGroup key={k} title={title(list[0])}>
          <li className="px-4 py-2.5"><Meter value={list.filter((r) => r.status === "reported").length} of={list.length} label={`${list.filter((r) => r.status === "reported").length} of ${list.length} reported`} /></li>
          {list.map((r) => (
            <ActRow key={r.id} name={r.full_name} href={r.application_id ? `/applications/${r.application_id}` : r.lead_id ? `/leads/${r.lead_id}` : undefined}
              small={<span>{phoneText(r.phone) || r.cap_ref}</span>} below={<span className="mt-1 block"><Chip tone={TONE[r.status as keyof typeof TONE] ?? "off"}>{SAY[r.status] ?? r.status}</Chip></span>} side={actions(r)} />
          ))}
        </PhoneGroup>
      ))}
    </div>
  );
}
