import { notFound } from "next/navigation";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { MERIT_PARTS, QUOTA, RESULT, ROUND_KIND, ROUND_STATUS, SEAT_CAT, type Round, type RoundEntry } from "@/lib/selection";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, Kpi, kpiStrip, inputCls, labelCls, btnPrimary, btnGhost, btnQuiet } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { Panel } from "@/components/panel";
import { Student } from "@/components/people";
import { FilterBox, Filters } from "@/components/dash/filter-box";
import { roundAction } from "../../actions";
import { offersFromRound } from "../../../offers/actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneRound } from "@/phone/selection/round";

export const dynamic = "force-dynamic";
export const metadata = { title: "Merit round" };

const FILTERS: [string, string][] = [["", "Everyone"], ["allotted", "Seat given"], ["waitlist", "Waiting list"], ["not_eligible", "Not eligible"]];
const TONE = { allotted: "ok", waitlist: "warn", not_eligible: "bad" } as const;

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
  const outcome = (e: RoundEntry) => <Chip tone={TONE[e.result as keyof typeof TONE] ?? "off"}>{RESULT[e.result] ?? e.result}</Chip>;
  const phone = await onPhone();
  const filters = (
    <Filters>
      <FilterBox name="result" label="Show" icon="pulse" value={result} options={FILTERS} />
    </Filters>
  );
  const none = all.length ? "Nobody matches" : "The list is empty. Check the merit rule and that applications are sent and checked.";
  return (
    <div>
      <PageHeader title={`${prog}, round ${r.no}`} sub={`${QUOTA[r.quota] ?? r.quota} quota, ${(ROUND_KIND[r.kind] ?? r.kind).toLowerCase()}${r.published_at ? `, published ${when(r.published_at)}` : r.computed_at ? `, made ${when(r.computed_at)}` : ""}`} back={{ href: "/selection/rounds", label: "All rounds" }}>
        <Chip tone={r.status === "published" ? "ok" : r.status === "draft" ? "warn" : "off"}>{ROUND_STATUS[r.status]}</Chip>
        <a href={`/selection/rounds/${r.id}/csv`} className={btnGhost}>Export</a>
        {ctx.isHead && r.status === "draft" && (
          <>
            <ActionForm action={roundAction}><input type="hidden" name="round" value={r.id} /><input type="hidden" name="what" value="delete" />
              <ConfirmSubmit message="Delete this draft round?" className={btnQuiet}>Delete draft</ConfirmSubmit></ActionForm>
            <ActionForm action={roundAction}><input type="hidden" name="round" value={r.id} /><input type="hidden" name="what" value="compute" /><Submit className={btnGhost} pending="Making the list">Make the list again</Submit></ActionForm>
            <ActionForm action={roundAction}><input type="hidden" name="round" value={r.id} /><input type="hidden" name="what" value="publish" />
              <ConfirmSubmit message="Publish this list? Applicants will see their result and it cannot be made again." className={btnPrimary}>Publish</ConfirmSubmit></ActionForm>
          </>
        )}
        {ctx.isHead && r.status === "published" && (
          <ActionForm action={roundAction}><input type="hidden" name="round" value={r.id} /><input type="hidden" name="what" value="close" />
            <ConfirmSubmit message="Close this round? No more changes can be made to it." className={btnGhost}>Close round</ConfirmSubmit></ActionForm>
        )}
        {ctx.isHead && r.status === "published" && n("allotted") > 0 && (
          <Panel button="Make offers" title="Make offers" className={btnPrimary}>
            <ActionForm action={offersFromRound} className="space-y-3">
              <input type="hidden" name="round" value={r.id} />
              <div><label htmlFor="exp" className={labelCls}>Accept by</label><input id="exp" name="expires_on" type="date" className={inputCls} /></div>
              <ConfirmSubmit message="Make an offer to every applicant given a seat in this round who has no offer yet?" className={btnPrimary} pending="Making offers">Make offers to everyone allotted</ConfirmSubmit>
            </ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone ? <PhoneRound base={`/selection/rounds/${r.id}`} counts={{ ranked: all.length - n("not_eligible"), allotted: n("allotted"), waitlist: n("waitlist"), not_eligible: n("not_eligible") }} filters={filters} shown={shown} outcome={outcome} cut={r.status !== "draft" ? cut : []} empty={none} /> : <>
      <div className={kpiStrip}>
        <Kpi label="Ranked" value={all.length - n("not_eligible")} />
        <Kpi label="Seat given" ink="green" value={n("allotted")} />
        <Kpi label="Waiting list" ink="amber" value={n("waitlist")} />
        <Kpi label="Not eligible" ink="red" value={n("not_eligible")} />
      </div>
      {r.status !== "draft" && cut.length > 0 && (
        <Section title="Cut-offs" flush className="mb-4">
          <Table head={[{ label: "Seat category" }, { label: "Seats given", right: true }, { label: "Last score", right: true }, { label: "Last rank", right: true }]}>
            {cut.map(([c, v]) => (
              <tr key={c}><td className={`${td} font-medium`}>{SEAT_CAT[c] ?? c}</td><td className={`${td} text-right tabular-nums`}>{v.allotted}</td><td className={`${td} text-right tabular-nums`}>{v.last_score ?? ""}</td><td className={`${td} text-right tabular-nums`}>{v.last_rank ?? ""}</td></tr>
            ))}
          </Table>
        </Section>
      )}
      {filters}
      <Section flush className="pt-4">
        {shown.length ? (
          <Table head={[{ label: "Rank", width: "56px" }, { label: "Applicant" }, { label: "Score", right: true, hide: true }, { label: "Result" }, { label: "Category", hide: true }, { label: "Seat category", hide: true }, { label: "Why", hide: true }]}>
            {shown.map((e) => (
              <tr key={e.entry_id}>
                <td className={`${td} font-semibold tabular-nums`}>{e.rank ?? ""}</td>
                <td className={td}><Student href={`/applications/${e.application_id}`} name={e.full_name} small={e.app_no} /></td>
                <td className={`${tdHide} text-right tabular-nums`}><span className="font-semibold">{e.score ?? ""}</span>
                  {e.parts && <span className="block text-[12px] text-cx-muted">{MERIT_PARTS.filter(([k]) => e.parts?.[k] != null).map(([k, l]) => `${l} ${e.parts![k]}`).join(", ")}</span>}</td>
                <td className={td}>{outcome(e)}{e.released && <span className="mt-1 block text-[12px] text-cx-muted">Seat given up</span>}</td>
                <td className={tdHide}><span className="uppercase">{e.category ?? ""}</span>{e.category_rank != null && <span className="ml-1.5 text-cx-muted">rank {e.category_rank}</span>}{e.pwd && <span className="block text-[12px] text-cx-muted">Disability</span>}</td>
                <td className={tdHide}>{e.seat_category ? SEAT_CAT[e.seat_category] ?? e.seat_category : ""}</td>
                <td className={tdHide}>{e.reason ?? ""}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{none}</Empty>}
      </Section>
      </>}
    </div>
  );
}
