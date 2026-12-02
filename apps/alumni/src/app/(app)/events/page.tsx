import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen, inr } from "@/lib/format";
import { KIND_LABEL, REG_LABEL, seatsLeft } from "@/lib/events";
import { PageHeader, Section, Empty, Status, linkCls, btnGhost, btnPrimary } from "@/components/ui";

export const metadata = { title: "Events" };

type Row = { id: number; title: string; kind: string; starts_at: string; venue: string | null; online: boolean; status: string; chapter_name: string | null; capacity: number | null; seats_taken: number; my_status: string | null; from_price: number | null };

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ when?: string }> }) {
  const { db, org, isOffice, memberId, hasAny } = await requireSetUp();
  const past = (await searchParams).when === "past";
  const { data } = await loose(db).rpc("event_overview", { p_org: org.id, p_when: past ? "past" : "upcoming", p_limit: 100 });
  const rows = (data ?? []) as Row[];
  const manage = isOffice && hasAny(["owner", "office_admin", "chapter_admin"]);
  return (
    <div>
      <PageHeader title="Events" sub="Meetups, reunions, webinars and campus visits.">
        <Link href={past ? "/events" : "/events?when=past"} className={btnGhost}>{past ? "Upcoming events" : "Past events"}</Link>
        {manage && <Link href="/office/events" className={btnPrimary}>Manage events</Link>}
      </PageHeader>
      <Section flush>
        {rows.length ? (
          <ul className="divide-y divide-cx-line">
            {rows.map((e) => {
              const left = seatsLeft(e.capacity, e.seats_taken);
              return (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <Link href={`/events/${e.id}`} className={`${linkCls} text-[15px]`}>{e.title}</Link>
                    <p className="mt-0.5 text-[13px] text-cx-muted">
                      {fmtWhen(e.starts_at)}{e.venue ? `, ${e.venue}` : ""}{e.online ? (e.venue ? " and online" : ", online") : ""}<span className="hidden sm:inline"> · {KIND_LABEL[e.kind] ?? e.kind}
                      {e.chapter_name ? ` · ${e.chapter_name}` : ""}</span>{e.from_price != null ? ` · ${Number(e.from_price) > 0 ? `from ${inr(e.from_price)}` : "free"}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[13px] text-cx-text-2">
                    {e.status === "cancelled" && <Status tone="bad">Cancelled</Status>}
                    {e.status === "draft" && <Status tone="off">Draft</Status>}
                    {e.my_status && <Status tone={e.my_status === "confirmed" ? "ok" : "warn"}>{REG_LABEL[e.my_status] ?? e.my_status}</Status>}
                    {!past && left != null && e.status === "published" && <span>{left === 0 ? "Full" : `${left} seats left`}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <Empty>{past ? "No past events." : memberId || isOffice ? "No events yet." : "Events show once the office verifies you."}</Empty>}
      </Section>
    </div>
  );
}
