import Link from "next/link";
import { notFound } from "next/navigation";
import { serviceClient } from "@/lib/service";
import { fmtWhen, inr } from "@/lib/format";
import { KIND_LABEL } from "@/lib/events";
import { gatewayStatus } from "@/lib/payments";
import { EventFrame } from "@/components/event-frame";
import { ActionForm, Submit } from "@/components/action-form";
import { btnPrimary, inputCls, labelCls } from "@/components/ui";
import { registerGuest } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Event" };

type Pub = { id: number; org_id: string; institution: string; title: string; kind: string; description: string | null; starts_at: string; ends_at: string | null; venue: string | null; status: string;
  capacity: number | null; seats_left: number | null; waitlist: boolean; max_guests: number; reg_opens_at: string | null; reg_closes_at: string | null; guest_registration: boolean; paid_tickets: boolean;
  tickets: { id: number; name: string; price: number; member_only: boolean; left: number | null; on_sale: boolean }[] };

// The public page of an event the institution made public. Nothing about attendees is shown; seats left only.
export default async function PublicEvent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(slug)) notFound();
  const { data } = await serviceClient("alum").rpc("event_public", { p_slug: slug });
  const e = data as Pub | null;
  if (!e) notFound();
  const now = new Date();
  const over = new Date(e.ends_at ?? new Date(new Date(e.starts_at).getTime() + 3 * 3600_000)) < now;
  const closed = e.status !== "published" || over || !e.guest_registration || (e.reg_closes_at && new Date(e.reg_closes_at) < now) || (e.reg_opens_at && new Date(e.reg_opens_at) > now);
  const gw = e.paid_tickets ? await gatewayStatus(e.org_id) : { on: false };
  const guestTickets = e.tickets.filter((t) => !t.member_only && t.on_sale);
  const full = e.seats_left === 0;
  return (
    <EventFrame org={e.institution}>
      <div className="rounded-[10px] border border-cx-line bg-cx-card p-6">
        <p className="text-[12.5px] text-cx-muted">{KIND_LABEL[e.kind] ?? e.kind}</p>
        <h1 className="mt-1 text-[24px] font-semibold leading-8 text-cx-text">{e.title}</h1>
        <p className="mt-1 text-[14px] text-cx-text-2">{fmtWhen(e.starts_at)}{e.venue ? `, ${e.venue}` : ""}</p>
        {e.status === "cancelled" && <p className="mt-3 text-[14px] font-medium text-cx-bad">This event has been cancelled.</p>}
        {e.description && <p className="mt-4 whitespace-pre-line text-[14.5px] leading-6 text-cx-text-2">{e.description}</p>}
        <p className="mt-4 flex flex-wrap items-center gap-3 text-[13px] text-cx-muted">
          {e.seats_left != null && <span>{full ? "Full" : `${e.seats_left} seats left`}</span>}
          <a href={`/api/ics/${slug}`} className="text-cx-link hover:underline">Add to calendar</a>
        </p>
      </div>
      <div className="mt-4 rounded-[10px] border border-cx-line bg-cx-card p-6">
        {closed ? (
          <p className="text-[14px] text-cx-text-2">{e.status === "cancelled" ? "Registration is closed." : over ? "This event has taken place." : !e.guest_registration ? "Registration is for alumni only. Sign in to register." : "Registration is not open right now."}</p>
        ) : (
          <>
            <h2 className="mb-3 text-[16px] font-semibold text-cx-text">Register as a guest</h2>
            <ActionForm action={registerGuest} className="space-y-3">
              <input type="hidden" name="slug" value={slug} />
              <div><label className={labelCls} htmlFor="name">Your name</label><input id="name" name="name" required minLength={2} maxLength={120} autoComplete="name" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="email">Email</label><input id="email" name="email" type="email" required maxLength={200} autoComplete="email" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="phone">Phone (optional)</label><input id="phone" name="phone" maxLength={20} autoComplete="tel" className={inputCls} /></div>
              {guestTickets.length > 0 && (
                <div className="space-y-1.5">
                  <label className={labelCls}>Ticket</label>
                  {guestTickets.map((t, i) => {
                    const off = (Number(t.price) > 0 && !(gw.on && e.paid_tickets)) || t.left === 0;
                    return (
                      <label key={t.id} className={`flex items-center justify-between gap-3 rounded-md border border-cx-line px-3 py-2 text-[13.5px] ${off ? "opacity-50" : ""}`}>
                        <span className="flex items-center gap-2"><input type="radio" name="ticket_id" value={t.id} defaultChecked={i === 0 && !off} disabled={off} required /> {t.name}{t.left === 0 ? " (sold out)" : ""}</span>
                        <span className="text-cx-text-2">{Number(t.price) > 0 ? inr(t.price) : "Free"}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              {e.tickets.length > 0 && guestTickets.length === 0 && <p className="text-[13.5px] text-cx-text-2">All tickets for this event are for alumni. Sign in to register.</p>}
              {e.max_guests > 0 && <div><label className={labelCls} htmlFor="guests">People coming with you (up to {e.max_guests})</label><input id="guests" name="guests" type="number" min={0} max={e.max_guests} defaultValue={0} className={inputCls} /></div>}
              {(e.tickets.length === 0 || guestTickets.length > 0) && <Submit className={btnPrimary} pending="Registering">{full && e.waitlist ? "Join the waiting list" : "Register"}</Submit>}
            </ActionForm>
          </>
        )}
        <p className="mt-4 text-[13px] text-cx-muted">Alumni of {e.institution}? <Link href="/login" className="text-cx-link hover:underline">Sign in</Link> to register with your alumni record and see who is coming.</p>
      </div>
    </EventFrame>
  );
}
