import { portalRpc } from "@/lib/portal";
import { fmtWhen } from "@/lib/format";
import { SLOT_KIND, BOOKING_STATE, SEAT_CAT, type PortalSelection } from "@/lib/selection";
import { btnPrimary } from "@/components/ui";
import { bookSlotForm } from "../../selection-actions";
import { startTestForm } from "../../test-actions";

type PortalTest = { booking_id: number; test: string; starts_at: string; duration_min: number; closes_at: string; can_start: boolean; in_progress: boolean; done: boolean; score: number | null; max_score: number | null; moves_left: number; reschedule_hours: number };

const card = "rounded-[10px] border border-cx-line bg-cx-card";

// The applicant's tests and interviews, and the merit lists published to them (1045).
export async function TestsAndInterviews({ code, token, application, formId, msg }: { code: string; token: string; application: number; formId: number; msg?: string }) {
  const [{ data }, { data: tl }] = await Promise.all([
    portalRpc<PortalSelection>("portal_selection", { p_code: code, p_token: token, p_app: application }),
    portalRpc<PortalTest[]>("portal_tests", { p_code: code, p_token: token, p_app: application }),
  ]);
  if (!data) return null;
  const tests = tl ?? [];
  const { bookings, open_slots: slots, merit } = data;
  if (!bookings.length && !slots.length && !merit.length && !tests.length && !msg) return null;
  const mine = (kind: string) => bookings.find((b) => b.kind === kind && b.status === "booked");
  return (
    <div className="mt-8 space-y-6">
      {msg && <p role="status" className="rounded-md border border-cx-line bg-cx-card px-4 py-3 text-[14px] text-cx-text">{msg}</p>}
      {tests.length > 0 && (
        <section>
          <h2 className="text-[16px] font-semibold text-cx-text">Online test</h2>
          <div className={`${card} mt-3 divide-y divide-cx-line`}>
            {tests.map((t) => (
              <div key={t.booking_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-cx-text">{t.test}</p>
                  <p className="text-[13.5px] text-cx-text-2">{fmtWhen(t.starts_at)} · {t.duration_min} minutes{t.done ? " · handed in" : ""}{t.score != null ? ` · score ${t.score} of ${t.max_score}` : ""}</p>
                  {!t.done && !t.in_progress && !t.can_start && <p className="text-[12.5px] text-cx-muted">You can start from the slot time until {fmtWhen(t.closes_at)}. You can move to another slot up to {t.reschedule_hours} hours before ({t.moves_left} move{t.moves_left === 1 ? "" : "s"} left).</p>}
                </div>
                {(t.can_start || t.in_progress) && (
                  <form action={startTestForm}>
                    <input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /><input type="hidden" name="booking" value={t.booking_id} />
                    <button className={btnPrimary}>{t.in_progress ? "Continue the test" : "Start the test"}</button>
                  </form>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      {(bookings.length > 0 || slots.length > 0) && (
        <section>
          <h2 className="text-[16px] font-semibold text-cx-text">Tests and interviews</h2>
          {bookings.length > 0 && (
            <div className={`${card} mt-3 divide-y divide-cx-line`}>
              {bookings.map((b) => (
                <div key={b.id} className="px-5 py-4">
                  <p className="text-[14px] font-medium text-cx-text">{SLOT_KIND[b.kind] ?? b.kind}: {b.title}</p>
                  <p className="text-[13.5px] text-cx-text-2">{fmtWhen(b.starts_at)}{b.venue ? ` · ${b.venue}` : ""} · {BOOKING_STATE[b.status] ?? b.status}</p>
                  {b.online_link && b.status === "booked" && <p className="text-[13.5px]"><a href={b.online_link} target="_blank" rel="noopener noreferrer" className="font-medium text-cx-link hover:underline">Open the online link</a></p>}
                </div>
              ))}
            </div>
          )}
          {slots.length > 0 && (
            <div className={`${card} mt-3 divide-y divide-cx-line`}>
              <p className="px-5 py-3 text-[13px] text-cx-muted">Slots you can book. Choosing another slot of the same kind moves your booking.</p>
              {slots.map((s) => (
                <form key={s.id} action={bookSlotForm} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /><input type="hidden" name="slot" value={s.id} />
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-cx-text">{SLOT_KIND[s.kind] ?? s.kind}: {s.title}</p>
                    <p className="text-[13px] text-cx-text-2">{fmtWhen(s.starts_at)}{s.venue ? ` · ${s.venue}` : ""}{s.online ? " · Online" : ""} · {s.left > 0 ? `${s.left} places left` : "Full"}</p>
                  </div>
                  <button disabled={s.left < 1} className={btnPrimary}>{mine(s.kind) ? "Move here" : "Book"}</button>
                </form>
              ))}
            </div>
          )}
        </section>
      )}
      {merit.length > 0 && (
        <section>
          <h2 className="text-[16px] font-semibold text-cx-text">Merit lists</h2>
          <div className={`${card} mt-3 divide-y divide-cx-line`}>
            {merit.map((m, i) => (
              <div key={i} className="px-5 py-4">
                <p className="text-[14px] font-medium text-cx-text">{m.programme}, {m.kind === "spot" ? "spot round" : "round"} {m.round}</p>
                <p className="text-[13.5px] text-cx-text-2">
                  {m.result === "allotted" ? `You are given a seat${m.seat_category ? ` (${SEAT_CAT[m.seat_category] ?? m.seat_category} category)` : ""}.` : m.result === "waitlist" ? "You are on the waiting list." : "You are not on the merit list."}
                  {m.rank != null ? ` Rank ${m.rank}.` : ""}{m.category_rank != null ? ` Rank in your category ${m.category_rank}.` : ""}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
