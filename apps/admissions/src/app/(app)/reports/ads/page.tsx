import { YearPicker } from "@/components/year-picker";
import Link from "next/link";
import { requireOffice } from "@/lib/context";
import { loose } from "@/lib/loose";
import { logAudit } from "@/lib/access";
import { PageHeader, Section, Table, td, tdHide, Empty, btnGhost } from "@/components/ui";
import { SourceMark, Logo, logoOf } from "@/components/dash/marks";
import { FilterBox, Filters } from "@/components/dash/filter-box";
import { BarChart } from "@/components/dash/charts";
import { ReportTabs } from "../report-tabs";
import { BarRows } from "../parts";
import { onPhone } from "@/phone/on-phone";
import { PhoneAds } from "@/phone/reports/ads";

export const metadata = { title: "Ads" };
export const dynamic = "force-dynamic";

const BY: [string, string][] = [["campaign", "Campaign"], ["adset", "Ad set or ad group"], ["ad", "Ad"], ["form", "Lead form"]];
type Row = { platform: string; key: string; label: string; leads: number; applied: number; admitted: number };
const num = `${td} text-right tabular-nums`;
const PLATFORM: Record<string, string> = { google: "Google", meta: "Meta", facebook: "Facebook", linkedin: "LinkedIn", instagram: "Instagram", youtube: "YouTube" };
const platform = (p: string) => PLATFORM[p.toLowerCase()] ?? p;

// Enquiries from Google, Meta, LinkedIn and tagged links (1051), by campaign, ad set, ad or form, this admission cycle.
export default async function Ads({ searchParams }: { searchParams: Promise<{ by?: string }> }) {
  const ctx = await requireOffice();
  const want = (await searchParams).by;
  const by = want && BY.some(([k]) => k === want) ? want : "campaign";
  const { data } = await loose(ctx.db).rpc("ad_report", { p_org: ctx.org.id, p_by: by });
  const rows = (data ?? []) as Row[];
  await logAudit(ctx, "view", "ad_report", "report", null, by);
  const mark = (p: string) => <SourceMark kind="other" name={p} />;
  const top = rows.slice(0, 5);
  const platforms = [...rows.reduce((m, r) => m.set(r.platform, (m.get(r.platform) ?? 0) + Number(r.leads)), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const phone = await onPhone();
  return (
    <div>
      <PageHeader title="Reports"><YearPicker /></PageHeader>
      <ReportTabs />
      <Filters>
        <FilterBox name="by" label="Group by" icon="announcements" value={by} options={BY} />
      </Filters>
      {phone && rows.length ? <PhoneAds rows={rows} /> : rows.length ? (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <Section title="Top five"><BarChart labels={top.map((r) => r.label)} series={[{ name: "Enquiries", colour: "#3b63ea", values: top.map((r) => Number(r.leads)) }, { name: "Applied", colour: "#f5a524", values: top.map((r) => Number(r.applied)) }, { name: "Admitted", colour: "#16a765", values: top.map((r) => Number(r.admitted)) }]} /></Section>
            <Section title="Where the ads ran"><BarRows rows={platforms.map(([p, v]) => ({ key: p, label: <span className="flex items-center gap-2.5">{mark(p)}{platform(p)}</span>, value: v }))} /></Section>
          </div>
          <Section flush className="pt-4">
            <Table head={[{ label: BY.find(([k]) => k === by)?.[1] ?? "Group" }, { label: "Enquiries", right: true }, { label: "Applied", right: true, hide: true }, { label: "Admitted", right: true }]}>
              {rows.map((r) => (
                <tr key={`${r.platform}:${r.key}`}>
                  <td className={td}><span className="flex min-w-0 items-center gap-3">{mark(r.platform)}<span className="min-w-0"><span className="block truncate font-medium">{r.label}</span>{r.label !== r.key && <span className="block truncate text-[12.5px] text-cx-muted">{r.key}</span>}</span></span></td>
                  <td className={num}>{r.leads}</td><td className={`${tdHide} text-right tabular-nums`}>{r.applied}</td><td className={num}>{r.admitted}</td>
                </tr>
              ))}
            </Table>
          </Section>
        </>
      ) : (
        <Section>
          <div className="flex justify-center gap-4 pt-6">{["google", "meta", "linkedin"].map((p) => <Logo key={p} file={logoOf(p) as string} size={30} />)}</div>
          <Empty action={ctx.isHead ? <Link href="/setup/feeds" className={btnGhost}>Connect ad accounts</Link> : undefined}>No enquiries from ads yet</Empty>
        </Section>
      )}
    </div>
  );
}
