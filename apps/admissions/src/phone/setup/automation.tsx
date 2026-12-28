import { Chip } from "@/components/ui";
import { ActionMark } from "@/components/dash/marks";
import { PhoneGroup } from "@/phone/list";
import { PhoneSheetRow } from "@/phone/setup/sheet-row";

const MARK: Record<string, string> = { task: "call", message: "email", assign: "assign", cold: "stage" };
/** Simple reminders on a phone. */
export function PhoneAutomation({ rows }: { rows: { id: number; name: string; action: string; when: string; on: boolean; sheet: React.ReactNode }[] }) {
  return (
    <PhoneGroup>
      {rows.map((r) => <PhoneSheetRow key={r.id} name={r.name} mark={<ActionMark kind={MARK[r.action] ?? "other"} size={42} />} small={<span>{r.when}</span>} end={<Chip tone={r.on ? "ok" : "off"}>{r.on ? "In use" : "Off"}</Chip>}>{r.sheet}</PhoneSheetRow>)}
    </PhoneGroup>
  );
}
