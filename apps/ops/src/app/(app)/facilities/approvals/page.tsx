import { redirect } from "next/navigation";
import { requireArea, unitsOf } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtShort, fmtTime } from "@/lib/format";
import { PageHeader, Section, Empty, inputBase, btnPrimary, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { FacilityTabs } from "@/lib/facilities/tabs";
import { decideBooking } from "../actions";
import { bookingMessages, Messages } from "@/lib/facilities/messages";
import { withPeople, staffLink } from "@/lib/attach-people";

export const metadata = { title: "Booking approvals" };

type Req = { id: number; facility_id: number; series_id: string; starts_at: string; ends_at: string; purpose: string; attendees: number | null; created_at: string;
  facility: { name: string; capacity: number | null } | null; staff: { full_name: string } | null };

// Requests for rooms that need approval (halls), oldest first. Approving a clashing request is refused by the database.
export default async function Approvals() {
  const ctx = await requireArea("facilities");
  const zones = unitsOf(ctx, "facility_zone").filter((z) => z.myRole !== "viewer");
  if (ctx.readOnly || !zones.length) redirect("/facilities/bookings");
  const { data } = await withPeople(ctx.db, loose(ctx.db).schema("ops").from("facility_booking")
    .select("id, facility_id, series_id, starts_at, ends_at, purpose, attendees, created_at, by_staff_id, facility:facility!facility_id(name, capacity)")
    .eq("status", "requested").in("unit_id", zones.map((z) => z.id)).gt("ends_at", new Date().toISOString()).order("starts_at").limit(300), [staffLink("by_staff_id", "staff")]);
  const rows = (data ?? []) as Req[];
  const perSeries = new Map<string, number>();
  rows.forEach((r) => perSeries.set(r.series_id, (perSeries.get(r.series_id) ?? 0) + 1));
  // a weekly series shows once (its first waiting date), with "all N dates"
  const seen = new Set<string>();
  const list = rows.filter((r) => (seen.has(r.series_id) ? false : (seen.add(r.series_id), true)));
  const messages = await bookingMessages(loose(ctx.db), list.map((r) => r.id));

  return (
    <>
      <PageHeader title="Bookings" sub="Requests for halls and other rooms that need approval. The person is told the decision in CampusTwin." />
      <FacilityTabs desk />
      <Section flush title={`${list.length} waiting`}>
        {list.length ? (
          <ul className="divide-y divide-cx-line">
            {list.map((r) => {
              const n = perSeries.get(r.series_id) ?? 1;
              return (
                <li key={r.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <span className="text-[13.5px] font-medium text-cx-text">{r.facility?.name}</span>
                    <span className="text-[13px] text-cx-text-2">{fmtShort(new Date(new Date(r.starts_at).getTime() + 5.5 * 3600000).toISOString().slice(0, 10))}, {fmtTime(r.starts_at)} to {fmtTime(r.ends_at)}{n > 1 ? ` · weekly, ${n} dates` : ""}</span>
                  </div>
                  <p className="text-[13px] text-cx-text-2">{r.purpose} <span className="text-cx-muted">· {r.staff?.full_name}{r.attendees ? ` · ${r.attendees} people` : ""}{r.facility?.capacity ? ` (holds ${r.facility.capacity})` : ""}</span></p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {/* two forms, so Enter in the decline reason can never approve */}
                    <ActionForm action={decideBooking} className="flex items-center gap-2">
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="approve" />
                      {n > 1 && <input type="hidden" name="series" value="on" />}
                      <Submit className={btnPrimary} pending="Approving">{n > 1 ? `Approve all ${n} dates` : "Approve"}</Submit>
                    </ActionForm>
                    <ActionForm action={decideBooking} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="decline" />
                      {n > 1 && <input type="hidden" name="series" value="on" />}
                      <label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason for declining <input name="note" required minLength={3} maxLength={300} placeholder="Why it is declined" aria-label="Reason for declining" className={`${inputBase} w-64`} /></label>
                      <Submit className={btnGhost} pending="Saving">Decline</Submit>
                    </ActionForm>
                  </div>
                  <div className="mt-2"><Messages id={r.id} list={messages.get(r.id) ?? []} open /></div>
                </li>
              );
            })}
          </ul>
        ) : <Empty>Nothing waiting.</Empty>}
      </Section>
    </>
  );
}
