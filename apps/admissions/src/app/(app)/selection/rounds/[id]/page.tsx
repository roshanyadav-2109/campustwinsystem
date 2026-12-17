import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { MERIT_PARTS, QUOTA, RESULT, ROUND_KIND, ROUND_STATUS, SEAT_CAT, type Round, type RoundEntry } from "@/lib/selection";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, Kpi, kpiStrip, inputBase, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { roundAction } from "../../actions";
import { offersFromRound } from "../../../offers/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Merit round" };

const FILTERS: [string, string][] = [["", "Everyone"], ["allotted", "Seat given"], ["waitlist", "Waiting list"], ["not_eligible", "Not eligible"]];

export default async function RoundPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ result?: string }> }) {
  const ctx = await requireOffice();
  const { id } = await params;
  const { result = "" } = await searchParams;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const db = loose(ctx.db);
  const { data } = await db.from("round").select("id, programme_id, quota, no, kind, status, computed_at, published_at, cutoffs").eq("org_id", ctx.org.id).eq("id", Number(id)).maybeSingle();
  const r = data as Round | null;
  if (!r) notFound();
  const [{ data: list }, programmes] = await Promise.all([db.rpc("round_list", { p_org: ctx.org.id, p_round: r.id }), programmesOf(ctx)]);
  const all = (list ?? []) as RoundEntry[];
  const shown = all.filter((e) => !result || e.result === result);
  const n = (s: string) => all.filter((e) => e.result === s).length;
  const prog = programmes.find((p) => p.id === r.programme_id)?.name ?? "A programme";
  const cut = Object.entries(r.cutoffs ?? {});
  return (
    <div className="space-y-4">
      <PageHeader title={`${prog}, round ${r.no}`} sub={`${QUOTA[r.quota] ?? r.quota} quota · ${ROUND_KIND[r.kind] ?? r.kind} · ${ROUND_STATUS[r.status]}${r.computed_at ? ` · list made ${when(r.computed_at)}` : ""}${r.published_at ? ` · published ${when(r.published_at)}` : ""}`}>
        <Link href="/selection/rounds" className={btnGhost}>All rounds</Link>
        <a href={`/selection/rounds/${r.id}/csv`} className={btnGhost}>Download list (CSV)</a>
      </PageHeader>
      <div className={kpiStrip}>
        <Kpi label="Ranked" value={all.length - n("not_eligible")} />
        <Kpi label="Seat given" value={n("allotted")} />
        <Kpi label="Waiting list" value={n("waitlist")} />
        <Kpi label="Not eligible" value={n("not_eligible")} />
      </div>
      {ctx.isHead && (
        <Section title="This round">
          <div className="flex flex-wrap items-start gap-3">
            {r.status === "draft" && (
              <ActionForm action={roundAction}><input type="hidden" name="round" value={r.id} /><input type="hidden" name="what" value="compute" /><Submit className={btnGhost} pending="Making the list">Make the list again</Submit></ActionForm>
            )}
            {r.status === "draft" && (
              <ActionForm action={roundAction}><input type="hidden" name="round" value={r.id} /><input type="hidden" name="what" value="publish" />
                <ConfirmSubmit message="Publish this list? Applicants will see their result and it cannot be made again." className={btnPrimary}>Publish</ConfirmSubmit></ActionForm>
            )}
            {r.status === "published" && n("allotted") > 0 && (
              <ActionForm action={offersFromRound} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="round" value={r.id} />
                <div><label htmlFor="exp" className={labelCls}>Accept by</label><input id="exp" name="expires_on" type="date" className={`${inputCls} w-44`} /></div>
                <ConfirmSubmit message="Make an offer to every applicant given a seat in this round who has no offer yet?" className={btnPrimary} pending="Making offers">Make offers to everyone allotted</ConfirmSubmit>
              </ActionForm>
            )}
            {r.status === "published" && (
              <ActionForm action={roundAction}><input type="hidden" name="round" value={r.id} /><input type="hidden" name="what" value="close" />
                <ConfirmSubmit message="Close this round? No more changes can be made to it." className={btnGhost}>Close round</ConfirmSubmit></ActionForm>
            )}
            {r.status === "draft" && (
              <ActionForm action={roundAction}><input type="hidden" name="round" value={r.id} /><input type="hidden" name="what" value="delete" />
                <ConfirmSubmit message="Delete this draft round?" className={btnQuiet}>Delete draft</ConfirmSubmit></ActionForm>
            )}
          </div>
        </Section>
      )}
      {r.status !== "draft" && cut.length > 0 && (
        <Section title="Cut-offs" desc="The score of the last applicant given a seat, in each seat category." flush>
          <Table head={[{ label: "Seat category" }, { label: "Seats given", right: true }, { label: "Last score", right: true }, { label: "Last rank", right: true }]}>
            {cut.map(([c, v]) => (
              <tr key={c}><td className={td}>{SEAT_CAT[c] ?? c}</td><td className={`${td} text-right tabular-nums`}>{v.allotted}</td><td className={`${td} text-right tabular-nums`}>{v.last_score ?? ""}</td><td className={`${td} text-right tabular-nums`}>{v.last_rank ?? ""}</td></tr>
            ))}
          </Table>
        </Section>
      )}
      <form action={`/selection/rounds/${r.id}`} className="flex items-end gap-2">
        <div><label htmlFor="result" className="mb-1 block text-[12px] text-cx-muted">Show</label>
          <select id="result" name="result" defaultValue={result} className={inputBase}>{FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <button className={btnGhost}>Show</button>
      </form>
      <Section flush>
        {shown.length ? (
          <Table head={[{ label: "Rank", right: true }, { label: "In category", right: true }, { label: "Applicant" }, { label: "Category" }, { label: "Disability" }, { label: "Score", right: true }, { label: "Result" }, { label: "Seat category" }, { label: "Why" }]}>
            {shown.map((e) => (
              <tr key={e.entry_id} className="align-top">
                <td className={`${td} text-right tabular-nums`}>{e.rank ?? ""}</td>
                <td className={`${td} text-right tabular-nums`}>{e.category_rank ?? ""}</td>
                <td className={td}><Link href={`/applications/${e.application_id}`} className={linkCls}>{e.full_name}</Link><span className="block text-[12.5px] text-cx-muted">{e.app_no}</span></td>
                <td className={`${td} uppercase`}>{e.category ?? ""}</td>
                <td className={td}>{e.pwd ? "Yes" : ""}</td>
                <td className={`${td} text-right tabular-nums`}>{e.score ?? ""}
                  {e.parts && <span className="block text-[12px] text-cx-muted">{MERIT_PARTS.filter(([k]) => e.parts?.[k] != null).map(([k, l]) => `${l} ${e.parts![k]}`).join(" · ")}</span>}</td>
                <td className={td}>{RESULT[e.result] ?? e.result}{e.released ? " (seat given up)" : ""}</td>
                <td className={td}>{e.seat_category ? SEAT_CAT[e.seat_category] ?? e.seat_category : ""}</td>
                <td className={td}>{e.reason ?? ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{all.length ? "Nobody matches." : "The list is empty. Check the merit rule and that applications are sent and checked."}</Empty>}
      </Section>
    </div>
  );
}
