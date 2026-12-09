import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { inrShort } from "@/lib/format";
import { PageHeader, Section, Empty, Kpi, kpiStrip, Table, td, linkCls } from "@/components/ui";

export const metadata = { title: "Group" };

type Campus = {
  member_org: string; label: string; name: string; head_office: boolean; org_id: string | null; can_open: boolean;
  students: number; eligible: number; registered: number; placed: number; placed_pct: number | null; offers: number;
  median_ctc: number | null; highest_ctc: number | null; companies: number;
};
type Overview = {
  group: { id: number; name: string; owner: string }; batch: number;
  total: { median_ctc: number | null; highest_ctc: number | null; companies: number };
  campuses: Campus[];
};

const num = "text-right tabular-nums";
const ctc = (v: number | null) => (v == null ? "-" : inrShort(Math.round(v)));

// Head office view (0898): every campus's placement season of the trust group at a glance, read only.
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
  const eligible = sum((c) => c.eligible);
  const placed = sum((c) => c.placed);
  const name = (c: Campus) => (
    <>
      {c.can_open && c.org_id ? <a href={`/go?org=${c.org_id}`} className={linkCls}>{c.label}</a> : <span className="text-cx-text">{c.label}</span>}
      {c.head_office && <span className="ml-1.5 text-[12px] text-cx-muted">head office</span>}
    </>
  );

  return (
    <>
      <PageHeader title="Group" sub={`${o.group.owner}: ${o.group.name}. Batch of ${o.batch}. Read only; open a campus to work in it.`}>
        {ctx.groups.length > 1 && ctx.groups.map((g) => (
          <Link key={g.id} href={`/group?g=${g.id}`} className={g.id === group.id ? "text-[13px] font-medium text-cx-text" : `text-[13px] ${linkCls}`}>{g.name}</Link>
        ))}
      </PageHeader>

      <div className={kpiStrip}>
        <Kpi label="Students" value={sum((c) => c.students)} sub={`${rows.length} campuses`} />
        <Kpi label="Placed" value={placed} sub={eligible ? `${Math.round((100 * placed) / eligible)}% of eligible` : undefined} />
        <Kpi label="Offers" value={sum((c) => c.offers)} />
        <Kpi label="Median package" value={ctc(o.total.median_ctc)} />
        <Kpi label="Highest package" value={ctc(o.total.highest_ctc)} />
        <Kpi label="Companies" value={o.total.companies} sub="made offers" />
      </div>

      <div className="space-y-4">
        {rows.length > 0 && (
          <Section title="Placed by campus" desc="Share placed, by each campus's own rule (higher studies and opted out may be left out).">
            <ul className="space-y-2">
              {rows.map((c) => (
                <li key={c.member_org} className="grid grid-cols-[minmax(0,14rem)_1fr_auto] items-center gap-3 text-[13px]">
                  <span className="truncate">{name(c)}</span>
                  <span className="h-2.5 rounded-sm bg-cx-raised" role="img" aria-label={`${c.placed_pct ?? 0}% placed`}>
                    <span className="block h-full rounded-sm bg-cx-link" style={{ width: `${Math.min(100, Number(c.placed_pct ?? 0))}%` }} />
                  </span>
                  <span className="w-12 text-right tabular-nums text-cx-text">{c.placed_pct == null ? "-" : `${c.placed_pct}%`}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="Campuses" desc={`Batch of ${o.batch}. Eligible: active or placed. Registered: applied to at least one job. Packages: best accepted offer of each placed student.`} flush>
          <Table head={[{ label: "Campus" }, { label: "Students", right: true }, { label: "Eligible", right: true }, { label: "Registered", right: true },
            { label: "Placed", right: true }, { label: "Offers", right: true }, { label: "Median", right: true }, { label: "Highest", right: true },
            { label: "Companies", right: true }]}>
            {rows.map((c) => (
              <tr key={c.member_org}>
                <td className={td}>{name(c)}</td>
                <td className={`${td} ${num}`}>{c.students}</td>
                <td className={`${td} ${num}`}>{c.eligible}</td>
                <td className={`${td} ${num}`}>{c.registered}</td>
                <td className={`${td} ${num} text-cx-text`}>{c.placed}</td>
                <td className={`${td} ${num}`}>{c.offers}</td>
                <td className={`${td} ${num}`}>{ctc(c.median_ctc)}</td>
                <td className={`${td} ${num}`}>{ctc(c.highest_ctc)}</td>
                <td className={`${td} ${num}`}>{c.companies}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td className={`${td} text-cx-text`}>Total</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.students)}</td>
              <td className={`${td} ${num} text-cx-text`}>{eligible}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.registered)}</td>
              <td className={`${td} ${num} text-cx-text`}>{placed}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.offers)}</td>
              <td className={`${td} ${num} text-cx-text`}>{ctc(o.total.median_ctc)}</td>
              <td className={`${td} ${num} text-cx-text`}>{ctc(o.total.highest_ctc)}</td>
              <td className={`${td} ${num} text-cx-text`}>{o.total.companies}</td>
            </tr>
          </Table>
        </Section>

        {missing.length > 0 && (
          <p className="text-[13px] text-cx-muted">
            Not linked yet: {missing.map((c) => c.label).join(", ")}.
            {ctx.isHead && <> An admin links each campus to its placement cell in Campus links, under Settings in Eternity HR, Desk or Operations.</>}
          </p>
        )}
      </div>
    </>
  );
}
