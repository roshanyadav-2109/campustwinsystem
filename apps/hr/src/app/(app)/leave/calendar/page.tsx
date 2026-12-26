import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, btnQuiet, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { NewLink } from "./new-link";
import { revokeFeed, saveCalendarPrivacy } from "./actions";

export const metadata = { title: "Phone calendar" };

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
      <PageHeader title="Phone calendar" sub="Read-only; nothing is sent back." />
      <Section title="Make a link" desc="See leave and holidays in Google, Outlook or Apple Calendar. Anyone with the link can see them, so keep it private.">
        {canMe || ctx.isAdmin ? <NewLink canTeam={canTeam} canAll={ctx.isAdmin} calendars={calendars} /> : <Empty>Only people on the staff list can make a link.</Empty>}
      </Section>
      <Section title="Your links" desc="A lost link cannot be shown again. Make a new one.">
        {list.length === 0 ? <Empty>You have not made a link yet.</Empty> : (
          <Table head={[{ label: "Calendar" }, { label: "Made" }, { label: "Last used" }, { label: "" }]}>
            {list.map((f) => (
              <tr key={f.id}>
                <td className={td}>{label(f)}</td>
                <td className={td}>{when(f.created_at)}</td>
                <td className={td}>{when(f.last_used_at)}</td>
                <td className={td + " text-right"}>
                  <ActionForm action={revokeFeed}><input type="hidden" name="id" value={f.id} /><Submit className={btnQuiet} pending="Stopping">Stop</Submit></ActionForm>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      {ctx.isAdmin && (
        <Section title="Privacy" desc="Off: calendars say only On leave. On: anyone with a link sees the leave type, such as Sick Leave.">
          <ActionForm action={saveCalendarPrivacy} className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="show" defaultChecked={!!set.data?.show_leave_type} /> Show the leave type</label>
            <Submit className={btnGhost}>Save</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
