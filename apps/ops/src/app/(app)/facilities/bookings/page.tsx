import Link from "next/link";
import { requireArea, unitsOf } from "@/lib/context";
import { loose } from "@/lib/loose";
import { addDays, fmtShort, fmtTime, todayIST } from "@/lib/format";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { FacilityTabs } from "@/lib/facilities/tabs";
import { BOOK_STATUS, isPast } from "@/lib/facilities/labels";
import { bookFor, cancelBookingOps, moveEquipment } from "../actions";
import { withPeople, staffLink } from "@/lib/attach-people";
import { bookingMessages, Messages } from "@/lib/facilities/messages";

export const metadata = { title: "Bookings" };

type Booking = { id: number; facility_id: number; series_id: string; starts_at: string; ends_at: string; status: string; purpose: string; attendees: number | null;
  decision_note: string | null; staff: { full_name: string } | null;
  issued_at: string | null; returned_at: string | null; issue_note: string | null; return_note: string | null };

// One day's bookings across the rooms of my zones, and booking on someone's behalf (the facilities desk).
export default async function Bookings({ searchParams }: { searchParams: Promise<{ day?: string; facility?: string }> }) {
  const ctx = await requireArea("facilities");
  const sp = await searchParams;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") ? sp.day! : todayIST();
  const zones = unitsOf(ctx, "facility_zone");
  const desk = !ctx.readOnly && zones.some((z) => z.myRole !== "viewer");
  const db = loose(ctx.db);
  const zoneIds = zones.map((z) => z.id);
  const from = new Date(`${day}T00:00:00+05:30`).toISOString(), to = new Date(`${addDays(day, 1)}T00:00:00+05:30`).toISOString();
  const [{ data: facs }, { data: bks }, staffRes, { data: out }] = await Promise.all([
    db.schema("ops").from("facility").select("id, name, zone_unit_id, bookable, needs_approval, capacity, is_equipment").eq("active", true).in("zone_unit_id", zoneIds.length ? zoneIds : [0]).order("name").limit(2000),
    withPeople(db, db.schema("ops").from("facility_booking").select("id, facility_id, series_id, starts_at, ends_at, status, purpose, attendees, decision_note, by_staff_id, issued_at, returned_at, issue_note, return_note")
      .in("unit_id", zoneIds.length ? zoneIds : [0]).in("status", ["approved", "requested"]).lt("starts_at", to).gt("ends_at", from).order("starts_at").limit(1000), [staffLink("by_staff_id", "staff")]),
    desk ? db.rpc("fac_staff_options") : Promise.resolve({ data: [] }),
    withPeople(db, db.schema("ops").from("facility_booking").select("id, facility_id, ends_at, by_staff_id")
      .in("unit_id", zoneIds.length ? zoneIds : [0]).not("issued_at", "is", null).is("returned_at", null).order("ends_at").limit(200), [staffLink("by_staff_id", "staff")]),
  ]);
  const facilities = (facs ?? []) as { id: number; name: string; zone_unit_id: number; bookable: boolean; needs_approval: boolean; capacity: number | null; is_equipment: boolean }[];
  const fid = Number(sp.facility) || 0;
  const bookings = ((bks ?? []) as Booking[]).filter((b) => !fid || b.facility_id === fid);
  const byFac = facilities.filter((f) => !fid || f.id === fid).map((f) => ({ f, list: bookings.filter((b) => b.facility_id === f.id) })).filter((g) => g.list.length || fid);
  const staff = (staffRes.data ?? []) as { id: number; full_name: string }[];
  const given = (out ?? []) as { id: number; facility_id: number; ends_at: string; staff: { full_name: string } | null }[];
  const messages = desk ? await bookingMessages(db, bookings.map((b) => b.id)) : new Map<number, never[]>();
  const nav = (d: string) => `?day=${d}${fid ? `&facility=${fid}` : ""}`;

  return (
    <>
      <PageHeader title="Bookings" sub="Who has which room when. Teachers book from CampusTwin; you can book here for anyone." />
      <FacilityTabs desk={desk} />
      {given.length > 0 && (
        <div className="mb-4">
          <Section title="Equipment out" flush>
            <ul className="divide-y divide-cx-line">
              {given.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-[13.5px] text-cx-text-2">
                  <span className="min-w-0 flex-1"><span className="font-medium text-cx-text">{facilities.find((f) => f.id === g.facility_id)?.name}</span> <span className="text-cx-muted">with {g.staff?.full_name ?? ""}</span></span>
                  <Status tone={isPast(g.ends_at) ? "bad" : "ok"}>{isPast(g.ends_at) ? "Late" : "Due"} {fmtShort(new Date(new Date(g.ends_at).getTime() + 330 * 60000).toISOString().slice(0, 10))} {fmtTime(g.ends_at)}</Status>
                  {desk && <Move id={g.id} step="return" label="Take back" />}
                </li>
              ))}
            </ul>
          </Section>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section flush title={fmtShort(day)} right={
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <Link className={btnGhost} href={nav(addDays(day, -1))} aria-label="Day before">‹</Link>
            <Link className={btnGhost} href={nav(todayIST())}>Today</Link>
            <Link className={btnGhost} href={nav(addDays(day, 1))} aria-label="Next day">›</Link>
            <form className="flex items-center gap-2"><input type="date" name="day" defaultValue={day} aria-label="Day" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1 text-[13px]" />
              <select name="facility" defaultValue={fid || ""} aria-label="Room" className="rounded-md border border-cx-line-strong bg-cx-card px-2 py-1 text-[13px]">
                <option value="">All rooms</option>{facilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select>
              <button type="submit" className={btnGhost}>Show</button></form>
          </div>}>
          {byFac.length ? (
            <ul className="divide-y divide-cx-line">
              {byFac.map(({ f, list }) => (
                <li key={f.id} className="px-5 py-3">
                  <p className="text-[13.5px] font-medium text-cx-text">{f.name}{f.capacity ? <span className="font-normal text-cx-muted"> · {f.capacity} seats</span> : null}</p>
                  {list.length === 0 ? <p className="text-[13px] text-cx-muted">Free all day.</p> : (
                    <ul className="mt-1 space-y-1">
                      {list.map((b) => (
                        <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-cx-text-2">
                          <span className="w-36 tabular-nums">{fmtTime(b.starts_at)} to {fmtTime(b.ends_at)}</span>
                          <span className="min-w-0 flex-1">{b.purpose}<span className="text-cx-muted"> · {b.staff?.full_name ?? ""}{b.attendees ? ` · ${b.attendees} people` : ""}</span></span>
                          <Status tone={b.status === "approved" ? "ok" : "warn"}>{b.returned_at ? "Returned" : b.issued_at ? "Given out" : BOOK_STATUS[b.status]}</Status>
                          {(b.issue_note || b.return_note) && <span className="text-[12px] text-cx-muted">{[b.issue_note, b.return_note].filter(Boolean).join("; ")}</span>}
                          {desk && f.is_equipment && b.status === "approved" && !b.issued_at && !isPast(b.ends_at) && <Move id={b.id} step="issue" label="Give out" />}
                          {desk && !isPast(b.ends_at) && !b.issued_at && (
                            <ActionForm action={cancelBookingOps}><input type="hidden" name="id" value={b.id} /><Submit className={btnQuiet} pending="Cancelling">Cancel</Submit></ActionForm>
                          )}
                          {desk && zones.some((z) => z.id === f.zone_unit_id && z.myRole !== "viewer") && <Messages id={b.id} list={messages.get(b.id) ?? []} open={!isPast(b.ends_at)} />}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          ) : <Empty>{facilities.length ? "Nothing booked this day." : <>No rooms yet. <Link className={linkCls} href="/facilities">Add rooms</Link>.</>}</Empty>}
        </Section>
        {desk && facilities.length > 0 && (
          <Section title="Book for someone">
            <ActionForm action={bookFor} className="space-y-3" reset>
              <div><label htmlFor="facility" className={labelCls}>Room or equipment</label><select id="facility" name="facility" required defaultValue={fid || ""} className={inputCls}>
                <option value="" disabled>Choose</option>{facilities.filter((f) => f.bookable).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
              <div><label htmlFor="for" className={labelCls}>For</label><select id="for" name="for" className={inputCls} defaultValue="">
                <option value="">Myself</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-3"><label htmlFor="day" className={labelCls}>Day</label><input id="day" name="day" type="date" required defaultValue={day} className={inputCls} /></div>
                <div><label htmlFor="from" className={labelCls}>From</label><input id="from" name="from" type="time" required defaultValue="09:00" className={inputCls} /></div>
                <div><label htmlFor="to" className={labelCls}>To</label><input id="to" name="to" type="time" required defaultValue="10:00" className={inputCls} /></div>
                <div><label htmlFor="people" className={labelCls}>People</label><input id="people" name="people" inputMode="numeric" className={inputCls} /></div>
              </div>
              <div><label htmlFor="purpose" className={labelCls}>What for</label><input id="purpose" name="purpose" required maxLength={300} className={inputCls} /></div>
              <div><label htmlFor="weeks" className={labelCls}>Repeat</label><select id="weeks" name="weeks" defaultValue="0" className={inputCls}>
                <option value="0">Once</option>{[1, 2, 3, 4, 6, 8, 12, 16, 20, 26].map((n) => <option key={n} value={n}>Weekly, {n} more week{n > 1 ? "s" : ""}</option>)}
                {[1, 2, 3, 5, 11].map((n) => <option key={`m${n}`} value={`m${n}`}>Monthly, {n} more month{n > 1 ? "s" : ""}</option>)}</select></div>
              <Submit className={`${btnPrimary} w-full`} pending="Booking">Book</Submit>
              <p className="text-[12px] text-cx-faint">Booked by the desk counts as approved. The person is told.</p>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}

function Move({ id, step, label }: { id: number; step: string; label: string }) {
  return (
    <ActionForm action={moveEquipment} className="flex items-center gap-1.5"><input type="hidden" name="id" value={id} /><input type="hidden" name="step" value={step} />
      <input name="note" maxLength={300} placeholder="Note" aria-label="Note" className="w-32 rounded-md border border-cx-line-strong bg-cx-card px-2 py-1 text-[13px]" />
      <Submit className={btnGhost} pending="Saving">{label}</Submit></ActionForm>
  );
}
