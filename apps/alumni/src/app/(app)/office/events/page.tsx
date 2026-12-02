import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { KIND_LABEL } from "@/lib/events";
import { meetOn } from "@/lib/meeting-config";
import { gatewayStatus } from "@/lib/payments";
import { PageHeader, Section, Empty, Status, Table, td, linkCls, btnGhost } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { EventForm } from "@/components/event-form";
import { createEvent, saveCommunitySettings } from "../../events/actions";
import { redirect } from "next/navigation";

export const metadata = { title: "Manage events" };

const MEET_MSG: Record<string, string> = { connected: "Calendar connected.", failed: "The calendar could not be connected.", norefresh: "The provider did not give lasting access. Connect again and allow offline access.", denied: "Only an office admin can connect a calendar.", off: "Video links through this calendar are not switched on for Eternity Alumni yet." };

export default async function OfficeEvents({ searchParams }: { searchParams: Promise<{ meet?: string; copy?: string }> }) {
  const c = await requireSetUp();
  if (!c.isOffice) redirect("/home");
  const { db, org } = c;
  const L = loose(db);
  const sp = await searchParams;
  const meet = sp.meet;
  const copyId = /^\d+$/.test(sp.copy ?? "") ? Number(sp.copy) : null;
  const admin = c.isOfficeAdmin || c.isOwner;
  const [up, past, ch, conn, set, gw] = await Promise.all([
    L.rpc("event_overview", { p_org: org.id, p_when: "upcoming", p_limit: 200 }), L.rpc("event_overview", { p_org: org.id, p_when: "past", p_limit: 50 }),
    L.from("chapter").select("id, name").eq("org_id", org.id).eq("status", "active").order("name"),
    admin ? L.from("meeting_conn").select("provider, account").eq("org_id", org.id) : Promise.resolve({ data: [] }),
    L.from("community_setting").select("paid_tickets, guest_registration, jobs_auto_approve, mentoring_on").eq("org_id", org.id).maybeSingle(),
    gatewayStatus(org.id),
  ]);
  // "Copy": the new-event form starts from an earlier event; only the dates are left to choose.
  const { data: src } = copyId ? await L.from("event").select("title, kind, description, venue, capacity, max_guests, waitlist, visibility, chapter_id, batch_year").eq("org_id", org.id).eq("id", copyId).maybeSingle() : { data: null };
  const connected = new Set(((conn.data ?? []) as { provider: string }[]).map((x) => x.provider));
  type Row = { id: number; title: string; kind: string; starts_at: string; status: string; chapter_name: string | null; capacity: number | null; seats_taken: number; visibility: string };
  const list = [...((up.data ?? []) as Row[]), ...((past.data ?? []) as Row[])];
  const s = set.data ?? { paid_tickets: false, guest_registration: true, jobs_auto_approve: false, mentoring_on: true };
  const canCreate = admin || c.hasAny(["chapter_admin"]);
  return (
    <div className="space-y-4">
      <PageHeader title="Manage events" sub="Create events, sell tickets, check people in.">
        <Link href="/events" className={btnGhost}>Member view</Link>
      </PageHeader>
      {meet && MEET_MSG[meet] && <p className="rounded-md border border-cx-line bg-cx-card px-4 py-2.5 text-[13.5px] text-cx-text-2">{MEET_MSG[meet]}</p>}
      <Section title="Events" flush>
        {list.length ? (
          <Table head={[{ label: "Event" }, { label: "When" }, { label: "Seats" }, { label: "Status" }]}>
            {list.map((e) => (
              <tr key={e.id}>
                <td className={td}><Link href={`/office/events/${e.id}`} className={linkCls}>{e.title}</Link>{canCreate && <Link href={`/office/events?copy=${e.id}#new-event`} className="ml-2 text-[12.5px] text-cx-muted hover:text-cx-link hover:underline">Copy</Link>}<div className="text-[12.5px] text-cx-muted">{KIND_LABEL[e.kind] ?? e.kind}{e.chapter_name ? ` · ${e.chapter_name}` : ""}{e.visibility === "public" ? " · public page" : ""}</div></td>
                <td className={td}>{fmtWhen(e.starts_at)}</td>
                <td className={td}>{e.seats_taken}{e.capacity ? ` of ${e.capacity}` : ""}</td>
                <td className={td}>{e.status === "published" ? <Status tone="ok">Published</Status> : e.status === "draft" ? <Status tone="off">Draft</Status> : <Status tone="bad">Cancelled</Status>}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No events yet.</Empty>}
      </Section>
      {canCreate && (
        <div id="new-event" className="scroll-mt-16"><Section title={src ? `New event, copied from ${src.title}` : "New event"} desc={src ? "Check the details and choose the new dates." : undefined}>
          <EventForm key={copyId ?? "new"} v={src ? { ...src, status: "published" } : undefined} action={createEvent} chapters={(ch.data ?? []) as { id: number; name: string }[]} meetOn={{ google: connected.has("google"), teams: connected.has("microsoft") }} submit="Create event" />
        </Section></div>
      )}
      {admin && (
        <Section title="Online meetings" desc="Connect the institution's own Google or Microsoft account to make Meet or Teams links for online events. Or paste any link (Zoom, Webex) on the event itself.">
          <div className="space-y-2 text-[14px]">
            {(["google", "microsoft"] as const).map((p) => (
              <div key={p} className="flex items-center justify-between gap-3">
                <span>{p === "google" ? "Google Meet" : "Microsoft Teams"}: {connected.has(p) ? <Status tone="ok">Connected</Status> : <Status tone="off">{meetOn(p) ? "Not connected" : "Not switched on yet"}</Status>}</span>
                {meetOn(p) && <a href={`/api/meetings/connect?provider=${p}`} className={btnGhost}>{connected.has(p) ? "Connect again" : "Connect"}</a>}
              </div>
            ))}
          </div>
        </Section>
      )}
      {admin && (
        <Section title="Community settings">
          <ActionForm action={saveCommunitySettings} className="space-y-2.5 text-[14px] text-cx-text-2">
            <label className="flex items-start gap-2"><input type="checkbox" name="paid_tickets" defaultChecked={s.paid_tickets} disabled={!gw.on} className="mt-1" /><span>Sell paid tickets. {gw.on ? "Money goes to your own gateway account; Eternity never holds it." : "Needs online payment (Giving, Gateway) to be set up first."}</span></label>
            <label className="flex items-center gap-2"><input type="checkbox" name="guest_registration" defaultChecked={s.guest_registration} /> Let non-alumni register on public event pages</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="jobs_auto_approve" defaultChecked={s.jobs_auto_approve} /> Publish jobs from verified alumni without review</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="mentoring_on" defaultChecked={s.mentoring_on} /> Mentoring is on</label>
            <Submit className={"inline-flex h-8 items-center rounded-md bg-cx-text px-3 text-[13px] font-medium text-white hover:bg-black disabled:opacity-50"} pending="Saving">Save</Submit>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
