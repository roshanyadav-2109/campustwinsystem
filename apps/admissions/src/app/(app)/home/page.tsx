import Link from "next/link";
import { getCtx } from "@/lib/context";
import { loose } from "@/lib/loose";
import { todayIST } from "@/lib/format";
import { programmesOf } from "@/lib/data";
import { funnelOf, reached } from "@/lib/funnel";
import { STAGE_NAME } from "@/lib/leads";
import { Bars } from "@/components/bars";
import { PageHeader, Section, Kpi, kpiStrip, btnPrimary, btnGhost, linkCls } from "@/components/ui";

export const metadata = { title: "Home" };
export const dynamic = "force-dynamic";

// The admissions office's start page: this cycle's numbers, the funnel, and what to do next.
export default async function Home() {
  const ctx = await getCtx();
  const [f, programmes, tasks, review] = await Promise.all([
    funnelOf(ctx), programmesOf(ctx),
    ctx.isCounsellor ? loose(ctx.db).rpc("my_tasks", { p_org: ctx.org.id, p_all: false }) : Promise.resolve({ data: [] }),
    ctx.isHead ? loose(ctx.db).from("feed_intake").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("status", "new") : Promise.resolve({ count: 0 }),
  ]);
  const endOfToday = new Date(`${todayIST()}T23:59:59+05:30`).getTime();
  const tasksToday = ((tasks.data ?? []) as { due_at: string }[]).filter((t) => new Date(t.due_at).getTime() <= endOfToday).length;
  const toReview = Number(review.count ?? 0);
  const steps = ctx.isHead ? [
    { done: programmes.length > 0, text: "Add the programmes you admit to", href: "/setup/programmes" },
    { done: !!f?.cycle, text: "Set the current admission cycle", href: "/settings/institution" },
    { done: (f?.counsellors ?? []).some((c) => c.user_id), text: "Give counsellors their roles (position accounts)", href: "/settings/team" },
    { done: (f?.total ?? 0) > 0, text: "Put the enquiry form on your website, or import a list", href: "/setup/form" },
  ] : [];
  const open = steps.filter((s) => !s.done);
  const funnelRows = f ? ["new", "contacted", "interested", "visited", "applied", "admitted"].map((s) => ({ label: STAGE_NAME[s], value: reached(f, s) })) : [];
  return (
    <div>
      <PageHeader title={ctx.brand.name} sub={f?.cycle ? `Admission cycle ${f.cycle}` : "Admissions"}>
        {ctx.isCounsellor && <Link href="/leads/new" className={btnPrimary}>New enquiry</Link>}
        {ctx.isCounsellor && <Link href="/queue" className={btnGhost}>My follow-ups</Link>}
      </PageHeader>
      {open.length > 0 && (
        <Section title="Getting started">
          <ol className="space-y-2 text-[13.5px]">
            {steps.map((s) => (
              <li key={s.href} className="flex items-center gap-2">
                <span aria-hidden="true" className={`inline-block h-4 w-4 rounded-full border ${s.done ? "border-[#2563eb] bg-[#2563eb]" : "border-cx-line-strong"}`} />
                {s.done ? <span className="text-cx-muted line-through">{s.text}</span> : <Link href={s.href} className={linkCls}>{s.text}</Link>}
              </li>
            ))}
          </ol>
        </Section>
      )}
      {f && (
        <div className={`${open.length ? "mt-4 " : ""}${kpiStrip}`}>
          <Kpi label="Enquiries this cycle" value={f.total.toLocaleString("en-IN")} />
          <Kpi label="New today" value={f.today} />
          <Kpi label="Follow-ups overdue" value={f.overdue} />
          {ctx.isHead && <Kpi label="Not assigned" value={f.unassigned} />}
          {ctx.isCounsellor && <Link href="/tasks" className="block hover:bg-cx-raised"><Kpi label="My tasks due today" value={tasksToday} /></Link>}
          {ctx.isHead && <Link href="/leads/feeds" className="block hover:bg-cx-raised"><Kpi label="Leads from other sites to check" value={toReview} /></Link>}
          <Kpi label="Applied or further" value={reached(f, "applied")} />
        </div>
      )}
      {f && f.total > 0 && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Section title="From enquiry to admission" desc="Enquiries that reached each stage or went further.">
            <Bars rows={funnelRows} />
          </Section>
          <Section title="Where enquiries come from">
            <Bars rows={f.sources.slice(0, 6).map((s) => ({ label: s.name, value: s.leads }))} />
            <p className="mt-4 text-[13px]"><Link href="/reports" className={linkCls}>Full report</Link></p>
          </Section>
        </div>
      )}
    </div>
  );
}
