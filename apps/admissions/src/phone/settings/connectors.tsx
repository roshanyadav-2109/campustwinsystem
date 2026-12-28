import { Status } from "@/components/ui";
import { Face } from "@/components/dash/marks";
import { PhoneGroup, PhoneRow } from "@/phone/list";
import { PhoneSheetRow } from "@/phone/setup/sheet-row";

export type PhoneApp = { key: string; name: string; mark: React.ReactNode; title: string; state: string; tone: "ok" | "off"; sheet: React.ReactNode };
/** One kind of account on a phone (email, SMS...): a row for each company. */
export function PhoneConnectors({ title, apps }: { title: string; apps: PhoneApp[] }) {
  return (
    <PhoneGroup title={title}>
      {apps.map((a) => <PhoneSheetRow key={a.key} name={a.name} title={a.title} mark={a.mark} end={<Status tone={a.tone}>{a.state}</Status>}>{a.sheet}</PhoneSheetRow>)}
    </PhoneGroup>
  );
}
/** The counsellors' calling numbers on a phone. */
export function PhoneLines({ lines, add }: { lines: { user_id: string; name: string; phone: string }[]; add: React.ReactNode }) {
  return (
    <PhoneGroup title="Calling lines" right={add}>
      {lines.length ? lines.map((l) => <PhoneRow key={l.user_id} name={l.name} mark={<Face name={l.name} size={42} />} small={<span className="tabular-nums">{l.phone}</span>} />) : <li className="px-4 py-4 text-[13.5px] text-cx-text-2">No lines yet</li>}
    </PhoneGroup>
  );
}
