/* eslint-disable @typescript-eslint/no-explicit-any */
import { libScope, LIB_TABS } from "@/lib/library/data";
import { SectionTabs } from "@/lib/library/ui";
import { KIND_LABEL } from "@/lib/library/online";
import { PageHeader, Section, Empty, Table, td, Kpi, kpiStrip, inputBase, btnGhost } from "@/components/ui";
import { addDays, todayIST } from "@/lib/format";

export const metadata = { title: "Online use" };

const day = (v: string | undefined, d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v! : d);
const SEARCH = ["search", "search_empty"];

// How the catalogue and the e-library are used (for NAAC 4.2): searches, titles viewed, e-resource openings, reservations, loans, visits.
export default async function OnlineUse({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const s = await libScope({});
  const to = day(sp.to, todayIST()); const from = day(sp.from, addDays(to, -364));
  const { data, error } = s.ctx.readAreas.includes("library") ? await s.ldb.rpc("library_usage_report", { p_from: from, p_to: to }) : { data: null, error: null };
  const rep = data as any;
  const months: { month: string; kind: string; audience: string; n: number }[] = rep?.months ?? [];
  const sum = (f: (m: { kind: string; audience: string }) => boolean) => months.filter(f).reduce((n, m) => n + m.n, 0);
  const member = (m: { audience: string }) => m.audience !== "public";
  const list = [...new Set(months.map((m) => m.month))].sort();
  const rows = list.map((mo) => {
    const x = (f: (m: { kind: string; audience: string }) => boolean) => months.filter((m) => m.month === mo && f(m)).reduce((n, m) => n + m.n, 0);
    return [mo, x((m) => member(m) && SEARCH.includes(m.kind)), x((m) => member(m) && m.kind === "item_view"), x((m) => m.kind === "resource_open"), x((m) => m.kind === "hold"),
      x((m) => !member(m) && SEARCH.includes(m.kind)), x((m) => !member(m) && m.kind === "item_view")];
  });
  const heads = ["Month", "Searches by members", "Titles viewed by members", "E-resource openings", "Reservations", "Public searches", "Public titles viewed"];
  const resources: any[] = rep?.resources ?? [];
  const csv = (what: string, label: string) => <a className={btnGhost} href={`/library/export?what=${what}&from=${from}&to=${to}`}>{label}</a>;
  return (
    <>
      <PageHeader title="Online use" sub="Searches, e-resource openings, reservations, loans and visits for a period. Downloads open in a spreadsheet." />
      <SectionTabs items={LIB_TABS} at="/library/usage" qs="" />
      <form action="/library/usage" className="mb-3 flex flex-wrap items-center gap-2">
        <label className="text-[13px] text-cx-text-2">From <input type="date" name="from" defaultValue={from} className={inputBase} /></label>
        <label className="text-[13px] text-cx-text-2">to <input type="date" name="to" defaultValue={to} className={inputBase} /></label>
        <button className={btnGhost}>Show</button>
      </form>
      {!rep ? <Section><Empty>{error ? "Choose a period of up to two years." : "Online use is for the library head, the office and the head of the institution."}</Empty></Section> : (
        <>
          <div className={kpiStrip}>
            <Kpi label="Searches by members" value={sum((m) => member(m) && SEARCH.includes(m.kind))} />
            <Kpi label="E-resource openings" value={sum((m) => m.kind === "resource_open")} />
            <Kpi label="Public searches" value={sum((m) => !member(m) && SEARCH.includes(m.kind))} />
            <Kpi label="Reservations" value={sum((m) => m.kind === "hold")} />
            <Kpi label="Books issued" value={rep.loans ?? 0} sub={`${rep.borrowers ?? 0} members borrowed`} />
            <Kpi label="Door visits" value={rep.visits ?? 0} />
            <Kpi label="Titles" value={rep.titles ?? 0} sub={`${rep.resources_listed ?? 0} e-resources`} />
          </div>
          <div className="mb-4 flex flex-wrap gap-2">{csv("usage", "Download by month (CSV)")}{csv("eresources-opened", "Download e-resources opened (CSV)")}</div>
          <div className="grid gap-4">
            <Section flush title="By month">
              {!rows.length ? <Empty>No searches or openings in this period yet. Counting started when the catalogue was switched on.</Empty> : (
                <Table head={heads.map((h, i) => ({ label: h, right: i > 0 }))}>
                  {rows.map((r) => <tr key={String(r[0])}>{r.map((c, i) => <td key={i} className={`${td}${i ? " text-right tabular-nums" : ""}`}>{c}</td>)}</tr>)}
                </Table>
              )}
            </Section>
            <Section flush title="E-resources opened">
              {!resources.length ? <Empty>No e-resource was opened in this period.</Empty> : (
                <Table head={[{ label: "E-resource" }, { label: "Kind" }, { label: "Provider" }, { label: "Openings", right: true }]}>
                  {resources.map((r) => (
                    <tr key={r.id}><td className={td}>{r.title ?? "(removed)"}</td><td className={td}>{r.kind ? KIND_LABEL[r.kind] ?? r.kind : ""}</td><td className={td}>{r.provider ?? ""}</td><td className={`${td} text-right tabular-nums`}>{r.n}</td></tr>
                  ))}
                </Table>
              )}
            </Section>
          </div>
        </>
      )}
    </>
  );
}
