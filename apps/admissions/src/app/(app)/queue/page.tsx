import Link from "next/link";
import { requireCounsellor } from "@/lib/context";
import { loose } from "@/lib/loose";
import { peopleOf } from "@/lib/data";
import { STAGE_NAME, phoneText, when } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, btnGhost, linkCls, kpiStrip, Kpi } from "@/components/ui";

export const metadata = { title: "My follow-ups" };
export const dynamic = "force-dynamic";

type Q = { id: number; lead_no: string; full_name: string; phone: string | null; programme: string | null; stage: string; temperature: string | null; score: number;
  next_follow_up_at: string | null; last_contact_at: string | null; attempts: number; owner_id: string | null; bucket: "overdue" | "today" | "new" | "upcoming" };
const BUCKETS: [Q["bucket"], string, string][] = [
  ["overdue", "Overdue", "The follow-up date has passed. Call these first."],
  ["today", "Today", "Planned for today."],
  ["new", "New, not contacted yet", "Assigned to you and never contacted. Speed matters: call within the hour."],
  ["upcoming", "Next 7 days", "Coming up."],
];

// The counsellor's day: overdue first, then today, then new enquiries never contacted, then the week ahead (adm.queue, 1041).
export default async function Queue({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const ctx = await requireCounsellor();
  const all = ctx.isHead && (await searchParams).all === "1";
  const [{ data }, people] = await Promise.all([loose(ctx.db).rpc("queue", { p_org: ctx.org.id, p_all: all }), all ? peopleOf(ctx) : Promise.resolve([])]);
  const rows = (data ?? []) as Q[];
  const names = new Map(people.map((p) => [p.user_id, p.name]));
  const count = (b: string) => rows.filter((r) => r.bucket === b).length;
  return (
    <div>
      <PageHeader title={all ? "Everyone's follow-ups" : "My follow-ups"} sub="Open enquiries with something due. Log each call on the enquiry page and set the next date.">
        {ctx.isHead && <Link href={all ? "/queue" : "/queue?all=1"} className={btnGhost}>{all ? "Only mine" : "Everyone's"}</Link>}
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Overdue" value={count("overdue")} />
        <Kpi label="Today" value={count("today")} />
        <Kpi label="New" value={count("new")} />
        <Kpi label="Next 7 days" value={count("upcoming")} />
      </div>
      <div className="space-y-4">
        {BUCKETS.map(([b, title, desc]) => {
          const list = rows.filter((r) => r.bucket === b);
          if (!list.length && b !== "overdue") return null;
          return (
            <Section key={b} title={title} desc={desc} flush>
              {list.length ? (
                <Table head={[{ label: "Enquiry" }, { label: "Programme" }, { label: "Stage" }, ...(all ? [{ label: "Counsellor" }] : []), { label: b === "new" ? "Calls" : "Due" }, { label: "Score", right: true }]}>
                  {list.map((r) => (
                    <tr key={r.id}>
                      <td className={td}><Link href={`/leads/${r.id}`} className={linkCls}>{r.full_name}</Link><span className="block text-[12.5px] text-cx-muted">{r.lead_no} · {phoneText(r.phone)}</span></td>
                      <td className={td}>{r.programme ?? <span className="text-cx-faint">Not decided</span>}</td>
                      <td className={td}>{STAGE_NAME[r.stage] ?? r.stage}{r.temperature && <span className="block text-[12.5px] capitalize text-cx-muted">{r.temperature}</span>}</td>
                      {all && <td className={td}>{r.owner_id ? names.get(r.owner_id) ?? "Former staff" : "Unassigned"}</td>}
                      <td className={`${td} whitespace-nowrap ${b === "overdue" ? "text-cx-bad" : ""}`}>{b === "new" ? `${r.attempts} so far` : when(r.next_follow_up_at)}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.score}</td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty>Nothing overdue. Well done.</Empty>}
            </Section>
          );
        })}
        {!rows.length && <p className="text-[13.5px] text-cx-muted">Nothing due in the next 7 days. <Link href="/leads?owner=me" className={linkCls}>See all your enquiries</Link></p>}
      </div>
    </div>
  );
}
