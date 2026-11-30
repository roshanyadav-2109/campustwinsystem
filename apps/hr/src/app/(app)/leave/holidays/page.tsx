import Link from "next/link";
import { requireAdmin } from "@/lib/context";
import { todayIST, fmtShort } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { TimeTabs, LEAVE_TABS } from "@/components/time-nav";
import { ActionForm, Submit } from "@/components/action-form";
import { addCalendar, removeCalendar, addCalendarHolidays, removeCalendarHoliday } from "../../time-actions";

export const metadata = { title: "Holiday calendars" };

export default async function Holidays({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { db, org } = await requireAdmin();
  const thisYear = Number(todayIST().slice(0, 4));
  const asked = Number((await searchParams).year);
  const year = asked >= 2000 && asked <= 2100 ? asked : thisYear;

  const [cals, hol, locs] = await Promise.all([
    db.from("holiday_calendar").select("id, name, is_default, location_id").eq("org_id", org.id).order("is_default", { ascending: false }).order("name"),
    db.from("holiday").select("id, calendar_id, day, name").eq("org_id", org.id).gte("day", `${year}-01-01`).lte("day", `${year}-12-31`).order("day").limit(2000),
    db.from("location").select("id, name").eq("org_id", org.id).order("name"),
  ]);
  const locName = new Map((locs.data ?? []).map((l) => [l.id, l.name]));
  const calendars = cals.data ?? [];

  return (
    <div>
      <PageHeader title="Holiday calendars" sub="One calendar for each location. People with no location use the default.">
        <Link href={`/leave/holidays?year=${year - 1}`} className={btnGhost}>{year - 1}</Link>
        <span className="px-1 text-[14px] font-medium text-cx-text">{year}</span>
        <Link href={`/leave/holidays?year=${year + 1}`} className={btnGhost}>{year + 1}</Link>
      </PageHeader>
      <TimeTabs items={LEAVE_TABS} current="/leave/holidays" />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {calendars.length ? calendars.map((c) => {
            const mine = (hol.data ?? []).filter((h) => h.calendar_id === c.id);
            return (
              <Section key={c.id} title={c.name} desc={[c.is_default && "Default calendar", c.location_id && locName.get(c.location_id)].filter(Boolean).join(", ") || undefined}
                right={!c.is_default ? (
                  <ActionForm action={removeCalendar}><input type="hidden" name="id" value={c.id} /><Submit className={btnQuiet}>Remove calendar</Submit></ActionForm>
                ) : undefined} flush>
                {mine.length ? (
                  <ul className="divide-y divide-cx-line">
                    {mine.map((h) => (
                      <li key={h.id} className="flex items-center justify-between gap-3 px-5 py-2 text-[14px]">
                        <span><span className="text-cx-text">{h.name}</span> <span className="text-cx-muted">{fmtShort(h.day)}</span></span>
                        <ActionForm action={removeCalendarHoliday}><input type="hidden" name="id" value={h.id} /><Submit className={btnQuiet}>Remove</Submit></ActionForm>
                      </li>
                    ))}
                  </ul>
                ) : <Empty>No holidays in {year}.</Empty>}
              </Section>
            );
          }) : <Section><Empty>No calendars yet. Add holidays and the default calendar is made for you.</Empty></Section>}
        </div>

        <div className="space-y-4">
          <Section title="Add holidays">
            <ActionForm action={addCalendarHolidays} reset className="space-y-3">
              <div>
                <label htmlFor="hc" className={labelCls}>Calendar</label>
                <select id="hc" name="calendar_id" required className={inputCls} defaultValue={calendars[0]?.id ?? "default"}>
                  {calendars.length ? calendars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>) : <option value="default">Default calendar</option>}
                </select>
              </div>
              <div>
                <label htmlFor="hl" className={labelCls}>One holiday on each line</label>
                <textarea id="hl" name="lines" rows={6} required placeholder={`${year}-01-26 Republic Day\n${year}-08-15 Independence Day\n${year}-10-02 Gandhi Jayanti`} className={`${inputCls} font-mono text-[12.5px]`} />
              </div>
              <p className="text-[12.5px] text-cx-muted">Date first (year-month-day), then the name. A date already in the calendar is renamed.</p>
              <Submit className={btnPrimary} pending="Saving" >Save holidays</Submit>
            </ActionForm>
          </Section>
          <Section title="Add a calendar">
            <ActionForm action={addCalendar} reset className="space-y-3">
              <div><label htmlFor="cn" className={labelCls}>Name</label><input id="cn" name="name" required maxLength={80} placeholder="Karnataka campus" className={inputCls} /></div>
              <div>
                <label htmlFor="cl" className={labelCls}>For people at</label>
                <select id="cl" name="location_id" className={inputCls} defaultValue="">
                  <option value="">No location (choose per person)</option>
                  {(locs.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </div>
              <Submit className={btnGhost} pending="Adding">Add calendar</Submit>
            </ActionForm>
          </Section>
        </div>
      </div>
    </div>
  );
}
