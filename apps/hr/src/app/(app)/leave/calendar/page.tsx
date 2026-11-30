import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, btnQuiet, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { NewLink } from "./new-link";
import { revokeFeed, saveCalendarPrivacy } from "./actions";

export const metadata = { title: "Calendar sync" };

type Feed = { id: number; kind: string; calendar_id: number | null; scope_all: boolean; created_at: string; last_used_at: string | null };
const when = (ts: string | null) => (ts ? new Date(ts).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "Not used yet");

// Private calendar links: add your leave, holidays and shifts (or your team's leave) to Google Calendar, Outlook or Apple Calendar.
export default async function CalendarSync() {
  const ctx = await getCtx();
  const db = loose(ctx.db);
  const [feeds, cals, set] = await Promise.all([
    db.from("calendar_feed").select("id, kind, calendar_id, scope_all, created_at, last_used_at").eq("org_id", ctx.org.id).is("revoked_at", null).order("id", { ascending: false }),
    db.from("holiday_calendar").select("id, name").eq("org_id", ctx.org.id).order("name"),
    db.from("calendar_setting").select("show_leave_type").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  const calendars = (cals.data ?? []) as { id: number; name: string }[];
  const calName = new Map(calendars.map((c) => [c.id, c.name]));
  const list = (feeds.data ?? []) as Feed[];
  const label = (f: Feed) => (f.kind === "me" ? "My leave, holidays and shifts" : f.kind === "team" ? (f.scope_all ? "Everyone's leave" : "Team leave") : `Holidays: ${calName.get(f.calendar_id ?? -1) ?? "calendar"}`);
  const canTeam = ctx.isAdmin || ctx.isManager;
  const canMe = !!ctx.employeeId;

  return (
    <div>
      <PageHeader title="Calendar sync" sub="Show leave, holidays and shifts in the calendar app you already use. Read-only; nothing is sent back." />
      <Section title="Make a link" desc="Works in Google Calendar, Outlook and Apple Calendar through Subscribe from URL. No sign-in to Eternity HR is needed by the calendar app, so keep the link private.">
        {canMe || ctx.isAdmin ? <NewLink canTeam={canTeam} canAll={ctx.isAdmin} calendars={calendars} /> : <Empty>Calendar links are for people on the employee list.</Empty>}
      </Section>
      <Section title="Your links" desc="Only the link's fingerprint is kept, so a lost link cannot be shown again: make a new one.">
        {list.length === 0 ? <Empty>You have no active links.</Empty> : (
          <Table head={[{ label: "Calendar" }, { label: "Made" }, { label: "Last used" }, { label: "" }]}>
            {list.map((f) => (
              <tr key={f.id}>
                <td className={td}>{label(f)}</td>
                <td className={td}>{when(f.created_at)}</td>
                <td className={td}>{when(f.last_used_at)}</td>
                <td className={td + " text-right"}>
                  <ActionForm action={revokeFeed}><input type="hidden" name="id" value={f.id} /><Submit className={btnQuiet} pending="Revoking">Revoke</Submit></ActionForm>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      {ctx.isAdmin && (
        <Section title="Privacy" desc="By default calendars say only On leave. Switch this on to show the leave type, such as Sick Leave. Anyone holding a link then sees it.">
          <ActionForm action={saveCalendarPrivacy} className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="show" defaultChecked={!!set.data?.show_leave_type} /> Show leave type names in calendar links</label>
            <Submit className={btnGhost}>Save</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
