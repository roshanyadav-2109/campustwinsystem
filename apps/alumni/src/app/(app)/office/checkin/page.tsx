import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSetUp } from "@/lib/context";
import { loose } from "@/lib/loose";
import { fmtWhen } from "@/lib/format";
import { PageHeader, Section, Empty, linkCls } from "@/components/ui";

export const metadata = { title: "Check-in" };

// Pick the event to check people in for: today's and upcoming events.
export default async function CheckinIndex() {
  const { db, org, isOffice } = await requireSetUp();
  if (!isOffice) redirect("/home");
  const { data } = await loose(db).rpc("event_overview", { p_org: org.id, p_when: "upcoming", p_limit: 50 });
  const rows = ((data ?? []) as { id: number; title: string; starts_at: string; status: string }[]).filter((e) => e.status === "published");
  return (
    <div>
      <PageHeader title="Check-in" sub="Choose the event." />
      <Section flush>
        {rows.length ? <ul className="divide-y divide-cx-line">{rows.map((e) => <li key={e.id} className="px-5 py-3"><Link href={`/office/checkin/${e.id}`} className={linkCls}>{e.title}</Link><span className="ml-3 text-[13px] text-cx-muted">{fmtWhen(e.starts_at)}</span></li>)}</ul> : <Empty>No upcoming events.</Empty>}
      </Section>
    </div>
  );
}
