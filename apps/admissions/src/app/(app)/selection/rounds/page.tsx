import { sessionOf } from "@/lib/session";
import { YearPicker } from "@/components/year-picker";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { programmesOf } from "@/lib/data";
import { QUOTA, QUOTAS, ROUND_KIND, ROUND_STATUS, type Round } from "@/lib/selection";
import { when } from "@/lib/leads";
import { PageHeader, Section, Table, td, tdHide, Empty, Chip, inputCls, labelCls, btnPrimary, linkCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { Panel } from "@/components/panel";
import { newRound } from "../actions";
import { onPhone } from "@/phone/on-phone";
import { PhoneRounds } from "@/phone/selection/rounds";

export const metadata = { title: "Merit rounds" };
export const dynamic = "force-dynamic";

const Req = () => <span className="text-cx-bad" aria-hidden="true"> *</span>;

export default async function Rounds() {
  const ctx = await requireOffice();
  const [{ data }, programmes] = await Promise.all([
    loose(ctx.db).from("round").select("id, programme_id, quota, no, kind, status, computed_at, published_at").eq("org_id", ctx.org.id).eq("cycle_id", (await sessionOf(ctx))?.id ?? -1).order("created_at", { ascending: false }).limit(200),
    programmesOf(ctx),
  ]);
  const rounds = (data ?? []) as Round[];
  const prog = (id: number) => programmes.find((p) => p.id === id)?.name ?? "A programme";
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Merit rounds"><YearPicker />
        {ctx.isHead && (
          <Panel button="New round" title="New round" className={btnPrimary}>
            <ActionForm action={newRound} className="space-y-3">
              <div><label htmlFor="programme_id" className={labelCls}>Programme<Req /></label>
                <select id="programme_id" name="programme_id" required defaultValue="" className={inputCls}><option value="" disabled>Choose</option>{programmes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
              <div><label htmlFor="quota" className={labelCls}>Quota<Req /></label>
                <select id="quota" name="quota" required defaultValue="institute" className={inputCls}>{QUOTAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div><label htmlFor="kind" className={labelCls}>Kind<Req /></label>
                <select id="kind" name="kind" required defaultValue="merit" className={inputCls}><option value="merit">Merit list</option><option value="spot">Spot round (for seats left)</option></select></div>
              <p className="text-[12.5px] text-cx-muted">Set the merit rule and seats first.</p>
              <Submit className={btnPrimary} pending="Making the list">Make round</Submit>
            </ActionForm>
          </Panel>
        )}
      </PageHeader>
      {phone ? <PhoneRounds rounds={rounds} prog={prog} /> : <Section flush className="pt-4">
        {rounds.length ? (
          <Table head={[{ label: "Programme" }, { label: "Round", right: true }, { label: "Quota", hide: true }, { label: "Kind", hide: true }, { label: "Status" }, { label: "Made", hide: true }, { label: "Published", hide: true }]}>
            {rounds.map((r) => (
              <tr key={r.id}>
                <td className={td}><Link href={`/selection/rounds/${r.id}`} className={linkCls}>{prog(r.programme_id)}</Link></td>
                <td className={`${td} text-right tabular-nums`}>{r.no}</td>
                <td className={tdHide}>{QUOTA[r.quota] ?? r.quota}</td>
                <td className={tdHide}>{ROUND_KIND[r.kind] ?? r.kind}</td>
                <td className={td}><Chip tone={r.status === "published" ? "ok" : r.status === "draft" ? "warn" : "off"}>{ROUND_STATUS[r.status] ?? r.status}</Chip></td>
                <td className={tdHide}>{when(r.computed_at)}</td>
                <td className={tdHide}>{when(r.published_at)}</td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No rounds yet</Empty>}
      </Section>}
    </div>
  );
}
