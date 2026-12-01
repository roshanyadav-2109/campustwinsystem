import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { saveEngagement } from "../../engage-actions";

export const metadata = { title: "Engagement" };

type Row = { member_id: number; full_name: string; batch_year: number | null; events: number; mentoring: number; donations: number; jobs: number; profile_pct: number; score: number };

export default async function Engagement({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { db, org, isOfficeAdmin } = await requireOffice();
  const page = Math.max(0, Math.trunc(Number((await searchParams).page ?? 0)) || 0);
  const l = loose(db);
  const [{ data: sum }, { data: rows }, { data: s }] = await Promise.all([
    l.rpc("engagement_summary", { p_org: org.id }),
    l.rpc("engagement_scores", { p_org: org.id, p_offset: page * 100 }),
    l.from("engagement_setting").select("*").eq("org_id", org.id).maybeSingle(),
  ]);
  const list = (rows ?? []) as Row[];
  const w = { w_event: 5, w_mentor: 10, w_donation: 10, w_job: 5, w_profile: 20, window_months: 12, leaderboard_on: false, ...(s ?? {}) };
  return (
    <div className="space-y-4">
      <PageHeader title="Engagement" sub="A simple score per alumnus from events attended, mentoring, giving, jobs posted and profile completeness. Each count is capped so no one person dominates." />
      {sum && (
        <div className={kpiStrip}>
          <Kpi label="Verified alumni" value={sum.alumni} /><Kpi label="Took part in something" value={sum.engaged} sub={sum.engaged_pct != null ? `${sum.engaged_pct}% in ${sum.window_months} months` : undefined} />
          <Kpi label="Average score" value={sum.avg_score} sub={`profiles ${sum.avg_profile_pct}% complete`} /><Kpi label="High (50+)" value={sum.bands.high} sub={`${sum.bands.medium} medium, ${sum.bands.low} low`} /><Kpi label="No activity" value={sum.bands.none} />
        </div>
      )}
      <Section title="Scores" flush>
        {list.length ? (
          <Table head={[{ label: "Alumnus" }, { label: "Batch" }, { label: "Events", right: true }, { label: "Mentoring", right: true }, { label: "Gifts", right: true }, { label: "Jobs", right: true }, { label: "Profile", right: true }, { label: "Score", right: true }]}>
            {list.map((r) => (
              <tr key={r.member_id}><td className={td}><Link href={`/office/alumni/${r.member_id}`} className={linkCls}>{r.full_name}</Link></td><td className={td}>{r.batch_year}</td><td className={`${td} text-right tabular-nums`}>{r.events}</td><td className={`${td} text-right tabular-nums`}>{r.mentoring}</td>
                <td className={`${td} text-right tabular-nums`}>{r.donations}</td><td className={`${td} text-right tabular-nums`}>{r.jobs}</td><td className={`${td} text-right tabular-nums`}>{r.profile_pct}%</td><td className={`${td} text-right font-semibold tabular-nums`}>{r.score}</td></tr>
            ))}
          </Table>
        ) : <Empty>No verified alumni yet.</Empty>}
        <div className="flex justify-between border-t border-cx-line px-5 py-3 text-[13px]">
          {page > 0 ? <Link href={`/office/engagement?page=${page - 1}`} className={linkCls}>Previous 100</Link> : <span />}
          {list.length === 100 && <Link href={`/office/engagement?page=${page + 1}`} className={linkCls}>Next 100</Link>}
        </div>
      </Section>
      {isOfficeAdmin && (
        <Section title="Weights" desc="Points per activity. Events up to 10, mentoring pairs up to 3, gifts up to 5, jobs up to 3 count; profile completeness gives up to its weight.">
          <ActionForm action={saveEngagement} className="grid gap-3 md:grid-cols-6">
            {([["w_event", "Event attended"], ["w_mentor", "Mentoring pair"], ["w_donation", "Gift"], ["w_job", "Job posted"], ["w_profile", "Full profile"], ["months", "Months counted"]] as const).map(([k, label]) => (
              <div key={k}><label htmlFor={k} className={labelCls}>{label}</label><input id={k} name={k} type="number" min={0} max={k === "months" ? 60 : 100} defaultValue={k === "months" ? w.window_months : (w as Record<string, number>)[k]} className={inputCls} /></div>
            ))}
            <label className="flex items-center gap-2 text-[13.5px] md:col-span-4"><input type="checkbox" name="leaderboard" defaultChecked={w.leaderboard_on} /> Show a top-20 leaderboard to alumni. Only people who opt in under My privacy appear on it.</label>
            <div className="md:col-span-2"><Submit className={btnPrimary}>Save</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
