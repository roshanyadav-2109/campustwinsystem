import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen, inr } from "@/lib/format";
import { qrSvg } from "@/lib/qr";
import { KIND_LABEL, REG_LABEL, seatsLeft } from "@/lib/events";
import { PageHeader, Section, Empty, Status, btnPrimary, btnGhost, btnDanger, inputCls, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { AlbumUpload } from "@/components/album-upload";
import { registerEvent, payForRegistration, cancelRegistration, saveEventPhoto, photoAction } from "../actions";

export const metadata = { title: "Event" };

type Ticket = { id: number; name: string; price: number; qty: number | null; member_only: boolean; sale_ends_at: string | null };
type Reg = { id: number; status: string; guests: number; amount_due: number; qr_token: string; ticket_type_id: number | null; checked_in_at: string | null; hold_until: string | null; refund_due: boolean };

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ pay?: string }> }) {
  const { db, org, memberId, isOffice } = await requireSetUp();
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const L = loose(db);
  const { data: e } = await L.from("event").select("id, title, kind, starts_at, ends_at, venue, description, capacity, status, chapter_id, visibility, slug, waitlist, max_guests, reg_opens_at, reg_closes_at, batch_year, meet_provider").eq("org_id", org.id).eq("id", id).maybeSingle();
  if (!e) notFound();
  const pay = (await searchParams).pay;
  const [tk, reg, link, who, crew, album, mgr, seats, gw] = await Promise.all([
    L.from("ticket_type").select("id, name, price, qty, member_only, sale_ends_at").eq("event_id", id).eq("active", true).order("position").order("id"),
    memberId ? L.from("registration").select("id, status, guests, amount_due, qr_token, ticket_type_id, checked_in_at, hold_until, refund_due").eq("event_id", id).eq("member_id", memberId).neq("status", "cancelled").maybeSingle() : Promise.resolve({ data: null }),
    L.rpc("event_join_link", { p_event: id }),
    L.rpc("event_attendees", { p_event: id, p_limit: 60 }),
    L.rpc("event_committee_list", { p_event: id }),
    L.rpc("event_photos", { p_event: id, p_status: "approved", p_limit: 60 }),
    L.rpc("event_meeting_info", { p_event: id }),
    L.rpc("event_overview", { p_org: org.id, p_when: new Date(e.starts_at) < new Date() ? "past" : "upcoming", p_limit: 300 }),
    L.from("community_setting").select("paid_tickets").eq("org_id", org.id).maybeSingle(),
  ]);
  const tickets = (tk.data ?? []) as Ticket[]; const mine = reg.data as Reg | null;
  const taken = ((seats.data ?? []) as { id: number; seats_taken: number }[]).find((x) => x.id === id)?.seats_taken ?? 0;
  const left = seatsLeft(e.capacity, taken);
  const over = new Date(e.ends_at ?? new Date(new Date(e.starts_at).getTime() + 3 * 3600_000)) < new Date();
  const closed = e.status !== "published" || over || (e.reg_closes_at && new Date(e.reg_closes_at) < new Date()) || (e.reg_opens_at && new Date(e.reg_opens_at) > new Date());
  const canManage = !!mgr.data;
  const people = (who.data ?? []) as { member_id: number; full_name: string; batch_year: number | null; confirmed_total: number }[];
  const committee = (crew.data ?? []) as { member_id: number; full_name: string; batch_year: number | null; role: string }[];
  const photos = (album.data ?? []) as { id: number; author: string; caption: string | null; mine: boolean }[];
  const paidOk = !!gw.data?.paid_tickets;

  return (
    <div>
      <PageHeader title={e.title} sub={<>{fmtWhen(e.starts_at)}{e.venue ? `, ${e.venue}` : ""} · {KIND_LABEL[e.kind] ?? e.kind}</>}>
        <a href={`/api/ics/${e.slug}`} className={btnGhost}>Add to calendar</a>
        {canManage && <Link href={`/office/events/${id}`} className={btnPrimary}>Manage</Link>}
      </PageHeader>
      {pay === "paid" && <p className="mb-3 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">Thank you. Your payment is being confirmed; this page updates in a moment.</p>}
      {pay === "failed" && <p className="mb-3 rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-bad">The payment did not go through. You can try again below.</p>}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Section>
            {e.status === "cancelled" && <p className="mb-3"><Status tone="bad">This event has been cancelled</Status></p>}
            {e.description ? <p className="whitespace-pre-line text-[14.5px] leading-6 text-cx-text-2">{e.description}</p> : <p className="text-[14px] text-cx-muted">No further details.</p>}
            {link.data && <p className="mt-3 text-[14px]"><a href={link.data} target="_blank" rel="noreferrer" className="font-medium text-cx-link hover:underline">Join online</a></p>}
            {e.capacity && <p className="mt-3 text-[13px] text-cx-muted">{e.capacity} seats{left != null && ` · ${left} left`}</p>}
          </Section>
          {committee.length > 0 && (
            <Section title="Organising committee"><ul className="grid gap-1 text-[14px] sm:grid-cols-2">{committee.map((c) => <li key={c.member_id}><span className="text-cx-text">{c.full_name}</span> <span className="text-cx-muted">{c.batch_year ? `(${c.batch_year}) ` : ""}{c.role}</span></li>)}</ul></Section>
          )}
          {(people.length > 0 || e.kind === "reunion") && (
            <Section title="Who is coming" desc={people[0] ? `${people[0].confirmed_total} alumni confirmed. Names shown are of alumni who allow it.` : "Be the first to register."}>
              {people.length ? <ul className="grid gap-1 text-[14px] sm:grid-cols-2 lg:grid-cols-3">{people.map((p) => <li key={p.member_id} className="text-cx-text-2">{p.full_name}{p.batch_year ? <span className="text-cx-muted"> ({p.batch_year})</span> : null}</li>)}</ul> : <Empty>Nobody yet.</Empty>}
            </Section>
          )}
          {(mine?.status === "confirmed" || canManage || photos.length > 0) && (
            <Section title="Photos" desc="Added by people who came. New photos are shown after the organisers approve them." right={mine?.status === "confirmed" || canManage ? <AlbumUpload scope="event" id={id} save={saveEventPhoto} extra={String(id)} /> : undefined}>
              {photos.length ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {photos.map((p) => (
                    <figure key={p.id} className="overflow-hidden rounded-md border border-cx-line">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/album?kind=event&id=${p.id}`} alt={p.caption ?? `Photo by ${p.author}`} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                      <figcaption className="flex items-center justify-between gap-2 px-2 py-1.5 text-[12px] text-cx-muted"><span className="truncate">{p.caption ?? p.author}</span>
                        {(p.mine || canManage) && <ActionForm action={photoAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="remove" /><Submit className="text-cx-muted hover:text-cx-bad hover:underline" pending="…">Remove</Submit></ActionForm>}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              ) : <Empty>No photos yet.</Empty>}
            </Section>
          )}
        </div>
        {/* On a phone this panel comes first: registering is why people open the page. */}
        <div className="order-first space-y-4 xl:order-none">
          {mine ? (
            <Section title="Your registration">
              <p className="mb-2"><Status tone={mine.status === "confirmed" ? "ok" : "warn"}>{REG_LABEL[mine.status] ?? mine.status}</Status>{mine.guests > 0 && <span className="ml-2 text-[13px] text-cx-muted">with {mine.guests} guest{mine.guests > 1 ? "s" : ""}</span>}</p>
              {mine.status === "confirmed" && (
                <div className="mb-3">
                  <div className="inline-block rounded-md border border-cx-line bg-white p-2" dangerouslySetInnerHTML={{ __html: qrSvg(mine.qr_token, 168).svg }} />
                  <p className="mt-1 text-[12.5px] text-cx-muted">Show this code at the entrance.{mine.checked_in_at ? " You have been checked in." : ""}</p>
                </div>
              )}
              {mine.status === "pending_payment" && (
                <ActionForm action={payForRegistration} className="mb-3">
                  <input type="hidden" name="registration_id" value={mine.id} /><input type="hidden" name="event_id" value={id} />
                  <p className="mb-2 text-[13.5px] text-cx-text-2">Pay {inr(mine.amount_due)} to confirm your seat.</p>
                  <Submit className={btnPrimary} pending="Opening payment">Pay now</Submit>
                </ActionForm>
              )}
              {mine.status === "waitlisted" && <p className="mb-3 text-[13.5px] text-cx-text-2">We will tell you if a seat frees up{mine.amount_due > 0 ? `; you will then have a day to pay ${inr(mine.amount_due)}` : ""}.</p>}
              {!over && (
                <ActionForm action={cancelRegistration}><input type="hidden" name="registration_id" value={mine.id} /><Submit className={btnDanger} pending="Cancelling">Cancel registration</Submit></ActionForm>
              )}
            </Section>
          ) : memberId && !closed ? (
            <Section title="Register">
              <ActionForm action={registerEvent} className="space-y-3">
                <input type="hidden" name="event_id" value={id} />
                {tickets.length > 0 && (
                  <div>
                    <label className={labelCls}>Ticket</label>
                    <div className="space-y-1.5">
                      {tickets.map((t, i) => {
                        const off = Number(t.price) > 0 && !paidOk;
                        return (
                          <label key={t.id} className={`flex min-h-11 items-center justify-between gap-3 rounded-md border border-cx-line px-3 py-2 text-[14px] sm:min-h-0 sm:text-[13.5px] ${off ? "opacity-50" : ""}`}>
                            <span className="flex items-center gap-2"><input type="radio" name="ticket_id" value={t.id} defaultChecked={i === 0 && !off} disabled={off} required className="h-5 w-5 accent-cx-text sm:h-4 sm:w-4" /> {t.name}</span>
                            <span className="text-cx-text-2">{Number(t.price) > 0 ? inr(t.price) : "Free"}</span>
                          </label>
                        );
                      })}
                    </div>
                    {tickets.some((t) => Number(t.price) > 0) && !paidOk && <p className="mt-1 text-[12.5px] text-cx-muted">Paid tickets are not switched on yet.</p>}
                  </div>
                )}
                {e.max_guests > 0 && <div><label className={labelCls} htmlFor="guests">Guests you are bringing (up to {e.max_guests})</label><input id="guests" name="guests" type="number" min={0} max={e.max_guests} defaultValue={0} className={inputCls} /></div>}
                <Submit className={`${btnPrimary} w-full sm:w-auto`} pending="Registering">{left === 0 && e.waitlist ? "Join the waiting list" : "Register"}</Submit>
                {left === 0 && !e.waitlist && <p className="text-[13px] text-cx-bad">This event is full.</p>}
              </ActionForm>
            </Section>
          ) : (
            <Section title="Registration"><p className="text-[14px] text-cx-text-2">{!memberId && isOffice ? "Alumni register from their own login." : e.status === "cancelled" ? "This event was cancelled." : over ? "This event has taken place." : !memberId ? "Registration opens once your alumni record is verified." : "Registration is closed."}</p></Section>
          )}
          {canManage && <p className="text-[12.5px] text-cx-muted">Link to share with non-alumni (if this event has a public page): <span className="font-mono">/e/{e.slug}</span></p>}
        </div>
      </div>
    </div>
  );
}
