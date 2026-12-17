import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAudit } from "@/lib/access";
import { PageHeader, Section, Table, td, Empty, inputBase, btnGhost } from "@/components/ui";
import { Bars } from "@/components/bars";
import { ReportTabs } from "../report-tabs";

export const metadata = { title: "Ads" };
export const dynamic = "force-dynamic";

const BY: [string, string][] = [["campaign", "Campaign"], ["adset", "Ad set or ad group"], ["ad", "Ad"], ["form", "Lead form"]];
type Row = { platform: string; key: string; label: string; leads: number; applied: number; admitted: number };
const num = `${td} text-right tabular-nums`;

// Enquiries from Google, Meta, LinkedIn and tagged links (1051), by campaign, ad set, ad or form, this admission cycle.
export default async function Ads({ searchParams }: { searchParams: Promise<{ by?: string }> }) {
  const ctx = await requireOffice();
  const want = (await searchParams).by;
  const by = want && BY.some(([k]) => k === want) ? want : "campaign";
  const { data } = await loose(ctx.db).rpc("ad_report", { p_org: ctx.org.id, p_by: by });
  const rows = (data ?? []) as Row[];
  await logAudit(ctx, "view", "ad_report", "report", null, by);
  return (
    <div>
      <PageHeader title="Reports" sub="Enquiries that came from ads and tagged links, this admission cycle." />
      <ReportTabs />
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/reports/ads">
        <div><label htmlFor="by" className="mb-1 block text-[12px] text-cx-muted">Group by</label>
          <select id="by" name="by" defaultValue={by} className={inputBase}>{BY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <button className={btnGhost}>Show</button>
      </form>
      {rows.length ? (
        <div className="space-y-4">
          <Section title="Enquiries">
            <Bars rows={rows.slice(0, 12).map((r) => ({ label: `${r.label} (${r.platform})`, value: Number(r.leads), sub: `${r.admitted} admitted` }))} />
          </Section>
          <Section flush>
            <Table head={[{ label: BY.find(([k]) => k === by)?.[1] ?? "Group" }, { label: "Platform" }, { label: "Enquiries", right: true }, { label: "Applied", right: true }, { label: "Admitted", right: true }]}>
              {rows.map((r) => (
                <tr key={`${r.platform}:${r.key}`}>
                  <td className={td}>{r.label}{r.label !== r.key && <span className="block text-[12px] text-cx-muted">{r.key}</span>}</td>
                  <td className={td}>{r.platform}</td>
                  <td className={num}>{r.leads}</td><td className={num}>{r.applied}</td><td className={num}>{r.admitted}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </div>
      ) : <Section><Empty>No enquiries from ads yet. Connect Google, Meta or LinkedIn in Set-up, Leads from other sites, or tag your links (utm_campaign in the address).</Empty></Section>}
    </div>
  );
}
