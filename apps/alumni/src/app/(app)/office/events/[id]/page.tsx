import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen, inr } from "@/lib/format";
import { REG_LABEL, TICKET_PRESETS, toLocalInput } from "@/lib/events";
import { PageHeader, Section, Empty, Status, Table, td, btnPrimary, btnGhost, btnDanger, btnQuiet, inputCls, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { EventForm } from "@/components/event-form";
import { PersonPick } from "@/components/person-pick";
import { updateEvent, cancelEvent, makeMeeting, saveTicketType, deleteTicketType, addCommittee, removeCommittee, photoAction } from "../../../events/actions";

export const metadata = { title: "Manage event" };

type Att = { registration_id: number; name: string; batch_year: number | null; ticket: string | null; seats: number; status: string; amount_due: number; paid: boolean; checked_in_at: string | null; is_guest: boolean };
type Tk = { id: number; name: string; price: number; qty: number | null; member_only: boolean; sale_ends_at: string | null; active: boolean; position: number };

export default async function ManageEvent({ params }: { params: Promise<{ id: string }> }) {
  const c = await requireSetUp();
  const { id: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const L = loose(c.db);
  const { data: mgr } = await L.rpc("event_meeting_info", { p_event: id });
  if (!mgr) redirect("/events");
  const [ev, tk, att, crew, pend, ch, conn] = await Promise.all([
    L.from("event").select("id, title, kind, description, venue, starts_at, ends_at, reg_opens_at, reg_closes_at, capacity, max_guests, waitlist, visibility, chapter_id, batch_year, status, slug, meet_provider, meet_error").eq("id", id).maybeSingle(),
    L.from("ticket_type").select("id, name, price, qty, member_only, sale_ends_at, active, position").eq("event_id", id).order("position").order("id"),
    L.rpc("event_attendance", { p_event: id }),
    L.rpc("event_committee_list", { p_event: id }),
    L.rpc("event_photos", { p_event: id, p_status: "pending", p_limit: 100 }),
    L.from("chapter").select("id, name").eq("org_id", c.org.id).eq("status", "active").order("name"),
    c.isOfficeAdmin || c.isOwner ? L.from("meeting_conn").select("provider").eq("org_id", c.org.id) : Promise.resolve({ data: [] }),
  ]);
  const e = ev.data; if (!e) notFound();
  const { data: link } = await L.rpc("event_join_link", { p_event: id });
  const rows = (att.data ?? []) as Att[]; const tickets = (tk.data ?? []) as Tk[];
  const connected = new Set(((conn.data ?? []) as { provider: string }[]).map((x) => x.provider));
  const confirmed = rows.filter((r) => r.status === "confirmed"); const seats = confirmed.reduce((n, r) => n + r.seats, 0);
  const inSeats = confirmed.filter((r) => r.checked_in_at).reduce((n, r) => n + r.seats, 0);
  const pending = (pend.data ?? []) as { id: number; author: string; caption: string | null }[];
  return (
    <div className="space-y-4">
      <PageHeader title={e.title} keep sub={<>{fmtWhen(e.starts_at)} · {seats} seats confirmed{e.capacity ? ` of ${e.capacity}` : ""} · {inSeats} checked in</>}>
        <Link href={`/office/checkin/${id}`} className={btnPrimary}>Check-in</Link>
        <a href={`/api/event-export/${id}`} className={btnGhost}>Export attendance</a>
        <Link href={`/events/${id}`} className={btnGhost}>Member view</Link>
      </PageHeader>
      <Section title="Details">
        <EventForm action={updateEvent} chapters={(ch.data ?? []) as { id: number; name: string }[]} meetOn={{ google: false, teams: false }} submit="Save changes"
          v={{ ...e, online_url: link ?? null, starts_at: e.starts_at }} />
        {e.visibility === "public" && <p className="mt-3 text-[13px] text-cx-muted">Public page for guests: <span className="font-mono text-cx-text">/e/{e.slug}</span></p>}
        {e.status !== "cancelled" && (
          <ActionForm action={cancelEvent} className="mt-3"><input type="hidden" name="id" value={id} /><Submit className={btnDanger} pending="Cancelling">Cancel this event</Submit></ActionForm>
        )}
      </Section>
      <Section title="Online meeting" desc={e.meet_provider ? `Link type: ${e.meet_provider === "own" ? "pasted link" : e.meet_provider === "google" ? "Google Meet" : "Microsoft Teams"}` : "No online link yet."}>
        {e.meet_error && <p className="mb-2 text-[13px] text-cx-bad">{e.meet_error}</p>}
        {link && <p className="mb-2 break-all text-[14px]"><a href={link} target="_blank" rel="noreferrer" className="text-cx-link hover:underline">{link}</a></p>}
        <div className="flex flex-wrap gap-2">
          {connected.has("google") && <ActionForm action={makeMeeting}><input type="hidden" name="id" value={id} /><input type="hidden" name="provider" value="google" /><Submit className={btnGhost} pending="Making link">Make a Google Meet link</Submit></ActionForm>}
          {connected.has("microsoft") && <ActionForm action={makeMeeting}><input type="hidden" name="id" value={id} /><input type="hidden" name="provider" value="teams" /><Submit className={btnGhost} pending="Making link">Make a Teams link</Submit></ActionForm>}
          {!connected.size && <p className="text-[13px] text-cx-muted">Paste a Zoom or any https link above, or connect Google or Microsoft under Manage events, Online meetings. The link is shown only to people who are registered.</p>}
        </div>
      </Section>
      <Section title="Tickets" desc="Alumni, guest and family tiers. A price of 0 is free. Paid tickets need online payment to be switched on." flush>
        {tickets.length ? (
          <Table head={[{ label: "Ticket" }, { label: "Price" }, { label: "Quantity" }, { label: "For" }, { label: "" }]}>
            {tickets.map((t) => (
              <tr key={t.id} className={t.active ? "" : "opacity-60"}>
                <td className={td}>{t.name}{!t.active && <span className="ml-2 text-[12px] text-cx-muted">off</span>}</td>
                <td className={td}>{Number(t.price) > 0 ? inr(t.price) : "Free"}</td>
                <td className={td}>{t.qty ?? "Unlimited"}</td>
                <td className={td}>{t.member_only ? "Alumni only" : "Anyone"}</td>
                <td className={`${td} text-right`}>
                  <div className="flex items-center justify-end gap-3">
                    <ActionForm action={saveTicketType}>
                      <input type="hidden" name="event_id" value={id} /><input type="hidden" name="id" value={t.id} /><input type="hidden" name="name" value={t.name} /><input type="hidden" name="price" value={t.price} />
                      <input type="hidden" name="qty" value={t.qty ?? ""} />{t.member_only && <input type="hidden" name="member_only" value="on" />}{t.active && <input type="hidden" name="active" value="off" />}
                      <Submit className={btnQuiet} pending="…">{t.active ? "Switch off" : "Switch on"}</Submit>
                    </ActionForm>
                    <ActionForm action={deleteTicketType}><input type="hidden" name="id" value={t.id} /><Submit className={btnQuiet} pending="…">Remove</Submit></ActionForm>
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No ticket types: people simply register (free, one seat each).</Empty>}
        <div className="border-t border-cx-line px-5 py-4">
          <ActionForm action={saveTicketType} reset className="grid gap-3 sm:grid-cols-5">
            <input type="hidden" name="event_id" value={id} />
            <div><label className={labelCls} htmlFor="tname">Name</label><input id="tname" name="name" list="tpresets" required maxLength={80} className={inputCls} /><datalist id="tpresets">{TICKET_PRESETS.map((p) => <option key={p} value={p} />)}</datalist></div>
            <div><label className={labelCls} htmlFor="tprice">Price (₹)</label><input id="tprice" name="price" inputMode="decimal" defaultValue="0" className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="tqty">Quantity</label><input id="tqty" name="qty" type="number" min={1} placeholder="Unlimited" className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="tsale">Sales end</label><input id="tsale" name="sale_ends_at" type="datetime-local" defaultValue={toLocalInput(null)} className={inputCls} /></div>
            <div className="flex flex-col justify-end gap-2"><label className="flex items-center gap-2 text-[13px] text-cx-text-2"><input type="checkbox" name="member_only" defaultChecked /> Alumni only</label><Submit className={btnPrimary} pending="Adding">Add ticket</Submit></div>
          </ActionForm>
        </div>
      </Section>
      <Section title="Registrations" keep desc="Contact details are in the exported file only; each export is logged." flush>
        {rows.length ? (
          <Table head={[{ label: "Name" }, { label: "Ticket" }, { label: "Seats" }, { label: "Status" }, { label: "Paid" }, { label: "Checked in" }]}>
            {rows.map((r) => (
              <tr key={r.registration_id}>
                <td className={td}><span className="text-cx-text">{r.name}</span>{r.is_guest && <span className="ml-1.5 text-[12px] text-cx-muted">guest</span>}{r.batch_year ? <span className="ml-1.5 text-[12px] text-cx-muted">{r.batch_year}</span> : null}</td>
                <td className={td}>{r.ticket ?? "RSVP"}</td><td className={td}>{r.seats}</td>
                <td className={td}><Status tone={r.status === "confirmed" ? "ok" : r.status === "cancelled" ? "off" : "warn"}>{REG_LABEL[r.status] ?? r.status}</Status></td>
                <td className={td}>{Number(r.amount_due) > 0 ? (r.paid ? inr(r.amount_due) : `due ${inr(r.amount_due)}`) : ""}</td>
                <td className={td}>{r.checked_in_at ? fmtWhen(r.checked_in_at) : ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No registrations yet.</Empty>}
      </Section>
      <Section title="Committee" desc="Reunion organisers shown on the event page. Type a name and pick the alumnus.">
        <ul className="mb-3 space-y-1 text-[14px]">
          {((crew.data ?? []) as { member_id: number; full_name: string; role: string }[]).map((m) => (
            <li key={m.member_id} className="flex items-center justify-between gap-3"><span>{m.full_name} <span className="text-cx-muted">{m.role}</span></span>
              <ActionForm action={removeCommittee}><input type="hidden" name="event_id" value={id} /><input type="hidden" name="member_id" value={m.member_id} /><Submit className={btnQuiet} pending="…">Remove</Submit></ActionForm></li>
          ))}
        </ul>
        <ActionForm action={addCommittee} reset className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="event_id" value={id} />
          <div className="w-full sm:w-64"><label className={labelCls} htmlFor="cm">Alumnus</label><PersonPick id="cm" name="member_id" required /></div>
          <div><label className={labelCls} htmlFor="cr">Role</label><input id="cr" name="role" placeholder="Convenor" maxLength={60} className={`${inputCls} w-44`} /></div>
          <Submit className={btnGhost} pending="Adding">Add</Submit>
        </ActionForm>
      </Section>
      {pending.length > 0 && (
        <Section title="Photos waiting for approval" flush>
          <ul className="divide-y divide-cx-line">
            {pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/album?kind=event&id=${p.id}`} alt="" className="h-20 w-28 rounded object-cover" />
                <span className="text-[13px] text-cx-text-2">by {p.author}</span>
                <div className="ml-auto flex items-center gap-2">
                  <ActionForm action={photoAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="approve" /><Submit className={btnPrimary} pending="…">Approve</Submit></ActionForm>
                  <ActionForm action={photoAction} className="flex gap-2"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="action" value="reject" /><label className="inline-flex items-center gap-1.5 text-[12.5px] text-cx-muted">Reason <input name="reason" required placeholder="Reason" className={`${inputCls} w-40`} /></label><Submit className={btnGhost} pending="…">Reject</Submit></ActionForm>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
