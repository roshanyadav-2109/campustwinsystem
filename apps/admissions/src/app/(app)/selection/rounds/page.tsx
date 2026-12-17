import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { QUOTA, QUOTAS, ROUND_KIND, ROUND_STATUS, type Round } from "@/lib/selection";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, Empty, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { newRound } from "../actions";

export const metadata = { title: "Merit rounds" };
export const dynamic = "force-dynamic";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

export default async function Rounds() {
  const ctx = await requireOffice();
  const [{ data }, programmes] = await Promise.all([
    loose(ctx.db).from("round").select("id, programme_id, quota, no, kind, status, computed_at, published_at").eq("org_id", ctx.org.id).order("created_at", { ascending: false }).limit(200),
    programmesOf(ctx),
  ]);
  const rounds = (data ?? []) as Round[];
  const prog = (id: number) => programmes.find((p) => p.id === id)?.name ?? "A programme";
  return (
    <div className="max-w-[1040px] space-y-4">
      <PageHeader title="Merit rounds" sub="A round ranks the applicants of one programme and quota and gives seats in rank order. Check the list, then publish it." />
      <Section flush>
        {rounds.length ? (
          <Table head={[{ label: "Programme" }, { label: "Quota" }, { label: "Round", right: true }, { label: "Kind" }, { label: "Status" }, { label: "Made" }, { label: "Published" }]}>
            {rounds.map((r) => (
              <tr key={r.id}>
                <td className={td}><Link href={`/selection/rounds/${r.id}`} className={linkCls}>{prog(r.programme_id)}</Link></td>
                <td className={td}>{QUOTA[r.quota] ?? r.quota}</td>
                <td className={`${td} text-right tabular-nums`}>{r.no}</td>
                <td className={td}>{ROUND_KIND[r.kind] ?? r.kind}</td>
                <td className={td}>{ROUND_STATUS[r.status] ?? r.status}</td>
                <td className={td}>{when(r.computed_at)}</td>
                <td className={td}>{when(r.published_at)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No rounds yet.</Empty>}
      </Section>
      {ctx.isHead && (
        <Section title="New round" desc="The list is made as soon as the round is created. Set the programme's merit rule and seats first.">
          <ActionForm action={newRound} className="grid gap-3 sm:grid-cols-4">
            <div><label htmlFor="programme_id" className={labelCls}>Programme<Req /></label>
              <select id="programme_id" name="programme_id" required defaultValue="" className={inputCls}><option value="" disabled>Choose</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div><label htmlFor="quota" className={labelCls}>Quota<Req /></label>
              <select id="quota" name="quota" required defaultValue="institute" className={inputCls}>{QUOTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div><label htmlFor="kind" className={labelCls}>Kind<Req /></label>
              <select id="kind" name="kind" required defaultValue="merit" className={inputCls}><option value="merit">Merit list</option><option value="spot">Spot round (for seats left)</option></select></div>
            <div className="self-end"><Submit className={btnPrimary} pending="Making the list">Make round</Submit></div>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
