import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Kpi, kpiStrip, Table, td, linkCls } from "@/components/ui";

export const metadata = { title: "Group" };

type Campus = {
  member_org: string; label: string; name: string; head_office: boolean; org_id: string | null; can_open: boolean;
  open: number; overdue: number; unassigned: number; high: number; breached_week: number;
  created_week: number; closed_week: number; created_last_week: number; closed_last_week: number;
};
type Category = { name: string; created: number; open: number; campuses: number };
type Overview = { group: { id: number; name: string; owner: string }; week_from: string; campuses: Campus[]; categories: Category[] };

const num = "text-right tabular-nums";
const COLS: { key: keyof Campus; label: string; bad?: boolean }[] = [
  { key: "open", label: "Open" },
  { key: "overdue", label: "Overdue", bad: true },
  { key: "breached_week", label: "SLA breaches this week", bad: true },
  { key: "unassigned", label: "Unassigned" },
  { key: "high", label: "High and urgent" },
  { key: "created_week", label: "Created this week" },
  { key: "closed_week", label: "Closed this week" },
  { key: "created_last_week", label: "Created last week" },
  { key: "closed_last_week", label: "Closed last week" },
];

// Head office view (0878): every campus help desk of the trust group at a glance, read only. Work stays campus by campus.
export default async function GroupPage({ searchParams }: { searchParams: Promise<{ g?: string }> }) {
  const ctx = await getCtx();
  if (!ctx.groups.length) redirect("/home");
  const want = Number((await searchParams).g);
  const group = ctx.groups.find((g) => g.id === want) ?? ctx.groups[0];
  const { data } = await loose(ctx.db).rpc("group_overview", { p_group: group.id });
  const o = data as Overview | null;
  if (!o) {
    return (
      <>
        <PageHeader title="Group" />
        <Section><Empty>This group&apos;s figures are not open to you. Ask the head office to give you access in its Group settings.</Empty></Section>
      </>
    );
  }

  const rows = o.campuses.filter((c) => c.org_id);
  const missing = o.campuses.filter((c) => !c.org_id && !c.head_office);
  const sum = (k: keyof Campus) => rows.reduce((s, c) => s + (Number(c[k]) || 0), 0);
  const weekFrom = new Date(`${o.week_from}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <>
      <PageHeader title="Group" sub={`${o.group.owner}: ${o.group.name}. Figures here are read only. Group heads are admins of every campus: open a campus to manage it. Week from Monday ${weekFrom}.`}>
        {ctx.groups.length > 1 && ctx.groups.map((g) => (
          <Link key={g.id} href={`/group?g=${g.id}`} className={g.id === group.id ? "text-[13px] font-medium text-cx-text" : `text-[13px] ${linkCls}`}>{g.name}</Link>
        ))}
      </PageHeader>

      <div className={kpiStrip}>
        <Kpi label="Open" value={sum("open")} sub={`${rows.length} help desks`} />
        <Kpi label="Overdue" value={sum("overdue")} />
        <Kpi label="SLA breaches this week" value={sum("breached_week")} />
        <Kpi label="Created this week" value={sum("created_week")} sub={`${sum("created_last_week")} last week`} />
        <Kpi label="Closed this week" value={sum("closed_week")} sub={`${sum("closed_last_week")} last week`} />
      </div>

      <div className="space-y-4">
        <Section title="Campuses" desc="Merged tickets left out. Overdue: past the time to respond or to resolve." flush>
          <Table head={[{ label: "Campus" }, ...COLS.map((c) => ({ label: c.label, right: true }))]}>
            {rows.map((c) => (
              <tr key={c.member_org}>
                <td className={td}>
                  {c.can_open && c.org_id ? <a href={`/go?org=${c.org_id}`} className={linkCls}>{c.label}</a> : <span className="text-cx-text">{c.label}</span>}
                  {c.head_office && <span className="ml-1.5 text-[12px] text-cx-muted">head office</span>}
                </td>
                {COLS.map((k) => <td key={k.key} className={`${td} ${num} ${k.bad && Number(c[k.key]) > 0 ? "text-cx-bad" : ""}`}>{c[k.key] as number}</td>)}
              </tr>
            ))}
            <tr className="font-medium">
              <td className={`${td} text-cx-text`}>Total</td>
              {COLS.map((k) => <td key={k.key} className={`${td} ${num} text-cx-text`}>{sum(k.key)}</td>)}
            </tr>
          </Table>
        </Section>

        <Section title="Top categories" desc="Tickets created in the last 30 days, across the group, by category name. Confidential tickets are not shown here." flush>
          {o.categories.length === 0 ? <Empty>No tickets in the last 30 days.</Empty> : (
            <Table head={[{ label: "Category" }, { label: "Created", right: true }, { label: "Still open", right: true }, { label: "Campuses", right: true }]}>
              {o.categories.map((c) => (
                <tr key={c.name}>
                  <td className={`${td} text-cx-text`}>{c.name}</td>
                  <td className={`${td} ${num}`}>{c.created}</td>
                  <td className={`${td} ${num}`}>{c.open}</td>
                  <td className={`${td} ${num}`}>{c.campuses}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>

        {missing.length > 0 && (
          <p className="text-[13px] text-cx-muted">
            Not linked yet: {missing.map((c) => c.label).join(", ")}.
            {(ctx.isAdmin || ctx.isOwner) && <> <Link href="/settings/campuses" className={linkCls}>Link them in Campus links</Link></>}
          </p>
        )}
      </div>
    </>
  );
}
