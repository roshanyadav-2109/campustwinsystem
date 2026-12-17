import Link from "next/link";
import type { Ctx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { BOOKING_STATE, CAP_STATUS, MERIT_PARTS, QUOTA, RESULT, SEAT_CAT, SLOT_KIND, type SelectionOf, type Slot } from "@/lib/selection";
import { fmtWhen } from "@/lib/format";
import { Section, inputCls, labelCls, btnPrimary, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { bookSlot, cancelBooking } from "../selection/actions";

const KINDS = ["test", "interview", "gd"] as const;

// Tests, interviews, marks, merit results and state counselling of one application (1045).
export async function OfficeSelection({ ctx, application, programmeIds, canBook }: { ctx: Ctx; application: number; programmeIds: number[]; canBook: boolean }) {
  const db = loose(ctx.db);
  const [{ data }, { data: open }] = await Promise.all([
    db.rpc("selection_of", { p_org: ctx.org.id, p_app: application }),
    canBook
      ? db.from("slot").select("id, kind, programme_id, title, starts_at, venue, online_link, capacity").eq("org_id", ctx.org.id).gt("starts_at", new Date().toISOString()).order("starts_at").limit(200)
      : Promise.resolve({ data: [] }),
  ]);
  const sel = data as SelectionOf | null;
  if (!sel) return null;
  const slots = ((open ?? []) as Slot[]).filter((s) => s.programme_id == null || programmeIds.includes(s.programme_id));
  const nothing = !sel.bookings.length && !sel.merit.length && !sel.cap.length && !slots.length;
  if (nothing) return null;
  const bookedKinds = new Set(sel.bookings.filter((b) => b.status === "attended" || b.status === "absent").map((b) => b.kind));
  const avg = Object.entries(sel.marks);
  return (
    <Section title="Selection" desc="Tests, interviews, marks and seats.">
      <div className="space-y-5">
        {sel.bookings.length > 0 && (
          <div className="space-y-4">
            {sel.bookings.map((b) => {
              const scores = sel.scores.filter((s) => s.kind === b.kind);
              return (
                <div key={b.id} className="rounded-md border border-cx-line p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium text-cx-text">{SLOT_KIND[b.kind]}: <Link href={`/selection/slots/${b.slot_id}`} className={linkCls}>{b.title}</Link></p>
                      <p className="text-[12.5px] text-cx-muted">{fmtWhen(b.starts_at)}{b.venue ? ` · ${b.venue}` : ""}{b.online_link ? " · Online" : ""} · {BOOKING_STATE[b.status]}</p>
                    </div>
                    {canBook && b.status === "booked" && (
                      <ActionForm action={cancelBooking}>
                        <input type="hidden" name="booking" value={b.id} /><input type="hidden" name="application" value={application} />
                        <Submit className={btnQuiet} pending="Cancelling">Cancel booking</Submit>
                      </ActionForm>
                    )}
                  </div>
                  {scores.length > 0 && (
                    <ul className="mt-3 divide-y divide-cx-line border-t border-cx-line text-[13px]">
                      {scores.map((s) => (
                        <li key={s.panelist} className="py-2">
                          <p className="text-cx-text">{s.name ?? "Panel member"}: {s.total} of {s.max} ({Math.round((1000 * s.total) / s.max) / 10}%)</p>
                          <p className="text-[12.5px] text-cx-muted">{b.criteria.map((c) => `${c.label} ${s.marks[c.key] ?? "-"}/${c.max}`).join(" · ")}</p>
                          {s.remarks && <p className="text-[12.5px] text-cx-text-2">{s.remarks}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {avg.length > 0 && (
          <p className="text-[13.5px] text-cx-text">Average marks: {avg.map(([k, v]) => `${SLOT_KIND[k] ?? k} ${v}%`).join(" · ")}</p>
        )}
        {canBook && slots.length > 0 && (
          <ActionForm action={bookSlot} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <input type="hidden" name="application" value={application} />
            <div><label htmlFor="slot" className={labelCls}>Book a slot<span className="text-cx-bad" aria-hidden="true"> *</span></label>
              <select id="slot" name="slot" required defaultValue="" className={inputCls}>
                <option value="" disabled>Choose</option>
                {KINDS.map((k) => {
                  const list = slots.filter((s) => s.kind === k && !bookedKinds.has(k));
                  return list.length ? (
                    <optgroup key={k} label={SLOT_KIND[k]}>{list.map((s) => <option key={s.id} value={s.id}>{s.title}, {fmtWhen(s.starts_at)}</option>)}</optgroup>
                  ) : null;
                })}
              </select></div>
            <Submit className={btnPrimary} pending="Booking">Book</Submit>
          </ActionForm>
        )}
        {sel.merit.length > 0 && (
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-cx-text">Merit lists</p>
            <ul className="divide-y divide-cx-line rounded-md border border-cx-line text-[13.5px]">
              {sel.merit.map((m) => (
                <li key={`${m.round_id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <span className="text-cx-text"><Link href={`/selection/rounds/${m.round_id}`} className={linkCls}>{m.programme}, round {m.no}</Link> · {QUOTA[m.quota] ?? m.quota}{m.status === "draft" ? " (draft)" : ""}</span>
                  <span className="text-cx-text-2">
                    {RESULT[m.result] ?? m.result}{m.rank != null ? ` · rank ${m.rank}` : ""}{m.category_rank != null ? ` (${m.category_rank} in category)` : ""}{m.score != null ? ` · score ${m.score}` : ""}
                    {m.seat_category ? ` · ${SEAT_CAT[m.seat_category] ?? m.seat_category} seat` : ""}{m.reason ? ` · ${m.reason}` : ""}{m.released ? " · seat given up" : ""}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[12px] text-cx-muted">Score parts: {MERIT_PARTS.map(([, l]) => l).join(", ")}. See the round for the split.</p>
          </div>
        )}
        {sel.cap.length > 0 && (
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-cx-text">State counselling</p>
            <ul className="divide-y divide-cx-line rounded-md border border-cx-line text-[13.5px]">
              {sel.cap.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <span className="text-cx-text">{c.round_label} · {c.cap_ref}</span>
                  <span className="text-cx-text-2">{CAP_STATUS[c.status] ?? c.status} · {SEAT_CAT[c.seat_category] ?? c.seat_category} seat · {QUOTA[c.quota] ?? c.quota}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Section>
  );
}
