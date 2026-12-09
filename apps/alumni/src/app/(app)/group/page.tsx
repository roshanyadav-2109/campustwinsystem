import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Kpi, kpiStrip, Table, td, linkCls } from "@/components/ui";

export const metadata = { title: "Group" };

type Campus = {
  member_org: string; label: string; name: string; head_office: boolean; org_id: string | null; can_open: boolean;
  verified: number; pending: number; active: number; events: number; giving: number; gifts: number; donors: number; jobs: number;
};
type Overview = { group: { id: number; name: string; owner: string }; fy_start: string; campuses: Campus[] };

const inr = (n: number) => Number(n).toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const num = "text-right tabular-nums";
const pct = (a: number, b: number) => (b > 0 ? Math.round((100 * a) / b) : 0);

// Head office view (0898): every campus's alumni network of the trust group at a glance, read only.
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
        <Section><Empty>This group&apos;s figures are not open to you. Ask the head office for a group role.</Empty></Section>
      </>
    );
  }

  const rows = o.campuses.filter((c) => c.org_id);
  const missing = o.campuses.filter((c) => !c.org_id);
  const sum = (f: (c: Campus) => number) => rows.reduce((s, c) => s + (Number(f(c)) || 0), 0);
  const fy = new Date(`${o.fy_start}T00:00:00`).getFullYear();
  const fyName = `${fy}-${String(fy + 1).slice(2)}`;
  const most = Math.max(1, ...rows.map((c) => c.verified));
  const name = (c: Campus) => (
    <>
      {c.can_open && c.org_id ? <a href={`/go?org=${c.org_id}`} className={linkCls}>{c.label}</a> : <span className="text-cx-text">{c.label}</span>}
      {c.head_office && <span className="ml-1.5 text-[12px] text-cx-muted">head office</span>}
    </>
  );

  return (
    <>
      <PageHeader title="Group" sub={`${o.group.owner}: ${o.group.name}. Read only; open a campus to work in it.`}>
        {ctx.groups.length > 1 && ctx.groups.map((g) => (
          <Link key={g.id} href={`/group?g=${g.id}`} className={g.id === group.id ? "text-[13px] font-medium text-cx-text" : `text-[13px] ${linkCls}`}>{g.name}</Link>
        ))}
      </PageHeader>

      <div className={kpiStrip}>
        <Kpi label="Verified alumni" value={sum((c) => c.verified).toLocaleString("en-IN")} sub={`${rows.length} campuses`} />
        <Kpi label="Active" value={`${pct(sum((c) => c.active), sum((c) => c.verified))}%`} sub={`${sum((c) => c.active).toLocaleString("en-IN")} people`} />
        <Kpi label="Waiting for verification" value={sum((c) => c.pending)} />
        <Kpi label={`Events, ${fyName}`} value={sum((c) => c.events)} />
        <Kpi label={`Giving, ${fyName}`} value={inr(sum((c) => c.giving))} sub={`${sum((c) => c.donors)} donors`} />
        <Kpi label={`Jobs posted, ${fyName}`} value={sum((c) => c.jobs)} />
      </div>

      <div className="space-y-4">
        {rows.length > 0 && (
          <Section title="Verified alumni by campus">
            <ul className="space-y-2">
              {rows.map((c) => (
                <li key={c.member_org} className="grid grid-cols-[minmax(0,14rem)_1fr_auto] items-center gap-3 text-[13px]">
                  <span className="truncate">{name(c)}</span>
                  <span className="h-2.5 rounded-sm bg-cx-raised" role="img" aria-label={`${c.verified} verified`}>
                    <span className="block h-full rounded-sm bg-cx-link" style={{ width: `${Math.max(c.verified ? 1 : 0, (100 * c.verified) / most)}%` }} />
                  </span>
                  <span className="tabular-nums text-cx-text">{c.verified.toLocaleString("en-IN")}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="Campuses" desc={`Active: took part in an event, mentoring, giving or jobs in the office's engagement window. Events, giving and jobs: financial year ${fyName}.`} flush>
          <Table head={[{ label: "Campus" }, { label: "Verified", right: true }, { label: "Waiting", right: true }, { label: "Active", right: true },
            { label: "Events", right: true }, { label: "Giving", right: true }, { label: "Donors", right: true }, { label: "Jobs posted", right: true }]}>
            {rows.map((c) => (
              <tr key={c.member_org}>
                <td className={td}>{name(c)}</td>
                <td className={`${td} ${num} text-cx-text`}>{c.verified}</td>
                <td className={`${td} ${num}`}>{c.pending}</td>
                <td className={`${td} ${num}`}>{c.active} <span className="text-cx-muted">({pct(c.active, c.verified)}%)</span></td>
                <td className={`${td} ${num}`}>{c.events}</td>
                <td className={`${td} ${num}`}>{inr(c.giving)}</td>
                <td className={`${td} ${num}`}>{c.donors}</td>
                <td className={`${td} ${num}`}>{c.jobs}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td className={`${td} text-cx-text`}>Total</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.verified)}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.pending)}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.active)} <span className="text-cx-muted">({pct(sum((c) => c.active), sum((c) => c.verified))}%)</span></td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.events)}</td>
              <td className={`${td} ${num} text-cx-text`}>{inr(sum((c) => c.giving))}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.donors)}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.jobs)}</td>
            </tr>
          </Table>
        </Section>

        {missing.length > 0 && (
          <p className="text-[13px] text-cx-muted">
            Not linked yet: {missing.map((c) => c.label).join(", ")}.
            {(ctx.isOwner || ctx.isOfficeAdmin) && <> An admin links each campus to its alumni network in Campus links, under Settings in Eternity HR, Desk or Operations.</>}
          </p>
        )}
      </div>
    </>
  );
}
