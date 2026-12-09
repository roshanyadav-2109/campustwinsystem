import Link from "next/link";
import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { employmentLabel } from "@/lib/format";
import { PageHeader, Section, Empty, Kpi, kpiStrip, Table, td, Status, linkCls } from "@/components/ui";

export const metadata = { title: "Group" };

type Payroll = { runs: number; draft: number; in_progress: number; approved: number; paid: number; employees: number; gross: number; net: number };
type Campus = {
  member_org: string; label: string; name: string; head_office: boolean; org_id: string | null; can_open: boolean;
  headcount: number; on_notice: number; joiners: number; leavers: number; on_leave_today: number;
  by_type: Record<string, number>; by_category: Record<string, number>; payroll: Payroll | null;
};
type Overview = { group: { id: number; name: string; owner: string }; today: string; month: string; campuses: Campus[] };

const CATEGORY: Record<string, string> = { teaching: "Teaching", non_teaching: "Non-teaching", admin: "Admin", support: "Support", not_set: "Not set" };
const inr = (n: number) => Number(n).toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const num = "text-right tabular-nums";

function stage(p: Payroll | null): { tone: "ok" | "warn" | "off"; text: string } {
  if (!p || p.runs === 0) return { tone: "off", text: "Not started" };
  if (p.paid === p.runs) return { tone: "ok", text: "Paid" };
  if (p.paid + p.approved === p.runs) return { tone: "warn", text: p.paid ? "Partly paid" : "Approved" };
  if (p.draft === p.runs) return { tone: "warn", text: "Draft" };
  return { tone: "warn", text: "In progress" };
}

// Head office view (0877): every campus of the trust group at a glance, read only. Work stays campus by campus.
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
  const types = [...new Set(rows.flatMap((c) => Object.keys(c.by_type)))].sort();
  const cats = Object.keys(CATEGORY).filter((k) => rows.some((c) => c.by_category[k]));
  const sum = (f: (c: Campus) => number) => rows.reduce((s, c) => s + (Number(f(c)) || 0), 0);
  const paidCampuses = rows.filter((c) => stage(c.payroll).text === "Paid").length;
  const monthName = new Date(`${o.month}T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const name = (c: Campus) => (
    <>
      {c.can_open && c.org_id ? <a href={`/go?org=${c.org_id}`} className={linkCls}>{c.label}</a> : <span className="text-cx-text">{c.label}</span>}
      {c.head_office && <span className="ml-1.5 text-[12px] text-cx-muted">head office</span>}
    </>
  );

  return (
    <>
      <PageHeader title="Group" sub={`${o.group.owner}: ${o.group.name}. Figures here are read only. Group heads are admins of every campus: open a campus to manage it.`}>
        {ctx.groups.length > 1 && ctx.groups.map((g) => (
          <Link key={g.id} href={`/group?g=${g.id}`} className={g.id === group.id ? "text-[13px] font-medium text-cx-text" : `text-[13px] ${linkCls}`}>{g.name}</Link>
        ))}
      </PageHeader>

      <div className={kpiStrip}>
        <Kpi label="Headcount" value={sum((c) => c.headcount)} sub={`${rows.length} organisations`} />
        <Kpi label="Joined this month" value={sum((c) => c.joiners)} />
        <Kpi label="Leaving this month" value={sum((c) => c.leavers)} />
        <Kpi label="On leave today" value={sum((c) => c.on_leave_today)} />
        <Kpi label={`Payroll paid, ${monthName}`} value={`${paidCampuses} of ${rows.length}`} />
        <Kpi label="Net pay this month" value={inr(sum((c) => c.payroll?.net ?? 0))} />
      </div>

      <div className="space-y-4">
        <Section title="People" desc="Current staff (active and on notice) by employment type and staff category." flush>
          <Table head={[{ label: "Campus" }, { label: "Headcount", right: true }, ...types.map((t) => ({ label: employmentLabel(t), right: true })),
            ...cats.map((k) => ({ label: CATEGORY[k], right: true })), { label: "Joined", right: true }, { label: "Leaving", right: true },
            { label: "On notice", right: true }, { label: "On leave today", right: true }]}>
            {rows.map((c) => (
              <tr key={c.member_org}>
                <td className={td}>{name(c)}</td>
                <td className={`${td} ${num} text-cx-text`}>{c.headcount}</td>
                {types.map((t) => <td key={t} className={`${td} ${num}`}>{c.by_type[t] ?? 0}</td>)}
                {cats.map((k) => <td key={k} className={`${td} ${num}`}>{c.by_category[k] ?? 0}</td>)}
                <td className={`${td} ${num}`}>{c.joiners}</td>
                <td className={`${td} ${num}`}>{c.leavers}</td>
                <td className={`${td} ${num}`}>{c.on_notice}</td>
                <td className={`${td} ${num}`}>{c.on_leave_today}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td className={`${td} text-cx-text`}>Total</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.headcount)}</td>
              {types.map((t) => <td key={t} className={`${td} ${num} text-cx-text`}>{sum((c) => c.by_type[t] ?? 0)}</td>)}
              {cats.map((k) => <td key={k} className={`${td} ${num} text-cx-text`}>{sum((c) => c.by_category[k] ?? 0)}</td>)}
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.joiners)}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.leavers)}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.on_notice)}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.on_leave_today)}</td>
            </tr>
          </Table>
        </Section>

        <Section title={`Payroll, ${monthName}`} desc="Runs of the month (reversed and projected runs left out)." flush>
          <Table head={[{ label: "Campus" }, { label: "Status" }, { label: "Runs", right: true }, { label: "Employees paid", right: true },
            { label: "Gross", right: true }, { label: "Net", right: true }]}>
            {rows.map((c) => {
              const s = stage(c.payroll);
              return (
                <tr key={c.member_org}>
                  <td className={td}>{name(c)}</td>
                  <td className={td}><Status tone={s.tone}>{s.text}</Status></td>
                  <td className={`${td} ${num}`}>{c.payroll?.runs ?? 0}</td>
                  <td className={`${td} ${num}`}>{c.payroll?.employees ?? 0}</td>
                  <td className={`${td} ${num}`}>{inr(c.payroll?.gross ?? 0)}</td>
                  <td className={`${td} ${num}`}>{inr(c.payroll?.net ?? 0)}</td>
                </tr>
              );
            })}
            <tr className="font-medium">
              <td className={`${td} text-cx-text`}>Total</td>
              <td className={td}>{paidCampuses} of {rows.length} paid</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.payroll?.runs ?? 0)}</td>
              <td className={`${td} ${num} text-cx-text`}>{sum((c) => c.payroll?.employees ?? 0)}</td>
              <td className={`${td} ${num} text-cx-text`}>{inr(sum((c) => c.payroll?.gross ?? 0))}</td>
              <td className={`${td} ${num} text-cx-text`}>{inr(sum((c) => c.payroll?.net ?? 0))}</td>
            </tr>
          </Table>
        </Section>

        {missing.length > 0 && (
          <p className="text-[13px] text-cx-muted">
            Not linked yet: {missing.map((c) => c.label).join(", ")}.
            {(ctx.isOwner || ctx.isHrHead) && <> <Link href="/settings/campuses" className={linkCls}>Link them in Campus links</Link></>}
          </p>
        )}
      </div>
    </>
  );
}
