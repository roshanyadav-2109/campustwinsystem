/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { Section, inputBase, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveHolidayCalendar, syncPeople } from "@/app/(app)/settings/linked/people-actions";

// HR side of the people links (LINK-B, 0570-0576), under the generic Linked products list.
type PLink = { key: string; enabled: boolean; on: boolean; settings?: Record<string, unknown> };
type Cal = { id: number; name: string; is_default: boolean };

export function PeopleLinks({ links, calendars }: { links: PLink[]; calendars: Cal[] }) {
  const staff = links.find((l) => l.key === "campustwin_hr_staff" && l.enabled);
  const hol = links.filter((l) => (l.key === "campustwin_hr_holidays" || l.key === "desk_hr_holidays") && l.enabled);
  if (!staff && hol.length === 0) return null;
  const chosen = String(hol[0]?.settings?.calendar_id ?? "default");
  return (
    <div className="grid max-w-[820px] items-start gap-4">
      {staff && (
        <Section title="Staff from HR" desc="HR is the staff master. CampusTwin staff are linked to employees by employee code, the same sign-in, or a confirmation here or in CampusTwin. Departments come from CampusTwin.">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/settings/linked/staff" className={btnGhost}>Open staff matching</Link>
            {staff.on && (
              <ActionForm action={syncPeople}>
                <input type="hidden" name="key" value="campustwin_hr_staff" />
                <Submit className={btnGhost} pending="Working">Find matches and bring departments</Submit>
              </ActionForm>
            )}
          </div>
        </Section>
      )}
      {hol.length > 0 && (
        <Section title="Holidays to CampusTwin and Desk" desc="Holidays of this calendar are copied to the linked products, where they are read-only.">
          <ActionForm action={saveHolidayCalendar} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="keys" value={hol.map((l) => l.key).join(",")} />
            <label htmlFor="hol-cal" className="text-[13.5px] text-cx-text">Calendar</label>
            <select required id="hol-cal" name="calendar" defaultValue={chosen} className={inputBase}>
              <option value="default">The default calendar</option>
              {calendars.map((c) => <option key={c.id} value={c.id}>{c.name}{c.is_default ? " (default)" : ""}</option>)}
            </select>
            <Submit className={btnGhost} pending="Saving">Save</Submit>
          </ActionForm>
          {hol.some((l) => l.on) && (
            <ActionForm action={syncPeople} className="mt-3">
              <input type="hidden" name="key" value={hol.find((l) => l.on)!.key} />
              <Submit className={btnGhost} pending="Sending">Send holidays now</Submit>
            </ActionForm>
          )}
        </Section>
      )}
    </div>
  );
}

export async function loadCalendars(db: any, org: string): Promise<Cal[]> {
  const { data } = await db.from("holiday_calendar").select("id, name, is_default").eq("org_id", org).order("name");
  return (data ?? []) as Cal[];
}
