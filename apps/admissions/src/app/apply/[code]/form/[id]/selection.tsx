import { portalRpc } from "@/lib/portal";
import { fmtWhen } from "@/lib/format";
import { SLOT_KIND, BOOKING_STATE, SEAT_CAT, type PortalSelection } from "@/lib/selection";
import { btnPrimary, Chip, linkCls, Section } from "@/components/ui";
import { bookSlotForm } from "../../selection-actions";
import { startTestForm } from "../../test-actions";
import { bigBtn, Note } from "../../portal-frame";

export type PortalTest = { booking_id: number; test: string; starts_at: string; duration_min: number; closes_at: string; can_start: boolean; in_progress: boolean; done: boolean; score: number | null; max_score: number | null; moves_left: number; reschedule_hours: number };

type Props = { code: string; application: number; formId: number; msg?: string };

// The applicant's tests and interviews, and the merit lists published to them (1045).
export async function TestsAndInterviews({ token, ...p }: Props & { token: string }) {
  const [{ data }, { data: tl }] = await Promise.all([
    portalRpc<PortalSelection>("portal_selection", { p_code: p.code, p_token: token, p_app: p.application }),
    portalRpc<PortalTest[]>("portal_tests", { p_code: p.code, p_token: token, p_app: p.application }),
  ]);
  return data ? <TestsAndInterviewsView {...p} data={data} tests={tl ?? []} /> : null;
}

export function TestsAndInterviewsView({ code, application, formId, msg, data, tests }: Props & { data: PortalSelection; tests: PortalTest[] }) {
  const { bookings, open_slots: slots, merit } = data;
  if (!bookings.length && !slots.length && !merit.length && !tests.length && !msg) return null;
  const mine = (kind: string) => bookings.find((b) => b.kind === kind && b.status === "booked");
  return (
    <div className="mt-4 space-y-4">
      {msg && <Note>{msg}</Note>}
      {tests.map((t) => (
        <Section key={t.booking_id} title={t.test} right={t.done ? <Chip tone="ok">Handed in</Chip> : undefined}>
          <p className="text-[13.5px] text-cx-text-2">{fmtWhen(t.starts_at)}, {t.duration_min} minutes</p>
          {t.score != null && <p className="mt-2 text-center text-[30px] font-semibold tabular-nums">{t.score}<span className="text-[16px] font-normal text-cx-muted"> of {t.max_score}</span></p>}
          {!t.done && !t.in_progress && !t.can_start && <p className="mt-1 text-[13px] text-cx-muted">Open till {fmtWhen(t.closes_at)}. You can change the slot up to {t.reschedule_hours} hours before ({t.moves_left} left).</p>}
          {(t.can_start || t.in_progress) && (
            <form action={startTestForm} className="mt-3">
              <input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /><input type="hidden" name="booking" value={t.booking_id} />
              <button className={bigBtn}>{t.in_progress ? "Continue the test" : "Start the test"}</button>
            </form>
          )}
        </Section>
      ))}
      {(bookings.length > 0 || slots.length > 0) && (
        <Section title="Tests and interviews">
          {bookings.length > 0 && (
            <div className="divide-y divide-cx-line">
              {bookings.map((b) => (
                <div key={b.id} className="py-3 first:pt-0 last:pb-0">
                  <p className="flex items-start justify-between gap-3 text-[14.5px] font-medium">{SLOT_KIND[b.kind] ?? b.kind}: {b.title}
                    <Chip tone={b.status === "absent" || b.status === "cancelled" ? "bad" : "ok"}>{BOOKING_STATE[b.status] ?? b.status}</Chip></p>
                  <p className="text-[13.5px] text-cx-text-2">{fmtWhen(b.starts_at)}</p>
                  {b.venue && <p className="text-[13.5px] text-cx-text-2">{b.venue}</p>}
                  {b.online_link && b.status === "booked" && <p className="text-[13.5px]"><a href={b.online_link} target="_blank" rel="noopener noreferrer" className={linkCls}>Open the online link</a></p>}
                </div>
              ))}
            </div>
          )}
          {slots.length > 0 && (
            <div className={bookings.length ? "mt-4 border-t border-cx-line pt-4" : ""}>
              <p className="mb-1 text-[13px] font-semibold">Free slots</p>
              <div className="divide-y divide-cx-line">
                {slots.map((s) => (
                  <form key={s.id} action={bookSlotForm} className="flex items-center justify-between gap-3 py-3 last:pb-0">
                    <input type="hidden" name="code" value={code} /><input type="hidden" name="application" value={application} /><input type="hidden" name="form" value={formId} /><input type="hidden" name="slot" value={s.id} />
                    <div className="min-w-0">
                      <p className="text-[14.5px] font-medium">{SLOT_KIND[s.kind] ?? s.kind}: {s.title}</p>
                      <p className="text-[13.5px] text-cx-text-2">{fmtWhen(s.starts_at)}</p>
                      <p className="text-[13px] text-cx-muted">{s.venue ? `${s.venue}, ` : ""}{s.online ? "Online, " : ""}{s.left > 0 ? `${s.left} places left` : "Full"}</p>
                    </div>
                    <button disabled={s.left < 1} className={`${btnPrimary} !h-11 !px-5`}>{mine(s.kind) ? "Move here" : "Book"}</button>
                  </form>
                ))}
              </div>
            </div>
          )}
        </Section>
      )}
      {merit.length > 0 && (
        <Section title="Merit lists">
          <div className="divide-y divide-cx-line">
            {merit.map((m, i) => (
              <div key={i} className="py-3 first:pt-0 last:pb-0">
                <p className="flex items-start justify-between gap-3 text-[14.5px] font-medium">{m.programme}, {m.kind === "spot" ? "spot round" : "round"} {m.round}
                  <Chip tone={m.result === "allotted" ? "ok" : m.result === "waitlist" ? "warn" : "bad"}>{m.result === "allotted" ? "Seat given" : m.result === "waitlist" ? "Waiting list" : "Not on the list"}</Chip></p>
                {m.result === "allotted" && m.seat_category && <p className="text-[13.5px] text-cx-text-2">{SEAT_CAT[m.seat_category] ?? m.seat_category} category</p>}
                {m.rank != null && <p className="text-[13.5px] text-cx-text-2">Rank {m.rank}{m.category_rank != null ? `, in your category ${m.category_rank}` : ""}</p>}
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
